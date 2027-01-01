import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { computeCanonicalRequestHash } from "../src/contracts/canonical-hash.js";
import { DEFAULT_MIGRATIONS_DIR, runForwardOnlyMigrations, type SqlExecutor } from "../src/db/pg-migrator.js";
import { createPgMembershipStore, createPgPersistencePort, withTenantAppTransaction } from "../src/db/pg-repository.js";
import { createMizanBackendApp } from "../src/http/app.js";
import type { TokenVerifier, VerifiedTokenClaims } from "../src/security/trusted-context.js";
import { createIsolatedDb as createSharedIsolatedDb } from "./isolated-db.js";

const createIsolatedDb = (label: string) => createSharedIsolatedDb("e4_m44", label, { ensureRolesOnPglite: true, maxPoolSize: 10 });

function createMapTokenVerifier(claimsMap: Record<string, VerifiedTokenClaims>): TokenVerifier {
  return {
    async verifyBearerToken(token: string) {
      const hit = claimsMap[token];
      if (!hit) throw new Error("UNKNOWN_TEST_TOKEN");
      return hit;
    },
  };
}


async function signedCommand(params: {
  app: ReturnType<typeof createMizanBackendApp>;
  method: "POST" | "PATCH";
  path: string;
  aeId: string;
  token: string;
  payload: unknown;
  expectedVersion?: number;
  idemKey?: string;
}) {
  const { requestHash } = computeCanonicalRequestHash({
    method: params.method,
    path: params.path,
    accountingEntityId: params.aeId,
    payload: params.payload,
    ...(params.expectedVersion === undefined ? {} : { expectedVersion: params.expectedVersion }),
  });
  const res = await params.app.request(params.path, {
    method: params.method,
    headers: { Authorization: `Bearer ${params.token}`, "Content-Type": "application/json", "Idempotency-Key": params.idemKey ?? `idem-${randomUUID()}`, "X-Request-Hash": requestHash },
    body: JSON.stringify({ command_id: randomUUID(), execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL", schema_version: 1, ...(params.expectedVersion === undefined ? {} : { expected_version: params.expectedVersion }), payload: params.payload }),
  });
  return { status: res.status, json: await res.json() as Record<string, unknown> };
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


describe("PR #30 M44 — resource bookings, BigInt snapshots, atomic draft invoice and PostgreSQL RLS", () => {
  it("runs the 39-migration chain and proves booking lifecycle, overlap, adjacency, operator draft invoice, idempotency and zero GL", async () => {
    const db = await createIsolatedDb("booking-lifecycle");
    try {
      const applied = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(applied.length, 44);
      const world = await seedM39World(db.adminExec);
      const app = createMizanBackendApp({
        tokenVerifier: world.verifier,
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
      });

      const exemptRateId = randomUUID();
      const outOfScopeRateId = randomUUID();
      const standardRateId = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.tax_rates(id,accounting_entity_id,code,name,rate_bps,tax_category,is_active,created_by_user_id)
         VALUES($1,$4,'M44-EXEMPT','M44 Exempt',0,'exempt',true,$5),
               ($2,$4,'M44-OOS','M44 Out of Scope',0,'out_of_scope',true,$5),
               ($3,$4,'M44-STANDARD','M44 Standard',10000,'standard',true,$5)`,
        [exemptRateId,outOfScopeRateId,standardRateId,world.aeA,world.ownerA]
      );
      const resourcePayload = { resource_code: "ROOM-M44", name: "Meeting Room M44", currency_code: "SAR", slot_rate_minor: "10000", slot_minutes: 60, tax_category: "exempt" };
      const resourcePath = `/api/v1/entities/${world.aeA}/booking-resources`;
      const resourceRes = await signedCommand({ app, method: "POST", path: resourcePath, aeId: world.aeA, token: "tok-m39-owner-a", payload: resourcePayload });
      assert.equal(resourceRes.status, 201);
      const resourceId = String(resourceRes.json["resource_id"]);

      const bookingPayload = {
        booking_resource_id: resourceId, party_link_id: world.tenantLinkA,
        starts_at_utc: "2026-12-30T10:00Z", ends_at_utc: "2026-12-30T11:01Z", status: "confirmed",
      };
      const bookingPath = `/api/v1/entities/${world.aeA}/bookings`;
      const create = await signedCommand({ app, method: "POST", path: bookingPath, aeId: world.aeA, token: "tok-m39-owner-a", payload: bookingPayload, idemKey: "m44-booking-create-1" });
      assert.equal(create.status, 201);
      const bookingId = String(create.json["resource_id"]);
      const bookingData = create.json["data"] as Record<string, unknown>;
      assert.equal(bookingData["billable_slots"], "2");
      assert.equal(bookingData["subtotal_minor"], "20000");
      assert.equal(bookingData["tax_amount_minor"], "0");
      assert.equal(bookingData["total_minor"], "20000");
      assert.equal(bookingData["status"], "confirmed");

      const replay = await signedCommand({ app, method: "POST", path: bookingPath, aeId: world.aeA, token: "tok-m39-owner-a", payload: bookingPayload, idemKey: "m44-booking-create-1" });
      assert.equal(replay.status, 200);
      const collision = await signedCommand({ app, method: "POST", path: bookingPath, aeId: world.aeA, token: "tok-m39-owner-a", payload: { ...bookingPayload, ends_at_utc: "2026-12-30T12:00Z" }, idemKey: "m44-booking-create-1" });
      assert.equal(collision.status, 409);

      const concurrentPayload = { ...bookingPayload, starts_at_utc: "2026-12-30T20:00Z", ends_at_utc: "2026-12-30T21:00Z" };
      const concurrent = await Promise.all([
        signedCommand({ app, method: "POST", path: bookingPath, aeId: world.aeA, token: "tok-m39-owner-a", payload: concurrentPayload, idemKey: "m44-booking-concurrent-1" }),
        signedCommand({ app, method: "POST", path: bookingPath, aeId: world.aeA, token: "tok-m39-owner-a", payload: concurrentPayload, idemKey: "m44-booking-concurrent-1" }),
      ]);
      assert.deepEqual(concurrent.map((x) => x.status).sort(), [200, 201]);
      assert.equal(concurrent[0]!.json["resource_id"], concurrent[1]!.json["resource_id"]);
      const concurrentCounts = await db.adminExec.query<{ bookings: string; idem: string }>(
        `SELECT
           (SELECT COUNT(*)::text FROM public.bookings WHERE accounting_entity_id=$1 AND starts_at_utc='2026-12-30T20:00Z') AS bookings,
           (SELECT COUNT(*)::text FROM public.idempotency_records WHERE accounting_entity_id=$1 AND idempotency_key='m44-booking-concurrent-1') AS idem`,
        [world.aeA]
      );
      assert.equal(concurrentCounts.rows[0]?.bookings, "1");
      assert.equal(concurrentCounts.rows[0]?.idem, "1");

      const resourceUpdate = await signedCommand({
        app, method: "PATCH", path: `${resourcePath}/${resourceId}`, aeId: world.aeA,
        token: "tok-m39-owner-a", payload: { slot_rate_minor: "7000", slot_minutes: 30 }, expectedVersion: 1,
      });
      assert.equal(resourceUpdate.status, 200);
      const unchangedSnapshot = await db.adminExec.query<{ subtotal_minor: string; price_rate_minor: string }>(
        "SELECT subtotal_minor::text AS subtotal_minor,price_rate_minor::text AS price_rate_minor FROM public.bookings WHERE accounting_entity_id=$1 AND id=$2",
        [world.aeA,bookingId]
      );
      assert.equal(unchangedSnapshot.rows[0]?.subtotal_minor, "20000", "Changing a resource must not mutate an existing booking price snapshot.");
      assert.equal(unchangedSnapshot.rows[0]?.price_rate_minor, "10000");

      const updatePath = `/api/v1/entities/${world.aeA}/bookings/${bookingId}`;
      const repriced = await signedCommand({ app, method: "PATCH", path: updatePath, aeId: world.aeA, token: "tok-m39-owner-a", payload: { ends_at_utc: "2026-12-30T11:00Z" }, expectedVersion: 1 });
      assert.equal(repriced.status, 200);
      const repricedData = repriced.json["data"] as Record<string, unknown>;
      assert.equal(repricedData["billable_slots"], "1", "A time change recalculates from the stored snapshot.");
      assert.equal(repricedData["price_rate_minor"], "10000");
      assert.equal(repricedData["price_slot_minutes"], 60);
      assert.equal(repricedData["subtotal_minor"], "10000");
      assert.equal(repricedData["version"], 2);
      const staleUpdate = await signedCommand({ app, method: "PATCH", path: updatePath, aeId: world.aeA, token: "tok-m39-owner-a", payload: { starts_at_utc: "2026-12-30T09:00Z" }, expectedVersion: 1 });
      assert.equal(staleUpdate.status, 409, "A stale booking version must fail closed.");

      const checkInPath = `/api/v1/entities/${world.aeA}/bookings/${bookingId}/check-in`;
      const checkIn = await signedCommand({ app, method: "POST", path: checkInPath, aeId: world.aeA, token: "tok-m39-owner-a", payload: {}, expectedVersion: 2 });
      assert.equal(checkIn.status, 200);
      assert.equal((checkIn.json["data"] as Record<string, unknown>)["status"], "checked_in");
      const checkOutPath = `/api/v1/entities/${world.aeA}/bookings/${bookingId}/check-out`;
      const checkOut = await signedCommand({ app, method: "POST", path: checkOutPath, aeId: world.aeA, token: "tok-m39-owner-a", payload: {}, expectedVersion: 3 });
      assert.equal(checkOut.status, 200);
      assert.equal((checkOut.json["data"] as Record<string, unknown>)["status"], "completed");

      const invoicePath = `/api/v1/bookings/${bookingId}/draft-invoice?ae_id=${world.aeA}`;
      const dueDate = { due_date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0,10) };
      const invoice = await signedCommand({ app, method: "POST", path: invoicePath, aeId: world.aeA, token: "tok-m39-op-a", payload: dueDate, idemKey: "m44-booking-invoice-1" });
      assert.equal(invoice.status, 201);
      assert.equal(invoice.json["operation_state"], "SERVER_ACCEPTED");
      const invoiceData = invoice.json["data"] as Record<string, unknown>;
      assert.equal(invoiceData["status"], "draft");
      assert.equal(invoiceData["grand_total_minor"], "10000");
      const invoiceId = String(invoice.json["resource_id"]);
      const linked = await db.adminExec.query<{ sales_invoice_id: string; status: string; version: string }>(
        "SELECT sales_invoice_id,status,version::text AS version FROM public.bookings WHERE accounting_entity_id=$1 AND id=$2", [world.aeA, bookingId]);
      assert.equal(linked.rows[0]?.sales_invoice_id, invoiceId);
      assert.equal(linked.rows[0]?.status, "completed");
      assert.equal(linked.rows[0]?.version, "5");

      const secondInvoice = await signedCommand({ app, method: "POST", path: invoicePath, aeId: world.aeA, token: "tok-m39-op-a", payload: dueDate, idemKey: "m44-booking-invoice-2" });
      assert.equal(secondInvoice.status, 409);
      const createCompleted = async (resource: string, start: string, end: string, party?: string, key = randomUUID(), clearTaxSnapshot = false) => {
        const payload = { booking_resource_id: resource, ...(party ? { party_link_id: party } : {}), starts_at_utc: start, ends_at_utc: end, status: "confirmed" };
        const created = await signedCommand({ app, method: "POST", path: bookingPath, aeId: world.aeA, token: "tok-m39-owner-a", payload, idemKey: `m44-extra-${key}` });
        assert.equal(created.status, 201);
        const id = String(created.json["resource_id"]);
        let expectedVersion = 1;
        if (clearTaxSnapshot) {
          await db.adminExec.query(
            `UPDATE public.bookings SET tax_rate_id_snapshot=NULL,tax_category_snapshot=NULL,tax_rate_bps_snapshot=NULL, version=version+1,updated_at_utc=now(),updated_by_user_id=$3 WHERE accounting_entity_id=$1 AND id=$2`,
            [world.aeA,id,world.ownerA]
          );
          expectedVersion = 2;
        }
        const checkIn = await signedCommand({ app, method: "POST", path: `/api/v1/entities/${world.aeA}/bookings/${id}/check-in`, aeId: world.aeA, token: "tok-m39-owner-a", payload: {}, expectedVersion });
        assert.equal(checkIn.status, 200);
        const checkOut = await signedCommand({ app, method: "POST", path: `/api/v1/entities/${world.aeA}/bookings/${id}/check-out`, aeId: world.aeA, token: "tok-m39-owner-a", payload: {}, expectedVersion: expectedVersion + 1 });
        assert.equal(checkOut.status, 200);
        return id;
      };

      const taxCategoryCases = [
        { category: "exempt", rateId: exemptRateId, resourceCode: "ROOM-TAX-EXEMPT", start: "2026-12-31T08:00Z", end: "2026-12-31T09:00Z" },
        { category: "out_of_scope", rateId: outOfScopeRateId, resourceCode: "ROOM-TAX-OOS", start: "2026-12-31T09:00Z", end: "2026-12-31T10:00Z" },
      ] as const;
      for (const taxCase of taxCategoryCases) {
        const taxResource = await signedCommand({
          app, method: "POST", path: resourcePath, aeId: world.aeA, token: "tok-m39-owner-a",
          payload: { ...resourcePayload, resource_code: taxCase.resourceCode, tax_category: undefined, tax_rate_id: taxCase.rateId },
        });
        assert.equal(taxResource.status, 201);
        const taxBooking = await createCompleted(String(taxResource.json["resource_id"]), taxCase.start, taxCase.end, world.tenantLinkA);
        const taxInvoice = await signedCommand({
          app, method: "POST", path: `/api/v1/bookings/${taxBooking}/draft-invoice?ae_id=${world.aeA}`,
          aeId: world.aeA, token: "tok-m39-op-a", payload: dueDate, idemKey: `m44-tax-${taxCase.category}`,
        });
        assert.equal(taxInvoice.status, 201);
        const taxInvoiceId = String(taxInvoice.json["resource_id"]);
        const invoiceTax = await db.adminExec.query<{ tax_category_snapshot: string }>(
          "SELECT tax_category_snapshot FROM public.sales_invoice_lines WHERE accounting_entity_id=$1 AND sales_invoice_id=$2 AND line_no=1",
          [world.aeA, taxInvoiceId]
        );
        assert.equal(invoiceTax.rows[0]?.tax_category_snapshot, taxCase.category);
        const bookingTax = await db.adminExec.query<{ tax_category_snapshot: string }>(
          "SELECT tax_category_snapshot FROM public.bookings WHERE accounting_entity_id=$1 AND id=$2",
          [world.aeA, taxBooking]
        );
        assert.equal(bookingTax.rows[0]?.tax_category_snapshot, taxCase.category);
      }

      const overInt64Resource = await signedCommand({
        app, method: "POST", path: resourcePath, aeId: world.aeA, token: "tok-m39-owner-a",
        payload: { ...resourcePayload, resource_code: "ROOM-INT64-OVER", slot_rate_minor: "9223372036854775808" },
      });
      assert.equal(overInt64Resource.status, 422);
      const maxInt64Resource = await signedCommand({
        app, method: "POST", path: resourcePath, aeId: world.aeA, token: "tok-m39-owner-a",
        payload: { ...resourcePayload, resource_code: "ROOM-INT64-MAX", slot_rate_minor: "9223372036854775807" },
      });
      assert.equal(maxInt64Resource.status, 201);
      const multiplyOverflow = await signedCommand({
        app, method: "POST", path: bookingPath, aeId: world.aeA, token: "tok-m39-owner-a",
        payload: { booking_resource_id: String(maxInt64Resource.json["resource_id"]), starts_at_utc: "2026-12-31T11:00Z", ends_at_utc: "2026-12-31T13:00Z", status: "confirmed" },
      });
      assert.equal(multiplyOverflow.status, 422);
      const addOverflowResource = await signedCommand({
        app, method: "POST", path: resourcePath, aeId: world.aeA, token: "tok-m39-owner-a",
        payload: { ...resourcePayload, resource_code: "ROOM-INT64-ADD", slot_rate_minor: "5000000000000000000", tax_category: undefined, tax_rate_id: standardRateId },
      });
      assert.equal(addOverflowResource.status, 201);
      const addOverflow = await signedCommand({
        app, method: "POST", path: bookingPath, aeId: world.aeA, token: "tok-m39-owner-a",
        payload: { booking_resource_id: String(addOverflowResource.json["resource_id"]), starts_at_utc: "2026-12-31T14:00Z", ends_at_utc: "2026-12-31T15:00Z", status: "confirmed" },
      });
      assert.equal(addOverflow.status, 422);

      const invalidDueDateBooking = await createCompleted(resourceId, "2026-12-30T12:00Z", "2026-12-30T13:00Z", world.tenantLinkA);
      const earlyDueDate = await signedCommand({
        app,
        method: "POST",
        path: `/api/v1/bookings/${invalidDueDateBooking}/draft-invoice?ae_id=${world.aeA}`,
        aeId: world.aeA,
        token: "tok-m39-op-a",
        payload: { due_date: new Date(Date.now() - 86400000).toISOString().slice(0,10) },
      });
      assert.equal(earlyDueDate.status, 422);

      const triggerAttackBooking = await createCompleted(resourceId, "2026-12-31T17:00Z", "2026-12-31T18:00Z", world.tenantLinkA);
      await assert.rejects(
        () => db.adminExec.query(
          `UPDATE public.bookings
           SET sales_invoice_id=$3, price_rate_minor=price_rate_minor+1,
               tax_amount_minor=tax_amount_minor+1,
               starts_at_utc=starts_at_utc+interval '1 hour',
               ends_at_utc=ends_at_utc+interval '1 hour',
               version=version+1,updated_at_utc=now(),updated_by_user_id=$4
           WHERE accounting_entity_id=$1 AND id=$2`,
          [world.aeA, triggerAttackBooking, invoiceId, world.ownerA]
        ),
        /BOOKING_FINALIZED_IMMUTABLE/
      );

      const noCustomerBooking = await createCompleted(resourceId, "2026-12-30T13:00Z", "2026-12-30T14:00Z");
      const noCustomerInvoice = await signedCommand({ app, method: "POST", path: `/api/v1/bookings/${noCustomerBooking}/draft-invoice?ae_id=${world.aeA}`, aeId: world.aeA, token: "tok-m39-op-a", payload: dueDate });
      assert.equal(noCustomerInvoice.status, 409);

      const noTaxBooking = await createCompleted(resourceId, "2026-12-30T14:00Z", "2026-12-30T15:00Z", world.tenantLinkA, randomUUID(), true);
      const noTaxInvoice = await signedCommand({ app, method: "POST", path: `/api/v1/bookings/${noTaxBooking}/draft-invoice?ae_id=${world.aeA}`, aeId: world.aeA, token: "tok-m39-op-a", payload: dueDate });
      assert.equal(noTaxInvoice.status, 409);

      await db.adminExec.query(
        `INSERT INTO public.currencies(accounting_entity_id,code,name,symbol,minor_unit_scale,display_scale,is_base)
         VALUES($1,'USD','US Dollar','USD',2,2,false)
         ON CONFLICT (accounting_entity_id,code) DO NOTHING`,
        [world.aeA]
      );
      const usdResource = await signedCommand({
        app,
        method: "POST",
        path: resourcePath,
        aeId: world.aeA,
        token: "tok-m39-owner-a",
        payload: { ...resourcePayload, resource_code: "ROOM-USD", currency_code: "USD" },
      });
      assert.equal(usdResource.status, 201);
      const usdResourceId = String(usdResource.json["resource_id"]);
      const noFxBooking = await createCompleted(usdResourceId, "2026-12-30T15:00Z", "2026-12-30T16:00Z", world.tenantLinkA);
      const noFxInvoice = await signedCommand({ app, method: "POST", path: `/api/v1/bookings/${noFxBooking}/draft-invoice?ae_id=${world.aeA}`, aeId: world.aeA, token: "tok-m39-op-a", payload: dueDate });
      assert.equal(noFxInvoice.status, 409);

      const noPeriodBooking = await createCompleted(resourceId, "2026-12-30T16:00Z", "2026-12-30T17:00Z", world.tenantLinkA);
      await db.adminExec.query("UPDATE public.fiscal_periods SET status='closed' WHERE accounting_entity_id=$1 AND status='open'",[world.aeA]);
      const noPeriodInvoice = await signedCommand({ app, method: "POST", path: `/api/v1/bookings/${noPeriodBooking}/draft-invoice?ae_id=${world.aeA}`, aeId: world.aeA, token: "tok-m39-op-a", payload: dueDate });
      assert.equal(noPeriodInvoice.status, 409);

      const overlap = await signedCommand({ app, method: "POST", path: bookingPath, aeId: world.aeA, token: "tok-m39-owner-a", payload: { ...bookingPayload, starts_at_utc: "2026-12-30T10:30Z", ends_at_utc: "2026-12-30T11:30Z" } });
      assert.equal(overlap.status, 409);
      const adjacent = await signedCommand({ app, method: "POST", path: bookingPath, aeId: world.aeA, token: "tok-m39-owner-a", payload: { ...bookingPayload, starts_at_utc: "2026-12-30T11:00Z", ends_at_utc: "2026-12-30T12:00Z" } });
      assert.equal(adjacent.status, 201);
      const tentative = await signedCommand({ app, method: "POST", path: bookingPath, aeId: world.aeA, token: "tok-m39-owner-a", payload: { ...bookingPayload, starts_at_utc: "2026-12-30T18:00Z", ends_at_utc: "2026-12-30T19:00Z", status: "tentative" } });
      assert.equal(tentative.status, 201);
      const tentativeOverlap = await signedCommand({ app, method: "POST", path: bookingPath, aeId: world.aeA, token: "tok-m39-owner-a", payload: { ...bookingPayload, starts_at_utc: "2026-12-30T18:30Z", ends_at_utc: "2026-12-30T19:30Z" } });
      assert.equal(tentativeOverlap.status, 409, "Tentative bookings must reserve the resource slot.");

      await assert.rejects(() => withTenantAppTransaction(db.runner, world.aeA, async (tx) => {
        await tx.query("DELETE FROM public.bookings WHERE accounting_entity_id=$1 AND id=$2", [world.aeA, bookingId]);
      }), /permission denied|BOOKING_DELETE_FORBIDDEN/);
      await assert.rejects(() => withTenantAppTransaction(db.runner, world.aeA, async (tx) => {
        await tx.query("UPDATE public.bookings SET status='cancelled' WHERE accounting_entity_id=$1 AND id=$2", [world.aeA, bookingId]);
      }), /BOOKING_VERSION_MUST_INCREMENT|BOOKING_FINALIZED_IMMUTABLE/);
      await assert.rejects(() => withTenantAppTransaction(db.runner, world.aeA, async (tx) => {
        await tx.query("UPDATE public.bookings SET sales_invoice_id=NULL,version=version+1,updated_at_utc=now(),updated_by_user_id=$3 WHERE accounting_entity_id=$1 AND id=$2", [world.aeA,bookingId,world.ownerA]);
      }), /BOOKING|invoice|immutable/i);

      const foreignList = await app.request(`/api/v1/entities/${world.aeB}/bookings`, { headers: { Authorization: "Bearer tok-m39-owner-b" } });
      assert.equal(foreignList.status, 200);
      const foreignJson = await foreignList.json() as { data: { items: unknown[] } };
      assert.equal(foreignJson.data.items.length, 0);

      // Snapshot stability and booking resource optimistic concurrency.
      const stableResource = await signedCommand({ app, method: "POST", path: resourcePath, aeId: world.aeA, token: "tok-m39-owner-a", payload: { ...resourcePayload, resource_code: "ROOM-STABLE" } });
      assert.equal(stableResource.status, 201);
      const stableResourceId = String(stableResource.json["resource_id"]);
      const stableResourcePath = `${resourcePath}/${stableResourceId}`;
      const stableBooking = await signedCommand({ app, method: "POST", path: bookingPath, aeId: world.aeA, token: "tok-m39-owner-a", payload: { ...bookingPayload, booking_resource_id: stableResourceId, starts_at_utc: "2027-01-05T10:00Z", ends_at_utc: "2027-01-05T11:00Z", status: "tentative" } });
      assert.equal(stableBooking.status, 201);
      const stablePath = `/api/v1/entities/${world.aeA}/bookings/${String(stableBooking.json["resource_id"])}`;
      const missingVersion = await signedCommand({ app, method: "PATCH", path: stableResourcePath, aeId: world.aeA, token: "tok-m39-owner-a", payload: { slot_rate_minor: "9000" } });
      assert.equal(missingVersion.status, 422);
      const priceChange = await signedCommand({ app, method: "PATCH", path: stableResourcePath, aeId: world.aeA, token: "tok-m39-owner-a", payload: { slot_rate_minor: "9000" }, expectedVersion: 1 });
      assert.equal(priceChange.status, 200);
      assert.equal((priceChange.json["data"] as Record<string, unknown>)["version"], 2);
      const staleResource = await signedCommand({ app, method: "PATCH", path: stableResourcePath, aeId: world.aeA, token: "tok-m39-owner-a", payload: { slot_rate_minor: "1" }, expectedVersion: 1 });
      assert.equal(staleResource.status, 409);
      const staleDeactivate = await signedCommand({ app, method: "POST", path: `${stableResourcePath}/deactivate`, aeId: world.aeA, token: "tok-m39-owner-a", payload: {}, expectedVersion: 1 });
      assert.equal(staleDeactivate.status, 409);
      const deactivated = await signedCommand({ app, method: "POST", path: `${stableResourcePath}/deactivate`, aeId: world.aeA, token: "tok-m39-owner-a", payload: {}, expectedVersion: 2 });
      assert.equal(deactivated.status, 200);
      const confirmed = await signedCommand({ app, method: "PATCH", path: stablePath, aeId: world.aeA, token: "tok-m39-owner-a", payload: { status: "confirmed" }, expectedVersion: 1 });
      assert.equal(confirmed.status, 200);
      assert.equal((confirmed.json["data"] as Record<string, unknown>)["price_rate_minor"], "10000");
      assert.equal((confirmed.json["data"] as Record<string, unknown>)["total_minor"], "10000");
      // The web client sends the unchanged resource with a time change; offsets compare as instants (13:00+03:00 = 10:00Z).
      const moved = await signedCommand({ app, method: "PATCH", path: stablePath, aeId: world.aeA, token: "tok-m39-owner-a", payload: { booking_resource_id: stableResourceId, starts_at_utc: "2027-01-05T13:00+03:00", ends_at_utc: "2027-01-05T15:00+03:00" }, expectedVersion: 2 });
      assert.equal(moved.status, 200);
      assert.equal((moved.json["data"] as Record<string, unknown>)["price_rate_minor"], "10000");
      assert.equal((moved.json["data"] as Record<string, unknown>)["total_minor"], "20000");
      const switched = await signedCommand({ app, method: "PATCH", path: stablePath, aeId: world.aeA, token: "tok-m39-owner-a", payload: { booking_resource_id: resourceId }, expectedVersion: 3 });
      assert.equal(switched.status, 200);
      assert.equal((switched.json["data"] as Record<string, unknown>)["price_rate_minor"], "7000");
      assert.equal((switched.json["data"] as Record<string, unknown>)["price_slot_minutes"], 30);
      assert.equal((switched.json["data"] as Record<string, unknown>)["total_minor"], "28000");

      const reconciliation = await db.adminExec.query<{ variance: string }>(
        `SELECT COALESCE(SUM(ABS(variance_minor)),0)::text AS variance FROM public.v_reconciliation_ar
         UNION ALL SELECT COALESCE(SUM(ABS(variance_minor)),0)::text FROM public.v_reconciliation_ap
         UNION ALL SELECT COALESCE(SUM(ABS(variance_minor)),0)::text FROM public.v_reconciliation_inventory
         UNION ALL SELECT COALESCE(SUM(ABS(variance_minor)),0)::text FROM public.v_reconciliation_cash
         UNION ALL SELECT COALESCE(SUM(ABS(variance_minor)),0)::text FROM public.v_reconciliation_fixed_assets`
      );
      assert.ok(reconciliation.rows.every((x) => x.variance === "0"));
      const forceRls = await db.adminExec.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
         FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
         WHERE n.nspname='public' AND c.relkind IN ('r','p')
           AND c.relrowsecurity=true AND c.relforcerowsecurity=true`
      );
      assert.equal(forceRls.rows[0]?.count, "152");
    } finally { await db.close(); }
  });
});
