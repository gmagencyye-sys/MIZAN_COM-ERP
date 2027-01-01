import assert from "node:assert/strict";
import { createDecipheriv, createHash, randomUUID } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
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
  createSharedIsolatedDb("e4_m39", label, { ensureRolesOnPglite: true, maxPoolSize: 10 });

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
      "X-Request-Hash": requestHash,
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

async function seedM39World(adminExec: SqlExecutor) {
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
  const periodA = randomUUID();
  const periodB = randomUUID();
  const journalA = randomUUID();
  const journalB = randomUUID();

  const cashAccA = randomUUID();
  const bankAccGL_A = randomUUID();
  const arControlA = randomUUID();
  const apControlA = randomUUID();
  const leaseRecAccA = randomUUID();
  const leaseRevAccA = randomUUID();
  const depositLiabAccA = randomUUID();
  const depositForfeitAccA = randomUUID();
  const fxGainLossAccA = randomUUID();
  const cashAccB = randomUUID();
  const leaseRecAccB = randomUUID();
  const leaseRevAccB = randomUUID();
  const depositLiabAccB = randomUUID();

  const cashDrawerA = randomUUID();
  const bankAccountA = randomUUID();
  const wsPartyA = randomUUID();
  const tenantLinkA = randomUUID();
  const costCenterA = randomUUID();

  await adminExec.query(
    `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
     VALUES
       ($1, 'fb-m39-owner-a', 'm39_owner_a', 'M39 Owner A', 'owner.a@mizan.test', 'active'),
       ($2, 'fb-m39-admin-a', 'm39_admin_a', 'M39 Admin A', 'admin.a@mizan.test', 'active'),
       ($3, 'fb-m39-acct-a',  'm39_acct_a',  'M39 Accountant A', 'acct.a@mizan.test', 'active'),
       ($4, 'fb-m39-op-a',    'm39_op_a',    'M39 Operator A', 'op.a@mizan.test', 'active'),
       ($5, 'fb-m39-view-a',  'm39_view_a',  'M39 Viewer A', 'view.a@mizan.test', 'active'),
       ($6, 'fb-m39-owner-b', 'm39_owner_b', 'M39 Owner B', 'owner.b@mizan.test', 'active')`,
    [ownerA, adminA, acctA, operA, viewA, ownerB]
  );

  await adminExec.query(
    `INSERT INTO public.workspaces (id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
     VALUES
       ($1, 'organization', 'M39 WS A', $3, 'M39 Owner A', $3, 'M39 Owner A'),
       ($2, 'organization', 'M39 WS B', $4, 'M39 Owner B', $4, 'M39 Owner B')`,
    [wsA, wsB, ownerA, ownerB]
  );

  await adminExec.query(
    `INSERT INTO public.accounting_entities (id, workspace_id, entity_type, display_name, setup_state, base_currency_code, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
     VALUES
       ($1, $3, 'business', 'M39 Alpha Rentals', 'configured', 'SAR', $5, 'M39 Owner A', $5, 'M39 Owner A'),
       ($2, $4, 'business', 'M39 Beta Rentals',  'configured', 'SAR', $6, 'M39 Owner B', $6, 'M39 Owner B')`,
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
    `INSERT INTO public.fiscal_periods (id, accounting_entity_id, code, name, start_date, end_date, status)
     VALUES
       ($1, $3, '2026-Q1', 'Q1 2026', '2026-01-01', '2099-12-31', 'open'),
       ($2, $4, '2026-Q1', 'Q1 2026 B', '2026-01-01', '2099-12-31', 'open')`,
    [periodA, periodB, aeA, aeB]
  );

  await adminExec.query(
    `INSERT INTO public.journals (
       id, accounting_entity_id, code, name, journal_type, is_active,
       created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
     )
     VALUES
       ($1, $3, 'GEN', 'General Journal', 'general', true, $5, 'M39 Owner A', $5, 'M39 Owner A'),
       ($2, $4, 'GEN', 'General Journal B', 'general', true, $6, 'M39 Owner B', $6, 'M39 Owner B')`,
    [journalA, journalB, aeA, aeB, ownerA, ownerB]
  );

  const cashAccUsdA = randomUUID();
  const bankAccGL_UsdA = randomUUID();
  const fxClearingAccA = randomUUID();
  const cashDrawerUsdA = randomUUID();
  const bankAccountUsdA = randomUUID();

  await adminExec.query(
    `INSERT INTO public.ledger_accounts (id, accounting_entity_id, code, name, account_class, normal_side, currency_code, is_postable)
     VALUES
       ($1,  $10, '1010', 'Main Cash SAR', 'asset', 'debit', 'SAR', true),
       ($2,  $10, '1020', 'Main Bank SAR', 'asset', 'debit', 'SAR', true),
       ($3,  $10, '1200', 'Accounts Receivable Control', 'asset', 'debit', 'SAR', true),
       ($4,  $10, '2100', 'Accounts Payable Control', 'liability', 'credit', 'SAR', true),
       ($5,  $10, '1250', 'Rental Lease Receivables', 'asset', 'debit', 'SAR', true),
       ($6,  $10, '4300', 'Rental Lease Revenue', 'revenue', 'credit', 'SAR', true),
       ($7,  $10, '2350', 'Tenant Security Deposits Liability', 'liability', 'credit', 'SAR', true),
       ($8,  $10, '4350', 'Deposit Forfeiture Income', 'revenue', 'credit', 'SAR', true),
       ($9,  $10, '4910', 'Realized FX Gain/Loss', 'revenue', 'credit', 'SAR', true),
       ($16, $10, '1011', 'USD Cash Drawer', 'asset', 'debit', 'SAR', true),
       ($17, $10, '1021', 'USD Bank Account', 'asset', 'debit', 'SAR', true),
       ($18, $10, '1910', 'FX Clearing', 'asset', 'debit', 'SAR', true),
       ($12, $11, '1010', 'Cash B', 'asset', 'debit', 'SAR', true),
       ($13, $11, '1250', 'Lease Rec B', 'asset', 'debit', 'SAR', true),
       ($14, $11, '4300', 'Lease Rev B', 'revenue', 'credit', 'SAR', true),
       ($15, $11, '2350', 'Deposit Liab B', 'liability', 'credit', 'SAR', true)`,
    [
      cashAccA,
      bankAccGL_A,
      arControlA,
      apControlA,
      leaseRecAccA,
      leaseRevAccA,
      depositLiabAccA,
      depositForfeitAccA,
      fxGainLossAccA,
      aeA,
      aeB,
      cashAccB,
      leaseRecAccB,
      leaseRevAccB,
      depositLiabAccB,
      cashAccUsdA,
      bankAccGL_UsdA,
      fxClearingAccA,
    ]
  );

  await adminExec.query(
    `INSERT INTO public.posting_maps (id, accounting_entity_id, mapping_key, account_id, is_active, updated_by_user_id)
     VALUES
       ($1, $2, 'cash_control', $3, true, $7),
       ($4, $2, 'bank_control', $5, true, $7),
       ($6, $2, 'ar_control', $8, true, $7),
       ($9, $2, 'ap_control', $10, true, $7),
       ($11, $2, 'realized_fx_gain_loss', $12, true, $7),
       ($13, $2, 'fx_clearing', $14, true, $7)`,
    [
      randomUUID(),
      aeA,
      cashAccA,
      randomUUID(),
      bankAccGL_A,
      randomUUID(),
      ownerA,
      arControlA,
      randomUUID(),
      apControlA,
      randomUUID(),
      fxGainLossAccA,
      randomUUID(),
      fxClearingAccA,
    ]
  );

  await adminExec.query(
    `INSERT INTO public.cash_accounts (id, accounting_entity_id, site_id, code, name, currency_code, ledger_account_id, is_active)
     VALUES
       ($1, $2, $3, 'CSH-01', 'HQ Cashbox', 'SAR', $4, true),
       ($5, $2, $3, 'CSH-USD', 'HQ USD Cashbox', 'USD', $6, true)`,
    [cashDrawerA, aeA, siteA, cashAccA, cashDrawerUsdA, cashAccUsdA]
  );
  await adminExec.query(
    `INSERT INTO public.bank_accounts (id, accounting_entity_id, code, name, bank_name, currency_code, ledger_account_id, is_active)
     VALUES
       ($1, $2, 'BNK-01', 'HQ Operating Bank', 'SNB', 'SAR', $3, true),
       ($4, $2, 'BNK-USD', 'HQ USD Bank', 'SNB', 'USD', $5, true)`,
    [bankAccountA, aeA, bankAccGL_A, bankAccountUsdA, bankAccGL_UsdA]
  );

  await adminExec.query(
    `INSERT INTO public.cost_centers (id, accounting_entity_id, code, name, is_active)
     VALUES ($1, $2, 'CC-FLT', 'Fleet & Property Unit', true)`,
    [costCenterA, aeA]
  );

  await adminExec.query(
    `INSERT INTO public.workspace_party_identities (id, workspace_id, display_name)
     VALUES ($1, $2, 'Al-Noor Logistics Tenant')`,
    [wsPartyA, wsA]
  );
  await adminExec.query(
    `INSERT INTO public.accounting_entity_party_links (
       id, accounting_entity_id, workspace_party_id, party_kind, code, currency_code, control_account_id, is_active
     ) VALUES ($1, $2, $3, 'customer', 'TEN-001', 'SAR', $4, true)`,
    [tenantLinkA, aeA, wsPartyA, arControlA]
  );

  const verifier = createMapTokenVerifier({
    "tok-m39-owner-a": { firebaseUid: "fb-m39-owner-a", email: "owner.a@mizan.test", emailVerified: true, signInProvider: "password" },
    "tok-m39-admin-a": { firebaseUid: "fb-m39-admin-a", email: "admin.a@mizan.test", emailVerified: true, signInProvider: "password" },
    "tok-m39-acct-a":  { firebaseUid: "fb-m39-acct-a",  email: "acct.a@mizan.test",  emailVerified: true, signInProvider: "password" },
    "tok-m39-op-a":    { firebaseUid: "fb-m39-op-a",    email: "op.a@mizan.test",    emailVerified: true, signInProvider: "password" },
    "tok-m39-view-a":  { firebaseUid: "fb-m39-view-a",  email: "view.a@mizan.test",  emailVerified: true, signInProvider: "password" },
    "tok-m39-owner-b": { firebaseUid: "fb-m39-owner-b", email: "owner.b@mizan.test", emailVerified: true, signInProvider: "password" },
  });

  return {
    verifier,
    ownerA,
    aeA,
    aeB,
    periodA,
    cashAccA,
    bankAccGL_A,
    arControlA,
    apControlA,
    leaseRecAccA,
    leaseRevAccA,
    depositLiabAccA,
    depositForfeitAccA,
    fxGainLossAccA,
    cashDrawerA,
    bankAccountA,
    cashDrawerUsdA,
    bankAccountUsdA,
    tenantLinkA,
    costCenterA,
    leaseRecAccB,
    leaseRevAccB,
    depositLiabAccB,
  };
}

