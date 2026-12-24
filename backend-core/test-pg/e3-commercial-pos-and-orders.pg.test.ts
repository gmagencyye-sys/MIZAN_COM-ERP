import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { computeCanonicalRequestHash } from "../src/contracts/canonical-hash.js";
import { DEFAULT_MIGRATIONS_DIR, runForwardOnlyMigrations } from "../src/db/pg-migrator.js";
import { createPgMembershipStore, createPgPersistencePort } from "../src/db/pg-repository.js";
import { createMizanBackendApp } from "../src/http/app.js";
import type { TokenVerifier, VerifiedTokenClaims } from "../src/security/trusted-context.js";
import { createIsolatedDb as createSharedIsolatedDb } from "./isolated-db.js";

const createIsolatedDb = (label: string) =>
  createSharedIsolatedDb("e3", label, { ensureRolesOnPglite: true, poolMax: 8 });

function createMapTokenVerifier(claimsMap: Record<string, VerifiedTokenClaims>): TokenVerifier {
  return {
    async verifyBearerToken(token: string) {
      const hit = claimsMap[token];
      if (!hit) throw new Error("UNKNOWN_TEST_TOKEN");
      return hit;
    },
  };
}

async function signedPost(
  app: ReturnType<typeof createMizanBackendApp>,
  token: string,
  aeId: string,
  subPath: string,
  payload: unknown,
  idemKey = `idem-${randomUUID()}`
) {
  const path = `/api/v1/entities/${aeId}${subPath}`;
  const { requestHash } = computeCanonicalRequestHash({
    method: "POST",
    path,
    accountingEntityId: aeId,
    payload,
  });
  return app.request(path, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "Idempotency-Key": idemKey,
      "X-Request-Hash": requestHash,
    },
    body: JSON.stringify({
      command_id: randomUUID(),
      execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
      schema_version: 1,
      payload,
    }),
  });
}

