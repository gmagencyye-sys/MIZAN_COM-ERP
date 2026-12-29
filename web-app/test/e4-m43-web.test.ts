import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient, type EntityContextData } from "../src/api/mizanApiClient";
import { ProductionOrdersView } from "../src/components/e4/ProductionOrdersView";
import { getDictionary } from "../src/domain/i18n";
import { createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";

const dir = dirname(fileURLToPath(import.meta.url));
const AE = "11111111-1111-4111-8111-111111111111";
const tenant = { ...createEmptyTenantContext(), accountingEntityId: AE };
function entity(permissions: readonly string[]): EntityContextData {
  return {
    accounting_entity_id: AE, accounting_entity_name: "M43 Test", workspace_id: "22222222-2222-4222-8222-222222222222",
    legal_entity_id: null, legal_entity_name: null, country_code: null, base_currency: null, currencies: [], sites: [],
    fiscal_periods: [], tax_rates: [], ledger_accounts: [], cash_accounts: [], bank_accounts: [], uoms: [], posting_maps: {},
    actor: { user_id: "77777777-7777-4777-8777-777777777777", username: "m43-test", display_name: "M43 Test", role_code: "operator", permissions },
  };
}
const api = new MizanWebApiClient({
  baseUrl: "https://api.test.mizancom.example", windowOrigin: "https://app.test.mizancom.example",
  allowedOrigins: ["https://api.test.mizancom.example"], bearerToken: "test-token", isOnline: () => true,
  fetchImpl: async () => new Response(JSON.stringify({ ok: true, data: { items: [], boms: [], warehouses: [] } }), { status: 200 }),
});
const operatorPermissions = ["production_order.read","production_order.create","production_order.update","production_order.release","production_order.complete"];

test("M43 Web renders bilingual Online-Only production controls and respects Light/Dark tokens", () => {
  const markup = renderToStaticMarkup(React.createElement(ProductionOrdersView, {
    locale: "en", dict: getDictionary("en"), isOnline: true, tenantContext: tenant,
    entityContext: entity(operatorPermissions), apiClient: api,
  }));
  assert.match(markup, /data-testid="m43-production-orders-view"/);
  assert.match(markup, /data-testid="m43-order-form"/);
  assert.match(markup, /Planned → Released → Completed/);
  assert.match(markup, /dark:bg-slate-900/);
  assert.match(markup, /bg-white/);
  assert.equal(markup.includes("Material cost"), false, "operator must not receive a cost column");
  assert.equal(markup.includes('data-testid="m43-cost-'), false);
});

test("M43 viewer is read-only and owner/accountant cost visibility follows report.cost_margin.read", () => {
  const viewer = renderToStaticMarkup(React.createElement(ProductionOrdersView, {
    locale: "en", dict: getDictionary("en"), isOnline: true, tenantContext: tenant,
    entityContext: entity(["production_order.read"]), apiClient: api,
  }));
  assert.match(viewer, /data-testid="m43-production-orders-view"/);
  assert.equal(viewer.includes('data-testid="m43-order-form"'), false);
  assert.equal(viewer.includes("Material cost"), false);

  const accountant = renderToStaticMarkup(React.createElement(ProductionOrdersView, {
    locale: "en", dict: getDictionary("en"), isOnline: true, tenantContext: tenant,
    entityContext: entity(["production_order.read","report.cost_margin.read"]), apiClient: api,
  }));
  assert.match(accountant, /Material cost/);
});

test("M43 Arabic offline state is explicit and mutations are disabled", () => {
  const markup = renderToStaticMarkup(React.createElement(ProductionOrdersView, {
    locale: "ar", dict: getDictionary("ar"), isOnline: false, tenantContext: tenant,
    entityContext: entity(operatorPermissions), apiClient: api,
  }));
  assert.match(markup, /أوامر الإنتاج والتصنيع/);
  assert.match(markup, /data-testid="m43-offline"/);
  assert.match(markup, /لا توجد مسودات دون اتصال/);
  const saveButton = markup.match(/<button[^>]*data-testid="m43-save"[^>]*>/)?.[0] ?? "";
  assert.ok(saveButton.includes("disabled"), "offline mode must disable the create action");
});

test("M43 quantity validation stays BigInt-only and the view never creates an offline ledger", () => {
  const source = readFileSync(resolve(dir, "../src/components/e4/ProductionOrdersView.tsx"), "utf8");
  assert.ok(source.includes("BigInt("));
  assert.equal(/\bNumber\s*\(/.test(source), false, "scaled quantities must never pass through Number()");
  assert.equal(source.includes("localStorage"), false);
  assert.equal(source.includes("indexedDB"), false);
  assert.equal(source.includes("navigator.serviceWorker"), false);
});
