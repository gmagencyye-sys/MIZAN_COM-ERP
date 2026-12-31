import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { computeCanonicalRequestHash } from "../src/contracts/canonical-hash.js";
import type { ApprovalDocumentType } from "../src/contracts/v1-closure-schemas.js";
import {
  DEFAULT_MIGRATIONS_DIR,
  listMigrationFiles,
  runForwardOnlyMigrations,
  type SqlExecutor,
} from "../src/db/pg-migrator.js";
import {
  createPgMembershipStore,
  createPgPersistencePort,
  type PgSessionRunner,
} from "../src/db/pg-repository.js";
import { createMizanBackendApp } from "../src/http/app.js";
import { withTenantAppTransaction } from "../src/db/pg-repository.js";
import type { TokenVerifier, VerifiedTokenClaims } from "../src/security/trusted-context.js";
import { createIsolatedDb as createSharedIsolatedDb } from "./isolated-db.js";
import { runWithIdentity, setVerifiedIdentity } from "../src/security/identity-context.js";

/**
 * MIZAN ERP — M45 Final Acceptance, Partial-Failure Recovery & Concurrency Suite
 *
 * Covers:
 * 1. Table-driven end-to-end approval acceptance across ALL 8 approval document types
 *    (live domain_document AND approval_instance flows, exact domain/inventory/GL effects,
 *    RBAC, tenant/entity RLS isolation, self-approval block, idempotency replay, duplicate guard).
 * 2. Exact rejection coverage: 3 natively supported types + 5 fail-closed blocked types (409 REJECTION_NOT_SUPPORTED).
 * 3. Fault-injected partial-failure recovery after Step 2 domain commit (before Step 3 approval/audit/idempotency commit),
 *    including Case A pre-synced approval_instances, direct domain_document recovery, 128-char key collision protection,
 *    cross-actor/cross-decision fail-closed rejection, and repeated retries with zero duplicate domain/audit side effects.
 * 4. Concurrency test: TRUE 2-connection parallel Promise.all (approve vs reject) when DATABASE_URL is set (TCP PG16/17 CI);
 *    safe non-deadlocking sequential competing-decision test on single-connection local embedded PGlite.
 */

const createIsolatedDb = (label: string) =>
  createSharedIsolatedDb("m45", label, { ensureRolesOnPglite: true, poolMax: 10 });

function createMapTokenVerifier(claimsMap: Record<string, VerifiedTokenClaims>): TokenVerifier {
  return {
    async verifyBearerToken(token: string) {
      const hit = claimsMap[token];
      if (!hit) throw new Error("UNKNOWN_TEST_TOKEN");
      return hit;
    },
  };
}

function createFaultInjectingRunner(
  inner: PgSessionRunner,
  shouldFail: (sql: string) => boolean
): PgSessionRunner {
  return {
    async query(text, params) {
      if (shouldFail(text)) {
        throw new Error("INJECTED_STEP3_PARTIAL_FAILURE");
      }
      return inner.query(text, params);
    },
    async withTransaction<T>(fn: (client: SqlExecutor) => Promise<T>): Promise<T> {
      return inner.withTransaction(async (client) => {
        const wrapped: SqlExecutor = {
          async query(text, params) {
            if (shouldFail(text)) {
              throw new Error("INJECTED_STEP3_PARTIAL_FAILURE");
            }
            return client.query(text, params);
          },
          exec: (sql) => client.exec(sql),
        };
        return fn(wrapped);
      });
    },
  };
}

interface SeedEnv {
  readonly ownerA: string;
  readonly checkerA: string;
  readonly checkerA2: string;
  readonly viewerA: string;
  readonly ownerB: string;
  readonly wsA: string;
  readonly wsB: string;
  readonly aeA: string;
  readonly aeB: string;
  readonly siteA: string;
  readonly siteB: string;
  readonly fpA: string;
  readonly supLinkA: string;
  readonly expAccA: string;
  readonly invAccA: string;
  readonly cogsAccA: string;
  readonly revAccA: string;
  readonly apAccA: string;
  readonly whFromA: string;
  readonly whToA: string;
  readonly uomA: string;
  readonly itemA: string;
}

async function seedBaseTenant(adminExec: SqlExecutor, tag: string): Promise<SeedEnv> {
  const ownerA = randomUUID();
  const checkerA = randomUUID();
  const checkerA2 = randomUUID();
  const viewerA = randomUUID();
  const ownerB = randomUUID();
  const wsA = randomUUID();
  const wsB = randomUUID();
  const aeA = randomUUID();
  const aeB = randomUUID();
  const leA = randomUUID();
  const leB = randomUUID();
  const siteA = randomUUID();
  const siteB = randomUUID();
  const fpA = randomUUID();
  const wpSup = randomUUID();
  const supLinkA = randomUUID();
  const expAccA = randomUUID();
  const invAccA = randomUUID();
  const cogsAccA = randomUUID();
  const revAccA = randomUUID();
  const apAccA = randomUUID();
  const whFromA = randomUUID();
  const whToA = randomUUID();
  const uomA = randomUUID();
  const itemA = randomUUID();

  await adminExec.query(
    `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
     VALUES
       ($1, $6, $11, 'M45 Owner A', $16, 'active'),
       ($2, $7, $12, 'M45 Checker A', $17, 'active'),
       ($3, $8, $13, 'M45 Checker A2', $18, 'active'),
       ($4, $9, $14, 'M45 Viewer A', $19, 'active'),
       ($5, $10, $15, 'M45 Owner B', $20, 'active')`,
    [
      ownerA, checkerA, checkerA2, viewerA, ownerB,
      `fb-${tag}-oa`, `fb-${tag}-ca`, `fb-${tag}-ca2`, `fb-${tag}-va`, `fb-${tag}-ob`,
      `${tag}_oa`, `${tag}_ca`, `${tag}_ca2`, `${tag}_va`, `${tag}_ob`,
      `${tag}.oa@m45.test`, `${tag}.ca@m45.test`, `${tag}.ca2@m45.test`, `${tag}.va@m45.test`, `${tag}.ob@m45.test`,
    ]
  );

  await adminExec.query(
    `INSERT INTO public.workspaces (id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
     VALUES
       ($1, 'organization', 'M45 WS A', $3, 'M45 Owner A', $3, 'M45 Owner A'),
       ($2, 'organization', 'M45 WS B', $4, 'M45 Owner B', $4, 'M45 Owner B')`,
    [wsA, wsB, ownerA, ownerB]
  );
  await adminExec.query(
    `INSERT INTO public.accounting_entities (id, workspace_id, entity_type, display_name, setup_state, base_currency_code, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
     VALUES
       ($1, $3, 'business', 'M45 Alpha Co', 'configured', 'SAR', $5, 'M45 Owner A', $5, 'M45 Owner A'),
       ($2, $4, 'business', 'M45 Beta Co', 'configured', 'SAR', $6, 'M45 Owner B', $6, 'M45 Owner B')`,
    [aeA, aeB, wsA, wsB, ownerA, ownerB]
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
    `INSERT INTO public.legal_entities (id, workspace_id, legal_name, country_code)
     VALUES ($1, $3, 'M45 Alpha LLC', 'SA'), ($2, $4, 'M45 Beta LLC', 'SA')`,
    [leA, leB, wsA, wsB]
  );
  await adminExec.query(
    `INSERT INTO public.accounting_entity_legal_entity_links (accounting_entity_id, legal_entity_id)
     VALUES ($1, $2), ($3, $4)`,
    [aeA, leA, aeB, leB]
  );
  await adminExec.query(
    `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, is_main, is_active)
     VALUES ($1, $3, 'HQ-A', 'HQ Alpha', true, true), ($2, $4, 'HQ-B', 'HQ Beta', true, true)`,
    [siteA, siteB, aeA, aeB]
  );
  await adminExec.query(
    `INSERT INTO public.accounting_entity_memberships (accounting_entity_id, principal_id, role_code, status)
     VALUES
       ($1, $3, 'owner', 'active'),
       ($1, $4, 'admin', 'active'),
       ($1, $5, 'admin', 'active'),
       ($1, $6, 'viewer', 'active'),
       ($2, $7, 'owner', 'active')`,
    [aeA, aeB, ownerA, checkerA, checkerA2, viewerA, ownerB]
  );
  await adminExec.query(
    `INSERT INTO public.fiscal_periods (id, accounting_entity_id, code, name, start_date, end_date, status, version)
     VALUES ($1, $2, '2026-02', 'Feb 2026', '2026-02-01', '2026-02-28', 'open', 1)`,
    [fpA, aeA]
  );
  await adminExec.query(
    `INSERT INTO public.ledger_accounts (id, accounting_entity_id, code, name, account_class, normal_side, currency_code, is_postable, is_fx_position, is_active, version)
     VALUES
       ($1, $6, '1300', 'Inventory', 'asset', 'debit', 'SAR', true, false, true, 1),
       ($2, $6, '2100', 'AP Control', 'liability', 'credit', 'SAR', true, false, true, 1),
       ($3, $6, '4100', 'Sales Revenue', 'revenue', 'credit', 'SAR', true, false, true, 1),
       ($4, $6, '5100', 'COGS', 'expense', 'debit', 'SAR', true, false, true, 1),
       ($5, $6, '5200', 'Operating Expense', 'expense', 'debit', 'SAR', true, false, true, 1)`,
    [invAccA, apAccA, revAccA, cogsAccA, expAccA, aeA]
  );
  await adminExec.query(
    `INSERT INTO public.workspace_party_identities (id, workspace_id, display_name) VALUES ($1, $2, 'M45 Supplier')`,
    [wpSup, wsA]
  );
  await adminExec.query(
    `INSERT INTO public.accounting_entity_party_links (id, accounting_entity_id, workspace_party_id, party_kind, code, credit_limit_minor, currency_code, control_account_id)
     VALUES ($1, $2, $3, 'supplier', 'SUP-M45', 500000, 'SAR', $4)`,
    [supLinkA, aeA, wpSup, apAccA]
  );
  await adminExec.query(
    `INSERT INTO public.warehouses (id, accounting_entity_id, site_id, code, name, status, allow_negative_stock, version, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
     VALUES
       ($1, $3, $4, 'WH-SRC', 'Source WH', 'active', false, 1, $5, 'M45 Owner A', $5, 'M45 Owner A'),
       ($2, $3, $4, 'WH-DST', 'Dest WH', 'active', false, 1, $5, 'M45 Owner A', $5, 'M45 Owner A')`,
    [whFromA, whToA, aeA, siteA, ownerA]
  );
  await adminExec.query(
    `INSERT INTO public.units_of_measure (id, accounting_entity_id, code, name, unit_scale)
     VALUES ($1, $2, 'EA', 'Each', 2)`,
    [uomA, aeA]
  );
  await adminExec.query(
    `INSERT INTO public.items (id, accounting_entity_id, sku, name, uom_id, valuation_method, inventory_account_id, cogs_account_id, revenue_account_id, is_active)
     VALUES ($1, $2, 'SKU-M45', 'Widget M45', $3, 'fifo', $4, $5, $6, true)`,
    [itemA, aeA, uomA, invAccA, cogsAccA, revAccA]
  );
  await adminExec.query(
    `INSERT INTO public.warehouse_stock (accounting_entity_id, warehouse_id, item_id, on_hand_qty_scaled, reserved_qty_scaled)
     VALUES ($1, $2, $3, 1000, 0)`,
    [aeA, whFromA, itemA]
  );

  return {
    ownerA, checkerA, checkerA2, viewerA, ownerB,
    wsA, wsB, aeA, aeB, siteA, siteB, fpA, supLinkA,
    expAccA, invAccA, cogsAccA, revAccA, apAccA,
    whFromA, whToA, uomA, itemA,
  };
}

function buildApp(runner: PgSessionRunner, tag: string) {
  const tokenVerifier = createMapTokenVerifier({
    "tok-m45-owner-a": { firebaseUid: `fb-${tag}-oa`, email: `${tag}.oa@m45.test`, signInProvider: "password" },
    "tok-m45-checker-a": { firebaseUid: `fb-${tag}-ca`, email: `${tag}.ca@m45.test`, signInProvider: "password" },
    "tok-m45-checker-a2": { firebaseUid: `fb-${tag}-ca2`, email: `${tag}.ca2@m45.test`, signInProvider: "password" },
    "tok-m45-viewer-a": { firebaseUid: `fb-${tag}-va`, email: `${tag}.va@m45.test`, signInProvider: "password" },
    "tok-m45-owner-b": { firebaseUid: `fb-${tag}-ob`, email: `${tag}.ob@m45.test`, signInProvider: "password" },
  });
  const app = createMizanBackendApp({
    tokenVerifier,
    membershipStore: createPgMembershipStore(runner),
    persistence: createPgPersistencePort(runner),
    clock: { nowUtcIso: () => "2026-03-01T12:00:00.000Z" },
  });
  return async function api(
    method: "GET" | "POST" | "PATCH" | "PUT",
    path: string,
    aeId: string,
    token: string,
    payload?: Record<string, unknown>,
    idemKey?: string,
    expectedVersion?: number
  ) {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (idemKey) headers["Idempotency-Key"] = idemKey;
    if (payload !== undefined) {
      headers["Content-Type"] = "application/json";
      if (method !== "GET") {
        const { requestHash } = computeCanonicalRequestHash({
          method,
          path: path.split("?")[0]!,
          accountingEntityId: aeId,
          payload: payload["command_id"] ? (payload["payload"] as Record<string, unknown>) : payload,
          ...(expectedVersion !== undefined ? { expectedVersion } : {}),
        });
        headers["X-Request-Hash"] = requestHash;
      }
    }
    const res = await app.request(path, {
      method,
      headers,
      ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
    });
    const json = (await res.json()) as Record<string, unknown>;
    return { status: res.status, json };
  };
}

