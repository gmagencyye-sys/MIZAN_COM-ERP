import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient, type EntityContextData, type WorkOrderSummary } from "../src/api/mizanApiClient";
import { WorkOrderCostSummaryCards, WorkOrdersView } from "../src/components/e4/WorkOrdersView";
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


test("keeps the M41 view isolated from backend code and avoids floating-point money calculations", () => {
    const source = readFileSync(resolve(__dirname, "../src/components/e4/WorkOrdersView.tsx"), "utf8");
    assert.equal(source.includes("backend-core"), false);
    assert.equal(/\b(SAR|USD|YER)\b/.test(source), false, "CON-13: currency must come from entity context");
    assert.equal(/\bNumber\s*\(/.test(source), false, "AUD-09: no Number() money calculations");
    assert.ok(source.includes("BigInt("), "Money must use BigInt minor units");
    assert.ok(source.includes("isOnline"), "M41 must remain Online-Only");
    assert.ok(source.includes("work_order.read"), "M41 must enforce permission-based rendering");
    assert.ok(source.includes("assignEmployees[item.id]"), "assignEmployee selection must be isolated by work-order id");
    assert.ok(source.includes("actual_cost_recorded"), "redacted actual-cost amounts must not be confused with unpriced rows");
    assert.ok(source.includes("canReadCosts && <input"), "operators must not see actual-cost input during field completion");
    assert.ok(source.includes("m41-pending-pricing-"), "closed rows awaiting pricing need an explicit badge");
  });

test("renders the Arabic RTL workspace and hides it without work_order.read", () => {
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
      entityContext: makeEntityContext(["work_order.read", "work_order.create"]),
      apiClient: client,
    }));
    assert.match(owner, /dir="rtl"/);
    assert.match(owner, /data-testid="m41-work-orders-view"/);
    assert.match(owner, /data-testid="m41-create-work-order-form"/);
    assert.match(owner, /data-testid="m41-offline-banner"/);
    for (const id of ["m41-type-filter", "m41-priority-filter", "m41-status-filter", "m41-priority-select", "m41-currency-select", "m41-site-select", "m41-description-input"]) assert.ok(owner.includes(`data-testid="${id}"`), `Missing stable M41 test id: ${id}`);
    for (const id of ["m41-cost-estimated-total", "m41-cost-actual-total", "m41-cost-variance-total"]) assert.ok(owner.includes(`data-testid="${id}"`), `Missing cost summary card: ${id}`);
    assert.match(owner, />محجوب</);
    assert.match(owner, /m41-cost-summary/);
  });

test("wraps M41 mutations in the central online command envelope with idempotency", async () => {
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

test("sends optional cancellation actual cost through the central idempotent command envelope", async () => {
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
      }), { status: 200 });
    },
  });

  const result = await client.cancelWorkOrder(AE_ID, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", {
    cancellation_reason: "Partial work spend incurred",
    actual_cost_minor: "750",
  });
  assert.equal(result.ok, true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.method, "POST");
  assert.equal(requests[0]?.url.endsWith("/api/v1/entities/" + AE_ID + "/work-orders/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/cancel"), true);
  assert.equal(requests[0]?.hasIdem, true);
  const body = JSON.parse(requests[0]!.body!) as { readonly execution_mode: string; readonly payload: { readonly cancellation_reason: string; readonly actual_cost_minor: string } };
  assert.equal(body.execution_mode, "CLOUD_LINKED_ONLINE_CENTRAL");
  assert.equal(body.payload.actual_cost_minor, "750");
  assert.equal(body.payload.cancellation_reason, "Partial work spend incurred");
});

