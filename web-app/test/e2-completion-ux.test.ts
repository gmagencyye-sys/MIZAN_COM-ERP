import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient } from "../src/api/mizanApiClient";
import { JournalLedgerView } from "../src/components/JournalLedgerView";
import { FinancialReportsView } from "../src/components/batch3/FinancialReportsView";
import { UnifiedPartiesView } from "../src/components/o2c/UnifiedPartiesView";
import { getDictionary } from "../src/domain/i18n";
import { createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webAppRoot = path.resolve(__dirname, "..");

const TEST_AE_ID = "00000000-0000-4000-8000-000000000001";
const TEST_WS_ID = "00000000-0000-4000-8000-000000000010";
const TEST_JOURNAL_ID = "00000000-0000-4000-8000-000000000021";
const TEST_ENTRY_ID = "00000000-0000-4000-8000-000000000022";
const TEST_PARTY_ID = "00000000-0000-4000-8000-000000000023";

function makeActiveContext() {
  return {
    ...createEmptyTenantContext(),
    workspaceId: TEST_WS_ID,
    accountingEntityId: TEST_AE_ID,
    accountingEntityName: "MIZANCOM Universal Entity",
    currencyCode: "USD",
    currencyScale: 2,
    permissions: ["journal.read", "journal.post", "journal.reverse", "party_identity.read", "party_identity.manage", "export.csv", "export.pdf"],
  };
}

test("E2 API Client: exposes M03 journals, JE reversal, and M06 unified parties methods with strict endpoints", async () => {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const mockFetch: typeof fetch = async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    calls.push({ url, method: init?.method ?? "GET", body: typeof init?.body === "string" ? init.body : undefined });
    return new Response(JSON.stringify({ ok: true, data: {} }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizancom.test",
    bearerToken: "tok-123",
    allowedOrigins: ["https://api.mizancom.test"],
    isOnline: () => true,
    fetchImpl: mockFetch,
  });

  await client.listJournals(TEST_AE_ID);
  await client.createJournal(TEST_AE_ID, { code: "GJ", name: "General", journal_type: "general", is_active: true });
  await client.updateJournal(TEST_AE_ID, TEST_JOURNAL_ID, 1, { name: "General Main" });
  await client.reverseJournalEntry(TEST_AE_ID, TEST_ENTRY_ID, {
    fiscal_period_id: "00000000-0000-4000-8000-000000000099",
    reversal_date: "2026-06-15",
    reason: "Correction",
  });
  await client.listUnifiedParties(TEST_AE_ID, { role: "both", q: "Acme" });
  await client.createUnifiedParty(TEST_AE_ID, { display_name: "Acme Trading", link_role: "both", credit_limit_minor: "50000" });
  await client.updateUnifiedParty(TEST_AE_ID, TEST_PARTY_ID, 1, { display_name: "Acme Global" });

  assert.equal(calls.length, 7);
  assert.ok(calls[0]!.url.endsWith(`/api/v1/entities/${TEST_AE_ID}/journals`));
  assert.equal(calls[0]!.method, "GET");
  assert.equal(calls[1]!.method, "POST");
  assert.equal(calls[2]!.method, "PATCH");
  assert.ok(calls[2]!.url.endsWith(`/journals/${TEST_JOURNAL_ID}`));
  assert.equal(calls[3]!.method, "POST");
  assert.ok(calls[3]!.url.endsWith(`/journal-entries/${TEST_ENTRY_ID}/reverse`));
  assert.ok(calls[4]!.url.includes(`/api/v1/entities/${TEST_AE_ID}/parties?role=both&q=Acme`));
  assert.equal(calls[5]!.method, "POST");
  assert.equal(calls[6]!.method, "PATCH");
  assert.ok(calls[6]!.url.endsWith(`/parties/${TEST_PARTY_ID}`));
});

test("E2 JournalLedgerView SSR: renders named journals manager and journal select dropdown in ar and en", () => {
  for (const locale of ["ar", "en"] as const) {
    const html = renderToStaticMarkup(
      React.createElement(JournalLedgerView, {
        locale,
        dict: getDictionary(locale),
        isOnline: true,
        tenantContext: makeActiveContext(),
        trialBalanceRows: [],
        onPostJournal: async () => "OK",
      })
    );
    assert.ok(html.includes('data-testid="named-journals-manager"'), `Missing named journals manager (${locale})`);
    assert.ok(html.includes('data-testid="toggle-journals-manager-btn"'), `Missing journals toggle (${locale})`);
    assert.ok(html.includes('data-testid="journal-select"'), `Missing journal select (${locale})`);
  }
});

test("E2 FinancialReportsView SSR: renders supplier_statement tab and accessible labels in ar and en", () => {
  const apiClient = new MizanWebApiClient({
    baseUrl: "https://api.mizancom.test",
    bearerToken: "tok",
    allowedOrigins: ["https://api.mizancom.test"],
    isOnline: () => true,
  });
  for (const locale of ["ar", "en"] as const) {
    const html = renderToStaticMarkup(
      React.createElement(FinancialReportsView, {
        locale,
        isOnline: true,
        tenantContext: makeActiveContext(),
        entityContext: null,
        apiClient,
        customers: [],
        suppliers: [],
      })
    );
    assert.ok(html.includes('data-testid="report-tab-supplier_statement"'), `Missing supplier statement tab (${locale})`);
    assert.ok(html.includes('for="report-start-date"'), `Missing start date label (${locale})`);
    assert.ok(html.includes('for="report-end-date"'), `Missing end date label (${locale})`);
    assert.ok(html.includes('data-testid="report-tab-trial_balance"'));
    assert.ok(html.includes('data-testid="report-tab-income_statement"'));
    assert.ok(html.includes('data-testid="report-tab-balance_sheet"'));
  }
});

test("E2 UnifiedPartiesView SSR: renders directory, search, role filter, and create button in ar and en", () => {
  const apiClient = new MizanWebApiClient({
    baseUrl: "https://api.mizancom.test",
    bearerToken: "tok",
    allowedOrigins: ["https://api.mizancom.test"],
    isOnline: () => true,
  });
  for (const locale of ["ar", "en"] as const) {
    const html = renderToStaticMarkup(
      React.createElement(UnifiedPartiesView, {
        locale,
        isOnline: true,
        tenantContext: makeActiveContext(),
        entityContext: null,
        apiClient,
      })
    );
    assert.ok(html.includes('data-testid="unified-parties-view"'));
    assert.ok(html.includes('data-testid="create-party-btn"'));
    assert.ok(html.includes('data-testid="party-search-input"'));
    assert.ok(html.includes('data-testid="party-role-filter"'));
    assert.ok(html.includes('data-testid="party-refresh-btn"'));
  }
});

test("E2 Static Guards: Zero-Country-Lock and role selector present in O2cWorkspaceView & App wiring", () => {
  const partiesSource = fs.readFileSync(
    path.join(webAppRoot, "src/components/o2c/UnifiedPartiesView.tsx"),
    "utf8"
  );
  assert.equal(partiesSource.includes('useState("SA")'), false, "Hardcoded country SA not allowed (Zero-Country-Lock)");
  assert.equal(partiesSource.includes("formIsCustomer"), false, "Must use strict link_role wire contract");

  const o2cSource = fs.readFileSync(
    path.join(webAppRoot, "src/components/o2c/O2cWorkspaceView.tsx"),
    "utf8"
  );
  assert.ok(o2cSource.includes('data-testid="cust-role-select"'));

  const appSource = fs.readFileSync(path.join(webAppRoot, "src/App.tsx"), "utf8");
  assert.ok(appSource.includes('data-testid="commercial-tab-parties"'));
  assert.ok(appSource.includes("suppliers={p2pData.suppliers}"));
});