async function seedPendingDoc(
  adminExec: SqlExecutor,
  env: SeedEnv,
  docType: ApprovalDocumentType,
  suffix: string
): Promise<string> {
  const id = randomUUID();
  const hash = "c".repeat(64);
  switch (docType) {
    case "supplier_invoice":
      await adminExec.query(
        `INSERT INTO public.supplier_invoices (
           id, accounting_entity_id, site_id, document_number, status, workflow_status, party_link_id, fiscal_period_id,
           issue_date, due_date, currency_code, exchange_rate, subtotal_minor, tax_total_minor, grand_total_minor,
           idempotency_key, request_hash, entity_name_snapshot, version,
           created_by_user_id, created_by_name, created_by_role, updated_by_user_id, updated_by_name
         ) VALUES (
           $1, $2, $3, $4, 'draft', 'matched', $5, $6,
           '2026-02-10', '2026-03-10', 'SAR', 1.000000, 4000, 0, 4000,
           $7, $8, 'M45 Alpha Co', 1,
           $9, 'M45 Owner A', 'owner', $9, 'M45 Owner A'
         )`,
        [id, env.aeA, env.siteA, `PINV-${suffix}`, env.supLinkA, env.fpA, `idem-pinv-${suffix}`, hash, env.ownerA]
      );
      return id;
    case "supplier_payment":
      await adminExec.query(
        `INSERT INTO public.payments (
           id, accounting_entity_id, site_id, document_number, party_link_id, payment_date,
           currency_code, exchange_rate, amount_minor, status, workflow_status,
           idempotency_key, request_hash, version,
           created_by_user_id, created_by_name, created_by_role, updated_by_user_id, updated_by_name
         ) VALUES (
           $1, $2, $3, $4, $5, '2026-02-11',
           'SAR', 1.000000, 2500, 'draft', 'submitted',
           $6, $7, 1,
           $8, 'M45 Owner A', 'owner', $8, 'M45 Owner A'
         )`,
        [id, env.aeA, env.siteA, `PAY-${suffix}`, env.supLinkA, `idem-pay-${suffix}`, hash, env.ownerA]
      );
      return id;
    case "stock_transfer":
      await adminExec.query(
        `INSERT INTO public.stock_transfers (
           id, accounting_entity_id, document_number, from_warehouse_id, to_warehouse_id,
           status, workflow_status, transfer_date, version, created_by_user_id
         ) VALUES ($1, $2, $3, $4, $5, 'draft', 'draft', '2026-02-12', 1, $6)`,
        [id, env.aeA, `TRF-${suffix}`, env.whFromA, env.whToA, env.ownerA]
      );
      await adminExec.query(
        `INSERT INTO public.stock_transfer_lines (
           id, accounting_entity_id, stock_transfer_id, line_no, item_id, uom_id, unit_scale, requested_qty_scaled
         ) VALUES ($1, $2, $3, 1, $4, $5, 2, 100)`,
        [randomUUID(), env.aeA, id, env.itemA, env.uomA]
      );
      return id;
    case "expense_claim":
      await adminExec.query(
        `INSERT INTO public.expenses (
           id, accounting_entity_id, document_number, fiscal_period_id, expense_date,
           expense_account_id, currency_code, amount_minor, tax_minor, status, description, version, created_by_user_id
         ) VALUES ($1, $2, $3, $4, '2026-02-13', $5, 'SAR', 1800, 0, 'submitted', 'Travel Expense', 1, $6)`,
        [id, env.aeA, `EXP-${suffix}`, env.fpA, env.expAccA, env.ownerA]
      );
      return id;
    case "depreciation_run":
      await adminExec.query(
        `INSERT INTO public.depreciation_runs (
           id, accounting_entity_id, document_number, fiscal_period_id, run_date,
           total_depreciation_minor, status, workflow_status, version, created_by_user_id, created_by_name, created_by_role
         ) VALUES ($1, $2, $3, $4, '2026-02-28', 1200, 'preview', 'calculated', 1, $5, 'M45 Owner A', 'owner')`,
        [id, env.aeA, `DEP-${suffix}`, env.fpA, env.ownerA]
      );
      return id;
    case "fx_revaluation":
      await adminExec.query(
        `INSERT INTO public.fx_revaluation_batches (
           id, accounting_entity_id, document_number, fiscal_period_id, revaluation_date, exchange_rate_date,
           status, total_gain_loss_base_minor, idempotency_key, request_hash, version, entity_name_snapshot,
           created_by_user_id, created_by_name, created_by_role
         ) VALUES ($1, $2, $3, $4, '2026-02-28', '2026-02-28', 'calculated', 350, $5, $6, 1, 'M45 Alpha Co', $7, 'M45 Owner A', 'owner')`,
        [id, env.aeA, `FXB-${suffix}`, env.fpA, `idem-fxb-${suffix}`, hash, env.ownerA]
      );
      return id;
    case "remittance_change_request":
      await adminExec.query(
        `INSERT INTO public.supplier_remittance_change_requests (
           id, accounting_entity_id, party_link_id, status,
           proposed_bank_name, proposed_account_masked, proposed_beneficiary_name,
           reason, requested_by_user_id, requested_by_name
         ) VALUES ($1, $2, $3, 'pending', 'Al Rajhi Bank', '****1234', 'M45 Supplier LLC', $4, $5, 'M45 Owner A')`,
        [id, env.aeA, env.supLinkA, `Update bank ${suffix}`, env.ownerA]
      );
      return id;
    case "exchange_rate_proposal":
      await adminExec.query(
        `INSERT INTO public.exchange_rate_proposals (
           id, accounting_entity_id, document_number, from_currency, to_currency,
           effective_date, proposed_rate, source, status,
           proposed_by_user_id, proposed_by_name, idempotency_key, request_hash
         ) VALUES ($1, $2, $3, 'USD', 'SAR', '2026-02-20', 3.750000, 'manual', 'pending', $4, 'M45 Owner A', $5, $6)`,
        [id, env.aeA, `FXP-${suffix}`, env.ownerA, `idem-fxp-${suffix}`, hash]
      );
      return id;
  }
}

