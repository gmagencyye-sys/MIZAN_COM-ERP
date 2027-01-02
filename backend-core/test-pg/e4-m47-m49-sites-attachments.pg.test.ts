import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { describe, it } from "node:test";
import { computeCanonicalRequestHash } from "../src/contracts/canonical-hash.js";
import { DEFAULT_MIGRATIONS_DIR, runForwardOnlyMigrations, type SqlExecutor } from "../src/db/pg-migrator.js";
import { createPgMembershipStore, createPgPersistencePort, withTenantAppTransaction } from "../src/db/pg-repository.js";
import { createPgSitesAttachmentsPort } from "../src/db/pg-m47-m49-repository.js";
import { createMizanBackendApp } from "../src/http/app.js";
import { createInMemoryPrivateMediaStorage } from "../src/security/media-validator.js";
import { ATTACHMENT_TARGET_READ_PERMISSION, ATTACHMENT_TARGET_TABLES } from "../src/contracts/m47-m49-schemas.js";
import { hasPermission } from "../src/security/permissions.js";
import type { TokenVerifier, VerifiedTokenClaims } from "../src/security/trusted-context.js";
import { runWithIdentity, setVerifiedIdentity } from "../src/security/identity-context.js";
import { createIsolatedDb } from "./isolated-db.js";

type App = ReturnType<typeof createMizanBackendApp>;
type Json = { data?: Record<string, any>; [k: string]: unknown };

const claims = (uid: string): VerifiedTokenClaims => ({
  firebaseUid: uid,
  email: `${uid}@mizan.test`,
  emailVerified: true,
  signInProvider: "password",
});

async function seed(db: SqlExecutor) {
  const ids = {
    owner: randomUUID(), operator: randomUUID(), viewer: randomUUID(), ownerB: randomUUID(),
    wsA: randomUUID(), wsB: randomUUID(), aeA: randomUUID(), aeB: randomUUID(),
    hqA: randomUUID(), openProject: randomUUID(), finalProject: randomUUID(), projectB: randomUUID(),
    ledgerAccountA: randomUUID(), partyIdentityA: randomUUID(), partyLinkA: randomUUID(), fiscalPeriodA: randomUUID(),
    salesInvoiceA: randomUUID(), supplierInvoiceA: randomUUID(), salesOrderA: randomUUID(), purchaseOrderA: randomUUID(), expenseA: randomUUID(),
  };
  for (const [id, name] of [
    [ids.owner, "owner"], [ids.operator, "operator"], [ids.viewer, "viewer"], [ids.ownerB, "ownerb"],
  ]) {
    await db.query(
      `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
       VALUES ($1,$2,$3,$3,$4,'active')`,
      [id, `fb-${name}`, `m47_${name}`, `fb-${name}@mizan.test`]
    );
  }
  for (const [ws, ae, user] of [[ids.wsA, ids.aeA, ids.owner], [ids.wsB, ids.aeB, ids.ownerB]]) {
    await db.query(
      `INSERT INTO public.workspaces (id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
       VALUES ($1,'organization','WS',$2,'U',$2,'U')`,
      [ws, user]
    );
    await db.query(
      `INSERT INTO public.accounting_entities (id, workspace_id, entity_type, display_name, setup_state, base_currency_code, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
       VALUES ($1,$2,'business','Entity','configured','SAR',$3,'U',$3,'U')`,
      [ae, ws, user]
    );
    await db.query(
      `INSERT INTO public.currencies (accounting_entity_id, code, name, symbol, minor_unit_scale, display_scale, is_base)
       VALUES ($1,'SAR','Saudi Riyal','SAR',2,2,true)`,
      [ae]
    );
  }
  await db.query(
    `INSERT INTO public.ledger_accounts (id, accounting_entity_id, code, name, account_class, normal_side, currency_code)
     VALUES ($1,$2,'E4-ATT-EXP','E4 attachment test expense account','expense','debit','SAR')`,
    [ids.ledgerAccountA, ids.aeA]
  );
  await db.query(
    `INSERT INTO public.workspace_party_identities (id, workspace_id, display_name)
     VALUES ($1,$2,'E4 attachment matrix party')`,
    [ids.partyIdentityA, ids.wsA]
  );
  await db.query(
    `INSERT INTO public.accounting_entity_party_links
       (id, accounting_entity_id, workspace_party_id, party_kind, code, currency_code, control_account_id)
     VALUES ($1,$2,$3,'both','E4-ATT-PARTY','SAR',$4)`,
    [ids.partyLinkA, ids.aeA, ids.partyIdentityA, ids.ledgerAccountA]
  );
  await db.query(
    `INSERT INTO public.fiscal_periods (id, accounting_entity_id, code, name, start_date, end_date)
     VALUES ($1,$2,'E4-ATT-2026','E4 attachment matrix 2026','2026-01-01','2026-12-31')`,
    [ids.fiscalPeriodA, ids.aeA]
  );
  await db.query(
    `INSERT INTO public.sales_invoices
       (id, accounting_entity_id, document_number, party_link_id, fiscal_period_id, issue_date, due_date,
        currency_code, exchange_rate, subtotal_minor, grand_total_minor, idempotency_key, request_hash,
        entity_name_snapshot, created_by_user_id, created_by_name, created_by_role,
        updated_by_user_id, updated_by_name)
     VALUES ($1,$2,'E4-ATT-SI',$3,$4,'2026-01-01','2026-01-31','SAR',1,100,100,$5,$6,
             'Entity',$7,'Owner','owner',$7,'Owner')`,
    [ids.salesInvoiceA, ids.aeA, ids.partyLinkA, ids.fiscalPeriodA, `si-${ids.salesInvoiceA}`, "a".repeat(64), ids.owner]
  );
  await db.query(
    `INSERT INTO public.supplier_invoices
       (id, accounting_entity_id, document_number, party_link_id, fiscal_period_id, issue_date, due_date,
        currency_code, exchange_rate, subtotal_minor, grand_total_minor, idempotency_key, request_hash,
        entity_name_snapshot, created_by_user_id, created_by_name, created_by_role,
        updated_by_user_id, updated_by_name)
     VALUES ($1,$2,'E4-ATT-PI',$3,$4,'2026-01-01','2026-01-31','SAR',1,100,100,$5,$6,
             'Entity',$7,'Owner','owner',$7,'Owner')`,
    [ids.supplierInvoiceA, ids.aeA, ids.partyLinkA, ids.fiscalPeriodA, `pi-${ids.supplierInvoiceA}`, "b".repeat(64), ids.owner]
  );
  await db.query(
    `INSERT INTO public.sales_orders (id, accounting_entity_id, document_number, party_link_id, order_date, currency_code, grand_total_minor, created_by_user_id)
     VALUES ($1,$2,'E4-ATT-SO',$3,'2026-01-01','SAR',100,$4)`,
    [ids.salesOrderA, ids.aeA, ids.partyLinkA, ids.owner]
  );
  await db.query(
    `INSERT INTO public.purchase_orders (id, accounting_entity_id, document_number, party_link_id, order_date, currency_code, grand_total_minor, created_by_user_id)
     VALUES ($1,$2,'E4-ATT-PO',$3,'2026-01-01','SAR',100,$4)`,
    [ids.purchaseOrderA, ids.aeA, ids.partyLinkA, ids.owner]
  );
  await db.query(
    `INSERT INTO public.expenses (id, accounting_entity_id, document_number, fiscal_period_id, expense_date, expense_account_id, currency_code, amount_minor, description, created_by_user_id)
     VALUES ($1,$2,'E4-ATT-EXP',$3,'2026-01-01',$4,'SAR',100,'E4 attachment matrix expense',$5)`,
    [ids.expenseA, ids.aeA, ids.fiscalPeriodA, ids.ledgerAccountA, ids.owner]
  );
  await db.query(
    `INSERT INTO public.accounting_entity_memberships (accounting_entity_id, principal_id, role_code, status)
     VALUES ($1,$3,'owner','active'), ($1,$4,'operator','active'), ($1,$5,'viewer','active'), ($2,$6,'owner','active')`,
    [ids.aeA, ids.aeB, ids.owner, ids.operator, ids.viewer, ids.ownerB]
  );
  await db.query(
    "INSERT INTO public.sites (id, accounting_entity_id, code, display_name, is_active) VALUES ($1,$2,'HQ','HQ',true)",
    [ids.hqA, ids.aeA]
  );
  for (const [id, ae, code, status] of [
    [ids.openProject, ids.aeA, "P-OPEN", "active"],
    [ids.finalProject, ids.aeA, "P-DONE", "completed"],
    [ids.projectB, ids.aeB, "P-B", "active"],
  ]) {
    await db.query(
      "INSERT INTO public.projects (id, accounting_entity_id, project_code, name, currency_code, status) VALUES ($1,$2,$3,$3,'SAR',$4)",
      [id, ae, code, status]
    );
  }
  const map: Record<string, VerifiedTokenClaims> = {
    "owner-token": claims("fb-owner"), "operator-token": claims("fb-operator"), "viewer-token": claims("fb-viewer"), "ownerb-token": claims("fb-ownerb"),
  };
  const verifier: TokenVerifier = {
    async verifyBearerToken(token: string) {
      const hit = map[token];
      if (!hit) throw new Error("UNKNOWN_TEST_TOKEN");
      return hit;
    },
  };
  return { ...ids, verifier };
}