describe("Wave E3 — Commercial, Orders, POS, Delivery, Recurring & Purchase Orders (PostgreSQL RLS)", () => {
  it("verifies M07, M08, M09, M11, M13, M14, M24 price_tiers, cross-tenant RLS, idempotency, and audit logs", async () => {
    const db = await createIsolatedDb("e3-closure");
    try {
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);

      const ownerA = randomUUID();
      const ownerB = randomUUID();
      const wsA = randomUUID();
      const wsB = randomUUID();
      const aeA = randomUUID();
      const aeB = randomUUID();
      const leA = randomUUID();
      const leB = randomUUID();
      const siteA = randomUUID();
      const siteB = randomUUID();

      const partyIdA = randomUUID();
      const partyIdentityA = randomUUID();
      const uomIdA = randomUUID();
      const itemIdA = randomUUID();
      const whIdA = randomUUID();
      const cashAcctA = randomUUID();
      const glArA = randomUUID();
      const glCashA = randomUUID();
      const glTaxOutA = randomUUID();
      const glSalesA = randomUUID();
      const glCogsA = randomUUID();
      const glInventoryA = randomUUID();

      // Match the canonical current schema used by the passing O2C/P2P PostgreSQL fixtures.
      await db.adminExec.query(
        `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status) VALUES
         ($1, 'uid-e3-a', 'ownera', 'Owner A', 'ownera@mizan.test', 'active'),
         ($2, 'uid-e3-b', 'ownerb', 'Owner B', 'ownerb@mizan.test', 'active')`,
        [ownerA, ownerB]
      );
      await db.adminExec.query(
        `INSERT INTO public.workspaces (
           id, workspace_type, display_name,
           created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
         ) VALUES
           ($1, 'organization', 'WS E3 A', $3, 'Owner A', $3, 'Owner A'),
           ($2, 'organization', 'WS E3 B', $4, 'Owner B', $4, 'Owner B')`,
        [wsA, wsB, ownerA, ownerB]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entities (
           id, workspace_id, entity_type, display_name, setup_state, base_currency_code, entity_timezone,
           created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
         ) VALUES
           ($1, $3, 'business', 'Entity E3 A', 'configured', 'SAR', 'UTC', $5, 'Owner A', $5, 'Owner A'),
           ($2, $4, 'business', 'Entity E3 B', 'configured', 'SAR', 'UTC', $6, 'Owner B', $6, 'Owner B')`,
        [aeA, aeB, wsA, wsB, ownerA, ownerB]
      );
      await db.adminExec.query(
        `INSERT INTO public.legal_entities (id, workspace_id, legal_name, country_code)
         VALUES ($1, $3, 'Legal E3 A LLC', 'SA'), ($2, $4, 'Legal E3 B LLC', 'SA')`,
        [leA, leB, wsA, wsB]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entity_legal_entity_links (accounting_entity_id, legal_entity_id)
         VALUES ($1, $2), ($3, $4)`,
        [aeA, leA, aeB, leB]
      );
      await db.adminExec.query(
        `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, is_main, is_active)
         VALUES ($1, $3, 'E3-A', 'E3 Site A', true, true), ($2, $4, 'E3-B', 'E3 Site B', true, true)`,
        [siteA, siteB, aeA, aeB]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entity_memberships (accounting_entity_id, principal_id, role_code, status)
         VALUES ($1, $3, 'owner', 'active'), ($2, $4, 'owner', 'active')`,
        [aeA, aeB, ownerA, ownerB]
      );
      await db.adminExec.query(
        `INSERT INTO public.currencies (accounting_entity_id, code, name, symbol, minor_unit_scale, display_scale, is_base)
         VALUES ($1, 'SAR', 'Saudi Riyal', 'ر.س', 2, 2, true),
                ($2, 'SAR', 'Saudi Riyal', 'ر.س', 2, 2, true)`,
        [aeA, aeB]
      );

      // Financial controls needed by party links and inventory items.
      await db.adminExec.query(
        `INSERT INTO public.ledger_accounts (
           id, accounting_entity_id, code, name, account_class, normal_side, currency_code, is_postable, is_active
         ) VALUES
           ($1, $7, '1100', 'E3 Accounts Receivable', 'asset', 'debit', 'SAR', true, true),
           ($2, $7, '1010', 'E3 Cash Drawer', 'asset', 'debit', 'SAR', true, true),
           ($3, $7, '4100', 'E3 Sales Revenue', 'revenue', 'credit', 'SAR', true, true),
           ($4, $7, '5100', 'E3 Cost of Goods Sold', 'expense', 'debit', 'SAR', true, true),
           ($5, $7, '1300', 'E3 Inventory Control', 'asset', 'debit', 'SAR', true, true),
           ($6, $7, '2200', 'E3 VAT Output Payable', 'liability', 'credit', 'SAR', true, true)`,
        [glArA, glCashA, glSalesA, glCogsA, glInventoryA, glTaxOutA, aeA]
      );
      await db.adminExec.query(
        `INSERT INTO public.posting_maps (id, accounting_entity_id, mapping_key, account_id, is_active, updated_by_user_id)
         VALUES ($1, $2, 'tax_output', $3, true, $4)`,
        [randomUUID(), aeA, glTaxOutA, ownerA]
      );

      await db.adminExec.query(
        `INSERT INTO public.workspace_party_identities (id, workspace_id, display_name)
         VALUES ($1, $2, 'Customer E3 A')`,
        [partyIdentityA, wsA]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entity_party_links (
           id, accounting_entity_id, workspace_party_id, party_kind, code,
           credit_limit_minor, currency_code, control_account_id, is_active
         ) VALUES ($1, $2, $3, 'both', 'CUST-E3-A', 100000, 'SAR', $4, true)`,
        [partyIdA, aeA, partyIdentityA, glArA]
      );
      await db.adminExec.query(
        `INSERT INTO public.units_of_measure (id, accounting_entity_id, code, name, unit_scale)
         VALUES ($1, $2, 'PCS', 'Pieces', 2)`,
        [uomIdA, aeA]
      );
      await db.adminExec.query(
        `INSERT INTO public.items (
           id, accounting_entity_id, sku, name, uom_id, valuation_method,
           inventory_account_id, cogs_account_id, revenue_account_id, is_active
         ) VALUES ($1, $2, 'ITM-E3', 'Widget E3', $3, 'wavg', $4, $5, $6, true)`,
        [itemIdA, aeA, uomIdA, glInventoryA, glCogsA, glSalesA]
      );
      await db.adminExec.query(
        `INSERT INTO public.warehouses (
           id, accounting_entity_id, site_id, code, name, status,
           created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
         ) VALUES ($1, $2, $3, 'WH-E3', 'E3 Main Warehouse', 'active', $4, 'Owner A', $4, 'Owner A')`,
        [whIdA, aeA, siteA, ownerA]
      );
      await db.adminExec.query(
        `INSERT INTO public.stock_movements (
           id, accounting_entity_id, document_number, item_id, warehouse_id, movement_type,
           quantity_scaled, unit_scale, unit_cost_minor, total_cost_minor, journal_entry_id,
           created_by_user_id, created_by_name
         ) VALUES ($1, $2, 'OPEN-E3-01', $3, $4, 'receipt', 1000, 2, 500, 5000, NULL, $5, 'Owner A')`,
        [randomUUID(), aeA, itemIdA, whIdA, ownerA]
      );
      await db.adminExec.query(
        `INSERT INTO public.cash_accounts (id, accounting_entity_id, code, name, currency_code, ledger_account_id, is_active)
         VALUES ($1, $2, 'CSH-POS', 'POS Cash', 'SAR', $3, true)`,
        [cashAcctA, aeA, glCashA]
      );
      await db.adminExec.query(
        `INSERT INTO public.journals (
           id, accounting_entity_id, code, name, journal_type, is_active,
           created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
         ) VALUES ($1, $2, 'SAL', 'POS & Sales Journal', 'sales', true, $3, 'Owner A', $3, 'Owner A')`,
        [randomUUID(), aeA, ownerA]
      );
      await db.adminExec.query(
        `INSERT INTO public.fiscal_periods (id, accounting_entity_id, code, name, start_date, end_date, status)
         VALUES ($1, $2, 'FY2026', 'FY 2026', '2026-01-01', '2026-12-31', 'open')`,
        [randomUUID(), aeA]
      );

      const app = createMizanBackendApp({
        tokenVerifier: createMapTokenVerifier({
          "tok-e3-owner-a": { firebaseUid: "uid-e3-a", email: "ownera@mizan.test", signInProvider: "password" },
          "tok-e3-owner-b": { firebaseUid: "uid-e3-b", email: "ownerb@mizan.test", signInProvider: "password" },
        }),
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
      });

      // M07 Quotations + Convert to M08 Sales Order + M24 Price Tiers
      const qRes = await signedPost(app, "tok-e3-owner-a", aeA, "/quotations", {
        party_link_id: partyIdA,
        issue_date: "2026-04-01",
        valid_until: "2026-04-30",
        currency_code: "SAR",
        grand_total_minor: "15000",
      });
      assert.equal(qRes.status, 201);
      const qId = ((await qRes.json()) as any).resource_id as string;

      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/quotations/${qId}/transition`, { target_status: "sent" })).status, 200);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/quotations/${qId}/transition`, { target_status: "accepted" })).status, 200);

      const convRes = await signedPost(app, "tok-e3-owner-a", aeA, `/quotations/${qId}/convert-to-order`, { order_date: "2026-04-05" });
      assert.equal(convRes.status, 201);
      const soId = ((await convRes.json()) as any).resource_id as string;
      // Duplicate conversion rejected
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/quotations/${qId}/convert-to-order`, { order_date: "2026-04-05" })).status, 409);

      // M24 Price Tiers
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, "/price-tiers", {
        item_id: itemIdA, tier_code: "WHOLESALE", currency_code: "SAR", min_qty_scaled: "100", unit_price_minor: "1000",
      })).status, 201);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, "/price-tiers", {
        item_id: itemIdA, tier_code: "WHOLESALE", currency_code: "SAR", min_qty_scaled: "500", unit_price_minor: "850",
      })).status, 201);
      const resolveRes = await app.request(
        `/api/v1/entities/${aeA}/price-tiers/resolve?item_id=${itemIdA}&currency_code=SAR&qty_scaled=600&tier_code=WHOLESALE`,
        { headers: { Authorization: "Bearer tok-e3-owner-a" } }
      );
      assert.equal(resolveRes.status, 200);
      assert.equal(((await resolveRes.json()) as any).data.tier.unit_price_minor, "850");

      // M11 Sales Delivery (atomic stock issue + WAVG cost + negative stock guard)
      const delRes = await signedPost(app, "tok-e3-owner-a", aeA, "/sales-deliveries", {
        sales_order_id: soId, warehouse_id: whIdA, item_id: itemIdA, qty_scaled: "200", movement_date: "2026-04-06", mark_fulfilled: true,
      });
      assert.equal(delRes.status, 201);
      const delMovId = ((await delRes.json()) as any).data.movement_id as string;
      const delMovRes = await db.adminExec.query<{ unit_cost_minor: string; total_cost_minor: string }>(
        `SELECT unit_cost_minor::text AS unit_cost_minor, total_cost_minor::text AS total_cost_minor
         FROM public.stock_movements WHERE accounting_entity_id = $1 AND id = $2`,
        [aeA, delMovId]
      );
      assert.equal(delMovRes.rows[0]?.unit_cost_minor, "500");
      assert.equal(delMovRes.rows[0]?.total_cost_minor, "-1000");

      // M09 POS Session -> Checkout (idempotent) -> Close Variance = 0
      const posOpen = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/sessions", {
        cash_account_id: cashAcctA, currency_code: "SAR", opening_float_minor: "50000",
      });
      assert.equal(posOpen.status, 201);
      const posSessionId = ((await posOpen.json()) as any).resource_id as string;

      const chkEmpty = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionId,
        party_link_id: partyIdA,
        currency_code: "SAR",
        subtotal_minor: "10000",
        tax_total_minor: "1500",
        grand_total_minor: "11500",
        lines: [],
      });
      assert.equal(chkEmpty.status, 422);

      const chkMismatch = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionId,
        party_link_id: partyIdA,
        currency_code: "SAR",
        subtotal_minor: "9999",
        tax_total_minor: "1500",
        grand_total_minor: "11499",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, qty_scaled: "100", unit_price_minor: "10000" }],
      });
      assert.equal(chkMismatch.status, 422);

      const chkFxMismatch = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionId,
        party_link_id: partyIdA,
        currency_code: "USD",
        subtotal_minor: "10000",
        tax_total_minor: "1500",
        grand_total_minor: "11500",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, qty_scaled: "100", unit_price_minor: "10000" }],
      });
      assert.equal(chkFxMismatch.status, 422);

      // Oversell / negative-stock guard (available = 800 scaled; request 900 -> 409)
      const chkOversell = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionId,
        party_link_id: partyIdA,
        currency_code: "SAR",
        subtotal_minor: "90000",
        tax_total_minor: "0",
        grand_total_minor: "90000",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, qty_scaled: "900", unit_price_minor: "10000" }],
      });
      assert.equal(chkOversell.status, 409);

      const checkoutIdem = `pos-chk-${randomUUID()}`;
      const chk1 = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionId,
        party_link_id: partyIdA,
        currency_code: "SAR",
        subtotal_minor: "10000",
        tax_total_minor: "1500",
        grand_total_minor: "11500",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, qty_scaled: "100", unit_price_minor: "10000" }],
      }, checkoutIdem);
      assert.equal(chk1.status, 201);
      const chk1Json = (await chk1.json()) as any;
      assert.ok(chk1Json.data.journal_entry_id, "POS checkout must post a balanced GL journal entry");
      const jeBalanceRes = await db.adminExec.query<{ net: string }>(
        `SELECT COALESCE(SUM(amount_minor), 0)::text AS net FROM public.postings WHERE accounting_entity_id = $1 AND journal_entry_id = $2`,
        [aeA, chk1Json.data.journal_entry_id]
      );
      assert.equal(jeBalanceRes.rows[0]?.net, "0");
      const postingsRes = await db.adminExec.query<{ account_id: string; amount_minor: string }>(
        `SELECT account_id, amount_minor::text AS amount_minor FROM public.postings WHERE accounting_entity_id = $1 AND journal_entry_id = $2`,
        [aeA, chk1Json.data.journal_entry_id]
      );
      const byAcct = new Map(postingsRes.rows.map((r) => [r.account_id, r.amount_minor]));
      assert.equal(byAcct.get(glCashA), "11500");
      assert.equal(byAcct.get(glSalesA), "-10000");
      assert.equal(byAcct.get(glTaxOutA), "-1500");
      assert.equal(byAcct.get(glCogsA), "500");
      assert.equal(byAcct.get(glInventoryA), "-500");
      const posMovRes = await db.adminExec.query<{ unit_cost_minor: string; total_cost_minor: string }>(
        `SELECT unit_cost_minor::text AS unit_cost_minor, total_cost_minor::text AS total_cost_minor
         FROM public.stock_movements WHERE accounting_entity_id = $1 AND journal_entry_id = $2`,
        [aeA, chk1Json.data.journal_entry_id]
      );
      assert.equal(posMovRes.rows[0]?.unit_cost_minor, "500");
      assert.equal(posMovRes.rows[0]?.total_cost_minor, "-500");
      const chkReplay = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionId,
        party_link_id: partyIdA,
        currency_code: "SAR",
        subtotal_minor: "10000",
        tax_total_minor: "1500",
        grand_total_minor: "11500",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, qty_scaled: "100", unit_price_minor: "10000" }],
      }, checkoutIdem);
      assert.equal(chkReplay.status, 200);

      const closeRes = await signedPost(app, "tok-e3-owner-a", aeA, `/pos/sessions/${posSessionId}/close`, {
        closing_counted_minor: "61500",
      });
      assert.equal(closeRes.status, 200);
      assert.equal(((await closeRes.json()) as any).data.variance_minor, "0");

      // M13 Recurring Template & Installment Schedule (with overpayment guard)
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, "/recurring-templates", {
        template_code: "REC-01", document_kind: "sales_invoice", cadence: "monthly", next_run_date: "2026-05-01", currency_code: "SAR", amount_minor: "10000",
      })).status, 201);
      const instRes = await signedPost(app, "tok-e3-owner-a", aeA, "/installment-schedules", {
        source_table: "sales_orders", source_id: soId, installment_no: 1, due_date: "2026-05-01", currency_code: "SAR", amount_due_minor: "10000",
      });
      assert.equal(instRes.status, 201);
      const schedId = ((await instRes.json()) as any).resource_id as string;
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/installment-schedules/${schedId}/pay`, { amount_paid_minor: "4000" })).status, 200);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/installment-schedules/${schedId}/pay`, { amount_paid_minor: "7000" })).status, 409);
      const paidFull = await signedPost(app, "tok-e3-owner-a", aeA, `/installment-schedules/${schedId}/pay`, { amount_paid_minor: "6000" });
      assert.equal(paidFull.status, 200);
      assert.equal(((await paidFull.json()) as any).data.status, "paid");

      // M14 Purchase Order lifecycle
      const poRes = await signedPost(app, "tok-e3-owner-a", aeA, "/purchase-orders", {
        party_link_id: partyIdA, order_date: "2026-04-02", currency_code: "SAR", grand_total_minor: "25000",
      });
      assert.equal(poRes.status, 201);
      const poId = ((await poRes.json()) as any).resource_id as string;
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/purchase-orders/${poId}/transition`, { target_status: "approved" })).status, 200);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/purchase-orders/${poId}/transition`, { target_status: "received" })).status, 200);

      // Tenant B RLS isolation check
      for (const path of ["/quotations", "/sales-orders", "/purchase-orders", "/pos/sessions", "/recurring-templates", "/price-tiers"]) {
        const bRes = await app.request(`/api/v1/entities/${aeB}${path}`, { headers: { Authorization: "Bearer tok-e3-owner-b" } });
        assert.equal(bRes.status, 200);
        assert.equal(((await bRes.json()) as any).data.items.length, 0, `Tenant B must see 0 items on ${path}`);
      }

      // Concurrent identical Idempotency-Key race & hash mismatch 409 guard
      const concKey = `conc-qt-${randomUUID()}`;
      const concPayload = {
        party_link_id: partyIdA,
        issue_date: "2026-04-01",
        valid_until: "2026-04-30",
        currency_code: "SAR",
        grand_total_minor: "12000",
      };
      const [c1, c2] = await Promise.all([
        signedPost(app, "tok-e3-owner-a", aeA, "/quotations", concPayload, concKey),
        signedPost(app, "tok-e3-owner-a", aeA, "/quotations", concPayload, concKey),
      ]);
      const c1Body = await c1.text();
      const c2Body = await c2.text();
      const sortedStatuses = [c1.status, c2.status].sort((a, b) => a - b);
      assert.deepEqual(sortedStatuses, [200, 201], `Expected [200, 201], got ${c1.status}=${c1Body}, ${c2.status}=${c2Body}`);
      const c1Json = JSON.parse(c1Body) as { resource_id?: string };
      const c2Json = JSON.parse(c2Body) as { resource_id?: string };
      assert.ok(c1Json.resource_id, `First concurrent response must return resource_id: ${c1Body}`);
      assert.equal(c2Json.resource_id, c1Json.resource_id, "Both requests must resolve to the same server-generated quotation id");
      const quotationId = c1Json.resource_id;
      const concCnt = await db.adminExec.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM public.quotations WHERE accounting_entity_id = $1 AND id = $2`,
        [aeA, quotationId]
      );
      assert.equal(concCnt.rows[0]?.cnt, "1");
      const concAuditCnt = await db.adminExec.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM public.audit_logs WHERE accounting_entity_id = $1 AND action = 'quotation.create' AND entity_id = $2`,
        [aeA, quotationId]
      );
      assert.equal(concAuditCnt.rows[0]?.cnt, "1");
      const hashConflict = await signedPost(app, "tok-e3-owner-a", aeA, "/quotations", {
        ...concPayload,
        grand_total_minor: "13000",
      }, concKey);
      assert.equal(hashConflict.status, 409);

      // Concurrent same-item POS stock issue race (700 available; two 400 requests -> exactly one 201 and one 409)
      const posOpen2 = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/sessions", {
        cash_account_id: cashAcctA, currency_code: "SAR", opening_float_minor: "0",
      });
      assert.equal(posOpen2.status, 201);
      const posSessionId2 = ((await posOpen2.json()) as any).resource_id as string;
      const racePayload = {
        pos_session_id: posSessionId2,
        party_link_id: partyIdA,
        currency_code: "SAR",
        subtotal_minor: "40000",
        tax_total_minor: "0",
        grand_total_minor: "40000",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, qty_scaled: "400", unit_price_minor: "10000" }],
      };
      const [s1, s2] = await Promise.all([
        signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", racePayload),
        signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", racePayload),
      ]);
      const raceStatuses = [s1.status, s2.status].sort((a, b) => a - b);
      assert.deepEqual(raceStatuses, [201, 409], `Expected [201, 409] for concurrent oversell race, got ${s1.status}, ${s2.status}`);
      const remStock = await db.adminExec.query<{ qty: string }>(
        `SELECT COALESCE(SUM(quantity_scaled), 0)::text AS qty FROM public.stock_movements WHERE accounting_entity_id = $1 AND item_id = $2 AND warehouse_id = $3`,
        [aeA, itemIdA, whIdA]
      );
      assert.equal(remStock.rows[0]?.qty, "300");
    } finally {
      await db.close();
    }
  });
});
