import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient } from "../src/api/mizanApiClient";
import { createPriceTierRequestGuard, PriceTiersView } from "../src/components/commercial/PriceTiersView";
import { createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";

const AE_ID = "00000000-0000-4000-8000-000000000001";
const ITEM_ID = "00000000-0000-4000-8000-000000000002";

test("E3 Price Tiers API client uses the existing E3 REST routes and command envelope", async () => {
  const calls: Array<{ url: string; method: string; headers: Headers; body?: string }> = [];
  const tier = {
    id: "00000000-0000-4000-8000-000000000003",
    accounting_entity_id: AE_ID,
    item_id: ITEM_ID,
    tier_code: "WHOLESALE",
    currency_code: "SAR",
    min_qty_scaled: "100",
    unit_price_minor: "850",
  };
  const mockFetch: typeof fetch = async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    calls.push({ url, method, headers: new Headers(init?.headers), body: typeof init?.body === "string" ? init.body : undefined });
    const payload = url.includes("/resolve")
      ? { ok: true, data: { tier } }
      : method === "POST"
        ? { ok: true, command_id: "cmd-1", resource_id: tier.id, data: tier }
        : { ok: true, data: { items: [tier] } };
    return new Response(JSON.stringify(payload), { status: method === "POST" ? 201 : 200, headers: { "content-type": "application/json" } });
  };
  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizan.test",
    bearerToken: "test-token",
    allowedOrigins: ["https://api.mizan.test"],
    isOnline: () => true,
    fetchImpl: mockFetch,
  });

  const list = await client.listPriceTiers(AE_ID, ITEM_ID);
  const created = await client.createPriceTier(AE_ID, {
    item_id: ITEM_ID,
    tier_code: "WHOLESALE",
    currency_code: "SAR",
    min_qty_scaled: "100",
    unit_price_minor: "850",
  }, "price-tier-idem-1");
  const resolved = await client.resolvePriceTier(AE_ID, {
    itemId: ITEM_ID,
    currencyCode: "SAR",
    qtyScaled: "600",
    tierCode: "WHOLESALE",
  });

  assert.equal(list.ok, true);
  assert.equal(list.data?.items[0]?.id, tier.id);
  assert.equal(created.status, 201);
  assert.equal(created.data?.id, tier.id);
  assert.equal(resolved.data?.tier?.unit_price_minor, "850");
  assert.equal(calls.length, 3);
  assert.equal(calls[0]?.method, "GET");
  assert.ok(calls[0]?.url.endsWith("/api/v1/entities/" + AE_ID + "/price-tiers?item_id=" + ITEM_ID));
  assert.ok(calls[1]?.url.endsWith("/api/v1/entities/" + AE_ID + "/price-tiers"));
  assert.equal(calls[1]?.headers.get("Authorization"), "Bearer test-token");
  assert.equal(calls[1]?.headers.get("Idempotency-Key"), "price-tier-idem-1");
  const command = JSON.parse(calls[1]?.body ?? "{}");
  assert.equal(command.execution_mode, "CLOUD_LINKED_ONLINE_CENTRAL");
  assert.equal(command.schema_version, 1);
  assert.deepEqual(command.payload, {
    item_id: ITEM_ID,
    tier_code: "WHOLESALE",
    currency_code: "SAR",
    min_qty_scaled: "100",
    unit_price_minor: "850",
  });
  const resolveUrl = new URL(calls[2]!.url);
  assert.equal(resolveUrl.pathname, "/api/v1/entities/" + AE_ID + "/price-tiers/resolve");
  assert.equal(resolveUrl.searchParams.get("item_id"), ITEM_ID);
  assert.equal(resolveUrl.searchParams.get("qty_scaled"), "600");
  assert.equal(resolveUrl.searchParams.get("tier_code"), "WHOLESALE");
});

test("E3 Price Tiers SSR is bilingual, online-only, and hides create controls without manage permission", () => {
  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizan.test",
    bearerToken: "test-token",
    allowedOrigins: ["https://api.mizan.test"],
    isOnline: () => true,
    fetchImpl: async () => new Response(JSON.stringify({ ok: true, data: { items: [] } }), { status: 200 }),
  });
  const tenantContext = {
    ...createEmptyTenantContext(),
    accountingEntityId: AE_ID,
    currencyCode: "SAR",
    currencyScale: 2,
    actorPermissions: ["item.read"],
  };
  const items = [{
    id: ITEM_ID,
    accounting_entity_id: AE_ID,
    sku: "ITEM-01",
    name: "Sample Item",
    item_type: "stock",
    uom_id: "00000000-0000-4000-8000-000000000004",
    valuation_method: "wavg",
    default_unit_price_minor: "1000",
    inventory_account_id: null,
    cogs_account_id: null,
    revenue_account_id: null,
    is_active: true,
    version: 1,
    created_at_utc: "2026-01-01T00:00:00.000Z",
    updated_at_utc: "2026-01-01T00:00:00.000Z",
  }] as never;

  const html = renderToStaticMarkup(React.createElement(PriceTiersView, {
    locale: "ar",
    isOnline: true,
    tenantContext,
    entityContext: null,
    apiClient: client,
    items,
  }));
  assert.ok(html.includes('data-testid="e3-price-tiers-workspace"'));
  assert.ok(html.includes('data-testid="price-tier-readonly"'));
  assert.equal(html.includes('data-testid="price-tier-create-form"'), false);
  assert.ok(html.includes("التسعير حسب شرائح الكمية"));

  const englishHtml = renderToStaticMarkup(React.createElement(PriceTiersView, {
    locale: "en",
    isOnline: true,
    tenantContext,
    entityContext: null,
    apiClient: client,
    items,
  }));
  assert.ok(englishHtml.includes("Quantity Price Tiers"));
  assert.ok(englishHtml.includes("You can view price tiers, but creating them requires pricing-management permission."));
});


test("E3 Price Tiers request guard invalidates stale tenant responses and superseded refreshes", () => {
  const guard = createPriceTierRequestGuard();
  const tenantARequest = guard.begin();
  assert.equal(guard.isCurrent(tenantARequest), true);

  // Tenant switch / effect cleanup invalidates the in-flight response.
  guard.invalidate();
  assert.equal(guard.isCurrent(tenantARequest), false);

  const tenantBRequest = guard.begin();
  assert.equal(guard.isCurrent(tenantBRequest), true);

  // A newer refresh supersedes an older refresh for the same entity too.
  const newerTenantBRequest = guard.begin();
  assert.equal(guard.isCurrent(tenantBRequest), false);
  assert.equal(guard.isCurrent(newerTenantBRequest), true);
});