async function command(
  app: App, method: "POST" | "PATCH", path: string, aeId: string, token: string,
  payload: unknown, expectedVersion?: number, idemKey: string = `idem-${randomUUID()}`
) {
  const version = expectedVersion === undefined ? {} : { expectedVersion };
  const { requestHash } = computeCanonicalRequestHash({ method, path, accountingEntityId: aeId, payload, ...version });
  const res = await app.request(path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`, "Content-Type": "application/json",
      "Idempotency-Key": idemKey, "X-Request-Hash": requestHash,
    },
    body: JSON.stringify({
      command_id: randomUUID(), execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL", schema_version: 1,
      ...(expectedVersion === undefined ? {} : { expected_version: expectedVersion }), payload,
    }),
  });
  return { status: res.status, json: (await res.json()) as Json };
}

async function upload(
  app: App, aeId: string, targetId: string, mime: string, bytes: Buffer,
  opts: { table?: string; idemKey?: string } = {}
) {
  const query = new URLSearchParams({
    target_table: opts.table ?? "projects", target_id: targetId, file_name: "evidence.bin",
  });
  const res = await app.request(`/api/v1/entities/${aeId}/attachments?${query}`, {
    method: "POST",
    headers: {
      Authorization: "Bearer owner-token", "Content-Type": mime,
      "Idempotency-Key": opts.idemKey ?? `idem-${randomUUID()}`,
    },
    body: new Uint8Array(bytes),
  });
  return { status: res.status, json: (await res.json()) as Json };
}

const PDF = Buffer.from("%PDF-1.4\n% test\n");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0xff, 0xd9]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([20, 0, 0, 0]), Buffer.from("WEBPVP8 "), Buffer.alloc(8)]);

describe("PR #32 M47 sites + M49 attachments on live PostgreSQL", () => {
  it("enforces site rules, attachment lifecycle, single quota reclaim, RLS and DELETE guards", async () => {
    const db = await createIsolatedDb("e4_m47_m49", "lifecycle", { ensureRolesOnPglite: true, maxPoolSize: 10 });
    let migrationRoleName: string | undefined;
    let maintenanceConnectionString: string | undefined;
    const temporaryMigrationDirs: string[] = [];
    try {
      let applied: Awaited<ReturnType<typeof runForwardOnlyMigrations>>;
      if (db.mode === "tcp-pg-pool" && db.pool) {
        // Migrations 0022/0023 have protected legacy FORCE-RLS seed INSERTs;
        // bootstrap 0001..0039 with the established admin runner, then apply
        // the new 0040 migration as a NOSUPERUSER/NOBYPASSRLS migrator.
        const migrationFiles = (await readdir(DEFAULT_MIGRATIONS_DIR))
          .filter((name) => /^\d{4}_.*\.sql$/.test(name))
          .sort();
        const pre0040Dir = await mkdtemp(join(tmpdir(), "mizan-pr32-pre0040-"));
        const only0040Dir = await mkdtemp(join(tmpdir(), "mizan-pr32-only0040-"));
        temporaryMigrationDirs.push(pre0040Dir, only0040Dir);
        for (const fileName of migrationFiles) {
          await copyFile(
            join(DEFAULT_MIGRATIONS_DIR, fileName),
            join(fileName >= "0040_" ? only0040Dir : pre0040Dir, fileName)
          );
        }
        const pre0040 = await runForwardOnlyMigrations(db.adminExec, pre0040Dir);
        assert.equal(pre0040.length, 39);

        migrationRoleName = `mizan_migrator_${randomUUID().replaceAll("-", "").slice(0, 10)}`;
        const quotedRole = `"${migrationRoleName}"`;
        const dbNameResult = await db.adminExec.query<{ db_name: string }>("SELECT current_database() AS db_name");
        const dbName = dbNameResult.rows[0]!.db_name;
        await db.adminExec.exec(`CREATE ROLE ${quotedRole} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
        await db.adminExec.exec(`GRANT USAGE, CREATE ON SCHEMA public TO ${quotedRole} WITH GRANT OPTION`);
        await db.adminExec.exec(`GRANT mizan_owner TO ${quotedRole}`);
        await db.adminExec.exec(`GRANT EXECUTE ON FUNCTION public.fn_ctx_claims() TO ${quotedRole} WITH GRANT OPTION`);
        await db.adminExec.exec(`GRANT EXECUTE ON FUNCTION public.fn_current_ae_id() TO ${quotedRole} WITH GRANT OPTION`);
        await db.adminExec.exec(`GRANT EXECUTE ON FUNCTION public.fn_current_principal_id() TO ${quotedRole} WITH GRANT OPTION`);
        await db.adminExec.exec(`DO $migrator_owner$
          DECLARE r record;
          BEGIN
            FOR r IN
              SELECT c.relname, c.relkind
              FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v')
            LOOP
              EXECUTE format('ALTER %s public.%I OWNER TO %I', CASE WHEN r.relkind = 'v' THEN 'VIEW' ELSE 'TABLE' END, r.relname, '${migrationRoleName}');
            END LOOP;
            FOR r IN
              SELECT c.relname
              FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relkind = 'S'
            LOOP
              EXECUTE format('ALTER SEQUENCE public.%I OWNER TO %I', r.relname, '${migrationRoleName}');
            END LOOP;
          END
        $migrator_owner$`);
        // As in a real upgrade, the migrator owns the function that 0045 replaces.
        await db.adminExec.exec(`ALTER FUNCTION public.fn_w0a_quota_headroom(uuid, text) OWNER TO ${quotedRole}`);

        const databaseUrl = process.env["DATABASE_URL"];
        assert.ok(databaseUrl, "DATABASE_URL is required for the TCP PostgreSQL migration-owner test");
        const maintenanceUrl = new URL(databaseUrl);
        maintenanceUrl.pathname = "/postgres";
        maintenanceConnectionString = maintenanceUrl.toString();

        const migrationClient = await db.pool.connect();
        try {
          await migrationClient.query(`SET ROLE ${quotedRole}`);
          const roleState = await migrationClient.query<{ role_name: string; rolsuper: boolean; rolbypassrls: boolean }>(
            `SELECT current_user AS role_name, r.rolsuper, r.rolbypassrls
               FROM pg_roles r WHERE r.rolname = current_user`
          );
          assert.equal(roleState.rows[0]?.role_name, migrationRoleName);
          assert.equal(roleState.rows[0]?.rolsuper, false);
          assert.equal(roleState.rows[0]?.rolbypassrls, false);
          const migratorExec: SqlExecutor = {
            query: async <Row = Record<string, unknown>>(sql: string, params?: readonly unknown[]) => {
              const result = await migrationClient.query(sql, params ? [...params] : undefined);
              return { rows: result.rows as Row[], rowCount: result.rowCount };
            },
            exec: async (sql: string) => { await migrationClient.query(sql); },
          };
          applied = await runForwardOnlyMigrations(migratorExec, only0040Dir);
          assert.equal(applied.length, 6, "0040, 0041, 0042, 0043, 0044, and 0045 must apply in order under the non-superuser migrator");
          const afterMigration = await migrationClient.query<{ role_name: string }>("SELECT current_user AS role_name");
          assert.equal(afterMigration.rows[0]?.role_name, migrationRoleName, "0040 must RESET ROLE back to the non-superuser migrator");
        } finally {
          await migrationClient.query("RESET ROLE").catch(() => undefined);
          migrationClient.release();
        }
      } else {
        applied = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      }
      assert.equal(applied.length, db.mode === "tcp-pg-pool" ? 6 : 45);
      if (db.mode === "tcp-pg-pool") {
        const migrationCount = await db.adminExec.query<{ count: number }>(
          "SELECT count(*)::int AS count FROM public.schema_migrations"
        );
        assert.equal(migrationCount.rows[0]?.count, 45, "the database must contain the complete 0001..0045 migration history");
      }
      const reclaimOwner = await db.adminExec.query<{ role_name: string; rolsuper: boolean; rolbypassrls: boolean }>(
        `SELECT r.rolname AS role_name, r.rolsuper, r.rolbypassrls
           FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
          WHERE p.oid = 'public.fn_m49_reclaim_attachment(uuid)'::regprocedure`
      );
      assert.equal(reclaimOwner.rows[0]?.role_name, "mizan_owner");
      assert.equal(reclaimOwner.rows[0]?.rolsuper, false);
      assert.equal(reclaimOwner.rows[0]?.rolbypassrls, false);
      const legacyAcl = await db.adminExec.query<{ can_execute: boolean }>(
        "SELECT has_function_privilege('mizan_app', 'public.fn_m49_reclaim_attachment(uuid)', 'EXECUTE') AS can_execute"
      );
      assert.equal(legacyAcl.rows[0]?.can_execute, false, "mizan_app must not reach the legacy reclaim function");
      const guardPolicies = await db.adminExec.query<{ cmd: string }>(
        "SELECT cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sites' AND policyname LIKE 'p_m47_site_guard_owner%' ORDER BY cmd"
      );
      assert.deepEqual(guardPolicies.rows.map((row) => row.cmd), ["SELECT", "UPDATE"]);
      const ownerSchemaPrivileges = await db.adminExec.query<{ can_create: boolean; can_usage: boolean }>(
        "SELECT has_schema_privilege('mizan_owner', 'public', 'CREATE') AS can_create, has_schema_privilege('mizan_owner', 'public', 'USAGE') AS can_usage"
      );
      assert.equal(ownerSchemaPrivileges.rows[0]?.can_create, false, "mizan_owner must not retain CREATE on public");
      assert.equal(ownerSchemaPrivileges.rows[0]?.can_usage, true);

      const w = await seed(db.adminExec);
      const storage = createInMemoryPrivateMediaStorage();
      const writtenKeys: string[] = [];
      const removedKeys: string[] = [];
      const app = createMizanBackendApp({
        tokenVerifier: w.verifier,
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
        mediaStorage: {
          ...storage,
          async putObject(key, bytes, mime) {
            writtenKeys.push(key);
            await storage.putObject(key, bytes, mime);
          },
          async deleteObject(key) {
            removedKeys.push(key);
            await storage.deleteObject(key);
          },
        },
      });

      // --- M47 ---
      const sites = `/api/v1/entities/${w.aeA}/sites`;
      const create = (code: string, extra: Record<string, unknown> = {}, idem?: string) =>
        command(app, "POST", sites, w.aeA, "owner-token", { code, display_name: code, ...extra }, undefined, idem);

      assert.equal((await command(app, "POST", sites, w.aeA, "viewer-token", { code: "V", display_name: "V" })).status, 403);
      const main = await create("MAIN", { is_main: true }, "m47-create-main");
      assert.equal(main.status, 201, JSON.stringify(main.json));
      assert.equal((await create("MAIN", { is_main: true }, "m47-create-main")).status, 200);
      assert.equal((await create("OTHER", {}, "m47-create-main")).status, 409);
      assert.equal((await create("MAIN2", { is_main: true })).status, 409);
      const parent = await create("PARENT");
      assert.equal(parent.status, 201);
      const parentId = String(parent.json.data!["site"].id);
      const mainId = String(main.json.data!["site"].id);
      const movedMain = await command(app, "PATCH", `${sites}/${parentId}`, w.aeA, "owner-token", { is_main: true }, 1);
      assert.equal(movedMain.status, 200, JSON.stringify(movedMain.json));
      const mainFlags = await db.adminExec.query<{ id: string; is_main: boolean; version: number }>(
        "SELECT id, is_main, version FROM public.sites WHERE accounting_entity_id=$1 AND id = ANY($2::uuid[]) ORDER BY id",
        [w.aeA, [mainId, parentId]]
      );
      assert.equal(mainFlags.rows.find((r) => r.id === mainId)?.is_main, false);
      assert.equal(mainFlags.rows.find((r) => r.id === parentId)?.is_main, true);
      const formerMainVersion = mainFlags.rows.find((r) => r.id === mainId)!.version;
      const child = await create("CHILD", { parent_site_id: parentId });
      assert.equal(child.status, 201);
      const childId = String(child.json.data!["site"].id);

      // HQ + MAIN + PARENT + CHILD = 4; two concurrent creates compete for the fifth slot
      const race = await Promise.all([create("RACE-1"), create("RACE-2")]);
      assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);

      const cycle = await command(app, "PATCH", `${sites}/${parentId}`, w.aeA, "owner-token", { parent_site_id: childId }, 2);
      assert.equal(cycle.status, 409, JSON.stringify(cycle.json));
      const stale = await command(app, "PATCH", `${sites}/${parentId}`, w.aeA, "owner-token", { display_name: "x" }, 9);
      assert.equal(stale.status, 409);
      assert.equal((await command(app, "POST", `${sites}/${parentId}/deactivate`, w.aeA, "owner-token", {}, 2)).status, 409);
      const warehouseId = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.warehouses
          (id, accounting_entity_id, site_id, code, name, status, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES ($1,$2,$3,'W-CHILD','Child warehouse','active',$4,'owner',$4,'owner')`,
        [warehouseId, w.aeA, childId, w.owner]
      );
      assert.equal(
        (await command(app, "POST", `${sites}/${childId}/deactivate`, w.aeA, "owner-token", {}, 1)).status,
        409,
        "an active warehouse must block site deactivation"
      );
      await db.adminExec.query("DELETE FROM public.warehouses WHERE id=$1", [warehouseId]);

      const workOrderId = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.work_orders
          (id, accounting_entity_id, project_id, work_order_number, title, scheduled_date, currency_code, status, site_id, created_by_user_id)
         VALUES ($1,$2,$3,'WO-OPEN','Open work order',CURRENT_DATE,'SAR','open',$4,$5)`,
        [workOrderId, w.aeA, w.openProject, mainId, w.owner]
      );
      assert.equal(
        (await command(app, "POST", `${sites}/${mainId}/deactivate`, w.aeA, "owner-token", {}, formerMainVersion)).status,
        409,
        "an open work order must block site deactivation"
      );

      const off = await command(app, "POST", `${sites}/${childId}/deactivate`, w.aeA, "owner-token", {}, 1);
      assert.equal(off.status, 200, JSON.stringify(off.json));

      const quotaFill = await create("QUOTA-FILLER");
      assert.equal(quotaFill.status, 201, JSON.stringify(quotaFill.json));
      const quotaBlockedReactivation = await command(
        app, "PATCH", `${sites}/${childId}`, w.aeA, "owner-token", { is_active: true }, 2
      );
      assert.equal(quotaBlockedReactivation.status, 409, JSON.stringify(quotaBlockedReactivation.json));
      assert.match(JSON.stringify(quotaBlockedReactivation.json), /SITE_LIMIT_REACHED/);

      await db.adminExec.query(
        "UPDATE public.entity_quotas SET max_sites = 10 WHERE accounting_entity_id = $1",
        [w.aeA]
      );
      const inactiveParentResult = await create("INACTIVE-PARENT");
      assert.equal(inactiveParentResult.status, 201, JSON.stringify(inactiveParentResult.json));
      const inactiveParentId = String(inactiveParentResult.json.data!["site"].id);
      const inactiveChildResult = await create("INACTIVE-CHILD", { parent_site_id: inactiveParentId });
      assert.equal(inactiveChildResult.status, 201, JSON.stringify(inactiveChildResult.json));
      const inactiveChildId = String(inactiveChildResult.json.data!["site"].id);
      assert.equal((await command(app, "POST", `${sites}/${inactiveChildId}/deactivate`, w.aeA, "owner-token", {}, 1)).status, 200);
      assert.equal((await command(app, "POST", `${sites}/${inactiveParentId}/deactivate`, w.aeA, "owner-token", {}, 1)).status, 200);
      const inactiveParentReactivation = await command(
        app, "PATCH", `${sites}/${inactiveChildId}`, w.aeA, "owner-token", { is_active: true }, 2
      );
      assert.equal(inactiveParentReactivation.status, 409, JSON.stringify(inactiveParentReactivation.json));
      assert.match(JSON.stringify(inactiveParentReactivation.json), /SITE_PARENT_INACTIVE/);

      await assert.rejects(
        () => withTenantAppTransaction(db.runner, w.aeA, async (tx) => {
          await tx.query("DELETE FROM public.sites WHERE id=$1", [childId]);
        }),
        /permission denied|SITE_DELETE_FORBIDDEN/
      );

      // --- M49 upload validation ---
      assert.equal((await upload(app, w.aeA, w.openProject, "application/pdf", PNG)).status, 422);
      assert.equal((await upload(app, w.aeA, w.openProject, "application/pdf", Buffer.from("plain text"))).status, 422);
      const tooBig = Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]);
      assert.equal((await upload(app, w.aeA, w.openProject, "application/pdf", tooBig)).status, 422);
      assert.equal((await upload(app, w.aeA, w.openProject, "application/pdf", PDF, { table: "principals" })).status, 422);
      assert.equal((await upload(app, w.aeA, w.projectB, "application/pdf", PDF)).status, 404,
        "cross-entity targets are not found without disclosing target existence");
      assert.equal((await upload(app, w.aeA, randomUUID(), "application/pdf", PDF)).status, 404,
        "missing targets return 404");
      assert.equal(writtenKeys.length, 0, "rejected uploads must not write files");

      await db.adminExec.query(`
        CREATE FUNCTION public.fn_test_fail_m49_attachment_insert() RETURNS trigger
        LANGUAGE plpgsql AS $m49_test$ BEGIN RAISE EXCEPTION 'TEST_M49_DB_INSERT_FAILURE'; END $m49_test$;
        CREATE TRIGGER zz_test_fail_m49_attachment_insert
          BEFORE INSERT ON public.document_attachments
          FOR EACH ROW EXECUTE FUNCTION public.fn_test_fail_m49_attachment_insert();
      `);
      const failedUpload = await upload(app, w.aeA, w.openProject, "application/pdf", PDF);
      assert.equal(failedUpload.status, 500, JSON.stringify(failedUpload.json));
      assert.equal(writtenKeys.length, 1);
      assert.deepEqual(removedKeys, [writtenKeys[0]]);
      assert.equal(await storage.getObject(writtenKeys[0]!), null, "DB failure must remove the orphaned physical file");
      await db.adminExec.query(`
        DROP TRIGGER zz_test_fail_m49_attachment_insert ON public.document_attachments;
        DROP FUNCTION public.fn_test_fail_m49_attachment_insert();
      `);

      let expectedUsed = 0n;
      const baseForAttachments = `/api/v1/entities/${w.aeA}/attachments`;
      const matrixTargets = [
        ["sales_invoices", w.salesInvoiceA],
        ["supplier_invoices", w.supplierInvoiceA],
        ["sales_orders", w.salesOrderA],
        ["purchase_orders", w.purchaseOrderA],
        ["expenses", w.expenseA],
        ["work_orders", workOrderId],
        ["projects", w.openProject],
      ] as const;
      assert.deepEqual(new Set(matrixTargets.map(([table]) => table)), new Set(ATTACHMENT_TARGET_TABLES),
        "the upload/archive matrix must cover the complete closed target table list");
      const attachmentReadRoles = ["owner", "admin", "accountant", "operator", "viewer"] as const;
      const rolesWithAttachmentRead = attachmentReadRoles.filter((role) => hasPermission(role, "attachment.read"));
      const rolesMissingTargetRead = rolesWithAttachmentRead.flatMap((role) =>
        ATTACHMENT_TARGET_TABLES.filter((table) => !hasPermission(role, ATTACHMENT_TARGET_READ_PERMISSION[table]))
          .map((table) => ({ role, table, permission: ATTACHMENT_TARGET_READ_PERMISSION[table] }))
      );
      assert.deepEqual(rolesMissingTargetRead, [
        { role: "operator", table: "supplier_invoices", permission: "supplier_invoice.read" },
        { role: "operator", table: "purchase_orders", permission: "supplier_invoice.read" },
      ], "operator has attachment.read but lacks supplier_invoice.read for supplier invoices and purchase orders");
      for (const [table, targetId] of matrixTargets) {
        const uploaded = await upload(app, w.aeA, targetId, "application/pdf", PDF, { table });
        assert.equal(uploaded.status, 201, `${table} upload: ${JSON.stringify(uploaded.json)}`);
        const attachmentId = String(uploaded.json.data!["attachment"].id);
        if (table === "supplier_invoices" || table === "purchase_orders") {
          const operatorDownload = await app.request(`${baseForAttachments}/${attachmentId}/content`, {
            headers: { Authorization: "Bearer operator-token" },
          });
          assert.equal(operatorDownload.status, 403,
            `operator must not read ${table} attachments without supplier_invoice.read`);
        }
        const archived = await command(app, "POST", `${baseForAttachments}/${attachmentId}/archive`, w.aeA, "owner-token", {}, 1, `matrix-archive-${table}`);
        assert.equal(archived.status, 200, `${table} archive: ${JSON.stringify(archived.json)}`);
        assert.equal(archived.json.data!["attachment"].status, "archived");
        expectedUsed += BigInt(PDF.length);
      }
      for (const [mime, bytes] of [["image/png", PNG], ["image/jpeg", JPEG], ["image/webp", WEBP]] as const) {
        const r = await upload(app, w.aeA, w.openProject, mime, bytes);
        assert.equal(r.status, 201, `${mime}: ${JSON.stringify(r.json)}`);
        expectedUsed += BigInt(bytes.length);
      }
      const first = await upload(app, w.aeA, w.openProject, "application/pdf", PDF, { idemKey: "m49-upload-pdf" });
      assert.equal(first.status, 201, JSON.stringify(first.json));
      assert.equal((await upload(app, w.aeA, w.openProject, "application/pdf", PDF, { idemKey: "m49-upload-pdf" })).status, 200);
      expectedUsed += BigInt(PDF.length);
      const attachmentId = String(first.json.data!["attachment"].id);

      const used = async () =>
        BigInt((await db.adminExec.query<{ u: string }>(
          "SELECT used_storage_bytes::text AS u FROM public.entity_quotas WHERE accounting_entity_id=$1", [w.aeA]
        )).rows[0]!.u);
      assert.equal(await used(), expectedUsed);

      const base = `/api/v1/entities/${w.aeA}/attachments`;
      const download = await app.request(`${base}/${attachmentId}/content`, { headers: { Authorization: "Bearer owner-token" } });
      assert.equal(download.status, 200);
      const viewerDownload = await app.request(`${base}/${attachmentId}/content`, {
        headers: { Authorization: "Bearer viewer-token" },
      });
      assert.equal(viewerDownload.status, 200, "attachment.read plus target project.read permits download");
      assert.equal(download.headers.get("x-content-type-options"), "nosniff");
      assert.match(download.headers.get("cache-control") ?? "", /no-store/);
      assert.match(download.headers.get("content-disposition") ?? "", /^attachment;/);
      const foreign = await app.request(`/api/v1/entities/${w.aeB}/attachments/${attachmentId}/content`, {
        headers: { Authorization: "Bearer ownerb-token" },
      });
      assert.equal(foreign.status, 404);
      const foreignSites = await app.request(`/api/v1/entities/${w.aeB}/sites`, { headers: { Authorization: "Bearer ownerb-token" } });
      assert.equal(foreignSites.status, 200);
      const foreignSiteIds = ((await foreignSites.json()) as Json).data!["sites"] as Array<{ id: string }>;
      assert.equal(foreignSiteIds.some((site) => site.id === w.hqA), false, "entity B must not read entity A sites");
      assert.equal((await command(app, "PATCH", `/api/v1/entities/${w.aeB}/sites/${w.hqA}`, w.aeB, "ownerb-token", { display_name: "Cross entity" }, 1)).status, 404);
      assert.equal((await command(app, "POST", `/api/v1/entities/${w.aeB}/sites/${w.hqA}/deactivate`, w.aeB, "ownerb-token", {}, 1)).status, 404);

      // --- M49 final target ---
      const onFinal = await upload(app, w.aeA, w.finalProject, "application/pdf", PDF);
      assert.equal(onFinal.status, 409, `D7 rejects uploads to final targets: ${JSON.stringify(onFinal.json)}`);
      assert.equal(await used(), expectedUsed, "a rejected final-target upload must not consume quota");
      const finalRows = await db.adminExec.query<{ n: string }>("SELECT count(*)::text AS n FROM public.document_attachments WHERE accounting_entity_id=$1 AND target_id=$2", [w.aeA, w.finalProject]);
      assert.equal(finalRows.rows[0]!.n, "0", "D7 must reject before inserting an attachment row");

      // --- archive keeps the quota, purge releases it exactly once ---
      await db.adminExec.query("UPDATE public.projects SET status='completed' WHERE id=$1", [w.openProject]);
      const finalArchive = await command(app, "POST", `${base}/${attachmentId}/archive`, w.aeA, "owner-token", {}, 1, "m49-archive-final-target");
      assert.equal(finalArchive.status, 409, "a final target must block archive");
      await db.adminExec.query("UPDATE public.projects SET status='active' WHERE id=$1", [w.openProject]);

      const archive = await command(app, "POST", `${base}/${attachmentId}/archive`, w.aeA, "owner-token", {}, 1, "m49-archive-pdf");
      assert.equal(archive.status, 200, JSON.stringify(archive.json));
      assert.equal(await used(), expectedUsed);
      assert.equal(
        (await command(app, "POST", `${base}/${attachmentId}/purge`, w.aeA, "owner-token", { immediate: false }, 2)).status, 409
      );
      assert.equal(
        (await command(app, "POST", `${base}/${attachmentId}/purge`, w.aeA, "operator-token", { immediate: true }, 2)).status, 403
      );
      for (const sql of [
        "DELETE FROM public.document_attachments WHERE id=$1",
        "UPDATE public.document_attachments SET status='purged', version=version+1 WHERE id=$1",
      ]) {
        await assert.rejects(
          () => withTenantAppTransaction(db.runner, w.aeA, async (tx) => { await tx.query(sql, [attachmentId]); }),
          /permission denied|ATTACHMENT_/
        );
      }
      await assert.rejects(
        () => withTenantAppTransaction(db.runner, w.aeA, async (tx) => {
          await tx.query("UPDATE public.entity_quotas SET used_storage_bytes=0 WHERE accounting_entity_id=$1", [w.aeA]);
        }),
        /QUOTA_STORAGE_COUNTER_REJECTED|permission denied/
      );

      const attachmentStorageKey = await db.adminExec.query<{ storage_key: string }>(
        "SELECT storage_key FROM public.document_attachments WHERE accounting_entity_id=$1 AND id=$2",
        [w.aeA, attachmentId]
      );
      await db.adminExec.query("UPDATE public.projects SET status='completed' WHERE id=$1", [w.openProject]);
      const blockedPurge = await command(app, "POST", `${base}/${attachmentId}/purge`, w.aeA, "owner-token", { immediate: true }, 2, "m49-purge-final-target");
      assert.equal(blockedPurge.status, 409, "a final target must block purge");
      assert.ok(await storage.getObject(attachmentStorageKey.rows[0]!.storage_key), "a rejected purge must not destroy the physical file");
      assert.equal(await used(), expectedUsed, "a rejected purge must not reclaim quota");
      await db.adminExec.query("UPDATE public.projects SET status='active' WHERE id=$1", [w.openProject]);

      const purge = () =>
        command(app, "POST", `${base}/${attachmentId}/purge`, w.aeA, "owner-token", { immediate: true }, 2, "m49-purge-pdf");
      const purged = await purge();
      assert.equal(purged.status, 200, JSON.stringify(purged.json));
      assert.equal(purged.json.data!["reclaimed_bytes"], String(PDF.length));
      expectedUsed -= BigInt(PDF.length);
      assert.equal(await used(), expectedUsed);
      const releaseRows = await db.adminExec.query<{ n: string; delta: string }>(
        `SELECT count(*)::text AS n, min(delta_amount)::text AS delta
           FROM public.quota_usage_ledger
          WHERE accounting_entity_id=$1 AND operation_type='RELEASE'
            AND reference_document_type='document_attachment' AND reference_document_id=$2`,
        [w.aeA, attachmentId]
      );
      assert.equal(releaseRows.rows[0]!.n, "1");
      assert.equal(releaseRows.rows[0]!.delta, String(-PDF.length), "quota ledger must accept one negative RELEASE");
      assert.equal((await purge()).status, 200);
      assert.equal(await used(), expectedUsed, "a replay must not release twice");
      assert.equal(
        (await command(app, "POST", `${base}/${attachmentId}/purge`, w.aeA, "owner-token", { immediate: true }, 3)).status, 409
      );
      const gone = await app.request(`${base}/${attachmentId}/content`, { headers: { Authorization: "Bearer owner-token" } });
      assert.equal(gone.status, 404);

      // --- invariants ---
      const gl = await db.adminExec.query<{ n: string }>("SELECT count(*)::text AS n FROM public.journal_entries WHERE accounting_entity_id=$1", [w.aeA]);
      assert.equal(gl.rows[0]!.n, "0");
      const ledgerNet = await db.adminExec.query<{ n: string }>(
        "SELECT COALESCE(sum(p.amount_minor),0)::text AS n FROM public.postings p WHERE p.accounting_entity_id=$1",
        [w.aeA]
      );
      assert.equal(ledgerNet.rows[0]!.n, "0", "M47/M49 must reconcile to 0.00");
      await db.runner.withTransaction(async (tx) => {
        await tx.query("SELECT set_config('app.accounting_entity_id', $1, true)", [w.aeA]);
        for (const view of ["v_reconciliation_ar", "v_reconciliation_ap", "v_reconciliation_inventory", "v_reconciliation_cash", "v_reconciliation_fixed_assets"]) {
          const rows = (await tx.query<{ variance_minor: string }>(`SELECT variance_minor::text FROM public.${view}`)).rows;
          assert.ok(rows.length > 0, `${view} must return reconciliation rows`);
          assert.ok(rows.every((row) => row.variance_minor === "0"), `${view} must remain 0.00`);
        }
      });
      const auditRows = await db.adminExec.query<{ action: string }>(`SELECT action FROM public.audit_logs WHERE accounting_entity_id=$1 AND action IN ('site.created','site.updated','site.deactivated','attachment.uploaded','attachment.archived','attachment.purge_requested','attachment.purged')`, [w.aeA]);
      for (const action of ["site.created", "attachment.uploaded", "attachment.archived", "attachment.purge_requested", "attachment.purged"]) {
        assert.ok(auditRows.rows.some((row) => row.action === action), `Audit row ${action} must exist`);
      }

      // --- PR #34: M47 sites.version >= 1, direct SQL & REST 409/404, and P3 immediate=false / cancel ---
      await assert.rejects(
        () => db.adminExec.query(`UPDATE public.sites SET version = 0 WHERE accounting_entity_id=$1 AND id=$2`, [w.aeA, childId]),
        /chk_sites_version_positive|sites_version_check|23514/
      );

      // Direct SQL INSERT/UPDATE to inactive site_id and inactive parent_site_id
      await assert.rejects(
        () => db.adminExec.query(
          `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, parent_site_id, is_main, is_active)
           VALUES ($1,$2,'CHILD-INACT','Child Inactive',$3,false,true)`,
          [randomUUID(), w.aeA, childId]
        ),
        /SITE_PARENT_INACTIVE/
      );
      await assert.rejects(
        () => db.adminExec.query(
          `INSERT INTO public.warehouses (id, accounting_entity_id, site_id, code, name, status, allow_negative_stock, version, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
           VALUES ($1,$2,$3,'WH-INACT','WH Inactive','active',false,1,$4,'Owner',$4,'Owner')`,
          [randomUUID(), w.aeA, childId, w.owner]
        ),
        /SITE_INACTIVE/
      );

      // Direct SQL: a parent with an active child cannot be deactivated (DB guard, not only REST)
      await db.adminExec.query(`UPDATE public.entity_quotas SET max_sites = 50 WHERE accounting_entity_id = $1`, [w.aeA]);
      const guardParentId = randomUUID();
      const guardChildId = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, is_main, is_active)
         VALUES ($1,$2,'GUARD-P','Guard Parent',false,true)`,
        [guardParentId, w.aeA]
      );
      await db.adminExec.query(
        `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, parent_site_id, is_main, is_active)
         VALUES ($1,$2,'GUARD-C','Guard Child',$3,false,true)`,
        [guardChildId, w.aeA, guardParentId]
      );
      await assert.rejects(
        () => db.adminExec.query(`UPDATE public.sites SET is_active = false WHERE accounting_entity_id=$1 AND id=$2`, [w.aeA, guardParentId]),
        /SITE_HAS_ACTIVE_CHILDREN/
      );
      const guardRows = await db.adminExec.query<{ is_active: boolean }>(
        `SELECT is_active FROM public.sites WHERE accounting_entity_id=$1 AND id = ANY($2::uuid[])`,
        [w.aeA, [guardParentId, guardChildId]]
      );
      assert.deepEqual(guardRows.rows.map((r) => r.is_active), [true, true], "rejected deactivation must change nothing");
      // Child first, then parent: the legitimate order still works.
      for (const id of [guardChildId, guardParentId]) {
        await db.adminExec.query(`UPDATE public.sites SET is_active = false WHERE accounting_entity_id=$1 AND id=$2`, [w.aeA, id]);
      }

      // REST 409 SITE_INACTIVE and 404 SITE_NOT_FOUND
      const restInactiveWh = await command(app, "POST", `/api/v1/entities/${w.aeA}/warehouses`, w.aeA, "owner-token", {
        code: "WH-409", name: "WH 409", site_id: childId, allow_negative_stock: false,
      });
      assert.equal(restInactiveWh.status, 409);
      assert.equal(((restInactiveWh.json as Json)["error"] as { details?: { conflict_reason?: string } })?.details?.conflict_reason, "SITE_INACTIVE");

      const restMissingWh = await command(app, "POST", `/api/v1/entities/${w.aeA}/warehouses`, w.aeA, "owner-token", {
        code: "WH-404", name: "WH 404", site_id: randomUUID(), allow_negative_stock: false,
      });
      assert.equal(restMissingWh.status, 404);
      assert.equal(((restMissingWh.json as Json)["error"] as { details?: { reason?: string } })?.details?.reason, "SITE_NOT_FOUND");

      // M49: durable purge crash/resume, D2 target finalization guard, cancel, and immediate=false after expiry
      const m49Port = createPgSitesAttachmentsPort(db.runner);
      const up2Res = await app.request(`${base}?target_table=expenses&target_id=${w.expenseA}&file_name=durable.pdf`, {
        method: "POST",
        headers: { Authorization: "Bearer owner-token", "Content-Type": "application/pdf", "Idempotency-Key": "m49-up2-idem" },
        body: PDF,
      });
      assert.equal(up2Res.status, 201);
      const up2Json = (await up2Res.json()) as { data: { attachment: { id: string } } };
      const att2Id = up2Json.data.attachment.id;
      assert.equal((await command(app, "POST", `${base}/${att2Id}/archive`, w.aeA, "owner-token", {}, 1)).status, 200);

      // Crash after TX1 (before TX1b)
      await assert.rejects(
        () => m49Port.purgeAttachment({
          ctx: {
            actor: { user_id: w.owner, username: "m47_owner", display_name: "m47_owner", role_code: "owner" },
            workspaceId: w.wsA,
            entity: {
              accounting_entity_id: w.aeA,
              accounting_entity_name: "Entity",
              legal_entity_id: null,
              legal_entity_name: null,
              legal_registration_no: null,
              tax_registration_no: null,
              site_id: null,
              site_code: null,
              site_name: null,
              entity_timezone: "UTC",
            },
            firebaseUid: "fb-owner",
          },
          requestId: "req-crash-tx1",
          idempotencyKey: "m49-crash-tx1",
          requestHash: "hash-crash-tx1",
          attachmentId: att2Id,
          expectedVersion: 2,
          immediate: true,
          removeFile: async () => {},
          afterTx1: async () => { throw new Error("SIMULATED_CRASH_AFTER_TX1"); },
        }),
        /SIMULATED_CRASH_AFTER_TX1/
      );

      // D2 guard: target expense cannot be finalized while att2 is purge_pending
      await assert.rejects(
        () => db.adminExec.query(`UPDATE public.expenses SET status = 'rejected' WHERE accounting_entity_id=$1 AND id=$2`, [w.aeA, w.expenseA]),
        /ATTACHMENT_PURGE_PENDING/
      );

      // Set purge_after_utc in the past while purge_pending (purge_pending -> purge_pending is allowed), then cancel back to archived
      await db.adminExec.query(
        `UPDATE public.document_attachments SET purge_after_utc = now() - interval '1 hour' WHERE accounting_entity_id=$1 AND id=$2`,
        [w.aeA, att2Id]
      );

      // Cancel while stage='requested' succeeds (version is now 3)
      const cancelled = await command(app, "POST", `${base}/${att2Id}/purge/cancel`, w.aeA, "owner-token", {}, 3);
      assert.equal(cancelled.status, 200);
      assert.equal((cancelled.json.data!["attachment"] as { status: string }).status, "archived");

      // immediate=false must succeed now that purge_after_utc is in the past; simulate crash after removeFile before TX2
      let physicalDeletes = 0;
      await assert.rejects(
        () => m49Port.purgeAttachment({
          ctx: {
            actor: { user_id: w.owner, username: "m47_owner", display_name: "m47_owner", role_code: "owner" },
            workspaceId: w.wsA,
            entity: {
              accounting_entity_id: w.aeA,
              accounting_entity_name: "Entity",
              legal_entity_id: null,
              legal_entity_name: null,
              legal_registration_no: null,
              tax_registration_no: null,
              site_id: null,
              site_code: null,
              site_name: null,
              entity_timezone: "UTC",
            },
            firebaseUid: "fb-owner",
          },
          requestId: "req-crash-rm",
          idempotencyKey: "m49-crash-rm",
          requestHash: "hash-crash-rm",
          attachmentId: att2Id,
          expectedVersion: 4,
          immediate: false,
          removeFile: async (k: string) => { physicalDeletes += 1; await storage.deleteObject(k); },
          afterRemoveFile: async () => { throw new Error("SIMULATED_CRASH_AFTER_REMOVE"); },
        }),
        /SIMULATED_CRASH_AFTER_REMOVE/
      );
      assert.equal(physicalDeletes, 1);

      // Cancel must be rejected once purge_stage='deleting' (409)
      const cancelDeleting = await command(app, "POST", `${base}/${att2Id}/purge/cancel`, w.aeA, "owner-token", {}, 5);
      assert.equal(cancelDeleting.status, 409);

      // Expire lease in DB and resume via REST POST /purge with immediate=false -> succeeds once
      await db.adminExec.query(
        `UPDATE public.document_attachments SET purge_lease_expires_at_utc = now() - interval '5 seconds' WHERE accounting_entity_id=$1 AND id=$2`,
        [w.aeA, att2Id]
      );
      const resumed = await command(app, "POST", `${base}/${att2Id}/purge`, w.aeA, "owner-token", { immediate: false }, 5);
      assert.equal(resumed.status, 200);
      assert.equal((resumed.json.data!["attachment"] as { status: string }).status, "purged");

      // Direct SQL UPDATE to inactive parent_site_id, warehouses, and journal_drafts INSERT/UPDATE
      const activeSiteId = w.hqA;
      const whActiveId = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.warehouses (id, accounting_entity_id, site_id, code, name, status, allow_negative_stock, version, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES ($1,$2,$3,'WH-ACT','WH Active','active',false,1,$4,'Owner',$4,'Owner')`,
        [whActiveId, w.aeA, activeSiteId, w.owner]
      );
      await assert.rejects(
        () => db.adminExec.query(`UPDATE public.warehouses SET site_id = $3 WHERE accounting_entity_id=$1 AND id=$2`, [w.aeA, whActiveId, childId]),
        /SITE_INACTIVE/
      );
      await assert.rejects(
        () => db.adminExec.query(`UPDATE public.sites SET parent_site_id = $3 WHERE accounting_entity_id=$1 AND id=$2`, [w.aeA, activeSiteId, childId]),
        /SITE_PARENT_INACTIVE/
      );
      const jdActiveId = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.journal_drafts
           (id, accounting_entity_id, site_id, document_number, fiscal_period_id, entry_date, description, status,
            created_by_user_id, created_by_name, created_by_role, updated_by_user_id, updated_by_name)
         VALUES ($1,$2,$3,'JD-ACT',$4,'2026-01-01','Active JD','draft',$5,'Owner','owner',$5,'Owner')`,
        [jdActiveId, w.aeA, activeSiteId, w.fiscalPeriodA, w.owner]
      );
      await assert.rejects(
        () => db.adminExec.query(
          `INSERT INTO public.journal_drafts
             (id, accounting_entity_id, site_id, document_number, fiscal_period_id, entry_date, description, status,
              created_by_user_id, created_by_name, created_by_role, updated_by_user_id, updated_by_name)
           VALUES ($1,$2,$3,'JD-INACT',$4,'2026-01-01','Inactive JD','draft',$5,'Owner','owner',$5,'Owner')`,
          [randomUUID(), w.aeA, childId, w.fiscalPeriodA, w.owner]
        ),
        /SITE_INACTIVE/
      );
      await assert.rejects(
        () => db.adminExec.query(`UPDATE public.journal_drafts SET site_id = $3 WHERE accounting_entity_id=$1 AND id=$2`, [w.aeA, jdActiveId, childId]),
        /SITE_INACTIVE/
      );

      // M49 D2 guard across ALL 7 target tables
      const workOrderD2Id = randomUUID();
      const projectD2Id = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.work_orders (id, accounting_entity_id, work_order_number, title, scheduled_date, currency_code, status, created_by_user_id, updated_by_user_id)
         VALUES ($1,$2,'WO-D2','WO D2','2026-01-01','SAR','open',$3,$3)`,
        [workOrderD2Id, w.aeA, w.owner]
      );
      await db.adminExec.query(
        `INSERT INTO public.projects (id, accounting_entity_id, project_code, name, currency_code, status)
         VALUES ($1,$2,'P-D2','P D2','SAR','active')`,
        [projectD2Id, w.aeA]
      );
      const d2Targets: Array<{ table: string; id: string; finalStatus: string }> = [
        { table: "sales_invoices", id: w.salesInvoiceA, finalStatus: "posted" },
        { table: "supplier_invoices", id: w.supplierInvoiceA, finalStatus: "posted" },
        { table: "sales_orders", id: w.salesOrderA, finalStatus: "cancelled" },
        { table: "purchase_orders", id: w.purchaseOrderA, finalStatus: "cancelled" },
        { table: "expenses", id: w.expenseA, finalStatus: "rejected" },
        { table: "work_orders", id: workOrderD2Id, finalStatus: "cancelled" },
        { table: "projects", id: projectD2Id, finalStatus: "cancelled" },
      ];
      for (const tgt of d2Targets) {
        const upD2 = await app.request(`${base}?target_table=${tgt.table}&target_id=${tgt.id}&file_name=d2-${tgt.table}.pdf`, {
          method: "POST",
          headers: { Authorization: "Bearer owner-token", "Content-Type": "application/pdf", "Idempotency-Key": `d2-up-${tgt.table}` },
          body: PDF,
        });
        assert.equal(upD2.status, 201, `upload for D2 ${tgt.table}`);
        const attD2Id = ((await upD2.json()) as { data: { attachment: { id: string } } }).data.attachment.id;
        assert.equal((await command(app, "POST", `${base}/${attD2Id}/archive`, w.aeA, "owner-token", {}, 1)).status, 200);
        await assert.rejects(
          () => m49Port.purgeAttachment({
            ctx: {
              actor: { user_id: w.owner, username: "m47_owner", display_name: "m47_owner", role_code: "owner" },
              workspaceId: w.wsA,
              entity: {
                accounting_entity_id: w.aeA, accounting_entity_name: "Entity",
                legal_entity_id: null, legal_entity_name: null, legal_registration_no: null, tax_registration_no: null,
                site_id: null, site_code: null, site_name: null, entity_timezone: "UTC",
              },
              firebaseUid: "fb-owner",
            },
            requestId: `req-d2-${tgt.table}`,
            idempotencyKey: `idem-d2-${tgt.table}`,
            requestHash: `hash-d2-${tgt.table}`,
            attachmentId: attD2Id,
            expectedVersion: 2,
            immediate: true,
            removeFile: async () => {},
            afterTx1: async () => { throw new Error("D2_STOP_AFTER_TX1"); },
          }),
          /D2_STOP_AFTER_TX1/
        );
        await assert.rejects(
          () => db.adminExec.query(
            `UPDATE public.${tgt.table} SET status = $3 WHERE accounting_entity_id = $1 AND id = $2`,
            [w.aeA, tgt.id, tgt.finalStatus]
          ),
          /ATTACHMENT_PURGE_PENDING/,
          `D2 must block finalizing ${tgt.table} while attachment is purge_pending`
        );
        assert.equal((await command(app, "POST", `${base}/${attD2Id}/purge/cancel`, w.aeA, "owner-token", {}, 3)).status, 200);
      }

      // M49 Idempotency 4 cases, old/expired token rejection, RBAC loss + 2nd admin resume, Tenant isolation
      const up3Res = await app.request(`${base}?target_table=projects&target_id=${projectD2Id}&file_name=idem-matrix.pdf`, {
        method: "POST",
        headers: { Authorization: "Bearer owner-token", "Content-Type": "application/pdf", "Idempotency-Key": "m49-up3-idem" },
        body: PDF,
      });
      assert.equal(up3Res.status, 201);
      const att3Id = ((await up3Res.json()) as { data: { attachment: { id: string } } }).data.attachment.id;
      assert.equal((await command(app, "POST", `${base}/${att3Id}/archive`, w.aeA, "owner-token", {}, 1)).status, 200);
      await assert.rejects(
        () => m49Port.purgeAttachment({
          ctx: {
            actor: { user_id: w.owner, username: "m47_owner", display_name: "m47_owner", role_code: "owner" },
            workspaceId: w.wsA,
            entity: {
              accounting_entity_id: w.aeA, accounting_entity_name: "Entity",
              legal_entity_id: null, legal_entity_name: null, legal_registration_no: null, tax_registration_no: null,
              site_id: null, site_code: null, site_name: null, entity_timezone: "UTC",
            },
            firebaseUid: "fb-owner",
          },
          requestId: "req-idem-1",
          idempotencyKey: "m49-idem-k1",
          requestHash: "hash-k1",
          attachmentId: att3Id,
          expectedVersion: 2,
          immediate: true,
          removeFile: async () => {},
          afterTx1: async () => { throw new Error("STOP_AFTER_TX1_IDEM"); },
        }),
        /STOP_AFTER_TX1_IDEM/
      );
      // 1) Same key + same hash during active lease -> 409 ATTACHMENT_PURGE_IN_PROGRESS
      const sameKeySameHash = await command(app, "POST", `${base}/${att3Id}/purge`, w.aeA, "owner-token", { immediate: true }, 3, "m49-idem-k1");
      assert.equal(sameKeySameHash.status, 409);
      // 2) Same key + different hash during active lease -> 409 IDEMPOTENCY_CONFLICT
      const sameKeyDiffHash = await command(app, "POST", `${base}/${att3Id}/purge`, w.aeA, "owner-token", { immediate: false }, 3, "m49-idem-k1");
      assert.equal(sameKeyDiffHash.status, 409);
      // 3) Different key during active lease -> 409 ATTACHMENT_PURGE_IN_PROGRESS
      const diffKeyActive = await command(app, "POST", `${base}/${att3Id}/purge`, w.aeA, "owner-token", { immediate: true }, 3, "m49-idem-k2");
      assert.equal(diffKeyActive.status, 409);
      // Old/wrong token & superseded token1 rejected by fn_m49_reclaim_attachment_with_token; token2 succeeds once
      const t1Row = await db.adminExec.query<{ purge_token: string }>(
        `SELECT purge_token::text AS purge_token FROM public.document_attachments WHERE accounting_entity_id=$1 AND id=$2`,
        [w.aeA, att3Id]
      );
      const token1 = t1Row.rows[0]!.purge_token;
      await assert.rejects(
        () => withTenantAppTransaction(db.runner, w.aeA, async (tx) => {
          await tx.query("SELECT public.fn_m49_reclaim_attachment_with_token($1::uuid, $2::uuid)", [att3Id, randomUUID()]);
        }, w.owner),
        /ATTACHMENT_PURGE_LEASE_MISMATCH/
      );
      // RBAC: operator cannot resume (403); cross-tenant ownerB cannot resume (404)
      assert.equal((await command(app, "POST", `${base}/${att3Id}/purge`, w.aeA, "operator-token", { immediate: true }, 3)).status, 403);
      assert.equal((await command(app, "POST", `${base}/${att3Id}/purge`, w.aeA, "ownerb-token", { immediate: true }, 3)).status, 404);

      // Expire lease, prove same key + different payload/expectedVersion still returns 409 IDEMPOTENCY_CONFLICT,
      // then take over with token2 (crash after removeFile), prove token1 is rejected and token2 succeeds once
      await db.adminExec.query(
        `UPDATE public.document_attachments SET purge_lease_expires_at_utc = now() - interval '5 seconds' WHERE accounting_entity_id=$1 AND id=$2`,
        [w.aeA, att3Id]
      );
      const sameKeyDiffHashExpired = await command(app, "POST", `${base}/${att3Id}/purge`, w.aeA, "owner-token", { immediate: false }, 99, "m49-idem-k1");
      assert.equal(sameKeyDiffHashExpired.status, 409);
      assert.equal((sameKeyDiffHashExpired.json as { error?: { code?: string } }).error?.code, "IDEMPOTENCY_CONFLICT");
      await assert.rejects(
        () => m49Port.purgeAttachment({
          ctx: {
            actor: { user_id: w.owner, username: "m47_owner", display_name: "m47_owner", role_code: "owner" },
            workspaceId: w.wsA,
            entity: {
              accounting_entity_id: w.aeA, accounting_entity_name: "Entity",
              legal_entity_id: null, legal_entity_name: null, legal_registration_no: null, tax_registration_no: null,
              site_id: null, site_code: null, site_name: null, entity_timezone: "UTC",
            },
            firebaseUid: "fb-owner",
          },
          requestId: "req-idem-token2",
          idempotencyKey: "m49-idem-token2",
          requestHash: "hash-token2",
          attachmentId: att3Id,
          expectedVersion: 3,
          immediate: true,
          removeFile: async (k: string) => { await storage.deleteObject(k); },
          afterRemoveFile: async () => { throw new Error("STOP_AFTER_RM_TOKEN2"); },
        }),
        /STOP_AFTER_RM_TOKEN2/
      );
      const t2Row = await db.adminExec.query<{ purge_token: string }>(
        `SELECT purge_token::text AS purge_token FROM public.document_attachments WHERE accounting_entity_id=$1 AND id=$2`,
        [w.aeA, att3Id]
      );
      const token2 = t2Row.rows[0]!.purge_token;
      assert.notEqual(token2, token1);
      await assert.rejects(
        () => withTenantAppTransaction(db.runner, w.aeA, async (tx) => {
          await tx.query("SELECT public.fn_m49_reclaim_attachment_with_token($1::uuid, $2::uuid)", [att3Id, token1]);
        }, w.owner),
        /ATTACHMENT_PURGE_LEASE_MISMATCH/
      );
      const reclaimedWithToken2 = await withTenantAppTransaction(db.runner, w.aeA, async (tx) => {
        const r = await tx.query<{ released: string }>(
          "SELECT public.fn_m49_reclaim_attachment_with_token($1::uuid, $2::uuid)::text AS released",
          [att3Id, token2]
        );
        return r.rows[0]!.released;
      }, w.owner);
      assert.equal(reclaimedWithToken2, String(PDF.length));

      // Requester loses admin/owner role after TX1 -> same user gets 403 on resume; another owner resumes and is audited
      const up4Res = await app.request(`${base}?target_table=projects&target_id=${projectD2Id}&file_name=role-revoke.pdf`, {
        method: "POST",
        headers: { Authorization: "Bearer owner-token", "Content-Type": "application/pdf", "Idempotency-Key": "m49-up4-idem" },
        body: PDF,
      });
      assert.equal(up4Res.status, 201);
      const att4Id = ((await up4Res.json()) as { data: { attachment: { id: string } } }).data.attachment.id;
      assert.equal((await command(app, "POST", `${base}/${att4Id}/archive`, w.aeA, "owner-token", {}, 1)).status, 200);
      await db.adminExec.query(
        `UPDATE public.accounting_entity_memberships SET role_code = 'admin' WHERE accounting_entity_id=$1 AND principal_id=$2`,
        [w.aeA, w.operator]
      );
      try {
        await assert.rejects(
          () => runWithIdentity(() => {
            setVerifiedIdentity({ firebaseUid: "fb-operator" });
            return m49Port.purgeAttachment({
              ctx: {
                actor: { user_id: w.operator, username: "m47_operator", display_name: "m47_operator", role_code: "admin" },
                workspaceId: w.wsA,
                entity: {
                  accounting_entity_id: w.aeA, accounting_entity_name: "Entity",
                  legal_entity_id: null, legal_entity_name: null, legal_registration_no: null, tax_registration_no: null,
                  site_id: null, site_code: null, site_name: null, entity_timezone: "UTC",
                },
                firebaseUid: "fb-operator",
              },
              requestId: "req-role-revoke-1",
              idempotencyKey: "m49-role-rev-1",
              requestHash: "hash-role-rev-1",
              attachmentId: att4Id,
              expectedVersion: 2,
              immediate: true,
              removeFile: async () => {},
              afterTx1: async () => { throw new Error("STOP_ROLE_REVOKE"); },
            });
          }),
          /STOP_ROLE_REVOKE/
        );
        await db.adminExec.query(
          `UPDATE public.accounting_entity_memberships SET role_code = 'viewer' WHERE accounting_entity_id=$1 AND principal_id=$2`,
          [w.aeA, w.operator]
        );
        assert.equal((await command(app, "POST", `${base}/${att4Id}/purge`, w.aeA, "operator-token", { immediate: true }, 3)).status, 403);
        await db.adminExec.query(
          `UPDATE public.document_attachments SET purge_lease_expires_at_utc = now() - interval '5 seconds' WHERE accounting_entity_id=$1 AND id=$2`,
          [w.aeA, att4Id]
        );
        const ownerResume = await command(app, "POST", `${base}/${att4Id}/purge`, w.aeA, "owner-token", { immediate: true }, 3, "m49-owner-resume-4");
        assert.equal(ownerResume.status, 200);
        assert.equal((ownerResume.json.data!["attachment"] as { status: string }).status, "purged");
        const resumeAudit = await db.adminExec.query<{ actor_user_id: string }>(
          `SELECT actor_user_id FROM public.audit_logs WHERE accounting_entity_id=$1 AND entity_id=$2 AND action='attachment.purge_resumed'`,
          [w.aeA, att4Id]
        );
        assert.equal(resumeAudit.rows[0]?.actor_user_id, w.owner);
      } finally {
        await db.adminExec.query(
          `UPDATE public.accounting_entity_memberships SET role_code = 'operator' WHERE accounting_entity_id=$1 AND principal_id=$2`,
          [w.aeA, w.operator]
        );
      }

      // Real 2-connection TCP concurrency tests (PG16/17): 0 deadlocks (40P01)
      const connStr = (db.pool as unknown as { options?: { connectionString?: string } } | null)?.options?.connectionString;
      if (db.mode === "tcp-pg-pool" && connStr) {
        // Concurrent purge on same attachment -> 1 succeeds, 1 conflicts (no double reclaim)
        const upConcRes = await app.request(`${base}?target_table=projects&target_id=${projectD2Id}&file_name=conc.pdf`, {
          method: "POST",
          headers: { Authorization: "Bearer owner-token", "Content-Type": "application/pdf", "Idempotency-Key": "m49-conc-up" },
          body: PDF,
        });
        assert.equal(upConcRes.status, 201);
        const concAttId = ((await upConcRes.json()) as { data: { attachment: { id: string } } }).data.attachment.id;
        assert.equal((await command(app, "POST", `${base}/${concAttId}/archive`, w.aeA, "owner-token", {}, 1)).status, 200);
        const [cp1, cp2] = await Promise.all([
          command(app, "POST", `${base}/${concAttId}/purge`, w.aeA, "owner-token", { immediate: true }, 2, "m49-conc-1"),
          command(app, "POST", `${base}/${concAttId}/purge`, w.aeA, "owner-token", { immediate: true }, 2, "m49-conc-2"),
        ]);
        const concStatuses = [cp1.status, cp2.status].sort((a, b) => a - b);
        assert.deepEqual(concStatuses, [200, 409]);

        const c1 = new Client({ connectionString: connStr });
        const c2 = new Client({ connectionString: connStr });
        await c1.connect();
        await c2.connect();
        try {
          const c1Pid = (await c1.query<{ pid: number }>(`SELECT pg_backend_pid() AS pid`)).rows[0]!.pid;
          const c2Pid = (await c2.query<{ pid: number }>(`SELECT pg_backend_pid() AS pid`)).rows[0]!.pid;
          const waitForBlockingPid = async (blockedPid: number, blockerPid: number): Promise<void> => {
            const deadline = Date.now() + 5000;
            while (Date.now() < deadline) {
              const res = await db.pool.query<{ pids: number[] }>(
                `SELECT pg_blocking_pids($1::int) AS pids`,
                [blockedPid]
              );
              if ((res.rows[0]?.pids ?? []).includes(blockerPid)) {
                return;
              }
              await new Promise((resolve) => setTimeout(resolve, 25));
            }
            throw new Error(`Timed out waiting for pid ${blockerPid} to block pid ${blockedPid}`);
          };

          await db.adminExec.query(`UPDATE public.entity_quotas SET max_sites = 50 WHERE accounting_entity_id = $1`, [w.aeA]);
          for (let iter = 0; iter < 5; iter += 1) {
            // 1) Operational site_id assignment vs deactivateSite (direction A: deactivate commits first -> assignment rejects SITE_INACTIVE, 0 40P01)
            const raceSiteId = randomUUID();
            await db.adminExec.query(
              `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, is_main, is_active, version)
               VALUES ($1,$2,$3,'Race Site',false,true,1)`,
              [raceSiteId, w.aeA, `M47-LOCK-RACE-${iter}`]
            );
            await c1.query("BEGIN");
            await c1.query("SELECT set_config('app.accounting_entity_id', $1, true)", [w.aeA]);
            await c1.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["m47_site_tree:global"]);
            await c1.query(`UPDATE public.sites SET is_active = false, version = version + 1 WHERE accounting_entity_id=$1 AND id=$2`, [w.aeA, raceSiteId]);

            await c2.query("BEGIN");
            await c2.query("SELECT set_config('app.accounting_entity_id', $1, true)", [w.aeA]);
            const p2 = c2.query(
              `INSERT INTO public.warehouses (id, accounting_entity_id, site_id, code, name, status, allow_negative_stock, version, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
               VALUES ($1,$2,$3,$4,'WH Race','active',false,1,$5,'Owner',$5,'Owner')`,
              [randomUUID(), w.aeA, raceSiteId, `M47-LOCK-WH-${iter}`, w.owner]
            );
            const p2Rejected = assert.rejects(p2, /SITE_INACTIVE/);
            await waitForBlockingPid(c2Pid, c1Pid);
            await c1.query("COMMIT");
            await p2Rejected;
            await c2.query("ROLLBACK");

            // 2) createSite(parent) vs deactivateSite(parent): deactivate commits first -> createSite rejects SITE_PARENT_INACTIVE (0 40P01)
            const parentRaceId = randomUUID();
            await db.adminExec.query(
              `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, is_main, is_active, version)
               VALUES ($1,$2,$3,'Parent Race',false,true,1)`,
              [parentRaceId, w.aeA, `M47-LOCK-PRACE-${iter}`]
            );
            await c1.query("BEGIN");
            await c1.query("SELECT set_config('app.accounting_entity_id', $1, true)", [w.aeA]);
            await c1.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["m47_site_tree:global"]);
            await c1.query(`UPDATE public.sites SET is_active = false, version = version + 1 WHERE accounting_entity_id=$1 AND id=$2`, [w.aeA, parentRaceId]);

            await c2.query("BEGIN");
            await c2.query("SELECT set_config('app.accounting_entity_id', $1, true)", [w.aeA]);
            const childInsert = c2.query(
              `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, parent_site_id, is_main, is_active, version)
               VALUES ($1,$2,$3,'Child Race',$4,false,true,1)`,
              [randomUUID(), w.aeA, `M47-LOCK-CRACE-${iter}`, parentRaceId]
            );
            const childInsertRejected = assert.rejects(childInsert, /SITE_PARENT_INACTIVE/);
            await waitForBlockingPid(c2Pid, c1Pid);
            await c1.query("COMMIT");
            await childInsertRejected;
            await c2.query("ROLLBACK");

            // Reverse direction 1: assignment commits first -> deactivateSite rejects 409 SITE_IN_USE (0 40P01)
            const raceSiteRevId = randomUUID();
            await db.adminExec.query(
              `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, is_main, is_active, version)
               VALUES ($1,$2,$3,'Race Rev',false,true,1)`,
              [raceSiteRevId, w.aeA, `M47-LOCK-RREV-${iter}`]
            );
            await c1.query("BEGIN");
            await c1.query("SELECT set_config('app.accounting_entity_id', $1, true)", [w.aeA]);
            await c1.query(
              `INSERT INTO public.warehouses (id, accounting_entity_id, site_id, code, name, status, allow_negative_stock, version, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
               VALUES ($1,$2,$3,$4,'WH Race Rev','active',false,1,$5,'Owner',$5,'Owner')`,
              [randomUUID(), w.aeA, raceSiteRevId, `M47-LOCK-WHREV-${iter}`, w.owner]
            );
            await c1.query("COMMIT");
            const deactRev = await command(app, "POST", `/api/v1/entities/${w.aeA}/sites/${raceSiteRevId}/deactivate`, w.aeA, "owner-token", {}, 1);
            assert.equal(deactRev.status, 409);

            // Reverse direction 2: child createSite commits first -> parent deactivateSite rejects 409 (0 40P01)
            const parentRevId = randomUUID();
            await db.adminExec.query(
              `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, is_main, is_active, version)
               VALUES ($1,$2,$3,'Parent Rev',false,true,1)`,
              [parentRevId, w.aeA, `M47-LOCK-PREV-${iter}`]
            );
            const childRev = await command(app, "POST", `/api/v1/entities/${w.aeA}/sites`, w.aeA, "owner-token", {
              code: `M47-LOCK-CREV-${iter}`, display_name: "Child Rev", parent_site_id: parentRevId, is_main: false,
            });
            assert.equal(childRev.status, 201);
            const deactParentRev = await command(app, "POST", `/api/v1/entities/${w.aeA}/sites/${parentRevId}/deactivate`, w.aeA, "owner-token", {}, 1);
            assert.equal(deactParentRev.status, 409);
          }

          // 3) D2 race in both directions: TX1 before finalization AND finalization before TX1
          const d2RaceUp = await app.request(`${base}?target_table=projects&target_id=${projectD2Id}&file_name=d2race.pdf`, {
            method: "POST",
            headers: { Authorization: "Bearer owner-token", "Content-Type": "application/pdf", "Idempotency-Key": "m49-d2-race-up" },
            body: PDF,
          });
          assert.equal(d2RaceUp.status, 201);
          const d2RaceAttId = ((await d2RaceUp.json()) as { data: { attachment: { id: string } } }).data.attachment.id;
          assert.equal((await command(app, "POST", `${base}/${d2RaceAttId}/archive`, w.aeA, "owner-token", {}, 1)).status, 200);

          await c1.query("BEGIN");
          await c1.query("SELECT set_config('app.accounting_entity_id', $1, true)", [w.aeA]);
          await c1.query(`SELECT id FROM public.projects WHERE accounting_entity_id=$1 AND id=$2 FOR SHARE`, [w.aeA, projectD2Id]);
          await c1.query(
            `UPDATE public.document_attachments
                SET status='purge_pending', purge_stage='requested', purge_token=$3::uuid,
                    purge_lease_expires_at_utc = now() + interval '30 seconds',
                    purge_requested_at_utc = now(), purge_requested_by_user_id = $4::uuid, version = version + 1
              WHERE accounting_entity_id=$1 AND id=$2`,
            [w.aeA, d2RaceAttId, randomUUID(), w.owner]
          );
          await c2.query("BEGIN");
          await c2.query("SELECT set_config('app.accounting_entity_id', $1, true)", [w.aeA]);
          const finalizeRace = c2.query(`UPDATE public.projects SET status='cancelled' WHERE accounting_entity_id=$1 AND id=$2`, [w.aeA, projectD2Id]);
          const finalizeRaceRejected = assert.rejects(finalizeRace, /ATTACHMENT_PURGE_PENDING/);
          await waitForBlockingPid(c2Pid, c1Pid);
          await c1.query("COMMIT");
          await finalizeRaceRejected;
          await c2.query("ROLLBACK");

          // Reverse direction 3: finalization commits first -> TX1 purge rejects 409
          assert.equal((await command(app, "POST", `${base}/${d2RaceAttId}/purge/cancel`, w.aeA, "owner-token", {}, 3)).status, 200);
          await c1.query("BEGIN");
          await c1.query("SELECT set_config('app.accounting_entity_id', $1, true)", [w.aeA]);
          await c1.query(`UPDATE public.projects SET status='cancelled' WHERE accounting_entity_id=$1 AND id=$2`, [w.aeA, projectD2Id]);
          const purgeAfterFinal = command(app, "POST", `${base}/${d2RaceAttId}/purge`, w.aeA, "owner-token", { immediate: true }, 4, "m49-d2-rev");
          await c1.query("COMMIT");
          assert.equal((await purgeAfterFinal).status, 409);
        } finally {
          await c1.end().catch(() => {});
          await c2.end().catch(() => {});
        }
      }

      // P3 Audit verification for all M47/M49 lifecycle events
      const allAuditRows = await db.adminExec.query<{ action: string }>(
        `SELECT DISTINCT action FROM public.audit_logs WHERE accounting_entity_id=$1`,
        [w.aeA]
      );
      for (const expectedAction of [
        "site.created",
        "site.updated",
        "site.deactivated",
        "attachment.purge_requested",
        "attachment.purge_cancelled",
        "attachment.purge_resumed",
        "attachment.purged",
      ]) {
        assert.ok(allAuditRows.rows.some((r) => r.action === expectedAction), `Missing audit action ${expectedAction}`);
      }

      // P1 M49 guard & column-level UPDATE privilege tests under SET LOCAL ROLE mizan_app
      const guardUp = await app.request(`${base}?target_table=projects&target_id=${projectD2Id}&file_name=guard.pdf`, {
        method: "POST",
        headers: { Authorization: "Bearer owner-token", "Content-Type": "application/pdf", "Idempotency-Key": "m49-guard-up-1" },
        body: PDF,
      });
      // projectD2Id is cancelled, so use an open project for guard tests
      assert.equal(guardUp.status, 409);

      const openProjRes = await command(app, "POST", `/api/v1/entities/${w.aeA}/projects`, w.aeA, "owner-token", {
        project_code: "PRJ-GUARD-1", name: "Guard Project", currency_code: "SAR",
      });
      assert.equal(openProjRes.status, 201);
      const openProjId = String((openProjRes.json.data!["project"] as { id: string }).id);
      const guardAttRes = await app.request(`${base}?target_table=projects&target_id=${openProjId}&file_name=guard.pdf`, {
        method: "POST",
        headers: { Authorization: "Bearer owner-token", "Content-Type": "application/pdf", "Idempotency-Key": "m49-guard-up-2" },
        body: PDF,
      });
      assert.equal(guardAttRes.status, 201);
      const guardAttId = ((await guardAttRes.json()) as { data: { attachment: { id: string } } }).data.attachment.id;
      assert.equal((await command(app, "POST", `${base}/${guardAttId}/archive`, w.aeA, "owner-token", {}, 1)).status, 200);

      // Move to purge_pending + deleting with an active lease via afterTx1b hook
      await m49Port.purgeAttachment({
        ctx: {
          firebaseUid: "fb-owner",
          actor: { user_id: w.owner, username: "m47_owner", display_name: "m47_owner", role_code: "owner" },
          workspaceId: w.wsA,
          entity: {
            accounting_entity_id: w.aeA,
            accounting_entity_name: "Entity",
            legal_entity_id: null,
            legal_entity_name: null,
            legal_registration_no: null,
            tax_registration_no: null,
            site_id: null,
            site_code: null,
            site_name: null,
            entity_timezone: "UTC",
          },
        },
        attachmentId: guardAttId,
        expectedVersion: 2,
        immediate: true,
        idempotencyKey: "m49-guard-purge-1",
        requestHash: "a".repeat(64),
        requestId: randomUUID(),
        removeFile: async () => {},
        afterTx1b: async () => {
          // 0) Prove mizan_app with signed tenant context sees the row in purge_pending + deleting + active lease
          await withTenantAppTransaction(db.runner, w.aeA, async (tx) => {
            await tx.query("SET LOCAL ROLE mizan_app");
            const vis = await tx.query<{ status: string; purge_stage: string | null; lease_active: boolean }>(
              `SELECT status, purge_stage, (purge_lease_expires_at_utc > now()) AS lease_active
                 FROM public.document_attachments
                WHERE accounting_entity_id = $1 AND id = $2`,
              [w.aeA, guardAttId]
            );
            assert.equal(vis.rows.length, 1);
            assert.equal(vis.rows[0]!.status, "purge_pending");
            assert.equal(vis.rows[0]!.purge_stage, "deleting");
            assert.equal(vis.rows[0]!.lease_active, true);
          });

          // 1) purge_stage = 'deleting' -> 'requested' rejected by fn_m49_guard_attachment
          await assert.rejects(
            () => withTenantAppTransaction(db.runner, w.aeA, async (tx) => {
              await tx.query("SET LOCAL ROLE mizan_app");
              await tx.query(
                `UPDATE public.document_attachments SET purge_stage = 'requested' WHERE accounting_entity_id=$1 AND id=$2`,
                [w.aeA, guardAttId]
              );
            }),
            /ATTACHMENT_INVALID_TRANSITION/
          );

          // 2) status = 'archived', purge_stage = NULL from 'deleting' rejected
          await assert.rejects(
            () => withTenantAppTransaction(db.runner, w.aeA, async (tx) => {
              await tx.query("SET LOCAL ROLE mizan_app");
              await tx.query(
                `UPDATE public.document_attachments SET status = 'archived', purge_stage = NULL WHERE accounting_entity_id=$1 AND id=$2`,
                [w.aeA, guardAttId]
              );
            }),
            /ATTACHMENT_INVALID_TRANSITION/
          );

          // 3) purge_token mutation during active lease rejected
          await assert.rejects(
            () => withTenantAppTransaction(db.runner, w.aeA, async (tx) => {
              await tx.query("SET LOCAL ROLE mizan_app");
              await tx.query(
                `UPDATE public.document_attachments SET purge_token = $3::uuid WHERE accounting_entity_id=$1 AND id=$2`,
                [w.aeA, guardAttId, randomUUID()]
              );
            }),
            /ATTACHMENT_PURGE_IN_PROGRESS/
          );

          // 4) Non-lifecycle column UPDATE (size_bytes) rejected with 42501 permission denied
          await assert.rejects(
            () => withTenantAppTransaction(db.runner, w.aeA, async (tx) => {
              await tx.query("SET LOCAL ROLE mizan_app");
              await tx.query(
                `UPDATE public.document_attachments SET size_bytes = 1 WHERE accounting_entity_id=$1 AND id=$2`,
                [w.aeA, guardAttId]
              );
            }),
            (err: unknown) => (err as { code?: string })?.code === "42501"
          );
        },
      });

      const rls = await db.adminExec.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace
          WHERE s.nspname='public' AND c.relkind IN ('r','p') AND c.relrowsecurity AND c.relforcerowsecurity`
      );
      assert.equal(rls.rows[0]!.n, "152");
    } finally {
      await db.close();
      if (migrationRoleName && maintenanceConnectionString) {
        const cleanupClient = new Client({ connectionString: maintenanceConnectionString });
        await cleanupClient.connect();
        try {
          await cleanupClient.query(`REVOKE mizan_owner FROM "${migrationRoleName}"`);
          await cleanupClient.query(`DROP ROLE IF EXISTS "${migrationRoleName}"`);
        } finally {
          await cleanupClient.end();
        }
      }
      await Promise.all(temporaryMigrationDirs.map((dir) => rm(dir, { recursive: true, force: true })));
    }
  });
});