describe("M45 Final Acceptance, Partial-Failure Recovery & Concurrency (PostgreSQL / PGlite)", () => {
  it("1) Table-driven approval acceptance for ALL 8 document types (domain_document & approval_instance flows, exact domain/inventory/GL impact, RBAC, RLS, idempotency replay)", async () => {
    const db = await createIsolatedDb("all8");
    try {
      assert.equal(listMigrationFiles(DEFAULT_MIGRATIONS_DIR).length, 42);
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      const env = await seedBaseTenant(db.adminExec, "a8");
      const api = buildApp(db.runner, "a8");

      const cases: ReadonlyArray<{
        docType: ApprovalDocumentType;
        useApprovalInstance: boolean;
        expectedWorkflowAfter: string;
        assertDomainEffect: (docId: string) => Promise<void>;
      }> = [
        {
          docType: "supplier_invoice",
          useApprovalInstance: false,
          expectedWorkflowAfter: "approved",
          assertDomainEffect: async (docId) => {
            const r = await db.adminExec.query<{ status: string; workflow_status: string; approved_by_user_id: string }>(
              `SELECT status, workflow_status, approved_by_user_id FROM public.supplier_invoices WHERE id = $1`,
              [docId]
            );
            assert.equal(r.rows[0]?.status, "draft");
            assert.equal(r.rows[0]?.workflow_status, "approved");
            assert.equal(r.rows[0]?.approved_by_user_id, env.checkerA);
          },
        },
        {
          docType: "supplier_payment",
          useApprovalInstance: true,
          expectedWorkflowAfter: "approved",
          assertDomainEffect: async (docId) => {
            const r = await db.adminExec.query<{ status: string; workflow_status: string; approved_by_user_id: string }>(
              `SELECT status, workflow_status, approved_by_user_id FROM public.payments WHERE id = $1`,
              [docId]
            );
            assert.equal(r.rows[0]?.status, "draft");
            assert.equal(r.rows[0]?.workflow_status, "approved");
            assert.equal(r.rows[0]?.approved_by_user_id, env.checkerA);
          },
        },
        {
          docType: "stock_transfer",
          useApprovalInstance: true,
          expectedWorkflowAfter: "reserved",
          assertDomainEffect: async (docId) => {
            const tr = await db.adminExec.query<{ workflow_status: string; approved_by_user_id: string }>(
              `SELECT workflow_status, approved_by_user_id FROM public.stock_transfers WHERE id = $1`,
              [docId]
            );
            assert.equal(tr.rows[0]?.workflow_status, "reserved");
            assert.equal(tr.rows[0]?.approved_by_user_id, env.checkerA);
            const ws = await db.adminExec.query<{ on_hand: string; reserved: string }>(
              `SELECT on_hand_qty_scaled::text AS on_hand, reserved_qty_scaled::text AS reserved
               FROM public.warehouse_stock WHERE accounting_entity_id = $1 AND warehouse_id = $2 AND item_id = $3`,
              [env.aeA, env.whFromA, env.itemA]
            );
            assert.equal(ws.rows[0]?.on_hand, "1000");
            assert.equal(ws.rows[0]?.reserved, "100", "Approving stock_transfer must reserve exact requested qty once");
          },
        },
        {
          docType: "expense_claim",
          useApprovalInstance: true,
          expectedWorkflowAfter: "approved",
          assertDomainEffect: async (docId) => {
            const r = await db.adminExec.query<{ status: string; approved_by_user_id: string }>(
              `SELECT status, approved_by_user_id FROM public.expenses WHERE id = $1`,
              [docId]
            );
            assert.equal(r.rows[0]?.status, "approved");
            assert.equal(r.rows[0]?.approved_by_user_id, env.checkerA);
          },
        },
        {
          docType: "depreciation_run",
          useApprovalInstance: false,
          expectedWorkflowAfter: "approved",
          assertDomainEffect: async (docId) => {
            const r = await db.adminExec.query<{ workflow_status: string; approved_by_user_id: string }>(
              `SELECT workflow_status, approved_by_user_id FROM public.depreciation_runs WHERE id = $1`,
              [docId]
            );
            assert.equal(r.rows[0]?.workflow_status, "approved");
            assert.equal(r.rows[0]?.approved_by_user_id, env.checkerA);
          },
        },
        {
          docType: "fx_revaluation",
          useApprovalInstance: true,
          expectedWorkflowAfter: "approved",
          assertDomainEffect: async (docId) => {
            const r = await db.adminExec.query<{ status: string; approved_by_user_id: string }>(
              `SELECT status, approved_by_user_id FROM public.fx_revaluation_batches WHERE id = $1`,
              [docId]
            );
            assert.equal(r.rows[0]?.status, "approved");
            assert.equal(r.rows[0]?.approved_by_user_id, env.checkerA);
          },
        },
        {
          docType: "remittance_change_request",
          useApprovalInstance: false,
          expectedWorkflowAfter: "approved",
          assertDomainEffect: async (docId) => {
            const req = await db.adminExec.query<{ status: string; reviewed_by_user_id: string }>(
              `SELECT status, reviewed_by_user_id FROM public.supplier_remittance_change_requests WHERE id = $1`,
              [docId]
            );
            assert.equal(req.rows[0]?.status, "approved");
            assert.equal(req.rows[0]?.reviewed_by_user_id, env.checkerA);
            const pl = await db.adminExec.query<{ bank: string | null; ben: string | null }>(
              `SELECT remittance_bank_name AS bank, remittance_beneficiary_name AS ben
               FROM public.accounting_entity_party_links WHERE id = $1`,
              [env.supLinkA]
            );
            assert.equal(pl.rows[0]?.bank, "Al Rajhi Bank");
            assert.equal(pl.rows[0]?.ben, "M45 Supplier LLC");
          },
        },
        {
          docType: "exchange_rate_proposal",
          useApprovalInstance: true,
          expectedWorkflowAfter: "approved",
          assertDomainEffect: async (docId) => {
            const pr = await db.adminExec.query<{ status: string; approved_exchange_rate_id: string | null }>(
              `SELECT status, approved_exchange_rate_id FROM public.exchange_rate_proposals WHERE id = $1`,
              [docId]
            );
            assert.equal(pr.rows[0]?.status, "approved");
            assert.ok(pr.rows[0]?.approved_exchange_rate_id, "Approving exchange_rate_proposal must create exchange_rates revision");
            const fx = await db.adminExec.query<{ cnt: number; rate: string }>(
              `SELECT count(*)::int AS cnt, max(rate)::text AS rate FROM public.exchange_rates WHERE accounting_entity_id = $1`,
              [env.aeA]
            );
            assert.equal(fx.rows[0]?.cnt, 1);
            assert.equal(fx.rows[0]?.rate, "3.750000");
          },
        },
      ];

      assert.equal(cases.length, 8);
      for (const tc of cases) {
        const docId = await seedPendingDoc(db.adminExec, env, tc.docType, `A-${tc.docType.slice(0, 6)}`);

        // Live inbox surfaces doc BEFORE any approval_instances row exists
        const inboxLive = await api("GET", `/api/v1/entities/${env.aeA}/approvals?document_type=${tc.docType}`, env.aeA, "tok-m45-checker-a");
        assert.equal(inboxLive.status, 200, `${tc.docType} list failed`);
        const liveItems = (inboxLive.json["data"] as Record<string, unknown>)["items"] as Array<Record<string, unknown>>;
        assert.equal(liveItems.length, 1, `${tc.docType} must appear in live inbox`);
        assert.equal(liveItems[0]!["document_id"], docId);
        assert.equal(liveItems[0]!["source"], "domain_document");
        assert.equal(liveItems[0]!["can_current_actor_decide"], true);

        // Tenant/entity isolation: Owner B sees zero items in Entity B and is denied access to Entity A
        const inboxB = await api("GET", `/api/v1/entities/${env.aeB}/approvals?document_type=${tc.docType}`, env.aeB, "tok-m45-owner-b");
        assert.equal(inboxB.status, 200);
        assert.equal((inboxB.json["data"] as Record<string, unknown>)["total_count"], 0);
        const crossDeny = await api("GET", `/api/v1/entities/${env.aeA}/approvals/${docId}`, env.aeA, "tok-m45-owner-b");
        assert.ok(crossDeny.status === 403 || crossDeny.status === 404);

        let targetId = docId;
        if (tc.useApprovalInstance) {
          const sub = await api(
            "POST",
            `/api/v1/entities/${env.aeA}/approvals/submit`,
            env.aeA,
            "tok-m45-owner-a",
            { document_type: tc.docType, document_id: docId, note: `Submit ${tc.docType}` },
            `m45-sub-${tc.docType}`
          );
          assert.equal(sub.status, 201, `${tc.docType} submit failed: ${JSON.stringify(sub.json)}`);
          targetId = ((sub.json["data"] as Record<string, unknown>)["id"]) as string;
        }

        // RBAC denied (viewer)
        const vDeny = await api(
          "POST",
          `/api/v1/entities/${env.aeA}/approvals/${targetId}/decide`,
          env.aeA,
          "tok-m45-viewer-a",
          { decision: "approve", note: "Viewer try" },
          `m45-v-${tc.docType}`
        );
        assert.equal(vDeny.status, 403, `${tc.docType} viewer must get 403`);

        // Self-approval denied (owner/maker)
        const sDeny = await api(
          "POST",
          `/api/v1/entities/${env.aeA}/approvals/${targetId}/decide`,
          env.aeA,
          "tok-m45-owner-a",
          { decision: "approve", note: "Self try" },
          `m45-s-${tc.docType}`
        );
        assert.equal(sDeny.status, 409, `${tc.docType} maker must get 409 self-approval`);
        assert.equal(((sDeny.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "SELF_APPROVAL_FORBIDDEN");

        // Checker approves via native domain service
        const idemApprove = `m45-ok-${tc.docType}`;
        const decPayload = { decision: "approve", note: `Approved ${tc.docType}` };
        const ok = await api(
          "POST",
          `/api/v1/entities/${env.aeA}/approvals/${targetId}/decide`,
          env.aeA,
          "tok-m45-checker-a",
          decPayload,
          idemApprove
        );
        assert.equal(ok.status, 200, `${tc.docType} approve failed: ${JSON.stringify(ok.json)}`);
        const okData = ok.json["data"] as Record<string, unknown>;
        assert.equal(okData["status"], "approved");
        assert.equal(okData["workflow_status"], tc.expectedWorkflowAfter);
        const resolvedInstId = String(okData["id"]);

        // Domain effect exact match
        await tc.assertDomainEffect(docId);

        // approval_instances + audit consistency
        const aiRow = await db.adminExec.query<{ cnt: number; status: string; checker: string }>(
          `SELECT count(*)::int AS cnt, max(status) AS status, max(checker_user_id::text) AS checker
           FROM public.approval_instances
           WHERE accounting_entity_id = $1 AND entity_id = $2`,
          [env.aeA, docId]
        );
        assert.equal(aiRow.rows[0]?.cnt, 1, `${tc.docType} must have exactly 1 approval_instances row`);
        assert.equal(aiRow.rows[0]?.status, "approved");
        assert.equal(aiRow.rows[0]?.checker, env.checkerA);

        const audRow = await db.adminExec.query<{ cnt: number; actor: string }>(
          `SELECT count(*)::int AS cnt, max(actor_user_id::text) AS actor
           FROM public.audit_logs
           WHERE accounting_entity_id = $1 AND entity_table = 'approval_instances' AND entity_id = $2 AND action = 'approval.approved'`,
          [env.aeA, resolvedInstId]
        );
        assert.equal(audRow.rows[0]?.cnt, 1);
        assert.equal(audRow.rows[0]?.actor, env.checkerA);

        // Idempotent replay with same key returns 200 with zero duplicate side effects
        const replay = await api(
          "POST",
          `/api/v1/entities/${env.aeA}/approvals/${targetId}/decide`,
          env.aeA,
          "tok-m45-checker-a",
          decPayload,
          idemApprove
        );
        assert.equal(replay.status, 200);
        await tc.assertDomainEffect(docId);

        // Re-deciding with a new key fails closed with 409
        const dup = await api(
          "POST",
          `/api/v1/entities/${env.aeA}/approvals/${targetId}/decide`,
          env.aeA,
          "tok-m45-checker-a2",
          { decision: "approve", note: "Second checker" },
          `m45-dup-${tc.docType}`
        );
        assert.equal(dup.status, 409, `${tc.docType} duplicate decision must get 409`);

        // Confirm zero duplicate audit entries after replay + rejected duplicate
        const audAfter = await db.adminExec.query<{ cnt: number }>(
          `SELECT count(*)::int AS cnt FROM public.audit_logs
           WHERE accounting_entity_id = $1 AND entity_table = 'approval_instances' AND entity_id = $2 AND action = 'approval.approved'`,
          [env.aeA, resolvedInstId]
        );
        assert.equal(audAfter.rows[0]?.cnt, 1);
      }

      // None of the 8 approve-only transitions create GL journal entries or postings (GL posting is a separate explicit step)
      const glTotals = await db.adminExec.query<{ je: number; po: number }>(
        `SELECT
           (SELECT count(*)::int FROM public.journal_entries WHERE accounting_entity_id = $1) AS je,
           (SELECT count(*)::int FROM public.postings WHERE accounting_entity_id = $1) AS po`,
        [env.aeA]
      );
      assert.equal(glTotals.rows[0]?.je, 0);
      assert.equal(glTotals.rows[0]?.po, 0);
    } finally {
      await db.close();
    }
  });

  it("2) Exact rejection coverage: 3 natively supported types succeed cleanly; 5 unsupported types fail closed with 409 REJECTION_NOT_SUPPORTED and zero mutation", async () => {
    const db = await createIsolatedDb("reject");
    try {
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      const env = await seedBaseTenant(db.adminExec, "rj");
      const api = buildApp(db.runner, "rj");

      const supported: ReadonlyArray<ApprovalDocumentType> = [
        "expense_claim",
        "remittance_change_request",
        "exchange_rate_proposal",
      ];
      for (const docType of supported) {
        const docId = await seedPendingDoc(db.adminExec, env, docType, `R-${docType.slice(0, 6)}`);
        const detail = await api("GET", `/api/v1/entities/${env.aeA}/approvals/${docId}`, env.aeA, "tok-m45-checker-a");
        assert.equal(detail.status, 200);
        assert.equal((detail.json["data"] as Record<string, unknown>)["supports_reject"], true);
        assert.equal((detail.json["data"] as Record<string, unknown>)["reject_block_reason"], null);

        // Viewer denied
        const vDeny = await api("POST", `/api/v1/entities/${env.aeA}/approvals/${docId}/decide`, env.aeA, "tok-m45-viewer-a", { decision: "reject", note: "No perm" }, `rj-v-${docType}`);
        assert.equal(vDeny.status, 403);

        // Self-reject denied
        const sDeny = await api("POST", `/api/v1/entities/${env.aeA}/approvals/${docId}/decide`, env.aeA, "tok-m45-owner-a", { decision: "reject", note: "Self rej" }, `rj-s-${docType}`);
        assert.equal(sDeny.status, 409);

        // Real reject succeeds
        const rej = await api(
          "POST",
          `/api/v1/entities/${env.aeA}/approvals/${docId}/decide`,
          env.aeA,
          "tok-m45-checker-a",
          { decision: "reject", note: `Rejected ${docType}` },
          `rj-ok-${docType}`
        );
        assert.equal(rej.status, 200, `${docType} reject failed: ${JSON.stringify(rej.json)}`);
        assert.equal((rej.json["data"] as Record<string, unknown>)["status"], "rejected");
        const aiId = String((rej.json["data"] as Record<string, unknown>)["id"]);

        const aud = await db.adminExec.query<{ cnt: number }>(
          `SELECT count(*)::int AS cnt FROM public.audit_logs
           WHERE accounting_entity_id = $1 AND entity_table = 'approval_instances' AND entity_id = $2 AND action = 'approval.rejected'`,
          [env.aeA, aiId]
        );
        assert.equal(aud.rows[0]?.cnt, 1);

        if (docType === "expense_claim") {
          const r = await db.adminExec.query<{ status: string }>(`SELECT status FROM public.expenses WHERE id = $1`, [docId]);
          assert.equal(r.rows[0]?.status, "rejected");
        } else if (docType === "remittance_change_request") {
          const r = await db.adminExec.query<{ status: string }>(`SELECT status FROM public.supplier_remittance_change_requests WHERE id = $1`, [docId]);
          assert.equal(r.rows[0]?.status, "rejected");
          const pl = await db.adminExec.query<{ bank: string | null }>(`SELECT remittance_bank_name AS bank FROM public.accounting_entity_party_links WHERE id = $1`, [env.supLinkA]);
          assert.equal(pl.rows[0]?.bank, null, "Rejected remittance request must not mutate supplier bank");
        } else {
          const r = await db.adminExec.query<{ status: string; rate_id: string | null }>(`SELECT status, approved_exchange_rate_id AS rate_id FROM public.exchange_rate_proposals WHERE id = $1`, [docId]);
          assert.equal(r.rows[0]?.status, "rejected");
          assert.equal(r.rows[0]?.rate_id, null);
          const fx = await db.adminExec.query<{ cnt: number }>(`SELECT count(*)::int AS cnt FROM public.exchange_rates WHERE accounting_entity_id = $1`, [env.aeA]);
          assert.equal(fx.rows[0]?.cnt, 0, "Rejected FX proposal must not insert exchange_rates row");
        }
      }

      const unsupported: ReadonlyArray<ApprovalDocumentType> = [
        "supplier_invoice",
        "supplier_payment",
        "stock_transfer",
        "depreciation_run",
        "fx_revaluation",
      ];
      for (const docType of unsupported) {
        const docId = await seedPendingDoc(db.adminExec, env, docType, `U-${docType.slice(0, 6)}`);
        const sub = await api("POST", `/api/v1/entities/${env.aeA}/approvals/submit`, env.aeA, "tok-m45-owner-a", { document_type: docType, document_id: docId, note: "Pending review" }, `rj-usub-${docType}`);
        assert.equal(sub.status, 201);
        const aiId = String((sub.json["data"] as Record<string, unknown>)["id"]);
        assert.equal((sub.json["data"] as Record<string, unknown>)["supports_reject"], false);
        assert.ok(String((sub.json["data"] as Record<string, unknown>)["reject_block_reason"] ?? "").length > 0);

        const blocked = await api(
          "POST",
          `/api/v1/entities/${env.aeA}/approvals/${aiId}/decide`,
          env.aeA,
          "tok-m45-checker-a",
          { decision: "reject", note: "Should be blocked" },
          `rj-ublk-${docType}`
        );
        assert.equal(blocked.status, 409, `${docType} reject must fail closed with 409`);
        assert.equal(((blocked.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "REJECTION_NOT_SUPPORTED");

        // approval_instances remains pending; zero approval.rejected audit log
        const ai = await db.adminExec.query<{ status: string }>(`SELECT status FROM public.approval_instances WHERE id = $1`, [aiId]);
        assert.equal(ai.rows[0]?.status, "pending");
        const rejAud = await db.adminExec.query<{ cnt: number }>(
          `SELECT count(*)::int AS cnt FROM public.audit_logs WHERE accounting_entity_id = $1 AND entity_id = $2 AND action = 'approval.rejected'`,
          [env.aeA, aiId]
        );
        assert.equal(rejAud.rows[0]?.cnt, 0);
      }

      // Zero GL or inventory reservation mutation across all rejection tests
      const checkSide = await db.adminExec.query<{ je: number; po: number; resv: string }>(
        `SELECT
           (SELECT count(*)::int FROM public.journal_entries WHERE accounting_entity_id = $1) AS je,
           (SELECT count(*)::int FROM public.postings WHERE accounting_entity_id = $1) AS po,
           (SELECT reserved_qty_scaled::text FROM public.warehouse_stock WHERE accounting_entity_id = $1 AND warehouse_id = $2 AND item_id = $3) AS resv`,
        [env.aeA, env.whFromA, env.itemA]
      );
      assert.equal(checkSide.rows[0]?.je, 0);
      assert.equal(checkSide.rows[0]?.po, 0);
      assert.equal(checkSide.rows[0]?.resv, "0");
    } finally {
      await db.close();
    }
  });

  it("3) Partial-failure recovery after committed domain transition (injected Step 3 failure, Case A pre-synced instance, direct domain_document 128-char key, cross-actor/cross-decision fail-closed)", async () => {
    const db = await createIsolatedDb("rec");
    try {
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      const env = await seedBaseTenant(db.adminExec, "rc");

      // Sub-case A: exchange_rate_proposal with approval_instance; fail UPDATE approval_instances ONCE after Step 2 commits
      const fxPropId = await seedPendingDoc(db.adminExec, env, "exchange_rate_proposal", "REC-A");
      const cleanApi = buildApp(db.runner, "rc");
      const subRes = await cleanApi("POST", `/api/v1/entities/${env.aeA}/approvals/submit`, env.aeA, "tok-m45-owner-a", { document_type: "exchange_rate_proposal", document_id: fxPropId, note: "Need rate" }, "rec-sub-fxp");
      assert.equal(subRes.status, 201);
      const fxAiId = String((subRes.json["data"] as Record<string, unknown>)["id"]);

      let failOnce = true;
      const faultyRunner = createFaultInjectingRunner(db.runner, (sql) => {
        if (failOnce && sql.includes("UPDATE public.approval_instances")) {
          failOnce = false;
          return true;
        }
        return false;
      });
      const faultyApi = buildApp(faultyRunner, "rc");
      const keyA = "rec-fxp-approve-001";
      const payloadA = { decision: "approve", note: "Approved rate" };

      const firstAttempt = await faultyApi("POST", `/api/v1/entities/${env.aeA}/approvals/${fxAiId}/decide`, env.aeA, "tok-m45-checker-a", payloadA, keyA);
      assert.equal(firstAttempt.status, 500, "Injected Step 3 failure must surface 500");

      // Verify partial failure state: domain committed (1 exchange_rates row!), approval_instances still pending
      const midState = await db.adminExec.query<{ fx_cnt: number; prop_status: string; ai_status: string }>(
        `SELECT
           (SELECT count(*)::int FROM public.exchange_rates WHERE accounting_entity_id = $1) AS fx_cnt,
           (SELECT status FROM public.exchange_rate_proposals WHERE id = $2) AS prop_status,
           (SELECT status FROM public.approval_instances WHERE id = $3) AS ai_status`,
        [env.aeA, fxPropId, fxAiId]
      );
      assert.equal(midState.rows[0]?.fx_cnt, 1);
      assert.equal(midState.rows[0]?.prop_status, "approved");
      assert.equal(midState.rows[0]?.ai_status, "pending");

      // Inbox detail immediately reconciles live status to 'approved'
      const detailMid = await cleanApi("GET", `/api/v1/entities/${env.aeA}/approvals/${fxAiId}`, env.aeA, "tok-m45-checker-a");
      assert.equal((detailMid.json["data"] as Record<string, unknown>)["status"], "approved");

      // Negative guards: DIFFERENT actor + same key -> fail closed with canonical 403 IDEMPOTENCY_ACTOR_MISMATCH!
      const wrongActorSameKey = await cleanApi("POST", `/api/v1/entities/${env.aeA}/approvals/${fxAiId}/decide`, env.aeA, "tok-m45-checker-a2", payloadA, keyA);
      assert.equal(wrongActorSameKey.status, 403);
      assert.equal(
        ((wrongActorSameKey.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"],
        "IDEMPOTENCY_ACTOR_MISMATCH"
      );

      // Negative guard: SAME actor + DIFFERENT decision + same key -> fail closed!
      const wrongDecSameKey = await cleanApi("POST", `/api/v1/entities/${env.aeA}/approvals/${fxAiId}/decide`, env.aeA, "tok-m45-checker-a", { decision: "reject", note: "Flip" }, keyA);
      assert.equal(wrongDecSameKey.status, 409);

      // Negative guard: DIFFERENT actor + DIFFERENT key -> fail closed!
      const wrongActorNewKey = await cleanApi("POST", `/api/v1/entities/${env.aeA}/approvals/${fxAiId}/decide`, env.aeA, "tok-m45-checker-a2", payloadA, "rec-fxp-other-actor");
      assert.equal(wrongActorNewKey.status, 409);

      // Recovery retry with SAME actor + SAME decision + SAME key -> 200 OK, zero duplicate exchange_rates or audit!
      const recovered = await cleanApi("POST", `/api/v1/entities/${env.aeA}/approvals/${fxAiId}/decide`, env.aeA, "tok-m45-checker-a", payloadA, keyA);
      assert.equal(recovered.status, 200, `Expected recovery 200, got ${JSON.stringify(recovered.json)}`);
      assert.equal((recovered.json["data"] as Record<string, unknown>)["status"], "approved");

      // Third retry -> idempotent replay 200 OK
      const retry3 = await cleanApi("POST", `/api/v1/entities/${env.aeA}/approvals/${fxAiId}/decide`, env.aeA, "tok-m45-checker-a", payloadA, keyA);
      assert.equal(retry3.status, 200);

      const finalA = await db.adminExec.query<{ fx_cnt: number; ai_status: string; ai_checker: string; aud_cnt: number }>(
        `SELECT
           (SELECT count(*)::int FROM public.exchange_rates WHERE accounting_entity_id = $1) AS fx_cnt,
           (SELECT status FROM public.approval_instances WHERE id = $2) AS ai_status,
           (SELECT checker_user_id::text FROM public.approval_instances WHERE id = $2) AS ai_checker,
           (SELECT count(*)::int FROM public.audit_logs WHERE accounting_entity_id = $1 AND entity_table = 'approval_instances' AND entity_id = $2 AND action = 'approval.approved') AS aud_cnt`,
        [env.aeA, fxAiId]
      );
      assert.equal(finalA.rows[0]?.fx_cnt, 1, "Recovery MUST NOT re-execute exchange_rate_proposal domain service");
      assert.equal(finalA.rows[0]?.ai_status, "approved");
      assert.equal(finalA.rows[0]?.ai_checker, env.checkerA);
      assert.equal(finalA.rows[0]?.aud_cnt, 1, "Recovery MUST NOT create duplicate approval.approved audit logs");

      // Sub-case B: stock_transfer — simulate Case A where BOTH domain AND approval_instances committed, but outer idempotency_records failed
      const trfId = await seedPendingDoc(db.adminExec, env, "stock_transfer", "REC-B");
      const subTrf = await cleanApi("POST", `/api/v1/entities/${env.aeA}/approvals/submit`, env.aeA, "tok-m45-owner-a", { document_type: "stock_transfer", document_id: trfId, note: "Move stock" }, "rec-sub-trf");
      assert.equal(subTrf.status, 201);
      const trfAiId = String((subTrf.json["data"] as Record<string, unknown>)["id"]);

      const keyB = "rec-trf-approve-002";
      const okTrf = await cleanApi("POST", `/api/v1/entities/${env.aeA}/approvals/${trfAiId}/decide`, env.aeA, "tok-m45-checker-a", { decision: "approve", note: "OK" }, keyB);
      assert.equal(okTrf.status, 200);
      // Delete ONLY the outer idempotency record to simulate crash right after Step 3 approval_instances/audit update
      await db.adminExec.query(
        `DELETE FROM public.idempotency_records WHERE accounting_entity_id = $1 AND idempotency_key = $2`,
        [env.aeA, keyB]
      );

      // Retry recovers cleanly via Case A (no double stock reservation, no duplicate audit row!)
      const recTrf = await cleanApi("POST", `/api/v1/entities/${env.aeA}/approvals/${trfAiId}/decide`, env.aeA, "tok-m45-checker-a", { decision: "approve", note: "OK" }, keyB);
      assert.equal(recTrf.status, 200, JSON.stringify(recTrf.json));
      const trfFinal = await db.adminExec.query<{ resv: string; aud_cnt: number }>(
        `SELECT
           (SELECT reserved_qty_scaled::text FROM public.warehouse_stock WHERE accounting_entity_id = $1 AND warehouse_id = $2 AND item_id = $3) AS resv,
           (SELECT count(*)::int FROM public.audit_logs WHERE accounting_entity_id = $1 AND entity_table = 'approval_instances' AND entity_id = $4 AND action = 'approval.approved') AS aud_cnt`,
        [env.aeA, env.whFromA, env.itemA, trfAiId]
      );
      assert.equal(trfFinal.rows[0]?.resv, "100", "Case A recovery MUST NOT double stock reservation");
      assert.equal(trfFinal.rows[0]?.aud_cnt, 1, "Case A recovery MUST NOT duplicate audit log");

      // Sub-case C: Direct domain_document recovery on expense_claim using MAX-LENGTH 128-char Idempotency-Key (tests collision-free SHA-256 derivation)
      const expId = await seedPendingDoc(db.adminExec, env, "expense_claim", "REC-C");
      const maxLenKey = "k".repeat(128);
      let failInsertOnce = true;
      const faultyInsertRunner = createFaultInjectingRunner(db.runner, (sql) => {
        if (failInsertOnce && sql.includes("INSERT INTO public.approval_instances")) {
          failInsertOnce = false;
          return true;
        }
        return false;
      });
      const faultyInsertApi = buildApp(faultyInsertRunner, "rc");
      const failC = await faultyInsertApi("POST", `/api/v1/entities/${env.aeA}/approvals/${expId}/decide`, env.aeA, "tok-m45-checker-a", { decision: "approve", note: "Long key" }, maxLenKey);
      assert.equal(failC.status, 500);

      // Opposite decision with SAME 128-char key MUST fail closed (no truncation collision!)
      const collideReject = await cleanApi("POST", `/api/v1/entities/${env.aeA}/approvals/${expId}/decide`, env.aeA, "tok-m45-checker-a", { decision: "reject", note: "Long key" }, maxLenKey);
      assert.equal(collideReject.status, 409);

      // Same decision + same 128-char key recovers cleanly with exactly 1 approval_instances row
      const recC = await cleanApi("POST", `/api/v1/entities/${env.aeA}/approvals/${expId}/decide`, env.aeA, "tok-m45-checker-a", { decision: "approve", note: "Long key" }, maxLenKey);
      assert.equal(recC.status, 200, JSON.stringify(recC.json));
      const cAi = await db.adminExec.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt FROM public.approval_instances WHERE accounting_entity_id = $1 AND entity_id = $2`,
        [env.aeA, expId]
      );
      assert.equal(cAi.rows[0]?.cnt, 1);
    } finally {
      await db.close();
    }
  });

  it("4) Concurrency: TRUE 2-connection parallel approve vs reject (TCP PG16/17 CI) / safe sequential competing matrix (local single-connection PGlite)", async () => {
    const db = await createIsolatedDb("conc");
    try {
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      const env = await seedBaseTenant(db.adminExec, "cc");
      const api = buildApp(db.runner, "cc");

      const expId = await seedPendingDoc(db.adminExec, env, "expense_claim", "CONC-EXP");
      const subExp = await api("POST", `/api/v1/entities/${env.aeA}/approvals/submit`, env.aeA, "tok-m45-owner-a", { document_type: "expense_claim", document_id: expId, note: "Race expense" }, "conc-sub-exp");
      assert.equal(subExp.status, 201);
      const expAiId = String((subExp.json["data"] as Record<string, unknown>)["id"]);

      const fxpId = await seedPendingDoc(db.adminExec, env, "exchange_rate_proposal", "CONC-FXP");
      const subFxp = await api("POST", `/api/v1/entities/${env.aeA}/approvals/submit`, env.aeA, "tok-m45-owner-a", { document_type: "exchange_rate_proposal", document_id: fxpId, note: "Race rate" }, "conc-sub-fxp");
      assert.equal(subFxp.status, 201);
      const fxpAiId = String((subFxp.json["data"] as Record<string, unknown>)["id"]);

      if (db.mode === "tcp-pg-pool") {
        // Real 2-connection parallel Promise.all across multiple rapid rounds directly on approval_instances
        // Proves strict global lock ordering eliminates SQLSTATE 40P01 ([200, 500]) completely
        const ROUNDS = 5;
        let totalFxApproves = 0;
        const checkedExpAiIds: string[] = [];
        const checkedFxpAiIds: string[] = [];

        for (let r = 0; r < ROUNDS; r++) {
          const rExpId = r === 0 ? expId : await seedPendingDoc(db.adminExec, env, "expense_claim", `CONC-EXP-${r}`);
          const rExpAiId =
            r === 0
              ? expAiId
              : String(
                  (
                    (
                      await api(
                        "POST",
                        `/api/v1/entities/${env.aeA}/approvals/submit`,
                        env.aeA,
                        "tok-m45-owner-a",
                        { document_type: "expense_claim", document_id: rExpId, note: `Race expense ${r}` },
                        `conc-sub-exp-${r}`
                      )
                    ).json["data"] as Record<string, unknown>
                  )["id"]
                );
          checkedExpAiIds.push(rExpAiId);

          const [expApprove, expReject] = await Promise.all([
            api("POST", `/api/v1/entities/${env.aeA}/approvals/${rExpAiId}/decide`, env.aeA, "tok-m45-checker-a", { decision: "approve", note: `Parallel approve ${r}` }, `conc-exp-app-${r}`),
            api("POST", `/api/v1/entities/${env.aeA}/approvals/${rExpAiId}/decide`, env.aeA, "tok-m45-checker-a2", { decision: "reject", note: `Parallel reject ${r}` }, `conc-exp-rej-${r}`),
          ]);
          const expStatuses = [expApprove.status, expReject.status].sort((a, b) => a - b);
          assert.deepEqual(expStatuses, [200, 409], `Round ${r}: Expected [200, 409] on parallel expense_claim race, got ${JSON.stringify([expApprove, expReject])}`);

          const rFxpId = r === 0 ? fxpId : await seedPendingDoc(db.adminExec, env, "exchange_rate_proposal", `CONC-FXP-${r}`);
          if (r > 0) {
            await db.adminExec.query(
              `UPDATE public.exchange_rate_proposals SET effective_date = ($2::date + ($3::int || ' days')::interval)::date WHERE id = $1`,
              [rFxpId, "2026-02-20", r]
            );
          }
          const rFxpAiId =
            r === 0
              ? fxpAiId
              : String(
                  (
                    (
                      await api(
                        "POST",
                        `/api/v1/entities/${env.aeA}/approvals/submit`,
                        env.aeA,
                        "tok-m45-owner-a",
                        { document_type: "exchange_rate_proposal", document_id: rFxpId, note: `Race rate ${r}` },
                        `conc-sub-fxp-${r}`
                      )
                    ).json["data"] as Record<string, unknown>
                  )["id"]
                );
          checkedFxpAiIds.push(rFxpAiId);

          const [fxApprove, fxReject] = await Promise.all([
            api("POST", `/api/v1/entities/${env.aeA}/approvals/${rFxpAiId}/decide`, env.aeA, "tok-m45-checker-a", { decision: "approve", note: `Parallel FX approve ${r}` }, `conc-fx-app-${r}`),
            api("POST", `/api/v1/entities/${env.aeA}/approvals/${rFxpAiId}/decide`, env.aeA, "tok-m45-checker-a2", { decision: "reject", note: `Parallel FX reject ${r}` }, `conc-fx-rej-${r}`),
          ]);
          const fxStatuses = [fxApprove.status, fxReject.status].sort((a, b) => a - b);
          assert.deepEqual(fxStatuses, [200, 409], `Round ${r}: Expected [200, 409] on parallel exchange_rate_proposal race, got ${JSON.stringify([fxApprove, fxReject])}`);
          if (fxApprove.status === 200) totalFxApproves++;

          // Same-key parallel replay returns 200 without duplicate FX rates or audit logs
          const winningFx =
            fxApprove.status === 200
              ? { token: "tok-m45-checker-a", key: `conc-fx-app-${r}`, decision: "approve", note: `Parallel FX approve ${r}` }
              : { token: "tok-m45-checker-a2", key: `conc-fx-rej-${r}`, decision: "reject", note: `Parallel FX reject ${r}` };
          const [rep1, rep2] = await Promise.all([
            api("POST", `/api/v1/entities/${env.aeA}/approvals/${rFxpAiId}/decide`, env.aeA, winningFx.token, { decision: winningFx.decision, note: winningFx.note }, winningFx.key),
            api("POST", `/api/v1/entities/${env.aeA}/approvals/${rFxpAiId}/decide`, env.aeA, winningFx.token, { decision: winningFx.decision, note: winningFx.note }, winningFx.key),
          ]);
          assert.equal(rep1.status, 200);
          assert.equal(rep2.status, 200);
        }

        const fxCount = await db.adminExec.query<{ cnt: number }>(`SELECT count(*)::int AS cnt FROM public.exchange_rates WHERE accounting_entity_id = $1`, [env.aeA]);
        assert.equal(fxCount.rows[0]?.cnt, totalFxApproves, "Exact 1 exchange_rates row per winning approve round");

        for (const aiId of [...checkedExpAiIds, ...checkedFxpAiIds]) {
          const audRes = await db.adminExec.query<{ cnt: number }>(
            `SELECT count(*)::int AS cnt FROM public.audit_logs WHERE accounting_entity_id = $1 AND entity_table = 'approval_instances' AND entity_id = $2 AND action IN ('approval.approved','approval.rejected')`,
            [env.aeA, aiId]
          );
          assert.equal(audRes.rows[0]?.cnt, 1, `Expected exactly 1 final audit log for approval_instance ${aiId}`);
        }
      } else {
        // Local embedded-pglite single-connection safe verification (NOT a 2-connection concurrency proof; Run 60 TCP PG16/17 proves parallel race)
        const expApprove = await api("POST", `/api/v1/entities/${env.aeA}/approvals/${expAiId}/decide`, env.aeA, "tok-m45-checker-a", { decision: "approve", note: "Seq approve" }, "conc-exp-app-1");
        assert.equal(expApprove.status, 200);
        const expReject = await api("POST", `/api/v1/entities/${env.aeA}/approvals/${expAiId}/decide`, env.aeA, "tok-m45-checker-a2", { decision: "reject", note: "Seq reject" }, "conc-exp-rej-1");
        assert.equal(expReject.status, 409);

        const fxReject = await api("POST", `/api/v1/entities/${env.aeA}/approvals/${fxpAiId}/decide`, env.aeA, "tok-m45-checker-a2", { decision: "reject", note: "Seq FX reject" }, "conc-fx-rej-1");
        assert.equal(fxReject.status, 200);
        const fxApprove = await api("POST", `/api/v1/entities/${env.aeA}/approvals/${fxpAiId}/decide`, env.aeA, "tok-m45-checker-a", { decision: "approve", note: "Seq FX approve" }, "conc-fx-app-1");
        assert.equal(fxApprove.status, 409);
        const fxCount = await db.adminExec.query<{ cnt: number }>(`SELECT count(*)::int AS cnt FROM public.exchange_rates WHERE accounting_entity_id = $1`, [env.aeA]);
        assert.equal(fxCount.rows[0]?.cnt, 0);
      }

      // Verify exactly 1 final decision audit log per initial approval instance & zero GL postings
      const finalAudit = await db.adminExec.query<{ exp_aud: number; fxp_aud: number; je: number; po: number }>(
        `SELECT
           (SELECT count(*)::int FROM public.audit_logs WHERE accounting_entity_id = $1 AND entity_table = 'approval_instances' AND entity_id = $2 AND action IN ('approval.approved','approval.rejected')) AS exp_aud,
           (SELECT count(*)::int FROM public.audit_logs WHERE accounting_entity_id = $1 AND entity_table = 'approval_instances' AND entity_id = $3 AND action IN ('approval.approved','approval.rejected')) AS fxp_aud,
           (SELECT count(*)::int FROM public.journal_entries WHERE accounting_entity_id = $1) AS je,
           (SELECT count(*)::int FROM public.postings WHERE accounting_entity_id = $1) AS po`,
        [env.aeA, expAiId, fxpAiId]
      );
      assert.equal(finalAudit.rows[0]?.exp_aud, 1);
      assert.equal(finalAudit.rows[0]?.fxp_aud, 1);
      assert.equal(finalAudit.rows[0]?.je, 0);
      assert.equal(finalAudit.rows[0]?.po, 0);
    } finally {
      await db.close();
    }
  });

  it("6) M50 expense claim: direct approve/post are blocked before the chain completes, post passes the guard after it", async () => {
    const db = await createIsolatedDb("m50-post");
    try {
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      const env = await seedBaseTenant(db.adminExec, "m50p");
      const payableAccId = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.ledger_accounts (id, accounting_entity_id, code, name, account_class, normal_side, currency_code, is_postable, is_fx_position, is_active, version)
         VALUES ($1, $2, '2200', 'Expense Payable', 'liability', 'credit', 'SAR', true, false, true, 1)`,
        [payableAccId, env.aeA]);
      await db.adminExec.query(
        `INSERT INTO public.posting_maps (accounting_entity_id, mapping_key, account_id, is_active, updated_by_user_id)
         VALUES ($1, 'expense_payable', $2, true, $3)`,
        [env.aeA, payableAccId, env.ownerA]);
      const arAccId = randomUUID(), cashAccId = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.ledger_accounts (id, accounting_entity_id, code, name, account_class, normal_side, currency_code, is_postable, is_fx_position, is_active, version)
         VALUES ($1, $3, '1100', 'AR Control', 'asset', 'debit', 'SAR', true, false, true, 1),
                ($2, $3, '1000', 'Cash Control', 'asset', 'debit', 'SAR', true, false, true, 1)`,
        [arAccId, cashAccId, env.aeA]);
      const faAccId = randomUUID(), accumAccId = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.ledger_accounts (id, accounting_entity_id, code, name, account_class, normal_side, currency_code, is_postable, is_fx_position, is_active, version)
         VALUES ($1, $3, '1500', 'Fixed Assets', 'asset', 'debit', 'SAR', true, false, true, 1),
                ($2, $3, '1590', 'Accumulated Depreciation', 'asset', 'credit', 'SAR', true, false, true, 1)`,
        [faAccId, accumAccId, env.aeA]);
      for (const [key, accountId] of [["fixed_asset_control", faAccId], ["accumulated_depreciation", accumAccId], ["ar_control", arAccId], ["ap_control", env.apAccA], ["inventory_control", env.invAccA], ["cash_control", cashAccId]] as const) {
        await db.adminExec.query(
          `INSERT INTO public.posting_maps (accounting_entity_id, mapping_key, account_id, is_active, updated_by_user_id)
           VALUES ($1, $2, $3, true, $4)`, [env.aeA, key, accountId, env.ownerA]);
      }
      const api = buildApp(db.runner, "m50p");
      const base = `/api/v1/entities/${env.aeA}`;
      const transition = (action: string, key: string) => api("POST", `${base}/expenses/${docId}/transition`, env.aeA, "tok-m45-checker-a",
        {command_id:randomUUID(),execution_mode:"CLOUD_LINKED_ONLINE_CENTRAL",schema_version:1,payload:{action,...(action==="post"?{confirm_post:true}:{})}}, key);
      const created = await api("POST", `${base}/approval-workflows`, env.aeA, "tok-m45-owner-a", {
        workflow_code: "M50-EXP-POST", document_type: "expense_claim", min_amount_minor: "0", steps: [{ required_role_code: "admin" }],
      }, "m50p-create");
      assert.equal(created.status, 201, JSON.stringify(created.json));
      const workflowId = String((created.json["data"] as Record<string, unknown>)["id"]);
      const activated = await api("POST", `${base}/approval-workflows/${workflowId}/activate`, env.aeA, "tok-m45-owner-a", { expected_version: 1 }, "m50p-activate", 1);
      assert.equal(activated.status, 200, JSON.stringify(activated.json));
      const docId = await seedPendingDoc(db.adminExec, env, "expense_claim", "M50-POST");
      await db.adminExec.query(
        `INSERT INTO public.expense_claim_lines (id, accounting_entity_id, expense_id, line_no, expense_account_id, description,
           amount_minor, tax_minor, is_tax_recoverable, recoverable_tax_minor, non_recoverable_tax_minor)
         VALUES ($1, $2, $3, 1, $4, 'Travel Expense', 1800, 0, false, 0, 0)`,
        [randomUUID(), env.aeA, docId, env.expAccA]);
      for (const action of ["approve", "post"]) {
        const early = await transition(action, `m50p-early-${action}`);
        assert.equal(early.status, 409, JSON.stringify(early.json));
        assert.match(JSON.stringify(early.json), /M50_DIRECT_PATH_BLOCKED/);
      }
      const submitted = await api("POST", `${base}/approvals/submit`, env.aeA, "tok-m45-owner-a", { document_type: "expense_claim", document_id: docId }, "m50p-submit");
      assert.equal(submitted.status, 201, JSON.stringify(submitted.json));
      const instanceId = String((submitted.json["data"] as Record<string, unknown>)["id"]);
      const decided = await api("POST", `${base}/approvals/${instanceId}/decide`, env.aeA, "tok-m45-checker-a", { decision: "approve" }, "m50p-decide");
      assert.equal(decided.status, 200, JSON.stringify(decided.json));
      const posted = await transition("post", "m50p-post");
      assert.equal(posted.status, 200, JSON.stringify(posted.json));
      const replay = await transition("post", "m50p-post-again");
      assert.equal(replay.status, 409, JSON.stringify(replay.json));
      const journal = await db.adminExec.query<{journals:number;net:string}>(
        `SELECT (SELECT count(*)::int FROM public.journal_entries WHERE accounting_entity_id=$1) AS journals,
                (SELECT coalesce(sum(base_amount_minor),0)::text FROM public.postings WHERE accounting_entity_id=$1) AS net`,[env.aeA]);
      assert.equal(journal.rows[0]?.journals, 1, "Expense must post exactly one journal entry");
      assert.equal(journal.rows[0]?.net, "0");
      const recon = await api("GET", `${base}/reconciliation/subledger-to-gl`, env.aeA, "tok-m45-owner-a");
      assert.equal(recon.status, 200, JSON.stringify(recon.json));
      const report = recon.json["data"] as { overall_status: string; rows: Array<{ subledger_code: string; variance_minor: string; reconciled: boolean }> };
      assert.equal(report.overall_status, "RECONCILED", JSON.stringify(report));
      assert.deepEqual(report.rows.map((r) => [r.subledger_code, r.variance_minor]), [["AR","0"],["AP","0"],["INVENTORY","0"],["CASH","0"]]);
      const fixedAssets = await api("GET", `${base}/reports/fixed-assets-reconciliation`, env.aeA, "tok-m45-owner-a");
      assert.equal(fixedAssets.status, 200, JSON.stringify(fixedAssets.json));
      const fa = fixedAssets.json["data"] as { variance_minor: string; reconciled: boolean };
      assert.deepEqual([fa.variance_minor, fa.reconciled], ["0", true], JSON.stringify(fa));
    } finally {
      await db.close();
    }
  });

  it("5) M50 two-stage chain is atomic, blocks P0 bypasses, pins in-flight state and posts the final decision once", async () => {
    const db = await createIsolatedDb("m50-chain");
    try {
      assert.equal(listMigrationFiles(DEFAULT_MIGRATIONS_DIR).length, 42);
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      const env = await seedBaseTenant(db.adminExec, "m50");
      const api = buildApp(db.runner, "m50");

      const created = await api("POST", `/api/v1/entities/${env.aeA}/approval-workflows`, env.aeA, "tok-m45-owner-a", {
        workflow_code: "M50-FXP-CHAIN", document_type: "exchange_rate_proposal", min_amount_minor: "0",
        steps: [{ required_role_code: "admin" }, { required_role_code: "admin" }],
      }, "m50-create-workflow");
      assert.equal(created.status, 201, JSON.stringify(created.json));
      const workflow = created.json["data"] as Record<string, unknown>;
      const workflowId = String(workflow["id"]);
      assert.equal(workflow["version"], 1);
      assert.equal(workflow["is_active"], false);

      const stale = await api("POST", `/api/v1/entities/${env.aeA}/approval-workflows/${workflowId}/activate`, env.aeA, "tok-m45-owner-a",
        { expected_version: 2 }, "m50-stale-activate", 2);
      assert.equal(stale.status, 409);

      const activated = await api("POST", `/api/v1/entities/${env.aeA}/approval-workflows/${workflowId}/activate`, env.aeA, "tok-m45-owner-a",
        { expected_version: 1 }, "m50-activate", 1);
      assert.equal(activated.status, 200, JSON.stringify(activated.json));
      assert.equal(((activated.json["data"] as Record<string, unknown>)["version"]), 2);

      const insufficient = await api("POST", `/api/v1/entities/${env.aeA}/approval-workflows`, env.aeA, "tok-m45-owner-a", {
        workflow_code: "M50-THREE-STAGE", document_type: "exchange_rate_proposal", min_amount_minor: "1",
        steps: [{required_role_code:"admin"},{required_role_code:"admin"},{required_role_code:"admin"}],
      }, "m50-create-three");
      assert.equal(insufficient.status, 201);
      const threeId = String((insufficient.json["data"] as Record<string, unknown>)["id"]);
      const insufficientActivation = await api("POST", `/api/v1/entities/${env.aeA}/approval-workflows/${threeId}/activate`, env.aeA, "tok-m45-owner-a",
        {expected_version:1}, "m50-activate-three", 1);
      assert.equal(insufficientActivation.status, 409, "Three admin stages exceed two active eligible admins");

      const duplicate = await api("POST", `/api/v1/entities/${env.aeA}/approval-workflows`, env.aeA, "tok-m45-owner-a", {
        workflow_code: "M50-DUPLICATE-THRESHOLD", document_type: "exchange_rate_proposal", min_amount_minor: "0",
        steps: [{required_role_code:"admin"}],
      }, "m50-create-duplicate");
      assert.equal(duplicate.status, 201);
      const duplicateId = String((duplicate.json["data"] as Record<string, unknown>)["id"]);
      const duplicateActivation = await api("POST", `/api/v1/entities/${env.aeA}/approval-workflows/${duplicateId}/activate`, env.aeA, "tok-m45-owner-a",
        {expected_version:1}, "m50-activate-duplicate", 1);
      assert.equal(duplicateActivation.status, 409, "Partial unique active threshold must reject duplicate");

      const docId = await seedPendingDoc(db.adminExec, env, "exchange_rate_proposal", "M50-CHAIN");
      const submitted = await api("POST", `/api/v1/entities/${env.aeA}/approvals/submit`, env.aeA, "tok-m45-owner-a",
        {document_type:"exchange_rate_proposal",document_id:docId,note:"Two-stage M50 test"}, "m50-submit");
      assert.equal(submitted.status, 201, JSON.stringify(submitted.json));
      const firstId = String((submitted.json["data"] as Record<string, unknown>)["id"]);
      const firstDecision = await api("POST", `/api/v1/entities/${env.aeA}/approvals/${firstId}/decide`, env.aeA, "tok-m45-checker-a",
        {decision:"approve",note:"Stage one"}, "m50-stage-one");
      assert.equal(firstDecision.status, 200, JSON.stringify(firstDecision.json));
      const firstData = firstDecision.json["data"] as Record<string, unknown>;
      assert.equal(firstData["step_order"], 1);
      assert.equal(firstData["total_steps"], 2);

      const chainRows = await db.adminExec.query<{id:string;status:string;step_order:number;workflow_id:string;chain_id:string}>(
        `SELECT id,status,step_order,workflow_id,chain_id FROM public.approval_instances
         WHERE accounting_entity_id=$1 AND entity_id=$2::uuid ORDER BY step_order`,[env.aeA,docId]);
      assert.equal(chainRows.rows.length,2,"Stage 1 decision and next pending stage must commit atomically");
      assert.equal(chainRows.rows[0]?.status,"approved");
      assert.equal(chainRows.rows[1]?.status,"pending");
      assert.equal(chainRows.rows[1]?.step_order,2);
      assert.equal(chainRows.rows[0]?.chain_id,chainRows.rows[1]?.chain_id);
      const noInterimPosting = await db.adminExec.query<{journals:number;postings:number;rates:number}>(
        `SELECT (SELECT count(*)::int FROM public.journal_entries WHERE accounting_entity_id=$1) AS journals,
                (SELECT count(*)::int FROM public.postings WHERE accounting_entity_id=$1) AS postings,
                (SELECT count(*)::int FROM public.exchange_rates WHERE accounting_entity_id=$1) AS rates`,[env.aeA]);
      assert.equal(noInterimPosting.rows[0]?.journals,0);
      assert.equal(noInterimPosting.rows[0]?.postings,0);
      assert.equal(noInterimPosting.rows[0]?.rates,0,"Intermediate stage must not invoke the native final approval service");

      const direct = await api("POST",`/api/v1/entities/${env.aeA}/exchange-rate-proposals/${docId}/review`,env.aeA,"tok-m45-checker-a",
        {command_id:randomUUID(),execution_mode:"CLOUD_LINKED_ONLINE_CENTRAL",schema_version:1,payload:{decision:"approved",review_note:"Attempt direct bypass"}},"m50-p0-direct");
      assert.equal(direct.status,409,"P0-2 direct route must fail closed while a chain is pending");
      assert.match(JSON.stringify(direct.json),/M50_DIRECT_PATH_BLOCKED/);

      const deactivated = await api("POST",`/api/v1/entities/${env.aeA}/approval-workflows/${workflowId}/deactivate`,env.aeA,"tok-m45-owner-a",
        {expected_version:2},"m50-deactivate-inflight",2);
      assert.equal(deactivated.status,200);
      await db.adminExec.query(
        `UPDATE public.accounting_entities SET feature_flags=COALESCE(feature_flags,'{}'::jsonb)||'{"approval_workflows_enabled":false}'::jsonb WHERE id=$1`,
        [env.aeA]
      );

      const repeatedApprover = await api("POST",`/api/v1/entities/${env.aeA}/approvals/${chainRows.rows[1]!.id}/decide`,env.aeA,"tok-m45-checker-a",
        {decision:"approve",note:"Repeat stage one actor"},"m50-repeat-approver");
      assert.equal(repeatedApprover.status,409,"A prior approver cannot approve another stage in the same chain");

      const finalDecision = await api("POST",`/api/v1/entities/${env.aeA}/approvals/${chainRows.rows[1]!.id}/decide`,env.aeA,"tok-m45-checker-a2",
        {decision:"approve",note:"Final stage"}, "m50-stage-two");
      assert.equal(finalDecision.status,200,JSON.stringify(finalDecision.json));
      const finalData=finalDecision.json["data"] as Record<string,unknown>;
      assert.equal(finalData["step_order"],2);
      assert.equal(finalData["total_steps"],2);
      assert.equal(finalData["status"],"approved");

      const finalRows=await db.adminExec.query<{status:string;step_order:number;checker_user_id:string|null}>(
        `SELECT status,step_order,checker_user_id FROM public.approval_instances
         WHERE accounting_entity_id=$1 AND entity_id=$2::uuid ORDER BY step_order`,[env.aeA,docId]);
      assert.deepEqual(finalRows.rows.map(x=>x.status),["approved","approved"]);
      assert.equal(finalRows.rows[0]?.checker_user_id,env.checkerA);
      assert.equal(finalRows.rows[1]?.checker_user_id,env.checkerA2);
      const rates=await db.adminExec.query<{cnt:number}>(
        `SELECT count(*)::int AS cnt FROM public.exchange_rates WHERE accounting_entity_id=$1`,[env.aeA]);
      assert.equal(rates.rows[0]?.cnt,1,"Final stage must invoke native exchange-rate approval exactly once");
      const audit=await db.adminExec.query<{cnt:number}>(
        `SELECT count(*)::int AS cnt FROM public.audit_logs a JOIN public.approval_instances ai ON ai.id=a.entity_id
         WHERE ai.accounting_entity_id=$1 AND ai.chain_id=$2::uuid AND a.action='approval.approved'`,
        [env.aeA,chainRows.rows[0]!.chain_id]);
      assert.equal(audit.rows[0]?.cnt,2,"Every stage decision must be audited");

      await assert.rejects(
        db.adminExec.query(`UPDATE public.approval_instances SET decision_note='tamper' WHERE id=$1`,[chainRows.rows[0]!.id]),
        /resolved approval instances are immutable/i
      );
      await assert.rejects(
        db.adminExec.query(`DELETE FROM public.approval_instances WHERE id=$1`,[chainRows.rows[0]!.id]),
        /resolved approval instances are immutable/i
      );
      await assert.rejects(
        db.adminExec.query(`UPDATE public.approval_steps SET required_role_code='owner' WHERE accounting_entity_id=$1 AND workflow_id=$2::uuid`,[env.aeA,workflowId]),
        /immutable after activation or first use/i
      );
      await assert.rejects(
        db.adminExec.query(`DELETE FROM public.approval_workflows WHERE accounting_entity_id=$1 AND id=$2::uuid`,[env.aeA,workflowId]),
        /cannot be deleted/i
      );
      const forcedRls=await db.adminExec.query<{cnt:number}>(
        `SELECT count(*)::int AS cnt FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
         WHERE n.nspname='public' AND c.relkind='r' AND c.relforcerowsecurity=true`);
      assert.equal(forcedRls.rows[0]?.cnt,152);
    } finally {
      await db.close();
    }
  });

  // Shared setup for the short M50 cases below: fresh DB, seeded tenant, one activated expense_claim workflow.
  async function setupM50Expense(tag: string, stages: number, minAmountMinor = "0") {
    const db = await createIsolatedDb(tag);
    await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
    const env = await seedBaseTenant(db.adminExec, tag);
    const api = buildApp(db.runner, tag);
    const base = `/api/v1/entities/${env.aeA}`;
    const created = await api("POST", `${base}/approval-workflows`, env.aeA, "tok-m45-owner-a", {
      workflow_code: "M50-SHORT", document_type: "expense_claim", min_amount_minor: minAmountMinor,
      steps: Array.from({ length: stages }, () => ({ required_role_code: "admin" })),
    }, `${tag}-create`);
    assert.equal(created.status, 201, JSON.stringify(created.json));
    const workflowId = String((created.json["data"] as Record<string, unknown>)["id"]);
    const activated = await api("POST", `${base}/approval-workflows/${workflowId}/activate`, env.aeA, "tok-m45-owner-a", { expected_version: 1 }, `${tag}-activate`, 1);
    assert.equal(activated.status, 200, JSON.stringify(activated.json));
    const docId = await seedPendingDoc(db.adminExec, env, "expense_claim", tag.toUpperCase());
    const submit = async (token: string) => {
      const res = await api("POST", `${base}/approvals/submit`, env.aeA, token, { document_type: "expense_claim", document_id: docId }, `${tag}-submit`);
      assert.equal(res.status, 201, JSON.stringify(res.json));
      return res.json["data"] as Record<string, unknown>;
    };
    const decide = (id: string, token: string, decision: "approve" | "reject", key: string) =>
      api("POST", `${base}/approvals/${id}/decide`, env.aeA, token, { decision, note: key }, `${tag}-${key}`);
    const post = (id: string, key: string) => api("POST", `${base}/expenses/${id}/transition`, env.aeA, "tok-m45-checker-a",
      { command_id: randomUUID(), execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL", schema_version: 1, payload: { action: "post", confirm_post: true } }, `${tag}-${key}`);
    const glRows = async () => (await db.adminExec.query<{ n: number }>(
      `SELECT ((SELECT count(*) FROM public.journal_entries WHERE accounting_entity_id=$1) +
               (SELECT count(*) FROM public.postings WHERE accounting_entity_id=$1))::int AS n`, [env.aeA])).rows[0]?.n;
    return { db, env, api, base, docId, submit, decide, post, glRows };
  }

  it("7) P0-1: an incomplete M50 chain cannot be posted", async () => {
    const t = await setupM50Expense("m50p01", 2);
    try {
      const first = await t.submit("tok-m45-owner-a");
      const stageOne = await t.decide(String(first["id"]), "tok-m45-checker-a", "approve", "stage-one");
      assert.equal(stageOne.status, 200, JSON.stringify(stageOne.json));
      const pending = await t.post(t.docId, "post-pending");
      assert.equal(pending.status, 409, JSON.stringify(pending.json));
      assert.match(JSON.stringify(pending.json), /M50_DIRECT_PATH_BLOCKED/);

      // No pending row, only an approved final step: exercises the per-chain completeness check itself.
      const orphanDocId = await seedPendingDoc(t.db.adminExec, t.env, "expense_claim", "M50P01-ORPHAN");
      await t.db.adminExec.query(`ALTER TABLE public.approval_instances DISABLE TRIGGER trg_m50_immutable_resolved_approval_instance`);
      await t.db.adminExec.query(
        `INSERT INTO public.approval_instances
         SELECT (jsonb_populate_record(NULL::public.approval_instances,
                  to_jsonb(a) || jsonb_build_object('id', $2::text, 'entity_id', $3::text, 'chain_id', $4::text, 'step_order', 2))).*
         FROM public.approval_instances a WHERE a.accounting_entity_id=$1 AND a.status='approved' LIMIT 1`,
        [t.env.aeA, randomUUID(), orphanDocId, randomUUID()]);
      await t.db.adminExec.query(`ALTER TABLE public.approval_instances ENABLE TRIGGER trg_m50_immutable_resolved_approval_instance`);
      const orphan = await t.post(orphanDocId, "post-orphan");
      assert.equal(orphan.status, 409, JSON.stringify(orphan.json));
      assert.match(JSON.stringify(orphan.json), /M50_DIRECT_PATH_BLOCKED/);
      assert.equal(await t.glRows(), 0);
    } finally {
      await t.db.close();
    }
  });

  it("8) D5: neither the submitter nor the document creator can approve a stage", async () => {
    const t = await setupM50Expense("m50d05", 1);
    try {
      const first = await t.submit("tok-m45-checker-a");
      for (const token of ["tok-m45-checker-a", "tok-m45-owner-a"]) {
        const self = await t.decide(String(first["id"]), token, "approve", `self-${token}`);
        assert.equal(self.status, 409, JSON.stringify(self.json));
        assert.match(JSON.stringify(self.json), /SELF_APPROVAL_FORBIDDEN/);
      }
    } finally {
      await t.db.close();
    }
  });

  it("9) D8: rejecting a stage ends the chain, is audited and leaves GL untouched", async () => {
    const t = await setupM50Expense("m50d08", 2);
    try {
      const first = await t.submit("tok-m45-owner-a");
      const rejected = await t.decide(String(first["id"]), "tok-m45-checker-a", "reject", "reject");
      assert.equal(rejected.status, 200, JSON.stringify(rejected.json));
      const rows = await t.db.adminExec.query<{ status: string }>(
        `SELECT status FROM public.approval_instances WHERE accounting_entity_id=$1 AND entity_id=$2::uuid`, [t.env.aeA, t.docId]);
      assert.deepEqual(rows.rows.map((r) => r.status), ["rejected"], "No next stage may be opened");
      const audit = await t.db.adminExec.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt FROM public.audit_logs WHERE accounting_entity_id=$1 AND entity_id=$2 AND action='approval.rejected'`,
        [t.env.aeA, String(first["id"])]);
      assert.equal(audit.rows[0]?.cnt, 1);
      const posted = await t.post(t.docId, "post-rejected");
      assert.equal(posted.status, 409, JSON.stringify(posted.json));
      assert.equal(await t.glRows(), 0);
    } finally {
      await t.db.close();
    }
  });

  it("10) D9: with no matching active workflow, M45 single-stage approval still works", async () => {
    const t = await setupM50Expense("m50d09", 2, "100000");
    try {
      const first = await t.submit("tok-m45-owner-a");
      const approved = await t.decide(String(first["id"]), "tok-m45-checker-a", "approve", "approve");
      assert.equal(approved.status, 200, JSON.stringify(approved.json));
      const rows = await t.db.adminExec.query<{ status: string; workflow_id: string | null }>(
        `SELECT status, workflow_id FROM public.approval_instances WHERE accounting_entity_id=$1 AND entity_id=$2::uuid`, [t.env.aeA, t.docId]);
      assert.deepEqual(rows.rows.map((r) => [r.status, r.workflow_id]), [["approved", null]]);
    } finally {
      await t.db.close();
    }
  });

  async function addWorkflow(t: Awaited<ReturnType<typeof setupM50Expense>>, code: string, docType: ApprovalDocumentType, min: string, stages: number) {
    const created = await t.api("POST", `${t.base}/approval-workflows`, t.env.aeA, "tok-m45-owner-a", {
      workflow_code: code, document_type: docType, min_amount_minor: min,
      steps: Array.from({ length: stages }, () => ({ required_role_code: "admin" })),
    }, `${code}-create`);
    assert.equal(created.status, 201, JSON.stringify(created.json));
    const id = String((created.json["data"] as Record<string, unknown>)["id"]);
    const res = await t.api("POST", `${t.base}/approval-workflows/${id}/activate`, t.env.aeA, "tok-m45-owner-a", { expected_version: 1 }, `${code}-activate`, 1);
    assert.equal(res.status, 200, JSON.stringify(res.json));
  }
  const chainOf = async (t: Awaited<ReturnType<typeof setupM50Expense>>, docId: string) => (await t.db.adminExec.query<{ id: string; status: string; total_steps: number; base: string | null }>(
    `SELECT id, status, total_steps, snapshot_amount_base_minor::text AS base FROM public.approval_instances
      WHERE accounting_entity_id=$1 AND entity_id=$2::uuid ORDER BY step_order`, [t.env.aeA, docId])).rows;

  it("11) P0-2: direct approval paths of the remaining document types are blocked with 409", async () => {
    const t = await setupM50Expense("m50p02", 1);
    try {
      const cases: ReadonlyArray<readonly [ApprovalDocumentType, (id: string) => string, Record<string, unknown>]> = [
        ["supplier_invoice", (id) => `supplier-invoices/${id}/approve`, {}],
        ["supplier_payment", (id) => `payments/${id}/approve`, {}],
        ["stock_transfer", (id) => `transfers/${id}/approve`, { reserve_stock: true }],
        ["depreciation_run", (id) => `depreciation-runs/${id}/transition`, { action: "approve" }],
        ["fx_revaluation", (id) => `fx-revaluations/${id}/transition`, { action: "approve" }],
        ["remittance_change_request", (id) => `suppliers/remittance-change-requests/${id}/review`, { decision: "approve", review_note: "direct attempt" }],
      ];
      for (const [docType, path, payload] of cases) {
        await addWorkflow(t, `P02-${docType}`.slice(0, 64), docType, "0", 1);
        const docId = await seedPendingDoc(t.db.adminExec, t.env, docType, `P02-${docType}`);
        const res = await t.api("POST", `${t.base}/${path(docId)}`, t.env.aeA, "tok-m45-checker-a",
          { command_id: randomUUID(), execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL", schema_version: 1, payload }, `p02-${docType}`);
        assert.equal(res.status, 409, `${docType}: ${JSON.stringify(res.json)}`);
        assert.match(JSON.stringify(res.json), /M50_DIRECT_PATH_BLOCKED/, docType);
      }
      assert.equal(await t.glRows(), 0);
    } finally {
      await t.db.close();
    }
  });

  it("12) D6: highest matching threshold, base-currency conversion and null amount", async () => {
    const t = await setupM50Expense("m50d06", 1);
    try {
      await addWorkflow(t, "D06-HIGH", "expense_claim", "1000", 2);
      await addWorkflow(t, "D06-FOREIGN", "expense_claim", "5000", 1);
      await t.submit("tok-m45-owner-a");
      assert.equal((await chainOf(t, t.docId))[0]?.total_steps, 2);

      // 1800 USD * 3.75 = 6750 SAR: only the converted amount reaches the 5000 threshold.
      const usdId = await seedPendingDoc(t.db.adminExec, t.env, "expense_claim", "D06-USD");
      await t.db.adminExec.query(`UPDATE public.expenses SET currency_code='USD', exchange_rate=3.75 WHERE id=$1::uuid`, [usdId]);
      await addWorkflow(t, "D06-RATE-ZERO", "exchange_rate_proposal", "0", 1);
      await addWorkflow(t, "D06-RATE-ONE", "exchange_rate_proposal", "1", 2);
      const nullId = await seedPendingDoc(t.db.adminExec, t.env, "exchange_rate_proposal", "D06-NULL");
      for (const [docType, docId] of [["expense_claim", usdId], ["exchange_rate_proposal", nullId]] as const) {
        const res = await t.api("POST", `${t.base}/approvals/submit`, t.env.aeA, "tok-m45-owner-a", { document_type: docType, document_id: docId }, `d06-${docType}`);
        assert.equal(res.status, 201, JSON.stringify(res.json));
      }
      const usd = (await chainOf(t, usdId))[0];
      assert.deepEqual([usd?.total_steps, usd?.base], [1, "6750"]);
      const noAmount = (await chainOf(t, nullId))[0];
      assert.deepEqual([noAmount?.total_steps, noAmount?.base], [1, null]);
    } finally {
      await t.db.close();
    }
  });

  it("13) D7: a document changed mid-chain cannot be approved on the stale snapshot", async () => {
    const t = await setupM50Expense("m50d07", 2);
    try {
      const first = await t.submit("tok-m45-owner-a");
      const stageOne = await t.decide(String(first["id"]), "tok-m45-checker-a", "approve", "stage-one");
      assert.equal(stageOne.status, 200, JSON.stringify(stageOne.json));
      await assert.rejects(
        t.db.adminExec.query(`UPDATE public.expenses SET amount_minor=999999 WHERE id=$1::uuid`, [t.docId]),
        /cannot change without a version bump/i
      );
      await t.db.adminExec.query(`UPDATE public.expenses SET amount_minor=999999, version=version+1 WHERE id=$1::uuid`, [t.docId]);
      const next = (await chainOf(t, t.docId)).find((r) => r.status === "pending");
      const res = await t.decide(String(next?.id), "tok-m45-checker-a2", "approve", "stage-two");
      assert.equal(res.status, 409, JSON.stringify(res.json));
      assert.match(JSON.stringify(res.json), /APPROVAL_DOCUMENT_SNAPSHOT_STALE/);
      assert.equal(await t.glRows(), 0);
    } finally {
      await t.db.close();
    }
  });

  // Runs raw SQL as mizan_app under the signed identity of one specific principal.
  async function asPrincipal<T>(t: Awaited<ReturnType<typeof setupM50Expense>>, principalId: string, fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    const uid = (await t.db.adminExec.query<{ uid: string }>(
      `SELECT firebase_uid AS uid FROM public.principals WHERE id=$1`, [principalId])).rows[0]!.uid;
    return runWithIdentity(() => {
      setVerifiedIdentity({ firebaseUid: uid });
      return withTenantAppTransaction(t.db.runner, t.env.aeA, fn);
    });
  }

  it("14) P1: the application role cannot forge a chain outcome with set_config or a single stage row", async () => {
    const t = await setupM50Expense("m50forge", 2);
    try {
      const first = await t.submit("tok-m45-owner-a");
      const row = (await t.db.adminExec.query<{ chain_id: string }>(
        `SELECT chain_id::text AS chain_id FROM public.approval_instances WHERE id=$1`, [String(first["id"])])).rows[0]!;
      for (const [guc, status] of [["mizan.m50_rejection_chain_id", "rejected"], ["mizan.m50_finalization_chain_id", "approved"]] as const) {
        await assert.rejects(
          asPrincipal(t, t.env.checkerA, async (tx) => {
            await tx.query(`SELECT set_config($1,$2,true)`, [guc, row.chain_id]);
            await tx.query(`UPDATE public.expenses SET status=$2 WHERE id=$1::uuid`, [t.docId, status]);
          }),
          /must complete every stage/i
        );
      }
      // Marking only stage 1 approved must not unlock a two-stage document.
      await assert.rejects(
        asPrincipal(t, t.env.checkerA, async (tx) => {
          await tx.query(`UPDATE public.approval_instances SET status='approved', checker_user_id=$2::uuid, decided_at_utc=now() WHERE id=$1`,
            [String(first["id"]), t.env.checkerA]);
          await tx.query(`UPDATE public.expenses SET status='approved' WHERE id=$1::uuid`, [t.docId]);
        }),
        /must complete every stage/i
      );
      assert.deepEqual((await chainOf(t, t.docId)).map((r) => r.status), ["pending"]);
      assert.equal(await t.glRows(), 0);
    } finally {
      await t.db.close();
    }
  });

  it("15) D8: rejection at stage 2 of 2 works for an exchange_rate_proposal", async () => {
    const t = await setupM50Expense("m50d08b", 1);
    try {
      await addWorkflow(t, "D08-RATE", "exchange_rate_proposal", "0", 2);
      const docId = await seedPendingDoc(t.db.adminExec, t.env, "exchange_rate_proposal", "D08-RATE");
      const submitted = await t.api("POST", `${t.base}/approvals/submit`, t.env.aeA, "tok-m45-owner-a",
        { document_type: "exchange_rate_proposal", document_id: docId }, "d08b-submit");
      assert.equal(submitted.status, 201, JSON.stringify(submitted.json));
      const firstId = String((submitted.json["data"] as Record<string, unknown>)["id"]);
      const one = await t.decide(firstId, "tok-m45-checker-a", "approve", "d08b-one");
      assert.equal(one.status, 200, JSON.stringify(one.json));
      const second = (await chainOf(t, docId)).find((r) => r.status === "pending")!;
      const rejected = await t.decide(second.id, "tok-m45-checker-a2", "reject", "d08b-two");
      assert.equal(rejected.status, 200, JSON.stringify(rejected.json));
      assert.deepEqual((await chainOf(t, docId)).map((r) => r.status), ["approved", "rejected"]);
      const state = await t.db.adminExec.query<{ status: string; rates: number }>(
        `SELECT (SELECT status FROM public.exchange_rate_proposals WHERE id=$2::uuid) AS status,
                (SELECT count(*)::int FROM public.exchange_rates WHERE accounting_entity_id=$1) AS rates`, [t.env.aeA, docId]);
      assert.deepEqual([state.rows[0]?.status, state.rows[0]?.rates], ["rejected", 0]);
      assert.equal(await t.glRows(), 0);
    } finally {
      await t.db.close();
    }
  });

  for (const stages of [2, 3]) {
    it(`16.${stages}) P1: one signed session cannot forge a ${stages}-stage chain as mizan_app`, async () => {
      const t = await setupM50Expense(`m50full${stages}`, 1);
      try {
        await addWorkflow(t, "FULL-RATE", "exchange_rate_proposal", "0", 2);
        if (stages === 3) {
          await t.db.adminExec.query(`UPDATE public.accounting_entity_memberships SET role_code='admin'
            WHERE accounting_entity_id=$1 AND principal_id=$2`, [t.env.aeA, t.env.viewerA]);
          await addWorkflow(t, "FULL-EXP", "expense_claim", "1", 3);
        } else {
          await addWorkflow(t, "FULL-EXP", "expense_claim", "1", 2);
        }
        const first = await t.submit("tok-m45-owner-a");
        const id = String(first["id"]);
        const asApp = (sql: string, params: unknown[]) =>
          asPrincipal(t, t.env.checkerA, (tx) => tx.query(sql, params));
        const resolve = `UPDATE public.approval_instances SET status='approved', checker_user_id=$2::uuid, decided_at_utc=now() WHERE id=$1`;
        // The signed identity of this session is the entity owner, never an arbitrary checker.
        await assert.rejects(asApp(resolve, [id, t.env.checkerA2]), /authenticated principal/i);
        await assert.rejects(asApp(
          `INSERT INTO public.approval_instances SELECT (jsonb_populate_record(NULL::public.approval_instances,
             to_jsonb(a) || jsonb_build_object('id', $2::text, 'step_order', 2, 'status', 'approved', 'checker_user_id', $3::text))).*
           FROM public.approval_instances a WHERE a.id=$1`, [id, randomUUID(), t.env.checkerA2]), /must start pending/i);
        await assert.rejects(asApp(`UPDATE public.approval_instances SET total_steps=1 WHERE id=$1`, [id]), /identity is immutable/i);
        await assert.rejects(asApp(`UPDATE public.approval_instances SET workflow_id=NULL WHERE id=$1`, [id]), /identity is immutable/i);
        await assert.rejects(asApp(`DELETE FROM public.approval_instances WHERE id=$1`, [id]), /cannot be deleted|permission denied/i);
        await assert.rejects(t.db.adminExec.query(
          `UPDATE public.approval_instances SET chain_id=NULL WHERE id=$1`, [id]), /identity is immutable/i);
        assert.deepEqual((await chainOf(t, t.docId)).map((r) => [r.status, r.total_steps]), [["pending", stages]]);

        // The same session may approve its own stage once, but can never complete the chain alone.
        await asApp(resolve, [id, t.env.checkerA]);
        const nextId = randomUUID();
        await asApp(
          `INSERT INTO public.approval_instances SELECT (jsonb_populate_record(NULL::public.approval_instances,
             to_jsonb(a) || jsonb_build_object('id', $2::text, 'step_order', 2, 'status', 'pending', 'checker_user_id', NULL, 'decided_at_utc', NULL))).*
           FROM public.approval_instances a WHERE a.id=$1`, [id, nextId]);
        await assert.rejects(asApp(resolve, [nextId, t.env.checkerA]), /different approver/i);
        await assert.rejects(asApp(`UPDATE public.expenses SET status='approved' WHERE id=$1::uuid`, [t.docId]), /must complete every stage/i);
        assert.equal(await t.glRows(), 0);
      } finally {
        await t.db.close();
      }
    });
  }

  it("17) supplier invoice subtotal and tax totals are frozen while pending without a version bump", async () => {
    const t = await setupM50Expense("m50fields", 1);
    try {
      await addWorkflow(t, "FIELDS-INV", "supplier_invoice", "0", 2);
      const invoiceId = await seedPendingDoc(t.db.adminExec, t.env, "supplier_invoice", "FIELDS-INV");
      const res = await t.api("POST", `${t.base}/approvals/submit`, t.env.aeA, "tok-m45-owner-a",
        { document_type: "supplier_invoice", document_id: invoiceId }, "fields-submit");
      assert.equal(res.status, 201, JSON.stringify(res.json));
      for (const column of ["subtotal_minor", "tax_total_minor"]) {
        await assert.rejects(
          t.db.adminExec.query(`UPDATE public.supplier_invoices SET ${column}=${column}+1 WHERE id=$1::uuid`, [invoiceId]),
          /cannot change without a version bump/i
        );
      }
    } finally {
      await t.db.close();
    }
  });

  it("18) direct DML on workflow definitions cannot skip versioning, RBAC or activation checks", async () => {
    const t = await setupM50Expense("m50wfdml", 2);
    try {
      const ae = t.env.aeA;
      const wf = (await t.db.adminExec.query<{ id: string }>(`SELECT id FROM public.approval_workflows WHERE accounting_entity_id=$1`, [ae])).rows[0]!.id;
      const asOwner = (sql: string, params: unknown[]) => asPrincipal(t, t.env.ownerA, (tx) => tx.query(sql, params));
      await assert.rejects(asOwner(`UPDATE public.approval_workflows SET is_active=false WHERE id=$1`, [wf]), /next version/i);
      await assert.rejects(asOwner(`UPDATE public.approval_workflows SET min_amount_minor=999999, version=version+1 WHERE id=$1`, [wf]), /immutable/i);
      await assert.rejects(asPrincipal(t, t.env.viewerA, (tx) => tx.query(
        `UPDATE public.approval_workflows SET is_active=false, version=version+1 WHERE id=$1`, [wf])), /owner or admin/i);
      const insert = `INSERT INTO public.approval_workflows(id,accounting_entity_id,workflow_code,document_kind,min_amount_minor,is_active,created_by_user_id)
        VALUES($1,$2,$3,'expense_claim',5,$4,$5)`;
      await assert.rejects(asOwner(insert, [randomUUID(), ae, "RAW-ACTIVE", true, t.env.ownerA]), /created inactive/i);
      const rawId = randomUUID();
      await asOwner(insert, [rawId, ae, "RAW-EMPTY", false, t.env.ownerA]);
      await assert.rejects(asOwner(`UPDATE public.approval_workflows SET is_active=true, version=version+1 WHERE id=$1`, [rawId]), /eligible approvers/i);
    } finally {
      await t.db.close();
    }
  });

  it("19) D7: a stale chain is refused on raw SQL and resubmission restarts at stage one", async () => {
    const t = await setupM50Expense("m50restart", 2);
    try {
      const first = await t.submit("tok-m45-owner-a");
      assert.equal((await t.decide(String(first["id"]), "tok-m45-checker-a", "approve", "one")).status, 200);
      const pending = (await chainOf(t, t.docId)).find((r) => r.status === "pending")!;
      const raw = (sql: string, params: unknown[]) => asPrincipal(t, t.env.checkerA2, (tx) => tx.query(sql, params));
      await assert.rejects(raw(`UPDATE public.approval_instances SET status='expired' WHERE id=$1`, [pending.id]), /only stale/i);
      await t.db.adminExec.query(`UPDATE public.expenses SET amount_minor=2500, version=version+1 WHERE id=$1::uuid`, [t.docId]);
      await assert.rejects(raw(`UPDATE public.approval_instances SET status='approved', checker_user_id=$2::uuid, decided_at_utc=now() WHERE id=$1`,
        [pending.id, t.env.checkerA2]), /snapshot is stale/i);
      await assert.rejects(t.db.adminExec.query(`UPDATE public.expenses SET version=1 WHERE id=$1::uuid`, [t.docId]), /cannot go backwards/i);
      const again = await t.api("POST", `${t.base}/approvals/submit`, t.env.aeA, "tok-m45-owner-a",
        { document_type: "expense_claim", document_id: t.docId }, "restart-submit");
      assert.equal(again.status, 201, JSON.stringify(again.json));
      const rows = (await t.db.adminExec.query<{ status: string; step_order: number }>(
        `SELECT status, step_order FROM public.approval_instances WHERE accounting_entity_id=$1 AND entity_id=$2::uuid ORDER BY status, step_order`,
        [t.env.aeA, t.docId])).rows.map((r) => `${r.status}:${r.step_order}`);
      assert.deepEqual(rows, ["approved:1", "expired:2", "pending:1"]);
      const audit = await t.db.adminExec.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt FROM public.audit_logs WHERE entity_id=$1 AND action='approval.expired'`, [pending.id]);
      assert.equal(audit.rows[0]?.cnt, 1);
      const inbox = await t.api("GET", `${t.base}/approvals?document_type=expense_claim`, t.env.aeA, "tok-m45-checker-a");
      assert.equal(inbox.status, 200, JSON.stringify(inbox.json));
      assert.doesNotMatch(JSON.stringify(inbox.json), /"status":"expired"/);
    } finally {
      await t.db.close();
    }
  });

  it("20) D8: a raw stage decision cannot commit without exactly one audit row", async () => {
    const t = await setupM50Expense("m50audit", 2);
    try {
      const first = await t.submit("tok-m45-owner-a");
      await asPrincipal(t, t.env.checkerA, (tx) => tx.query(
        `UPDATE public.approval_instances SET status='approved', checker_user_id=$2::uuid, decided_at_utc=now() WHERE id=$1`,
        [String(first["id"]), t.env.checkerA]));
      const audit = await t.db.adminExec.query<{ actor_user_id: string }>(
        `SELECT actor_user_id FROM public.audit_logs WHERE entity_id=$1 AND action='approval.approved'`, [String(first["id"])]);
      assert.deepEqual(audit.rows.map((r) => r.actor_user_id), [t.env.checkerA]);
    } finally {
      await t.db.close();
    }
  });

  it("21) D5/D8: a full three-stage chain posts once, audits every stage and reconciles all ledgers", async () => {
    const t = await setupM50Expense("m50three", 1);
    try {
      await t.db.adminExec.query(`UPDATE public.accounting_entity_memberships SET role_code='admin'
        WHERE accounting_entity_id=$1 AND principal_id=$2`, [t.env.aeA, t.env.viewerA]);
      await addWorkflow(t, "THREE", "expense_claim", "1", 3);
      await t.db.adminExec.query(`INSERT INTO public.expense_claim_lines
        (accounting_entity_id, expense_id, line_no, expense_account_id, description, amount_minor)
        SELECT accounting_entity_id, id, 1, expense_account_id, description, amount_minor FROM public.expenses WHERE id=$1::uuid`, [t.docId]);
      let id = String((await t.submit("tok-m45-owner-a"))["id"]);
      for (const [i, token] of ["tok-m45-checker-a", "tok-m45-checker-a2", "tok-m45-viewer-a"].entries()) {
        assert.equal(await t.glRows(), 0, "no GL effect before the final stage");
        const res = await t.decide(id, token, "approve", `stage-${i + 1}`);
        assert.equal(res.status, 200, JSON.stringify(res.json));
        id = (await chainOf(t, t.docId)).find((r) => r.status === "pending")?.id ?? id;
      }
      assert.deepEqual((await chainOf(t, t.docId)).map((r) => r.status), ["approved", "approved", "approved"]);
      const audit = await t.db.adminExec.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt FROM public.audit_logs a JOIN public.approval_instances ai ON ai.id=a.entity_id
         WHERE ai.entity_id=$1::uuid AND a.action='approval.approved'`, [t.docId]);
      assert.equal(audit.rows[0]?.cnt, 3);
      const payable = randomUUID();
      await t.db.adminExec.query(`INSERT INTO public.ledger_accounts
        (id, accounting_entity_id, code, name, account_class, normal_side, currency_code, is_postable, is_fx_position, is_active, version)
        VALUES ($1,$2,'2150','Expense Payable','liability','credit','SAR',true,false,true,1)`, [payable, t.env.aeA]);
      await t.db.adminExec.query(`INSERT INTO public.posting_maps (accounting_entity_id, mapping_key, account_id, is_active, updated_by_user_id)
        VALUES ($1,'expense_payable',$2,true,$3)`, [t.env.aeA, payable, t.env.ownerA]);
      const posted = await t.post(t.docId, "post-final");
      assert.equal(posted.status, 200, JSON.stringify(posted.json));
      const journals = await t.db.adminExec.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt FROM public.journal_entries WHERE accounting_entity_id=$1`, [t.env.aeA]);
      assert.equal(journals.rows[0]?.cnt, 1);
      const views = (await t.db.adminExec.query<{ name: string }>(
        `SELECT viewname AS name FROM pg_views WHERE schemaname='public' AND viewname LIKE 'v\\_reconciliation\\_%'`)).rows;
      assert.deepEqual(views.map((v) => v.name).sort(), ["ap", "ar", "cash", "fixed_assets", "inventory"].map((n) => `v_reconciliation_${n}`));
      for (const v of views) {
        const bad = await t.db.adminExec.query<Record<string, unknown>>(
          `SELECT * FROM public.${v.name} WHERE accounting_entity_id=$1 AND variance_minor<>0`, [t.env.aeA]);
        assert.deepEqual(bad.rows, [], v.name);
      }
    } finally {
      await t.db.close();
    }
  });

  it("22) migration 0041 applies under a NOSUPERUSER NOBYPASSRLS table owner", async () => {
    const db = await createIsolatedDb("m50owner");
    const role = `m50_owner_${randomUUID().slice(0, 8)}`;
    const dir = mkdtempSync(join(tmpdir(), "m50-mig-"));
    try {
      for (const f of readdirSync(DEFAULT_MIGRATIONS_DIR)) {
        if (f.endsWith(".sql") && !f.startsWith("0041")) copyFileSync(join(DEFAULT_MIGRATIONS_DIR, f), join(dir, f));
      }
      await runForwardOnlyMigrations(db.adminExec, dir);
      await db.adminExec.query(`CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOBYPASSRLS`);
      await db.adminExec.query(`GRANT USAGE, CREATE ON SCHEMA public TO ${role}`);
      // a real migrator owns the functions it created in 0034, so it can execute the RLS context reader
      await db.adminExec.query(`GRANT EXECUTE ON FUNCTION public.fn_ctx_claims() TO ${role}`);
      await db.adminExec.query(`DO $$ DECLARE r record; BEGIN
        FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='public' LOOP
          EXECUTE format('ALTER TABLE public.%I OWNER TO ${role}', r.tablename);
        END LOOP; END $$`);
      const file = readdirSync(DEFAULT_MIGRATIONS_DIR).find((f) => f.startsWith("0041"))!;
      await db.adminExec.query(`BEGIN; SET LOCAL ROLE ${role};\n${readFileSync(join(DEFAULT_MIGRATIONS_DIR, file), "utf8")}\n;COMMIT;`);
      const state = await db.adminExec.query<{ implemented: boolean; forced: boolean }>(
        `SELECT (SELECT is_implemented FROM public.universal_modules_registry WHERE module_code='M50') AS implemented,
                (SELECT relforcerowsecurity FROM pg_class WHERE oid='public.universal_modules_registry'::regclass) AS forced`);
      assert.deepEqual([state.rows[0]?.implemented, state.rows[0]?.forced], [true, true]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      await db.adminExec.query("ROLLBACK").catch(() => {});
      await db.adminExec.query(`REASSIGN OWNED BY ${role} TO CURRENT_USER`).catch(() => {});
      await db.adminExec.query(`DROP OWNED BY ${role}`).catch(() => {});
      await db.adminExec.query(`DROP ROLE IF EXISTS ${role}`).catch(() => {});
      await db.close();
    }
  });

  it("24) P0-1/P1-1: neither state column can finalize past a pending chain and frozen steps cannot be re-parented", async () => {
    const t = await setupM50Expense("m50cols", 2);
    try {
      const sql = (q: string, p: unknown[]) => t.db.adminExec.query(q, p);
      for (const kind of ["stock_transfer", "depreciation_run"] as const) {
        const made = await t.api("POST", `${t.base}/approval-workflows`, t.env.aeA, "tok-m45-owner-a", {
          workflow_code: `M50-${kind}`, document_type: kind, min_amount_minor: "0", steps: [{ required_role_code: "admin" }],
        }, `cols-create-${kind}`);
        assert.equal(made.status, 201, JSON.stringify(made.json));
        const wfId = String((made.json["data"] as Record<string, unknown>)["id"]);
        const on = await t.api("POST", `${t.base}/approval-workflows/${wfId}/activate`, t.env.aeA, "tok-m45-owner-a", { expected_version: 1 }, `cols-on-${kind}`, 1);
        assert.equal(on.status, 200, JSON.stringify(on.json));
        const docId = await seedPendingDoc(t.db.adminExec, t.env, kind, `COLS-${kind}`);
        const sub = await t.api("POST", `${t.base}/approvals/submit`, t.env.aeA, "tok-m45-owner-a", { document_type: kind, document_id: docId }, `cols-sub-${kind}`);
        assert.equal(sub.status, 201, JSON.stringify(sub.json));
        const attacks = kind === "stock_transfer"
          ? [["stock_transfers", "status='dispatched', workflow_status='in_transit'"], ["stock_transfers", "workflow_status='received'"], ["stock_transfers", "status='dispatched'"]]
          : [["depreciation_runs", "status=CASE WHEN status='posted' THEN 'reversed' ELSE 'posted' END"], ["depreciation_runs", "workflow_status='closed'"]];
        for (const [table, set] of attacks) {
          await assert.rejects(sql(`UPDATE public.${table} SET ${set} WHERE id=$1`, [docId]), /must complete every stage/i, `${table}: ${set}`);
        }
      }

      const spare = await t.api("POST", `${t.base}/approval-workflows`, t.env.aeA, "tok-m45-owner-a", {
        workflow_code: "M50-SPARE", document_type: "expense_claim", min_amount_minor: "9", steps: [{ required_role_code: "admin" }],
      }, "cols-spare");
      assert.equal(spare.status, 201, JSON.stringify(spare.json));
      const spareId = String((spare.json["data"] as Record<string, unknown>)["id"]);
      await assert.rejects(
        sql(`UPDATE public.approval_steps SET workflow_id=$2::uuid WHERE accounting_entity_id=$1 AND step_order=2
              AND workflow_id=(SELECT id FROM public.approval_workflows WHERE accounting_entity_id=$1 AND workflow_code='M50-SHORT')`,
          [t.env.aeA, spareId]),
        /immutable after activation or first use/i);
    } finally {
      await t.db.close();
    }
  });

  it("23) an inactive unused workflow can be edited through the API, with one audit row per change", async () => {
    const t = await setupM50Expense("m50edit", 2);
    try {
      const created = await t.api("POST", `${t.base}/approval-workflows`, t.env.aeA, "tok-m45-owner-a", {
        workflow_code: "M50-EDIT", document_type: "expense_claim", min_amount_minor: "7", steps: [{ required_role_code: "admin" }],
      }, "edit-create");
      assert.equal(created.status, 201, JSON.stringify(created.json));
      const id = String((created.json["data"] as Record<string, unknown>)["id"]);
      const updated = await t.api("PATCH", `${t.base}/approval-workflows/${id}`, t.env.aeA, "tok-m45-owner-a", {
        expected_version: 1, workflow_code: "M50-EDIT", document_type: "expense_claim", min_amount_minor: "8",
        steps: [{ required_role_code: "admin" }, { required_role_code: "owner" }],
      }, "edit-update", 1);
      assert.equal(updated.status, 200, JSON.stringify(updated.json));
      const audit = await t.db.adminExec.query<{ action: string }>(
        `SELECT action FROM public.audit_logs WHERE entity_id=$1 ORDER BY action`, [id]);
      assert.deepEqual(audit.rows.map((r) => r.action), ["approval_workflow.created", "approval_workflow.updated"]);
    } finally {
      await t.db.close();
    }
  });

  const approveExpense = (t: Awaited<ReturnType<typeof setupM50Expense>>, id: string, key: string) =>
    t.api("POST", `${t.base}/expenses/${id}/transition`, t.env.aeA, "tok-m45-checker-a",
      { command_id: randomUUID(), execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL", schema_version: 1, payload: { action: "approve" } }, key);
  const setFlag = (t: Awaited<ReturnType<typeof setupM50Expense>>, on: boolean) => t.db.adminExec.query(
    `UPDATE public.accounting_entities SET feature_flags=COALESCE(feature_flags,'{}'::jsonb)||jsonb_build_object('approval_workflows_enabled',$2::boolean) WHERE id=$1`, [t.env.aeA, on]);

  it("25) P1-1: the database refuses finalization when a workflow matches but nothing was submitted", async () => {
    const t = await setupM50Expense("m50nochain", 1);
    try {
      const direct = () => asPrincipal(t, t.env.ownerA, (tx) => tx.query(`UPDATE public.expenses SET status='approved' WHERE id=$1`, [t.docId]));
      await assert.rejects(direct(), /active workflow matches/i);
      await setFlag(t, false);
      await direct();
    } finally {
      await t.db.close();
    }
  });

  it("26) P1-2: flag off restores the M45 path for new requests but keeps in-flight chains", async () => {
    const t = await setupM50Expense("m50flag", 2);
    try {
      await t.submit("tok-m45-owner-a");
      const fresh = await seedPendingDoc(t.db.adminExec, t.env, "expense_claim", "M50FLAG-NEW");
      await setFlag(t, false);
      const inflight = await approveExpense(t, t.docId, "m50flag-inflight");
      assert.equal(inflight.status, 409, JSON.stringify(inflight.json));
      assert.match(JSON.stringify(inflight.json), /M50_DIRECT_PATH_BLOCKED/);
      const legacy = await approveExpense(t, fresh, "m50flag-new");
      assert.equal(legacy.status, 200, JSON.stringify(legacy.json));
    } finally {
      await t.db.close();
    }
  });

  it("27) P1-3: direct step DML requires an owner or admin and is audited", async () => {
    const t = await setupM50Expense("m50steprbac", 1);
    try {
      const ae = t.env.aeA;
      const wfId = randomUUID();
      const stepId = randomUUID();
      await asPrincipal(t, t.env.ownerA, (tx) => tx.query(
        `INSERT INTO public.approval_workflows(id,accounting_entity_id,workflow_code,document_kind,min_amount_minor,is_active,created_by_user_id)
         VALUES($1,$2,'M50-RAW-STEPS','expense_claim',5,false,$3)`, [wfId, ae, t.env.ownerA]));
      const insert = (who: string) => asPrincipal(t, who, (tx) => tx.query(
        `INSERT INTO public.approval_steps(id,accounting_entity_id,workflow_id,step_order,required_role_code) VALUES($1,$2,$3,1,'admin')`, [stepId, ae, wfId]));
      await assert.rejects(insert(t.env.viewerA), /owner or admin/i);
      await insert(t.env.ownerA);
      await assert.rejects(asPrincipal(t, t.env.viewerA, (tx) => tx.query(
        `UPDATE public.approval_steps SET required_role_code='owner' WHERE id=$1`, [stepId])), /owner or admin/i);
      await assert.rejects(asPrincipal(t, t.env.viewerA, (tx) => tx.query(`DELETE FROM public.approval_steps WHERE id=$1`, [stepId])), /owner or admin/i);
      await asPrincipal(t, t.env.checkerA, (tx) => tx.query(`UPDATE public.approval_steps SET required_role_code='owner' WHERE id=$1`, [stepId]));
      await asPrincipal(t, t.env.ownerA, (tx) => tx.query(`DELETE FROM public.approval_steps WHERE id=$1`, [stepId]));
      const audit = await t.db.adminExec.query<{ action: string }>(
        `SELECT action FROM public.audit_logs WHERE entity_id=$1::uuid ORDER BY action`, [stepId]);
      assert.deepEqual(audit.rows.map((r) => r.action), ["approval_workflow.step_delete", "approval_workflow.step_insert", "approval_workflow.step_update"]);
    } finally {
      await t.db.close();
    }
  });

  it("28) P1: positive thresholds apply to depreciation and FX revaluation, in the database and the API", async () => {
    const t = await setupM50Expense("m50amt", 1);
    try {
      for (const [kind, table, path] of [["depreciation_run", "depreciation_runs", "depreciation-runs"], ["fx_revaluation", "fx_revaluation_batches", "fx-revaluations"]] as const) {
        await addWorkflow(t, `M50-AMT-${kind}`, kind, "100", 1);
        const docId = await seedPendingDoc(t.db.adminExec, t.env, kind, `M50AMT-${kind}`);
        const column = kind === "depreciation_run" ? "total_depreciation_minor" : "total_gain_loss_base_minor";
        await t.db.adminExec.query(`UPDATE public.${table} SET ${column}=5000 WHERE id=$1`, [docId]);
        await assert.rejects(asPrincipal(t, t.env.ownerA, (tx) => tx.query(`UPDATE public.${table} SET status='posted' WHERE id=$1`, [docId])), /active workflow matches/i, kind);
        const res = await t.api("POST", `${t.base}/${path}/${docId}/transition`, t.env.aeA, "tok-m45-checker-a",
          { command_id: randomUUID(), execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL", schema_version: 1, payload: { action: "approve" } }, `m50amt-${kind}`);
        assert.equal(res.status, 409, `${path} ${JSON.stringify(res.json)}`);
        assert.match(JSON.stringify(res.json), /M50_DIRECT_PATH_BLOCKED/, kind);
      }
    } finally {
      await t.db.close();
    }
  });

  it("29) P1: a row cannot be inserted already finalized while a workflow matches", async () => {
    const t = await setupM50Expense("m50ins", 1);
    try {
      const clone = (status: string) => asPrincipal(t, t.env.ownerA, (tx) => tx.query(
        `INSERT INTO public.expenses SELECT (jsonb_populate_record(NULL::public.expenses,
           to_jsonb(e) || jsonb_build_object('id', $2::text, 'document_number', $3::text, 'idempotency_key', $2::text, 'status', $4::text))).*
         FROM public.expenses e WHERE e.id=$1`, [t.docId, randomUUID(), `M50INS-${status}`, status]));
      await assert.rejects(clone("approved"), /cannot be inserted in a finalized state/i);
      await assert.rejects(clone("posted"), /cannot be inserted in a finalized state/i);
      await clone("draft");
    } finally {
      await t.db.close();
    }
  });

  it("30) P1: only an owner or admin can switch the approval flag by direct DML", async () => {
    const t = await setupM50Expense("m50flagrbac", 1);
    try {
      const off = (who: string) => asPrincipal(t, who, (tx) => tx.query(
        `UPDATE public.accounting_entities SET feature_flags=COALESCE(feature_flags,'{}'::jsonb)||'{"approval_workflows_enabled":false}'::jsonb WHERE id=$1`, [t.env.aeA]));
      const flagAudits = async () => (await t.db.adminExec.query<{ actor: string }>(
        `SELECT actor_user_id::text AS actor FROM public.audit_logs WHERE accounting_entity_id=$1 AND action='approval_workflow.flag_changed'`, [t.env.aeA])).rows.map((r) => r.actor);
      const on = (who: string) => asPrincipal(t, who, (tx) => tx.query(
        `UPDATE public.accounting_entities SET feature_flags=feature_flags||'{"approval_workflows_enabled":true}'::jsonb WHERE id=$1`, [t.env.aeA]));
      await assert.rejects(off(t.env.viewerA), /owner or admin/i);
      assert.deepEqual(await flagAudits(), []);
      await off(t.env.ownerA);
      assert.deepEqual(await flagAudits(), [t.env.ownerA]);
      await on(t.env.checkerA); // admin
      assert.deepEqual((await flagAudits()).sort(), [t.env.ownerA, t.env.checkerA].sort());
    } finally {
      await t.db.close();
    }
  });

  const fxSql = {
    set: `UPDATE public.fx_revaluation_batches SET total_gain_loss_base_minor=$2::bigint WHERE id=$1`,
    get: `SELECT total_gain_loss_base_minor::text AS amount, status FROM public.fx_revaluation_batches WHERE id=$1`,
  };
  async function seedFx(t: Awaited<ReturnType<typeof setupM50Expense>>, tag: string, amount: string) {
    const id = await seedPendingDoc(t.db.adminExec, t.env, "fx_revaluation", tag);
    await t.db.adminExec.query(fxSql.set, [id, amount]);
    return id;
  }
  const readFx = async (t: Awaited<ReturnType<typeof setupM50Expense>>, id: string) =>
    (await t.db.adminExec.query<{ amount: string; status: string }>(fxSql.get, [id])).rows[0]!;
  const approveFxApi = (t: Awaited<ReturnType<typeof setupM50Expense>>, id: string, key: string) =>
    t.api("POST", `${t.base}/fx-revaluations/${id}/transition`, t.env.aeA, "tok-m45-checker-a",
      { command_id: randomUUID(), execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL", schema_version: 1, payload: { action: "approve" } }, key);
  const approveFxSql = (t: Awaited<ReturnType<typeof setupM50Expense>>, id: string) =>
    asPrincipal(t, t.env.ownerA, (tx) => tx.query(`UPDATE public.fx_revaluation_batches SET status='approved' WHERE id=$1`, [id]));
  const submitFx = (t: Awaited<ReturnType<typeof setupM50Expense>>, id: string, key: string) =>
    t.api("POST", `${t.base}/approvals/submit`, t.env.aeA, "tok-m45-owner-a", { document_type: "fx_revaluation", document_id: id }, key);

  it("31) FX thresholds compare ABS(net gain or loss) identically in SQL, direct API and submission", async () => {
    const t = await setupM50Expense("m50abs", 1);
    try {
      await addWorkflow(t, "M50-FX-ABS", "fx_revaluation", "100", 2);
      const cases: ReadonlyArray<readonly [string, boolean]> = [["99", false], ["100", true], ["101", true], ["-99", false], ["-100", true], ["-101", true], ["0", false],
        ["9223372036854775807", true], ["-9223372036854775808", true]];
      for (const [i, [amount, required]] of cases.entries()) {
        const sqlDoc = await seedFx(t, `ABS-SQL-${i}`, amount);
        if (required) await assert.rejects(approveFxSql(t, sqlDoc), /active workflow matches/i, amount);
        else await approveFxSql(t, sqlDoc);
        const apiDoc = await seedFx(t, `ABS-API-${i}`, amount);
        const res = await approveFxApi(t, apiDoc, `abs-api-${i}`);
        assert.equal(res.status, required ? 409 : 200, `${amount} ${JSON.stringify(res.json)}`);
        const subDoc = await seedFx(t, `ABS-SUB-${i}`, amount);
        const submitted = await submitFx(t, subDoc, `abs-sub-${i}`);
        assert.equal(submitted.status, 201, `${amount} ${JSON.stringify(submitted.json)}`);
        assert.equal((submitted.json["data"] as Record<string, unknown>)["total_steps"], required ? 2 : 1, amount);
        if (required) assert.equal((await chainOf(t, subDoc))[0]!.base, amount, "snapshot keeps the sign");
        assert.equal((await readFx(t, sqlDoc)).amount, amount);
        assert.equal((await readFx(t, apiDoc)).amount, amount);
      }
      assert.equal(await t.glRows(), 0);
    } finally {
      await t.db.close();
    }
  });

  it("32) a large FX loss needs the whole chain, keeps its sign, and zero/inactive thresholds behave", async () => {
    const t = await setupM50Expense("m50loss", 1);
    try {
      await addWorkflow(t, "M50-FX-LOSS", "fx_revaluation", "100", 2);
      const docId = await seedFx(t, "LOSS-CHAIN", "-5000");
      const first = await submitFx(t, docId, "loss-submit");
      assert.equal(first.status, 201, JSON.stringify(first.json));
      const replay = await submitFx(t, docId, "loss-submit");
      assert.deepEqual(replay.json["data"], first.json["data"], "idempotent replay");
      const stageOne = await t.decide(String((first.json["data"] as Record<string, unknown>)["id"]), "tok-m45-checker-a", "approve", "loss-one");
      assert.equal(stageOne.status, 200, JSON.stringify(stageOne.json));
      await assert.rejects(approveFxSql(t, docId), /must complete every stage/i);
      assert.equal((await approveFxApi(t, docId, "loss-direct")).status, 409);
      assert.equal((await readFx(t, docId)).status, "calculated");
      assert.equal(await t.glRows(), 0);
      const second = (await chainOf(t, docId)).find((r) => r.status === "pending")!;
      const done = await t.decide(second.id, "tok-m45-checker-a2", "approve", "loss-two");
      assert.equal(done.status, 200, JSON.stringify(done.json));
      assert.deepEqual(await readFx(t, docId), { amount: "-5000", status: "approved" });
      assert.deepEqual((await chainOf(t, docId)).map((r) => r.base), ["-5000", "-5000"]);
      const audit = await t.db.adminExec.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM public.audit_logs a JOIN public.approval_instances ai ON ai.id=a.entity_id
          WHERE ai.entity_id=$1::uuid AND a.action='approval.approved' AND a.summary LIKE '%amount_base_minor=-5000%'`, [docId]);
      assert.equal(audit.rows[0]?.n, 2);

      // A version bump that changes the amount invalidates the pending stage.
      const moved = await seedFx(t, "LOSS-MOVED", "-5000");
      assert.equal((await submitFx(t, moved, "moved-submit")).status, 201);
      await t.db.adminExec.query(`UPDATE public.fx_revaluation_batches SET total_gain_loss_base_minor=-9000, version=version+1 WHERE id=$1`, [moved]);
      const stale = (await chainOf(t, moved))[0]!;
      assert.equal((await t.decide(stale.id, "tok-m45-checker-a", "approve", "moved-one")).status, 409);

      // No matching workflow: the inactive one no longer counts, for gains or losses.
      const wfId = (await t.db.adminExec.query<{ id: string; version: number }>(
        `SELECT id, version FROM public.approval_workflows WHERE accounting_entity_id=$1 AND workflow_code='M50-FX-LOSS'`, [t.env.aeA])).rows[0]!;
      const off = await t.api("POST", `${t.base}/approval-workflows/${wfId.id}/deactivate`, t.env.aeA, "tok-m45-owner-a", { expected_version: wfId.version }, "loss-off", wfId.version);
      assert.equal(off.status, 200, JSON.stringify(off.json));
      await approveFxSql(t, await seedFx(t, "LOSS-INACTIVE", "-5000"));

      // Zero threshold matches every amount, including zero and small losses.
      await addWorkflow(t, "M50-FX-ZERO", "fx_revaluation", "0", 1);
      for (const [i, amount] of ["0", "-1", "1"].entries()) {
        await assert.rejects(approveFxSql(t, await seedFx(t, `ZERO-${i}`, amount)), /active workflow matches/i, amount);
      }
    } finally {
      await t.db.close();
    }
  });

  it("33) finalized inserts are refused on a second table and only a true single reversal is exempt", async () => {
    const t = await setupM50Expense("m50rev", 1);
    try {
      const original = await seedFx(t, "REV-ORIG", "-5000");
      await t.db.adminExec.query(`UPDATE public.fx_revaluation_batches SET status='posted' WHERE id=$1`, [original]);
      const unposted = await seedFx(t, "REV-UNPOSTED", "-5000");
      await addWorkflow(t, "M50-FX-REV", "fx_revaluation", "100", 1);
      await addWorkflow(t, "M50-DEP-REV", "depreciation_run", "100", 1);
      const dep = await seedPendingDoc(t.db.adminExec, t.env, "depreciation_run", "REV-DEP");
      const clone = (table: string, source: string, extra: Record<string, unknown>) => {
        const id = randomUUID();
        return asPrincipal(t, t.env.ownerA, (tx) => tx.query(
          `INSERT INTO public.${table} SELECT (jsonb_populate_record(NULL::public.${table}, to_jsonb(d) || $2::jsonb)).*
             FROM public.${table} d WHERE d.id=$1`,
          [source, JSON.stringify({ id, document_number: `CLONE-${id.slice(0, 8)}`, idempotency_key: id, status: "posted", ...extra })]));
      };
      const refused = /cannot be inserted in a finalized state/i;
      await assert.rejects(clone("depreciation_runs", dep, {}), refused);
      await assert.rejects(clone("fx_revaluation_batches", original, {}), refused);
      const reversal = (of: string, amount: number) => clone("fx_revaluation_batches", original, { reversal_of_id: of, total_gain_loss_base_minor: amount });
      await assert.rejects(reversal(randomUUID(), 5000), /REVERSAL_ORIGINAL_NOT_FOUND/); // older ledger guard fires first
      await assert.rejects(reversal(unposted, 5000), /REVERSAL_REQUIRES_POSTED_ORIGINAL/);
      await assert.rejects(reversal(original, -5000), refused);
      await assert.rejects(reversal(original, 4000), refused);
      await reversal(original, 5000);
      await assert.rejects(reversal(original, 5000), refused);
      assert.equal((await readFx(t, original)).amount, "-5000");
    } finally {
      await t.db.close();
    }
  });

  it("34) an expired stage is readable as expired and cannot be decided", async () => {
    const t = await setupM50Expense("m50expired", 2);
    try {
      const first = await t.submit("tok-m45-owner-a");
      await t.db.adminExec.query(`UPDATE public.expenses SET amount_minor=2500, version=version+1 WHERE id=$1::uuid`, [t.docId]);
      const again = await t.api("POST", `${t.base}/approvals/submit`, t.env.aeA, "tok-m45-owner-a",
        { document_type: "expense_claim", document_id: t.docId }, "expired-resubmit");
      assert.equal(again.status, 201, JSON.stringify(again.json));
      const oldId = String(first["id"]);
      const audits = async () => (await t.db.adminExec.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.audit_logs WHERE accounting_entity_id=$1`, [t.env.aeA])).rows[0]!.n;
      const before = await audits();
      const detail = await t.api("GET", `${t.base}/approvals/${oldId}`, t.env.aeA, "tok-m45-checker-a");
      assert.equal(detail.status, 200, JSON.stringify(detail.json));
      const data = detail.json["data"] as Record<string, unknown>;
      assert.equal(data["id"], oldId);
      assert.equal(data["status"], "expired");
      assert.equal(data["can_current_actor_decide"], false);
      assert.equal(await audits(), before, "reading writes no audit");
      const decided = await t.decide(oldId, "tok-m45-checker-a", "approve", "expired-decide");
      assert.equal(decided.status, 409, JSON.stringify(decided.json));
      assert.equal((await t.post(t.docId, "expired-post")).status, 409);
      assert.equal(await t.glRows(), 0);
    } finally {
      await t.db.close();
    }
  });
});
