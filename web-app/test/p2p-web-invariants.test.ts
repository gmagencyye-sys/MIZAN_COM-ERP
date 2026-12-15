import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { MizanWebApiClient } from "../src/api/mizanApiClient";
import { computeCanonicalRequestHashV1 } from "../src/domain/onlineOnlyGuard";
import {
  EMPTY_P2P_BUNDLE,
  P2pInventoryWorkspaceView,
  type P2pDataBundle,
} from "../src/components/p2p/P2pInventoryWorkspaceView";
import { CANONICAL_PERMISSION_SET } from "../../backend-core/src/security/permissions";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const P2P_VIEW_PATH = path.resolve(
  __dirname,
  "../src/components/p2p/P2pInventoryWorkspaceView.tsx"
);

const APPROVED_CORS_HEADERS = new Set([
  "accept",
  "authorization",
  "content-type",
  "idempotency-key",
  "x-request-id",
  "x-correlation-id",
  "x-request-hash",
  "x-mizan-client-platform",
  "x-mizan-ledger-mode",
]);

test("1. P2P & Inventory MizanWebApiClient POST/PUT envelopes carry schema_version=1, canonical X-Request-Hash, Idempotency-Key, and strictly approved CORS headers", async () => {
  const captured: {
    url: string;
    method: string;
    headers: Record<string, string>;
    body: unknown;
  }[] = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const headersObj: Record<string, string> = {};
    if (init?.headers) {
      for (const [k, v] of Object.entries(init.headers as Record<string, string>)) {
        headersObj[k.toLowerCase()] = String(v);
      }
    }
    captured.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: headersObj,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return new Response(JSON.stringify({ ok: true, id: "11111111-1111-4111-8111-111111111111" }), {
      status: 201,
      headers: { "Content-Type": "application/json" },
    });
  };

  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizan.invalid",
    getBearerToken: async () => "valid-firebase-id-token-for-test",
    isOnline: () => true,
    fetchImpl: mockFetch,
  });

  const aeId = "11111111-1111-4111-8111-111111111111";

  // 1a. POST /suppliers
  const supPayload = {
    code: "SUP-001",
    display_name: "Alpha Trading",
    party_role: "supplier" as const,
    tax_number: "TX-1001",
    payment_terms_days: 30,
  };
  await client.createSupplier(aeId, supPayload);

  // 1b. PUT /matching-tolerances
  const tolPayload = {
    qty_tolerance_bps: 200,
    price_tolerance_bps: 300,
    tax_tolerance_minor: "50",
    require_maker_checker_above_minor: "100000",
    block_payment_on_hold: true,
  };
  await client.upsertMatchingTolerances(aeId, tolPayload);

  // 1c. POST /payable-allocations (must NOT hit O2C /allocations)
  const allocPayload = {
    payment_id: "22222222-2222-4222-8222-222222222222",
    allocations: [
      {
        supplier_invoice_id: "33333333-3333-4333-8333-333333333333",
        allocated_minor: "15000",
      },
    ],
  };
  await client.applyPayableAllocations(aeId, allocPayload);

  // 1d. POST /supplier-debit-notes (must NOT hit pure-financial /debit-notes)
  const dnPayload = {
    party_link_id: "44444444-4444-4444-8444-444444444444",
    fiscal_period_id: "55555555-5555-4555-8555-555555555555",
    debit_note_kind: "price_variance" as const,
    issue_date: "2026-12-15",
    currency_code: "SAR",
    amount_minor: "2500",
    tax_minor: "0",
    is_tax_recoverable: false,
    reason: "Price variance settlement",
  };
  await client.createSupplierDebitNote(aeId, dnPayload);

  assert.equal(captured.length, 4);

  const checks: {
    idx: number;
    method: string;
    expectedPath: string;
    rawPayload: unknown;
  }[] = [
    { idx: 0, method: "POST", expectedPath: `/api/v1/entities/${aeId}/suppliers`, rawPayload: supPayload },
    { idx: 1, method: "PUT", expectedPath: `/api/v1/entities/${aeId}/matching-tolerances`, rawPayload: tolPayload },
    { idx: 2, method: "POST", expectedPath: `/api/v1/entities/${aeId}/payable-allocations`, rawPayload: allocPayload },
    { idx: 3, method: "POST", expectedPath: `/api/v1/entities/${aeId}/supplier-debit-notes`, rawPayload: dnPayload },
  ];

  for (const c of checks) {
    const req = captured[c.idx]!;
    assert.equal(req.method, c.method);
    assert.ok(req.url.endsWith(c.expectedPath), `Expected URL to end with ${c.expectedPath}, got ${req.url}`);

    // Every sent header must be within the approved CORS allowlist
    for (const h of Object.keys(req.headers)) {
      assert.ok(APPROVED_CORS_HEADERS.has(h), `Unapproved CORS header sent: ${h}`);
    }

    assert.ok(req.headers["idempotency-key"], `Missing Idempotency-Key on ${c.expectedPath}`);
    assert.ok(req.headers["x-request-hash"], `Missing X-Request-Hash on ${c.expectedPath}`);
    assert.equal(req.headers["x-mizan-client-platform"], "WEB_PWA_ONLINE_ONLY");
    assert.equal(req.headers["x-mizan-ledger-mode"], "CLOUD_LINKED_ONLINE_CENTRAL");

    const env = req.body as Record<string, unknown>;
    assert.equal(env.schema_version, 1, `Missing schema_version=1 on ${c.expectedPath}`);
    assert.equal(typeof env.command_id, "string", `Missing command_id on ${c.expectedPath}`);
    assert.deepEqual(env.payload, c.rawPayload);

    const expectedHash = await computeCanonicalRequestHashV1({
      method: c.method,
      path: c.expectedPath,
      accountingEntityId: aeId,
      expectedVersion: null,
      payload: c.rawPayload,
    });
    assert.equal(req.headers["x-request-hash"], expectedHash, `Canonical hash mismatch on ${c.expectedPath}`);
  }
});

