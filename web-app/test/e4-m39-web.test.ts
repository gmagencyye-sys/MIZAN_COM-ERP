import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient, type EntityContextData } from "../src/api/mizanApiClient";
import { RentalLeasesView } from "../src/components/e4/RentalLeasesView";
import { getDictionary } from "../src/domain/i18n";
import { searchQuickJumpItems, WEB_UNIVERSAL_60_MODULES } from "../src/domain/modulesCatalog";
import { createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";

const AE_ID = "11111111-1111-4111-8111-111111111111";

function makeEntityContext(
  roleCode: "owner" | "admin" | "accountant" | "operator" | "viewer",
  permissions: readonly string[]
): EntityContextData {
  return {
    accounting_entity_id: AE_ID,
    accounting_entity_name: "Mizan E4 Rental Entity",
    workspace_id: "22222222-2222-4222-8222-222222222222",
    legal_entity_id: null,
    legal_entity_name: null,
    country_code: "SA",
    base_currency: { code: "SAR", name: "Saudi Riyal", minor_unit_scale: 2 },
    currencies: [
      { code: "SAR", name: "Saudi Riyal", minor_unit_scale: 2, is_base: true },
      { code: "USD", name: "US Dollar", minor_unit_scale: 2, is_base: false },
    ],
    sites: [],
    fiscal_periods: [
      {
        id: "33333333-3333-4333-8333-333333333333",
        period_code: "2026-01",
        start_date: "2026-01-01",
        end_date: "2026-12-31",
        status: "open",
      },
    ],
    tax_rates: [],
    ledger_accounts: [
      { id: "44444444-4444-4444-8444-444444444441", code: "1250", name: "Lease Receivable", account_class: "asset", currency_code: "SAR", is_postable: true },
      { id: "44444444-4444-4444-8444-444444444442", code: "4300", name: "Lease Revenue", account_class: "revenue", currency_code: "SAR", is_postable: true },
      { id: "44444444-4444-4444-8444-444444444443", code: "2350", name: "Deposit Liability", account_class: "liability", currency_code: "SAR", is_postable: true },
    ],
    cash_accounts: [],
    bank_accounts: [],
    uoms: [],
    posting_maps: {},
    actor: {
      user_id: "77777777-7777-4777-8777-777777777777",
      username: "rental-test",
      display_name: "Rental Test",
      role_code: roleCode,
      permissions,
    },
  };
}

const tenantContext = {
  ...createEmptyTenantContext(),
  accountingEntityId: AE_ID,
  currencyCode: "SAR",
  currencyScale: 2,
  fiscalPeriodId: "33333333-3333-4333-8333-333333333333",
};

test("E4 Web M39: RentalLeasesView enforces RBAC gating, AR RTL layout, and ADR-023 Online-Only banner", () => {
  const client = new MizanWebApiClient({
    baseUrl: "https://api.test.mizancom.example",
    windowOrigin: "https://app.test.mizancom.example",
    allowedOrigins: ["https://api.test.mizancom.example"],
    bearerToken: "test-token",
    isOnline: () => true,
    fetchImpl: async () => new Response(JSON.stringify({ ok: true, data: { items: [] } }), { status: 200 }),
  });

  // Owner sees Arabic RTL create contract form and offline lock banner when offline
  const ownerArHtml = renderToStaticMarkup(
    React.createElement(RentalLeasesView, {
      locale: "ar",
      dict: getDictionary("ar"),
      isOnline: false,
      tenantContext,
      entityContext: makeEntityContext("owner", [
        "fixed_asset.read",
        "fixed_asset.create",
        "journal_draft.create",
        "approval.approve",
      ]),
      apiClient: client,
    })
  );
  assert.match(ownerArHtml, /dir="rtl"/);
  assert.match(ownerArHtml, /data-testid="rental-leases-view"/);
  assert.match(ownerArHtml, /data-testid="rental-contract-create-form"/);
  assert.match(ownerArHtml, /data-testid="rental-offline-banner"/);

  // Viewer sees read-only view without create contract form
  const viewerEnHtml = renderToStaticMarkup(
    React.createElement(RentalLeasesView, {
      locale: "en",
      dict: getDictionary("en"),
      isOnline: true,
      tenantContext,
      entityContext: makeEntityContext("viewer", ["fixed_asset.read"]),
      apiClient: client,
    })
  );
  assert.match(viewerEnHtml, /dir="ltr"/);
  assert.equal(viewerEnHtml.includes('data-testid="rental-contract-create-form"'), false);

  // Operator without fixed_asset.read does not render the workspace
  const operatorHtml = renderToStaticMarkup(
    React.createElement(RentalLeasesView, {
      locale: "en",
      dict: getDictionary("en"),
      isOnline: true,
      tenantContext,
      entityContext: makeEntityContext("operator", ["sales_invoice.read"]),
      apiClient: client,
    })
  );
  assert.equal(operatorHtml.includes('data-testid="rental-leases-view"'), false);
});

test("E4 Web M39: catalog parity (47 true / 13 false), quick jump, CON-13, and typed API envelope client", async () => {
  const m39 = WEB_UNIVERSAL_60_MODULES.find((item) => item.code === "M39");
  assert.equal(m39?.functional_module_id, 39);
  assert.equal(m39?.isImplemented, true);
  assert.equal(m39?.requiredReadPermission, "fixed_asset.read");
  assert.equal(WEB_UNIVERSAL_60_MODULES.filter((item) => item.isImplemented).length, 47);
  assert.equal(WEB_UNIVERSAL_60_MODULES.filter((item) => !item.isImplemented).length, 13);
  assert.ok(searchQuickJumpItems("rental").some((item) => item.key === "assets-rentals"));
  assert.ok(searchQuickJumpItems("إيجار").some((item) => item.key === "assets-rentals"));

  // Verify CON-13: no hardcoded SAR/USD/YER defaults in RentalLeasesView source & no imports from backend-core/src
  const rentalViewSource = readFileSync(new URL("../src/components/e4/RentalLeasesView.tsx", import.meta.url), "utf8");
  const selfSource = readFileSync(new URL("./e4-m39-web.test.ts", import.meta.url), "utf8");
  assert.match(rentalViewSource, /entityContext\?\.currencies/);
  assert.equal(/["'](SAR|USD|YER)["']/.test(rentalViewSource), false, "CON-13: RentalLeasesView must not hardcode currencies");
  assert.equal(/^\s*(import|export)\b[^;\n]*backend-core\/src/m.test(selfSource), false, "Web test must stay isolated from backend-core/src");

  // Verify MizanWebApiClient wraps M39 mutations in CLOUD_LINKED_ONLINE_CENTRAL envelope with Idempotency-Key
  const requests: Array<{ url: string; method: string; body: string | null; hasIdem: boolean }> = [];
  const api = new MizanWebApiClient({
    baseUrl: "https://api.test.mizancom.example",
    windowOrigin: "https://app.test.mizancom.example",
    allowedOrigins: ["https://api.test.mizancom.example"],
    getBearerToken: async () => "test-token-1234",
    isOnline: () => true,
    fetchImpl: async (input, init) => {
      const headers = new Headers(init?.headers);
      requests.push({
        url: String(input),
        method: init?.method ?? "GET",
        body: typeof init?.body === "string" ? init.body : null,
        hasIdem: headers.has("Idempotency-Key"),
      });
      return new Response(
        JSON.stringify({
          ok: true,
          data: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", asset_code: "RNT-1", name: "Asset", status: "available" },
        }),
        { status: 201 }
      );
    },
  });

  const res = await api.createRentalAsset(AE_ID, {
    asset_code: "RNT-1",
    name: "Excavator",
    asset_category: "equipment",
    currency_code: "OMR",
    standard_rate_minor: "50000",
  });
  assert.equal(res.ok, true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.method, "POST");
  assert.equal(requests[0]?.hasIdem, true);
  const parsedBody = JSON.parse(requests[0]!.body!) as { execution_mode: string; payload: { currency_code: string } };
  assert.equal(parsedBody.execution_mode, "CLOUD_LINKED_ONLINE_CENTRAL");
  assert.equal(parsedBody.payload.currency_code, "OMR");
});
