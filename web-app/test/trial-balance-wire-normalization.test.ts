import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient, normalizeTrialBalanceRow } from "../src/api/mizanApiClient";
import { JournalLedgerView } from "../src/components/JournalLedgerView";
import { getDictionary } from "../src/domain/i18n";
import type { ActiveTenantContext } from "../src/domain/onlineOnlyGuard";

function makeTenantContext(): ActiveTenantContext {
  return {
    workspaceId: "ws-1",
    accountingEntityId: "11111111-1111-4111-8111-111111111111",
    accountingEntityName: "Mizan Test Entity",
    fiscalPeriodId: "fp-2026-04",
    branchSiteId: "site-main",
    countryCode: null,
    currencyCode: "USD",
    currencyScale: 2,
    actorRoleCode: "owner",
    actorPermissions: ["journal.read", "journal.post", "report.trial_balance.read"],
  };
}

test("TrialBalance wire normalization maps PostgreSQL v_trial_balance columns cleanly", async () => {
  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizan.com",
    windowOrigin: "https://erp.mizan.com",
    allowedOrigins: ["https://api.mizan.com"],
    isOnline: () => true,
    getBearerToken: async () => "token-123",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          ok: true,
          data: {
            accounting_entity_id: "11111111-1111-4111-8111-111111111111",
            rows: [
              {
                account_id: "acc-1010",
                account_code: "1010",
                account_name: "Cash on Hand",
                account_class: "asset",
                currency_code: "USD",
                debit_minor: "150050",
                credit_minor: "25000",
                net_base_minor: "125050",
              },
              {
                account_id: "acc-4010",
                account_code: "4010",
                account_name: "Sales Revenue",
                account_class: "revenue",
                currency_code: "USD",
                debit_minor: "0",
                credit_minor: "125050",
                net_base_minor: "-125050",
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      ),
  });

  const res = await client.getTrialBalance("11111111-1111-4111-8111-111111111111");
  assert.equal(res.ok, true);
  assert.ok(res.data);
  assert.equal(res.data.rows.length, 2);

  assert.deepEqual(res.data.rows[0], {
    account_id: "acc-1010",
    account_code: "1010",
    account_name: "Cash on Hand",
    normal_side: "debit",
    total_debit_minor: "150050",
    total_credit_minor: "25000",
    net_minor: "125050",
    account_class: "asset",
    currency_code: "USD",
  });
  assert.equal(res.data.rows[1].normal_side, "credit");
  assert.equal(res.data.rows[1].net_minor, "-125050");

  // Regression: mounting JournalLedgerView with normalized wire rows must NOT throw
  // TypeError: Cannot read properties of undefined (reading 'trim') inside monetary.ts
  const html = renderToStaticMarkup(
    React.createElement(JournalLedgerView, {
      locale: "en",
      dict: getDictionary("en"),
      isOnline: true,
      tenantContext: makeTenantContext(),
      trialBalanceRows: res.data.rows,
      onPostJournal: async () => "doc-1",
    })
  );
  assert.ok(html.includes("1,500.50"), "Expected formatted debit amount");
  assert.ok(html.includes("250.00"), "Expected formatted credit amount");
  assert.ok(html.includes("1,250.50 USD"), "Expected formatted net balance");
});

test("TrialBalance wire normalization fails closed on missing minor string fields", async () => {
  assert.throws(() =>
    normalizeTrialBalanceRow({
      account_id: "acc-bad",
      account_code: "9999",
      account_name: "Broken Row",
    })
  );

  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizan.com",
    windowOrigin: "https://erp.mizan.com",
    allowedOrigins: ["https://api.mizan.com"],
    isOnline: () => true,
    getBearerToken: async () => "token-123",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          ok: true,
          data: {
            accounting_entity_id: "11111111-1111-4111-8111-111111111111",
            rows: [
              {
                account_id: "acc-bad",
                account_code: "9999",
                account_name: "Broken Row",
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      ),
  });
  const res = await client.getTrialBalance("11111111-1111-4111-8111-111111111111");
  assert.equal(res.ok, false);
  assert.equal(res.errorCode, "INVALID_TRIAL_BALANCE_PAYLOAD");
});