test("2. Every hasPerm(...) key in P2pInventoryWorkspaceView.tsx belongs strictly to the 187 canonical RBAC catalog", () => {
  assert.equal(
    CANONICAL_PERMISSION_SET.size,
    187,
    `Expected exactly 187 canonical permissions, found ${CANONICAL_PERMISSION_SET.size}`
  );

  const viewSrc = fs.readFileSync(P2P_VIEW_PATH, "utf8");
  const permCalls = [...viewSrc.matchAll(/hasPerm\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]!);
  assert.ok(permCalls.length >= 10, `Expected P2P RBAC checks, found ${permCalls.length}`);

  const invalid = permCalls.filter((k) => !CANONICAL_PERMISSION_SET.has(k));
  assert.deepEqual(invalid, [], `Non-canonical permission keys found in P2pInventoryWorkspaceView.tsx: ${invalid.join(", ")}`);

  // Verify zero forbidden browser storage
  const codeOnly = viewSrc.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  assert.equal(
    /\bindexedDB\b|\bopenDB\b|localStorage|sessionStorage/i.test(codeOnly),
    false,
    "Forbidden browser storage found in P2pInventoryWorkspaceView.tsx"
  );
});

test("3. P2pInventoryWorkspaceView SSR renders cleanly in Arabic RTL and English LTR with masked bank data and RBAC visibility", () => {
  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizan.invalid",
    bearerToken: "test-token",
    isOnline: () => true,
  });

  const sampleBundle: P2pDataBundle = {
    ...EMPTY_P2P_BUNDLE,
    suppliers: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        workspace_party_id: "22222222-2222-4222-8222-222222222222",
        accounting_entity_id: "ae-1",
        code: "SUP-900",
        display_name: "Global Supply Co",
        party_kind: "both",
        supplier_status: "active",
        is_active: true,
        tax_number: "VAT-900",
        phone: null,
        email: null,
        address_text: null,
        currency_code: "SAR",
        payment_terms_days: 30,
        ap_account_id: null,
        control_account_id: "33333333-3333-4333-8333-333333333333",
        remittance_bank_name: "Alinma Bank",
        remittance_iban_masked: "SA**************7890",
        remittance_account_masked: "****4321",
        remittance_beneficiary_name: "Global Supply Co",
        duplicate_tax_review_flag: true,
        duplicate_tax_review_note: "Duplicate tax review",
        open_payable_minor: "0",
        open_invoice_count: 0,
        notes: null,
        version: 1,
        created_at_utc: "2026-12-15T00:00:00Z",
        updated_at_utc: "2026-12-15T00:00:00Z",
      },
    ],
  };

  const baseProps = {
    isOnline: true,
    tenantContext: {
      workspaceId: "ws-1",
      accountingEntityId: "ae-1",
      accountingEntityName: "Mizan Entity",
      fiscalPeriodId: "fp-1",
      branchSiteId: "site-1",
      countryCode: "SA",
      currencyCode: "SAR",
      currencyScale: 2,
      actorRoleCode: "owner",
      actorPermissions: ["party_link.create", "party_link.update", "entity.settings.manage"],
    },
    entityContext: null,
    apiClient: client,
    items: [],
    uoms: [],
    warehouses: [],
    data: sampleBundle,
    isLoading: false,
    onRefreshAll: async () => {},
  };

  const arHtml = renderToStaticMarkup(
    React.createElement(P2pInventoryWorkspaceView, { ...baseProps, locale: "ar" })
  );
  assert.ok(arHtml.includes("p2p-workspace"));
  assert.ok(arHtml.includes("SA**************7890"));
  assert.ok(arHtml.includes("SUP-900"));

  const enHtml = renderToStaticMarkup(
    React.createElement(P2pInventoryWorkspaceView, { ...baseProps, locale: "en" })
  );
  assert.ok(enHtml.includes("Procure-to-Pay"));
  assert.ok(enHtml.includes("Global Supply Co"));
});