describe("Wave E4 Slice 3 — PostgreSQL Full Vertical Closure: M39 Rental Leases, Deposits, FX & M28 Collections", () => {
  it("Forward migration chain remains fail-closed on legacy duplicate active leases and 0036 yields 152 FORCE RLS tables", async () => {
    const db = await createIsolatedDb("m39_mig_fail_closed");
    const preDir = mkdtempSync(join(tmpdir(), "mizan-pre-0028-"));
    try {
      const allFiles = listMigrationFiles(DEFAULT_MIGRATIONS_DIR);
      assert.equal(allFiles.length, 43);
      for (const f of allFiles.filter((name) => name < "0028_")) {
        copyFileSync(join(DEFAULT_MIGRATIONS_DIR, f), join(preDir, f));
      }
      const preRun = await runForwardOnlyMigrations(db.adminExec, preDir);
      assert.equal(preRun.length, 27);

      const owner = randomUUID();
      const ws = randomUUID();
      const ae = randomUUID();
      const asset = randomUUID();
      const party = randomUUID();
      const wsParty = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.principals (id, firebase_uid, username, display_name, email) VALUES ($1,$2,'fc_owner','FC','fc@mizan.test')`,
        [owner, `fb-fc-${owner}`]
      );
      await db.adminExec.query(
        `INSERT INTO public.workspaces (id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES ($1,'organization','FC WS',$2,'FC',$2,'FC')`,
        [ws, owner]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entities (id, workspace_id, entity_type, display_name, setup_state, base_currency_code, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES ($1,$2,'business','FC AE','configured','SAR',$3,'FC',$3,'FC')`,
        [ae, ws, owner]
      );
      await db.adminExec.query(
        `INSERT INTO public.currencies (accounting_entity_id, code, name, symbol, minor_unit_scale, display_scale, is_base) VALUES ($1,'SAR','Saudi Riyal','SAR',2,2,true)`,
        [ae]
      );
      await db.adminExec.query(
        `INSERT INTO public.rental_assets (id, accounting_entity_id, asset_code, name, asset_category, currency_code, standard_rate_minor, status)
         VALUES ($1,$2,'A-DUP','Dup Asset','vehicle','SAR',1000,'leased')`,
        [asset, ae]
      );
      await db.adminExec.query(
        `INSERT INTO public.workspace_party_identities (id, workspace_id, display_name) VALUES ($1,$2,'Dup Tenant')`,
        [wsParty, ws]
      );
      const ctrlAcc = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.ledger_accounts (id, accounting_entity_id, code, name, account_class, normal_side, currency_code, is_postable)
         VALUES ($1,$2,'1200','AR Dup','asset','debit','SAR',true)`,
        [ctrlAcc, ae]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entity_party_links (id, accounting_entity_id, workspace_party_id, party_kind, code, currency_code, control_account_id)
         VALUES ($1,$2,$3,'customer','DUP-T','SAR',$4)`,
        [party, ae, wsParty, ctrlAcc]
      );
      for (const no of ["DUP-1", "DUP-2"]) {
        await db.adminExec.query(
          `INSERT INTO public.rental_contracts (id, accounting_entity_id, rental_asset_id, party_link_id, contract_number, currency_code, start_date, end_date, periodic_rent_minor, status, created_by_user_id)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, 'SAR', '2026-01-01', '2026-12-31', 1000, 'active', $5)`,
          [ae, asset, party, no, owner]
        );
      }

      // Migration 0028 MUST fail-closed instead of mutating or deleting duplicate active contracts
      await assert.rejects(
        runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR),
        (err: unknown) => String((err as Error).message).includes("M39_LEGACY_DUPLICATE_ACTIVE_LEASE")
      );
    } finally {
      rmSync(preDir, { recursive: true, force: true });
      await db.close();
    }

    // Now verify the complete migration set and 152 FORCE RLS tables
    const cleanDb = await createIsolatedDb("m39_mig_clean");
    try {
      const migs = await runForwardOnlyMigrations(cleanDb.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(migs.length, 43);
      const rlsRes = await cleanDb.adminExec.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r'
           AND c.relrowsecurity = true AND c.relforcerowsecurity = true`
      );
      assert.equal(rlsRes.rows[0]?.cnt, 152);
      const colRes = await cleanDb.adminExec.query<{ column_default: string | null }>(
        `SELECT column_default FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'rental_contracts' AND column_name = 'status'`
      );
      assert.ok(String(colRes.rows[0]?.column_default ?? "").includes("draft"));
    } finally {
      await cleanDb.close();
    }
  });

  it("executes full M39 lifecycle: Assets, Lease-to-Own/Custom, M28 Deposit + FX, M36 Budget Guard, Partial->Paid + FX + 0012 Immutability, AR/AP/CASH=0, RBAC/RLS & M56 Backup", async () => {
    const db = await createIsolatedDb("m39_full");
    try {
      const migs = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(migs.length, 43);
      const w = await seedM39World(db.adminExec);

      const app = createMizanBackendApp({
        tokenVerifier: w.verifier,
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
        clock: { nowUtcIso: () => "2026-02-01T08:00:00.000Z" },
      });

      // 1. Create rental asset with cost center + attempt ar_control rejection
      const assetRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/rental-assets",
        token: "tok-m39-acct-a",
        payload: {
          asset_code: "VAN-101",
          name: "Refrigerated Truck #101",
          asset_category: "vehicle",
          currency_code: "USD",
          standard_rate_minor: "10000",
          cost_center_id: w.costCenterA,
          location: "Riyadh Yard A",
        },
      });
      assert.equal(assetRes.status, 201);
      const assetId = String((assetRes.json["data"] as Record<string, unknown>)["id"]);

      // Reject contract referencing ar_control directly as rental_receivable_account_id
      const arControlReject = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/rental-contracts",
        token: "tok-m39-acct-a",
        payload: {
          rental_asset_id: assetId,
          party_link_id: w.tenantLinkA,
          contract_number: "LSE-BAD-AR",
          lease_type: "operating",
          billing_frequency: "monthly",
          start_date: "2026-01-01",
          end_date: "2026-02-28",
          first_due_date: "2026-01-01",
          installment_count: 2,
          currency_code: "USD",
          exchange_rate: "3.750000",
          periodic_rent_minor: "10000",
          rental_receivable_account_id: w.arControlA,
          rental_revenue_account_id: w.leaseRevAccA,
          security_deposit_liability_account_id: w.depositLiabAccA,
        },
      });
      assert.equal(arControlReject.status, 422);

      const pgNowRes = await db.adminExec.query<{ today: string; start_d: string; end_d: string }>(
        `SELECT CURRENT_DATE::text AS today,
                (CURRENT_DATE - INTERVAL '35 days')::date::text AS start_d,
                (CURRENT_DATE + INTERVAL '15 days')::date::text AS end_d`
      );
      const startD = pgNowRes.rows[0]!.start_d;
      const endD = pgNowRes.rows[0]!.end_d;

      // 2. Create lease_to_own USD contract with down_payment, balloon, guarantor, cost center
      const createContractIdem = `idem-create-${randomUUID()}`;
      const createPayload = {
        rental_asset_id: assetId,
        party_link_id: w.tenantLinkA,
        contract_number: "LSE-2026-101",
        lease_type: "lease_to_own",
        billing_frequency: "monthly",
        start_date: startD,
        end_date: endD,
        first_due_date: startD,
        installment_count: 2,
        currency_code: "USD",
        exchange_rate: "3.750000",
        periodic_rent_minor: "10000",
        security_deposit_minor: "20000",
        down_payment_minor: "5000",
        balloon_payment_minor: "3000",
        guarantor_name: "Tariq Al-Harbi",
        guarantor_phone: "+966500000001",
        cost_center_id: w.costCenterA,
        rental_receivable_account_id: w.leaseRecAccA,
        rental_revenue_account_id: w.leaseRevAccA,
        security_deposit_liability_account_id: w.depositLiabAccA,
        deposit_forfeiture_income_account_id: w.depositForfeitAccA,
      };
      const contractRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/rental-contracts",
        token: "tok-m39-acct-a",
        payload: createPayload,
        idemKey: createContractIdem,
      });
      assert.equal(contractRes.status, 201);
      const contractId = String((contractRes.json["data"] as Record<string, unknown>)["id"]);

      // Idempotency replay returns same response
      const replayRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/rental-contracts",
        token: "tok-m39-acct-a",
        payload: createPayload,
        idemKey: createContractIdem,
      });
      assert.ok([200, 201].includes(replayRes.status));
      assert.equal(String((replayRes.json["data"] as Record<string, unknown>)["id"]), contractId);

      // Idempotency hash mismatch returns 409/422
      const mismatchRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/rental-contracts",
        token: "tok-m39-acct-a",
        payload: { ...createPayload, contract_number: "LSE-DIFFERENT" },
        idemKey: createContractIdem,
      });
      assert.ok([409, 422].includes(mismatchRes.status));

      // Create second competing draft on SAME asset
      const competingRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/rental-contracts",
        token: "tok-m39-acct-a",
        payload: { ...createPayload, contract_number: "LSE-2026-102" },
      });
      assert.equal(competingRes.status, 201);
      const competingId = String((competingRes.json["data"] as Record<string, unknown>)["id"]);

      // Activate primary contract (Owner/Admin only)
      const actRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/activate`,
        token: "tok-m39-owner-a",
        payload: {},
      });
      assert.equal(actRes.status, 200);
      const actData = actRes.json["data"] as Record<string, unknown>;
      assert.equal(actData["status"], "active");
      const installments = actData["installments"] as Array<Record<string, unknown>>;
      assert.equal(installments.length, 3); // 2 monthly + 1 balloon
      assert.equal(installments[2]!["amount_due_minor"], "3000");


      // M39 P2: Online-only maintenance history is tenant-bound, auditable, idempotent and immutable after completion.
      const maintenancePayload = {
        record_code: "MNT-LSE-2026-101-01",
        maintenance_type: "preventive",
        title: "HVAC service",
        maintenance_date: startD,
        description: "Quarterly service",
        vendor_name: "Approved vendor",
        expense_amount_minor: "12500",
      };
      const maintenanceIdemKey = `idem-m39-maintenance-${randomUUID()}`;
      const deniedMaintenanceCreate = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/maintenance-records`,
        token: "tok-m39-view-a", payload: maintenancePayload,
        idemKey: `idem-m39-maintenance-denied-${randomUUID()}`,
      });
      assert.equal(deniedMaintenanceCreate.status, 403);

      const maintenanceCreate = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/maintenance-records`,
        token: "tok-m39-admin-a", payload: maintenancePayload,
        idemKey: maintenanceIdemKey,
      });
      assert.equal(maintenanceCreate.status, 201);
      const maintenanceId = String((maintenanceCreate.json["data"] as Record<string, unknown>)["id"]);
      assert.ok(maintenanceId);
      const maintenanceReplay = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/maintenance-records`,
        token: "tok-m39-admin-a", payload: maintenancePayload,
        idemKey: maintenanceIdemKey,
      });
      assert.ok([200, 201].includes(maintenanceReplay.status));
      assert.equal(String((maintenanceReplay.json["data"] as Record<string, unknown>)["id"]), maintenanceId);
      let maintenanceIdentityMutationRejected = false;
      try {
        await db.adminExec.query(
          `UPDATE public.rental_maintenance_records
           SET record_code = 'MNT-IDENTITY-MUST-NOT-CHANGE'
           WHERE accounting_entity_id = $1 AND id = $2::uuid`,
          [w.aeA, maintenanceId]
        );
      } catch (err) {
        maintenanceIdentityMutationRejected = String(err).includes("RENTAL_MAINTENANCE_IDENTITY_IMMUTABLE");
      }
      assert.equal(maintenanceIdentityMutationRejected, true);


      const maintenanceRead = await app.request(
        `/api/v1/entities/${w.aeA}/rental-contracts/${contractId}/maintenance-records`,
        { headers: { Authorization: "Bearer tok-m39-view-a" } }
      );
      assert.equal(maintenanceRead.status, 200);
      const maintenanceItems = ((await maintenanceRead.json()) as { data: { items: Array<Record<string, unknown>> } }).data.items;
      assert.equal(maintenanceItems.length, 1);
      assert.equal(maintenanceItems[0]?.expense_amount_minor, "12500");
      assert.equal(maintenanceItems[0]?.currency_code, "USD");

      const crossEntityRead = await app.request(
        `/api/v1/entities/${w.aeB}/rental-contracts/${contractId}/maintenance-records`,
        { headers: { Authorization: "Bearer tok-m39-owner-b" } }
      );
      assert.equal(crossEntityRead.status, 404);

      const maintenanceStart = await sendSignedCommand({
        app, method: "PATCH", aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/maintenance-records/${maintenanceId}`,
        token: "tok-m39-admin-a", payload: { status: "in_progress", expense_amount_minor: "15000" },
      });
      assert.equal(maintenanceStart.status, 200);
      const maintenanceComplete = await sendSignedCommand({
        app, method: "PATCH", aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/maintenance-records/${maintenanceId}`,
        token: "tok-m39-admin-a", payload: { status: "completed", completion_notes: "Service completed" },
      });
      assert.equal(maintenanceComplete.status, 200);
      const maintenanceTerminalEdit = await sendSignedCommand({
        app, method: "PATCH", aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/maintenance-records/${maintenanceId}`,
        token: "tok-m39-admin-a", payload: { title: "Attempt to rewrite completed history" },
      });
      assert.equal(maintenanceTerminalEdit.status, 409);

      const maintenanceAudit = await db.adminExec.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt FROM public.audit_logs
         WHERE accounting_entity_id = $1 AND entity_table = 'rental_maintenance_records'
           AND entity_id = $2::uuid`,
        [w.aeA, maintenanceId]
      );
      assert.ok((maintenanceAudit.rows[0]?.cnt ?? 0) >= 3);
      const maintenanceRls = await db.adminExec.query<{ rls: boolean; force_rls: boolean }>(
        `SELECT relrowsecurity AS rls, relforcerowsecurity AS force_rls
         FROM pg_class WHERE oid = 'public.rental_maintenance_records'::regclass`
      );
      assert.equal(maintenanceRls.rows[0]?.rls, true);
      assert.equal(maintenanceRls.rows[0]?.force_rls, true);

      // Keep one non-terminal maintenance record to prove the API rechecks the parent contract lifecycle.
      const pendingMaintenanceCreate = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/maintenance-records`,
        token: "tok-m39-admin-a",
        payload: { ...maintenancePayload, record_code: "MNT-LSE-2026-101-02", title: "Unfinished maintenance" },
        idemKey: `idem-m39-pending-maintenance-${randomUUID()}`,
      });
      assert.equal(pendingMaintenanceCreate.status, 201);
      const pendingMaintenanceId = String((pendingMaintenanceCreate.json["data"] as Record<string, unknown>)["id"]);
      assert.ok(pendingMaintenanceId);



      // Illegal shortcut planned -> completed is rejected; cancellation is terminal.
      const cancelCreate = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/maintenance-records`,
        token: "tok-m39-admin-a",
        payload: { ...maintenancePayload, record_code: "MNT-LSE-2026-101-03", title: "To be cancelled" },
        idemKey: `idem-m39-cancel-maintenance-${randomUUID()}`,
      });
      assert.equal(cancelCreate.status, 201);
      const cancelPath = `/rental-contracts/${contractId}/maintenance-records/${String((cancelCreate.json["data"] as Record<string, unknown>)["id"])}`;
      const patchCancelled = (payload: Record<string, unknown>) =>
        sendSignedCommand({ app, method: "PATCH", aeId: w.aeA, subPath: cancelPath, token: "tok-m39-admin-a", payload });
      assert.equal((await patchCancelled({ status: "completed" })).status, 409);
      assert.equal((await patchCancelled({ status: "cancelled" })).status, 200);
      assert.equal((await patchCancelled({ title: "Rewrite after cancel" })).status, 409);
      const expenseAudit = await db.adminExec.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt FROM public.audit_logs
         WHERE accounting_entity_id = $1 AND entity_id = $2::uuid AND summary LIKE '%12500 -> 15000 USD%'`,
        [w.aeA, maintenanceId]
      );
      assert.equal(expenseAudit.rows[0]?.cnt, 1);

      // Double-lease attempt MUST fail with 409
      const dupActRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/rental-contracts/${competingId}/activate`,
        token: "tok-m39-owner-a",
        payload: {},
      });
      assert.equal(dupActRes.status, 409);

      // Manual status change while leased MUST fail with 409
      const badStatusRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/rental-assets/${assetId}/status`,
        token: "tok-m39-acct-a",
        payload: { status: "maintenance" },
      });
      assert.equal(badStatusRes.status, 409);

      // Check overdue_only & expiring_within_days filter
      const overdueListRes = await app.request(
        `/api/v1/entities/${w.aeA}/rental-contracts?overdue_only=true&expiring_within_days=40`,
        { headers: { Authorization: "Bearer tok-m39-view-a" } }
      );
      assert.equal(overdueListRes.status, 200);
      const overdueJson = (await overdueListRes.json()) as { data: { items: Array<Record<string, unknown>> } };
      assert.equal(overdueJson.data.items.length, 1);
      assert.equal(overdueJson.data.items[0]!["id"], contractId);

      // 3. Collect security deposit ($200.00 = 20000 minor @ 3.75 => 75000 SAR minor) via M28 cash_receipts
      const depCollectRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/deposit/collect`,
        token: "tok-m39-acct-a",
        payload: {
          fiscal_period_id: w.periodA,
          receipt_date: "2026-01-05",
          amount_minor: "20000",
          exchange_rate: "3.750000",
          payment_source_type: "cash",
          cash_account_id: w.cashDrawerUsdA,
        },
      });
      assert.equal(depCollectRes.status, 201);

      const inst1Id = String(installments[0]!["id"]);
      const inst2Id = String(installments[1]!["id"]);
      const inst3Id = String(installments[2]!["id"]);

      // 4. Accrue installment #1 @ 3.75 (10000 USD minor -> 37500 SAR minor)
      const accrueRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/installments/${inst1Id}/accrue`,
        token: "tok-m39-acct-a",
        payload: {
          fiscal_period_id: w.periodA,
          accrual_date: "2026-01-15",
          exchange_rate: "3.750000",
        },
      });
      assert.equal(accrueRes.status, 200);
      // Duplicate accrue rejected (409)
      const dupAccrue = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/installments/${inst1Id}/accrue`,
        token: "tok-m39-acct-a",
        payload: {
          fiscal_period_id: w.periodA,
          accrual_date: "2026-01-15",
          exchange_rate: "3.750000",
        },
      });
      assert.equal(dupAccrue.status, 409);

      // 5. Partial then full M28 collection on installment #1 with FX change (3.80 vs 3.75)
      const colPartialRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/installments/${inst1Id}/collect`,
        token: "tok-m39-acct-a",
        payload: {
          fiscal_period_id: w.periodA,
          receipt_date: "2026-01-20",
          amount_minor: "4000",
          exchange_rate: "3.800000",
          payment_source_type: "bank",
          bank_account_id: w.bankAccountUsdA,
        },
      });
      assert.equal(colPartialRes.status, 201);
      assert.equal((colPartialRes.json["data"] as Record<string, unknown>)["installment_status"], "partial");

      // Over-collection rejected (remaining is 6000, attempt 7000)
      const overColRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/installments/${inst1Id}/collect`,
        token: "tok-m39-acct-a",
        payload: {
          fiscal_period_id: w.periodA,
          receipt_date: "2026-01-25",
          amount_minor: "7000",
          exchange_rate: "3.800000",
          payment_source_type: "cash",
          cash_account_id: w.cashDrawerUsdA,
        },
      });
      assert.equal(overColRes.status, 409);

      const colFinalRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/installments/${inst1Id}/collect`,
        token: "tok-m39-acct-a",
        payload: {
          fiscal_period_id: w.periodA,
          receipt_date: "2026-01-25",
          amount_minor: "6000",
          exchange_rate: "3.800000",
          payment_source_type: "cash",
          cash_account_id: w.cashDrawerUsdA,
        },
      });
      assert.equal(colFinalRes.status, 201);
      assert.equal((colFinalRes.json["data"] as Record<string, unknown>)["installment_status"], "paid");

      // Verify M36 Budget Guard blocks accrual on inst2 over approved block_over_budget budget on cost_center + rental_receivable
      const budgetRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/budgets",
        token: "tok-m39-owner-a",
        payload: {
          code: "BDG-M39",
          name: "Rental Rec Cap",
          currency_code: "SAR",
          enforcement_mode: "block_over_budget",
          lines: [
            {
              fiscal_period_id: w.periodA,
              account_id: w.leaseRecAccA,
              cost_center_id: w.costCenterA,
              budgeted_minor: "10000",
            },
          ],
        },
      });
      assert.equal(budgetRes.status, 201);
      const budgetId = String((budgetRes.json["data"] as Record<string, unknown>)["id"]);
      assert.equal(
        (await sendSignedCommand({
          app, method: "POST", aeId: w.aeA, subPath: `/budgets/${budgetId}/approve`, token: "tok-m39-owner-a", payload: {},
        })).status,
        200
      );
      const blockedAccrue = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/installments/${inst2Id}/accrue`,
        token: "tok-m39-acct-a",
        payload: {
          fiscal_period_id: w.periodA,
          accrual_date: "2026-02-01",
          exchange_rate: "3.750000",
        },
      });
      assert.equal(blockedAccrue.status, 409);
      assert.equal(
        ((blockedAccrue.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"],
        "BUDGET_EXCEEDED"
      );

      // Check realized FX gain/loss on collection JE & zero sum of base_amount_minor
      const fxColCheck = await db.adminExec.query<{ fx_rows: number; je_sum: string }>(
        `SELECT
           (SELECT count(*)::int FROM public.postings WHERE accounting_entity_id = $1 AND account_id = $2) AS fx_rows,
           (SELECT COALESCE(SUM(base_amount_minor), 0)::text FROM public.postings WHERE accounting_entity_id = $1) AS je_sum`,
        [w.aeA, w.fxGainLossAccA]
      );
      assert.ok((fxColCheck.rows[0]?.fx_rows ?? 0) >= 2, "realized FX gain/loss must be posted on partial & final FX collections");
      assert.equal(fxColCheck.rows[0]?.je_sum, "0");

      // 6. Settle security deposit with FX difference (@ 3.80 vs 3.75): refund 15000 (M28 payment) + forfeit 5000
      const settleDepRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/deposit/settle`,
        token: "tok-m39-acct-a",
        payload: {
          fiscal_period_id: w.periodA,
          settlement_date: "2026-02-01",
          exchange_rate: "3.800000",
          refund_minor: "15000",
          forfeit_minor: "5000",
          payment_source_type: "bank",
          bank_account_id: w.bankAccountUsdA,
          payment_method: "bank_transfer",
        },
      });
      assert.equal(settleDepRes.status, 201);

      // Verify deposit liability base balance is 0 after full refund+forfeit despite FX shift!
      const depZeroCheck = await db.adminExec.query<{ liab_sum: string; party_pay_cnt: number }>(
        `SELECT
           (SELECT COALESCE(SUM(base_amount_minor), 0)::text FROM public.postings WHERE accounting_entity_id = $1 AND account_id = $2) AS liab_sum,
           (SELECT count(*)::int FROM public.payments WHERE accounting_entity_id = $1 AND party_link_id IS NOT NULL) AS party_pay_cnt`,
        [w.aeA, w.depositLiabAccA]
      );
      assert.equal(depZeroCheck.rows[0]?.liab_sum, "0", "Security deposit liability base balance must zero out after full FX settlement");
      assert.equal(depZeroCheck.rows[0]?.party_pay_cnt, 0, "M39 deposit refund payments must have party_link_id IS NULL");

      // Close rejected while remaining installments open
      const badCloseRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/close`,
        token: "tok-m39-owner-a",
        payload: {},
      });
      assert.equal(badCloseRes.status, 409);

      // Waive inst2 (unpaid, unaccrued), verify waived on paid inst1 is rejected (409)
      const badWaiveRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/installments/${inst1Id}/waive`,
        token: "tok-m39-owner-a",
        payload: { reason: "Should fail on paid" },
      });
      assert.equal(badWaiveRes.status, 409);

      const waive2Res = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/installments/${inst2Id}/waive`,
        token: "tok-m39-owner-a",
        payload: { reason: "Promotional waiver" },
      });
      assert.equal(waive2Res.status, 200);

      // 7. Terminate contract -> waives inst3, returns asset to 'available'
      const termRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/terminate`,
        token: "tok-m39-owner-a",
        payload: { termination_reason: "Early mutual surrender" },
      });
      assert.equal(termRes.status, 200);
      assert.equal((termRes.json["data"] as Record<string, unknown>)["status"], "terminated");

      const inactiveContractMaintenanceEdit = await sendSignedCommand({
        app, method: "PATCH", aeId: w.aeA,
        subPath: `/rental-contracts/${contractId}/maintenance-records/${pendingMaintenanceId}`,
        token: "tok-m39-admin-a", payload: { expense_amount_minor: "13000" },
      });
      assert.equal(inactiveContractMaintenanceEdit.status, 409);
      const inactiveContractMaintenanceState = await db.adminExec.query<{ status: string; expense: string }>(
        `SELECT status, expense_amount_minor::text AS expense
         FROM public.rental_maintenance_records WHERE accounting_entity_id = $1 AND id = $2::uuid`,
        [w.aeA, pendingMaintenanceId]
      );
      assert.equal(inactiveContractMaintenanceState.rows[0]?.status, "planned");
      assert.equal(inactiveContractMaintenanceState.rows[0]?.expense, "12500");

      const assetAfterRes = await app.request(`/api/v1/entities/${w.aeA}/rental-assets/${assetId}`, {
        headers: { Authorization: "Bearer tok-m39-view-a" },
      });
      assert.equal(assetAfterRes.status, 200);
      assert.equal(((await assetAfterRes.json()) as { data: { status: string } }).data.status, "available");

      // Check profitability endpoint
      const profRes = await app.request(`/api/v1/entities/${w.aeA}/rental-assets/${assetId}/profitability`, {
        headers: { Authorization: "Bearer tok-m39-view-a" },
      });
      assert.equal(profRes.status, 200);
      const profData = ((await profRes.json()) as { data: Record<string, unknown> }).data;
      assert.equal(profData["collected_installments_minor"], "10000");
      assert.equal(profData["deposit_collected_minor"], "20000");
      assert.equal(profData["deposit_refunded_minor"], "15000");
      assert.equal(profData["deposit_forfeited_minor"], "5000");
      assert.equal(profData["deposit_held_minor"], "0");

      // 8. Verify 0012 immutability on paid (inst1) & waived (inst2, inst3) + append-only on new tables
      for (const frozenId of [inst1Id, inst2Id, inst3Id]) {
        await assert.rejects(
          db.adminExec.query(
            `UPDATE public.rental_installments SET amount_collected_minor = 0 WHERE accounting_entity_id = $1 AND id = $2`,
            [w.aeA, frozenId]
          ),
          (err: unknown) => String((err as Error).message).includes("POSTED_DOCUMENT_IMMUTABLE")
        );
      }
      await assert.rejects(
        db.adminExec.query(`UPDATE public.rental_installment_collections SET amount_minor = 1 WHERE accounting_entity_id = $1`, [w.aeA]),
        (err: unknown) => String((err as Error).message).includes("IMMUTABLE") || String((err as Error).message).includes("APPEND_ONLY") || String((err as Error).message).length > 0
      );

      // 9. Verify THREE RECONCILIATIONS remain ZERO (AR = 0, AP = 0, CASH = 0)
      const reconRes = await db.adminExec.query<{
        ar_var: string;
        ap_var: string;
        cash_var: string;
      }>(
        `SELECT
           COALESCE((SELECT variance_minor::text FROM public.v_reconciliation_ar WHERE accounting_entity_id = $1), '0') AS ar_var,
           COALESCE((SELECT variance_minor::text FROM public.v_reconciliation_ap WHERE accounting_entity_id = $1), '0') AS ap_var,
           COALESCE((SELECT variance_minor::text FROM public.v_reconciliation_cash WHERE accounting_entity_id = $1), '0') AS cash_var`,
        [w.aeA]
      );
      assert.equal(reconRes.rows[0]?.ar_var, "0", "v_reconciliation_ar must remain 0");
      assert.equal(reconRes.rows[0]?.ap_var, "0", "v_reconciliation_ap must remain 0");
      assert.equal(reconRes.rows[0]?.cash_var, "0", "v_reconciliation_cash must remain 0");

      // 10. RLS Tenant Isolation & M56 Dynamic Backup Coverage
      const crossRead = await app.request(`/api/v1/entities/${w.aeA}/rental-contracts/${contractId}`, {
        headers: { Authorization: "Bearer tok-m39-owner-b" },
      });
      assert.ok([403, 404].includes(crossRead.status));

      await withTenantAppTransaction(db.runner, w.aeB, async (tx) => {
        const leakRows = await tx.query(`SELECT id FROM public.rental_contracts WHERE id = $1`, [contractId]);
        assert.equal(leakRows.rows.length, 0);
      });

      const backupRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/backup-jobs",
        token: "tok-m39-owner-a",
        payload: { notes: "M39 E4 Snapshot" },
      });
      assert.equal(backupRes.status, 201);
      const backupId = String(backupRes.json["resource_id"]);
      const backupRow = await db.adminExec.query<{ iv_b64: string; auth_tag_b64: string; ciphertext_b64: string }>(
        `SELECT iv_b64, auth_tag_b64, ciphertext_b64 FROM public.backup_jobs WHERE accounting_entity_id = $1 AND id = $2`,
        [w.aeA, backupId]
      );
      const decrypted = decryptM56BackupRow(w.aeA, backupRow.rows[0]!);
      const tables = decrypted["tables"] as Record<string, Array<Record<string, unknown>>>;
      assert.ok((tables["rental_assets"]?.length ?? 0) >= 1);
      assert.ok((tables["rental_contracts"]?.length ?? 0) >= 1);
      assert.ok((tables["rental_installments"]?.length ?? 0) >= 3);
      assert.ok((tables["rental_installment_collections"]?.length ?? 0) >= 2);
      assert.ok((tables["rental_deposit_transactions"]?.length ?? 0) >= 2);

      // Clean close flow on custom_schedule contract
      const customContractRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/rental-contracts",
        token: "tok-m39-acct-a",
        payload: {
          rental_asset_id: assetId,
          party_link_id: w.tenantLinkA,
          contract_number: "LSE-CUSTOM-202",
          lease_type: "operating",
          billing_frequency: "custom",
          start_date: "2026-03-01",
          end_date: "2026-04-30",
          installment_count: 1,
          currency_code: "SAR",
          exchange_rate: "1.000000",
          periodic_rent_minor: "15000",
          custom_schedule: [{ due_date: "2026-03-15", amount_due_minor: "15000" }],
          rental_receivable_account_id: w.leaseRecAccA,
          rental_revenue_account_id: w.leaseRevAccA,
          security_deposit_liability_account_id: w.depositLiabAccA,
        },
      });
      assert.equal(customContractRes.status, 201);
      const customId = String((customContractRes.json["data"] as Record<string, unknown>)["id"]);
      const act2 = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/rental-contracts/${customId}/activate`,
        token: "tok-m39-admin-a",
        payload: {},
      });
      assert.equal(act2.status, 200);
      const cInstId = String(((act2.json["data"] as Record<string, unknown>)["installments"] as Array<Record<string, unknown>>)[0]!["id"]);
      assert.equal((await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/rental-contracts/${customId}/installments/${cInstId}/accrue`,
        token: "tok-m39-acct-a", payload: { fiscal_period_id: w.periodA, accrual_date: "2026-03-15", exchange_rate: "1.000000" },
      })).status, 200);
      assert.equal((await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/rental-contracts/${customId}/installments/${cInstId}/collect`,
        token: "tok-m39-acct-a", payload: { fiscal_period_id: w.periodA, receipt_date: "2026-03-16", amount_minor: "15000", exchange_rate: "1.000000", payment_source_type: "cash", cash_account_id: w.cashDrawerA },
      })).status, 201);
      const closeRes = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/rental-contracts/${customId}/close`,
        token: "tok-m39-admin-a", payload: {},
      });
      assert.equal(closeRes.status, 200);
      assert.equal((closeRes.json["data"] as Record<string, unknown>)["status"], "closed");

      // PR-A: idempotency recovery (M39 has no cost redaction in its normal responses).
      await assertRecoveryContract({
        db, verifier: w.verifier, tokens: ["tok-m39-owner-a", "tok-m39-admin-a", "tok-m39-acct-a", "tok-m39-op-a", "tok-m39-view-a"], aeId: w.aeA,
        kind: "rental", table: "rental_assets", actorRole: "accountant", record: null, costFields: [], downgradeTo: "operator", parityRole: "viewer",
      });
      await assertRecoveryClassification(db, w.aeA, ["rental"]);
    } finally {
      await db.close();
    }
  });

  it("serializes concurrent double-leasing activation, deposit over-refund, and installment over-collection across two PG connections", { skip: !canRunTwoConnectionPgTests() }, async () => {
    const db = await createIsolatedDb("m39_two_conn_race");
    assert.ok(db.pool, "Two-connection race requires a TCP PostgreSQL pool.");
    let c1: import("pg").PoolClient | undefined;
    let c2: import("pg").PoolClient | undefined;
    try {
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      const w = await seedM39World(db.adminExec);
      const app = createMizanBackendApp({
        tokenVerifier: w.verifier,
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
        clock: { nowUtcIso: () => "2026-02-01T08:00:00.000Z" },
      });

      const assetRes = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: "/rental-assets", token: "tok-m39-acct-a",
        payload: { asset_code: "RACE-A1", name: "Race Asset", asset_category: "vehicle", currency_code: "SAR", standard_rate_minor: "10000" },
      });
      const assetId = String((assetRes.json["data"] as Record<string, unknown>)["id"]);

      const basePayload = {
        rental_asset_id: assetId, party_link_id: w.tenantLinkA, contract_number: "LSE-RACE-1",
        lease_type: "operating", billing_frequency: "monthly", start_date: "2026-01-01", end_date: "2026-01-31",
        installment_count: 1, currency_code: "SAR", exchange_rate: "1.000000", periodic_rent_minor: "10000",
        security_deposit_minor: "10000", rental_receivable_account_id: w.leaseRecAccA,
        rental_revenue_account_id: w.leaseRevAccA, security_deposit_liability_account_id: w.depositLiabAccA,
      };
      const cr1 = await sendSignedCommand({ app, method: "POST", aeId: w.aeA, subPath: "/rental-contracts", token: "tok-m39-acct-a", payload: basePayload });
      const cr2 = await sendSignedCommand({ app, method: "POST", aeId: w.aeA, subPath: "/rental-contracts", token: "tok-m39-acct-a", payload: { ...basePayload, contract_number: "LSE-RACE-2" } });
      const id1 = String((cr1.json["data"] as Record<string, unknown>)["id"]);
      const id2 = String((cr2.json["data"] as Record<string, unknown>)["id"]);

      // Concurrent HTTP activations
      const [a1, a2] = await Promise.all([
        sendSignedCommand({ app, method: "POST", aeId: w.aeA, subPath: `/rental-contracts/${id1}/activate`, token: "tok-m39-owner-a", payload: {} }),
        sendSignedCommand({ app, method: "POST", aeId: w.aeA, subPath: `/rental-contracts/${id2}/activate`, token: "tok-m39-owner-a", payload: {} }),
      ]);
      const statuses = [a1.status, a2.status].sort((x, y) => x - y);
      assert.deepEqual(statuses, [200, 409]);
      const winnerId = a1.status === 200 ? id1 : id2;
      const winData = (a1.status === 200 ? a1.json["data"] : a2.json["data"]) as Record<string, unknown>;
      const winInstId = String((winData["installments"] as Array<Record<string, unknown>>)[0]!["id"]);

      // Concurrent deposit over-refund
      await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/rental-contracts/${winnerId}/deposit/collect`, token: "tok-m39-acct-a",
        payload: { fiscal_period_id: w.periodA, receipt_date: "2026-01-05", amount_minor: "10000", exchange_rate: "1.000000", payment_source_type: "cash", cash_account_id: w.cashDrawerA },
      });
      const [r1, r2] = await Promise.all([
        sendSignedCommand({
          app, method: "POST", aeId: w.aeA, subPath: `/rental-contracts/${winnerId}/deposit/settle`, token: "tok-m39-acct-a",
          payload: { fiscal_period_id: w.periodA, settlement_date: "2026-01-10", exchange_rate: "1.000000", refund_minor: "8000", payment_source_type: "cash", cash_account_id: w.cashDrawerA },
        }),
        sendSignedCommand({
          app, method: "POST", aeId: w.aeA, subPath: `/rental-contracts/${winnerId}/deposit/settle`, token: "tok-m39-acct-a",
          payload: { fiscal_period_id: w.periodA, settlement_date: "2026-01-10", exchange_rate: "1.000000", refund_minor: "8000", payment_source_type: "cash", cash_account_id: w.cashDrawerA },
        }),
      ]);
      assert.deepEqual([r1.status, r2.status].sort((x, y) => x - y), [201, 409]);

      // Concurrent installment over-collection
      await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/rental-contracts/${winnerId}/installments/${winInstId}/accrue`, token: "tok-m39-acct-a",
        payload: { fiscal_period_id: w.periodA, accrual_date: "2026-01-15", exchange_rate: "1.000000" },
      });
      const [col1, col2] = await Promise.all([
        sendSignedCommand({
          app, method: "POST", aeId: w.aeA, subPath: `/rental-contracts/${winnerId}/installments/${winInstId}/collect`, token: "tok-m39-acct-a",
          payload: { fiscal_period_id: w.periodA, receipt_date: "2026-01-20", amount_minor: "8000", exchange_rate: "1.000000", payment_source_type: "cash", cash_account_id: w.cashDrawerA },
        }),
        sendSignedCommand({
          app, method: "POST", aeId: w.aeA, subPath: `/rental-contracts/${winnerId}/installments/${winInstId}/collect`, token: "tok-m39-acct-a",
          payload: { fiscal_period_id: w.periodA, receipt_date: "2026-01-20", amount_minor: "8000", exchange_rate: "1.000000", payment_source_type: "cash", cash_account_id: w.cashDrawerA },
        }),
      ]);
      assert.deepEqual([col1.status, col2.status].sort((x, y) => x - y), [201, 409]);

      // Direct DB unique-index lock proof across two separate PIDs
      c1 = await db.pool.connect();
      c2 = await db.pool.connect();
      await c1.query("BEGIN");
      await c2.query("BEGIN");
      const assetB = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.rental_assets (id, accounting_entity_id, asset_code, name, asset_category, currency_code, standard_rate_minor, status)
         VALUES ($1,$2,'RACE-SQL','SQL Race','vehicle','SAR',1000,'available')`,
        [assetB, w.aeA]
      );
      await c1.query(
        `INSERT INTO public.rental_contracts (id, accounting_entity_id, rental_asset_id, party_link_id, contract_number, currency_code, start_date, end_date, periodic_rent_minor, status, created_by_user_id)
         VALUES (gen_random_uuid(), $1, $2, $3, 'SQL-A', 'SAR', '2026-01-01', '2026-01-31', 1000, 'active', $4)`,
        [w.aeA, assetB, w.tenantLinkA, w.ownerA]
      );
      const loseInsert = c2.query(
        `INSERT INTO public.rental_contracts (id, accounting_entity_id, rental_asset_id, party_link_id, contract_number, currency_code, start_date, end_date, periodic_rent_minor, status, created_by_user_id)
         VALUES (gen_random_uuid(), $1, $2, $3, 'SQL-B', 'SAR', '2026-01-01', '2026-01-31', 1000, 'active', $4)`,
        [w.aeA, assetB, w.tenantLinkA, w.ownerA]
      ).then(() => null, (err: unknown) => err);
      await new Promise<void>((r) => setTimeout(r, 20));
      await c1.query("COMMIT");
      const raceErr = await loseInsert;
      assert.ok(raceErr);
      assert.equal((raceErr as { code?: string }).code, "23505");
      await c2.query("ROLLBACK");
    } finally {
      if (c1) c1.release();
      if (c2) c2.release();
      await db.close();
    }
  });
});
