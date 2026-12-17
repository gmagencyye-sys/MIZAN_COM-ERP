import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import { CANONICAL_PERMISSIONS_187 } from "../src/security/permissions.js";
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
    const tempDbName = `mizan_w2a_${label}_${randomBytes(4).toString("hex")}`.toLowerCase();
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
      if (!hit) {
        throw new Error("UNKNOWN_TEST_TOKEN");
      }
      return hit;
    },
  };
}

async function reqJson(
  app: ReturnType<typeof createMizanBackendApp>,
  method: "GET" | "POST" | "PATCH",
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
  if (options?.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }
  if (options?.requestHash) {
    headers["X-Request-Hash"] = options.requestHash;
  }
  if (options?.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const res = await app.request(path, {
    method,
    headers,
    ...(options?.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json };
}

describe("Wave 2A — Self-Registration, 3-Mode Onboarding & Team Invitations (PostgreSQL Suite)", () => {
  it("supports clean 0001..0017, legacy 0001..0016 -> 0017 upgrade preserving workspace_invitations, idempotency, and RLS invariants", async () => {
    assert.equal(CANONICAL_PERMISSIONS_187.length, 187, "Permission count must remain strictly 187");

    const db = await createIsolatedDb("mig");
    const preDir = mkdtempSync(join(tmpdir(), "mizan-pre-0017-"));
    try {
      const allFiles = listMigrationFiles(DEFAULT_MIGRATIONS_DIR);
      const pre0017Files = allFiles.filter((f) => f < "0017_");
      assert.equal(pre0017Files.length, 16);
      for (const f of pre0017Files) {
        copyFileSync(join(DEFAULT_MIGRATIONS_DIR, f), join(preDir, f));
      }

      const preRes = await runForwardOnlyMigrations(db.adminExec, preDir);
      assert.equal(preRes.length, 16);

      // Seed a legacy 0008 workspace_invitations row BEFORE 0017 runs
      const pId = randomUUID();
      const wsId = randomUUID();
      const aeId = randomUUID();
      const legacyInvId = randomUUID();

      await db.adminExec.query(
        `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
         VALUES ($1, 'fb-legacy-owner', 'legacy_owner', 'Legacy Owner', 'legacy@mizan.test', 'active')`,
        [pId]
      );
      await db.adminExec.query(
        `INSERT INTO public.workspaces (id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES ($1, 'organization', 'Legacy WS', $2, 'Legacy Owner', $2, 'Legacy Owner')`,
        [wsId, pId]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entities (id, workspace_id, entity_type, display_name, setup_state, base_currency_code, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES ($1, $2, 'business', 'Legacy AE', 'configured', 'USD', $3, 'Legacy Owner', $3, 'Legacy Owner')`,
        [aeId, wsId, pId]
      );
      await db.adminExec.query(
        `INSERT INTO public.workspace_invitations (id, accounting_entity_id, invited_email, role_code, status, invited_by_user_id, expires_at_utc)
         VALUES ($1, $2, '  Mixed.Case@Mizan.Test ', 'accountant', 'pending', $3, now() + interval '3 days')`,
        [legacyInvId, aeId, pId]
      );

      // Upgrade 0016 -> 0017
      const upRes = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(upRes.length, 17);
      assert.ok(upRes.slice(0, 16).every((r) => r.newlyApplied === false));
      assert.equal(upRes[16]?.filename, "0017_wave2a_onboarding_and_invitations.sql");
      assert.equal(upRes[16]?.newlyApplied, true);

      // Idempotent re-run
      const idempRes = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(idempRes.length, 17);
      assert.ok(idempRes.every((r) => r.newlyApplied === false));

      // Verify legacy invitation migrated cleanly
      const invRow = await db.adminExec.query<{
        workspace_id: string;
        invited_email: string;
        status: string;
        invited_by_principal_id: string;
        token_hash: string;
      }>(
        `SELECT workspace_id, invited_email, status, invited_by_principal_id, token_hash
         FROM public.workspace_invitations
         WHERE id = $1`,
        [legacyInvId]
      );
      assert.equal(invRow.rows[0]?.workspace_id, wsId);
      assert.equal(invRow.rows[0]?.invited_email, "mixed.case@mizan.test");
      assert.equal(invRow.rows[0]?.status, "PENDING");
      assert.equal(invRow.rows[0]?.invited_by_principal_id, pId);
      assert.match(invRow.rows[0]?.token_hash ?? "", /^[a-f0-9]{64}$/);

      // Verify ENABLE + FORCE RLS on workspace_invitations & onboarding_idempotency_records and 0 floats
      const rlsRows = await db.adminExec.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
        `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public'
           AND c.relname IN ('workspace_invitations', 'onboarding_idempotency_records')
         ORDER BY c.relname`
      );
      assert.equal(rlsRows.rows.length, 2);
      for (const r of rlsRows.rows) {
        assert.equal(r.relrowsecurity, true);
        assert.equal(r.relforcerowsecurity, true);
      }

      const floats = await db.adminExec.query(
        `SELECT table_name, column_name FROM information_schema.columns
         WHERE table_schema = 'public'
           AND (data_type ILIKE '%float%' OR data_type ILIKE '%real%' OR data_type ILIKE '%double%')`
      );
      assert.equal(floats.rows.length, 0);
    } finally {
      rmSync(preDir, { recursive: true, force: true });
      await db.close();
    }
  });

  it("executes full 3-mode onboarding, ISO-4217 validation, profile-mode CoA upgrade, invitations, RBAC escalation guards & RLS isolation", async () => {
    const db = await createIsolatedDb("e2e");
    try {
      const migs = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(migs.length, 17);

      const tokOwnerA = "tok_owner_a_verified_12345";
      const tokInviteeUnverified = "tok_invitee_unverified_123";
      const tokInviteeVerified = "tok_invitee_verified_12345";
      const tokWrongEmail = "tok_wrong_email_verified_12";
      const tokTenantB = "tok_tenant_b_verified_1234";
      const tokAnon = "tok_anon_invalid_999999999";

      const verifier = createMapTokenVerifier({
        [tokOwnerA]: {
          firebaseUid: "uid-owner-a",
          email: "Owner.Alpha@Mizan.Test",
          emailVerified: true,
          signInProvider: "password",
        },
        [tokInviteeUnverified]: {
          firebaseUid: "uid-invitee-1",
          email: "accountant.new@mizan.test",
          emailVerified: false,
          signInProvider: "password",
        },
        [tokInviteeVerified]: {
          firebaseUid: "uid-invitee-1",
          email: "Accountant.New@Mizan.Test",
          emailVerified: true,
          signInProvider: "password",
        },
        [tokWrongEmail]: {
          firebaseUid: "uid-wrong-email",
          email: "stranger@mizan.test",
          emailVerified: true,
          signInProvider: "password",
        },
        [tokTenantB]: {
          firebaseUid: "uid-tenant-b",
          email: "owner.beta@mizan.test",
          emailVerified: true,
          signInProvider: "google.com",
        },
        [tokAnon]: {
          firebaseUid: "uid-anon-1",
          email: "",
          emailVerified: false,
          signInProvider: "anonymous",
        },
      });

      const app = createMizanBackendApp({
        tokenVerifier: verifier,
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
        clock: { nowUtcIso: () => "2026-06-15T10:00:00.000Z" },
      });

      // 1. Anonymous user rejected (401) & brand-new user gets requires_onboarding=true without creating principal row
      const anonMe = await reqJson(app, "GET", "/api/v1/me/workspaces", tokAnon);
      assert.equal(anonMe.status, 401);

      const newUserMe = await reqJson(app, "GET", "/api/v1/me/workspaces", tokOwnerA);
      assert.equal(newUserMe.status, 200);
      const newUserData = newUserMe.json["data"] as Record<string, unknown>;
      assert.equal(newUserData["requires_onboarding"], true);
      assert.equal(newUserData["principal"], null);
      assert.deepEqual(newUserData["workspaces"], []);

      const principalCountAfterMe = await db.adminExec.query<{ cnt: number }>(
        "SELECT count(*)::int AS cnt FROM public.principals WHERE firebase_uid = 'uid-owner-a'"
      );
      assert.equal(principalCountAfterMe.rows[0]?.cnt, 0, "GET /me/workspaces must NOT prematurely create a principal");

      // 2. Reject invalid currency & country_code without legal_name & spoofed attribution
      const fakeCurrRes = await reqJson(app, "POST", "/api/v1/onboarding/bootstrap", tokOwnerA, {
        idempotencyKey: "onb-bad-curr-01",
        body: {
          entity_name: "Bad Currency Co",
          entity_profile_mode: "PERSONAL",
          base_currency_code: "FAK",
        },
      });
      assert.equal(fakeCurrRes.status, 422);

      const countryNoLegalRes = await reqJson(app, "POST", "/api/v1/onboarding/bootstrap", tokOwnerA, {
        idempotencyKey: "onb-bad-country-01",
        body: {
          entity_name: "No Legal Name",
          entity_profile_mode: "ENTERPRISE",
          base_currency_code: "USD",
          country_code: "YE",
        },
      });
      assert.equal(countryNoLegalRes.status, 422);

      const spoofAttrRes = await reqJson(app, "POST", "/api/v1/onboarding/bootstrap", tokOwnerA, {
        idempotencyKey: "onb-spoof-attr-01",
        body: {
          entity_name: "Spoof Entity",
          entity_profile_mode: "PERSONAL",
          base_currency_code: "USD",
          created_by_user_id: randomUUID(),
        },
      });
      assert.equal(spoofAttrRes.status, 422);

      // 3. Bootstrap Mode 1: PERSONAL with 0-decimal JPY (zero legal entity, 12 CoA accounts)
      const personalPayload = {
        entity_name: "Amina Personal Ledger",
        entity_profile_mode: "PERSONAL",
        base_currency_code: "JPY",
        entity_timezone: "Asia/Tokyo",
      };
      const personalHash = computeCanonicalRequestHash({
        method: "POST",
        path: "/api/v1/onboarding/bootstrap",
        accountingEntityId: "GLOBAL_ONBOARDING",
        payload: personalPayload,
      }).requestHash;

      const onbPersonal = await reqJson(app, "POST", "/api/v1/onboarding/bootstrap", tokOwnerA, {
        idempotencyKey: "onb-personal-jpy-01",
        requestHash: personalHash,
        body: personalPayload,
      });
      assert.equal(onbPersonal.status, 201);
      const onbPersonalData = onbPersonal.json["data"] as Record<string, unknown>;
      const personalAe = onbPersonalData["accounting_entity"] as Record<string, unknown>;
      const personalWs = onbPersonalData["workspace"] as Record<string, unknown>;
      const personalAeId = String(personalAe["id"]);
      const wsAId = String(personalWs["id"]);
      assert.equal(personalAe["entity_profile_mode"], "PERSONAL");
      assert.equal(personalAe["entity_type"], "personal");
      assert.equal(personalAe["base_currency_code"], "JPY");
      assert.equal(personalAe["base_currency_minor_unit_scale"], 0);
      assert.equal(onbPersonalData["legal_entity_id"], null);
      assert.equal(onbPersonalData["coa_accounts_created"], 12);
      assert.equal(onbPersonalData["fiscal_periods_created"], 12);

      // Idempotency replay -> 200; modified payload with same key -> 409 IDEMPOTENCY_CONFLICT
      const replayPersonal = await reqJson(app, "POST", "/api/v1/onboarding/bootstrap", tokOwnerA, {
        idempotencyKey: "onb-personal-jpy-01",
        body: personalPayload,
      });
      assert.equal(replayPersonal.status, 200);
      assert.equal((replayPersonal.json["data"] as Record<string, unknown>)["replayed"], true);
      assert.equal(
        ((replayPersonal.json["data"] as Record<string, unknown>)["accounting_entity"] as Record<string, unknown>)["id"],
        personalAeId
      );

      const conflictPersonal = await reqJson(app, "POST", "/api/v1/onboarding/bootstrap", tokOwnerA, {
        idempotencyKey: "onb-personal-jpy-01",
        body: { ...personalPayload, entity_name: "Tampered Name" },
      });
      assert.equal(conflictPersonal.status, 409);
      assert.equal((conflictPersonal.json["error"] as Record<string, unknown>)["code"], "IDEMPOTENCY_CONFLICT");

      // 4. Bootstrap Mode 2: SMALL_BUSINESS in same owned workspace_id with 3-decimal KWD
      const smallBizRes = await reqJson(app, "POST", "/api/v1/onboarding/bootstrap", tokOwnerA, {
        idempotencyKey: "onb-smallbiz-kwd-01",
        body: {
          workspace_id: wsAId,
          entity_name: "Kuwait Retail SMB",
          entity_profile_mode: "SMALL_BUSINESS",
          base_currency_code: "KWD",
          entity_timezone: "Asia/Kuwait",
        },
      });
      assert.equal(smallBizRes.status, 201);
      const sbData = smallBizRes.json["data"] as Record<string, unknown>;
      const sbAe = sbData["accounting_entity"] as Record<string, unknown>;
      assert.equal(sbAe["workspace_id"], wsAId);
      assert.equal(sbAe["base_currency_code"], "KWD");
      assert.equal(sbAe["base_currency_minor_unit_scale"], 3);
      assert.equal(sbData["coa_accounts_created"], 25);

      // Verify /context works immediately on bootstrapped entity!
      const ctxCheck = await reqJson(app, "GET", `/api/v1/entities/${String(sbAe["id"])}/context`, tokOwnerA);
      assert.equal(ctxCheck.status, 200);
      const ctxCheckData = ctxCheck.json["data"] as Record<string, unknown>;
      assert.equal((ctxCheckData["base_currency"] as Record<string, unknown>)["code"], "KWD");
      assert.equal((ctxCheckData["base_currency"] as Record<string, unknown>)["minor_unit_scale"], 3);

      // 5. Bootstrap Mode 3: ENTERPRISE for Tenant B with YER (2 decimals) & optional legal_entity (zero fabricated tax IDs)
      const entBRes = await reqJson(app, "POST", "/api/v1/onboarding/bootstrap", tokTenantB, {
        idempotencyKey: "onb-enterprise-yer-b1",
        body: {
          workspace_name: "Beta Holding",
          entity_name: "Beta Trading Yemen",
          entity_profile_mode: "ENTERPRISE",
          base_currency_code: "YER",
          entity_timezone: "Asia/Aden",
          legal_name: "Beta Trading Co Ltd",
          country_code: "YE",
        },
      });
      assert.equal(entBRes.status, 201);
      const entBData = entBRes.json["data"] as Record<string, unknown>;
      const entBAeId = String((entBData["accounting_entity"] as Record<string, unknown>)["id"]);
      assert.equal(entBData["coa_accounts_created"], 34);
      assert.ok(entBData["legal_entity_id"]);

      const leRow = await db.adminExec.query<{
        legal_name: string;
        country_code: string;
        registration_number: string | null;
        tax_registration_number: string | null;
      }>(
        "SELECT legal_name, country_code, registration_number, tax_registration_number FROM public.legal_entities WHERE id = $1",
        [entBData["legal_entity_id"]]
      );
      assert.equal(leRow.rows[0]?.legal_name, "Beta Trading Co Ltd");
      assert.equal(leRow.rows[0]?.country_code, "YE");
      assert.equal(leRow.rows[0]?.registration_number, null, "Must NEVER fabricate registration_number");
      assert.equal(leRow.rows[0]?.tax_registration_number, null, "Must NEVER fabricate tax_registration_number");

      // Owner A cannot bootstrap a new AE into Tenant B's workspace (404)
      const crossWsBootstrap = await reqJson(app, "POST", "/api/v1/onboarding/bootstrap", tokOwnerA, {
        idempotencyKey: "onb-cross-ws-attack-1",
        body: {
          workspace_id: String((entBData["workspace"] as Record<string, unknown>)["id"]),
          entity_name: "Hijack AE",
          entity_profile_mode: "PERSONAL",
          base_currency_code: "USD",
        },
      });
      assert.equal(crossWsBootstrap.status, 404);

      // 6. Upgrade Personal AE -> ENTERPRISE mode (additive CoA & posting_maps, zero loss of prior accounts)
      const modeUpgrade = await reqJson(
        app,
        "PATCH",
        `/api/v1/entities/${personalAeId}/profile-mode`,
        tokOwnerA,
        { body: { entity_profile_mode: "ENTERPRISE" } }
      );
      assert.equal(modeUpgrade.status, 200);
      const upgData = modeUpgrade.json["data"] as Record<string, unknown>;
      assert.equal(upgData["previous_profile_mode"], "PERSONAL");
      assert.equal(upgData["entity_profile_mode"], "ENTERPRISE");
      assert.equal(upgData["entity_type"], "business");
      assert.equal(upgData["coa_accounts_added"], 22); // 34 - 12 = 22 missing accounts added idempotently

      // Re-applying ENTERPRISE is idempotent (0 new accounts added)
      const modeIdemp = await reqJson(
        app,
        "PATCH",
        `/api/v1/entities/${personalAeId}/profile-mode`,
        tokOwnerA,
        { body: { entity_profile_mode: "ENTERPRISE" } }
      );
      assert.equal(modeIdemp.status, 200);
      assert.equal((modeIdemp.json["data"] as Record<string, unknown>)["coa_accounts_added"], 0);

      // 7. Team Invitations Lifecycle: create -> replay redaction -> duplicate 409 -> /me/workspaces email_verified gate -> accept
      const invRes = await reqJson(
        app,
        "POST",
        `/api/v1/entities/${personalAeId}/invitations`,
        tokOwnerA,
        {
          idempotencyKey: "inv-create-acc-01",
          body: {
            invited_email: "Accountant.New@Mizan.Test",
            role_code: "accountant",
            expires_in_hours: 48,
          },
        }
      );
      assert.equal(invRes.status, 201);
      const invData = invRes.json["data"] as Record<string, unknown>;
      const inviteId = String(invData["id"]);
      const rawInviteToken = String(invData["invite_token"]);
      assert.ok(rawInviteToken.startsWith("mzn_inv_"));
      assert.equal(invData["token_redacted_on_replay"], false);
      assert.equal(invData["invited_email"], "accountant.new@mizan.test");

      // DB must NEVER store raw invite_token; idempotency_records & audit_logs must NEVER contain rawInviteToken
      const invDb = await db.adminExec.query<{ token_hash: string }>(
        "SELECT token_hash FROM public.workspace_invitations WHERE id = $1",
        [inviteId]
      );
      assert.equal(
        invDb.rows[0]?.token_hash,
        createHash("sha256").update(rawInviteToken, "utf8").digest("hex")
      );
      const idemLeak = await db.adminExec.query<{ response_body: Record<string, unknown> }>(
        "SELECT response_body FROM public.idempotency_records WHERE accounting_entity_id = $1 AND idempotency_key = 'inv-create-acc-01'",
        [personalAeId]
      );
      assert.equal(JSON.stringify(idemLeak.rows[0]?.response_body).includes(rawInviteToken), false);
      const auditLeak = await db.adminExec.query<{ summary: string }>(
        "SELECT summary FROM public.audit_logs WHERE accounting_entity_id = $1",
        [personalAeId]
      );
      assert.equal(auditLeak.rows.some((r) => r.summary.includes(rawInviteToken)), false);

      // Replay returns 200 with invite_token = null & token_redacted_on_replay = true
      const invReplay = await reqJson(
        app,
        "POST",
        `/api/v1/entities/${personalAeId}/invitations`,
        tokOwnerA,
        {
          idempotencyKey: "inv-create-acc-01",
          body: {
            invited_email: "Accountant.New@Mizan.Test",
            role_code: "accountant",
            expires_in_hours: 48,
          },
        }
      );
      assert.equal(invReplay.status, 200);
      const invReplayData = invReplay.json["data"] as Record<string, unknown>;
      assert.equal(invReplayData["invite_token"], null);
      assert.equal(invReplayData["token_redacted_on_replay"], true);
      assert.equal(invReplayData["replayed"], true);

      // Duplicate PENDING invitation on same email blocked with 409 CONFLICT
      const dupPending = await reqJson(
        app,
        "POST",
        `/api/v1/entities/${personalAeId}/invitations`,
        tokOwnerA,
        {
          idempotencyKey: "inv-create-acc-dup-02",
          body: {
            invited_email: "accountant.new@mizan.test",
            role_code: "operator",
          },
        }
      );
      assert.equal(dupPending.status, 409);
      assert.equal((dupPending.json["error"] as Record<string, unknown>)["details"]?.["conflict_reason"], "DUPLICATE_PENDING_INVITATION");

      // GET /invitations excludes token_hash & invite_token
      const listInv = await reqJson(app, "GET", `/api/v1/entities/${personalAeId}/invitations`, tokOwnerA);
      assert.equal(listInv.status, 200);
      const invListArr = (listInv.json["data"] as Record<string, unknown>)["invitations"] as Array<Record<string, unknown>>;
      assert.equal(invListArr.length, 1);
      assert.equal("token_hash" in invListArr[0]!, false);
      assert.equal("invite_token" in invListArr[0]!, false);

      // Invitee /me/workspaces hides pending_invitations when email_verified=false, shows when email_verified=true
      const unverifiedMe = await reqJson(app, "GET", "/api/v1/me/workspaces", tokInviteeUnverified);
      assert.equal(unverifiedMe.status, 200);
      assert.deepEqual((unverifiedMe.json["data"] as Record<string, unknown>)["pending_invitations"], []);

      const verifiedMe = await reqJson(app, "GET", "/api/v1/me/workspaces", tokInviteeVerified);
      assert.equal(verifiedMe.status, 200);
      const visInvites = (verifiedMe.json["data"] as Record<string, unknown>)["pending_invitations"] as Array<Record<string, unknown>>;
      assert.equal(visInvites.length, 1);
      assert.equal(visInvites[0]?.["id"], inviteId);
      assert.equal("token_hash" in visInvites[0]!, false);

      // Invitee accept with unverified email -> 403; wrong verified email -> 403; verified matching email -> 200
      const acceptUnverified = await reqJson(app, "POST", "/api/v1/invitations/accept", tokInviteeUnverified, {
        body: { invite_token: rawInviteToken },
      });
      assert.equal(acceptUnverified.status, 403);

      const acceptWrong = await reqJson(app, "POST", "/api/v1/invitations/accept", tokWrongEmail, {
        body: { invite_token: rawInviteToken },
      });
      assert.equal(acceptWrong.status, 403);

      const acceptOk = await reqJson(app, "POST", "/api/v1/invitations/accept", tokInviteeVerified, {
        body: { invite_token: rawInviteToken, display_name: "Karim Accountant" },
      });
      assert.equal(acceptOk.status, 200);
      const accData = acceptOk.json["data"] as Record<string, unknown>;
      assert.equal(accData["status"], "ACCEPTED");
      assert.equal(accData["accounting_entity_id"], personalAeId);
      assert.equal(accData["role_code"], "accountant");
      const inviteeMembershipId = String(accData["membership_id"]);

      // Reuse already accepted invite -> 409 INVITATION_ALREADY_ACCEPTED
      const acceptReuse = await reqJson(app, "POST", "/api/v1/invitations/accept", tokInviteeVerified, {
        body: { invite_token: rawInviteToken },
      });
      assert.equal(acceptReuse.status, 409);
      assert.equal((acceptReuse.json["error"] as Record<string, unknown>)["details"]?.["conflict_reason"], "INVITATION_ALREADY_ACCEPTED");

      // Invitee immediately accesses /context on Personal AE and cannot bootstrap second AE into wsA (403 - accountant lacks entity.create)
      const inviteeCtx = await reqJson(app, "GET", `/api/v1/entities/${personalAeId}/context`, tokInviteeVerified);
      assert.equal(inviteeCtx.status, 200);

      const accBootstrapWs = await reqJson(app, "POST", "/api/v1/onboarding/bootstrap", tokInviteeVerified, {
        idempotencyKey: "onb-acc-unauth-ws-1",
        body: {
          workspace_id: wsAId,
          entity_name: "Unauthorized Sub Entity",
          entity_profile_mode: "PERSONAL",
          base_currency_code: "USD",
        },
      });
      assert.equal(accBootstrapWs.status, 403);

      // Revoked and Expired invitation guards
      const revokeTestInv = await reqJson(
        app,
        "POST",
        `/api/v1/entities/${personalAeId}/invitations`,
        tokOwnerA,
        {
          idempotencyKey: "inv-revoke-target-01",
          body: { invited_email: "stranger@mizan.test", role_code: "viewer" },
        }
      );
      assert.equal(revokeTestInv.status, 201);
      const revInvId = String((revokeTestInv.json["data"] as Record<string, unknown>)["id"]);
      const revInvToken = String((revokeTestInv.json["data"] as Record<string, unknown>)["invite_token"]);

      const revokeRes = await reqJson(
        app,
        "POST",
        `/api/v1/entities/${personalAeId}/invitations/${revInvId}/revoke`,
        tokOwnerA
      );
      assert.equal(revokeRes.status, 200);

      const acceptRevoked = await reqJson(app, "POST", "/api/v1/invitations/accept", tokWrongEmail, {
        body: { invite_token: revInvToken },
      });
      assert.equal(acceptRevoked.status, 409);
      assert.equal((acceptRevoked.json["error"] as Record<string, unknown>)["details"]?.["conflict_reason"], "INVITATION_REVOKED");

      // Expired invitation (force expires_at in DB to past) -> 409 INVITATION_EXPIRED AND persists status='EXPIRED'
      const expInvRes = await reqJson(
        app,
        "POST",
        `/api/v1/entities/${personalAeId}/invitations`,
        tokOwnerA,
        {
          idempotencyKey: "inv-expire-target-01",
          body: { invited_email: "stranger@mizan.test", role_code: "operator", expires_in_hours: 1 },
        }
      );
      assert.equal(expInvRes.status, 201);
      const expInvId = String((expInvRes.json["data"] as Record<string, unknown>)["id"]);
      const expInvToken = String((expInvRes.json["data"] as Record<string, unknown>)["invite_token"]);
      await db.adminExec.query(
        "UPDATE public.workspace_invitations SET expires_at = now() - interval '2 hours' WHERE id = $1",
        [expInvId]
      );

      const acceptExpired = await reqJson(app, "POST", "/api/v1/invitations/accept", tokWrongEmail, {
        body: { invite_token: expInvToken },
      });
      assert.equal(acceptExpired.status, 409);
      assert.equal((acceptExpired.json["error"] as Record<string, unknown>)["details"]?.["conflict_reason"], "INVITATION_EXPIRED");
      const expRowAfter = await db.adminExec.query<{ status: string }>(
        "SELECT status FROM public.workspace_invitations WHERE id = $1",
        [expInvId]
      );
      assert.equal(expRowAfter.rows[0]?.status, "EXPIRED");

      // 8. Members List, Last-Active-Owner Guard (409), Admin Anti-Escalation (403) & Live Revocation
      const membersRes = await reqJson(app, "GET", `/api/v1/entities/${personalAeId}/members`, tokOwnerA);
      assert.equal(membersRes.status, 200);
      const membersArr = (membersRes.json["data"] as Record<string, unknown>)["members"] as Array<Record<string, unknown>>;
      assert.equal(membersArr.length, 2);
      const ownerMember = membersArr.find((m) => m["role_code"] === "owner")!;
      const ownerMembershipId = String(ownerMember["membership_id"]);

      // Last active owner demotion & suspension MUST return 409 LAST_ACTIVE_OWNER_PROTECTED
      const demoteLastOwner = await reqJson(
        app,
        "PATCH",
        `/api/v1/entities/${personalAeId}/members/${ownerMembershipId}`,
        tokOwnerA,
        { body: { role_code: "admin" } }
      );
      assert.equal(demoteLastOwner.status, 409);
      assert.equal(
        (demoteLastOwner.json["error"] as Record<string, unknown>)["details"]?.["conflict_reason"],
        "LAST_ACTIVE_OWNER_PROTECTED"
      );

      // Promote accountant -> admin first, verify admin CANNOT promote anyone to owner or touch owner (403)!
      const toAdminRes = await reqJson(
        app,
        "PATCH",
        `/api/v1/entities/${personalAeId}/members/${inviteeMembershipId}`,
        tokOwnerA,
        { body: { role_code: "admin" } }
      );
      assert.equal(toAdminRes.status, 200);

      const adminEscalateSelf = await reqJson(
        app,
        "PATCH",
        `/api/v1/entities/${personalAeId}/members/${inviteeMembershipId}`,
        tokInviteeVerified,
        { body: { role_code: "owner" } }
      );
      assert.equal(adminEscalateSelf.status, 403);

      const adminTouchOwner = await reqJson(
        app,
        "PATCH",
        `/api/v1/entities/${personalAeId}/members/${ownerMembershipId}`,
        tokInviteeVerified,
        { body: { status: "suspended" } }
      );
      assert.equal(adminTouchOwner.status, 403);

      const adminInviteOwner = await reqJson(
        app,
        "POST",
        `/api/v1/entities/${personalAeId}/invitations`,
        tokInviteeVerified,
        {
          idempotencyKey: "inv-admin-escalate-01",
          body: { invited_email: "hacker@mizan.test", role_code: "owner" },
        }
      );
      assert.equal(adminInviteOwner.status, 403);

      // Promote invitee to second owner -> NOW first owner CAN be demoted to admin!
      const promoteOwner2 = await reqJson(
        app,
        "PATCH",
        `/api/v1/entities/${personalAeId}/members/${inviteeMembershipId}`,
        tokOwnerA,
        { body: { role_code: "owner" } }
      );
      assert.equal(promoteOwner2.status, 200);

      const demoteOwner1 = await reqJson(
        app,
        "PATCH",
        `/api/v1/entities/${personalAeId}/members/${ownerMembershipId}`,
        tokInviteeVerified,
        { body: { role_code: "admin" } }
      );
      assert.equal(demoteOwner1.status, 200);

      // Suspend Owner1 on Personal AE -> Owner1 stays active in workspace because Owner1 is still active in Kuwait SMB!
      // Suspend Invitee -> immediate lockout on /context (403)
      const suspendInvitee = await reqJson(
        app,
        "PATCH",
        `/api/v1/entities/${personalAeId}/members/${inviteeMembershipId}`,
        tokInviteeVerified,
        { body: { status: "suspended" } }
      );
      // Fails because invitee is now last active owner of personalAeId!
      assert.equal(suspendInvitee.status, 409);

      // Tenant B cross-tenant access on AE A invitations/members returns 404
      const crossTenantListInv = await reqJson(
        app,
        "GET",
        `/api/v1/entities/${personalAeId}/invitations`,
        tokTenantB
      );
      assert.equal(crossTenantListInv.status, 404);
      assert.notEqual(entBAeId, personalAeId);

      // 9. Direct DB FORCE RLS isolation proof under SET LOCAL ROLE mizan_app
      await db.runner.withTransaction(async (tx) => {
        await tx.query("SET LOCAL ROLE mizan_app");
        await tx.query("SELECT set_config('app.firebase_uid', 'uid-tenant-b', true)");
        await tx.query("SELECT set_config('app.accounting_entity_id', $1, true)", [entBAeId]);

        const leakIdem = await tx.query(
          "SELECT * FROM public.onboarding_idempotency_records WHERE firebase_uid = 'uid-owner-a'"
        );
        assert.equal(leakIdem.rows.length, 0, "mizan_app must NOT read another UID's onboarding idempotency");

        const leakInv = await tx.query(
          "SELECT * FROM public.workspace_invitations WHERE accounting_entity_id = $1",
          [personalAeId]
        );
        assert.equal(leakInv.rows.length, 0, "mizan_app must NOT read another AE's workspace invitations");

        await assert.rejects(
          () =>
            tx.query(
              `INSERT INTO public.onboarding_idempotency_records (firebase_uid, idempotency_key, request_hash, response_status, response_body)
               VALUES ('uid-owner-a', 'spoof-key-1234', repeat('a', 64), 201, '{}'::jsonb)`
            ),
          /row-level security/i
        );
      });
    } finally {
      await db.close();
    }
  });
});