test("sends deferred finalized actual-cost pricing through the idempotent command endpoint", async () => {
  let requestUrl = "";
  let requestBody = "";
  let hasIdem = false;
  const client = new MizanWebApiClient({
    baseUrl: "https://api.test.mizancom.example",
    windowOrigin: "https://app.test.mizancom.example",
    allowedOrigins: ["https://api.test.mizancom.example"],
    bearerToken: "test-token",
    isOnline: () => true,
    fetchImpl: async (input, init) => {
      requestUrl = String(input);
      requestBody = String(init?.body ?? "");
      hasIdem = new Headers(init?.headers).has("Idempotency-Key");
      return new Response(JSON.stringify({ ok: true, data: { work_order: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" } } }), { status: 200 });
    },
  });
  const result = await client.recordWorkOrderActualCost(AE_ID, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", { actual_cost_minor: "5000" });
  assert.equal(result.ok, true);
  assert.ok(requestUrl.endsWith("/work-orders/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/actual-cost"));
  assert.equal(hasIdem, true);
  assert.equal(JSON.parse(requestBody).payload.actual_cost_minor, "5000");
});

test("optional cancel actual-cost input requires both cancel and cost-read permissions", () => {
  const source = readFileSync(resolve(__dirname, "../src/components/e4/WorkOrdersView.tsx"), "utf8");
  assert.ok(source.includes("m41-cancel-actual-cost-input"));
  assert.ok(source.includes("canCancel &&"));
  assert.ok(source.includes("المصروف الفعلي الاختياري بالوحدات الصغرى"));
  assert.ok(source.includes("Optional actual spend in minor units"));
  assert.match(source, /canReadCosts && <input[^\n]*m41-cancel-actual-cost-input/);
  assert.equal(/\bNumber\s*\(/.test(source), false);
});

test("marks M41 implemented with the canonical work_order.read permission", () => {
    const module = WEB_UNIVERSAL_60_MODULES.find((item) => item.code === "M41");
    assert.ok(module);
    assert.equal(module.isImplemented, true);
    assert.equal(module.canonicalPath, "/work-orders");
    assert.equal(module.requiredReadPermission, "work_order.read");
  });


test("passes M41 status, work-order type and priority filters to the list endpoint", async () => {
  let requestedUrl = "";
  const client = new MizanWebApiClient({ baseUrl: "https://api.test.mizancom.example", windowOrigin: "https://app.test.mizancom.example", allowedOrigins: ["https://api.test.mizancom.example"], bearerToken: "test-token", isOnline: () => true, fetchImpl: async (input) => { requestedUrl = String(input); return new Response(JSON.stringify({ ok: true, data: { items: [], summary: { open_count: 0, in_progress_count: 0, completed_count: 0, cancelled_count: 0, completed_pending_pricing_count: 0, total_estimated_cost_minor: "12000", total_actual_cost_minor: "13500", total_cost_variance_minor: "1500" } } }), { status: 200 }); } });
  const result = await client.listWorkOrders(AE_ID, { status: "completed", work_order_type: "preventive", priority: "high" });
  assert.equal(result.ok, true);
  const url = new URL(requestedUrl);
  assert.equal(url.searchParams.get("status"), "completed");
  assert.equal(url.searchParams.get("work_order_type"), "preventive");
  assert.equal(url.searchParams.get("priority"), "high");
});

test("renders BigInt cost summary totals and an explicit restricted state without cost permission", () => {
  const source = readFileSync(resolve(__dirname, "../src/components/e4/WorkOrdersView.tsx"), "utf8");
  for (const field of ["total_estimated_cost_minor", "total_actual_cost_minor", "total_cost_variance_minor"]) assert.ok(source.includes(field));
  assert.ok(source.includes("formatMinorBigInt(BigInt(value)"));
  assert.ok(source.includes("!canReadCosts ?"));
  assert.ok(source.includes('actualCostMinor: ""'), "field completion must not prefill synthetic zero actuals");
  assert.ok(source.includes('canReadCosts && completionCostMinor.trim() ? { actual_cost_minor: completionCostMinor.trim() } : {}'), "actual cost must be omitted when field completion leaves it blank");
  assert.equal(/\bNumber\s*\(/.test(source), false);
  const viewer = renderToStaticMarkup(React.createElement(WorkOrdersView, { locale: "en", dict: getDictionary("en"), isOnline: false, tenantContext, entityContext: makeEntityContext(["work_order.read"]), apiClient: new MizanWebApiClient({ baseUrl: "https://api.test.mizancom.example", windowOrigin: "https://app.test.mizancom.example", allowedOrigins: ["https://api.test.mizancom.example"], bearerToken: "test-token", isOnline: () => false, fetchImpl: async () => new Response("{}", { status: 200 }) }) }));
  assert.match(viewer, /data-testid="m41-cost-estimated-total"/);
  assert.match(viewer, />Restricted</);
});

test("formats cost totals per summary currency and never falls back to the entity default currency", () => {
  const scales: Record<string, number> = { SAR: 2, KWD: 3 };
  const counts = { open_count: 2, in_progress_count: 0, completed_count: 0, cancelled_count: 0, completed_pending_pricing_count: 0 };
  const render = (summary: WorkOrderSummary, canReadCosts = true) =>
    renderToStaticMarkup(React.createElement(WorkOrderCostSummaryCards, { summary, canReadCosts, isAr: false, currencyScale: (code: string) => scales[code] ?? null }));
  const entry = (currency_code: string, estimated: string) => ({ currency_code, total_estimated_cost_minor: estimated, total_actual_cost_minor: "0", total_cost_variance_minor: `-${estimated}` });

  const single = render({ ...counts, ...entry("KWD", "12345"), cost_currency_code: "KWD", totals_by_currency: [entry("KWD", "12345")], ongoing_totals_by_currency: [], cancelled_actuals_by_currency: [] });
  assert.match(single, /12\.345/, "single currency must use its own scale");
  assert.match(single, /KWD/);
  assert.equal(single.includes("SAR"), false);

  const mixedSummary: WorkOrderSummary = { ...counts, cost_currency_code: null, total_estimated_cost_minor: null, total_actual_cost_minor: null, total_cost_variance_minor: null, totals_by_currency: [entry("KWD", "12345"), entry("SAR", "12000")], ongoing_totals_by_currency: [], cancelled_actuals_by_currency: [] };
  const mixed = render(mixedSummary);
  assert.match(mixed, /data-testid="m41-cost-estimated-total-KWD"/);
  assert.match(mixed, /data-testid="m41-cost-estimated-total-SAR"/);
  assert.match(mixed, /12\.345/);
  assert.match(mixed, /120\.00/);

  const restricted = render(mixedSummary, false);
  assert.match(restricted, />Restricted</);
  assert.equal(restricted.includes("120.00"), false);
});

test("separates completed official variance from ongoing indicative and cancelled actual spend", () => {
  const scales: Record<string, number> = { SAR: 2, USD: 2 };
  const summary: WorkOrderSummary = {
    open_count: 1,
    in_progress_count: 1,
    completed_count: 1,
    cancelled_count: 1,
    completed_pending_pricing_count: 1,
    cost_currency_code: "SAR",
    totals_by_currency: [{ currency_code: "SAR", total_estimated_cost_minor: "9007199254740993", total_actual_cost_minor: "9007199254741993", total_cost_variance_minor: "1000" }],
    ongoing_totals_by_currency: [
      { currency_code: "SAR", open_count: 2, in_progress_count: 0, total_estimated_cost_minor: "2000", total_actual_cost_minor: "500", indicative_cost_variance_minor: null },
      { currency_code: "USD", open_count: 0, in_progress_count: 1, total_estimated_cost_minor: "2500", total_actual_cost_minor: null, indicative_cost_variance_minor: null },
    ],
    cancelled_actuals_by_currency: [{ currency_code: "SAR", cancelled_count: 1, actual_spent_minor: "750" }],
    total_estimated_cost_minor: "9007199254740993",
    total_actual_cost_minor: "9007199254741993",
    total_cost_variance_minor: "1000",
  };
  const render = (canReadCosts: boolean) => renderToStaticMarkup(React.createElement(WorkOrderCostSummaryCards, {
    summary, canReadCosts, isAr: false, currencyScale: (code: string) => scales[code] ?? null,
  }));
  const visible = render(true);
  assert.match(visible, /completed\/closed work orders only/i);
  assert.match(visible, /m41-ongoing-cost-summary/);
  assert.match(visible, /m41-ongoing-SAR/);
  assert.equal(summary.ongoing_totals_by_currency[0]?.indicative_cost_variance_minor, null, "partial ongoing pricing must not show a fabricated variance");
  assert.match(visible, /m41-ongoing-USD/);
  assert.match(visible, /m41-cancelled-actuals-summary/);
  assert.match(visible, /7\.50/);

  const restricted = render(false);
  assert.match(restricted, />Restricted</);
  assert.equal(restricted.includes("7.50"), false);
  assert.equal(restricted.includes("0.00"), false);
});
