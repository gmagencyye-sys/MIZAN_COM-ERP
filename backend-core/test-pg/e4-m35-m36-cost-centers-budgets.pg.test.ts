import assert from "node:assert/strict";
import { createDecipheriv, createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { computeCanonicalRequestHash } from "../src/contracts/canonical-hash.js";
import { DEFAULT_MIGRATIONS_DIR, runForwardOnlyMigrations, type SqlExecutor } from "../src/db/pg-migrator.js";
import {
  createPgMembershipStore,
  createPgPersistencePort,
  withTenantAppTransaction,
  type PgSessionRunner,
} from "../src/db/pg-repository.js";
import { createMizanBackendApp } from "../src/http/app.js";
import type { TokenVerifier, VerifiedTokenClaims } from "../src/security/trusted-context.js";
import { canRunTwoConnectionPgTests, createIsolatedDb as createSharedIsolatedDb } from "./isolated-db.js";

const createIsolatedDb = (label: string) =>
  createSharedIsolatedDb("e4_m35_m36", label, { ensureRolesOnPglite: true, maxPoolSize: 10 });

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
  expectedVersion?: number;
}) {
  const path = `/api/v1/entities/${params.aeId}${params.subPath}`;
  const { requestHash } = computeCanonicalRequestHash({
    method: params.method,
    path,
    accountingEntityId: params.aeId,
    payload: params.payload,
    ...(params.expectedVersion !== undefined ? { expectedVersion: params.expectedVersion } : {}),
  });
  const res = await params.app.request(path, {
    method: params.method,
    headers: {
      Authorization: `Bearer ${params.token}`,
      "Content-Type": "application/json",
      "Idempotency-Key": params.idemKey ?? `idem-${randomUUID()}`,
      "X-Request-Hash": requestHash,
    },
    body: JSON.stringify({
      command_id: randomUUID(),
      execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
      schema_version: 1,
      ...(params.expectedVersion !== undefined ? { expected_version: params.expectedVersion } : {}),
      payload: params.payload,
    }),
  });
  const text = await res.text();
  return { status: res.status, json: JSON.parse(text) as Record<string, unknown> };
}

