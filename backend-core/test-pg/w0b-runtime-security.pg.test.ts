import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { hardenPostgresConnectionString } from "../src/db/pg-connection-url.js";
import { describe, it } from "node:test";
import { DEFAULT_MIGRATIONS_DIR, runForwardOnlyMigrations, type SqlExecutor } from "../src/db/pg-migrator.js";
import { createIsolatedDb, type IsolatedDb } from "./isolated-db.js";
import { assertSafeRuntimeRole } from "../src/db/runtime-role-check.js";
import { installDbContext, loadDbContextKey, signForTransaction } from "../src/security/db-context.js";

function runProvisioner(env: NodeJS.ProcessEnv): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "scripts/provision-db-context-key.ts"], {
      cwd: process.cwd(),
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

function clientExecutor(client: Client): SqlExecutor {
  return {
    async query<Row = Record<string, unknown>>(text: string, params?: readonly unknown[]) {
      const result = await client.query(text, params ? [...params] : undefined);
      return { rows: result.rows as readonly Row[], rowCount: result.rowCount };
    },
  };
}

function connectionUrl(base: string, username: string, password: string): string {
  const url = new URL(base);
  url.username = username;
  url.password = password;
  return url.toString();
}

describe("W0-B — runtime-role guard, SECURITY DEFINER ownership, and key provisioner (PG16/PG17)", () => {
  it("proves all W0-B database-role and provisioning invariants on live PostgreSQL 16/17", async (t) => {
    if (!process.env["DATABASE_URL"]) {
      t.skip("This suite requires the live PostgreSQL 16/17 matrix; embedded PGlite is not a substitute.");
      return;
    }

    const db: IsolatedDb = await createIsolatedDb("w0b_security", { poolMax: 12 });
    const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
    const directRole = "w0b_direct_" + suffix;
    const indirectRole = "w0b_indirect_" + suffix;
    const groupRole = "w0b_group_" + suffix;
    const migratorRole = "w0b_migrator_" + suffix;
    const restrictedOwner = "w0b_restricted_" + suffix;
    const safePassword = randomUUID().replace(/-/g, "");
    const directPassword = randomUUID().replace(/-/g, "");
    const indirectPassword = randomUUID().replace(/-/g, "");
    const tempRoot = await mkdtemp(join(tmpdir(), "mizan-w0b-provision-"));
    const admin = db.adminExec;
    const pool = db.pool;
    if (!pool) {
      await db.close();
      t.skip("A TCP PostgreSQL connection is required.");
      return;
    }
    const baseUrl = (pool as unknown as { options: { connectionString: string } }).options.connectionString;
    let appClient: Client | undefined;
    let directClient: Client | undefined;
    let indirectClient: Client | undefined;
    try {
      await runForwardOnlyMigrations(admin, DEFAULT_MIGRATIONS_DIR);

      // 1. Safe mizan_app login role: no privileged direct or transitive memberships.
      await admin.query("ALTER ROLE mizan_app LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '" + safePassword + "'");
      await admin.query("GRANT CONNECT ON DATABASE " + new URL(baseUrl).pathname.slice(1) + " TO mizan_app");
      appClient = new Client({ connectionString: hardenPostgresConnectionString(connectionUrl(baseUrl, "mizan_app", safePassword)) });
      await appClient.connect();
      const safeIdentity = await appClient.query("SELECT session_user, current_user");
      assert.equal(safeIdentity.rows[0]?.session_user, "mizan_app");
      assert.equal(safeIdentity.rows[0]?.current_user, "mizan_app");
      await assertSafeRuntimeRole(clientExecutor(appClient) as never);
      await appClient.end();
      appClient = undefined;

      // 2. Direct BYPASSRLS must fail.
      const directPasswordSql = directPassword;
      await admin.query("CREATE ROLE " + directRole + " LOGIN NOSUPERUSER BYPASSRLS PASSWORD '" + directPasswordSql + "'");
      directClient = new Client({ connectionString: hardenPostgresConnectionString(connectionUrl(baseUrl, directRole, directPassword)) });
      await directClient.connect();
      await assert.rejects(() => assertSafeRuntimeRole(clientExecutor(directClient!) as never), /UNSAFE_DATABASE_ROLE/);
      await directClient.end();
      directClient = undefined;

      // 3. A non-inheriting login that can SET ROLE to a BYPASSRLS group is still unsafe.
      await admin.query("CREATE ROLE " + groupRole + " NOLOGIN NOSUPERUSER BYPASSRLS");
      await admin.query("CREATE ROLE " + indirectRole + " LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS PASSWORD '" + indirectPassword + "'");
      await admin.query("GRANT " + groupRole + " TO " + indirectRole);
      indirectClient = new Client({ connectionString: hardenPostgresConnectionString(connectionUrl(baseUrl, indirectRole, indirectPassword)) });
      await indirectClient.connect();
      await assert.rejects(() => assertSafeRuntimeRole(clientExecutor(indirectClient!) as never), /UNSAFE_DATABASE_ROLE/);
      await indirectClient.end();
      indirectClient = undefined;

      // 4. Apply all W0-B SECURITY DEFINER functions to a migration owner matching neondb_owner.
      await admin.query("CREATE ROLE " + migratorRole + " NOLOGIN NOSUPERUSER BYPASSRLS");
      await admin.query("CREATE ROLE " + restrictedOwner + " NOLOGIN NOSUPERUSER NOBYPASSRLS");
      for (const role of [migratorRole, restrictedOwner]) {
        await admin.query("GRANT CREATE, USAGE ON SCHEMA public, mizan_auth TO " + role);
        await admin.query("GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO " + role);
        await admin.query("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO " + role);
        await admin.query("GRANT SELECT ON ALL TABLES IN SCHEMA mizan_auth TO " + role);
        // Definer owners also need EXECUTE on the identity/context helper functions they call.
        await admin.query("GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public, mizan_auth TO " + role);
      }

      const functionSpecs = [
        "mizan_auth.fn_verify_envelope(text,text)",
        "public.fn_ctx_claims()",
        "mizan_auth.fn_bootstrap_sub(text,text)",
        "public.fn_ctx_resolve_principal(text,text)",
        "public.fn_ctx_resolve_entity(text,text,uuid)",
        "mizan_auth.fn_ctx_entity_bootstrap_allowed(text,text,uuid,uuid)",
        "public.fn_ctx_resolve_device(text,text,uuid)",
        "public.fn_ctx_onboarding_idempotency(text,text,text)",
        "mizan_auth.fn_assert_signing_key(text,bytea)",
        "public.fn_append_audit_log(uuid,uuid,uuid,text,text,text,text,uuid,text,text,text)",
        "public.fn_wave2a_sync_workspace_membership(uuid,uuid)",
        "public.fn_w0b_emit_member_security_alert(uuid,uuid,timestamp with time zone)",
      ];
      for (const signature of functionSpecs) {
        await admin.query("ALTER FUNCTION " + signature + " OWNER TO " + migratorRole);
      }

      const ownership = await admin.query(
        "SELECT p.oid::regprocedure::text AS signature, r.rolname, r.rolsuper, r.rolbypassrls " +
        "FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_roles r ON r.oid=p.proowner " +
        "WHERE p.oid IN (" + functionSpecs.map((s) => "to_regprocedure('" + s + "')").join(",") + ") " +
        "AND p.prosecdef"
      );
      assert.equal(ownership.rows.length, functionSpecs.length, "All 12 W0-B SECURITY DEFINER functions must be present.");
      for (const row of ownership.rows) {
        assert.equal(row.rolname, migratorRole, "Unexpected SECURITY DEFINER owner: " + row.signature);
        assert.equal(row.rolsuper, false, "Migration owner must not be superuser.");
        assert.equal(row.rolbypassrls, true, "Migration owner must BYPASSRLS under FORCE RLS.");
      }

      // Seed an active owner, a target member, and three negative principals.
      const principal = randomUUID();
      const target = randomUUID();
      const suspendedPrincipal = randomUUID();
      const suspendedMemberPrincipal = randomUUID();
      const nonMemberPrincipal = randomUUID();
      const workspace = randomUUID();
      const entity = randomUUID();
      const uid = "w0b-owner-" + suffix;
      const suspendedUid = "w0b-suspended-" + suffix;
      const suspendedMemberUid = "w0b-member-suspended-" + suffix;
      const nonMemberUid = "w0b-nonmember-" + suffix;
      await admin.query(
        "INSERT INTO public.principals (id,firebase_uid,username,display_name,email,status) VALUES " +
        "($1,$2,'w0b_owner','W0B Owner','owner-" + suffix + "@mizan.test','active')," +
        "($3,'w0b-target-" + suffix + "','w0b_target','W0B Target','target-" + suffix + "@mizan.test','active')," +
        "($4,$5,'w0b_suspended','W0B Suspended','suspended-" + suffix + "@mizan.test','suspended')," +
        "($6,$7,'w0b_member_suspended','W0B Member Suspended','member-suspended-" + suffix + "@mizan.test','active')," +
        "($8,$9,'w0b_nonmember','W0B Nonmember','nonmember-" + suffix + "@mizan.test','active')",
        [principal, uid, target, suspendedPrincipal, suspendedUid, suspendedMemberPrincipal, suspendedMemberUid, nonMemberPrincipal, nonMemberUid]
      );
      await admin.query(
        "INSERT INTO public.workspaces (id,workspace_type,display_name,created_by_user_id,created_by_name,updated_by_user_id,updated_by_name) " +
        "VALUES ($1,'organization','W0B Test Workspace',$2,'W0B Owner',$2,'W0B Owner')",
        [workspace, principal]
      );
      await admin.query(
        "INSERT INTO public.accounting_entities (id,workspace_id,entity_type,display_name,setup_state,base_currency_code,entity_timezone,created_by_user_id,created_by_name,updated_by_user_id,updated_by_name) " +
        "VALUES ($1,$2,'business','W0B Test Entity','configured','USD','UTC',$3,'W0B Owner',$3,'W0B Owner')",
        [entity, workspace, principal]
      );
      const activeMembership = randomUUID();
      const suspendedMembership = randomUUID();
      await admin.query(
        "INSERT INTO public.accounting_entity_memberships (id,accounting_entity_id,principal_id,role_code,status) VALUES " +
        "($1,$2,$3,'owner','active'),($4,$2,$5,'viewer','active'),($6,$2,$7,'viewer','active'),($8,$2,$9,'viewer','active')",
        [activeMembership, entity, principal, randomUUID(), target, suspendedMembership, suspendedMemberPrincipal, randomUUID(), suspendedPrincipal]
      );
      await admin.query(
        "UPDATE public.accounting_entity_memberships SET status='suspended' WHERE id=$1",
        [suspendedMembership]
      );
      const key = loadDbContextKey(process.env as Record<string, string | undefined>);
      await admin.query(
        "INSERT INTO mizan_auth.signing_keys(kid,key,not_before,not_after) VALUES($1,$2,clock_timestamp(),clock_timestamp()+interval '1 day') ON CONFLICT(kid) DO UPDATE SET key=EXCLUDED.key,not_before=EXCLUDED.not_before,not_after=EXCLUDED.not_after",
        [key.kid, key.key]
      );

      // Use a real TCP session authenticated as mizan_app, not SET ROLE from postgres.
      await admin.query("GRANT CONNECT ON DATABASE " + new URL(baseUrl).pathname.slice(1) + " TO mizan_app");
      await admin.query("GRANT USAGE ON SCHEMA public, mizan_auth TO mizan_app");
      appClient = new Client({ connectionString: hardenPostgresConnectionString(connectionUrl(baseUrl, "mizan_app", safePassword)) });
      await appClient.connect();
      const appSql = clientExecutor(appClient);

      await appClient.query("BEGIN");
      const bootstrap = await signForTransaction(appSql, key, { sub: uid, scope: "BOOTSTRAP" });
      const resolvedPrincipal = await appClient.query(
        "SELECT * FROM public.fn_ctx_resolve_principal($1,$2)",
        [bootstrap.payload, bootstrap.sig]
      );
      assert.equal(resolvedPrincipal.rows.length, 1, "Active principal must resolve through the migration owner.");
      const resolvedEntity = await appClient.query(
        "SELECT * FROM public.fn_ctx_resolve_entity($1,$2,$3)",
        [bootstrap.payload, bootstrap.sig, entity]
      );
      assert.equal(resolvedEntity.rows.length, 1, "Active member must resolve ENTITY through the migration owner.");

      // Suspended principal, suspended membership, and non-member cannot obtain ENTITY.
      const resolveAs = async (sub: string) => {
        await appClient.query("BEGIN");
        try {
          const signed = await signForTransaction(appSql, key, { sub, scope: "BOOTSTRAP" });
          const result = await appClient!.query(
            "SELECT * FROM public.fn_ctx_resolve_entity($1,$2,$3)",
            [signed.payload, signed.sig, entity]
          );
          await appClient!.query("ROLLBACK");
          return result.rows.length;
        } catch (error) {
          await appClient!.query("ROLLBACK").catch(() => undefined);
          throw error;
        }
      };
      await appClient.query("ROLLBACK");
      assert.equal(await resolveAs(suspendedUid), 0, "Suspended principal must not resolve ENTITY.");
      assert.equal(await resolveAs(suspendedMemberUid), 0, "Suspended membership must not resolve ENTITY.");
      assert.equal(await resolveAs(nonMemberUid), 0, "Non-member must not resolve ENTITY.");

      // Audit append and workspace-membership synchronization run in the real mizan_app session.
      await appClient.query("BEGIN");
      await installDbContext(appSql, key, { sub: uid, scope: "ENTITY", principal, ae: entity, ws: workspace });
      const audit = await appClient.query(
        "SELECT public.fn_append_audit_log($1,NULL,$2,'ignored','ignored','CREATE','w0b_test',$3,NULL,'W0-B owner test',$4) AS id",
        [entity, principal, randomUUID(), randomUUID()]
      );
      assert.ok(audit.rows[0]?.id, "fn_append_audit_log must succeed under the BYPASSRLS migration owner.");
      const synced = await appClient.query(
        "SELECT public.fn_wave2a_sync_workspace_membership($1,$2) AS result",
        [entity, target]
      );
      assert.equal(synced.rows[0]?.result?.membership_status, "active");
      await appClient.query("COMMIT");

      // Negative proof uses a fresh backend session so PostgreSQL cannot reuse a cached
      // SECURITY DEFINER owner/plan from the earlier successful invocation.
      await appClient.end();
      appClient = undefined;
      await admin.query("ALTER FUNCTION public.fn_wave2a_sync_workspace_membership(uuid,uuid) OWNER TO " + restrictedOwner);
      const restrictedOwnerProof = await admin.query(
        "SELECT r.rolname, r.rolsuper, r.rolbypassrls, p.proowner = r.oid AS owns_function " +
        "FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_roles r ON r.oid=p.proowner " +
        "WHERE p.oid=to_regprocedure('public.fn_wave2a_sync_workspace_membership(uuid,uuid)')"
      );
      assert.equal(restrictedOwnerProof.rows[0]?.rolname, restrictedOwner);
      assert.equal(restrictedOwnerProof.rows[0]?.rolsuper, false);
      assert.equal(restrictedOwnerProof.rows[0]?.rolbypassrls, false);
      assert.equal(restrictedOwnerProof.rows[0]?.owns_function, true);
      const policyRoles = await admin.query(
        "SELECT roles FROM pg_catalog.pg_policies WHERE schemaname='public' " +
        "AND tablename='accounting_entities' AND policyname='p_rls_accounting_entities'"
      );
      assert.ok(policyRoles.rows[0]?.roles?.includes("mizan_app"));
      assert.ok(policyRoles.rows[0]?.roles?.includes("mizan_internal"));
      assert.ok(!policyRoles.rows[0]?.roles?.includes(restrictedOwner));

      appClient = new Client({ connectionString: hardenPostgresConnectionString(connectionUrl(baseUrl, "mizan_app", safePassword)) });
      await appClient.connect();
      await appClient.query("BEGIN");
      await installDbContext(clientExecutor(appClient), key, {
        sub: uid, scope: "ENTITY", principal, ae: entity, ws: workspace,
      });
      await assert.rejects(
        () => appClient!.query(
          "SELECT public.fn_wave2a_sync_workspace_membership($1,$2)",
          [entity, target]
        ),
        /ENTITY_NOT_FOUND|MEMBERSHIP_SYNC_REQUIRES_OWNER_OR_ADMIN|row-level security policy/
      );
      await appClient.query("ROLLBACK");
      await appClient.end();
      appClient = undefined;
      await admin.query("ALTER FUNCTION public.fn_wave2a_sync_workspace_membership(uuid,uuid) OWNER TO " + migratorRole);

      // 5. Exercise the real provisioner CLI against DATABASE_MIGRATOR_URL.
      const keyFile = join(tempRoot, "secure", "mizan-db-context-key.env");
      const provisioned = await runProvisioner({
        ...process.env,
        DATABASE_MIGRATOR_URL: baseUrl,
        MIZAN_DB_CONTEXT_KEY_FILE: keyFile,
      });
      assert.equal(provisioned.code, 0, "Provisioner must succeed: " + provisioned.stderr);
      const keyFileText = await readFile(keyFile, "utf8");
      const keyHex = /^MIZAN_DB_CONTEXT_KEY=([0-9a-f]{64})$/m.exec(keyFileText)?.[1];
      const kid = /^MIZAN_DB_CONTEXT_KEY_ID=([A-Za-z0-9._-]{1,64})$/m.exec(keyFileText)?.[1];
      assert.ok(keyHex && kid, "Provisioner env file must contain both key fields.");
      const keyStat = await stat(keyFile);
      const dirStat = await stat(join(tempRoot, "secure"));
      assert.equal(keyStat.mode & 0o777, 0o600, "Signing key file must be mode 0600.");
      assert.equal(dirStat.mode & 0o777, 0o700, "Signing key directory must be mode 0700.");
      assert.ok(!provisioned.stdout.includes(keyHex) && !provisioned.stderr.includes(keyHex), "Key value leaked to process output.");
      const keyCheck = await admin.query(
        "SELECT mizan_auth.fn_assert_signing_key($1,decode($2,'hex')) AS matches",
        [kid, keyHex]
      );
      assert.equal(keyCheck.rows[0]?.matches, true, "Provisioned key must match the active signing_keys row.");

      const failedFile = join(tempRoot, "failed", "must-be-removed.env");
      const failed = await runProvisioner({
        ...process.env,
        DATABASE_MIGRATOR_URL: "postgres://postgres:invalid@127.0.0.1:1/mizan_test",
        MIZAN_DB_CONTEXT_KEY_FILE: failedFile,
      });
      assert.notEqual(failed.code, 0, "Provisioner must fail when the migrator connection is unavailable.");
      await assert.rejects(() => stat(failedFile), { code: "ENOENT" });
    } finally {
      if (appClient) await appClient.end().catch(() => undefined);
      if (directClient) await directClient.end().catch(() => undefined);
      if (indirectClient) await indirectClient.end().catch(() => undefined);
      await admin.query("REASSIGN OWNED BY " + migratorRole + ", " + restrictedOwner + " TO postgres").catch(() => undefined);
      await admin.query("DROP OWNED BY " + migratorRole + ", " + restrictedOwner).catch(() => undefined);
      await admin.query("DROP ROLE IF EXISTS " + directRole).catch(() => undefined);
      await admin.query("DROP ROLE IF EXISTS " + indirectRole).catch(() => undefined);
      await admin.query("DROP ROLE IF EXISTS " + groupRole).catch(() => undefined);
      await admin.query("DROP ROLE IF EXISTS " + migratorRole).catch(() => undefined);
      await admin.query("DROP ROLE IF EXISTS " + restrictedOwner).catch(() => undefined);
      await rm(tempRoot, { recursive: true, force: true });
      await db.close();
    }
  });
});
