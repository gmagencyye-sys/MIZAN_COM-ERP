import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { computeCanonicalRequestHash } from "../src/contracts/canonical-hash.js";
import { DEFAULT_MIGRATIONS_DIR, runForwardOnlyMigrations } from "../src/db/pg-migrator.js";
import { createPgMembershipStore, createPgPersistencePort, withTenantAppTransaction } from "../src/db/pg-repository.js";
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

async function signedVersionedCommand(params: {
  app: ReturnType<typeof createMizanBackendApp>;
  method: "POST" | "PATCH";
  path: string;
  aeId: string;
  token: string;
  payload: unknown;
  expectedVersion: number;
  idemKey?: string;
}) {
  const { requestHash } = computeCanonicalRequestHash({
    method: params.method, path: params.path, accountingEntityId: params.aeId,
    payload: params.payload, expectedVersion: params.expectedVersion,
  });
  return params.app.request(params.path, {
    method: params.method,
    headers: { Authorization: `Bearer ${params.token}`, "Content-Type": "application/json", "Idempotency-Key": params.idemKey ?? `idem-${randomUUID()}`, "X-Request-Hash": requestHash },
    body: JSON.stringify({ command_id: randomUUID(), execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL", schema_version: 1, expected_version: params.expectedVersion, payload: params.payload }),
  });
}

describe("Wave E3 — Commercial, Orders, POS, Delivery, Recurring & Purchase Orders (PostgreSQL RLS)", () => {
  it("verifies M07, M08, M09, M11, M13, M14, M24 price_tiers, cross-tenant RLS, idempotency, and audit logs", async () => {
    const db = await createIsolatedDb("e3-closure");
    try {
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);

      const ownerA = randomUUID();
      const ownerB = randomUUID();
      const adminA = randomUUID();
      const operatorA = randomUUID();
      const viewerA = randomUUID();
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
      const partyIdB = randomUUID();
      const partyIdentityB = randomUUID();
      const partyIdTenantB = randomUUID();
      const partyIdentityTenantB = randomUUID();
      const uomIdA = randomUUID();
      const itemIdA = randomUUID();
      const itemFifoIdA = randomUUID();
      const whIdA = randomUUID();
      const whNegNoCostA = randomUUID();
      const cashAcctA = randomUUID();
      const taxVatId = randomUUID();
      const taxInclId = randomUUID();
      const taxExemptId = randomUUID();
      const taxUnclassifiedId = randomUUID();
      const glArA = randomUUID();
      const glArB = randomUUID();
      const glCashA = randomUUID();
      const glTaxOutA = randomUUID();
      const glSalesA = randomUUID();
      const glCogsA = randomUUID();
      const glInventoryA = randomUUID();

      // Match the canonical current schema used by the passing O2C/P2P PostgreSQL fixtures.
      await db.adminExec.query(
        `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status) VALUES
         ($1, 'uid-e3-a', 'ownera', 'Owner A', 'ownera@mizan.test', 'active'),
         ($2, 'uid-e3-b', 'ownerb', 'Owner B', 'ownerb@mizan.test', 'active'),
         ($3, 'uid-e3-op-a', 'operatora', 'Operator A', 'operatora@mizan.test', 'active'),
         ($4, 'uid-e3-view-a', 'viewera', 'Viewer A', 'viewera@mizan.test', 'active'),
         ($5, 'uid-e3-admin-a', 'admina', 'Admin A', 'admina@mizan.test', 'active')`,
        [ownerA, ownerB, operatorA, viewerA, adminA]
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
           ($1, $3, 'business', 'Entity E3 A', 'configured', 'SAR', 'UTC', $4, 'Owner A', $4, 'Owner A'),
           ($2, $3, 'business', 'Entity E3 B', 'configured', 'SAR', 'UTC', $5, 'Owner B', $5, 'Owner B')`,
        [aeA, aeB, wsA, ownerA, ownerB]
      );
      await db.adminExec.query(
        `INSERT INTO public.legal_entities (id, workspace_id, legal_name, country_code)
         VALUES ($1, $3, 'Legal E3 A LLC', 'SA'), ($2, $3, 'Legal E3 B LLC', 'SA')`,
        [leA, leB, wsA]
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
         VALUES
           ($1, $3, 'owner', 'active'),
           ($2, $4, 'owner', 'active'),
           ($1, $5, 'operator', 'active'),
           ($1, $6, 'viewer', 'active'),
           ($1, $7, 'admin', 'active')`,
        [aeA, aeB, ownerA, ownerB, operatorA, viewerA, adminA]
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
        `INSERT INTO public.ledger_accounts (
           id, accounting_entity_id, code, name, account_class, normal_side, currency_code, is_postable, is_active
         ) VALUES ($1, $2, '1100', 'E3 Entity B Accounts Receivable', 'asset', 'debit', 'SAR', true, true)`,
        [glArB, aeB]
      );
      await db.adminExec.query(
        `INSERT INTO public.posting_maps (id, accounting_entity_id, mapping_key, account_id, is_active, updated_by_user_id)
         VALUES
           ($1, $2, 'tax_output', $3, true, $4),
           ($5, $2, 'ar_control', $6, true, $4),
           ($7, $2, 'sales_revenue', $8, true, $4),
           ($9, $2, 'cash_control', $10, true, $4)`,
        [randomUUID(), aeA, glTaxOutA, ownerA, randomUUID(), glArA, randomUUID(), glSalesA, randomUUID(), glCashA]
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
        `INSERT INTO public.workspace_party_identities (id, workspace_id, display_name)
         VALUES ($1, $2, 'Customer E3 B')`,
        [partyIdentityB, wsA]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entity_party_links (
           id, accounting_entity_id, workspace_party_id, party_kind, code,
           credit_limit_minor, currency_code, control_account_id, is_active
         ) VALUES ($1, $2, $3, 'both', 'CUST-E3-B', 100000, 'SAR', $4, true)`,
        [partyIdB, aeA, partyIdentityB, glArA]
      );
      await db.adminExec.query(
        `INSERT INTO public.workspace_party_identities (id, workspace_id, display_name)
         VALUES ($1, $2, 'Customer owned by Entity E3 B in the same workspace')`,
        [partyIdentityTenantB, wsA]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entity_party_links (
           id, accounting_entity_id, workspace_party_id, party_kind, code,
           credit_limit_minor, currency_code, control_account_id, is_active
         ) VALUES ($1, $2, $3, 'both', 'CUST-E3-TENANT-B', 100000, 'SAR', $4, true)`,
        [partyIdTenantB, aeB, partyIdentityTenantB, glArB]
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
      const fiscalPeriodIdA = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.fiscal_periods (id, accounting_entity_id, code, name, start_date, end_date, status)
         VALUES ($1, $2, 'FY2026', 'FY 2026', '2026-01-01', '2026-12-31', 'open')`,
        [fiscalPeriodIdA, aeA]
      );
      await db.adminExec.query(
        `INSERT INTO public.items (
           id, accounting_entity_id, sku, name, uom_id, valuation_method,
           inventory_account_id, cogs_account_id, revenue_account_id, is_active
         ) VALUES ($1, $2, 'ITM-E3-FIFO', 'FIFO Widget E3', $3, 'fifo', $4, $5, $6, true)`,
        [itemFifoIdA, aeA, uomIdA, glInventoryA, glCogsA, glSalesA]
      );
      await db.adminExec.query(
        `INSERT INTO public.warehouses (
           id, accounting_entity_id, site_id, code, name, status, allow_negative_stock,
           created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
         ) VALUES ($1, $2, $3, 'WH-E3-NEG', 'E3 Negative Allowed No Cost', 'active', true, $4, 'Owner A', $4, 'Owner A')`,
        [whNegNoCostA, aeA, siteA, ownerA]
      );
      const fifoMov1Id = randomUUID();
      const fifoMov2Id = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.stock_movements (
           id, accounting_entity_id, document_number, item_id, warehouse_id, movement_type,
           quantity_scaled, unit_scale, unit_cost_minor, total_cost_minor, journal_entry_id,
           created_by_user_id, created_by_name
         ) VALUES
           ($1, $2, 'OPEN-E3-FIFO-01', $3, $4, 'receipt', 200, 2, 400, 800, NULL, $5, 'Owner A'),
           ($6, $2, 'OPEN-E3-FIFO-02', $3, $4, 'receipt', 200, 2, 600, 1200, NULL, $5, 'Owner A')`,
        [fifoMov1Id, aeA, itemFifoIdA, whIdA, ownerA, fifoMov2Id]
      );
      await db.adminExec.query(
        `INSERT INTO public.inventory_fifo_layers (
           id, accounting_entity_id, warehouse_id, item_id, source_movement_id,
           received_at_utc, initial_qty_scaled, remaining_qty_scaled, unit_scale, unit_cost_minor
         ) VALUES
           ($1, $2, $3, $4, $5, '2026-04-01T10:00:00Z', 200, 200, 2, 400),
           ($6, $2, $3, $4, $7, '2026-04-01T11:00:00Z', 200, 200, 2, 600)`,
        [randomUUID(), aeA, whIdA, itemFifoIdA, fifoMov1Id, randomUUID(), fifoMov2Id]
      );
      await db.adminExec.query(
        `INSERT INTO public.tax_rates (
           id, accounting_entity_id, code, name, rate_bps, country_code, is_zatca_applicable,
           is_active, tax_category, calculation_mode, created_by_user_id
         ) VALUES
           ($1, $5, 'VAT15', 'VAT 15% Exclusive', 1500, 'SA', true, true, 'standard', 'exclusive', $6),
           ($2, $5, 'VAT15_INCL', 'VAT 15% Inclusive', 1500, 'SA', true, true, 'standard', 'inclusive', $6),
           ($3, $5, 'EXEMPT', 'VAT Exempt', 0, 'SA', false, true, 'exempt', 'exclusive', $6),
           ($4, $5, 'UNCLASS', 'Unclassified Rate', 0, 'SA', false, true, NULL, NULL, $6)`,
        [taxVatId, taxInclId, taxExemptId, taxUnclassifiedId, aeA, ownerA]
      );

      const app = createMizanBackendApp({
        tokenVerifier: createMapTokenVerifier({
          "tok-e3-owner-a": { firebaseUid: "uid-e3-a", email: "ownera@mizan.test", signInProvider: "password" },
          "tok-e3-owner-b": { firebaseUid: "uid-e3-b", email: "ownerb@mizan.test", signInProvider: "password" },
          "tok-e3-operator-a": { firebaseUid: "uid-e3-op-a", email: "operatora@mizan.test", signInProvider: "password" },
          "tok-e3-viewer-a": { firebaseUid: "uid-e3-view-a", email: "viewera@mizan.test", signInProvider: "password" },
          "tok-e3-admin-a": { firebaseUid: "uid-e3-admin-a", email: "admina@mizan.test", signInProvider: "password" },
        }),
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
      });

      // M07 Quotations + Convert to M08 Sales Order + M24 Price Tiers
      const emptyQuotation = await signedPost(app, "tok-e3-owner-a", aeA, "/quotations", {
        party_link_id: partyIdA,
        issue_date: "2026-04-01",
        valid_until: "2026-04-30",
        currency_code: "SAR",
        grand_total_minor: "15000",
      });
      assert.equal(emptyQuotation.status, 422, "A quotation without line snapshots must be rejected.");

      const qWithLineRes = await signedPost(app, "tok-e3-owner-a", aeA, "/quotations", {
        party_link_id: partyIdA,
        issue_date: "2026-04-01",
        valid_until: "2026-04-30",
        currency_code: "SAR",
        grand_total_minor: "11500",
        lines: [{
          item_id: itemIdA,
          warehouse_id: whIdA,
          qty_scaled: "100",
          unit_price_minor: "10000",
          tax_rate_id: taxVatId,
        }],
      });
      assert.equal(qWithLineRes.status, 201);
      const qWithLine = (await qWithLineRes.json()) as any;
      const qWithLineId = qWithLine.resource_id as string;
      assert.equal(qWithLine.data.revision_no, 1);
      assert.equal(qWithLine.data.lines.length, 1);
      assert.equal(qWithLine.data.lines[0].tax_minor, "1500");
      const quoteLineId = qWithLine.data.lines[0].id as string;
      const tenantBQuotes = await app.request(
        `/api/v1/entities/${aeB}/quotations`,
        { headers: { Authorization: "Bearer tok-e3-owner-b" } }
      );
      assert.equal(tenantBQuotes.status, 200);
      assert.equal(((await tenantBQuotes.json()) as any).data.items.some((item: any) => item.id === qWithLineId), false,
        "Tenant B must not observe Tenant A quotations under FORCE RLS.");

      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/quotations/${qWithLineId}/transition`, { target_status: "sent" })).status, 200);
      await assert.rejects(
        () => db.adminExec.query(
          "UPDATE public.quotation_lines SET unit_price_minor = 1 WHERE accounting_entity_id = $1 AND id = $2",
          [aeA, quoteLineId]
        ),
        /QUOTATION_LINES_FROZEN_AFTER_SENT/
      );
      await assert.rejects(
        () => db.adminExec.query(
          "UPDATE public.quotations SET grand_total_minor = 1 WHERE accounting_entity_id = $1 AND id = $2",
          [aeA, qWithLineId]
        ),
        /QUOTATION_DOCUMENT_IMMUTABLE/
      );
      const qRevisionRes = await signedPost(app, "tok-e3-owner-a", aeA, `/quotations/${qWithLineId}/revisions`, {
        issue_date: "2026-04-02",
        valid_until: "2026-05-01",
        currency_code: "SAR",
        grand_total_minor: "13800",
        lines: [{
          item_id: itemIdA,
          warehouse_id: whIdA,
          qty_scaled: "100",
          unit_price_minor: "12000",
          tax_rate_id: taxVatId,
        }],
      });
      assert.equal(qRevisionRes.status, 201);
      const qRevisionJson = (await qRevisionRes.json()) as any;
      assert.equal(qRevisionJson.data.revision_no, 2);
      assert.equal(qRevisionJson.data.lines.length, 1);
      const quoteLineId2 = qRevisionJson.data.lines[0].id as string;
      const revisionHistory = await db.adminExec.query<{ revision_no: number; status: string }>(
        `SELECT revision_no, status FROM public.quotation_revisions
         WHERE accounting_entity_id = $1 AND quotation_id = $2 ORDER BY revision_no`,
        [aeA, qWithLineId]
      );
      assert.deepEqual(revisionHistory.rows, [
        { revision_no: 1, status: "superseded" },
        { revision_no: 2, status: "draft" },
      ]);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/quotations/${qWithLineId}/transition`, { target_status: "sent" })).status, 200);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/quotations/${qWithLineId}/transition`, { target_status: "accepted" })).status, 200);
      const convertedQuote = await signedPost(app, "tok-e3-owner-a", aeA, `/quotations/${qWithLineId}/convert-to-order`, { order_date: "2026-04-05" });
      assert.equal(convertedQuote.status, 201);
      const convertedQuoteJson = (await convertedQuote.json()) as any;
      assert.equal(convertedQuoteJson.data.lines.length, 1);
      const transferredQuoteLine = await db.adminExec.query<{
        source_quotation_line_id: string;
        unit_price_minor: string;
        tax_minor: string;
        line_total_minor: string;
      }>(
        `SELECT source_quotation_line_id, unit_price_minor::text, tax_minor::text, line_total_minor::text
         FROM public.sales_order_lines
         WHERE accounting_entity_id = $1 AND sales_order_id = $2`,
        [aeA, convertedQuoteJson.resource_id]
      );
      assert.equal(transferredQuoteLine.rows.length, 1);
      assert.equal(transferredQuoteLine.rows[0]?.source_quotation_line_id, quoteLineId2);
      assert.equal(transferredQuoteLine.rows[0]?.unit_price_minor, "12000");
      assert.equal(transferredQuoteLine.rows[0]?.tax_minor, "1800");
      assert.equal(transferredQuoteLine.rows[0]?.line_total_minor, "13800");
      const repeatedConversion = await signedPost(app, "tok-e3-owner-a", aeA, `/quotations/${qWithLineId}/convert-to-order`, { order_date: "2026-04-05" });
      assert.equal(repeatedConversion.status, 200);
      assert.equal(((await repeatedConversion.json()) as any).resource_id, convertedQuoteJson.resource_id,
        "A second conversion request must reuse the existing order without duplicating lines.");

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

      // P2 Currency Hardening: reject unconfigured currency on Price Tiers & CRM Opportunities
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, "/price-tiers", {
        item_id: itemIdA, tier_code: "BAD_CUR", currency_code: "EUR", min_qty_scaled: "100", unit_price_minor: "1000",
      })).status, 422);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, "/crm/opportunities", {
        title: "Bad Currency Opp", currency_code: "EUR", expected_value_minor: "5000",
      })).status, 422);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, "/crm/opportunities", {
        title: "Valid SAR Opp", currency_code: "SAR", expected_value_minor: "5000",
      })).status, 201);

      // M46: canonical CRM read permissions deny the viewer despite legacy party read grants.
      const viewerCrmLeads = await app.request(
        `/api/v1/entities/${aeA}/crm/leads`,
        { headers: { Authorization: "Bearer tok-e3-viewer-a" } }
      );
      assert.equal(viewerCrmLeads.status, 403);
      const viewerCrmOpportunities = await app.request(
        `/api/v1/entities/${aeA}/crm/opportunities`,
        { headers: { Authorization: "Bearer tok-e3-viewer-a" } }
      );
      assert.equal(viewerCrmOpportunities.status, 403);

      // M46 full CRM lifecycle: owner/admin writes only, optimistic versions, atomic conversion, won/lost close, no invoice/GL.
      const crmInvoicesBefore = await db.adminExec.query<{ cnt: string }>("SELECT COUNT(*)::text AS cnt FROM public.sales_invoices WHERE accounting_entity_id=$1", [aeA]);
      const crmJournalsBefore = await db.adminExec.query<{ cnt: string }>("SELECT COUNT(*)::text AS cnt FROM public.journal_entries WHERE accounting_entity_id=$1", [aeA]);
      const operatorLeadCreate = await signedPost(app, "tok-e3-operator-a", aeA, "/crm/leads", { contact_name: "Operator blocked lead" });
      assert.equal(operatorLeadCreate.status, 403, "CRM lead creation is restricted to owner/admin.");
      const leadPayload = { contact_name: "M46 lifecycle lead", organization_name: "Mizan Prospect" };
      const leadCreate = await signedPost(app, "tok-e3-owner-a", aeA, "/crm/leads", leadPayload, "m46-lead-create-1");
      assert.equal(leadCreate.status, 201);
      const leadJson = (await leadCreate.json()) as any;
      const leadId = leadJson.resource_id as string;
      const leadReplay = await signedPost(app, "tok-e3-owner-a", aeA, "/crm/leads", leadPayload, "m46-lead-create-1");
      assert.equal(leadReplay.status, 200);
      assert.equal(((await leadReplay.json()) as any).resource_id, leadId);

      const leadUpdatePath = `/api/v1/entities/${aeA}/crm/leads/${leadId}`;
      const leadUpdatePayload = { contact_name: "M46 Qualified Lead", stage: "qualified" };
      const leadUpdate = await signedVersionedCommand({ app, method: "PATCH", path: leadUpdatePath, aeId: aeA, token: "tok-e3-owner-a", payload: leadUpdatePayload, expectedVersion: 1 });
      assert.equal(leadUpdate.status, 200);
      assert.equal(((await leadUpdate.json()) as any).data.stage, "qualified");
      const reloadedLeadListResponse = await app.request(`/api/v1/entities/${aeA}/crm/leads`, {
        headers: { Authorization: "Bearer tok-e3-owner-a" },
      });
      assert.equal(reloadedLeadListResponse.status, 200);
      const reloadedLeadItems = ((await reloadedLeadListResponse.json()) as any).data.items as Array<{ id: string; version: number }>;
      assert.equal(reloadedLeadItems.find((item) => item.id === leadId)?.version, 2,
        "Reloaded CRM lead list must return the incremented version before conversion.");
      const operatorLeadUpdate = await signedVersionedCommand({ app, method: "PATCH", path: leadUpdatePath, aeId: aeA, token: "tok-e3-operator-a", payload: { contact_name: "Forbidden update" }, expectedVersion: 2 });
      assert.equal(operatorLeadUpdate.status, 403);

      const convertPath = `/api/v1/entities/${aeA}/crm/leads/${leadId}/convert`;
      const convertPayload = {
        existing_party_link_id: partyIdA,
        opportunity: { title: "M46 converted opportunity", currency_code: "SAR", expected_value_minor: "50000", probability_bps: 3500 },
      };
      const converted = await signedVersionedCommand({ app, method: "POST", path: convertPath, aeId: aeA, token: "tok-e3-owner-a", payload: convertPayload, expectedVersion: 2 });
      assert.equal(converted.status, 200);
      const convertedJson = (await converted.json()) as any;
      assert.equal(convertedJson.data.party_link_id, partyIdA);
      assert.equal(convertedJson.data.lead.stage, "converted");
      const convertedOpportunityId = convertedJson.data.opportunity.id as string;
      const repeatedConvert = await signedVersionedCommand({ app, method: "POST", path: convertPath, aeId: aeA, token: "tok-e3-owner-a", payload: convertPayload, expectedVersion: 3 });
      assert.equal(repeatedConvert.status, 409, "CRM conversion is atomic and may occur only once.");

      const opportunityPath = `/api/v1/entities/${aeA}/crm/opportunities/${convertedOpportunityId}`;
      const opportunityUpdate = await signedVersionedCommand({ app, method: "PATCH", path: opportunityPath, aeId: aeA, token: "tok-e3-owner-a", payload: { title: "Updated M46 opportunity", stage: "negotiation", probability_bps: 6500 }, expectedVersion: 1 });
      assert.equal(opportunityUpdate.status, 200);
      assert.equal(((await opportunityUpdate.json()) as any).data.stage, "negotiation");
      const reloadedOpportunityListResponse = await app.request(`/api/v1/entities/${aeA}/crm/opportunities`, {
        headers: { Authorization: "Bearer tok-e3-owner-a" },
      });
      assert.equal(reloadedOpportunityListResponse.status, 200);
      const reloadedOpportunityItems = ((await reloadedOpportunityListResponse.json()) as any).data.items as Array<{ id: string; version: number }>;
      assert.equal(reloadedOpportunityItems.find((item) => item.id === convertedOpportunityId)?.version, 2,
        "Reloaded CRM opportunity list must return the incremented version.");
      const closePath = `${opportunityPath}/close`;
      const closePayload = { target_stage: "won" };
      const closed = await signedVersionedCommand({ app, method: "POST", path: closePath, aeId: aeA, token: "tok-e3-owner-a", payload: closePayload, expectedVersion: 2 });
      assert.equal(closed.status, 200);
      assert.equal(((await closed.json()) as any).data.stage, "won");
      const repeatedClose = await signedVersionedCommand({ app, method: "POST", path: closePath, aeId: aeA, token: "tok-e3-owner-a", payload: closePayload, expectedVersion: 3 });
      assert.equal(repeatedClose.status, 409, "Closed CRM opportunities cannot be closed or modified again.");

      const newPartyLead = await signedPost(app, "tok-e3-admin-a", aeA, "/crm/leads", { contact_name: "New Party Conversion", organization_name: "New Entity" });
      assert.equal(newPartyLead.status, 201, "Admin is permitted to create CRM leads.");
      const newPartyLeadId = ((await newPartyLead.json()) as any).resource_id as string;
      const newPartyConvertPath = `/api/v1/entities/${aeA}/crm/leads/${newPartyLeadId}/convert`;
      const newPartyPayload = { new_party: { display_name: "M46 Converted Customer" } };
      await db.adminExec.query("DELETE FROM public.posting_maps WHERE accounting_entity_id=$1 AND mapping_key='ar_control'", [aeA]);
      const noArControlMap = await signedVersionedCommand({ app, method: "POST", path: newPartyConvertPath, aeId: aeA, token: "tok-e3-admin-a", payload: newPartyPayload, expectedVersion: 1, idemKey: "m46-new-party-no-ar-map" });
      assert.equal(noArControlMap.status, 409, "New-party conversion must fail closed without an active AR control mapping.");
      const unchangedLead = await db.adminExec.query<{ stage: string; version: string }>(
        "SELECT stage,version::text AS version FROM public.crm_leads WHERE accounting_entity_id=$1 AND id=$2",
        [aeA,newPartyLeadId]
      );
      assert.equal(unchangedLead.rows[0]?.stage, "new");
      assert.equal(unchangedLead.rows[0]?.version, "1");
      await db.adminExec.query(
        `INSERT INTO public.posting_maps(id,accounting_entity_id,mapping_key,account_id,is_active,updated_by_user_id)
         VALUES($1,$2,'ar_control',$3,true,$4) ON CONFLICT DO NOTHING`,
        [randomUUID(), aeA, glArA, ownerA]
      );
      const newPartyConvert = await signedVersionedCommand({ app, method: "POST", path: newPartyConvertPath, aeId: aeA, token: "tok-e3-admin-a", payload: newPartyPayload, expectedVersion: 1, idemKey: "m46-new-party-with-ar-map" });
      assert.equal(newPartyConvert.status, 200);
      const newPartyId = String(((await newPartyConvert.json()) as any).data.party_link_id);
      const newPartyLink = await db.adminExec.query<{ ar_account_id: string; currency_code: string; party_kind: string }>(
        "SELECT ar_account_id,currency_code,party_kind FROM public.accounting_entity_party_links WHERE accounting_entity_id=$1 AND id=$2",
        [aeA, newPartyId]
      );
      assert.equal(newPartyLink.rows[0]?.ar_account_id, glArA);
      assert.equal(newPartyLink.rows[0]?.currency_code, "SAR");
      assert.equal(newPartyLink.rows[0]?.party_kind, "customer");
      await assert.rejects(
        () => withTenantAppTransaction(db.runner, aeA, (tx) => tx.query(
          `INSERT INTO public.workspace_party_identities(id,workspace_id,display_name)
           VALUES($1,$2,'Cross Workspace CRM Party Must Be Rejected')`,
          [randomUUID(), wsB]
        )),
        /row-level security policy|42501/i,
        "mizan_app INSERT remains constrained to the active AE workspace by 0016 RLS."
      );

      const foreignCrmLeads = await app.request(`/api/v1/entities/${aeB}/crm/leads`, { headers: { Authorization: "Bearer tok-e3-owner-b" } });
      assert.equal(foreignCrmLeads.status, 200);
      assert.equal(((await foreignCrmLeads.json()) as any).data.items.length, 0, "CRM reads must remain accounting-entity isolated.");
      await assert.rejects(() => withTenantAppTransaction(db.runner, aeA, async (tx) => {
        await tx.query("DELETE FROM public.crm_opportunities WHERE accounting_entity_id=$1 AND id=$2", [aeA,convertedOpportunityId]);
      }), /permission denied/i);
      await assert.rejects(() => withTenantAppTransaction(db.runner, aeA, async (tx) => {
        await tx.query("UPDATE public.crm_opportunities SET stage='proposal',version=version+1,updated_at_utc=now(),updated_by_user_id=$3 WHERE accounting_entity_id=$1 AND id=$2", [aeA,convertedOpportunityId,ownerA]);
      }), /CRM|OPPORTUNITY|immutable|finalized/i);

      const crmInvoicesAfter = await db.adminExec.query<{ cnt: string }>("SELECT COUNT(*)::text AS cnt FROM public.sales_invoices WHERE accounting_entity_id=$1", [aeA]);
      const crmJournalsAfter = await db.adminExec.query<{ cnt: string }>("SELECT COUNT(*)::text AS cnt FROM public.journal_entries WHERE accounting_entity_id=$1", [aeA]);
      assert.equal(crmInvoicesAfter.rows[0]?.cnt, crmInvoicesBefore.rows[0]?.cnt, "CRM conversion/close must not create an invoice.");
      assert.equal(crmJournalsAfter.rows[0]?.cnt, crmJournalsBefore.rows[0]?.cnt, "CRM conversion/close must have zero GL effect.");

      // M08 Sales Order with durable sales_order_lines + M11 Partial -> Over-delivery 409 -> Final Delivery -> O2C Invoice non-duplication
      const soMissingTax = await signedPost(app, "tok-e3-owner-a", aeA, "/sales-orders", {
        party_link_id: partyIdA,
        order_date: "2026-04-05",
        currency_code: "SAR",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, qty_ordered_scaled: "100", unit_price_minor: "10000" }],
      });
      assert.equal(soMissingTax.status, 422);

      const soLineRes = await signedPost(app, "tok-e3-owner-a", aeA, "/sales-orders", {
        party_link_id: partyIdA,
        order_date: "2026-04-05",
        currency_code: "SAR",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, qty_ordered_scaled: "300", unit_price_minor: "10000", tax_rate_id: taxVatId }],
      });
      assert.equal(soLineRes.status, 201);
      const soLineJson = (await soLineRes.json()) as any;
      const soWithLinesId = soLineJson.resource_id as string;
      const soLineId = soLineJson.data.lines[0].id as string;
      assert.equal(soLineJson.data.grand_total_minor, "34500");

      // Partial delivery (200 of 300) -> status = partially_delivered + balanced COGS GL
      const delPart1 = await signedPost(app, "tok-e3-owner-a", aeA, "/sales-deliveries", {
        sales_order_id: soWithLinesId,
        movement_date: "2026-04-06",
        lines: [{ sales_order_line_id: soLineId, qty_delivered_scaled: "200" }],
      });
      assert.equal(delPart1.status, 201);
      const del1Json = (await delPart1.json()) as any;
      assert.equal(del1Json.data.sales_order_status, "partially_delivered");
      assert.ok(del1Json.data.journal_entry_id, "M11 delivery must post COGS/Inventory journal entry");
      const del1LineId = del1Json.data.lines[0].id as string;
      const del1MovId = del1Json.data.lines[0].stock_movement_id as string;
      const delMovRes = await db.adminExec.query<{ unit_cost_minor: string; total_cost_minor: string }>(
        `SELECT unit_cost_minor::text AS unit_cost_minor, total_cost_minor::text AS total_cost_minor
         FROM public.stock_movements WHERE accounting_entity_id = $1 AND id = $2`,
        [aeA, del1MovId]
      );
      assert.equal(delMovRes.rows[0]?.unit_cost_minor, "500");
      assert.equal(delMovRes.rows[0]?.total_cost_minor, "-1000");
      const delJePostings = await db.adminExec.query<{ account_id: string; amount_minor: string }>(
        `SELECT account_id, amount_minor::text AS amount_minor FROM public.postings WHERE accounting_entity_id = $1 AND journal_entry_id = $2`,
        [aeA, del1Json.data.journal_entry_id]
      );
      const delByAcct = new Map(delJePostings.rows.map((r) => [r.account_id, r.amount_minor]));
      assert.equal(delByAcct.get(glCogsA), "1000");
      assert.equal(delByAcct.get(glInventoryA), "-1000");

      // Over-delivery (150 when 100 remains) -> 409
      const delOver = await signedPost(app, "tok-e3-owner-a", aeA, "/sales-deliveries", {
        sales_order_id: soWithLinesId,
        movement_date: "2026-04-06",
        lines: [{ sales_order_line_id: soLineId, qty_delivered_scaled: "150" }],
      });
      assert.equal(delOver.status, 409);

      // Final delivery (remaining 100 of 300) -> status = fulfilled
      const delPart2 = await signedPost(app, "tok-e3-owner-a", aeA, "/sales-deliveries", {
        sales_order_id: soWithLinesId,
        movement_date: "2026-04-07",
        lines: [{ sales_order_line_id: soLineId, qty_delivered_scaled: "100" }],
      });
      assert.equal(delPart2.status, 201);
      assert.equal(((await delPart2.json()) as any).data.sales_order_status, "fulfilled");

      // Subsequent O2C Invoice linked to sales_delivery_line_id must NOT duplicate stock decrement or COGS
      const movCountBeforeInv = await db.adminExec.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM public.stock_movements WHERE accounting_entity_id = $1`,
        [aeA]
      );
      await db.adminExec.query(
        `INSERT INTO public.posting_maps (id, accounting_entity_id, mapping_key, account_id, is_active, updated_by_user_id)
         VALUES
           ($1, $5, 'ar_control', $2, true, $6),
           ($7, $5, 'sales_revenue', $3, true, $6),
           ($8, $5, 'cogs', $4, true, $6),
           ($9, $5, 'inventory_control', $10, true, $6)
         ON CONFLICT DO NOTHING`,
        [randomUUID(), glArA, glSalesA, glCogsA, aeA, ownerA, randomUUID(), randomUUID(), randomUUID(), glInventoryA]
      );
      const invDraft = await signedPost(app, "tok-e3-owner-a", aeA, "/sales-invoices", {
        party_id: partyIdA,
        fiscal_period_id: fiscalPeriodIdA,
        issue_date: "2026-04-08",
        due_date: "2026-05-08",
        currency_code: "SAR",
        exchange_rate: "1.000000",
        lines: [{
          item_id: itemIdA,
          warehouse_id: whIdA,
          description: "Initial Draft Line",
          quantity_scaled: "120",
          unit_scale: 2,
          unit_price_minor: "10000",
          tax_rate_id: taxVatId,
        }],
      });
      assert.equal(invDraft.status, 201);
      const invId = ((await invDraft.json()) as any).resource_id as string;
      const invPatchPath = `/api/v1/entities/${aeA}/sales-invoices/${invId}`;
      const invPatchBody = {
        lines: [{
          item_id: itemIdA,
          warehouse_id: whIdA,
          sales_delivery_line_id: del1LineId,
          description: "Delivered Widget (Part 1)",
          quantity_scaled: "120",
          unit_scale: 2,
          unit_price_minor: "10000",
          tax_rate_id: taxVatId,
        }],
      };
      const invPatchHash = computeCanonicalRequestHash({ method: "PATCH", path: invPatchPath, accountingEntityId: aeA, payload: invPatchBody, expectedVersion: 1 }).requestHash;
      const invUpd = await app.request(invPatchPath, {
        method: "PATCH",
        headers: { Authorization: "Bearer tok-e3-owner-a", "Content-Type": "application/json", "Idempotency-Key": `idem-${randomUUID()}`, "X-Request-Hash": invPatchHash },
        body: JSON.stringify({ command_id: randomUUID(), execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL", schema_version: 1, expected_version: 1, payload: invPatchBody }),
      });
      assert.equal(invUpd.status, 200);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/sales-invoices/${invId}/validate`, { confirm: true })).status, 200);
      const invPost = await signedPost(app, "tok-e3-owner-a", aeA, `/sales-invoices/${invId}/post`, { confirm_post: true });
      assert.equal(invPost.status, 200);
      const invJeId = ((await invPost.json()) as any).data.journal_entry_id as string;
      const movCountAfterInv = await db.adminExec.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM public.stock_movements WHERE accounting_entity_id = $1`,
        [aeA]
      );
      assert.equal(movCountAfterInv.rows[0]?.cnt, movCountBeforeInv.rows[0]?.cnt, "Invoicing a delivered line must not create a second stock_movement");
      const invCogsPostings = await db.adminExec.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM public.postings WHERE accounting_entity_id = $1 AND journal_entry_id = $2 AND account_id IN ($3, $4)`,
        [aeA, invJeId, glCogsA, glInventoryA]
      );
      assert.equal(invCogsPostings.rows[0]?.cnt, "0", "Invoicing a delivered line must not repost COGS/Inventory");

      // An invoice for a different customer in the same AE cannot claim this customer's delivery line.
      const crossCustomerDraft = await signedPost(app, "tok-e3-owner-a", aeA, "/sales-invoices", {
        party_id: partyIdB,
        fiscal_period_id: fiscalPeriodIdA,
        issue_date: "2026-04-08",
        due_date: "2026-05-08",
        currency_code: "SAR",
        exchange_rate: "1.000000",
        lines: [{
          item_id: itemIdA, warehouse_id: whIdA, description: "Draft for other customer",
          quantity_scaled: "10", unit_scale: 2, unit_price_minor: "10000", tax_rate_id: taxVatId,
        }],
      });
      assert.equal(crossCustomerDraft.status, 201);
      const crossCustomerInvoiceId = ((await crossCustomerDraft.json()) as any).resource_id as string;
      const crossCustomerPatchPath = `/api/v1/entities/${aeA}/sales-invoices/${crossCustomerInvoiceId}`;
      const crossCustomerPatchBody = {
        lines: [{
          item_id: itemIdA, warehouse_id: whIdA, sales_delivery_line_id: del1LineId,
          description: "Attempt to invoice another customer's delivery",
          quantity_scaled: "10", unit_scale: 2, unit_price_minor: "10000", tax_rate_id: taxVatId,
        }],
      };
      const crossCustomerHash = computeCanonicalRequestHash({
        method: "PATCH", path: crossCustomerPatchPath, accountingEntityId: aeA,
        payload: crossCustomerPatchBody, expectedVersion: 1,
      }).requestHash;
      assert.equal((await app.request(crossCustomerPatchPath, {
        method: "PATCH",
        headers: {
          Authorization: "Bearer tok-e3-owner-a",
          "Content-Type": "application/json",
          "Idempotency-Key": `idem-${randomUUID()}`,
          "X-Request-Hash": crossCustomerHash,
        },
        body: JSON.stringify({
          command_id: randomUUID(), execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
          schema_version: 1, expected_version: 1, payload: crossCustomerPatchBody,
        }),
      })).status, 200);
      assert.equal(
        (await signedPost(app, "tok-e3-owner-a", aeA, `/sales-invoices/${crossCustomerInvoiceId}/validate`, { confirm: true })).status,
        200
      );
      assert.equal(
        (await signedPost(app, "tok-e3-owner-a", aeA, `/sales-invoices/${crossCustomerInvoiceId}/post`, { confirm_post: true })).status,
        422,
        "Invoice must not consume another customer's delivery line."
      );
      const crossCustomerState = await db.adminExec.query<{
        status: string;
        journal_entry_id: string | null;
        validated_at_utc: Date | string | null;
      }>(
        "SELECT status, journal_entry_id, validated_at_utc FROM public.sales_invoices WHERE accounting_entity_id = $1 AND id = $2",
        [aeA, crossCustomerInvoiceId]
      );
      assert.equal(crossCustomerState.rows[0]?.status, "draft", "Invoice validation records validation metadata but does not change the persisted draft status; rejected posting must leave it unposted.");
      assert.ok(crossCustomerState.rows[0]?.validated_at_utc, "Validation should have completed before the rejected post attempt.");
      assert.equal(crossCustomerState.rows[0]?.journal_entry_id, null, "Rejected cross-customer invoice must not create a journal entry.");

      // Duplicate sales_delivery_line_id within the same invoice fails closed (422) while remaining qty (80) >= 50
      const invDupDraft = await signedPost(app, "tok-e3-owner-a", aeA, "/sales-invoices", {
        party_id: partyIdA, fiscal_period_id: fiscalPeriodIdA, issue_date: "2026-04-08", due_date: "2026-05-08", currency_code: "SAR", exchange_rate: "1.000000",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, description: "Initial Draft Line", quantity_scaled: "100", unit_scale: 2, unit_price_minor: "10000", tax_rate_id: taxVatId }],
      });
      assert.equal(invDupDraft.status, 201);
      const invDupId = ((await invDupDraft.json()) as any).resource_id as string;
      const invDupPatchPath = `/api/v1/entities/${aeA}/sales-invoices/${invDupId}`;
      const invDupPatchBody = {
        lines: [
          { item_id: itemIdA, warehouse_id: whIdA, sales_delivery_line_id: del1LineId, description: "Dup 1", quantity_scaled: "50", unit_scale: 2, unit_price_minor: "10000", tax_rate_id: taxVatId },
          { item_id: itemIdA, warehouse_id: whIdA, sales_delivery_line_id: del1LineId, description: "Dup 2", quantity_scaled: "50", unit_scale: 2, unit_price_minor: "10000", tax_rate_id: taxVatId },
        ],
      };
      const invDupPatchHash = computeCanonicalRequestHash({ method: "PATCH", path: invDupPatchPath, accountingEntityId: aeA, payload: invDupPatchBody, expectedVersion: 1 }).requestHash;
      assert.equal((await app.request(invDupPatchPath, {
        method: "PATCH",
        headers: { Authorization: "Bearer tok-e3-owner-a", "Content-Type": "application/json", "Idempotency-Key": `idem-${randomUUID()}`, "X-Request-Hash": invDupPatchHash },
        body: JSON.stringify({ command_id: randomUUID(), execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL", schema_version: 1, expected_version: 1, payload: invDupPatchBody }),
      })).status, 200);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/sales-invoices/${invDupId}/validate`, { confirm: true })).status, 200);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/sales-invoices/${invDupId}/post`, { confirm_post: true })).status, 422);

      // Second partial invoice (80 of 200 delivered -> cumulative 200 == 200 -> 200)
      const inv2Draft = await signedPost(app, "tok-e3-owner-a", aeA, "/sales-invoices", {
        party_id: partyIdA, fiscal_period_id: fiscalPeriodIdA, issue_date: "2026-04-08", due_date: "2026-05-08", currency_code: "SAR", exchange_rate: "1.000000",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, description: "Initial Draft Line", quantity_scaled: "100", unit_scale: 2, unit_price_minor: "10000", tax_rate_id: taxVatId }],
      });
      assert.equal(inv2Draft.status, 201);
      const inv2Id = ((await inv2Draft.json()) as any).resource_id as string;
      const inv2PatchPath = `/api/v1/entities/${aeA}/sales-invoices/${inv2Id}`;
      const inv2PatchBody = {
        lines: [{
          item_id: itemIdA, warehouse_id: whIdA, sales_delivery_line_id: del1LineId,
          description: "Delivered Widget (Part 2)", quantity_scaled: "80", unit_scale: 2, unit_price_minor: "10000", tax_rate_id: taxVatId,
        }],
      };
      const inv2PatchHash = computeCanonicalRequestHash({ method: "PATCH", path: inv2PatchPath, accountingEntityId: aeA, payload: inv2PatchBody, expectedVersion: 1 }).requestHash;
      assert.equal((await app.request(inv2PatchPath, {
        method: "PATCH",
        headers: { Authorization: "Bearer tok-e3-owner-a", "Content-Type": "application/json", "Idempotency-Key": `idem-${randomUUID()}`, "X-Request-Hash": inv2PatchHash },
        body: JSON.stringify({ command_id: randomUUID(), execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL", schema_version: 1, expected_version: 1, payload: inv2PatchBody }),
      })).status, 200);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/sales-invoices/${inv2Id}/validate`, { confirm: true })).status, 200);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/sales-invoices/${inv2Id}/post`, { confirm_post: true })).status, 200);

      // Over-invoicing beyond delivered qty (10 more -> cumulative 210 > 200 -> 409)
      const inv3Draft = await signedPost(app, "tok-e3-owner-a", aeA, "/sales-invoices", {
        party_id: partyIdA, fiscal_period_id: fiscalPeriodIdA, issue_date: "2026-04-08", due_date: "2026-05-08", currency_code: "SAR", exchange_rate: "1.000000",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, description: "Initial Draft Line", quantity_scaled: "100", unit_scale: 2, unit_price_minor: "10000", tax_rate_id: taxVatId }],
      });
      assert.equal(inv3Draft.status, 201);
      const inv3Id = ((await inv3Draft.json()) as any).resource_id as string;
      const inv3PatchPath = `/api/v1/entities/${aeA}/sales-invoices/${inv3Id}`;
      const inv3PatchBody = {
        lines: [{
          item_id: itemIdA, warehouse_id: whIdA, sales_delivery_line_id: del1LineId,
          description: "Delivered Widget (Over)", quantity_scaled: "10", unit_scale: 2, unit_price_minor: "10000", tax_rate_id: taxVatId,
        }],
      };
      const inv3PatchHash = computeCanonicalRequestHash({ method: "PATCH", path: inv3PatchPath, accountingEntityId: aeA, payload: inv3PatchBody, expectedVersion: 1 }).requestHash;
      assert.equal((await app.request(inv3PatchPath, {
        method: "PATCH",
        headers: { Authorization: "Bearer tok-e3-owner-a", "Content-Type": "application/json", "Idempotency-Key": `idem-${randomUUID()}`, "X-Request-Hash": inv3PatchHash },
        body: JSON.stringify({ command_id: randomUUID(), execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL", schema_version: 1, expected_version: 1, payload: inv3PatchBody }),
      })).status, 200);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/sales-invoices/${inv3Id}/validate`, { confirm: true })).status, 200);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/sales-invoices/${inv3Id}/post`, { confirm_post: true })).status, 409);

      // M09 POS Session -> Server Tax + FIFO + WAVG + Immutable pos_order_lines -> Close Variance = 0
      const posOpen = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/sessions", {
        cash_account_id: cashAcctA, currency_code: "SAR", opening_float_minor: "50000",
      });
      assert.equal(posOpen.status, 201);
      const posSessionId = ((await posOpen.json()) as any).resource_id as string;

      const chkEmpty = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionId, party_link_id: partyIdA, currency_code: "SAR", lines: [],
      });
      assert.equal(chkEmpty.status, 422);

      // Unclassified tax rate fails closed (409)
      const chkUnclassTax = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionId, party_link_id: partyIdA, currency_code: "SAR",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, qty_scaled: "100", unit_price_minor: "10000", tax_rate_id: taxUnclassifiedId }],
      });
      assert.equal(chkUnclassTax.status, 409);

      // Tampered client tax_total_minor fails closed (422)
      const chkMismatch = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionId, party_link_id: partyIdA, currency_code: "SAR",
        subtotal_minor: "10000", tax_total_minor: "0", grand_total_minor: "10000",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, qty_scaled: "100", unit_price_minor: "10000", tax_rate_id: taxVatId }],
      });
      assert.equal(chkMismatch.status, 422);

      // Omitting both tax_rate_id and tax_category fails closed (422)
      const chkMissingTax = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionId, party_link_id: partyIdA, currency_code: "SAR",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, qty_scaled: "100", unit_price_minor: "10000" }],
      });
      assert.equal(chkMissingTax.status, 422);

      const chkFxMismatch = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionId, party_link_id: partyIdA, currency_code: "USD",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, qty_scaled: "100", unit_price_minor: "10000", tax_category: "exempt" }],
      });
      assert.equal(chkFxMismatch.status, 422);

      // Negative-allowed warehouse WITHOUT valued stock fails closed (409 NEGATIVE_STOCK_COST_UNAVAILABLE)
      const chkNegNoCost = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionId, party_link_id: partyIdA, currency_code: "SAR",
        lines: [{ item_id: itemIdA, warehouse_id: whNegNoCostA, qty_scaled: "100", unit_price_minor: "10000", tax_category: "exempt" }],
      });
      assert.equal(chkNegNoCost.status, 409);

      // Oversell / negative-stock guard (available = 700 scaled; request 800 -> 409)
      const chkOversell = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionId, party_link_id: partyIdA, currency_code: "SAR",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, qty_scaled: "800", unit_price_minor: "10000", tax_category: "exempt" }],
      });
      assert.equal(chkOversell.status, 409);

      const checkoutIdem = `pos-chk-${randomUUID()}`;
      const chk1 = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionId,
        party_link_id: partyIdA,
        currency_code: "SAR",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, qty_scaled: "100", unit_price_minor: "10000", tax_rate_id: taxVatId }],
      }, checkoutIdem);
      assert.equal(chk1.status, 201);
      const chk1Json = (await chk1.json()) as any;
      assert.equal(chk1Json.data.subtotal_minor, "10000");
      assert.equal(chk1Json.data.tax_total_minor, "1500");
      assert.equal(chk1Json.data.grand_total_minor, "11500");
      assert.equal(chk1Json.data.lines[0].tax_category_snapshot, "standard");
      assert.equal(chk1Json.data.lines[0].tax_calculation_mode_snapshot, "exclusive");
      assert.equal(chk1Json.data.lines[0].valuation_method, "wavg");
      assert.equal(chk1Json.data.lines[0].total_cost_minor, "500");
      assert.ok(chk1Json.data.journal_entry_id, "POS checkout must post a balanced GL journal entry");
      await assert.rejects(
        () => db.adminExec.query(`UPDATE public.pos_order_lines SET tax_minor = 0 WHERE id = $1`, [chk1Json.data.lines[0].id]),
        /APPEND_ONLY_VIOLATION/i
      );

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

      const chkReplay = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionId,
        party_link_id: partyIdA,
        currency_code: "SAR",
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, qty_scaled: "100", unit_price_minor: "10000", tax_rate_id: taxVatId }],
      }, checkoutIdem);
      assert.equal(chkReplay.status, 200);

      // FIFO POS checkout (300 scaled across 200@400 + 100@600 = 1400 cost) + Inclusive 15% tax
      const chkFifo = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionId,
        party_link_id: partyIdA,
        currency_code: "SAR",
        lines: [{ item_id: itemFifoIdA, warehouse_id: whIdA, qty_scaled: "300", unit_price_minor: "10000", tax_rate_id: taxInclId }],
      });
      assert.equal(chkFifo.status, 201);
      const chkFifoJson = (await chkFifo.json()) as any;
      assert.equal(chkFifoJson.data.grand_total_minor, "30000");
      assert.equal(chkFifoJson.data.lines[0].valuation_method, "fifo");
      assert.equal(chkFifoJson.data.lines[0].total_cost_minor, "1400");
      assert.equal(chkFifoJson.data.lines[0].tax_calculation_mode_snapshot, "inclusive");

      const closeRes = await signedPost(app, "tok-e3-owner-a", aeA, `/pos/sessions/${posSessionId}/close`, {
        closing_counted_minor: "91500",
      });
      assert.equal(closeRes.status, 200);
      assert.equal(((await closeRes.json()) as any).data.variance_minor, "0");

      // Migration 0025: completed POS cash orders must be included in CASH subledger-to-GL reconciliation.
      const posCashReconRes = await app.request(
        `/api/v1/entities/${aeA}/reconciliation/subledger-to-gl`,
        { headers: { Authorization: "Bearer tok-e3-owner-a" } }
      );
      assert.equal(posCashReconRes.status, 200, await posCashReconRes.clone().text());
      const posCashReconJson = (await posCashReconRes.json()) as any;
      const posCashReconRow = posCashReconJson.data.rows.find((row: any) => row.subledger_code === "CASH");
      assert.ok(posCashReconRow, "CASH reconciliation row must be present after POS checkout");
      assert.equal(posCashReconRow.subledger_minor, "41500");
      assert.equal(posCashReconRow.gl_minor, "41500");
      assert.equal(posCashReconRow.variance_minor, "0");
      assert.equal(posCashReconRow.reconciled, true);

      // Explicit tax_category: 'exempt' on POS checkout saves non-null snapshot & zero tax;
      // FIFO & WAVG partial shortage on allow_negative_stock=true warehouse fail closed (409 NEGATIVE_STOCK_COST_UNAVAILABLE)
      const posOpenNeg = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/sessions", {
        cash_account_id: cashAcctA, currency_code: "SAR", opening_float_minor: "0",
      });
      assert.equal(posOpenNeg.status, 201);
      const posSessionNegId = ((await posOpenNeg.json()) as any).resource_id as string;

      const chkExempt = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionNegId,
        party_link_id: partyIdA,
        currency_code: "SAR",
        lines: [{ item_id: itemFifoIdA, warehouse_id: whIdA, qty_scaled: "100", unit_price_minor: "5000", tax_category: "exempt" }],
      });
      assert.equal(chkExempt.status, 201);
      const chkExemptJson = (await chkExempt.json()) as any;
      assert.equal(chkExemptJson.data.tax_total_minor, "0");
      assert.equal(chkExemptJson.data.lines[0].tax_category_snapshot, "exempt");
      assert.equal(chkExemptJson.data.lines[0].tax_rate_bps_snapshot, 0);

      const fifoNegMovId = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.stock_movements (
           id, accounting_entity_id, document_number, item_id, warehouse_id, movement_type,
           quantity_scaled, unit_scale, unit_cost_minor, total_cost_minor, journal_entry_id,
           created_by_user_id, created_by_name
         ) VALUES ($1, $2, 'OPEN-E3-FIFO-NEG-01', $3, $4, 'receipt', 100, 2, 400, 400, NULL, $5, 'Owner A')`,
        [fifoNegMovId, aeA, itemFifoIdA, whNegNoCostA, ownerA]
      );
      await db.adminExec.query(
        `INSERT INTO public.inventory_fifo_layers (
           id, accounting_entity_id, warehouse_id, item_id, source_movement_id,
           received_at_utc, initial_qty_scaled, remaining_qty_scaled, unit_scale, unit_cost_minor
         ) VALUES ($1, $2, $3, $4, $5, '2026-04-02T10:00:00Z', 100, 100, 2, 400)`,
        [randomUUID(), aeA, whNegNoCostA, itemFifoIdA, fifoNegMovId]
      );
      await db.adminExec.query(
        `INSERT INTO public.stock_movements (
           id, accounting_entity_id, document_number, item_id, warehouse_id, movement_type,
           quantity_scaled, unit_scale, unit_cost_minor, total_cost_minor, journal_entry_id,
           created_by_user_id, created_by_name
         ) VALUES ($1, $2, 'OPEN-E3-NEG-01', $3, $4, 'receipt', 100, 2, 500, 500, NULL, $5, 'Owner A')`,
        [randomUUID(), aeA, itemIdA, whNegNoCostA, ownerA]
      );

      const chkFifoPartialShortage = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionNegId,
        party_link_id: partyIdA,
        currency_code: "SAR",
        lines: [{ item_id: itemFifoIdA, warehouse_id: whNegNoCostA, qty_scaled: "150", unit_price_minor: "10000", tax_category: "exempt" }],
      });
      assert.equal(chkFifoPartialShortage.status, 409);

      const chkWavgPartialShortage = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionNegId,
        party_link_id: partyIdA,
        currency_code: "SAR",
        lines: [{ item_id: itemIdA, warehouse_id: whNegNoCostA, qty_scaled: "150", unit_price_minor: "10000", tax_category: "exempt" }],
      });
      assert.equal(chkWavgPartialShortage.status, 201);
      const chkWavgPartialJson = (await chkWavgPartialShortage.json()) as any;
      assert.equal(chkWavgPartialJson.data.lines[0].valuation_method, "wavg");
      assert.equal(chkWavgPartialJson.data.lines[0].total_cost_minor, "750");

      // WAVG partial shortage WITHOUT valued cost (costSum = 0) fails closed (409 NEGATIVE_STOCK_COST_UNAVAILABLE)
      const itemWavgZeroCostId = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.items (
           id, accounting_entity_id, sku, name, item_type, uom_id, valuation_method,
           inventory_account_id, cogs_account_id, revenue_account_id, is_active
         ) VALUES ($1, $2, 'SKU-E3-WAVG0', 'WAVG Zero Cost Item', 'stock', $3, 'wavg', $4, $5, $6, true)`,
        [itemWavgZeroCostId, aeA, uomIdA, glInventoryA, glCogsA, glSalesA]
      );
      await db.adminExec.query(
        `INSERT INTO public.stock_movements (
           id, accounting_entity_id, document_number, item_id, warehouse_id, movement_type,
           quantity_scaled, unit_scale, unit_cost_minor, total_cost_minor, journal_entry_id,
           created_by_user_id, created_by_name
         ) VALUES ($1, $2, 'OPEN-E3-NEG-02', $3, $4, 'receipt', 100, 2, 0, 0, NULL, $5, 'Owner A')`,
        [randomUUID(), aeA, itemWavgZeroCostId, whNegNoCostA, ownerA]
      );
      const chkWavgZeroCostShortage = await signedPost(app, "tok-e3-owner-a", aeA, "/pos/checkout", {
        pos_session_id: posSessionNegId,
        party_link_id: partyIdA,
        currency_code: "SAR",
        lines: [{ item_id: itemWavgZeroCostId, warehouse_id: whNegNoCostA, qty_scaled: "150", unit_price_minor: "10000", tax_category: "exempt" }],
      });
      assert.equal(chkWavgZeroCostShortage.status, 409);

      // M13 Recurring Templates + Run-Due Execution + Sales Invoice Installment M28 Cash Receipt Settlement + RBAC
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, "/recurring-templates", {
        template_code: "REC-JE-01", document_kind: "journal_entry", cadence: "monthly", next_run_date: "2026-05-01", currency_code: "SAR", amount_minor: "10000",
      })).status, 422, "Recurring journal_entry is disabled until balanced multi-line templates exist.");

      const recSiRes = await signedPost(app, "tok-e3-owner-a", aeA, "/recurring-templates", {
        template_code: "REC-01",
        document_kind: "sales_invoice",
        cadence: "monthly",
        next_run_date: "2026-04-01",
        currency_code: "SAR",
        amount_minor: "4000",
        document_payload: {
          party_id: partyIdA,
          fiscal_period_id: fiscalPeriodIdA,
          issue_date: "2026-04-01",
          due_date: "2026-05-01",
          currency_code: "SAR",
          exchange_rate: "1.000000",
          lines: [{
            description: "Monthly Retainer Service",
            quantity_scaled: "1",
            unit_scale: 0,
            unit_price_minor: "4000",
            tax_category: "exempt",
          }],
        },
      });
      assert.equal(recSiRes.status, 201, `Recurring template create failed: ${await recSiRes.clone().text()}`);

      const runDue1 = await signedPost(app, "tok-e3-owner-a", aeA, "/recurring-templates/run-due", { as_of_date: "2026-04-15", limit: 10 });
      assert.equal(runDue1.status, 200);
      const runDue1Json = (await runDue1.json()) as any;
      assert.equal(runDue1Json.data.claimed, 1);
      assert.equal(runDue1Json.data.results[0].status, "created");
      assert.equal(runDue1Json.data.results[0].document_table, "sales_invoices");
      const runDue2 = await signedPost(app, "tok-e3-owner-a", aeA, "/recurring-templates/run-due", { as_of_date: "2026-04-15", limit: 10 });
      assert.equal(runDue2.status, 200);
      assert.equal(((await runDue2.json()) as any).data.claimed, 0, "Already executed recurring run must not be re-claimed for same cycle.");

      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, "/installment-schedules", {
        source_table: "sales_orders", source_id: randomUUID(), installment_no: 1, due_date: "2026-05-01", currency_code: "SAR", amount_due_minor: "10000",
      })).status, 422, "Sales-order installment source is blocked pending the approved customer-advance policy.");

      // Verify pre-existing sales_orders installment schedule is also rejected (422) on /pay
      const soBlockedSchedId = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.installment_schedules (
           id, accounting_entity_id, source_table, source_id, installment_no, due_date, currency_code, amount_due_minor, amount_paid_minor, status
         ) VALUES ($1, $2, 'sales_orders', $3, 1, '2026-05-01', 'SAR', 5000, 0, 'pending')`,
        [soBlockedSchedId, aeA, soWithLinesId]
      );
      const paySoBlocked = await signedPost(app, "tok-e3-owner-a", aeA, `/installment-schedules/${soBlockedSchedId}/pay`, {
        amount_paid_minor: "5000",
        fiscal_period_id: fiscalPeriodIdA,
        payment_date: "2026-04-03",
        cash_account_id: cashAcctA,
      });
      assert.equal(paySoBlocked.status, 422);

      // Posted Sales Invoice -> Installment Schedule -> Real M28 Cash Receipt + Posting + Allocation
      const m13SiRes = await signedPost(app, "tok-e3-owner-a", aeA, "/sales-invoices", {
        party_id: partyIdA,
        fiscal_period_id: fiscalPeriodIdA,
        issue_date: "2026-04-02",
        due_date: "2026-05-02",
        currency_code: "SAR",
        exchange_rate: "1.000000",
        lines: [{
          description: "Installment Consulting Fee",
          quantity_scaled: "1",
          unit_scale: 0,
          unit_price_minor: "4000",
          tax_category: "exempt",
        }],
      });
      assert.equal(m13SiRes.status, 201, `M13 sales invoice create failed: ${await m13SiRes.clone().text()}`);
      const m13SiId = ((await m13SiRes.json()) as any).resource_id as string;
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/sales-invoices/${m13SiId}/validate`, { confirm: true })).status, 200);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/sales-invoices/${m13SiId}/post`, { confirm_post: true })).status, 200);

      const arSchedCreate = await signedPost(app, "tok-e3-owner-a", aeA, "/installment-schedules", {
        source_table: "sales_invoices",
        source_id: m13SiId,
        installment_no: 1,
        due_date: "2026-04-15",
        currency_code: "SAR",
        amount_due_minor: "4000",
      });
      assert.equal(arSchedCreate.status, 201);
      const arSchedId = ((await arSchedCreate.json()) as any).resource_id as string;

      // Viewer lacks cash_receipt.create -> 403
      const viewerPayAr = await signedPost(app, "tok-e3-viewer-a", aeA, `/installment-schedules/${arSchedId}/pay`, {
        amount_paid_minor: "1500",
        fiscal_period_id: fiscalPeriodIdA,
        payment_date: "2026-04-03",
        cash_account_id: cashAcctA,
      });
      assert.equal(viewerPayAr.status, 403);

      // Operator HAS cash_receipt.create -> partial M28 settlement succeeds & persists link + schedule in PostgreSQL
      const arPartialKey = `ar-partial-${randomUUID()}`;
      const opPayAr = await signedPost(app, "tok-e3-operator-a", aeA, `/installment-schedules/${arSchedId}/pay`, {
        amount_paid_minor: "1500",
        fiscal_period_id: fiscalPeriodIdA,
        payment_date: "2026-04-03",
        cash_account_id: cashAcctA,
      }, arPartialKey);
      assert.equal(opPayAr.status, 201, `Operator AR installment pay failed: ${await opPayAr.clone().text()}`);
      const opPayArJson = (await opPayAr.json()) as any;
      assert.equal(opPayArJson.data.status, "allocated");
      assert.equal(opPayArJson.data.m28_document_table, "cash_receipts");

      const arLinkPartial = await db.adminExec.query<{
        status: string;
        m28_document_table: string | null;
        m28_document_id: string | null;
        allocated_at_utc: Date | string | null;
      }>(
        `SELECT status, m28_document_table, m28_document_id, allocated_at_utc
         FROM public.installment_m28_links
         WHERE accounting_entity_id = $1 AND id = $2`,
        [aeA, opPayArJson.data.link_id]
      );
      assert.equal(arLinkPartial.rows[0]?.status, "allocated");
      assert.equal(arLinkPartial.rows[0]?.m28_document_table, "cash_receipts");
      assert.equal(arLinkPartial.rows[0]?.m28_document_id, opPayArJson.data.m28_document_id);
      assert.ok(arLinkPartial.rows[0]?.allocated_at_utc, "allocated_at_utc must be persisted in PostgreSQL.");

      const schedAfterPartial = await db.adminExec.query<{ amount_paid_minor: string; status: string }>(
        `SELECT amount_paid_minor::text, status FROM public.installment_schedules WHERE accounting_entity_id = $1 AND id = $2`,
        [aeA, arSchedId]
      );
      assert.equal(schedAfterPartial.rows[0]?.amount_paid_minor, "1500");
      assert.equal(schedAfterPartial.rows[0]?.status, "partial");

      // Idempotent replay with same key returns 200 and does NOT double-apply amount_paid_minor
      const opPayArReplay = await signedPost(app, "tok-e3-operator-a", aeA, `/installment-schedules/${arSchedId}/pay`, {
        amount_paid_minor: "1500",
        fiscal_period_id: fiscalPeriodIdA,
        payment_date: "2026-04-03",
        cash_account_id: cashAcctA,
      }, arPartialKey);
      assert.equal(opPayArReplay.status, 200);
      assert.equal(((await opPayArReplay.json()) as any).data.m28_document_id, opPayArJson.data.m28_document_id);
      const schedAfterReplay = await db.adminExec.query<{ amount_paid_minor: string; status: string }>(
        `SELECT amount_paid_minor::text, status FROM public.installment_schedules WHERE accounting_entity_id = $1 AND id = $2`,
        [aeA, arSchedId]
      );
      assert.equal(schedAfterReplay.rows[0]?.amount_paid_minor, "1500");
      assert.equal(schedAfterReplay.rows[0]?.status, "partial");

      // Concurrent full settlement race on remaining 2500 -> exactly one 201 and one 409, no overpayment
      const [arRace1, arRace2] = await Promise.all([
        signedPost(app, "tok-e3-owner-a", aeA, `/installment-schedules/${arSchedId}/pay`, {
          amount_paid_minor: "2500",
          fiscal_period_id: fiscalPeriodIdA,
          payment_date: "2026-04-04",
          cash_account_id: cashAcctA,
        }),
        signedPost(app, "tok-e3-owner-a", aeA, `/installment-schedules/${arSchedId}/pay`, {
          amount_paid_minor: "2500",
          fiscal_period_id: fiscalPeriodIdA,
          payment_date: "2026-04-04",
          cash_account_id: cashAcctA,
        }),
      ]);
      const arRaceStatuses = [arRace1.status, arRace2.status].sort((a, b) => a - b);
      assert.deepEqual(arRaceStatuses, [201, 409], `Expected [201, 409] for concurrent installment settlement, got ${arRace1.status}, ${arRace2.status}`);
      const wonArPay = arRace1.status === 201 ? arRace1 : arRace2;
      const wonArPayJson = (await wonArPay.json()) as any;
      const arLinkFinal = await db.adminExec.query<{ status: string; allocated_at_utc: Date | string | null }>(
        `SELECT status, allocated_at_utc FROM public.installment_m28_links WHERE accounting_entity_id = $1 AND id = $2`,
        [aeA, wonArPayJson.data.link_id]
      );
      assert.equal(arLinkFinal.rows[0]?.status, "allocated");
      assert.ok(arLinkFinal.rows[0]?.allocated_at_utc);

      const schedAfterPaid = await db.adminExec.query<{ amount_paid_minor: string; status: string }>(
        `SELECT amount_paid_minor::text, status FROM public.installment_schedules WHERE accounting_entity_id = $1 AND id = $2`,
        [aeA, arSchedId]
      );
      assert.equal(schedAfterPaid.rows[0]?.amount_paid_minor, "4000");
      assert.equal(schedAfterPaid.rows[0]?.status, "paid");

      // M14 Purchase Order, Three-Way Match (PO -> GR -> Supplier Invoice), non-stock service/expense/asset & concurrency
      const glApA = randomUUID();
      const glGrniA = randomUUID();
      const glExpenseA = randomUUID();
      const glAssetA = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.ledger_accounts (
           id, accounting_entity_id, code, name, account_class, normal_side, currency_code, is_postable, is_active
         ) VALUES
           ($1, $5, '2100', 'E3 Accounts Payable', 'liability', 'credit', 'SAR', true, true),
           ($2, $5, '2110', 'E3 GRNI Control', 'liability', 'credit', 'SAR', true, true),
           ($3, $5, '5200', 'E3 Consulting Service Expense', 'expense', 'debit', 'SAR', true, true),
           ($4, $5, '1500', 'E3 Fixed Asset Clearing', 'asset', 'debit', 'SAR', true, true)`,
        [glApA, glGrniA, glExpenseA, glAssetA, aeA]
      );
      await db.adminExec.query(
        `INSERT INTO public.posting_maps (id, accounting_entity_id, mapping_key, account_id, is_active, updated_by_user_id)
         VALUES
           ($1, $5, 'ap_control', $2, true, $6),
           ($3, $5, 'grni_control', $4, true, $6)`,
        [randomUUID(), glApA, randomUUID(), glGrniA, aeA, ownerA]
      );
      await db.adminExec.query(
        `INSERT INTO public.p2p_matching_tolerances (
           accounting_entity_id, qty_tolerance_bps, price_tolerance_bps, tax_tolerance_minor,
           require_maker_checker_above_minor, updated_by_user_id, updated_at_utc
         ) VALUES ($1, 0, 0, 0, 100000000, $2, '2026-04-01T00:00:00Z')`,
        [aeA, ownerA]
      );

      // Fail-closed: non-stock PO line without explicit posting_account_id and without purchase_expense map -> 409
      const failPoNoAcct = await signedPost(app, "tok-e3-owner-a", aeA, "/purchase-orders", {
        party_link_id: partyIdA,
        order_date: "2026-04-02",
        currency_code: "SAR",
        grand_total_minor: "1000",
        lines: [{
          line_kind: "expense",
          description: "Unconfigured expense line",
          uom_id: uomIdA,
          qty_ordered_scaled: "100",
          unit_cost_minor: "1000",
        }],
      });
      assert.equal(failPoNoAcct.status, 409);

      // Create mixed stock + service + asset PO (server computes 300*1000/100 + 200*1500/100 + 100*5000/100 = 3000 + 3000 + 5000 = 11000)
      const poRes = await signedPost(app, "tok-e3-owner-a", aeA, "/purchase-orders", {
        party_link_id: partyIdA,
        order_date: "2026-04-02",
        currency_code: "SAR",
        grand_total_minor: "11000",
        lines: [
          {
            line_kind: "stock",
            description: "Stock Widget PO",
            item_id: itemFifoIdA,
            warehouse_id: whIdA,
            uom_id: uomIdA,
            qty_ordered_scaled: "300",
            unit_cost_minor: "1000",
          },
          {
            line_kind: "service",
            description: "Calibration Service PO",
            uom_id: uomIdA,
            qty_ordered_scaled: "200",
            unit_cost_minor: "1500",
            posting_account_id: glExpenseA,
          },
          {
            line_kind: "asset",
            description: "Workshop Equipment Asset PO",
            uom_id: uomIdA,
            qty_ordered_scaled: "100",
            unit_cost_minor: "5000",
            posting_account_id: glAssetA,
          },
        ],
      });
      assert.equal(poRes.status, 201, `PO create failed: ${await poRes.clone().text()}`);
      const poCreateJson = (await poRes.json()) as any;
      const poId = poCreateJson.resource_id as string;
      const poLinesCreated = poCreateJson.data.lines as any[];
      const stockPoLineId = poLinesCreated[0].id as string;
      const servicePoLineId = poLinesCreated[1].id as string;
      const assetPoLineId = poLinesCreated[2].id as string;

      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/purchase-orders/${poId}/transition`, { target_status: "approved" })).status, 200);
      const directReceived = await signedPost(app, "tok-e3-owner-a", aeA, `/purchase-orders/${poId}/transition`, { target_status: "received" });
      assert.equal(directReceived.status, 409, "A PO must not be marked received outside the Goods Receipt workflow.");
      const poListAfterRejectedReceipt = await app.request(`/api/v1/entities/${aeA}/purchase-orders`, {
        headers: { Authorization: "Bearer tok-e3-owner-a" },
      });
      const poListBody = (await poListAfterRejectedReceipt.json()) as any;
      assert.equal(poListBody.data.items.find((row: any) => row.id === poId)?.status, "approved", "Rejected direct receipt must not mutate PO status.");

      // 1) Receive & post STOCK PO line only -> PO must stay 'open' (NOT prematurely 'received')
      const grStockRes = await signedPost(app, "tok-e3-owner-a", aeA, "/goods-receipts", {
        party_link_id: partyIdA,
        purchase_order_id: poId,
        warehouse_id: whIdA,
        fiscal_period_id: fiscalPeriodIdA,
        receipt_date: "2026-04-03",
        currency_code: "SAR",
        lines: [{
          purchase_order_line_id: stockPoLineId,
          item_id: itemFifoIdA,
          uom_id: uomIdA,
          received_qty_scaled: "300",
          unit_cost_minor: "1000",
        }],
      });
      assert.equal(grStockRes.status, 201, `GR stock create failed: ${await grStockRes.clone().text()}`);
      const grStockId = ((await grStockRes.json()) as any).resource_id as string;
      const grStockDetail = await app.request(`/api/v1/entities/${aeA}/goods-receipts`, { headers: { Authorization: "Bearer tok-e3-owner-a" } });
      const grStockObj = ((await grStockDetail.json()) as any).data.goods_receipts.find((g: any) => g.id === grStockId);
      const grStockLineId = grStockObj.lines[0].id as string;
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/goods-receipts/${grStockId}/inspect`, {
        lines: [{ line_id: grStockLineId, accepted_qty_scaled: "300", rejected_qty_scaled: "0" }],
      })).status, 200);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/goods-receipts/${grStockId}/decide`, {
        decision: "accept",
      })).status, 200);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/goods-receipts/${grStockId}/post`, {})).status, 200);

      const poAfterStockGr = await app.request(`/api/v1/entities/${aeA}/purchase-orders`, { headers: { Authorization: "Bearer tok-e3-owner-a" } });
      assert.equal(
        ((await poAfterStockGr.json()) as any).data.items.find((r: any) => r.id === poId)?.status,
        "open",
        "PO with open service/asset lines must remain 'open' after stock GR posting."
      );

      // 2) Accept & post SERVICE PO line via GR -> debits glExpenseA (NOT glInventoryA), credits glGrniA, PO stays 'open'
      const grSvcRes = await signedPost(app, "tok-e3-owner-a", aeA, "/goods-receipts", {
        party_link_id: partyIdA,
        purchase_order_id: poId,
        warehouse_id: whIdA,
        fiscal_period_id: fiscalPeriodIdA,
        receipt_date: "2026-04-03",
        currency_code: "SAR",
        lines: [{
          purchase_order_line_id: servicePoLineId,
          uom_id: uomIdA,
          received_qty_scaled: "200",
          unit_cost_minor: "1500",
        }],
      });
      assert.equal(grSvcRes.status, 201, `GR service create failed: ${await grSvcRes.clone().text()}`);
      const grSvcJson = (await grSvcRes.json()) as any;
      const grSvcId = grSvcJson.resource_id as string;
      const grSvcList = await app.request(`/api/v1/entities/${aeA}/goods-receipts`, { headers: { Authorization: "Bearer tok-e3-owner-a" } });
      const grSvcObj = ((await grSvcList.json()) as any).data.goods_receipts.find((g: any) => g.id === grSvcId);
      const grSvcLineId = grSvcObj.lines[0].id as string;
      assert.equal(grSvcObj.lines[0].line_kind, "service");
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/goods-receipts/${grSvcId}/inspect`, {
        lines: [{ line_id: grSvcLineId, accepted_qty_scaled: "200", rejected_qty_scaled: "0" }],
      })).status, 200);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/goods-receipts/${grSvcId}/decide`, {
        decision: "accept",
      })).status, 200);
      const postSvcGr = await signedPost(app, "tok-e3-owner-a", aeA, `/goods-receipts/${grSvcId}/post`, {});
      assert.equal(postSvcGr.status, 200);
      const svcGrJeId = ((await postSvcGr.json()) as any).data.journal_entry_id as string;
      const svcGrJeLines = await db.adminExec.query<{ account_id: string; base_amount_minor: string }>(
        `SELECT account_id, base_amount_minor::text FROM public.postings WHERE accounting_entity_id = $1 AND journal_entry_id = $2`,
        [aeA, svcGrJeId]
      );
      assert.equal(svcGrJeLines.rows.some((r) => r.account_id === glExpenseA && r.base_amount_minor === "3000"), true);
      assert.equal(svcGrJeLines.rows.some((r) => r.account_id === glGrniA && r.base_amount_minor === "-3000"), true);
      assert.equal(svcGrJeLines.rows.some((r) => r.account_id === glInventoryA), false, "Service GR must NOT debit Inventory Control");

      // 3) Three-Way Match supplier invoice for stock + service GR + direct asset PO line -> transitions PO to 'received'
      const invThreeWayRes = await signedPost(app, "tok-e3-owner-a", aeA, "/supplier-invoices", {
        party_link_id: partyIdA,
        fiscal_period_id: fiscalPeriodIdA,
        supplier_reference: "PINV-3WAY-01",
        supplier_invoice_date: "2026-04-04",
        issue_date: "2026-04-04",
        due_date: "2026-05-04",
        currency_code: "SAR",
        lines: [
          {
            line_kind: "stock",
            goods_receipt_line_id: grStockLineId,
            description: "Stock Widget Invoice",
            uom_id: uomIdA,
            unit_scale: 2,
            quantity_scaled: "300",
            unit_cost_minor: "1000",
            tax_category: "exempt",
          },
          {
            line_kind: "service",
            goods_receipt_line_id: grSvcLineId,
            description: "Service Invoice via GR",
            uom_id: uomIdA,
            unit_scale: 2,
            quantity_scaled: "200",
            unit_cost_minor: "1500",
            tax_category: "exempt",
          },
          {
            line_kind: "asset",
            purchase_order_line_id: assetPoLineId,
            description: "Direct Asset PO Invoice",
            uom_id: uomIdA,
            unit_scale: 2,
            quantity_scaled: "100",
            unit_cost_minor: "5000",
            tax_category: "exempt",
          },
        ],
      });
      assert.equal(invThreeWayRes.status, 201, `3-way SI create failed: ${await invThreeWayRes.clone().text()}`);
      const invThreeWayId = ((await invThreeWayRes.json()) as any).resource_id as string;
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/supplier-invoices/${invThreeWayId}/match`, {})).status, 200);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/supplier-invoices/${invThreeWayId}/approve`, {})).status, 200);
      const postThreeWay = await signedPost(app, "tok-e3-owner-a", aeA, `/supplier-invoices/${invThreeWayId}/post`, {});
      assert.equal(postThreeWay.status, 200, `3-way SI post failed: ${await postThreeWay.clone().text()}`);

      const poAfterFullCompletion = await app.request(`/api/v1/entities/${aeA}/purchase-orders`, { headers: { Authorization: "Bearer tok-e3-owner-a" } });
      const completedPo = ((await poAfterFullCompletion.json()) as any).data.items.find((r: any) => r.id === poId);
      assert.equal(completedPo?.status, "received", "PO transitions to 'received' once all stock/service/asset lines are fulfilled.");
      assert.equal(completedPo.lines[0].qty_invoiced_scaled, "300");
      assert.equal(completedPo.lines[1].qty_invoiced_scaled, "200");
      assert.equal(completedPo.lines[2].qty_invoiced_scaled, "100");

      const poStateEvents = await db.adminExec.query<{
        from_state: string | null;
        to_state: string;
        actor_user_id: string;
        occurred_at_utc: Date | string;
      }>(
        `SELECT from_state, to_state, actor_user_id, occurred_at_utc
         FROM public.document_state_events
         WHERE accounting_entity_id = $1 AND entity_table = 'purchase_orders' AND entity_id = $2
         ORDER BY occurred_at_utc ASC`,
        [aeA, poId]
      );
      assert.equal(
        poStateEvents.rows.some((r) => r.from_state === "approved" && r.to_state === "open" && r.actor_user_id === ownerA && Boolean(r.occurred_at_utc)),
        true,
        "PO approved -> open transition must be recorded in document_state_events with actor and timestamp."
      );
      assert.equal(
        poStateEvents.rows.some((r) => r.from_state === "open" && r.to_state === "received" && r.actor_user_id === ownerA && Boolean(r.occurred_at_utc)),
        true,
        "PO open -> received transition must be recorded in document_state_events with actor and timestamp."
      );

      const poAuditLogs = await db.adminExec.query<{ action: string; actor_user_id: string; created_at_utc: Date | string }>(
        `SELECT action, actor_user_id, created_at_utc
         FROM public.audit_logs
         WHERE accounting_entity_id = $1 AND entity_table = 'purchase_orders' AND entity_id = $2`,
        [aeA, poId]
      );
      assert.equal(
        poAuditLogs.rows.some((r) => r.action === "purchase_order.open" && r.actor_user_id === ownerA && Boolean(r.created_at_utc)),
        true,
        "PO transition to open must be recorded in audit_logs with actor and timestamp."
      );
      assert.equal(
        poAuditLogs.rows.some((r) => r.action === "purchase_order.received" && r.actor_user_id === ownerA && Boolean(r.created_at_utc)),
        true,
        "PO transition to received must be recorded in audit_logs with actor and timestamp."
      );

      // Over-invoicing guard against exhausted PO line -> 409
      const overInvRes = await signedPost(app, "tok-e3-owner-a", aeA, "/supplier-invoices", {
        party_link_id: partyIdA,
        fiscal_period_id: fiscalPeriodIdA,
        supplier_reference: "PINV-OVER-01",
        supplier_invoice_date: "2026-04-04",
        issue_date: "2026-04-04",
        due_date: "2026-05-04",
        currency_code: "SAR",
        lines: [{
          line_kind: "asset",
          purchase_order_line_id: assetPoLineId,
          description: "Duplicate Asset Invoice",
          uom_id: uomIdA,
          unit_scale: 2,
          quantity_scaled: "100",
          unit_cost_minor: "5000",
          tax_category: "exempt",
        }],
      });
      assert.equal(overInvRes.status, 409);

      // A-X11 & A-X12 Server-Side Tax Integrity + A-X13 O2C Moving WAVG Valuation & Sales Return
      const wavgItemO2cId = randomUUID();
      const whWavgO2cId = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.items (
           id, accounting_entity_id, sku, name, uom_id, valuation_method,
           inventory_account_id, cogs_account_id, revenue_account_id, is_active
         ) VALUES ($1, $2, 'ITM-O2C-WAVG', 'O2C WAVG Item', $3, 'wavg', $4, $5, $6, true)`,
        [wavgItemO2cId, aeA, uomIdA, glInventoryA, glCogsA, glSalesA]
      );
      await db.adminExec.query(
        `INSERT INTO public.warehouses (
           id, accounting_entity_id, site_id, code, name, status, allow_negative_stock,
           created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
         ) VALUES ($1, $2, $3, 'WH-WAVG-O2C', 'WAVG O2C WH', 'active', false, $4, 'Owner A', $4, 'Owner A')`,
        [whWavgO2cId, aeA, siteA, ownerA]
      );
      const wMov1 = randomUUID();
      const wMov2 = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.stock_movements (
           id, accounting_entity_id, document_number, item_id, warehouse_id, movement_type,
           quantity_scaled, unit_scale, unit_cost_minor, total_cost_minor, journal_entry_id,
           created_by_user_id, created_by_name
         ) VALUES
           ($1, $2, 'WAVG-O2C-1', $3, $4, 'receipt', 100, 2, 400, 400, NULL, $5, 'Owner A'),
           ($6, $2, 'WAVG-O2C-2', $3, $4, 'receipt', 100, 2, 600, 600, NULL, $5, 'Owner A')`,
        [wMov1, aeA, wavgItemO2cId, whWavgO2cId, ownerA, wMov2]
      );
      await db.adminExec.query(
        `INSERT INTO public.inventory_fifo_layers (
           id, accounting_entity_id, warehouse_id, item_id, source_movement_id,
           received_at_utc, initial_qty_scaled, remaining_qty_scaled, unit_scale, unit_cost_minor
         ) VALUES
           ($1, $2, $3, $4, $5, '2026-04-01T09:00:00Z', 100, 100, 2, 400),
           ($6, $2, $3, $4, $7, '2026-04-01T10:00:00Z', 100, 100, 2, 600)`,
        [randomUUID(), aeA, whWavgO2cId, wavgItemO2cId, wMov1, randomUUID(), wMov2]
      );

      // A-X11: Draft sales invoice rejects client-spoofed tax_rate_bps (422) and computes tax from tax_rate_id server-side
      const wavgDraftRes = await signedPost(app, "tok-e3-owner-a", aeA, "/sales-invoices", {
        party_id: partyIdA,
        fiscal_period_id: fiscalPeriodIdA,
        issue_date: "2026-04-04",
        due_date: "2026-05-04",
        currency_code: "SAR",
        exchange_rate: "1.000000",
        lines: [{
          item_id: wavgItemO2cId, warehouse_id: whWavgO2cId, description: "WAVG Unit",
          quantity_scaled: "100", unit_scale: 2, unit_price_minor: "2000", tax_category: "exempt",
        }],
      });
      assert.equal(wavgDraftRes.status, 201);
      const wavgInvId = ((await wavgDraftRes.json()) as any).resource_id as string;

      const spoofSalesPatchPath = `/api/v1/entities/${aeA}/sales-invoices/${wavgInvId}`;
      const spoofSalesPatchBody = {
        lines: [{
          item_id: wavgItemO2cId, warehouse_id: whWavgO2cId, description: "Spoofed tax",
          quantity_scaled: "100", unit_scale: 2, unit_price_minor: "2000", tax_rate_bps: 100,
        }],
      };
      const spoofSalesPatchHash = computeCanonicalRequestHash({
        method: "PATCH", path: spoofSalesPatchPath, accountingEntityId: aeA,
        payload: spoofSalesPatchBody, expectedVersion: 1,
      }).requestHash;
      const spoofSalesRes = await app.request(spoofSalesPatchPath, {
        method: "PATCH",
        headers: {
          Authorization: "Bearer tok-e3-owner-a", "Content-Type": "application/json",
          "Idempotency-Key": `idem-${randomUUID()}`, "X-Request-Hash": spoofSalesPatchHash,
        },
        body: JSON.stringify({
          command_id: randomUUID(), execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
          schema_version: 1, expected_version: 1, payload: spoofSalesPatchBody,
        }),
      });
      assert.equal(spoofSalesRes.status, 422, "PATCH /sales-invoices/:id must reject client tax_rate_bps with 422.");

      const validTaxPatchBody = {
        lines: [{
          item_id: wavgItemO2cId, warehouse_id: whWavgO2cId, description: "WAVG Server-Taxed Unit",
          quantity_scaled: "100", unit_scale: 2, unit_price_minor: "2000", tax_rate_id: taxVatId,
        }],
      };
      const validTaxPatchHash = computeCanonicalRequestHash({
        method: "PATCH", path: spoofSalesPatchPath, accountingEntityId: aeA,
        payload: validTaxPatchBody, expectedVersion: 1,
      }).requestHash;
      const validTaxPatchRes = await app.request(spoofSalesPatchPath, {
        method: "PATCH",
        headers: {
          Authorization: "Bearer tok-e3-owner-a", "Content-Type": "application/json",
          "Idempotency-Key": `idem-${randomUUID()}`, "X-Request-Hash": validTaxPatchHash,
        },
        body: JSON.stringify({
          command_id: randomUUID(), execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
          schema_version: 1, expected_version: 1, payload: validTaxPatchBody,
        }),
      });
      assert.equal(validTaxPatchRes.status, 200);
      const validTaxPatchJson = (await validTaxPatchRes.json()) as any;
      assert.equal(validTaxPatchJson.data.tax_total_minor, "300", "Server must compute 15% of 2000 = 300.");

      // A-X13: Post WAVG invoice -> consumes 100 of 200 pooled @ (400+600)/2 = 500 COGS, consolidates pool to 100 @ 500
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/sales-invoices/${wavgInvId}/validate`, { confirm: true })).status, 200);
      const postWavgSi = await signedPost(app, "tok-e3-owner-a", aeA, `/sales-invoices/${wavgInvId}/post`, { confirm_post: true });
      assert.equal(postWavgSi.status, 200, `WAVG sales invoice post failed: ${await postWavgSi.clone().text()}`);
      const postWavgJson = (await postWavgSi.json()) as any;
      const wavgJeId = postWavgJson.data.journal_entry_id as string;
      assert.equal(postWavgJson.data.total_cost_minor, "500", "WAVG COGS for 100 of (100@400 + 100@600) must equal 500.");

      const wavgPostings = await db.adminExec.query<{ account_id: string; base_amount_minor: string }>(
        `SELECT account_id, base_amount_minor::text FROM public.postings WHERE accounting_entity_id = $1 AND journal_entry_id = $2`,
        [aeA, wavgJeId]
      );
      assert.equal(wavgPostings.rows.reduce((s, r) => s + BigInt(r.base_amount_minor), 0n), 0n, "WAVG JE must balance to 0.");
      assert.equal(wavgPostings.rows.some((r) => r.account_id === glCogsA && r.base_amount_minor === "500"), true);
      assert.equal(wavgPostings.rows.some((r) => r.account_id === glInventoryA && r.base_amount_minor === "-500"), true);

      const remWavgLayers = await db.adminExec.query<{ remaining_qty_scaled: string; unit_cost_minor: string }>(
        `SELECT remaining_qty_scaled::text, unit_cost_minor::text
         FROM public.inventory_fifo_layers
         WHERE accounting_entity_id = $1 AND warehouse_id = $2 AND item_id = $3 AND remaining_qty_scaled > 0`,
        [aeA, whWavgO2cId, wavgItemO2cId]
      );
      assert.equal(remWavgLayers.rows.length, 1);
      assert.equal(remWavgLayers.rows[0]?.remaining_qty_scaled, "100");
      assert.equal(remWavgLayers.rows[0]?.unit_cost_minor, "500");

      // Sales Return of 50 units on WAVG invoice -> restores 250 inventory cost & balanced GL
      const wavgSiDetailRes = await app.request(`/api/v1/entities/${aeA}/sales-invoices/${wavgInvId}`, {
        headers: { Authorization: "Bearer tok-e3-owner-a" },
      });
      const wavgSiLineId = ((await wavgSiDetailRes.json()) as any).data.lines[0].id as string;
      const wavgRetCreate = await signedPost(app, "tok-e3-owner-a", aeA, "/sales-returns", {
        sales_invoice_id: wavgInvId,
        fiscal_period_id: fiscalPeriodIdA,
        return_date: "2026-04-05",
        reason: "Customer WAVG return 50 units",
        lines: [{ sales_invoice_line_id: wavgSiLineId, quantity_scaled: "50", warehouse_id: whWavgO2cId }],
      });
      assert.equal(wavgRetCreate.status, 201, `WAVG return create failed: ${await wavgRetCreate.clone().text()}`);
      const wavgRetId = ((await wavgRetCreate.json()) as any).resource_id as string;
      const wavgRetPost = await signedPost(app, "tok-e3-owner-a", aeA, `/sales-returns/${wavgRetId}/post`, { confirm_post: true });
      assert.equal(wavgRetPost.status, 200, `WAVG return post failed: ${await wavgRetPost.clone().text()}`);
      const wavgRetJeId = ((await wavgRetPost.json()) as any).data.journal_entry_id as string;
      const wavgRetPostings = await db.adminExec.query<{ base_amount_minor: string }>(
        `SELECT base_amount_minor::text FROM public.postings WHERE accounting_entity_id = $1 AND journal_entry_id = $2`,
        [aeA, wavgRetJeId]
      );
      assert.equal(wavgRetPostings.rows.reduce((s, r) => s + BigInt(r.base_amount_minor), 0n), 0n);

      // WAVG fail-closed 409 when allow_negative_stock=true has zero positive cost layers
      const wavgNoCostDraft = await signedPost(app, "tok-e3-owner-a", aeA, "/sales-invoices", {
        party_id: partyIdA,
        fiscal_period_id: fiscalPeriodIdA,
        issue_date: "2026-04-05",
        due_date: "2026-05-05",
        currency_code: "SAR",
        exchange_rate: "1.000000",
        lines: [{
          item_id: itemWavgZeroCostId, warehouse_id: whNegNoCostA, description: "Uncosted WAVG sale",
          quantity_scaled: "100", unit_scale: 2, unit_price_minor: "1000", tax_category: "exempt",
        }],
      });
      assert.equal(wavgNoCostDraft.status, 201);
      const wavgNoCostId = ((await wavgNoCostDraft.json()) as any).resource_id as string;
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/sales-invoices/${wavgNoCostId}/validate`, { confirm: true })).status, 200);
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/sales-invoices/${wavgNoCostId}/post`, { confirm_post: true })).status, 409);

      // A-X12: Supplier invoice rejects client tax_rate_bps (422) and computes tax from tax_rate_id server-side
      const spoofSiRes = await signedPost(app, "tok-e3-owner-a", aeA, "/supplier-invoices", {
        party_link_id: partyIdA,
        fiscal_period_id: fiscalPeriodIdA,
        supplier_reference: "PINV-SPOOF-01",
        supplier_invoice_date: "2026-04-04",
        issue_date: "2026-04-04",
        due_date: "2026-05-04",
        currency_code: "SAR",
        lines: [{
          line_kind: "service",
          description: "Spoofed P2P tax",
          unit_scale: 0,
          quantity_scaled: "1",
          unit_cost_minor: "1000",
          tax_rate_bps: 100,
        }],
      });
      assert.equal(spoofSiRes.status, 422, "POST /supplier-invoices must reject client tax_rate_bps with 422.");

      const serverTaxSiRes = await signedPost(app, "tok-e3-owner-a", aeA, "/supplier-invoices", {
        party_link_id: partyIdA,
        fiscal_period_id: fiscalPeriodIdA,
        supplier_reference: "PINV-TAX-OK-01",
        supplier_invoice_date: "2026-04-04",
        issue_date: "2026-04-04",
        due_date: "2026-05-04",
        currency_code: "SAR",
        lines: [{
          line_kind: "service",
          description: "Server-computed P2P tax",
          unit_scale: 0,
          quantity_scaled: "1",
          unit_cost_minor: "2000",
          tax_rate_id: taxVatId,
        }],
      });
      assert.equal(serverTaxSiRes.status, 201);
      assert.equal(((await serverTaxSiRes.json()) as any).data.grand_total_minor, "2300");

      // M13 Supplier Invoice Installment Settlement -> Real M28 Supplier Payment + Posting + Payable Allocation + Source RBAC (403)
      const apSchedCreate = await signedPost(app, "tok-e3-owner-a", aeA, "/installment-schedules", {
        source_table: "supplier_invoices",
        source_id: invThreeWayId,
        installment_no: 1,
        due_date: "2026-04-20",
        currency_code: "SAR",
        amount_due_minor: "3000",
      });
      assert.equal(apSchedCreate.status, 201);
      const apSchedId = ((await apSchedCreate.json()) as any).resource_id as string;

      // Operator has cash_receipt.create but NOT payment.create -> 403 on supplier_invoices installment!
      const opPayAp = await signedPost(app, "tok-e3-operator-a", aeA, `/installment-schedules/${apSchedId}/pay`, {
        amount_paid_minor: "3000",
        fiscal_period_id: fiscalPeriodIdA,
        payment_date: "2026-04-04",
        cash_account_id: cashAcctA,
      });
      assert.equal(opPayAp.status, 403, "Operator without payment.create must receive 403 on supplier_invoices installment.");

      const apPayKey = `ap-inst-${randomUUID()}`;
      const ownerPayAp = await signedPost(app, "tok-e3-owner-a", aeA, `/installment-schedules/${apSchedId}/pay`, {
        amount_paid_minor: "3000",
        fiscal_period_id: fiscalPeriodIdA,
        payment_date: "2026-04-04",
        cash_account_id: cashAcctA,
      }, apPayKey);
      assert.equal(ownerPayAp.status, 201, `Owner AP installment pay failed: ${await ownerPayAp.clone().text()}`);
      const ownerPayApJson = (await ownerPayAp.json()) as any;
      assert.equal(ownerPayApJson.data.status, "allocated");
      assert.equal(ownerPayApJson.data.m28_document_table, "supplier_payments");

      // Idempotent replay with same key returns 200 without duplicate M28 supplier payment
      const ownerPayApReplay = await signedPost(app, "tok-e3-owner-a", aeA, `/installment-schedules/${apSchedId}/pay`, {
        amount_paid_minor: "3000",
        fiscal_period_id: fiscalPeriodIdA,
        payment_date: "2026-04-04",
        cash_account_id: cashAcctA,
      }, apPayKey);
      assert.equal(ownerPayApReplay.status, 200);
      assert.equal(((await ownerPayApReplay.json()) as any).data.m28_document_id, ownerPayApJson.data.m28_document_id);

      const apLinkFinal = await db.adminExec.query<{
        status: string;
        m28_document_table: string | null;
        m28_document_id: string | null;
        allocated_at_utc: Date | string | null;
      }>(
        `SELECT status, m28_document_table, m28_document_id, allocated_at_utc
         FROM public.installment_m28_links
         WHERE accounting_entity_id = $1 AND id = $2`,
        [aeA, ownerPayApJson.data.link_id]
      );
      assert.equal(apLinkFinal.rows[0]?.status, "allocated");
      assert.equal(apLinkFinal.rows[0]?.m28_document_table, "supplier_payments");
      assert.equal(apLinkFinal.rows[0]?.m28_document_id, ownerPayApJson.data.m28_document_id);
      assert.ok(apLinkFinal.rows[0]?.allocated_at_utc, "AP link allocated_at_utc must be persisted in PostgreSQL.");

      const apSchedFinal = await db.adminExec.query<{ amount_paid_minor: string; status: string }>(
        `SELECT amount_paid_minor::text, status FROM public.installment_schedules WHERE accounting_entity_id = $1 AND id = $2`,
        [aeA, apSchedId]
      );
      assert.equal(apSchedFinal.rows[0]?.amount_paid_minor, "3000");
      assert.equal(apSchedFinal.rows[0]?.status, "paid");

      // 4) A-X09 Concurrency test: Promise.all concurrent receipt claims on the same purchase_order_line_id -> [201, 409]
      const poRaceCreate = await signedPost(app, "tok-e3-owner-a", aeA, "/purchase-orders", {
        party_link_id: partyIdA,
        order_date: "2026-04-04",
        currency_code: "SAR",
        grand_total_minor: "1000",
        lines: [{
          line_kind: "stock",
          description: "Concurrent PO Stock Line",
          item_id: itemFifoIdA,
          warehouse_id: whIdA,
          uom_id: uomIdA,
          qty_ordered_scaled: "100",
          unit_cost_minor: "1000",
        }],
      });
      assert.equal(poRaceCreate.status, 201);
      const poRaceJson = (await poRaceCreate.json()) as any;
      const poRaceId = poRaceJson.resource_id as string;
      const poRaceLineId = poRaceJson.data.lines[0].id as string;
      assert.equal((await signedPost(app, "tok-e3-owner-a", aeA, `/purchase-orders/${poRaceId}/transition`, { target_status: "approved" })).status, 200);

      const grRacePayload = {
        party_link_id: partyIdA,
        purchase_order_id: poRaceId,
        warehouse_id: whIdA,
        fiscal_period_id: fiscalPeriodIdA,
        receipt_date: "2026-04-04",
        currency_code: "SAR",
        lines: [{
          purchase_order_line_id: poRaceLineId,
          item_id: itemFifoIdA,
          uom_id: uomIdA,
          received_qty_scaled: "60",
          unit_cost_minor: "1000",
        }],
      };
      const [grR1, grR2] = await Promise.all([
        signedPost(app, "tok-e3-owner-a", aeA, "/goods-receipts", grRacePayload),
        signedPost(app, "tok-e3-owner-a", aeA, "/goods-receipts", grRacePayload),
      ]);
      const grRaceStatuses = [grR1.status, grR2.status].sort((a, b) => a - b);
      assert.deepEqual(grRaceStatuses, [201, 409], `Expected [201, 409] for concurrent PO GR claims, got ${grR1.status}, ${grR2.status}`);

      // M56 Encrypted Backup Jobs & Non-Destructive Restore Verification (RBAC, Idempotency, Tamper Detection, RLS)
      const opBakDenied = await signedPost(app, "tok-e3-operator-a", aeA, "/backup-jobs", { notes: "Op attempt" });
      assert.equal(opBakDenied.status, 403, "Operator must receive 403 on POST /backup-jobs");
      const viewBakListDenied = await app.request(`/api/v1/entities/${aeA}/backup-jobs`, {
        headers: { Authorization: "Bearer tok-e3-viewer-a" },
      });
      assert.equal(viewBakListDenied.status, 403, "Viewer must receive 403 on GET /backup-jobs");

      // Admin has export.backup.export (201/200) but NOT export.backup.restore (403 on verify-restore)
      const adminBakKey = `m56-admin-${randomUUID()}`;
      const adminBakRes = await signedPost(app, "tok-e3-admin-a", aeA, "/backup-jobs", { notes: "Admin export snapshot" }, adminBakKey);
      assert.equal(adminBakRes.status, 201, `Admin POST /backup-jobs failed: ${await adminBakRes.clone().text()}`);
      const adminBakJson = (await adminBakRes.json()) as any;
      const adminBakJobId = adminBakJson.resource_id as string;
      assert.equal(adminBakJson.data.encryption_alg, "aes-256-gcm");
      assert.equal(adminBakJson.data.verification_status, "unverified");
      assert.equal(adminBakJson.data.ledger_fingerprint?.balanced, true);
      assert.equal("ciphertext_b64" in adminBakJson.data, false, "Backup response must never leak raw ciphertext");
      assert.equal("iv_b64" in adminBakJson.data, false, "Backup response must never leak IV");
      assert.equal("auth_tag_b64" in adminBakJson.data, false, "Backup response must never leak GCM auth tag");

      const adminVerifyDenied = await signedPost(app, "tok-e3-admin-a", aeA, `/backup-jobs/${adminBakJobId}/verify-restore`, {});
      assert.equal(adminVerifyDenied.status, 403, "Admin without export.backup.restore must receive 403");

      // Idempotency replay on POST /backup-jobs returns 200 with same jobId
      const adminBakReplay = await signedPost(app, "tok-e3-admin-a", aeA, "/backup-jobs", { notes: "Admin export snapshot" }, adminBakKey);
      assert.equal(adminBakReplay.status, 200);
      assert.equal(((await adminBakReplay.json()) as any).resource_id, adminBakJobId);

      // Owner creates backup + lists + verifies non-destructive restore
      const ownerBakRes = await signedPost(app, "tok-e3-owner-a", aeA, "/backup-jobs", { notes: "Owner verified backup" });
      assert.equal(ownerBakRes.status, 201);
      const ownerBakJobId = ((await ownerBakRes.json()) as any).resource_id as string;

      // Completeness: every entity-scoped table (minus documented exclusions) is in the snapshot.
      const scopedTables = await db.adminExec.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.columns
          WHERE table_schema = 'public' AND column_name = 'accounting_entity_id'
            AND table_name IN (SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE')
            AND table_name NOT IN ('backup_jobs', 'notifications', 'notification_preferences')`
      );
      const snapshotCounts = adminBakJson.data.row_counts as Record<string, number>;
      for (const { table_name } of scopedTables.rows) {
        assert.ok(table_name in snapshotCounts, `Backup snapshot is missing table ${table_name}`);
      }
      const invoiceLineCount = await db.adminExec.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM public.sales_invoice_lines WHERE accounting_entity_id = $1`,
        [aeA]
      );
      assert.ok(Number(invoiceLineCount.rows[0]?.cnt) > 0, "Expected seeded sales invoice lines");
      assert.equal(snapshotCounts["sales_invoice_lines"], Number(invoiceLineCount.rows[0]?.cnt));
      const partyLinkCount = await db.adminExec.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM public.accounting_entity_party_links WHERE accounting_entity_id = $1`,
        [aeA]
      );
      assert.equal(snapshotCounts["workspace_party_identities"], Number(partyLinkCount.rows[0]?.cnt));
      const sameWorkspacePartyCount = await db.adminExec.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
           FROM public.workspace_party_identities
          WHERE workspace_id = (SELECT workspace_id FROM public.accounting_entities WHERE id = $1)`,
        [aeA]
      );
      assert.equal(sameWorkspacePartyCount.rows[0]?.cnt, "4"); // three seeded identities + one successful CRM new-party conversion
      assert.equal(partyLinkCount.rows[0]?.cnt, "3"); // two seeded AE-A links + one successful CRM new-party link
      assert.ok(
        snapshotCounts["workspace_party_identities"] < Number(sameWorkspacePartyCount.rows[0]?.cnt),
        "AE A backup must exclude the same-workspace identity linked only to AE B"
      );

      const listBakRes = await app.request(`/api/v1/entities/${aeA}/backup-jobs`, {
        headers: { Authorization: "Bearer tok-e3-owner-a" },
      });
      assert.equal(listBakRes.status, 200);
      assert.ok(((await listBakRes.json()) as any).data.items.length >= 2);

      const getBakRes = await app.request(`/api/v1/entities/${aeA}/backup-jobs/${ownerBakJobId}`, {
        headers: { Authorization: "Bearer tok-e3-owner-a" },
      });
      assert.equal(getBakRes.status, 200);
      assert.equal(((await getBakRes.json()) as any).data.id, ownerBakJobId);

      const verifyOk = await signedPost(app, "tok-e3-owner-a", aeA, `/backup-jobs/${ownerBakJobId}/verify-restore`, {
        notes: "Audit dry-run verification",
      });
      assert.equal(verifyOk.status, 200, `Owner verify-restore failed: ${await verifyOk.clone().text()}`);
      const verifyOkJson = (await verifyOk.json()) as any;
      assert.equal(verifyOkJson.data.verification_status, "verified");
      assert.equal(verifyOkJson.data.non_destructive, true);
      assert.ok(verifyOkJson.data.verified_at_utc);
      assert.equal(verifyOkJson.data.ledger_fingerprint?.balanced, true);

      // Cross-tenant isolation: Tenant B cannot inspect or verify AE A's backup job
      const crossBakGet = await app.request(`/api/v1/entities/${aeB}/backup-jobs/${ownerBakJobId}`, {
        headers: { Authorization: "Bearer tok-e3-owner-b" },
      });
      assert.equal(crossBakGet.status, 404);
      const crossBakVerify = await signedPost(app, "tok-e3-owner-b", aeB, `/backup-jobs/${ownerBakJobId}/verify-restore`, {});
      assert.equal(crossBakVerify.status, 404);

      // Tamper detection (fail-closed 409 BACKUP_TAMPER_DETECTED) without modifying live ledger
      await db.adminExec.query(
        `UPDATE public.backup_jobs SET ciphertext_b64 = 'AAAA' WHERE accounting_entity_id = $1 AND id = $2`,
        [aeA, adminBakJobId]
      );
      const tamperRes = await signedPost(app, "tok-e3-owner-a", aeA, `/backup-jobs/${adminBakJobId}/verify-restore`, {});
      assert.equal(tamperRes.status, 409, `Expected 409 BACKUP_TAMPER_DETECTED, got ${tamperRes.status}`);

      // Tenant B RLS isolation check
      for (const path of ["/quotations", "/sales-orders", "/purchase-orders", "/pos/sessions", "/recurring-templates", "/price-tiers", "/backup-jobs"]) {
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
        lines: [{
          item_id: itemIdA,
          warehouse_id: whIdA,
          qty_scaled: "100",
          unit_price_minor: "12000",
          tax_category: "exempt",
        }],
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
        lines: [{ item_id: itemIdA, warehouse_id: whIdA, qty_scaled: "400", unit_price_minor: "10000", tax_category: "exempt" }],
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
      assert.equal(remStock.rows[0]?.qty, "200");
    } finally {
      await db.close();
    }
  });
});