function decryptM56BackupRow(
  aeId: string,
  row: {
    iv_b64: string;
    auth_tag_b64: string;
    ciphertext_b64: string;
  }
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

async function seedE4World(adminExec: SqlExecutor) {
  const ownerA = randomUUID();
  const adminA = randomUUID();
  const accountantA = randomUUID();
  const operatorA = randomUUID();
  const viewerA = randomUUID();
  const ownerB = randomUUID();

  const wsA = randomUUID();
  const wsB = randomUUID();
  const aeA = randomUUID();
  const aeB = randomUUID();
  const siteA = randomUUID();
  const siteB = randomUUID();
  const periodA = randomUUID();
  const periodA2 = randomUUID();
  const periodB = randomUUID();
  const journalA = randomUUID();
  const journalB = randomUUID();

  const cashAccA = randomUUID();
  const expAccA = randomUUID();
  const expZeroAccA = randomUUID();
  const revAccA = randomUUID();
  const apAccA = randomUUID();
  const cashAccB = randomUUID();
  const expAccB = randomUUID();

  const wsPartyA = randomUUID();
  const suppLinkA = randomUUID();

  await adminExec.query(
    `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
     VALUES
       ($1, 'fb-e4-owner-a', 'e4_owner_a', 'E4 Owner A', 'owner.a@mizan.test', 'active'),
       ($2, 'fb-e4-admin-a', 'e4_admin_a', 'E4 Admin A', 'admin.a@mizan.test', 'active'),
       ($3, 'fb-e4-acct-a',  'e4_acct_a',  'E4 Accountant A', 'acct.a@mizan.test', 'active'),
       ($4, 'fb-e4-op-a',    'e4_op_a',    'E4 Operator A', 'op.a@mizan.test', 'active'),
       ($5, 'fb-e4-view-a',  'e4_view_a',  'E4 Viewer A', 'view.a@mizan.test', 'active'),
       ($6, 'fb-e4-owner-b', 'e4_owner_b', 'E4 Owner B', 'owner.b@mizan.test', 'active')`,
    [ownerA, adminA, accountantA, operatorA, viewerA, ownerB]
  );

  await adminExec.query(
    `INSERT INTO public.workspaces (id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
     VALUES
       ($1, 'organization', 'E4 WS A', $3, 'E4 Owner A', $3, 'E4 Owner A'),
       ($2, 'organization', 'E4 WS B', $4, 'E4 Owner B', $4, 'E4 Owner B')`,
    [wsA, wsB, ownerA, ownerB]
  );

  await adminExec.query(
    `INSERT INTO public.accounting_entities (id, workspace_id, entity_type, display_name, setup_state, base_currency_code, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
     VALUES
       ($1, $3, 'business', 'E4 Alpha', 'configured', 'SAR', $5, 'E4 Owner A', $5, 'E4 Owner A'),
       ($2, $4, 'business', 'E4 Beta',  'configured', 'SAR', $6, 'E4 Owner B', $6, 'E4 Owner B')`,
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
    [aeA, aeB, ownerA, adminA, accountantA, operatorA, viewerA, ownerB]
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
       ($2, 'SAR', 'Saudi Riyal', 'SAR', 2, 2, true)`,
    [aeA, aeB]
  );

  await adminExec.query(
    `INSERT INTO public.fiscal_periods (id, accounting_entity_id, code, name, start_date, end_date, status)
     VALUES
       ($1, $4, '2026-Q1', 'Q1 2026', '2026-01-01', '2026-03-31', 'open'),
       ($2, $4, '2026-Q2', 'Q2 2026', '2026-04-01', '2026-06-30', 'open'),
       ($3, $5, '2026-Q1', 'Q1 2026 B', '2026-01-01', '2026-03-31', 'open')`,
    [periodA, periodA2, periodB, aeA, aeB]
  );

  await adminExec.query(
    `INSERT INTO public.journals (
       id, accounting_entity_id, code, name, journal_type, is_active,
       created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
     )
     VALUES
       ($1, $3, 'GEN', 'General Journal', 'general', true, $5, 'E4 Owner A', $5, 'E4 Owner A'),
       ($2, $4, 'GEN', 'General Journal B', 'general', true, $6, 'E4 Owner B', $6, 'E4 Owner B')`,
    [journalA, journalB, aeA, aeB, ownerA, ownerB]
  );

  await adminExec.query(
    `INSERT INTO public.ledger_accounts (id, accounting_entity_id, code, name, account_class, normal_side, currency_code, is_postable)
     VALUES
       ($1, $8, '1010', 'Cash SAR', 'asset', 'debit', 'SAR', true),
       ($2, $8, '5100', 'Operating Expense', 'expense', 'debit', 'SAR', true),
       ($3, $8, '5200', 'Unbudgeted Expense', 'expense', 'debit', 'SAR', true),
       ($4, $8, '4100', 'Consulting Revenue', 'revenue', 'credit', 'SAR', true),
       ($5, $8, '2100', 'Accounts Payable', 'liability', 'credit', 'SAR', true),
       ($6, $9, '1010', 'Cash B', 'asset', 'debit', 'SAR', true),
       ($7, $9, '5100', 'Expense B', 'expense', 'debit', 'SAR', true)`,
    [cashAccA, expAccA, expZeroAccA, revAccA, apAccA, cashAccB, expAccB, aeA, aeB]
  );

  await adminExec.query(
    `INSERT INTO public.posting_maps (id, accounting_entity_id, mapping_key, account_id, is_active, updated_by_user_id)
     VALUES
       ($1, $2, 'ap_control', $3, true, $6),
       ($4, $2, 'cash_control', $5, true, $6)`,
    [randomUUID(), aeA, apAccA, randomUUID(), cashAccA, ownerA]
  );

  await adminExec.query(
    `INSERT INTO public.workspace_party_identities (id, workspace_id, display_name)
     VALUES ($1, $2, 'Acme Vendor')`,
    [wsPartyA, wsA]
  );
  await adminExec.query(
    `INSERT INTO public.accounting_entity_party_links (
       id, accounting_entity_id, workspace_party_id, party_kind, code, currency_code, control_account_id, is_active
     ) VALUES ($1, $2, $3, 'supplier', 'SUP-E4-01', 'SAR', $4, true)`,
    [suppLinkA, aeA, wsPartyA, apAccA]
  );

  await adminExec.query(
    `INSERT INTO public.p2p_matching_tolerances (
       accounting_entity_id, qty_tolerance_bps, price_tolerance_bps, tax_tolerance_minor,
       require_maker_checker_above_minor, updated_by_user_id, updated_at_utc
     ) VALUES ($1, 0, 0, 0, 100000000, $2, '2026-01-01T00:00:00Z')`,
    [aeA, ownerA]
  );

  const verifier = createMapTokenVerifier({
    "tok-owner-a": { firebaseUid: "fb-e4-owner-a", email: "owner.a@mizan.test", emailVerified: true, signInProvider: "password" },
    "tok-admin-a": { firebaseUid: "fb-e4-admin-a", email: "admin.a@mizan.test", emailVerified: true, signInProvider: "password" },
    "tok-acct-a": { firebaseUid: "fb-e4-acct-a", email: "acct.a@mizan.test", emailVerified: true, signInProvider: "password" },
    "tok-op-a": { firebaseUid: "fb-e4-op-a", email: "op.a@mizan.test", emailVerified: true, signInProvider: "password" },
    "tok-view-a": { firebaseUid: "fb-e4-view-a", email: "view.a@mizan.test", emailVerified: true, signInProvider: "password" },
    "tok-owner-b": { firebaseUid: "fb-e4-owner-b", email: "owner.b@mizan.test", emailVerified: true, signInProvider: "password" },
  });

  return {
    verifier,
    aeA,
    aeB,
    periodA,
    periodA2,
    periodB,
    cashAccA,
    expAccA,
    expZeroAccA,
    revAccA,
    apAccA,
    cashAccB,
    expAccB,
    suppLinkA,
  };
}

describe("Wave E4 Slice 1 — PostgreSQL Full Vertical Closure: M35 (Cost Centers & Dimensions) + M36 (Budgets & Variance Control)", () => {
  it("Migration 0026 clears legacy self-parent links before validating the self-parent CHECK", () => {
    const sql = readFileSync(
      `${DEFAULT_MIGRATIONS_DIR}/0026_e4_m35_m36_cost_centers_and_budgets.sql`,
      "utf8"
    );
    const cleanupIndex = sql.indexOf("UPDATE public.cost_centers c");
    const selfParentCheckIndex = sql.indexOf("ADD CONSTRAINT chk_cost_centers_no_self_parent");
    const compositeParentFkIndex = sql.indexOf("ADD CONSTRAINT fk_cost_centers_ae_parent");
    assert.ok(cleanupIndex >= 0, "Migration 0026 must include legacy parent cleanup");
    assert.ok(selfParentCheckIndex >= 0, "Migration 0026 must add the self-parent CHECK");
    assert.ok(compositeParentFkIndex >= 0, "Migration 0026 must add the composite parent FK");
    assert.ok(cleanupIndex < selfParentCheckIndex, "Legacy self-parent cleanup must precede CHECK validation");
    assert.ok(cleanupIndex < compositeParentFkIndex, "Legacy parent cleanup must precede composite FK validation");
  });
  it("verifies M35 hierarchy, cycle prevention, composite FKs, postings attribution & reversal, M36 BigInt variance, block_over_budget (Manual + P2P Supplier Invoice), advisory, RBAC, RLS, Audit & M56 backup snapshot", async () => {
    const db = await createIsolatedDb("e4_full");
    try {
      const migs = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(migs.length, 26);

      const w = await seedE4World(db.adminExec);
      const app = createMizanBackendApp({
        tokenVerifier: w.verifier,
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
        clock: { nowUtcIso: () => "2026-02-15T10:00:00.000Z" },
      });

      // =========================================================================
      // 1. M35: Analytical Dimensions & Hierarchical Cost Centers + Cycle Guard
      // =========================================================================
      const dimRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/dimensions",
        token: "tok-owner-a",
        payload: { code: "DEPT", name: "Department", description: "Organizational departments" },
      });
      assert.equal(dimRes.status, 201);
      const dimId = String((dimRes.json["data"] as Record<string, unknown>)["id"]);

      const ccRoot = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/cost-centers",
        token: "tok-admin-a",
        payload: { code: "CC-100", name: "Operations HQ", dimension_id: dimId },
      });
      assert.equal(ccRoot.status, 201);
      const ccRootId = String((ccRoot.json["data"] as Record<string, unknown>)["id"]);

      const ccMid = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/cost-centers",
        token: "tok-owner-a",
        payload: { code: "CC-110", name: "Field Ops", parent_id: ccRootId, dimension_id: dimId },
      });
      assert.equal(ccMid.status, 201);
      const ccMidId = String((ccMid.json["data"] as Record<string, unknown>)["id"]);

      const ccLeaf = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/cost-centers",
        token: "tok-owner-a",
        payload: { code: "CC-111", name: "Riyadh Fleet", parent_id: ccMidId, dimension_id: dimId },
      });
      assert.equal(ccLeaf.status, 201);
      const ccLeafId = String((ccLeaf.json["data"] as Record<string, unknown>)["id"]);

      // Direct self-cycle (A -> A) rejected with 409
      const selfCycle = await sendSignedCommand({
        app,
        method: "PATCH",
        aeId: w.aeA,
        subPath: `/cost-centers/${ccRootId}`,
        token: "tok-owner-a",
        payload: { parent_id: ccRootId },
      });
      assert.equal(selfCycle.status, 409);

      // Indirect cycle (ccRoot -> ccLeaf while ccLeaf -> ccMid -> ccRoot) rejected with 409
      const indirectCycle = await sendSignedCommand({
        app,
        method: "PATCH",
        aeId: w.aeA,
        subPath: `/cost-centers/${ccRootId}`,
        token: "tok-owner-a",
        payload: { parent_id: ccLeafId },
      });
      assert.equal(indirectCycle.status, 409);

      // Seed AE B cost center for cross-entity DB/API isolation proof
      const ccBeta = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeB,
        subPath: "/cost-centers",
        token: "tok-owner-b",
        payload: { code: "CC-B-1", name: "Beta Cost Center" },
      });
      assert.equal(ccBeta.status, 201);
      const ccBetaId = String((ccBeta.json["data"] as Record<string, unknown>)["id"]);

      // Cross-entity cost_center_id on JE posting rejected by API (422)
      const crossCcJe = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/journal-entries",
        token: "tok-acct-a",
        payload: {
          fiscal_period_id: w.periodA,
          entry_date: "2026-02-10",
          description: "Cross-entity cost center test",
          lines: [
            { account_id: w.expAccA, currency_code: "SAR", amount_minor: "1000", exchange_rate: "1.000000", cost_center_id: ccBetaId },
            { account_id: w.cashAccA, currency_code: "SAR", amount_minor: "-1000", exchange_rate: "1.000000" },
          ],
        },
      });
      assert.equal(crossCcJe.status, 422);

      // Composite FK fk_postings_ae_cost_center rejects cross-entity cost_center_id at SQL layer
      await assert.rejects(
        () =>
          db.adminExec.query(
            `WITH je AS (
               INSERT INTO public.journal_entries (
                 accounting_entity_id, document_number, entry_number, fiscal_period_id, entry_date,
                 description, idempotency_key, request_hash, entity_name_snapshot,
                 created_by_user_id, created_by_name, created_by_role, updated_by_user_id, updated_by_name
               ) SELECT $1, 'JE-FK-TEST', 99999, $2, '2026-02-10', 'FK test', 'idem-fk-cc', repeat('a',64),
                        'E4 Alpha', id, display_name, 'owner', id, display_name
                 FROM public.principals WHERE firebase_uid = 'fb-e4-owner-a'
                 RETURNING id
             )
             INSERT INTO public.postings (
               accounting_entity_id, journal_entry_id, line_no, account_id, currency_code,
               amount_minor, exchange_rate, base_amount_minor, cost_center_id, memo
             ) SELECT $1, je.id, 1, $3, 'SAR', 1000, 1.000000, 1000, $4, 'Cross CC' FROM je`,
            [w.aeA, w.periodA, w.expAccA, ccBetaId]
          ),
        /fk_postings_ae_cost_center|foreign key/i
      );

      // Deactivated cost center rejected (409), then reactivated
      const deactRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/cost-centers/${ccLeafId}/deactivate`,
        token: "tok-admin-a",
        payload: { reason: "Temporary pause" },
      });
      assert.equal(deactRes.status, 200);

      const inactiveJe = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/journal-entries",
        token: "tok-acct-a",
        payload: {
          fiscal_period_id: w.periodA,
          entry_date: "2026-02-10",
          description: "Inactive CC check",
          lines: [
            { account_id: w.expAccA, currency_code: "SAR", amount_minor: "1000", exchange_rate: "1.000000", cost_center_id: ccLeafId },
            { account_id: w.cashAccA, currency_code: "SAR", amount_minor: "-1000", exchange_rate: "1.000000" },
          ],
        },
      });
      assert.equal(inactiveJe.status, 409);

      const reactRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/cost-centers/${ccLeafId}/activate`,
        token: "tok-admin-a",
        payload: { reason: "Re-enabled" },
      });
      assert.equal(reactRes.status, 200);

      // Post JE attributed to ccLeafId and verify cost-centers/summary, then reverse and verify net = 0
      const jeCcRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/journal-entries",
        token: "tok-acct-a",
        payload: {
          fiscal_period_id: w.periodA,
          entry_date: "2026-02-12",
          description: "Fleet maintenance expense",
          lines: [
            { account_id: w.expAccA, currency_code: "SAR", amount_minor: "4000", exchange_rate: "1.000000", cost_center_id: ccLeafId, memo: "Oil change" },
            { account_id: w.cashAccA, currency_code: "SAR", amount_minor: "-4000", exchange_rate: "1.000000" },
          ],
        },
      });
      assert.equal(jeCcRes.status, 201);
      const jeCcId = String((jeCcRes.json["data"] as Record<string, unknown>)["id"]);

      const sum1Res = await app.request(`/api/v1/entities/${w.aeA}/cost-centers/summary`, {
        headers: { Authorization: "Bearer tok-view-a" },
      });
      assert.equal(sum1Res.status, 200);
      const sum1Items = ((await sum1Res.json()) as { data: { items: Array<Record<string, unknown>> } }).data.items;
      const leafSum1 = sum1Items.find((i) => i["cost_center_id"] === ccLeafId)!;
      assert.equal(leafSum1["debit_base_minor"], "4000");
      assert.equal(leafSum1["credit_base_minor"], "0");
      assert.equal(leafSum1["net_base_minor"], "4000");

      // Reversal preserves cost_center_id and nets ccLeafId back to 0
      const revCcRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/journal-entries/${jeCcId}/reverse`,
        token: "tok-acct-a",
        payload: { fiscal_period_id: w.periodA, reversal_date: "2026-02-12", reason: "Reclassify" },
      });
      assert.equal(revCcRes.status, 201);

      const sum2Res = await app.request(`/api/v1/entities/${w.aeA}/cost-centers/summary`, {
        headers: { Authorization: "Bearer tok-view-a" },
      });
      const sum2Items = ((await sum2Res.json()) as { data: { items: Array<Record<string, unknown>> } }).data.items;
      const leafSum2 = sum2Items.find((i) => i["cost_center_id"] === ccLeafId)!;
      assert.equal(leafSum2["debit_base_minor"], "4000");
      assert.equal(leafSum2["credit_base_minor"], "4000");
      assert.equal(leafSum2["net_base_minor"], "0");

      // =========================================================================
      // 2. M36: Budget Lifecycle (Draft -> Edit -> Approve -> Freeze -> Variance -> Block/Advisory)
      // =========================================================================
      // Budget A: block_over_budget with 3 lines:
      //  - Line 1: expAccA + ccLeafId = 10_000 minor
      //  - Line 2: revAccA (credit-normal) = 20_000 minor
      //  - Line 3: expZeroAccA = 0 minor (tests 0/0 -> 0 bps & actual>0/0 -> over_zero_budget)
      const createBudIdem = `bud-create-${randomUUID()}`;
      const budPayload = {
        code: "BUD-2026-BLK",
        name: "Strict Operations Budget",
        fiscal_year_label: "FY2026",
        currency_code: "SAR",
        enforcement_mode: "block_over_budget",
        lines: [
          { fiscal_period_id: w.periodA, account_id: w.expAccA, cost_center_id: ccLeafId, budgeted_minor: "9000" },
          { fiscal_period_id: w.periodA, account_id: w.revAccA, budgeted_minor: "20000" },
          { fiscal_period_id: w.periodA2, account_id: w.expZeroAccA, budgeted_minor: "0" },
        ],
      };
      const budCreate = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/budgets",
        token: "tok-acct-a",
        payload: budPayload,
        idemKey: createBudIdem,
      });
      assert.equal(budCreate.status, 201);
      const budgetId = String((budCreate.json["data"] as Record<string, unknown>)["id"]);

      // Idempotency replay returns 200 with same ID
      const budReplay = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/budgets",
        token: "tok-acct-a",
        payload: budPayload,
        idemKey: createBudIdem,
      });
      assert.equal(budReplay.status, 200);
      assert.equal(budReplay.json["resource_id"], budgetId);

      // Update draft budget line 1 to 10_000 minor
      const budPatchDraft = await sendSignedCommand({
        app,
        method: "PATCH",
        aeId: w.aeA,
        subPath: `/budgets/${budgetId}`,
        token: "tok-acct-a",
        payload: {
          lines: [
            { fiscal_period_id: w.periodA, account_id: w.expAccA, cost_center_id: ccLeafId, budgeted_minor: "10000" },
            { fiscal_period_id: w.periodA, account_id: w.revAccA, budgeted_minor: "20000" },
            { fiscal_period_id: w.periodA2, account_id: w.apAccA, budgeted_minor: "0" },
          ],
        },
      });
      assert.equal(budPatchDraft.status, 200);

      // RBAC: accountant cannot approve (403); admin approves (200)
      assert.equal(
        (await sendSignedCommand({ app, method: "POST", aeId: w.aeA, subPath: `/budgets/${budgetId}/approve`, token: "tok-acct-a", payload: {} })).status,
        403
      );
      const budApprove = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/budgets/${budgetId}/approve`,
        token: "tok-admin-a",
        payload: { reason: "Board approved" },
      });
      assert.equal(budApprove.status, 200);

      // Freeze after approval: API returns 409 AND direct SQL trigger blocks line mutation
      const budPatchAfterApprove = await sendSignedCommand({
        app,
        method: "PATCH",
        aeId: w.aeA,
        subPath: `/budgets/${budgetId}`,
        token: "tok-owner-a",
        payload: { name: "Tamper" },
      });
      assert.equal(budPatchAfterApprove.status, 409);

      await assert.rejects(
        () =>
          db.adminExec.query(
            `UPDATE public.budget_lines SET budgeted_minor = 999999 WHERE budget_id = $1`,
            [budgetId]
          ),
        /BUDGET_LINES_FROZEN_AFTER_APPROVAL/
      );

      // Post 6,000 expense on (expAccA, ccLeafId) + 20,000 revenue (exact match on revAccA) -> succeeds (within 10,000)
      const jeInBudget = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/journal-entries",
        token: "tok-acct-a",
        payload: {
          fiscal_period_id: w.periodA,
          entry_date: "2026-02-15",
          description: "Within budget expense + revenue",
          lines: [
            { account_id: w.expAccA, currency_code: "SAR", amount_minor: "6000", exchange_rate: "1.000000", cost_center_id: ccLeafId },
            { account_id: w.cashAccA, currency_code: "SAR", amount_minor: "14000", exchange_rate: "1.000000" },
            { account_id: w.revAccA, currency_code: "SAR", amount_minor: "-20000", exchange_rate: "1.000000" },
          ],
        },
      });
      assert.equal(jeInBudget.status, 201);

      // Manual JE trying to add 5,000 more (6000 + 5000 = 11000 > 10000) -> 409 BUDGET_EXCEEDED + ZERO partial rows
      const jeCountBefore = await db.adminExec.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM public.journal_entries WHERE accounting_entity_id = $1`,
        [w.aeA]
      );
      const jeOverBudget = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/journal-entries",
        token: "tok-acct-a",
        payload: {
          fiscal_period_id: w.periodA,
          entry_date: "2026-02-16",
          description: "Should fail budget guard",
          lines: [
            { account_id: w.expAccA, currency_code: "SAR", amount_minor: "5000", exchange_rate: "1.000000", cost_center_id: ccLeafId },
            { account_id: w.cashAccA, currency_code: "SAR", amount_minor: "-5000", exchange_rate: "1.000000" },
          ],
        },
      });
      assert.equal(jeOverBudget.status, 409);
      assert.equal(
        ((jeOverBudget.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"],
        "BUDGET_EXCEEDED"
      );
      const jeCountAfter = await db.adminExec.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM public.journal_entries WHERE accounting_entity_id = $1`,
        [w.aeA]
      );
      assert.equal(jeCountAfter.rows[0]?.cnt, jeCountBefore.rows[0]?.cnt, "Failed budget guard must leave zero JE rows");

      // Operational P2P Subledger Test: Create an entity-wide block_over_budget line on expAccA (without CC)
      // or use an approved entity-wide budget on expZeroAccA in periodA (5000) and post a P2P Supplier Invoice for 7000 -> 409 BUDGET_EXCEEDED!
      const p2pBudRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/budgets",
        token: "tok-owner-a",
        payload: {
          code: "BUD-P2P-CAP",
          name: "P2P Expense Cap",
          currency_code: "SAR",
          enforcement_mode: "block_over_budget",
          lines: [{ fiscal_period_id: w.periodA, account_id: w.expZeroAccA, budgeted_minor: "5000" }],
        },
      });
      assert.equal(p2pBudRes.status, 201);
      const p2pBudId = String((p2pBudRes.json["data"] as Record<string, unknown>)["id"]);
      assert.equal(
        (await sendSignedCommand({ app, method: "POST", aeId: w.aeA, subPath: `/budgets/${p2pBudId}/approve`, token: "tok-owner-a", payload: {} })).status,
        200
      );

      const supInvCreate = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/supplier-invoices",
        token: "tok-acct-a",
        payload: {
          party_link_id: w.suppLinkA,
          fiscal_period_id: w.periodA,
          supplier_reference: "SINV-BUD-OVER-01",
          supplier_invoice_date: "2026-02-17",
          issue_date: "2026-02-17",
          due_date: "2026-03-17",
          currency_code: "SAR",
          exchange_rate: "1.000000",
          lines: [
            {
              line_kind: "expense",
              expense_account_id: w.expZeroAccA,
              description: "Consulting Services",
              quantity_scaled: "1",
              unit_scale: 0,
              unit_cost_minor: "7000",
              tax_category: "exempt",
            },
          ],
        },
      });
      assert.equal(supInvCreate.status, 201);
      const supInvId = String((supInvCreate.json["data"] as Record<string, unknown>)["id"]);
      assert.equal(
        (await sendSignedCommand({ app, method: "POST", aeId: w.aeA, subPath: `/supplier-invoices/${supInvId}/match`, token: "tok-acct-a", payload: {} })).status,
        200
      );
      const supInvPostBlocked = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/supplier-invoices/${supInvId}/post`,
        token: "tok-acct-a",
        payload: {},
      });
      assert.equal(supInvPostBlocked.status, 409);
      assert.equal(
        ((supInvPostBlocked.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"],
        "BUDGET_EXCEEDED"
      );
      // Confirm supplier invoice stayed unmatched/unposted with zero JE created
      const supInvRow = await db.adminExec.query<{ status: string; journal_entry_id: string | null }>(
        `SELECT status, journal_entry_id FROM public.supplier_invoices WHERE id = $1`,
        [supInvId]
      );
      assert.notEqual(supInvRow.rows[0]?.status, "posted");
      assert.equal(supInvRow.rows[0]?.journal_entry_id, null);

      // Advisory budget on periodA2 expZeroAccA (budget=0) allows over-budget posting -> tests over_zero_budget
      const advBudRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/budgets",
        token: "tok-owner-a",
        payload: {
          code: "BUD-ADV-Q2",
          name: "Advisory Q2",
          currency_code: "SAR",
          enforcement_mode: "advisory",
          lines: [{ fiscal_period_id: w.periodA2, account_id: w.expZeroAccA, budgeted_minor: "0" }],
        },
      });
      assert.equal(advBudRes.status, 201);
      const advBudId = String((advBudRes.json["data"] as Record<string, unknown>)["id"]);
      assert.equal(
        (await sendSignedCommand({ app, method: "POST", aeId: w.aeA, subPath: `/budgets/${advBudId}/approve`, token: "tok-owner-a", payload: {} })).status,
        200
      );

      // Check variance BEFORE Q2 posting: periodA2 line has 0/0 -> on_budget & utilization_bps="0"
      const varBefore = await app.request(`/api/v1/entities/${w.aeA}/budgets/${budgetId}/variance`, {
        headers: { Authorization: "Bearer tok-view-a" },
      });
      assert.equal(varBefore.status, 200);
      const varBeforeData = ((await varBefore.json()) as { data: { lines: Array<Record<string, unknown>> } }).data;
      assert.equal(varBeforeData.lines[0]?.["variance_minor"], "4000"); // 10000 - 6000 = +4000 under_budget
      assert.equal(varBeforeData.lines[0]?.["utilization_bps"], "6000");
      assert.equal(varBeforeData.lines[0]?.["variance_status"], "under_budget");
      assert.equal(varBeforeData.lines[1]?.["variance_minor"], "0"); // 20000 - 20000 = 0 on_budget (credit-normal!)
      assert.equal(varBeforeData.lines[1]?.["utilization_bps"], "10000");
      assert.equal(varBeforeData.lines[1]?.["variance_status"], "on_budget");
      assert.equal(varBeforeData.lines[2]?.["variance_minor"], "0"); // 0/0 -> 0 bps on_budget
      assert.equal(varBeforeData.lines[2]?.["utilization_bps"], "0");
      assert.equal(varBeforeData.lines[2]?.["variance_status"], "on_budget");

      // Post advisory-exceeding JE in periodA2 on expZeroAccA (2500 > 0) -> succeeds with advisory effect!
      const jeAdvRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/journal-entries",
        token: "tok-acct-a",
        payload: {
          fiscal_period_id: w.periodA2,
          entry_date: "2026-04-10",
          description: "Advisory over-zero-budget expense",
          lines: [
            { account_id: w.expZeroAccA, currency_code: "SAR", amount_minor: "2500", exchange_rate: "1.000000" },
            { account_id: w.cashAccA, currency_code: "SAR", amount_minor: "-2500", exchange_rate: "1.000000" },
          ],
        },
      });
      assert.equal(jeAdvRes.status, 201);
      const effects = jeAdvRes.json["effects"] as Array<Record<string, unknown>>;
      assert.ok(effects.some((e) => e["type"] === "budget.advisory_over_budget"));

      // Variance AFTER Q2 posting: advBud line 0 (budget=0, actual=2500) -> utilization_bps=null, variance_status="over_zero_budget"
      const varAfter = await app.request(`/api/v1/entities/${w.aeA}/budgets/${advBudId}/variance`, {
        headers: { Authorization: "Bearer tok-view-a" },
      });
      const varAfterData = ((await varAfter.json()) as { data: { lines: Array<Record<string, unknown>> } }).data;
      assert.equal(varAfterData.lines[0]?.["actual_amount_minor"], "2500");
      assert.equal(varAfterData.lines[0]?.["variance_minor"], "-2500");
      assert.equal(varAfterData.lines[0]?.["utilization_bps"], null);
      assert.equal(varAfterData.lines[0]?.["variance_status"], "over_zero_budget");

      // Reversal on an over-budget account MUST NOT be blocked and reduces actual cleanly
      const jeInBudId = String((jeInBudget.json["data"] as Record<string, unknown>)["id"]);
      const revInBud = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/journal-entries/${jeInBudId}/reverse`,
        token: "tok-acct-a",
        payload: { fiscal_period_id: w.periodA, reversal_date: "2026-02-18", reason: "Reversal check" },
      });
      assert.equal(revInBud.status, 201);

      // Lock budget (owner-only; admin denied 403)
      assert.equal(
        (await sendSignedCommand({ app, method: "POST", aeId: w.aeA, subPath: `/budgets/${budgetId}/lock`, token: "tok-admin-a", payload: {} })).status,
        403
      );
      assert.equal(
        (await sendSignedCommand({ app, method: "POST", aeId: w.aeA, subPath: `/budgets/${budgetId}/lock`, token: "tok-owner-a", payload: {} })).status,
        200
      );

      // =========================================================================
      // 3. RLS Cross-Tenant Isolation + Audit Trail + M56 Dynamic Snapshot
      // =========================================================================
      // Seed a budget in AE B to prove M56 snapshot of AE A excludes AE B rows
      const budBeta = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeB,
        subPath: "/budgets",
        token: "tok-owner-b",
        payload: {
          code: "BUD-BETA-ONLY",
          name: "Beta Secret Budget",
          currency_code: "SAR",
          enforcement_mode: "advisory",
          lines: [{ fiscal_period_id: w.periodB, account_id: w.expAccB, cost_center_id: ccBetaId, budgeted_minor: "99900" }],
        },
      });
      assert.equal(budBeta.status, 201);

      // Tenant B cannot see AE A's budget via API (404) or DB under mizan_app
      assert.equal(
        (await app.request(`/api/v1/entities/${w.aeB}/budgets/${budgetId}`, { headers: { Authorization: "Bearer tok-owner-b" } })).status,
        404
      );
      await withTenantAppTransaction(db.runner, w.aeB, async (tx) => {
        const leakBud = await tx.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM public.budgets WHERE accounting_entity_id = $1`,
          [w.aeA]
        );
        const leakDim = await tx.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM public.analytical_dimensions WHERE accounting_entity_id = $1`,
          [w.aeA]
        );
        assert.equal(leakBud.rows[0]?.cnt, 0);
        assert.equal(leakDim.rows[0]?.cnt, 0);
      });

      // M56 Backup Job for AE A automatically discovers M35/M36 tables & excludes AE B rows
      const bakRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/backup-jobs",
        token: "tok-owner-a",
        payload: { notes: "E4 M56 dynamic discovery verification" },
      });
      assert.equal(bakRes.status, 201);
      const bakJobId = String(bakRes.json["resource_id"]);
      const rawBakRow = await db.adminExec.query<{ iv_b64: string; auth_tag_b64: string; ciphertext_b64: string }>(
        `SELECT iv_b64, auth_tag_b64, ciphertext_b64 FROM public.backup_jobs WHERE id = $1`,
        [bakJobId]
      );
      const decrypted = decryptM56BackupRow(w.aeA, rawBakRow.rows[0]!);
      const tables = decrypted["tables"] as Record<string, Array<Record<string, unknown>>>;
      for (const tbl of ["analytical_dimensions", "cost_centers", "budgets", "budget_lines"]) {
        assert.ok(Array.isArray(tables[tbl]) && tables[tbl]!.length > 0, `M56 snapshot must auto-include ${tbl}`);
        assert.ok(
          tables[tbl]!.every((r) => r["accounting_entity_id"] === w.aeA),
          `M56 table ${tbl} must contain ONLY AE A rows`
        );
      }

      // Audit events logged for M35 & M36
      const auditRes = await app.request(`/api/v1/entities/${w.aeA}/audit-events?limit=50&offset=0`, {
        headers: { Authorization: "Bearer tok-owner-a" },
      });
      assert.equal(auditRes.status, 200);
      const auditActions = new Set(
        ((await auditRes.json()) as { data: { events: Array<{ action: string }> } }).data.events.map((e) => e.action)
      );
      for (const expectedAction of [
        "dimension.create",
        "cost_center.create",
        "cost_center.deactivate",
        "cost_center.activate",
        "budget.create",
        "budget.update",
        "budget.approve",
        "budget.lock",
      ]) {
        assert.ok(auditActions.has(expectedAction), `Missing audit event '${expectedAction}'`);
      }
    } finally {
      await db.close();
    }
  });

  it("PostgreSQL 2-Connection Race: posting waits for draft budget approval and is rejected against the newly approved cap", async (t) => {
    if (!canRunTwoConnectionPgTests()) {
      t.skip("Requires allowlisted PostgreSQL Pool via DATABASE_URL; PGlite has one connection.");
      return;
    }

    const db = await createIsolatedDb("e4_approve_race");
    let releaseApproval: (() => void) | undefined;
    try {
      assert.equal(db.mode, "tcp-pg-pool");
      const migs = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(migs.length, 26);
      const w = await seedE4World(db.adminExec);

      const baseApp = createMizanBackendApp({
        tokenVerifier: w.verifier,
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
        clock: { nowUtcIso: () => "2026-02-20T10:00:00.000Z" },
      });
      const draftBudget = await sendSignedCommand({
        app: baseApp,
        method: "POST",
        aeId: w.aeA,
        subPath: "/budgets",
        token: "tok-owner-a",
        payload: {
          code: "BUD-APPROVE-POST-RACE",
          name: "Approval versus posting race",
          currency_code: "SAR",
          enforcement_mode: "block_over_budget",
          lines: [{ fiscal_period_id: w.periodA, account_id: w.expAccA, budgeted_minor: "1000" }],
        },
      });
      assert.equal(draftBudget.status, 201);
      const budgetId = String((draftBudget.json["data"] as Record<string, unknown>)["id"]);

      let resolveApprovalUpdate!: () => void;
      const approvalUpdateSeen = new Promise<void>((resolve) => { resolveApprovalUpdate = resolve; });
      let resolveGuardHeaderLock!: () => void;
      const guardHeaderLockSeen = new Promise<void>((resolve) => { resolveGuardHeaderLock = resolve; });
      let approvalPaused = false;
      let guardHeaderSeen = false;
      const approvalHold = new Promise<void>((resolve) => { releaseApproval = resolve; });

      const interleavedRunner: PgSessionRunner = {
        query<Row = Record<string, unknown>>(text: string, params?: readonly unknown[]) {
          return db.runner.query<Row>(text, params);
        },
        withTransaction<T>(fn: (client: SqlExecutor) => Promise<T>): Promise<T> {
          return db.runner.withTransaction(async (client) => {
            const interceptedClient: SqlExecutor = {
              async query<Row = Record<string, unknown>>(text: string, params?: readonly unknown[]) {
                if (!guardHeaderSeen && /FROM public\.budgets b/i.test(text) && /FOR UPDATE OF b/i.test(text)) {
                  guardHeaderSeen = true;
                  resolveGuardHeaderLock();
                }
                const result = await client.query<Row>(text, params);
                if (!approvalPaused && /UPDATE public\.budgets/i.test(text) && /SET status = 'approved'/i.test(text)) {
                  approvalPaused = true;
                  resolveApprovalUpdate();
                  await approvalHold;
                }
                return result;
              },
            };
            return fn(interceptedClient);
          });
        },
      };

      const raceApp = createMizanBackendApp({
        tokenVerifier: w.verifier,
        membershipStore: createPgMembershipStore(interleavedRunner),
        persistence: createPgPersistencePort(interleavedRunner),
        clock: { nowUtcIso: () => "2026-02-20T10:00:00.000Z" },
      });

      const approvePromise = sendSignedCommand({
        app: raceApp, method: "POST", aeId: w.aeA,
        subPath: "/budgets/" + budgetId + "/approve", token: "tok-owner-a", payload: {},
      });
      await approvalUpdateSeen;

      let postingSettled = false;
      const postingPromise = sendSignedCommand({
        app: raceApp, method: "POST", aeId: w.aeA, subPath: "/journal-entries", token: "tok-acct-a",
        payload: {
          fiscal_period_id: w.periodA, entry_date: "2026-02-20",
          description: "Posting racing budget approval",
          lines: [
            { account_id: w.expAccA, currency_code: "SAR", amount_minor: "1500", exchange_rate: "1.000000" },
            { account_id: w.cashAccA, currency_code: "SAR", amount_minor: "-1500", exchange_rate: "1.000000" },
          ],
        },
      }).then((result) => { postingSettled = true; return result; });

      await guardHeaderLockSeen;
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(postingSettled, false, "Posting must wait while approval holds the budget-header row lock");

      releaseApproval();
      const [approved, posting] = await Promise.all([approvePromise, postingPromise]);
      assert.equal(approved.status, 200, "Draft budget approval must complete");
      assert.equal(posting.status, 409, "Posting exceeding the newly approved cap must be rejected");
      const postingError = posting.json["error"] as Record<string, unknown>;
      const postingDetails = postingError["details"] as Record<string, unknown>;
      assert.equal(postingDetails["conflict_reason"], "BUDGET_EXCEEDED");

      const leakedJournal = await db.adminExec.query<{ cnt: number }>(
        "SELECT COUNT(*)::int AS cnt FROM public.journal_entries WHERE accounting_entity_id = $1 AND description = 'Posting racing budget approval'",
        [w.aeA]
      );
      const leakedPostings = await db.adminExec.query<{ cnt: number }>(
        "SELECT COUNT(*)::int AS cnt FROM public.postings p JOIN public.journal_entries je ON je.accounting_entity_id = p.accounting_entity_id AND je.id = p.journal_entry_id WHERE p.accounting_entity_id = $1 AND je.description = 'Posting racing budget approval'",
        [w.aeA]
      );
      assert.equal(leakedJournal.rows[0]?.cnt, 0, "Rejected concurrent posting must leave no journal entry");
      assert.equal(leakedPostings.rows[0]?.cnt, 0, "Rejected concurrent posting must leave no posting rows");
    } finally {
      releaseApproval?.();
      await db.close();
    }
  });

  it("PostgreSQL 2-Connection Concurrency: prevents concurrent cost center reverse cycle (A->B vs B->A) and concurrent block_over_budget overspend with 1x201 and 1x409 BUDGET_EXCEEDED", async (t) => {
    if (!canRunTwoConnectionPgTests()) {
      t.skip("Requires allowlisted local/CI PostgreSQL Pool via DATABASE_URL (skipped on PGlite).");
      return;
    }

    const db = await createIsolatedDb("e4_conc");
    try {
      assert.equal(db.mode, "tcp-pg-pool");
      const migs = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(migs.length, 26);

      const w = await seedE4World(db.adminExec);

      // Synchronized barrier across 2 separate PostgreSQL backend PIDs
      let barrierMode: "off" | "cc_tree" | "budget_guard" = "off";
      let arrivedPids = new Set<number>();
      let releaseBarrier!: () => void;
      let bothAtLock = new Promise<void>((res) => {
        releaseBarrier = res;
      });
      const resetBarrier = (mode: "off" | "cc_tree" | "budget_guard") => {
        barrierMode = mode;
        arrivedPids = new Set<number>();
        bothAtLock = new Promise<void>((res) => {
          releaseBarrier = res;
        });
      };

      const instrumentedRunner: PgSessionRunner = {
        query<Row = Record<string, unknown>>(text: string, params?: readonly unknown[]) {
          return db.runner.query<Row>(text, params);
        },
        withTransaction<T>(fn: (client: SqlExecutor) => Promise<T>): Promise<T> {
          return db.runner.withTransaction(async (tx) => {
            let gated = false;
            const trackedTx: SqlExecutor = {
              async query<Row = Record<string, unknown>>(text: string, params?: readonly unknown[]) {
                const hitCc =
                  barrierMode === "cc_tree" && !gated && text.includes("pg_advisory_xact_lock");
                const hitBud =
                  barrierMode === "budget_guard" && !gated && text.includes("FROM public.budget_lines bl") && text.includes("FOR UPDATE OF bl");

                if (hitCc || hitBud) {
                  gated = true;
                  const pidRes = await tx.query<{ pid: number }>("SELECT pg_backend_pid()::int AS pid");
                  const pid = Number(pidRes.rows[0]?.pid ?? 0);
                  arrivedPids.add(pid);
                  if (arrivedPids.size === 2) {
                    releaseBarrier();
                  } else {
                    await Promise.race([
                      bothAtLock,
                      new Promise<never>((_, rej) =>
                        setTimeout(() => rej(new Error(`Timed out waiting for 2nd PG PID in ${barrierMode}`)), 10_000)
                      ),
                    ]);
                  }
                }
                return tx.query<Row>(text, params);
              },
            };
            return fn(trackedTx);
          });
        },
      };

      const app = createMizanBackendApp({
        tokenVerifier: w.verifier,
        membershipStore: createPgMembershipStore(instrumentedRunner),
        persistence: createPgPersistencePort(instrumentedRunner),
        clock: { nowUtcIso: () => "2026-02-20T10:00:00.000Z" },
      });

      // --- Race 1: Concurrent Cost Center Reverse Cycle (A->B and B->A) ---
      const ccARes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/cost-centers",
        token: "tok-owner-a",
        payload: { code: "CC-RACE-A", name: "Race A" },
      });
      const ccBRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/cost-centers",
        token: "tok-owner-a",
        payload: { code: "CC-RACE-B", name: "Race B" },
      });
      const ccAId = String((ccARes.json["data"] as Record<string, unknown>)["id"]);
      const ccBId = String((ccBRes.json["data"] as Record<string, unknown>)["id"]);

      resetBarrier("cc_tree");
      const [rA, rB] = await Promise.all([
        sendSignedCommand({ app, method: "PATCH", aeId: w.aeA, subPath: `/cost-centers/${ccAId}`, token: "tok-owner-a", payload: { parent_id: ccBId } }),
        sendSignedCommand({ app, method: "PATCH", aeId: w.aeA, subPath: `/cost-centers/${ccBId}`, token: "tok-owner-a", payload: { parent_id: ccAId } }),
      ]);
      resetBarrier("off");
      assert.deepEqual([rA.status, rB.status].sort((a, b) => a - b), [200, 409]);

      const ccRows = await db.adminExec.query<{ id: string; parent_id: string | null }>(
        `SELECT id, parent_id FROM public.cost_centers WHERE id IN ($1, $2)`,
        [ccAId, ccBId]
      );
      const pMap = new Map(ccRows.rows.map((r) => [r.id, r.parent_id]));
      assert.ok(!(pMap.get(ccAId) === ccBId && pMap.get(ccBId) === ccAId), "Cycle A<->B must never exist in PostgreSQL");

      // --- Race 2: Concurrent Budget Overspend (each 6,000 against 10,000 cap -> 1x201, 1x409 BUDGET_EXCEEDED) ---
      const raceBud = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/budgets",
        token: "tok-owner-a",
        payload: {
          code: "BUD-RACE-CAP",
          name: "Concurrent Cap",
          currency_code: "SAR",
          enforcement_mode: "block_over_budget",
          lines: [{ fiscal_period_id: w.periodA, account_id: w.expAccA, budgeted_minor: "10000" }],
        },
      });
      assert.equal(raceBud.status, 201);
      const raceBudId = String((raceBud.json["data"] as Record<string, unknown>)["id"]);
      assert.equal(
        (await sendSignedCommand({ app, method: "POST", aeId: w.aeA, subPath: `/budgets/${raceBudId}/approve`, token: "tok-owner-a", payload: {} })).status,
        200
      );

      resetBarrier("budget_guard");
      const [jeRace1, jeRace2] = await Promise.all([
        sendSignedCommand({
          app,
          method: "POST",
          aeId: w.aeA,
          subPath: "/journal-entries",
          token: "tok-acct-a",
          payload: {
            fiscal_period_id: w.periodA,
            entry_date: "2026-02-20",
            description: "Race posting 1",
            lines: [
              { account_id: w.expAccA, currency_code: "SAR", amount_minor: "6000", exchange_rate: "1.000000" },
              { account_id: w.cashAccA, currency_code: "SAR", amount_minor: "-6000", exchange_rate: "1.000000" },
            ],
          },
        }),
        sendSignedCommand({
          app,
          method: "POST",
          aeId: w.aeA,
          subPath: "/journal-entries",
          token: "tok-acct-a",
          payload: {
            fiscal_period_id: w.periodA,
            entry_date: "2026-02-20",
            description: "Race posting 2",
            lines: [
              { account_id: w.expAccA, currency_code: "SAR", amount_minor: "6000", exchange_rate: "1.000000" },
              { account_id: w.cashAccA, currency_code: "SAR", amount_minor: "-6000", exchange_rate: "1.000000" },
            ],
          },
        }),
      ]);
      resetBarrier("off");

      const raceStatuses = [jeRace1.status, jeRace2.status].sort((a, b) => a - b);
      assert.deepEqual(raceStatuses, [201, 409]);
      const loser = jeRace1.status === 409 ? jeRace1 : jeRace2;
      assert.equal(
        ((loser.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"],
        "BUDGET_EXCEEDED"
      );

      // Verify exact total in postings = 6000 (no partial rows!)
      const sumRes = await db.adminExec.query<{ total: string; je_cnt: number }>(
        `SELECT COALESCE(SUM(p.base_amount_minor), 0)::text AS total,
                COUNT(DISTINCT p.journal_entry_id)::int AS je_cnt
         FROM public.postings p
         WHERE p.accounting_entity_id = $1 AND p.account_id = $2`,
        [w.aeA, w.expAccA]
      );
      assert.equal(sumRes.rows[0]?.total, "6000");
      assert.equal(sumRes.rows[0]?.je_cnt, 1);
    } finally {
      await db.close();
    }
  });
});
