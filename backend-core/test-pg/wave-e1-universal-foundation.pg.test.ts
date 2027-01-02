import assert from "node:assert/strict";
import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { runForwardOnlyMigrations } from "../src/db/pg-migrator.js";
import {
  createPgMembershipStore,
  createPgPersistencePort,
  withTenantAppTransaction,
} from "../src/db/pg-repository.js";
import { createMizanBackendApp } from "../src/http/app.js";
import type { TokenVerifier, VerifiedTokenClaims } from "../src/security/trusted-context.js";
import { createIsolatedDb, type IsolatedDb } from "./isolated-db.js";

function createMapTokenVerifier(claimsMap: Record<string, VerifiedTokenClaims>): TokenVerifier {
  return {
    async verifyBearerToken(token: string) {
      const hit = claimsMap[token];
      if (!hit) throw new Error("UNKNOWN_TEST_TOKEN");
      return hit;
    },
  };
}

describe("Wave E1/E2 — Live PostgreSQL Repository, FORCE RLS (152 tables), Restart-Persistence & Audit Trail", () => {
  let db: IsolatedDb;

  const principalOwnerA = randomUUID();
  const principalOperatorA = randomUUID();
  const principalViewerA = randomUUID();
  const principalOwnerB = randomUUID();
  const wsA = randomUUID();
  const wsB = randomUUID();
  const aeA = randomUUID();
  const aeB = randomUUID();
  const aeNoCurr = randomUUID();
  const leA = randomUUID();
  const siteA = randomUUID();
  const periodOpenA = randomUUID();
  const accCashA = randomUUID();
  const accArA = randomUUID();
  const accApA = randomUUID();
  const accRevA = randomUUID();

  const tokenOwnerA = "pg-e1-owner-a";
  const tokenOperatorA = "pg-e1-operator-a";
  const tokenViewerA = "pg-e1-viewer-a";
  const tokenOwnerB = "pg-e1-owner-b";

  const tokenVerifier = createMapTokenVerifier({
    [tokenOwnerA]: {
      firebaseUid: "fb-pg-e1-owner-a",
      email: "owner.a@mizancom.test",
      emailVerified: true,
      signInProvider: "password",
    },
    [tokenOperatorA]: {
      firebaseUid: "fb-pg-e1-operator-a",
      email: "operator.a@mizancom.test",
      emailVerified: true,
      signInProvider: "password",
    },
    [tokenViewerA]: {
      firebaseUid: "fb-pg-e1-viewer-a",
      email: "viewer.a@mizancom.test",
      emailVerified: true,
      signInProvider: "password",
    },
    [tokenOwnerB]: {
      firebaseUid: "fb-pg-e1-owner-b",
      email: "owner.b@mizancom.test",
      emailVerified: true,
      signInProvider: "password",
    },
  });

  before(async () => {
    db = await createIsolatedDb("wave_e1", "live", { ensureRolesOnPglite: true, poolMax: 10 });

    const firstRun = await runForwardOnlyMigrations(db.adminExec);
    assert.equal(firstRun.length, 45, "All 42 forward-only migrations must execute cleanly");
    assert.ok(firstRun.every((m) => m.newlyApplied === true));

    const secondRun = await runForwardOnlyMigrations(db.adminExec);
    assert.equal(secondRun.length, 45);
    assert.ok(secondRun.every((m) => m.newlyApplied === false), "Migrations 0026-0029 re-run must be 100% idempotent");

    // Verify 152 FORCE RLS tables across public schema (144 + 2 in Migration 0026 + 3 in Migration 0027 + 2 in Migration 0028)
    const rlsRes = await db.adminExec.query<{ cnt: number }>(
      `SELECT count(*)::int AS cnt
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = true AND c.relforcerowsecurity = true`
    );
    assert.equal(rlsRes.rows[0]?.cnt, 152, "FORCE RLS table count must equal 152 after Migration 0036");

    for (const tbl of ["analytical_dimensions", "budgets"]) {
      const check = await db.adminExec.query<{ ok: boolean }>(
        `SELECT (c.relrowsecurity AND c.relforcerowsecurity) AS ok
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relname = $1`,
        [tbl]
      );
      assert.equal(check.rows[0]?.ok, true, `Migration 0026 table ${tbl} must have ENABLE+FORCE RLS`);
    }

    // Seed Principals, Workspaces, Accounting Entities A & B, Legal Entity, Site, Memberships
    await db.adminExec.query(
      `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
       VALUES
         ($1, 'fb-pg-e1-owner-a', 'e1_owner_a', 'E1 Owner A', 'owner.a@mizancom.test', 'active'),
         ($2, 'fb-pg-e1-operator-a', 'e1_op_a', 'E1 Operator A', 'operator.a@mizancom.test', 'active'),
         ($3, 'fb-pg-e1-viewer-a', 'e1_view_a', 'E1 Viewer A', 'viewer.a@mizancom.test', 'active'),
         ($4, 'fb-pg-e1-owner-b', 'e1_owner_b', 'E1 Owner B', 'owner.b@mizancom.test', 'active')`,
      [principalOwnerA, principalOperatorA, principalViewerA, principalOwnerB]
    );

    await db.adminExec.query(
      `INSERT INTO public.workspaces (id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
       VALUES
         ($1, 'organization', 'Wave E1 WS A', $3, 'E1 Owner A', $3, 'E1 Owner A'),
         ($2, 'organization', 'Wave E1 WS B', $4, 'E1 Owner B', $4, 'E1 Owner B')`,
      [wsA, wsB, principalOwnerA, principalOwnerB]
    );

    await db.adminExec.query(
      `INSERT INTO public.workspace_memberships (workspace_id, principal_id, role_code, membership_status)
       VALUES
         ($1, $3, 'owner', 'active'),
         ($2, $4, 'owner', 'active')`,
      [wsA, wsB, principalOwnerA, principalOwnerB]
    );

    await db.adminExec.query(
      `INSERT INTO public.accounting_entities (
         id, workspace_id, entity_type, display_name, setup_state, base_currency_code, entity_timezone,
         created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
       ) VALUES
         ($1, $4, 'business', 'Wave E1 AE Alpha', 'configured', 'USD', 'UTC', $6, 'E1 Owner A', $6, 'E1 Owner A'),
         ($2, $5, 'business', 'Wave E1 AE Beta', 'configured', 'USD', 'UTC', $7, 'E1 Owner B', $7, 'E1 Owner B'),
         ($3, $4, 'business', 'Wave E1 AE No Currency', 'configured', 'USD', 'UTC', $6, 'E1 Owner A', $6, 'E1 Owner A')`,
      [aeA, aeB, aeNoCurr, wsA, wsB, principalOwnerA, principalOwnerB]
    );

    await db.adminExec.query(
      `INSERT INTO public.legal_entities (id, workspace_id, legal_name, country_code)
       VALUES ($1, $2, 'Wave E1 Alpha LLC', 'YE')`,
      [leA, wsA]
    );
    await db.adminExec.query(
      `INSERT INTO public.accounting_entity_legal_entity_links (accounting_entity_id, legal_entity_id)
       VALUES ($1, $2)`,
      [aeA, leA]
    );
    await db.adminExec.query(
      `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, is_main)
       VALUES ($1, $2, 'MAIN', 'Main Site', true)`,
      [siteA, aeA]
    );

    await db.adminExec.query(
      `INSERT INTO public.accounting_entity_memberships (accounting_entity_id, principal_id, role_code, status)
       VALUES
         ($1, $4, 'owner', 'active'),
         ($1, $5, 'operator', 'active'),
         ($1, $6, 'viewer', 'active'),
         ($2, $7, 'owner', 'active'),
         ($3, $4, 'owner', 'active')`,
      [aeA, aeB, aeNoCurr, principalOwnerA, principalOperatorA, principalViewerA, principalOwnerB]
    );

    // Seed authoritative base currency, open fiscal period, GL control accounts, and AR/AP posting maps for AE Alpha
    // (AE No Currency intentionally has NO public.currencies row to verify fail-closed 409 BASE_CURRENCY_NOT_CONFIGURED)
    await db.adminExec.query(
      `INSERT INTO public.currencies (accounting_entity_id, code, name, symbol, minor_unit_scale, display_scale, is_base)
       VALUES ($1, 'USD', 'US Dollar', '$', 2, 2, true)`,
      [aeA]
    );

    await db.adminExec.query(
      `INSERT INTO public.fiscal_periods (id, accounting_entity_id, code, name, start_date, end_date, status)
       VALUES ($1, $2, '2026-04', 'April 2026', '2026-04-01', '2026-04-30', 'open')`,
      [periodOpenA, aeA]
    );

    await db.adminExec.query(
      `INSERT INTO public.ledger_accounts (id, accounting_entity_id, code, name, account_class, normal_side, currency_code, is_postable, is_fx_position)
       VALUES
         ($1, $5, '1010', 'Main Cash USD', 'asset', 'debit', 'USD', true, false),
         ($2, $5, '1200', 'Accounts Receivable', 'asset', 'debit', 'USD', true, false),
         ($3, $5, '2010', 'Accounts Payable', 'liability', 'credit', 'USD', true, false),
         ($4, $5, '4010', 'Sales Revenue', 'revenue', 'credit', 'USD', true, false)`,
      [accCashA, accArA, accApA, accRevA, aeA]
    );

    await db.adminExec.query(
      `INSERT INTO public.posting_maps (accounting_entity_id, mapping_key, account_id, is_active, updated_by_user_id)
       VALUES
         ($1, 'ar_control', $2, true, $4),
         ($1, 'ap_control', $3, true, $4)`,
      [aeA, accArA, accApA, principalOwnerA]
    );
  });

  after(async () => {
    const closeReport = await db.close();
    assert.equal(closeReport.remainingConnectionsBeforeDrop, 0);
  });

  it("persists all 8 Wave E1 axes across app restart in PostgreSQL, appends real audit_logs, and enforces FORCE RLS cross-tenant isolation", async () => {
    const membershipStore = createPgMembershipStore(db.runner);
    const app1 = createMizanBackendApp({
      tokenVerifier,
      membershipStore,
      persistence: createPgPersistencePort(db.runner),
    });

    // 1. Axis A: Catalog & Entitlements
    const catRes = await app1.request(`/api/v1/entities/${aeA}/modules/universal-catalog`, {
      headers: { Authorization: `Bearer ${tokenOwnerA}` },
    });
    assert.equal(catRes.status, 200);
    const catJson: any = await catRes.json();
    assert.equal(catJson.data.total_modules, 60);
    assert.deepEqual(catJson.data.wave_counts, { E1: 2, E2: 17, E3: 16, E4: 17, E5: 8 });
    const m59Pg = catJson.data.modules.find((m: any) => m.module_code === "M59");
    assert.equal(m59Pg?.name_en, "A4 Printing & Stationery Layouts");
    assert.equal(m59Pg?.execution_wave, "E5");
    assert.equal(typeof m59Pg?.released, "boolean");
    assert.equal(typeof m59Pg?.quota_available, "boolean");

    const entRes = await app1.request(`/api/v1/entities/${aeA}/modules/M44/entitlement`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-ent-m44",
      },
      body: JSON.stringify({ status: "DISABLED", notes: "Disabled in PG test" }),
    });
    assert.equal(entRes.status, 403);

    const releaseRes = await app1.request(`/api/v1/entities/${aeA}/config`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-cfg-release",
      },
      body: JSON.stringify({
        scope_type: "ACCOUNTING_ENTITY",
        config_namespace: "modules",
        config_key: "m44.released",
        config_value: true,
        value_type: "boolean",
      }),
    });
    assert.equal(releaseRes.status, 403);

    const rejectedRows = await db.adminExec.query<{ e: number; c: number; a: number }>(
      `SELECT
         (SELECT count(*)::int FROM public.entity_module_entitlements WHERE accounting_entity_id = $1) AS e,
         (SELECT count(*)::int FROM public.configuration_entries WHERE config_key = 'm44.released') AS c,
         (SELECT count(*)::int FROM public.audit_logs
           WHERE accounting_entity_id = $1 AND action = 'module_entitlement.update') AS a`,
      [aeA]
    );
    assert.deepEqual(rejectedRows.rows[0], { e: 0, c: 0, a: 0 });

    await assert.rejects(
      () =>
        withTenantAppTransaction(db.runner, aeA, (tx) =>
          tx.query(
            `INSERT INTO public.entity_module_entitlements (accounting_entity_id, module_code, status, configured_by_principal_id)
             VALUES ($1, 'M44', 'ENABLED', $2)`,
            [aeA, principalOwnerA]
          )
        ),
      /permission denied|42501/i
    );

    // 2. Axis B: Hierarchical Configuration + Secret Masking + PLATFORM 403
    const platReject = await app1.request(`/api/v1/entities/${aeA}/config`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-cfg-plat-fail",
      },
      body: JSON.stringify({
        scope_type: "PLATFORM",
        config_namespace: "accounting",
        config_key: "default_coa_mode",
        config_value: "NOPE",
        value_type: "string",
      }),
    });
    assert.equal(platReject.status, 403);

    for (const [idx, cfg] of [
      {
        scope_type: "WORKSPACE",
        config_namespace: "accounting",
        config_key: "default_coa_mode",
        config_value: "WS_CUSTOM",
        value_type: "string",
      },
      {
        scope_type: "ACCOUNTING_ENTITY",
        config_namespace: "accounting",
        config_key: "default_coa_mode",
        config_value: "AE_IFRS",
        value_type: "string",
      },
      {
        scope_type: "SITE",
        site_id: siteA,
        config_namespace: "accounting",
        config_key: "default_coa_mode",
        config_value: "SITE_POS",
        value_type: "string",
      },
      {
        scope_type: "ACCOUNTING_ENTITY",
        config_namespace: "integrations",
        config_key: "secret_webhook_token",
        config_value: "raw-pg-secret-999",
        value_type: "string",
        is_secret: true,
      },
    ].entries()) {
      const r = await app1.request(`/api/v1/entities/${aeA}/config`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${tokenOwnerA}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `pg-idem-cfg-${idx}`,
        },
        body: JSON.stringify(cfg),
      });
      assert.equal(r.status, 200);
    }

    const resolveSiteRes = await app1.request(
      `/api/v1/entities/${aeA}/config/resolve?namespace=accounting&key=default_coa_mode&site_id=${siteA}`,
      { headers: { Authorization: `Bearer ${tokenOwnerA}` } }
    );
    assert.equal(resolveSiteRes.status, 200);
    const resolveSiteJson: any = await resolveSiteRes.json();
    assert.equal(resolveSiteJson.data.resolved_scope, "SITE");
    assert.equal(resolveSiteJson.data.effective_value, "SITE_POS");

    // 3. Axis D: Atomic Quota Reserve / Consume / Release / 503 QUOTA_EXCEEDED
    const rsv1Res = await app1.request(`/api/v1/entities/${aeA}/quotas/reserve`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-quota-rsv-1",
      },
      body: JSON.stringify({
        resource_type: "JOURNAL_ENTRY",
        reserved_amount: "40",
        ttl_seconds: 120,
      }),
    });
    assert.equal(rsv1Res.status, 201);
    const rsv1Json: any = await rsv1Res.json();

    const con1Res = await app1.request(`/api/v1/entities/${aeA}/quotas/consume`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-quota-con-1",
      },
      body: JSON.stringify({
        resource_type: "JOURNAL_ENTRY",
        delta_amount: "40",
        reservation_id: rsv1Json.data.id,
      }),
    });
    assert.equal(con1Res.status, 200);
    assert.equal(((await con1Res.json()) as any).data.balance_after, "40");

    const rsv2Res = await app1.request(`/api/v1/entities/${aeA}/quotas/reserve`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-quota-rsv-2",
      },
      body: JSON.stringify({
        resource_type: "JOURNAL_ENTRY",
        reserved_amount: "15",
        ttl_seconds: 120,
      }),
    });
    assert.equal(rsv2Res.status, 201);
    const rsv2Json: any = await rsv2Res.json();

    const rel2Res = await app1.request(`/api/v1/entities/${aeA}/quotas/release/${rsv2Json.data.id}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-quota-rel-2",
      },
      body: JSON.stringify({}),
    });
    assert.equal(rel2Res.status, 200);

    const quotaOverflowRes = await app1.request(`/api/v1/entities/${aeA}/quotas/reserve`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-quota-over",
      },
      body: JSON.stringify({
        resource_type: "JOURNAL_ENTRY",
        reserved_amount: "999999999",
        ttl_seconds: 60,
      }),
    });
    assert.equal(quotaOverflowRes.status, 503);

    // 4. Axis E: Custom Fields + PII Redaction + Operator Mutation + Audit
    const cfDefRes = await app1.request(`/api/v1/entities/${aeA}/custom-fields/definitions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-cf-def",
      },
      body: JSON.stringify({
        target_entity_type: "SALES_INVOICE",
        field_key: "customer_passport_id",
        field_label_en: "Passport ID",
        field_label_ar: "رقم الجواز",
        data_type: "text",
        pii_classification: "RESTRICTED_PII",
        is_required: false,
        enum_options: [],
      }),
    });
    assert.equal(cfDefRes.status, 201);

    const targetEntityId = randomUUID();
    const cfWriteOp = await app1.request(`/api/v1/entities/${aeA}/custom-fields/values`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenOperatorA}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        target_entity_id: targetEntityId,
        field_key: "customer_passport_id",
        value: "PASS-2026-8899",
      }),
    });
    assert.equal(cfWriteOp.status, 200);

    // 5. Axis F: Declarative Rules AST
    const ruleRes = await app1.request(`/api/v1/entities/${aeA}/rules`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-rule-1",
      },
      body: JSON.stringify({
        rule_code: "PG_BIG_INVOICE_ALERT",
        rule_name_en: "Large Invoice Guard",
        rule_name_ar: "تنبيه الفاتورة الكبيرة",
        target_event: "ON_INVOICE_SUBMIT",
        ast_expression: { op: "GT", field: "total_amount_minor", value: 500000 },
        action_type: "ROUTE_APPROVAL",
        action_payload: { required_role: "admin" },
        is_enabled: true,
      }),
    });
    assert.equal(ruleRes.status, 201);

    // 6. Axis G: Compliance Pack Opt-In
    const compSubRes = await app1.request(`/api/v1/entities/${aeA}/compliance/subscriptions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-comp-zatca",
      },
      body: JSON.stringify({
        pack_code: "ZATCA_PHASE_2",
        status: "ACTIVE",
        configuration_data: { environment: "SANDBOX" },
      }),
    });
    assert.equal(compSubRes.status, 201);

    // 7. Axis H: Device Trust Enroll -> Challenge -> Verify -> Replay 401 -> Admin Revoke
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const spkiB64 = publicKey.export({ type: "spki", format: "der" }).toString("base64");

    // Enrollment needs device.register (owner/admin): the operator is refused.
    const operatorEnroll = await app1.request("/api/v1/profile/devices/enroll", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenOperatorA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-dev-enroll-operator",
      },
      body: JSON.stringify({
        accounting_entity_id: aeA,
        device_name: "PG Operator Handheld",
        platform: "android",
        public_key_spki_base64: spkiB64,
      }),
    });
    assert.equal(operatorEnroll.status, 403);

    const enrollRes = await app1.request("/api/v1/profile/devices/enroll", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-dev-enroll",
      },
      body: JSON.stringify({
        accounting_entity_id: aeA,
        device_name: "PG Android Handheld",
        platform: "android",
        public_key_spki_base64: spkiB64,
      }),
    });
    assert.equal(enrollRes.status, 201);
    const deviceId = (((await enrollRes.json()) as any).data.id) as string;

    const chRes = await app1.request("/api/v1/devices/challenge", {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenOwnerA}`, "Content-Type": "application/json" },
      body: JSON.stringify({ device_id: deviceId, client_timestamp: new Date().toISOString() }),
    });
    assert.equal(chRes.status, 200);
    const chNonce = (((await chRes.json()) as any).data.challenge_nonce) as string;

    const payloadHash = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const signer = createSign("SHA256");
    signer.update(`${chNonce}:${payloadHash}`);
    const sigB64 = signer.sign(privateKey).toString("base64");

    const verifyOk = await app1.request("/api/v1/devices/verify-signature", {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenOwnerA}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        device_id: deviceId,
        challenge_nonce: chNonce,
        signature_base64: sigB64,
        payload_canonical_hash: payloadHash,
      }),
    });
    assert.equal(verifyOk.status, 200);

    const verifyReplay = await app1.request("/api/v1/devices/verify-signature", {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenOwnerA}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        device_id: deviceId,
        challenge_nonce: chNonce,
        signature_base64: sigB64,
        payload_canonical_hash: payloadHash,
      }),
    });
    assert.equal(verifyReplay.status, 401);

    const revokeRes = await app1.request(`/api/v1/entities/${aeA}/devices/${deviceId}/status`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-dev-revoke",
      },
      body: JSON.stringify({ status: "REVOKED", revocation_reason: "Decommissioned" }),
    });
    assert.equal(revokeRes.status, 200);

    // -----------------------------------------------------------------------
    // RESTART PERSISTENCE PROOF: Instantiate fresh app2 with clean runtime
    // -----------------------------------------------------------------------
    const app2 = createMizanBackendApp({
      tokenVerifier,
      membershipStore,
      persistence: createPgPersistencePort(db.runner),
    });

    const cat2 = await app2.request(`/api/v1/entities/${aeA}/modules/universal-catalog`, {
      headers: { Authorization: `Bearer ${tokenOwnerA}` },
    });
    assert.equal(cat2.status, 200);
    const cat2Modules = ((await cat2.json()) as any).data.modules as any[];
    assert.equal(cat2Modules.find((m) => m.module_code === "M44").entitled, false);

    const cfgList2 = await app2.request(`/api/v1/entities/${aeA}/config`, {
      headers: { Authorization: `Bearer ${tokenOwnerA}` },
    });
    assert.equal(cfgList2.status, 200);
    const cfgListData = ((await cfgList2.json()) as any).data as any[];
    assert.equal(
      cfgListData.find((c) => c.config_key === "secret_webhook_token")?.config_value,
      "***MASKED***"
    );

    const quota2 = await app2.request(`/api/v1/entities/${aeA}/quotas/status`, {
      headers: { Authorization: `Bearer ${tokenOwnerA}` },
    });
    assert.equal(quota2.status, 200);
    assert.equal(((await quota2.json()) as any).data.resources.JOURNAL_ENTRY.used, "40");

    const cfOpRead = await app2.request(`/api/v1/entities/${aeA}/custom-fields/values/${targetEntityId}`, {
      headers: { Authorization: `Bearer ${tokenOperatorA}` },
    });
    assert.equal(((await cfOpRead.json()) as any).data.customer_passport_id, "***REDACTED***");

    const cfOwnerRead = await app2.request(`/api/v1/entities/${aeA}/custom-fields/values/${targetEntityId}`, {
      headers: { Authorization: `Bearer ${tokenOwnerA}` },
    });
    assert.equal(((await cfOwnerRead.json()) as any).data.customer_passport_id, "PASS-2026-8899");

    const eval2 = await app2.request(`/api/v1/entities/${aeA}/rules/evaluate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenOwnerA}`, "Content-Type": "application/json" },
      body: JSON.stringify({ target_event: "ON_INVOICE_SUBMIT", context_data: { total_amount_minor: "750000" } }),
    });
    assert.equal(eval2.status, 200);
    assert.equal(((await eval2.json()) as any).data[0].matched, true);

    const subs2 = await app2.request(`/api/v1/entities/${aeA}/compliance/subscriptions`, {
      headers: { Authorization: `Bearer ${tokenOwnerA}` },
    });
    assert.equal(((await subs2.json()) as any).data[0].status, "ACTIVE");

    const entDev2 = await app2.request(`/api/v1/entities/${aeA}/devices`, {
      headers: { Authorization: `Bearer ${tokenOwnerA}` },
    });
    assert.equal(((await entDev2.json()) as any).data[0].status, "REVOKED");

    // -----------------------------------------------------------------------
    // AUDIT LOG PROOF: Verify fn_append_audit_log rows persisted in audit_logs
    // -----------------------------------------------------------------------
    const auditActionsRes = await withTenantAppTransaction(db.runner, aeA, (tx) =>
      tx.query<{ action: string }>(`SELECT action FROM public.audit_logs ORDER BY created_at_utc ASC`)
    );
    const actions = new Set(auditActionsRes.rows.map((r) => r.action));
    for (const expectedAction of [
      "configuration.upsert",
      "quota.reserve",
      "quota.consume",
      "quota.release",
      "custom_field.create_def",
      "custom_field.set_pii_value",
      "declarative_rule.upsert",
      "compliance_pack.subscribe",
      "device.enroll",
      "device.revoked",
    ]) {
      assert.ok(actions.has(expectedAction), `Missing audit_logs entry for '${expectedAction}'`);
    }
    assert.ok(!actions.has("module_entitlement.update"), "rejected entitlement write must not be audited as success");

    // -----------------------------------------------------------------------
    // CROSS-TENANT FORCE RLS PROOF under mizan_app as Tenant B
    // -----------------------------------------------------------------------
    const tenantBCounts = await withTenantAppTransaction(
      db.runner,
      aeB,
      async (tx) => {
        const entCnt = await tx.query<{ c: number }>(`SELECT count(*)::int AS c FROM public.entity_module_entitlements`);
        const cfgNonPlatformCnt = await tx.query<{ c: number }>(
          `SELECT count(*)::int AS c FROM public.configuration_entries WHERE scope_type != 'PLATFORM'`
        );
        const qLedCnt = await tx.query<{ c: number }>(`SELECT count(*)::int AS c FROM public.quota_usage_ledger`);
        const qResCnt = await tx.query<{ c: number }>(`SELECT count(*)::int AS c FROM public.quota_reservations`);
        const cfDefCnt = await tx.query<{ c: number }>(`SELECT count(*)::int AS c FROM public.custom_field_definitions`);
        const cfValCnt = await tx.query<{ c: number }>(`SELECT count(*)::int AS c FROM public.custom_field_values`);
        const ruleCnt = await tx.query<{ c: number }>(`SELECT count(*)::int AS c FROM public.declarative_rules`);
        const compSubCnt = await tx.query<{ c: number }>(`SELECT count(*)::int AS c FROM public.entity_compliance_subscriptions`);
        const devCnt = await tx.query<{ c: number }>(`SELECT count(*)::int AS c FROM public.registered_devices`);
        const chCnt = await tx.query<{ c: number }>(`SELECT count(*)::int AS c FROM public.device_auth_challenges`);
        return [
          entCnt,
          cfgNonPlatformCnt,
          qLedCnt,
          qResCnt,
          cfDefCnt,
          cfValCnt,
          ruleCnt,
          compSubCnt,
          devCnt,
          chCnt,
        ].map((r) => r.rows[0]?.c ?? -1);
      },
      principalOwnerB
    );
    assert.deepEqual(tenantBCounts, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

    // Cross-tenant INSERT into device_auth_challenges targeting Tenant A device MUST fail RLS
    await assert.rejects(
      () =>
        withTenantAppTransaction(
          db.runner,
          aeB,
          async (tx) => {
            await tx.query("SELECT set_config('app.firebase_uid', $1, true)", ["fb-pg-e1-owner-b"]);
            await tx.query(
              `INSERT INTO public.device_auth_challenges (device_id, challenge_nonce, client_timestamp, expires_at_utc)
               VALUES ($1, $2, now(), now() + interval '300 seconds')`,
              [deviceId, "x".repeat(48)]
            );
          },
          principalOwnerB
        ),
      /row-level security policy|42501/i
    );

    // Direct INSERT into PLATFORM scope as mizan_app MUST fail RLS
    await assert.rejects(
      () =>
        withTenantAppTransaction(
          db.runner,
          aeA,
          async (tx) => {
            await tx.query(
              `INSERT INTO public.configuration_entries (scope_type, config_namespace, config_key, config_value, value_type)
               VALUES ('PLATFORM', 'security', 'tamper_attempt', 'true'::jsonb, 'boolean')`
            );
          },
          principalOwnerA
        ),
      /row-level security policy|42501/i
    );

    // REVOKE TRUNCATE enforced on 0022 tables
    await assert.rejects(
      () =>
        withTenantAppTransaction(db.runner, aeA, (tx) => tx.query(`TRUNCATE TABLE public.declarative_rules`)),
      /permission denied/i
    );

    // W0-A: platform keys and usage counters are protected from direct mizan_app SQL
    for (const [statement, params] of [
      [
        `INSERT INTO public.configuration_entries (scope_type, accounting_entity_id, config_namespace, config_key, config_value, value_type)
         VALUES ('ACCOUNTING_ENTITY', $1, 'MODULES', 'E4.Released', 'true'::jsonb, 'boolean')`,
        [aeA],
      ],
      [
        `INSERT INTO public.configuration_entries (scope_type, accounting_entity_id, config_namespace, config_key, config_value, value_type)
         VALUES ('ACCOUNTING_ENTITY', $1, 'quotas', 'max_monthly_api_calls', '999'::jsonb, 'number')`,
        [aeA],
      ],
      [
        `INSERT INTO public.quota_usage_ledger (accounting_entity_id, resource_type, delta_amount, balance_after, operation_type, idempotency_key, actor_principal_id)
         VALUES ($1, 'JOURNAL_ENTRY', -40, 0, 'CONSUME', 'w0a-negative', $2)`,
        [aeA, principalOwnerA],
      ],
      [
        `INSERT INTO public.quota_usage_ledger (accounting_entity_id, resource_type, delta_amount, balance_after, operation_type, idempotency_key, actor_principal_id)
         VALUES ($1, 'JOURNAL_ENTRY', 1, 0, 'RESET', 'w0a-reset', $2)`,
        [aeA, principalOwnerA],
      ],
      [`UPDATE public.quota_reservations SET status = 'ACTIVE' WHERE status <> 'ACTIVE'`, []],
      [`UPDATE public.quota_reservations SET reserved_amount = 1`, []],
      [`DELETE FROM public.quota_usage_ledger`, []],
    ] as const) {
      await assert.rejects(
        () => withTenantAppTransaction(db.runner, aeA, (tx) => tx.query(statement, [...params]), principalOwnerA),
        /permission denied|row-level security policy|QUOTA_/i
      );
    }

    // W0-A: concurrent replay of one idempotency key yields exactly one ledger row
    const replayBody = JSON.stringify({
      resource_type: "JOURNAL_ENTRY",
      delta_amount: "7",
    });
    const replays = await Promise.all(
      [1, 2, 3, 4, 5].map(() =>
        app2.request(`/api/v1/entities/${aeA}/quotas/consume`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${tokenOwnerA}`,
            "Content-Type": "application/json",
            "Idempotency-Key": "pg-w0a-concurrent-1",
          },
          body: replayBody,
        })
      )
    );
    assert.deepEqual(replays.map((r) => r.status), [200, 200, 200, 200, 200]);
    const replayRows = await db.adminExec.query<{ c: number; total: string }>(
      `SELECT count(*) FILTER (WHERE idempotency_key = 'pg-w0a-concurrent-1')::int AS c, SUM(delta_amount)::text AS total
       FROM public.quota_usage_ledger WHERE accounting_entity_id = $1 AND resource_type = 'JOURNAL_ENTRY'`,
      [aeA]
    );
    assert.deepEqual(replayRows.rows[0], { c: 1, total: "47" });

    // W0-A: forged balance_after and forged actor are rejected for direct mizan_app SQL
    for (const [balance, actor, expected] of [
      [999999, principalOwnerA, /QUOTA_BALANCE_MISMATCH/],
      [48, principalOwnerB, /QUOTA_ACTOR_MISMATCH/],
    ] as const) {
      await assert.rejects(
        () =>
          withTenantAppTransaction(
            db.runner,
            aeA,
            (tx) =>
              tx.query(
                `INSERT INTO public.quota_usage_ledger (accounting_entity_id, resource_type, delta_amount, balance_after, operation_type, idempotency_key, actor_principal_id)
                 VALUES ($1, 'JOURNAL_ENTRY', 1, $2, 'CONSUME', 'w0a-forged', $3)`,
                [aeA, balance, actor]
              ),
            principalOwnerA
          ),
        expected
      );
    }

    // W0-A: reservation state machine and limits, enforced for direct mizan_app SQL
    const asTenant = (statement: string, params: unknown[] = []) =>
      withTenantAppTransaction(db.runner, aeA, (tx) => tx.query(statement, params), principalOwnerA);
    const insertRsv = `INSERT INTO public.quota_reservations
         (accounting_entity_id, resource_type, reserved_amount, status, idempotency_key, actor_principal_id, expires_at_utc)
       VALUES ($1, 'JOURNAL_ENTRY', $2::bigint, 'ACTIVE', $3, $4, now() + interval '1 hour')`;
    await asTenant(insertRsv, [aeA, "1", "w0a-rsv", principalOwnerA]);
    const onRsv = (set: string) => `UPDATE public.quota_reservations SET ${set} WHERE idempotency_key = 'w0a-rsv'`;
    for (const set of [
      "status = 'ACTIVE'",
      "status = 'EXPIRED'",
      "status = 'CONSUMED'",
      "status = 'CONSUMED', consumed_at_utc = now() - interval '1 day'",
      "status = 'RELEASED', released_at_utc = now() + interval '1 day'",
      "status = 'RELEASED', released_at_utc = now(), consumed_at_utc = now()",
      "reserved_amount = 999",
      "expires_at_utc = now() + interval '9 days'",
    ]) {
      await assert.rejects(() => asTenant(onRsv(set)), /permission denied|QUOTA_/);
    }
    await asTenant(onRsv("status = 'RELEASED', released_at_utc = now()"));
    await assert.rejects(
      () => asTenant(onRsv("status = 'CONSUMED', consumed_at_utc = now()")),
      /QUOTA_RESERVATION_IS_FINAL/
    );
    await assert.rejects(
      () => asTenant(insertRsv, [aeA, "999999999", "w0a-rsv-over", principalOwnerA]),
      /QUOTA_LIMIT_EXCEEDED/
    );
    await assert.rejects(
      () =>
        asTenant(
          `INSERT INTO public.quota_usage_ledger (accounting_entity_id, resource_type, delta_amount, balance_after, operation_type, idempotency_key, actor_principal_id)
           VALUES ($1, 'JOURNAL_ENTRY', 999999999, 1000000046, 'CONSUME', 'w0a-over', $2)`,
          [aeA, principalOwnerA]
        ),
      /QUOTA_(LIMIT_EXCEEDED|BALANCE_MISMATCH)/
    );

    // W0-A: legacy entitlement rows keep their meaning (historical tenant-written fixtures)
    await db.adminExec.query(
      `INSERT INTO public.entity_module_entitlements (accounting_entity_id, module_code, status, configured_by_principal_id)
       VALUES ($1, 'M46', 'ENABLED', $2), ($1, 'M10', 'DISABLED', $2)`,
      [aeA, principalOwnerA]
    );
    const legacyCat = await app2.request(`/api/v1/entities/${aeA}/modules/universal-catalog`, {
      headers: { Authorization: `Bearer ${tokenOwnerA}` },
    });
    const legacyModules = ((await legacyCat.json()) as any).data.modules as any[];
    assert.equal(legacyModules.find((x) => x.module_code === "M46").entitled, true);
    assert.equal(legacyModules.find((x) => x.module_code === "M10").entitled, false);

    // M03 Named Journals & M06 Unified Parties live PostgreSQL + FORCE RLS proof
    const crJournalRes = await app2.request(`/api/v1/entities/${aeA}/journals`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-journal-1",
      },
      body: JSON.stringify({
        command_id: randomUUID(),
        execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
        schema_version: 1,
        payload: { code: "GEN-PG", name: "General Journal PG", journal_type: "general", is_active: true },
      }),
    });
    assert.equal(crJournalRes.status, 201);
    const createdJournalId = (((await crJournalRes.json()) as any).data.id) as string;

    const listJournalB = await withTenantAppTransaction(
      db.runner,
      aeB,
      (tx) => tx.query<{ c: number }>(`SELECT count(*)::int AS c FROM public.journals WHERE id = $1`, [createdJournalId]),
      principalOwnerB
    );
    assert.equal(listJournalB.rows[0]?.c, 0, "Tenant B must see 0 rows of Tenant A journals");

    // Post balanced journal entry linked to M03 named journal, then reverse it
    const postJeRes = await app2.request(`/api/v1/entities/${aeA}/journal-entries`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-m03-je-1",
      },
      body: JSON.stringify({
        command_id: randomUUID(),
        execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
        schema_version: 1,
        payload: {
          fiscal_period_id: periodOpenA,
          journal_id: createdJournalId,
          entry_date: "2026-04-15",
          description: "M03 named journal entry proof",
          lines: [
            {
              account_id: accCashA,
              currency_code: "USD",
              amount_minor: "10000",
              exchange_rate: "1.000000",
              memo: "Dr Cash",
            },
            {
              account_id: accRevA,
              currency_code: "USD",
              amount_minor: "-10000",
              exchange_rate: "1.000000",
              memo: "Cr Revenue",
            },
          ],
        },
      }),
    });
    assert.equal(postJeRes.status, 201);
    const postedJeBody = (await postJeRes.json()) as { data: { id: string; journal_id: string | null } };
    assert.equal(postedJeBody.data.journal_id, createdJournalId, "Posted JE must preserve M03 journal_id");

    const revJeRes = await app2.request(`/api/v1/entities/${aeA}/journal-entries/${postedJeBody.data.id}/reverse`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-m03-je-rev-1",
      },
      body: JSON.stringify({
        command_id: randomUUID(),
        execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
        schema_version: 1,
        payload: {
          fiscal_period_id: periodOpenA,
          reversal_date: "2026-04-16",
          reason: "M03 reversal verification",
        },
      }),
    });
    assert.equal(revJeRes.status, 201);
    const revJeBody = (await revJeRes.json()) as {
      data: { reversal_of_id: string | null; journal_id: string | null };
    };
    assert.equal(revJeBody.data.reversal_of_id, postedJeBody.data.id, "Reversal JE must reference original JE");
    assert.equal(revJeBody.data.journal_id, createdJournalId, "Reversal JE must preserve M03 journal_id");

    const crPartyRes = await app2.request(`/api/v1/entities/${aeA}/parties`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-party-1",
      },
      body: JSON.stringify({
        command_id: randomUUID(),
        execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
        schema_version: 1,
        payload: {
          display_name: "PG Unified Partner",
          link_role: "both",
          code: "UP-PG-01",
          credit_limit_minor: "50000",
          payment_terms_days: 30,
        },
      }),
    });
    assert.equal(crPartyRes.status, 201);
    const crPartyBody = (await crPartyRes.json()) as {
      data: { party_identity_id: string; party_role: string | null; code: string | null };
    };
    assert.equal(crPartyBody.data.party_role, "both");
    assert.equal(crPartyBody.data.code, "UP-PG-01");

    const partyLinksB = await withTenantAppTransaction(
      db.runner,
      aeB,
      (tx) =>
        tx.query<{ c: number }>(
          `SELECT count(*)::int AS c FROM public.accounting_entity_party_links WHERE workspace_party_id = $1`,
          [crPartyBody.data.party_identity_id]
        ),
      principalOwnerB
    );
    assert.equal(partyLinksB.rows[0]?.c, 0, "Tenant B must see 0 rows of Tenant A party links");

    // Negative fail-closed proof: entity without base currency row MUST return 409 BASE_CURRENCY_NOT_CONFIGURED
    const missingBaseCurrRes = await app2.request(`/api/v1/entities/${aeNoCurr}/parties`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenOwnerA}`,
        "Content-Type": "application/json",
        "Idempotency-Key": "pg-idem-party-no-base-currency",
      },
      body: JSON.stringify({
        command_id: randomUUID(),
        execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
        schema_version: 1,
        payload: {
          display_name: "Blocked Partner Without Currency",
          link_role: "both",
          code: "UP-BLOCK-01",
          credit_limit_minor: "0",
          payment_terms_days: 0,
        },
      }),
    });
    assert.equal(missingBaseCurrRes.status, 409, "Entity without base currency row must fail closed with 409");
    const missingBaseCurrBody = (await missingBaseCurrRes.json()) as {
      error?: { details?: { conflict_reason?: string } };
    };
    assert.equal(
      missingBaseCurrBody.error?.details?.conflict_reason,
      "BASE_CURRENCY_NOT_CONFIGURED",
      "Expected fail-closed conflict_reason BASE_CURRENCY_NOT_CONFIGURED"
    );
  });
});
