import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { computeCanonicalRequestHash } from "../src/contracts/canonical-hash.js";
import { MizanApiError } from "../src/contracts/error-catalog.js";
import { consumeBatchesFefoInTx } from "../src/db/pg-batch-fefo-helper.js";
import {
  DEFAULT_MIGRATIONS_DIR,
  runForwardOnlyMigrations,
  type SqlExecutor,
} from "../src/db/pg-migrator.js";
import {
  createPgMembershipStore,
  createPgPersistencePort,
  withTenantAppTransaction,
  type PgSessionRunner,
} from "../src/db/pg-repository.js";
import { createMizanBackendApp } from "../src/http/app.js";
import type { TokenVerifier } from "../src/security/trusted-context.js";
import { canRunTwoConnectionPgTests, createIsolatedDb } from "./isolated-db.js";

/**
 * MIZAN ERP — Batch B0: Atomic FEFO / item_batches Transactional Integration & STOCK_LOW Suite
 *
 * Covers T1..T7 against real PostgreSQL (PGlite locally + PostgreSQL 16/17 in CI):
 *  - T1: Multi-lot & auto-lot GRN posting -> item_batches + item_batch_movements + GL variance = 0
 *  - T2: O2C Sales Invoice deterministic FEFO split + DEPLETED + FIFO COGS variance = 0
 *  - T3: Expiry policy enforcement (BLOCK 409 zero-mutation, WARN effect, ALLOW silent)
 *  - T4: Non-batch backward compatibility + allow_negative_stock warehouse
 *  - T5: Multi-warehouse Stock Transfer (partial/full), Sales Return lot restoration,
 *        GRN reversal (success & 409 BATCH_ALREADY_CONSUMED), Purchase Return on expired goods,
 *        Negative Stock Adjustment, global SUM(item_batches) === SUM(warehouse_stock) invariant
 *  - T6: STOCK_LOW computed from warehouse_stock for non-batch items (0 item_batches rows)
 *  - T7: 122 FORCE RLS tables, NOBYPASSRLS, cross-tenant RLS & append-only immutability
 */

interface SeededWorld {
  readonly wsId: string;
  readonly aeA: string;
  readonly aeB: string;
  readonly siteA: string;
  readonly openPeriodId: string;
  readonly ownerId: string;
  readonly adminId: string;
  readonly accountantId: string;
  readonly ownerBId: string;
  readonly uomId: string;
  readonly batchItemId: string;
  readonly plainItemId: string;
  readonly whMainId: string;
  readonly whBranchId: string;
  readonly whNegId: string;
  readonly tokens: {
    readonly owner: string;
    readonly admin: string;
    readonly accountant: string;
    readonly ownerB: string;
  };
  readonly verifier: TokenVerifier;
}

async function seedWorld(adminExec: SqlExecutor): Promise<SeededWorld> {
  const wsId = randomUUID();
  const aeA = randomUUID();
  const aeB = randomUUID();
  const siteA = randomUUID();
  const openPeriodId = randomUUID();

  const ownerId = randomUUID();
  const adminId = randomUUID();
  const accountantId = randomUUID();
  const ownerBId = randomUUID();

  const users = [
    { id: ownerId, uid: "uid-b0-owner", u: "b0_owner", name: "B0 Owner", role: "owner", ae: aeA },
    { id: adminId, uid: "uid-b0-admin", u: "b0_admin", name: "B0 Admin", role: "admin", ae: aeA },
    { id: accountantId, uid: "uid-b0-acct", u: "b0_acct", name: "B0 Accountant", role: "accountant", ae: aeA },
    { id: ownerBId, uid: "uid-b0-owner-b", u: "b0_owner_b", name: "B0 Owner Beta", role: "owner", ae: aeB },
  ];
  for (const usr of users) {
    await adminExec.query(
      `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
       VALUES ($1, $2, $3, $4, $5, 'active')`,
      [usr.id, usr.uid, usr.u, usr.name, `${usr.u}@mizan.test`]
    );
  }

  await adminExec.query(
    `INSERT INTO public.workspaces (
       id, workspace_type, display_name,
       created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
     ) VALUES ($1, 'organization', 'Batch B0 Workspace', $2, 'B0 Owner', $2, 'B0 Owner')`,
    [wsId, ownerId]
  );

  await adminExec.query(
    `INSERT INTO public.accounting_entities (
       id, workspace_id, entity_type, display_name, setup_state, base_currency_code, entity_timezone,
       created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
     ) VALUES
       ($1, $3, 'business', 'Alpha Logistics SAR', 'configured', 'SAR', 'Asia/Riyadh', $4, 'B0 Owner', $4, 'B0 Owner'),
       ($2, $3, 'business', 'Beta Logistics SAR', 'configured', 'SAR', 'Asia/Riyadh', $5, 'B0 Owner Beta', $5, 'B0 Owner Beta')`,
    [aeA, aeB, wsId, ownerId, ownerBId]
  );

  await adminExec.query(
    `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, is_main, is_active)
     VALUES ($1, $2, 'HQ', 'Headquarters', true, true)`,
    [siteA, aeA]
  );

  for (const usr of users) {
    await adminExec.query(
      `INSERT INTO public.accounting_entity_memberships (accounting_entity_id, principal_id, role_code, status)
       VALUES ($1, $2, $3, 'active')`,
      [usr.ae, usr.id, usr.role]
    );
  }

  await adminExec.query(
    `INSERT INTO public.currencies (accounting_entity_id, code, name, symbol, minor_unit_scale, display_scale, is_base)
     VALUES ($1, 'SAR', 'Saudi Riyal', 'SAR', 2, 2, true),
            ($2, 'SAR', 'Saudi Riyal', 'SAR', 2, 2, true)`,
    [aeA, aeB]
  );

  await adminExec.query(
    `INSERT INTO public.fiscal_periods (id, accounting_entity_id, code, name, start_date, end_date, status)
     VALUES ($1, $2, '2026-03', 'March 2026', '2026-03-01', '2026-03-31', 'open')`,
    [openPeriodId, aeA]
  );

  const cashAccId = randomUUID();
  const arAccId = randomUUID();
  const apAccId = randomUUID();
  const invAccId = randomUUID();
  const grniAccId = randomUUID();
  const gainAccId = randomUUID();
  const lossAccId = randomUUID();
  const taxOutAccId = randomUUID();
  const taxInAccId = randomUUID();
  const salesRevAccId = randomUUID();
  const cogsAccId = randomUUID();

  const accounts: [string, string, string, string, string][] = [
    [cashAccId, "1010", "Main Cash", "asset", "debit"],
    [arAccId, "1200", "AR Control", "asset", "debit"],
    [invAccId, "1300", "Inventory Control", "asset", "debit"],
    [taxInAccId, "1410", "Recoverable Input Tax", "asset", "debit"],
    [apAccId, "2100", "AP Control", "liability", "credit"],
    [grniAccId, "2150", "GRNI Control", "liability", "credit"],
    [taxOutAccId, "2210", "Output Tax", "liability", "credit"],
    [salesRevAccId, "4000", "Sales Revenue", "revenue", "credit"],
    [gainAccId, "4910", "Inventory Gain", "revenue", "credit"],
    [cogsAccId, "5000", "COGS", "expense", "debit"],
    [lossAccId, "5130", "Inventory Loss", "expense", "debit"],
  ];
  for (const [id, code, name, cls, normalSide] of accounts) {
    await adminExec.query(
      `INSERT INTO public.ledger_accounts (id, accounting_entity_id, code, name, account_class, normal_side, currency_code, is_postable, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, 'SAR', true, true)`,
      [id, aeA, code, name, cls, normalSide]
    );
  }

  const maps: [string, string][] = [
    ["cash_control", cashAccId],
    ["ar_control", arAccId],
    ["ap_control", apAccId],
    ["inventory_control", invAccId],
    ["grni_control", grniAccId],
    ["inventory_gain", gainAccId],
    ["inventory_loss", lossAccId],
    ["tax_input", taxInAccId],
    ["tax_output", taxOutAccId],
    ["sales_revenue", salesRevAccId],
    ["cogs", cogsAccId],
  ];
  for (const [k, accId] of maps) {
    await adminExec.query(
      `INSERT INTO public.posting_maps (accounting_entity_id, mapping_key, account_id, is_active, updated_by_user_id)
       VALUES ($1, $2, $3, true, $4)`,
      [aeA, k, accId, ownerId]
    );
  }

  const uomId = randomUUID();
  await adminExec.query(
    `INSERT INTO public.units_of_measure (id, accounting_entity_id, code, name, unit_scale)
     VALUES ($1, $2, 'PCS', 'Piece', 2)`,
    [uomId, aeA]
  );

  const batchItemId = randomUUID();
  const plainItemId = randomUUID();
  await adminExec.query(
    `INSERT INTO public.items (
       id, accounting_entity_id, sku, name, item_type, uom_id, valuation_method,
       default_unit_price_minor, inventory_account_id, cogs_account_id, revenue_account_id,
       track_batches, track_expiry, expiry_policy, min_stock_scaled, is_active
     ) VALUES
       ($1, $3, 'SKU-BATCH-01', 'Vaccine Vial Batch Tracked', 'stock', $4, 'fifo', 5000, $5, $6, $7, true, true, 'WARN', 500, true),
       ($2, $3, 'SKU-PLAIN-01', 'Standard Syringe Non-Batch', 'stock', $4, 'fifo', 1000, $5, $6, $7, false, false, 'WARN', 1000, true)`,
    [batchItemId, plainItemId, aeA, uomId, invAccId, cogsAccId, salesRevAccId]
  );

  const whMainId = randomUUID();
  const whBranchId = randomUUID();
  const whNegId = randomUUID();
  await adminExec.query(
    `INSERT INTO public.warehouses (
       id, accounting_entity_id, site_id, code, name, status, allow_negative_stock,
       created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
     ) VALUES
       ($1, $4, $5, 'WH-MAIN', 'Main Cold Room', 'active', false, $6, 'B0 Owner', $6, 'B0 Owner'),
       ($2, $4, $5, 'WH-BR', 'Branch Dispensary', 'active', false, $6, 'B0 Owner', $6, 'B0 Owner'),
       ($3, $4, $5, 'WH-NEG', 'Overflow Neg Allowed', 'active', true, $6, 'B0 Owner', $6, 'B0 Owner')`,
    [whMainId, whBranchId, whNegId, aeA, siteA, ownerId]
  );

  const tokenMap = new Map<string, { uid: string; email: string }>([
    ["tok-b0-owner", { uid: "uid-b0-owner", email: "b0_owner@mizan.test" }],
    ["tok-b0-admin", { uid: "uid-b0-admin", email: "b0_admin@mizan.test" }],
    ["tok-b0-acct", { uid: "uid-b0-acct", email: "b0_acct@mizan.test" }],
    ["tok-b0-owner-b", { uid: "uid-b0-owner-b", email: "b0_owner_b@mizan.test" }],
  ]);

  const verifier: TokenVerifier = {
    async verifyBearerToken(token: string) {
      const hit = tokenMap.get(token);
      if (!hit) throw new Error("UNKNOWN_TEST_TOKEN");
      return {
        firebaseUid: hit.uid,
        email: hit.email,
        emailVerified: true,
        signInProvider: "password",
      };
    },
  };

  return {
    wsId,
    aeA,
    aeB,
    siteA,
    openPeriodId,
    ownerId,
    adminId,
    accountantId,
    ownerBId,
    uomId,
    batchItemId,
    plainItemId,
    whMainId,
    whBranchId,
    whNegId,
    tokens: {
      owner: "tok-b0-owner",
      admin: "tok-b0-admin",
      accountant: "tok-b0-acct",
      ownerB: "tok-b0-owner-b",
    },
    verifier,
  };
}

