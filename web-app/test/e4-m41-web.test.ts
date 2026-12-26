import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient, type EntityContextData } from "../src/api/mizanApiClient";
import { WorkOrdersView } from "../src/components/e4/WorkOrdersView";
import { getDictionary } from "../src/domain/i18n";
import { WEB_UNIVERSAL_60_MODULES } from "../src/domain/modulesCatalog";
import { createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";

const __dirname = dirname(fileURLToPath(import.meta.url));
const AE_ID = "11111111-1111-4111-8111-111111111111";

function makeEntityContext(permissions: readonly string[]): EntityContextData {
  return {
    accounting_entity_id: AE_ID,
    accounting_entity_name: "Mizan M41 Test Entity",
    workspace_id: "22222222-2222-4222-8222-222222222222",
    legal_entity_id: null,
    legal_entity_name: null,
    country_code: "SA",
    base_currency: { code: "SAR", name: "Saudi Riyal", minor_unit_scale: 2 },
    currencies: [{ code: "SAR", name: "Saudi Riyal", minor_unit_scale: 2, is_base: true }],
    sites: [{ id: "33333333-3333-4333-8333-333333333333", code: "HQ", name: "Head Office", is_active: true }],
    fiscal_periods: [],
    tax_rates: [],
    ledger_accounts: [],
    cash_accounts: [],
    bank_accounts: [],
    uoms: [],
    posting_maps: {},
    actor: {
      user_id: "77777777-7777-4777-8777-777777777777",
      username: "m41-test",
      display_name: "M41 Test",
      role_code: "owner",
      permissions,
    },
  };
}

const tenantContext = {
  ...createEmptyTenantContext(),
  accountingEntityId: AE_ID,
  currencyCode: "SAR",
  currencyScale: 2,
};

describe("Web App M41 Work Orders & Maintenance (Online-Only, BigInt, RBAC)", () => {
  it("keeps the M41 view isolated from backend code and avoids floating-point money calculations", () => {
    const source = readFileSync(resolve(__dirname, "../src/components/e4/WorkOrdersView.tsx"), "utf8");
    assert.equal(source.includes("backend-core"), false);
    assert.equal(/\b(SAR|USD|YER)\b/.test(source), false, "CON-13: currency must come from entity context");
    assert.equal(source.includes("Number("), false, "AUD-09: no Number() money calculations");
    assert.ok(source.includes("BigInt("), "Money must use BigInt minor units");
    assert.ok(source.includes("isOnline"), "M41 must remain Online-Only");
    assert.ok(source.includes("work_order.read"), "M41 must enforce permission-based rendering");
  });

  it("renders the Arabic RTL workspace and hides it without work_order.read", () => {
    const client = new MizanWebApiClient({
      baseUrl: "https://api.test.mizancom.example",
      windowOrigin: "https://app.test.mizancom.example",
      allowedOrigins: ["https://api.test.mizancom.example"],
      bearerToken: "test-token",
      isOnline: () => true,
      fetchImpl: async () => new Response(JSON.stringify({ ok: true, data: { items: [], summary: {} } }), { status: 200 }),
    });
    const denied = renderToStaticMarkup(React.createElement(WorkOrdersView, {
      locale: "ar",
      dict: getDictionary("ar"),
      isOnline: true,
      tenantContext,
      entityContext: makeEntityContext(["project.read"]),
      apiClient: client,
    }));
    assert.equal(denied.includes('data-testid="m41-work-orders-view"'), false);

    const owner = renderToStaticMarkup(React.createElement(WorkOrdersView, {
      locale: "ar",
      dict: getDictionary("ar"),
      isOnline: false,
      tenantContext,
      entityContext: makeEntityContext(["work_order.read", "work_order.create", "report.cost_margin.read"]),
      apiClient: client,
    }));
    assert.match(owner, /dir="rtl"/);
    assert.match(owner, /data-testid="m41-work-orders-view"/);
    assert.match(owner, /data-testid="m41-create-work-order-form"/);
    assert.match(owner, /data-testid="m41-offline-banner"/);
  });

  it("wraps M41 mutations in the central online command envelope with idempotency", async () => {
    const requests: Array<{ url: string; method: string; body: string | null; hasIdem: boolean }> = [];
    const client = new MizanWebApiClient({
      baseUrl: "https://api.test.mizancom.example",
      windowOrigin: "https://app.test.mizancom.example",
      allowedOrigins: ["https://api.test.mizancom.example"],
      bearerToken: "test-token",
      isOnline: () => true,
      fetchImpl: async (input, init) => {
        const headers = new Headers(init?.headers);
        requests.push({
          url: String(input),
          method: init?.method ?? "GET",
          body: typeof init?.body === "string" ? init.body : null,
          hasIdem: headers.has("Idempotency-Key"),
        });
        return new Response(JSON.stringify({
          ok: true,
          data: { work_order: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" } },
        }), { status: 201 });
      },
    });
    const result = await client.createWorkOrder(AE_ID, {
      work_order_number: "WO-WEB-1",
      title: "Generator inspection",
      scheduled_date: "2026-05-10",
      currency_code: "SAR",
      estimated_cost_minor: "12000",
    });
    assert.equal(result.ok, true);
    assert.equal(requests.length, 1);
    assert.equal(requests[0]?.method, "POST");
    assert.equal(requests[0]?.url.endsWith("/api/v1/entities/" + AE_ID + "/work-orders"), true);
    assert.equal(requests[0]?.hasIdem, true);
    const body = JSON.parse(requests[0]!.body!) as { execution_mode: string; payload: { estimated_cost_minor: string } };
    assert.equal(body.execution_mode, "CLOUD_LINKED_ONLINE_CENTRAL");
    assert.equal(body.payload.estimated_cost_minor, "12000");
  });

  it("marks M41 implemented with the canonical work_order.read permission", () => {
    const module = WEB_UNIVERSAL_60_MODULES.find((item) => item.code === "M41");
    assert.ok(module);
    assert.equal(module.isImplemented, true);
    assert.equal(module.canonicalPath, "/work-orders");
    assert.equal(module.requiredReadPermission, "work_order.read");
  });
});