async function sendCommand(params: {
  app: ReturnType<typeof createMizanBackendApp>;
  method: "POST" | "PATCH" | "PUT";
  path: string;
  aeId: string;
  token: string;
  payload: Record<string, unknown>;
  idempotencyKey?: string;
  expectedVersion?: number;
}): Promise<{ status: number; json: Record<string, unknown> }> {
  const idem = params.idempotencyKey ?? `idem-${randomUUID()}`;
  const { requestHash } = computeCanonicalRequestHash({
    method: params.method,
    path: params.path,
    accountingEntityId: params.aeId,
    payload: params.payload,
    ...(params.expectedVersion !== undefined ? { expectedVersion: params.expectedVersion } : {}),
  });
  const envelope = {
    command_id: randomUUID(),
    execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
    schema_version: 1,
    ...(params.expectedVersion !== undefined ? { expected_version: params.expectedVersion } : {}),
    payload: params.payload,
  };
  const res = await params.app.request(params.path, {
    method: params.method,
    headers: {
      Authorization: `Bearer ${params.token}`,
      "Content-Type": "application/json",
      "Idempotency-Key": idem,
      "X-Request-Hash": requestHash,
    },
    body: JSON.stringify(envelope),
  });
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json };
}

async function sendGet(
  app: ReturnType<typeof createMizanBackendApp>,
  path: string,
  token: string
): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await app.request(path, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json };
}

async function receiveAndPostGrn(params: {
  app: ReturnType<typeof createMizanBackendApp>;
  w: SeededWorld;
  supplierId: string;
  warehouseId: string;
  receiptDate: string;
  lines: {
    item_id: string;
    received_qty_scaled: string;
    unit_cost_minor: string;
    lot_number?: string;
    production_date?: string;
    expiry_date?: string;
  }[];
}): Promise<{ receiptId: string; documentNumber: string; lineIds: string[] }> {
  const createRes = await sendCommand({
    app: params.app,
    method: "POST",
    path: `/api/v1/entities/${params.w.aeA}/goods-receipts`,
    aeId: params.w.aeA,
    token: params.w.tokens.accountant,
    payload: {
      party_link_id: params.supplierId,
      warehouse_id: params.warehouseId,
      site_id: params.w.siteA,
      fiscal_period_id: params.w.openPeriodId,
      receipt_date: params.receiptDate,
      currency_code: "SAR",
      lines: params.lines.map((l) => ({
        item_id: l.item_id,
        uom_id: params.w.uomId,
        received_qty_scaled: l.received_qty_scaled,
        unit_cost_minor: l.unit_cost_minor,
        ...(l.lot_number ? { lot_number: l.lot_number } : {}),
        ...(l.production_date ? { production_date: l.production_date } : {}),
        ...(l.expiry_date ? { expiry_date: l.expiry_date } : {}),
      })),
    },
  });
  assert.equal(createRes.status, 201, `GRN create failed: ${JSON.stringify(createRes.json)}`);
  const grData = createRes.json["data"] as Record<string, unknown>;
  const receiptId = String(grData["id"]);
  const documentNumber = String(grData["document_number"]);
  const lineRows = grData["lines"] as Record<string, unknown>[];
  const lineIds = lineRows.map((r) => String(r["id"]));

  const inspectRes = await sendCommand({
    app: params.app,
    method: "POST",
    path: `/api/v1/entities/${params.w.aeA}/goods-receipts/${receiptId}/inspect`,
    aeId: params.w.aeA,
    token: params.w.tokens.accountant,
    expectedVersion: 1,
    payload: {
      lines: lineIds.map((lineId, idx) => ({
        line_id: lineId,
        accepted_qty_scaled: params.lines[idx]!.received_qty_scaled,
        rejected_qty_scaled: "0",
      })),
    },
  });
  assert.equal(inspectRes.status, 200, `GRN inspect failed: ${JSON.stringify(inspectRes.json)}`);

  const decideRes = await sendCommand({
    app: params.app,
    method: "POST",
    path: `/api/v1/entities/${params.w.aeA}/goods-receipts/${receiptId}/decide`,
    aeId: params.w.aeA,
    token: params.w.tokens.admin,
    expectedVersion: 2,
    payload: { decision: "accept" },
  });
  assert.equal(decideRes.status, 200, `GRN decide failed: ${JSON.stringify(decideRes.json)}`);

  const postRes = await sendCommand({
    app: params.app,
    method: "POST",
    path: `/api/v1/entities/${params.w.aeA}/goods-receipts/${receiptId}/post`,
    aeId: params.w.aeA,
    token: params.w.tokens.accountant,
    expectedVersion: 3,
    payload: { notes: "Batch B0 post" },
  });
  assert.equal(postRes.status, 200, `GRN post failed: ${JSON.stringify(postRes.json)}`);

  return { receiptId, documentNumber, lineIds };
}

describe("Batch B0 — Atomic FEFO item_batches Integration & STOCK_LOW Suite", () => {
  it("T1..T7: Full GRN->FEFO O2C->Expiry BLOCK/WARN/ALLOW->Non-Batch Compat->Transfer/Returns/Reversal/Adjustment->STOCK_LOW->151 FORCE RLS", async () => {
    const db = await createIsolatedDb("fefo");
    try {
      const migs = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(migs.length,  29);
      assert.equal(migs[20]?.filename, "0021_batch_b0_fefo_inventory_integrity.sql");

      const w = await seedWorld(db.adminExec);
      const app = createMizanBackendApp({
        tokenVerifier: w.verifier,
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
        clock: { nowUtcIso: () => "2026-03-15T10:00:00.000Z" },
      });

      // Seed Supplier & Customer
      const supRes = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/suppliers`,
        aeId: w.aeA,
        token: w.tokens.owner,
        payload: {
          code: "SUP-B0",
          display_name: "BioMed Pharma Supply",
          preferred_currency_code: "SAR",
        },
      });
      assert.equal(supRes.status, 201);
      const supplierId = String((supRes.json["data"] as Record<string, unknown>)["id"]);

      const custRes = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/customers`,
        aeId: w.aeA,
        token: w.tokens.owner,
        payload: {
          code: "CUST-B0",
          display_name: "Riyadh Central Clinic",
          party_role: "customer",
          credit_limit_minor: "50000000",
        },
      });
      assert.equal(custRes.status, 201);
      const customerId = String(custRes.json["resource_id"]);

      // =====================================================================
      // T1: GRN Multi-Lot & Auto-Lot Atomic Batch Creation + GL Reconciliation
      // =====================================================================
      const grn1 = await receiveAndPostGrn({
        app,
        w,
        supplierId,
        warehouseId: w.whMainId,
        receiptDate: "2026-03-02",
        lines: [
          {
            item_id: w.batchItemId,
            received_qty_scaled: "500",
            unit_cost_minor: "1000",
            lot_number: "LOT-LATE",
            production_date: "2026-01-01",
            expiry_date: "2026-09-30",
          },
          {
            item_id: w.batchItemId,
            received_qty_scaled: "300",
            unit_cost_minor: "2000",
            lot_number: "LOT-EARLY",
            production_date: "2026-01-05",
            expiry_date: "2026-04-01",
          },
        ],
      });

      // GRN2 omits lot_number -> auto-lot AUTO-<doc>-L1
      const grn2 = await receiveAndPostGrn({
        app,
        w,
        supplierId,
        warehouseId: w.whMainId,
        receiptDate: "2026-03-03",
        lines: [
          {
            item_id: w.batchItemId,
            received_qty_scaled: "200",
            unit_cost_minor: "1500",
          },
        ],
      });

      const expectedAutoLot = `AUTO-${grn2.documentNumber}-L1`;
      const batchesAfterT1 = await db.adminExec.query<{
        id: string;
        lot_number: string;
        quantity_on_hand_scaled: string;
        status: string;
        supplier_party_id: string | null;
        source_document_type: string | null;
      }>(
        `SELECT id, lot_number, quantity_on_hand_scaled::text, status, supplier_party_id, source_document_type
         FROM public.item_batches
         WHERE accounting_entity_id = $1 AND item_id = $2
         ORDER BY lot_number ASC`,
        [w.aeA, w.batchItemId]
      );
      assert.equal(batchesAfterT1.rows.length, 3);
      assert.deepEqual(
        batchesAfterT1.rows.map((r) => ({ lot: r.lot_number, qoh: r.quantity_on_hand_scaled, status: r.status })),
        [
          { lot: expectedAutoLot, qoh: "200", status: "ACTIVE" },
          { lot: "LOT-EARLY", qoh: "300", status: "ACTIVE" },
          { lot: "LOT-LATE", qoh: "500", status: "ACTIVE" },
        ]
      );
      assert.equal(batchesAfterT1.rows[1]!.supplier_party_id, supplierId);
      assert.equal(batchesAfterT1.rows[1]!.source_document_type, "GOODS_RECEIPT");

      // Check immutable item_batch_movements IN records
      const ibmT1 = await db.adminExec.query<{ document_type: string; movement_direction: string; quantity_scaled: string }>(
        `SELECT document_type, movement_direction, quantity_scaled::text
         FROM public.item_batch_movements WHERE accounting_entity_id = $1 ORDER BY created_at_utc, id`,
        [w.aeA]
      );
      assert.equal(ibmT1.rows.length, 3);
      assert.ok(ibmT1.rows.every((r) => r.document_type === "GOODS_RECEIPT" && r.movement_direction === "IN"));

      const reconT1 = await sendGet(app, `/api/v1/entities/${w.aeA}/reconciliation/subledger-to-gl?strict=true`, w.tokens.owner);
      assert.equal(reconT1.status, 200, `T1 Reconciliation failed: ${JSON.stringify(reconT1.json)}`);

      // =====================================================================
      // T2: O2C Sales Invoice Deterministic FEFO Split + FIFO COGS Intact
      // =====================================================================
      const inv1Res = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/sales-invoices`,
        aeId: w.aeA,
        token: w.tokens.accountant,
        payload: {
          party_id: customerId,
          fiscal_period_id: w.openPeriodId,
          site_id: w.siteA,
          issue_date: "2026-03-15",
          due_date: "2026-04-15",
          currency_code: "SAR",
          exchange_rate: "1.000000",
          lines: [
            {
              item_id: w.batchItemId,
              warehouse_id: w.whMainId,
              description: "Vaccine Vials FEFO Split",
              quantity_scaled: "400", // consumes LOT-EARLY (300, exp 2026-04-01) + LOT-LATE (100, exp 2026-09-30)
              unit_scale: 2,
              unit_price_minor: "5000",
              tax_category: "exempt",
            },
          ],
        },
      });
      assert.equal(inv1Res.status, 201);
      const inv1Id = String(inv1Res.json["resource_id"]);

      const val1Res = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/sales-invoices/${inv1Id}/validate`,
        aeId: w.aeA,
        token: w.tokens.accountant,
        expectedVersion: 1,
        payload: { confirm: true },
      });
      assert.equal(val1Res.status, 200);

      const post1Res = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/sales-invoices/${inv1Id}/post`,
        aeId: w.aeA,
        token: w.tokens.accountant,
        expectedVersion: 2,
        payload: { confirm_post: true },
      });
      assert.equal(post1Res.status, 200, `T2 post failed: ${JSON.stringify(post1Res.json)}`);
      const post1Data = post1Res.json["data"] as {
        lines: Array<Record<string, unknown>>;
      };
      const post1Effects = (post1Res.json["effects"] as Array<Record<string, unknown>> | undefined) ?? [];
      const fefoEffect = post1Effects.find((e) => e["type"] === "batch.fefo_consumed") as {
        slices: Array<{ lot_number: string; quantity_scaled: string }>;
      } | undefined;
      assert.ok(fefoEffect, "Expected batch.fefo_consumed effect");
      assert.deepEqual(
        fefoEffect.slices.map((s) => ({ lot: s.lot_number, qty: s.quantity_scaled })),
        [
          { lot: "LOT-EARLY", qty: "300" },
          { lot: "LOT-LATE", qty: "100" },
        ]
      );
      const inv1LineId = String(post1Data.lines[0]!["id"]);

      // Verify LOT-EARLY is DEPLETED (0) and LOT-LATE has 400
      const lotEarlyAfterT2 = await db.adminExec.query<{ status: string; quantity_on_hand_scaled: string }>(
        `SELECT status, quantity_on_hand_scaled::text FROM public.item_batches
         WHERE accounting_entity_id = $1 AND lot_number = 'LOT-EARLY'`,
        [w.aeA]
      );
      assert.equal(lotEarlyAfterT2.rows[0]?.status, "DEPLETED");
      assert.equal(lotEarlyAfterT2.rows[0]?.quantity_on_hand_scaled, "0");

      const reconT2 = await sendGet(app, `/api/v1/entities/${w.aeA}/reconciliation/subledger-to-gl?strict=true`, w.tokens.owner);
      assert.equal(reconT2.status, 200, `T2 Reconciliation failed: ${JSON.stringify(reconT2.json)}`);

      // =====================================================================
      // T3: Expiry Policy Enforcement — BLOCK (409 Atomic Zero-Mutation), WARN, ALLOW
      // =====================================================================
      await receiveAndPostGrn({
        app,
        w,
        supplierId,
        warehouseId: w.whMainId,
        receiptDate: "2026-03-04",
        lines: [
          {
            item_id: w.batchItemId,
            received_qty_scaled: "200",
            unit_cost_minor: "1200",
            lot_number: "LOT-EXPIRED",
            production_date: "2025-01-01",
            expiry_date: "2026-02-01",
          },
        ],
      });

      // Switch expiry_policy to BLOCK
      await db.adminExec.query(
        `UPDATE public.items SET expiry_policy = 'BLOCK' WHERE accounting_entity_id = $1 AND id = $2`,
        [w.aeA, w.batchItemId]
      );

      // Snapshot counts before blocked attempt (GL, batch movements, warehouse_stock, FIFO layers, and item_batches)
      const snapBeforeBlock = await db.adminExec.query<{
        je_cnt: number;
        ibm_cnt: number;
        ws_qty: string;
        layer_qty: string;
        batch_total: string;
        expired_batch_quantity: string | null;
      }>(
        `SELECT
           (SELECT count(*)::int FROM public.journal_entries WHERE accounting_entity_id = $1) AS je_cnt,
           (SELECT count(*)::int FROM public.item_batch_movements WHERE accounting_entity_id = $1) AS ibm_cnt,
           (SELECT COALESCE(SUM(on_hand_qty_scaled), 0)::text FROM public.warehouse_stock WHERE accounting_entity_id = $1 AND item_id = $2) AS ws_qty,
           (SELECT COALESCE(SUM(remaining_qty_scaled), 0)::text FROM public.inventory_fifo_layers WHERE accounting_entity_id = $1 AND item_id = $2) AS layer_qty,
           (SELECT COALESCE(SUM(quantity_on_hand_scaled), 0)::text FROM public.item_batches WHERE accounting_entity_id = $1 AND item_id = $2) AS batch_total,
           (SELECT quantity_on_hand_scaled::text
            FROM public.item_batches
            WHERE accounting_entity_id = $1 AND warehouse_id = $3 AND item_id = $2 AND lot_number = 'LOT-EXPIRED') AS expired_batch_quantity`,
        [w.aeA, w.batchItemId, w.whMainId]
      );
      assert.equal(snapBeforeBlock.rows[0]?.expired_batch_quantity, "200");

      const invExpRes = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/sales-invoices`,
        aeId: w.aeA,
        token: w.tokens.accountant,
        payload: {
          party_id: customerId,
          fiscal_period_id: w.openPeriodId,
          site_id: w.siteA,
          issue_date: "2026-03-15",
          due_date: "2026-04-15",
          currency_code: "SAR",
          exchange_rate: "1.000000",
          lines: [
            {
              item_id: w.batchItemId,
              warehouse_id: w.whMainId,
              lot_number: "LOT-EXPIRED",
              description: "Expired Vaccine Lot",
              quantity_scaled: "200",
              unit_scale: 2,
              unit_price_minor: "5000",
              tax_category: "exempt",
            },
          ],
        },
      });
      assert.equal(invExpRes.status, 201);
      const invExpId = String(invExpRes.json["resource_id"]);

      assert.equal(
        (
          await sendCommand({
            app,
            method: "POST",
            path: `/api/v1/entities/${w.aeA}/sales-invoices/${invExpId}/validate`,
            aeId: w.aeA,
            token: w.tokens.accountant,
            expectedVersion: 1,
            payload: { confirm: true },
          })
        ).status,
        200
      );

      const postBlockedRes = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/sales-invoices/${invExpId}/post`,
        aeId: w.aeA,
        token: w.tokens.accountant,
        expectedVersion: 2,
        payload: { confirm_post: true },
      });
      assert.equal(postBlockedRes.status, 409, `Expected 409 on BLOCK expiry: ${JSON.stringify(postBlockedRes.json)}`);
      const errObj = postBlockedRes.json["error"] as { code?: string; details?: Record<string, unknown> };
      assert.equal(errObj?.code, "STOCK_UNAVAILABLE");
      assert.equal(errObj?.details?.["conflict_reason"], "BATCH_EXPIRED_BLOCKED");
      assert.equal(errObj?.details?.["error_subcode"], "BATCH_EXPIRED_BLOCKED");

      // Verify ZERO mutations occurred across GL, FIFO layers, warehouse_stock, item_batches, or batch movements
      const snapAfterBlock = await db.adminExec.query<{
        je_cnt: number;
        ibm_cnt: number;
        ws_qty: string;
        layer_qty: string;
        batch_total: string;
        expired_batch_quantity: string | null;
      }>(
        `SELECT
           (SELECT count(*)::int FROM public.journal_entries WHERE accounting_entity_id = $1) AS je_cnt,
           (SELECT count(*)::int FROM public.item_batch_movements WHERE accounting_entity_id = $1) AS ibm_cnt,
           (SELECT COALESCE(SUM(on_hand_qty_scaled), 0)::text FROM public.warehouse_stock WHERE accounting_entity_id = $1 AND item_id = $2) AS ws_qty,
           (SELECT COALESCE(SUM(remaining_qty_scaled), 0)::text FROM public.inventory_fifo_layers WHERE accounting_entity_id = $1 AND item_id = $2) AS layer_qty,
           (SELECT COALESCE(SUM(quantity_on_hand_scaled), 0)::text FROM public.item_batches WHERE accounting_entity_id = $1 AND item_id = $2) AS batch_total,
           (SELECT quantity_on_hand_scaled::text
            FROM public.item_batches
            WHERE accounting_entity_id = $1 AND warehouse_id = $3 AND item_id = $2 AND lot_number = 'LOT-EXPIRED') AS expired_batch_quantity`,
        [w.aeA, w.batchItemId, w.whMainId]
      );
      assert.deepEqual(snapAfterBlock.rows[0], snapBeforeBlock.rows[0]);
      assert.equal(snapAfterBlock.rows[0]?.batch_total, snapBeforeBlock.rows[0]?.batch_total);
      assert.equal(snapAfterBlock.rows[0]?.expired_batch_quantity, "200");

      // Switch to WARN and post the same invoice -> succeeds + emits batch.expiry_warning
      await db.adminExec.query(
        `UPDATE public.items SET expiry_policy = 'WARN' WHERE accounting_entity_id = $1 AND id = $2`,
        [w.aeA, w.batchItemId]
      );
      const postWarnRes = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/sales-invoices/${invExpId}/post`,
        aeId: w.aeA,
        token: w.tokens.accountant,
        expectedVersion: 2,
        payload: { confirm_post: true },
      });
      assert.equal(postWarnRes.status, 200);
      const warnEffects = ((postWarnRes.json["effects"] as Array<Record<string, unknown>> | undefined)) ?? [];
      assert.ok(
        warnEffects.some((e) => e["type"] === "batch.expiry_warning" && e["lot_number"] === "LOT-EXPIRED"),
        `Expected batch.expiry_warning in effects: ${JSON.stringify(warnEffects)}`
      );

      // Receive second expired lot & switch to ALLOW -> succeeds with ZERO expiry_warning
      await receiveAndPostGrn({
        app,
        w,
        supplierId,
        warehouseId: w.whMainId,
        receiptDate: "2026-03-04",
        lines: [
          {
            item_id: w.batchItemId,
            received_qty_scaled: "100",
            unit_cost_minor: "1200",
            lot_number: "LOT-EXPIRED-ALLOW",
            production_date: "2025-01-01",
            expiry_date: "2026-02-10",
          },
        ],
      });
      await db.adminExec.query(
        `UPDATE public.items SET expiry_policy = 'ALLOW' WHERE accounting_entity_id = $1 AND id = $2`,
        [w.aeA, w.batchItemId]
      );
      const invAllowRes = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/sales-invoices`,
        aeId: w.aeA,
        token: w.tokens.accountant,
        payload: {
          party_id: customerId,
          fiscal_period_id: w.openPeriodId,
          site_id: w.siteA,
          issue_date: "2026-03-15",
          due_date: "2026-04-15",
          currency_code: "SAR",
          exchange_rate: "1.000000",
          lines: [
            {
              item_id: w.batchItemId,
              warehouse_id: w.whMainId,
              lot_number: "LOT-EXPIRED-ALLOW",
              description: "Allowed Expired Lot",
              quantity_scaled: "100",
              unit_scale: 2,
              unit_price_minor: "5000",
              tax_category: "exempt",
            },
          ],
        },
      });
      assert.equal(invAllowRes.status, 201);
      const invAllowId = String(invAllowRes.json["resource_id"]);
      assert.equal(
        (
          await sendCommand({
            app,
            method: "POST",
            path: `/api/v1/entities/${w.aeA}/sales-invoices/${invAllowId}/validate`,
            aeId: w.aeA,
            token: w.tokens.accountant,
            expectedVersion: 1,
            payload: { confirm: true },
          })
        ).status,
        200
      );
      const postAllowRes = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/sales-invoices/${invAllowId}/post`,
        aeId: w.aeA,
        token: w.tokens.accountant,
        expectedVersion: 2,
        payload: { confirm_post: true },
      });
      assert.equal(postAllowRes.status, 200);
      const allowEffects = ((postAllowRes.json["effects"] as Array<Record<string, unknown>> | undefined)) ?? [];
      assert.equal(
        allowEffects.some((e) => e["type"] === "batch.expiry_warning"),
        false,
        "ALLOW policy must NOT emit expiry warning"
      );

      // =====================================================================
      // T4: Backward Compatibility for Non-Batch Item & allow_negative_stock Warehouse
      // =====================================================================
      const adjPlainRes = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/adjustments`,
        aeId: w.aeA,
        token: w.tokens.accountant,
        payload: {
          warehouse_id: w.whMainId,
          fiscal_period_id: w.openPeriodId,
          site_id: w.siteA,
          adjustment_date: "2026-03-10",
          reason: "Opening non-batch stock",
          lines: [
            {
              item_id: w.plainItemId,
              quantity_delta_scaled: "500",
              unit_cost_minor: "400",
            },
          ],
        },
      });
      assert.equal(adjPlainRes.status, 201);

      const invPlainRes = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/sales-invoices`,
        aeId: w.aeA,
        token: w.tokens.accountant,
        payload: {
          party_id: customerId,
          fiscal_period_id: w.openPeriodId,
          site_id: w.siteA,
          issue_date: "2026-03-15",
          due_date: "2026-04-15",
          currency_code: "SAR",
          exchange_rate: "1.000000",
          lines: [
            {
              item_id: w.plainItemId,
              warehouse_id: w.whMainId,
              description: "Non-batch sale",
              quantity_scaled: "200",
              unit_scale: 2,
              unit_price_minor: "1000",
              tax_category: "exempt",
            },
            {
              item_id: w.plainItemId,
              warehouse_id: w.whNegId,
              description: "Non-batch negative warehouse sale",
              quantity_scaled: "100",
              unit_scale: 2,
              unit_price_minor: "1000",
              tax_category: "exempt",
            },
          ],
        },
      });
      assert.equal(invPlainRes.status, 201);
      const invPlainId = String(invPlainRes.json["resource_id"]);
      assert.equal(
        (
          await sendCommand({
            app,
            method: "POST",
            path: `/api/v1/entities/${w.aeA}/sales-invoices/${invPlainId}/validate`,
            aeId: w.aeA,
            token: w.tokens.accountant,
            expectedVersion: 1,
            payload: { confirm: true },
          })
        ).status,
        200
      );
      assert.equal(
        (
          await sendCommand({
            app,
            method: "POST",
            path: `/api/v1/entities/${w.aeA}/sales-invoices/${invPlainId}/post`,
            aeId: w.aeA,
            token: w.tokens.accountant,
            expectedVersion: 2,
            payload: { confirm_post: true },
          })
        ).status,
        200
      );

      const plainBatchCounts = await db.adminExec.query<{ b_cnt: number; m_cnt: number }>(
        `SELECT
           (SELECT count(*)::int FROM public.item_batches WHERE accounting_entity_id = $1 AND item_id = $2) AS b_cnt,
           (SELECT count(*)::int FROM public.item_batch_movements WHERE accounting_entity_id = $1 AND item_id = $2) AS m_cnt`,
        [w.aeA, w.plainItemId]
      );
      assert.equal(plainBatchCounts.rows[0]?.b_cnt, 0);
      assert.equal(plainBatchCounts.rows[0]?.m_cnt, 0);

      // =====================================================================
      // T5: Sales Return Lot Restoration, Multi-Warehouse Transfer, GRN Reversal,
      //     Purchase Return (Expired Allowed), Negative Adjustment & Global Invariant
      // =====================================================================

      // 5a. Sales Return of 150 units from inv1LineId -> reactivates LOT-EARLY (DEPLETED -> ACTIVE, QOH=150)
      const sretCreateRes = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/sales-returns`,
        aeId: w.aeA,
        token: w.tokens.accountant,
        payload: {
          sales_invoice_id: inv1Id,
          fiscal_period_id: w.openPeriodId,
          site_id: w.siteA,
          return_date: "2026-03-15",
          reason: "Customer over-order return",
          lines: [{ sales_invoice_line_id: inv1LineId, quantity_scaled: "150", warehouse_id: w.whMainId }],
        },
      });
      assert.equal(sretCreateRes.status, 201);
      const sretId = String(sretCreateRes.json["resource_id"]);
      const sretPostRes = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/sales-returns/${sretId}/post`,
        aeId: w.aeA,
        token: w.tokens.accountant,
        expectedVersion: 1,
        payload: { confirm_post: true },
      });
      assert.equal(sretPostRes.status, 200, `Sales Return post failed: ${JSON.stringify(sretPostRes.json)}`);

      const lotEarlyRestored = await db.adminExec.query<{ status: string; quantity_on_hand_scaled: string }>(
        `SELECT status, quantity_on_hand_scaled::text FROM public.item_batches
         WHERE accounting_entity_id = $1 AND warehouse_id = $2 AND lot_number = 'LOT-EARLY'`,
        [w.aeA, w.whMainId]
      );
      assert.equal(lotEarlyRestored.rows[0]?.status, "ACTIVE");
      assert.equal(lotEarlyRestored.rows[0]?.quantity_on_hand_scaled, "150");

      // 5b. Multi-Warehouse Transfer (200 units FEFO from WH-MAIN -> WH-BR: LOT-EARLY 150 + LOT-LATE 50)
      await db.adminExec.query(
        `UPDATE public.items SET expiry_policy = 'WARN' WHERE accounting_entity_id = $1 AND id = $2`,
        [w.aeA, w.batchItemId]
      );
      const trnCreateRes = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/transfers`,
        aeId: w.aeA,
        token: w.tokens.admin,
        payload: {
          from_warehouse_id: w.whMainId,
          to_warehouse_id: w.whBranchId,
          transfer_date: "2026-03-15",
          lines: [{ item_id: w.batchItemId, uom_id: w.uomId, requested_qty_scaled: "200" }],
        },
      });
      assert.equal(trnCreateRes.status, 201);
      const trnId = String(trnCreateRes.json["resource_id"]);
      const trnLineId = String(((trnCreateRes.json["data"] as Record<string, unknown>)["lines"] as Record<string, unknown>[])[0]!["id"]);

      assert.equal(
        (
          await sendCommand({
            app,
            method: "POST",
            path: `/api/v1/entities/${w.aeA}/transfers/${trnId}/approve`,
            aeId: w.aeA,
            token: w.tokens.admin,
            expectedVersion: 1,
            payload: { reserve_stock: true },
          })
        ).status,
        200
      );
      assert.equal(
        (
          await sendCommand({
            app,
            method: "POST",
            path: `/api/v1/entities/${w.aeA}/transfers/${trnId}/dispatch`,
            aeId: w.aeA,
            token: w.tokens.admin,
            expectedVersion: 2,
            payload: {},
          })
        ).status,
        200
      );

      // Partial receive 120, then remaining 80 into WH-BR
      const trnRec1 = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/transfers/${trnId}/receive`,
        aeId: w.aeA,
        token: w.tokens.admin,
        expectedVersion: 3,
        payload: {
          lines: [{ line_id: trnLineId, receive_qty_scaled: "120", discrepancy_qty_scaled: "0" }],
          close_transfer: false,
        },
      });
      assert.equal(trnRec1.status, 200);
      const trnRec2 = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/transfers/${trnId}/receive`,
        aeId: w.aeA,
        token: w.tokens.admin,
        expectedVersion: 4,
        payload: {
          lines: [{ line_id: trnLineId, receive_qty_scaled: "80", discrepancy_qty_scaled: "0" }],
          close_transfer: true,
        },
      });
      assert.equal(trnRec2.status, 200);

      const branchBatches = await db.adminExec.query<{
        lot_number: string;
        quantity_on_hand_scaled: string;
        expiry_date: unknown;
        supplier_party_id: string | null;
      }>(
        `SELECT lot_number, quantity_on_hand_scaled::text, expiry_date, supplier_party_id
         FROM public.item_batches
         WHERE accounting_entity_id = $1 AND warehouse_id = $2
         ORDER BY lot_number ASC`,
        [w.aeA, w.whBranchId]
      );
      assert.equal(branchBatches.rows.length, 2);
      assert.equal(branchBatches.rows[0]?.lot_number, "LOT-EARLY");
      assert.equal(branchBatches.rows[0]?.quantity_on_hand_scaled, "150");
      assert.equal(branchBatches.rows[0]?.supplier_party_id, supplierId);
      assert.equal(branchBatches.rows[1]?.lot_number, "LOT-LATE");
      assert.equal(branchBatches.rows[1]?.quantity_on_hand_scaled, "50");

      // 5c. GRN Reversal: succeeds on unconsumed GRN vs 409 BATCH_ALREADY_CONSUMED on consumed GRN1
      const grnRevFail = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/goods-receipts/${grn1.receiptId}/reverse`,
        aeId: w.aeA,
        token: w.tokens.accountant,
        payload: {
          fiscal_period_id: w.openPeriodId,
          reversal_date: "2026-03-15",
          reason: "Test consumed GRN reversal guard",
        },
      });
      assert.equal(grnRevFail.status, 409);

      const grnRevTarget = await receiveAndPostGrn({
        app,
        w,
        supplierId,
        warehouseId: w.whMainId,
        receiptDate: "2026-03-08",
        lines: [
          {
            item_id: w.batchItemId,
            received_qty_scaled: "100",
            unit_cost_minor: "1800",
            lot_number: "LOT-REV-CLEAN",
            production_date: "2026-02-01",
            expiry_date: "2027-02-01",
          },
        ],
      });
      const grnRevOk = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/goods-receipts/${grnRevTarget.receiptId}/reverse`,
        aeId: w.aeA,
        token: w.tokens.accountant,
        payload: {
          fiscal_period_id: w.openPeriodId,
          reversal_date: "2026-03-15",
          reason: "Wrong shipment reversal",
        },
      });
      assert.equal(grnRevOk.status, 201);
      const revCleanBatch = await db.adminExec.query<{ status: string; quantity_on_hand_scaled: string }>(
        `SELECT status, quantity_on_hand_scaled::text FROM public.item_batches
         WHERE accounting_entity_id = $1 AND lot_number = 'LOT-REV-CLEAN'`,
        [w.aeA]
      );
      assert.equal(revCleanBatch.rows[0]?.status, "DEPLETED");
      assert.equal(revCleanBatch.rows[0]?.quantity_on_hand_scaled, "0");

      // 5d. Purchase Return on Expired Batch under BLOCK policy (must SUCCEED!)
      const grnExpRet = await receiveAndPostGrn({
        app,
        w,
        supplierId,
        warehouseId: w.whMainId,
        receiptDate: "2026-03-09",
        lines: [
          {
            item_id: w.batchItemId,
            received_qty_scaled: "50",
            unit_cost_minor: "1100",
            lot_number: "LOT-EXP-SUP-RET",
            production_date: "2025-01-01",
            expiry_date: "2026-01-15",
          },
        ],
      });
      await db.adminExec.query(
        `UPDATE public.items SET expiry_policy = 'BLOCK' WHERE accounting_entity_id = $1 AND id = $2`,
        [w.aeA, w.batchItemId]
      );
      const pretCreate = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/purchase-returns`,
        aeId: w.aeA,
        token: w.tokens.accountant,
        payload: {
          party_link_id: supplierId,
          goods_receipt_id: grnExpRet.receiptId,
          fiscal_period_id: w.openPeriodId,
          site_id: w.siteA,
          return_date: "2026-03-15",
          currency_code: "SAR",
          goods_condition: "expired",
          reason: "Return expired batch to supplier",
          lines: [
            {
              goods_receipt_line_id: grnExpRet.lineIds[0]!,
              item_id: w.batchItemId,
              warehouse_id: w.whMainId,
              lot_number: "LOT-EXP-SUP-RET",
              quantity_scaled: "50",
              unit_scale: 2,
            },
          ],
        },
      });
      assert.equal(pretCreate.status, 201, `Purchase return create failed: ${JSON.stringify(pretCreate.json)}`);
      const pretId = String(pretCreate.json["resource_id"]);
      const pretPost = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/purchase-returns/${pretId}/post`,
        aeId: w.aeA,
        token: w.tokens.accountant,
        expectedVersion: 1,
        payload: {},
      });
      assert.equal(pretPost.status, 200, `Purchase return post failed: ${JSON.stringify(pretPost.json)}`);

      // 5e. Negative Stock Adjustment (-50 on LOT-LATE at WH-MAIN)
      const negAdjRes = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/adjustments`,
        aeId: w.aeA,
        token: w.tokens.accountant,
        payload: {
          warehouse_id: w.whMainId,
          fiscal_period_id: w.openPeriodId,
          site_id: w.siteA,
          adjustment_date: "2026-03-15",
          reason: "Damaged batch vial write-off",
          lines: [
            {
              item_id: w.batchItemId,
              quantity_delta_scaled: "-50",
              lot_number: "LOT-LATE",
              reason: "Broken vial",
            },
          ],
        },
      });
      assert.equal(negAdjRes.status, 201, `Negative adj failed: ${JSON.stringify(negAdjRes.json)}`);

      // Verify invariant: SUM(item_batches.quantity_on_hand_scaled) === SUM(warehouse_stock.on_hand_qty_scaled)
      const invCheck = await db.adminExec.query<{ batch_sum: string; ws_sum: string }>(
        `SELECT
           (SELECT COALESCE(SUM(quantity_on_hand_scaled), 0)::text FROM public.item_batches WHERE accounting_entity_id = $1 AND item_id = $2) AS batch_sum,
           (SELECT COALESCE(SUM(on_hand_qty_scaled), 0)::text FROM public.warehouse_stock WHERE accounting_entity_id = $1 AND item_id = $2) AS ws_sum`,
        [w.aeA, w.batchItemId]
      );
      assert.equal(invCheck.rows[0]?.batch_sum, invCheck.rows[0]?.ws_sum);
      assert.equal(invCheck.rows[0]?.batch_sum, "700");

      // Strict Subledger-to-GL Reconciliation must still have variance === 0!
      const reconFinal = await sendGet(app, `/api/v1/entities/${w.aeA}/reconciliation/subledger-to-gl?strict=true`, w.tokens.owner);
      assert.equal(reconFinal.status, 200, `Final Reconciliation failed: ${JSON.stringify(reconFinal.json)}`);

      // =====================================================================
      // T6: STOCK_LOW computed from warehouse_stock for non-batch item (0 item_batches rows)
      // =====================================================================
      const alertEvalRes = await app.request(`/api/v1/entities/${w.aeA}/notifications/evaluate-alerts`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${w.tokens.owner}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ as_of_date: "2026-03-15" }),
      });
      assert.equal(alertEvalRes.status, 200);
      const alertJson = (await alertEvalRes.json()) as {
        data: {
          alerts: Array<{ category: string; metadata?: Record<string, unknown> }>;
        };
      };
      const plainLowAlert = alertJson.data.alerts.find(
        (a) => a.category === "STOCK_LOW" && a.metadata?.["item_id"] === w.plainItemId
      );
      assert.ok(plainLowAlert, "Non-batch item below min_stock_scaled must trigger STOCK_LOW from warehouse_stock");
      assert.equal(plainLowAlert.metadata?.["total_stock_scaled"], "200");

      // =====================================================================
      // T7: 151 FORCE RLS, NOBYPASSRLS, Cross-Tenant Isolation & Append-Only Triggers
      // =====================================================================
      const rlsCountRes = await db.adminExec.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = true AND c.relforcerowsecurity = true`
      );
      assert.equal(rlsCountRes.rows[0]?.cnt, 151);

      for (const tbl of ["analytical_dimensions", "budgets"]) {
        const tblRls = await db.adminExec.query<{ ok: boolean }>(
          `SELECT (c.relrowsecurity AND c.relforcerowsecurity) AS ok
           FROM pg_class c
           JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relname = $1`,
          [tbl]
        );
        assert.equal(tblRls.rows[0]?.ok, true, `${tbl} must have ENABLE+FORCE RLS`);
      }

      // Cross-tenant RLS on item_batch_movements under mizan_app
      await withTenantAppTransaction(db.runner, w.aeB, async (tx) => {
        const leakRes = await tx.query<{ cnt: number }>(
          `SELECT count(*)::int AS cnt FROM public.item_batch_movements WHERE accounting_entity_id = $1`,
          [w.aeA]
        );
        assert.equal(leakRes.rows[0]?.cnt, 0, "Tenant B must see 0 rows of Tenant A item_batch_movements");
      });

      // Append-only triggers & privilege revocations under mizan_app (each in its own transaction)
      await assert.rejects(
        () =>
          withTenantAppTransaction(db.runner, w.aeA, async (tx) =>
            tx.query(`DELETE FROM public.item_batch_movements WHERE accounting_entity_id = $1`, [w.aeA])
          ),
        /permission denied|append-only/i
      );
      await assert.rejects(
        () =>
          withTenantAppTransaction(db.runner, w.aeA, async (tx) =>
            tx.query(`UPDATE public.item_batch_movements SET quantity_scaled = 1 WHERE accounting_entity_id = $1`, [w.aeA])
          ),
        /permission denied|append-only/i
      );
      await assert.rejects(
        () =>
          withTenantAppTransaction(db.runner, w.aeA, async (tx) =>
            tx.query(`DELETE FROM public.item_batches WHERE accounting_entity_id = $1`, [w.aeA])
          ),
        /permission denied/i
      );
    } finally {
      await db.close();
    }
  });

  it("PostgreSQL 2-Connection Concurrency: two concurrent posts & direct item_batches FOR UPDATE race serialize cleanly with 1x200 and 1x409", async (t) => {
    if (!canRunTwoConnectionPgTests()) {
      t.skip("Requires allowlisted local/CI PostgreSQL Pool via DATABASE_URL (skipped on PGlite).");
      return;
    }

    const db = await createIsolatedDb("conc", { prefix: "mizan_b0" });
    try {
      assert.equal(db.mode, "tcp-pg-pool");
      assert.ok(db.pool, "Expected active pg.Pool for 2-connection concurrency test");
      assert.ok((db.pool.options.max ?? 10) >= 2, "pg.Pool must allow at least 2 concurrent connections");

      const migs = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(migs.length,  29);
      assert.equal(migs[20]?.filename, "0021_batch_b0_fefo_inventory_integrity.sql");

      const w = await seedWorld(db.adminExec);

      // Synchronized 2-connection barrier: confirms two distinct PostgreSQL backend PIDs
      // hold active transactions simultaneously right before issuing inventory FOR UPDATE.
      let raceBarrierArmed = false;
      const arrivedPids = new Set<number>();
      let releaseBarrier!: () => void;
      const bothAtLock = new Promise<void>((res) => {
        releaseBarrier = res;
      });

      const instrumentedRunner: PgSessionRunner = {
        query<Row = Record<string, unknown>>(text: string, params?: readonly unknown[]) {
          return db.runner.query<Row>(text, params);
        },
        withTransaction<T>(fn: (client: SqlExecutor) => Promise<T>): Promise<T> {
          return db.runner.withTransaction(async (tx) => {
            let gated = false;
            const trackedTx: SqlExecutor = {
              async query<Row = Record<string, unknown>>(text: string, params?: readonly unknown[]) {
                if (
                  raceBarrierArmed &&
                  !gated &&
                  text.includes("FROM public.inventory_fifo_layers") &&
                  text.includes("FOR UPDATE")
                ) {
                  gated = true;
                  const pidRes = await tx.query<{ pid: number }>("SELECT pg_backend_pid()::int AS pid");
                  const pid = Number(pidRes.rows[0]?.pid ?? 0);
                  assert.ok(pid > 0, "Expected valid PostgreSQL backend PID");
                  arrivedPids.add(pid);
                  if (arrivedPids.size === 2) {
                    releaseBarrier();
                  } else {
                    await Promise.race([
                      bothAtLock,
                      new Promise<never>((_, rej) =>
                        setTimeout(
                          () => rej(new Error(`Timed out waiting for 2nd PostgreSQL backend PID (arrived=${arrivedPids.size})`)),
                          10_000
                        )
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
        clock: { nowUtcIso: () => "2026-03-15T10:00:00.000Z" },
      });

      // Seed supplier, customer, and TWO batches (LOT-CONC-01=100, LOT-CONC-02=100; total warehouse FIFO=200)
      // so the losing sales invoice passes inventory_fifo_layers and fails inside consumeBatchesFefoInTx
      // on LOT-CONC-01 FOR UPDATE, proving full transaction rollback of FIFO + stock movements.
      const supRes = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/suppliers`,
        aeId: w.aeA,
        token: w.tokens.owner,
        payload: {
          code: "SUP-CONC",
          display_name: "Concurrent Supply Co",
          preferred_currency_code: "SAR",
        },
      });
      assert.equal(supRes.status, 201);
      const supplierId = String((supRes.json["data"] as Record<string, unknown>)["id"]);

      const custRes = await sendCommand({
        app,
        method: "POST",
        path: `/api/v1/entities/${w.aeA}/customers`,
        aeId: w.aeA,
        token: w.tokens.owner,
        payload: {
          code: "CUST-CONC",
          display_name: "Concurrent Clinic",
          party_role: "customer",
          credit_limit_minor: "50000000",
        },
      });
      assert.equal(custRes.status, 201);
      const customerId = String(custRes.json["resource_id"]);

      await receiveAndPostGrn({
        app,
        w,
        supplierId,
        warehouseId: w.whMainId,
        receiptDate: "2026-03-05",
        lines: [
          {
            item_id: w.batchItemId,
            received_qty_scaled: "100",
            unit_cost_minor: "1500",
            lot_number: "LOT-CONC-01",
            production_date: "2026-02-01",
            expiry_date: "2026-10-01",
          },
          {
            item_id: w.batchItemId,
            received_qty_scaled: "100",
            unit_cost_minor: "1500",
            lot_number: "LOT-CONC-02",
            production_date: "2026-02-01",
            expiry_date: "2026-11-01",
          },
        ],
      });

      // Create and validate TWO competing sales invoices each targeting LOT-CONC-01 (qty=100)
      const createAndValidateInvoice = async (desc: string): Promise<string> => {
        const cr = await sendCommand({
          app,
          method: "POST",
          path: `/api/v1/entities/${w.aeA}/sales-invoices`,
          aeId: w.aeA,
          token: w.tokens.accountant,
          payload: {
            party_id: customerId,
            fiscal_period_id: w.openPeriodId,
            site_id: w.siteA,
            issue_date: "2026-03-15",
            due_date: "2026-04-15",
            currency_code: "SAR",
            exchange_rate: "1.000000",
            lines: [
              {
                item_id: w.batchItemId,
                warehouse_id: w.whMainId,
                lot_number: "LOT-CONC-01",
                description: desc,
                quantity_scaled: "100",
                unit_scale: 2,
                unit_price_minor: "5000",
                tax_category: "exempt",
              },
            ],
          },
        });
        assert.equal(cr.status, 201);
        const invId = String(cr.json["resource_id"]);
        const val = await sendCommand({
          app,
          method: "POST",
          path: `/api/v1/entities/${w.aeA}/sales-invoices/${invId}/validate`,
          aeId: w.aeA,
          token: w.tokens.accountant,
          expectedVersion: 1,
          payload: { confirm: true },
        });
        assert.equal(val.status, 200);
        return invId;
      };

      const invAId = await createAndValidateInvoice("Concurrent Race Invoice A");
      const invBId = await createAndValidateInvoice("Concurrent Race Invoice B");

      // Fire both POST /post requests concurrently over two independent pg.Pool connections
      raceBarrierArmed = true;
      const [postARes, postBRes] = await Promise.all([
        sendCommand({
          app,
          method: "POST",
          path: `/api/v1/entities/${w.aeA}/sales-invoices/${invAId}/post`,
          aeId: w.aeA,
          token: w.tokens.accountant,
          expectedVersion: 2,
          payload: { confirm_post: true },
        }),
        sendCommand({
          app,
          method: "POST",
          path: `/api/v1/entities/${w.aeA}/sales-invoices/${invBId}/post`,
          aeId: w.aeA,
          token: w.tokens.accountant,
          expectedVersion: 2,
          payload: { confirm_post: true },
        }),
      ]);
      raceBarrierArmed = false;

      // Verify true 2-connection overlap via distinct PostgreSQL backend PIDs
      assert.equal(arrivedPids.size, 2, "Expected 2 distinct PostgreSQL backend PIDs to overlap before FOR UPDATE");

      // Exactly one succeeds (200) and one fails cleanly with 409 Conflict inside consumeBatchesFefoInTx
      const results = [
        { id: invAId, res: postARes },
        { id: invBId, res: postBRes },
      ];
      const winners = results.filter((r) => r.res.status === 200);
      const losers = results.filter((r) => r.res.status === 409);
      assert.equal(winners.length, 1, `Expected 1x200 winner, got statuses=${results.map((r) => r.res.status).join(",")}`);
      assert.equal(losers.length, 1, `Expected 1x409 loser, got statuses=${results.map((r) => r.res.status).join(",")}`);
      const winnerId = winners[0]!.id;
      const loserId = losers[0]!.id;

      // Check zero negative batch balances, LOT-CONC-01 depleted (0), LOT-CONC-02 untouched (100 ACTIVE)
      const batchesRes = await db.adminExec.query<{
        lot_number: string;
        status: string;
        quantity_on_hand_scaled: string;
      }>(
        `SELECT lot_number, status, quantity_on_hand_scaled::text
         FROM public.item_batches
         WHERE accounting_entity_id = $1 AND item_id = $2
         ORDER BY lot_number ASC`,
        [w.aeA, w.batchItemId]
      );
      assert.equal(batchesRes.rows.length, 2);
      assert.deepEqual(batchesRes.rows[0], {
        lot_number: "LOT-CONC-01",
        status: "DEPLETED",
        quantity_on_hand_scaled: "0",
      });
      assert.deepEqual(batchesRes.rows[1], {
        lot_number: "LOT-CONC-02",
        status: "ACTIVE",
        quantity_on_hand_scaled: "100",
      });

      // Total OUT batch movements = exactly 1 movement of 100 (<= available 100, zero double consumption)
      const outMovesRes = await db.adminExec.query<{
        document_id: string | null;
        quantity_scaled: string;
      }>(
        `SELECT document_id, quantity_scaled::text
         FROM public.item_batch_movements
         WHERE accounting_entity_id = $1 AND item_id = $2 AND movement_direction = 'OUT'`,
        [w.aeA, w.batchItemId]
      );
      assert.equal(outMovesRes.rows.length, 1);
      assert.equal(outMovesRes.rows[0]?.document_id, winnerId);
      assert.equal(outMovesRes.rows[0]?.quantity_scaled, "100");

      // Zero batch movements, zero stock movements, and zero GL journal entries for the failed invoice
      const winnerInvRow = await db.adminExec.query<{
        status: string;
        journal_entry_id: string | null;
      }>(
        `SELECT status, journal_entry_id
         FROM public.sales_invoices
         WHERE accounting_entity_id = $1 AND id = $2`,
        [w.aeA, winnerId]
      );
      assert.equal(winnerInvRow.rows[0]?.status, "posted");
      assert.ok(winnerInvRow.rows[0]?.journal_entry_id, "Winning invoice must reference posted journal_entry_id");

      const loserInvRow = await db.adminExec.query<{
        document_number: string;
        status: string;
        journal_entry_id: string | null;
      }>(
        `SELECT document_number, status, journal_entry_id
         FROM public.sales_invoices
         WHERE accounting_entity_id = $1 AND id = $2`,
        [w.aeA, loserId]
      );
      assert.equal(loserInvRow.rows[0]?.status, "draft");
      assert.equal(loserInvRow.rows[0]?.journal_entry_id, null);
      const loserDocNum = loserInvRow.rows[0]!.document_number;

      const loserMutations = await db.adminExec.query<{
        loser_ibm_cnt: number;
        loser_sm_cnt: number;
        loser_je_cnt: number;
        total_je_cnt: number;
        total_issue_sm_cnt: number;
      }>(
        `SELECT
           (SELECT count(*)::int FROM public.item_batch_movements WHERE accounting_entity_id = $1 AND document_id = $2) AS loser_ibm_cnt,
           (SELECT count(*)::int FROM public.stock_movements WHERE accounting_entity_id = $1 AND document_number = $3) AS loser_sm_cnt,
           (SELECT count(*)::int FROM public.journal_entries WHERE accounting_entity_id = $1 AND description LIKE '%' || $3 || '%') AS loser_je_cnt,
           (SELECT count(*)::int FROM public.journal_entries WHERE accounting_entity_id = $1) AS total_je_cnt,
           (SELECT count(*)::int FROM public.stock_movements WHERE accounting_entity_id = $1 AND movement_type = 'issue') AS total_issue_sm_cnt`,
        [w.aeA, loserId, loserDocNum]
      );
      assert.deepEqual(loserMutations.rows[0], {
        loser_ibm_cnt: 0,
        loser_sm_cnt: 0,
        loser_je_cnt: 0,
        total_je_cnt: 2, // 1 GRN JE + 1 winning Sales Invoice JE
        total_issue_sm_cnt: 1,
      });

      // Global invariant after Part 1: SUM(item_batches) === SUM(warehouse_stock) === FIFO remaining === 100 (LOT-CONC-02)
      const invSums = await db.adminExec.query<{
        batch_sum: string;
        ws_sum: string;
        fifo_rem: string;
      }>(
        `SELECT
           (SELECT COALESCE(SUM(quantity_on_hand_scaled), 0)::text FROM public.item_batches WHERE accounting_entity_id = $1 AND item_id = $2) AS batch_sum,
           (SELECT COALESCE(SUM(on_hand_qty_scaled), 0)::text FROM public.warehouse_stock WHERE accounting_entity_id = $1 AND item_id = $2) AS ws_sum,
           (SELECT COALESCE(SUM(remaining_qty_scaled), 0)::text FROM public.inventory_fifo_layers WHERE accounting_entity_id = $1 AND item_id = $2) AS fifo_rem`,
        [w.aeA, w.batchItemId]
      );
      assert.deepEqual(invSums.rows[0], {
        batch_sum: "100",
        ws_sum: "100",
        fifo_rem: "100",
      });

      // Strict subledger-to-GL reconciliation & v_reconciliation_inventory variance === 0
      const reconConc = await sendGet(app, `/api/v1/entities/${w.aeA}/reconciliation/subledger-to-gl?strict=true`, w.tokens.owner);
      assert.equal(reconConc.status, 200, `Concurrent reconciliation failed: ${JSON.stringify(reconConc.json)}`);
      await withTenantAppTransaction(db.runner, w.aeA, async (tx) => {
        const invRecon = await tx.query<{ variance_minor: string }>(
          `SELECT variance_minor::text FROM public.v_reconciliation_inventory WHERE accounting_entity_id = $1`,
          [w.aeA]
        );
        assert.equal(invRecon.rows[0]?.variance_minor, "0");
      });

      // Part 2: Direct 2-connection barrier right before `FROM public.item_batches ... FOR UPDATE`
      // proving PostgreSQL row-level locking on item_batches serializes overlapping transactions.
      const batchArrivedPids = new Set<number>();
      let releaseBatchBarrier!: () => void;
      const bothAtBatchLock = new Promise<void>((res) => {
        releaseBatchBarrier = res;
      });
      const batchLockRunner: PgSessionRunner = {
        query<Row = Record<string, unknown>>(text: string, params?: readonly unknown[]) {
          return db.runner.query<Row>(text, params);
        },
        withTransaction<T>(fn: (client: SqlExecutor) => Promise<T>): Promise<T> {
          return db.runner.withTransaction(async (tx) => {
            let gated = false;
            const trackedTx: SqlExecutor = {
              async query<Row = Record<string, unknown>>(text: string, params?: readonly unknown[]) {
                if (
                  !gated &&
                  text.includes("FROM public.item_batches") &&
                  text.includes("FOR UPDATE")
                ) {
                  gated = true;
                  const pidRes = await tx.query<{ pid: number }>("SELECT pg_backend_pid()::int AS pid");
                  const pid = Number(pidRes.rows[0]?.pid ?? 0);
                  assert.ok(pid > 0, "Expected valid PostgreSQL backend PID for item_batches lock");
                  batchArrivedPids.add(pid);
                  if (batchArrivedPids.size === 2) {
                    releaseBatchBarrier();
                  } else {
                    await Promise.race([
                      bothAtBatchLock,
                      new Promise<never>((_, rej) =>
                        setTimeout(
                          () => rej(new Error(`Timed out waiting for 2nd PID at item_batches FOR UPDATE (arrived=${batchArrivedPids.size})`)),
                          10_000
                        )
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

      const runDirectBatchConsume = () =>
        withTenantAppTransaction(batchLockRunner, w.aeA, (tx) =>
          consumeBatchesFefoInTx(tx, {
            aeId: w.aeA,
            itemId: w.batchItemId,
            warehouseId: w.whMainId,
            quantityScaled: 100n,
            unitScale: 2,
            asOfDate: "2026-03-15",
            expiryPolicy: "BLOCK",
            enforceExpiryBlock: true,
            preferredLotNumber: "LOT-CONC-02",
            documentType: "SALES_INVOICE",
            documentId: randomUUID(),
            actorUserId: w.ownerId,
            nowUtcIso: "2026-03-15T10:05:00.000Z",
          })
        );

      const batchRaceOutcomes = await Promise.allSettled([
        runDirectBatchConsume(),
        runDirectBatchConsume(),
      ]);
      assert.equal(batchArrivedPids.size, 2, "Expected 2 distinct PIDs to overlap at item_batches FOR UPDATE");
      const batchSuccesses = batchRaceOutcomes.filter((o) => o.status === "fulfilled");
      const batchFailures = batchRaceOutcomes.filter((o): o is PromiseRejectedResult => o.status === "rejected");
      assert.equal(batchSuccesses.length, 1, "Expected exactly 1 winner on item_batches FOR UPDATE");
      assert.equal(batchFailures.length, 1, "Expected exactly 1 loser on item_batches FOR UPDATE");
      assert.ok(batchFailures[0]!.reason instanceof MizanApiError);
      assert.equal((batchFailures[0]!.reason as MizanApiError).httpStatus, 409);

      const lot2After = await db.adminExec.query<{ status: string; quantity_on_hand_scaled: string }>(
        `SELECT status, quantity_on_hand_scaled::text
         FROM public.item_batches
         WHERE accounting_entity_id = $1 AND item_id = $2 AND lot_number = 'LOT-CONC-02'`,
        [w.aeA, w.batchItemId]
      );
      assert.deepEqual(lot2After.rows[0], {
        status: "DEPLETED",
        quantity_on_hand_scaled: "0",
      });
    } finally {
      await db.close();
    }
  });
});
