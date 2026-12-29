import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient } from "../src/api/mizanApiClient";
import { CrmWorkspaceView, createCrmRequestGuard } from "../src/components/commercial/CrmWorkspaceView";
import { createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";

const AE_ID = "00000000-0000-4000-8000-000000000101";
const LEAD_ID = "00000000-0000-4000-8000-000000000102";
const OPPORTUNITY_ID = "00000000-0000-4000-8000-000000000103";
const PARTY_LINK_ID = "00000000-0000-4000-8000-000000000104";

test("E3 CRM API client uses tenant-scoped REST routes, idempotency, and command envelopes", async () => {
  const calls: Array<{ url: string; method: string; headers: Headers; body?: string }> = [];
  const lead = {
    id: LEAD_ID,
    accounting_entity_id: AE_ID,
    lead_code: "LEAD-101",
    contact_name: "A. Contact",
    organization_name: "Example Org",
    stage: "new",
    owner_user_id: "00000000-0000-4000-8000-000000000105",
    created_at_utc: "2026-12-24T00:00:00.000Z",
  };
  const opportunity = {
    id: OPPORTUNITY_ID,
    accounting_entity_id: AE_ID,
    lead_id: LEAD_ID,
    party_link_id: PARTY_LINK_ID,
    title: "Expansion opportunity",
    currency_code: "SAR",
    expected_value_minor: "125000",
    probability_bps: 6500,
    stage: "proposal",
    owner_user_id: "00000000-0000-4000-8000-000000000105",
    created_at_utc: "2026-12-24T00:00:00.000Z",
  };
  const mockFetch: typeof fetch = async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    calls.push({
      url,
      method,
      headers: new Headers(init?.headers),
      body: typeof init?.body === "string" ? init.body : undefined,
    });
    let payload: unknown;
    if (url.endsWith("/crm/leads") && method === "GET") {
      payload = { ok: true, data: { items: [lead] } };
    } else if (url.endsWith("/crm/opportunities") && method === "GET") {
      payload = { ok: true, data: { items: [opportunity] } };
    } else if (url.endsWith("/crm/leads") && method === "POST") {
      payload = { ok: true, command_id: "cmd-lead", resource_id: lead.id, data: lead };
    } else if (url.endsWith("/crm/opportunities") && method === "POST") {
      payload = { ok: true, command_id: "cmd-opp", resource_id: opportunity.id, data: opportunity };
    } else {
      return new Response(JSON.stringify({ ok: false, error: { code: "NOT_FOUND", message: "Unexpected route" } }), {
        status: 404,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify(payload), {
      status: method === "POST" ? 201 : 200,
      headers: { "content-type": "application/json" },
    });
  };

  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizan.test",
    bearerToken: "test-token",
    allowedOrigins: ["https://api.mizan.test"],
    isOnline: () => true,
    fetchImpl: mockFetch,
  });

  const leads = await client.listCrmLeads(AE_ID);
  const opportunities = await client.listCrmOpportunities(AE_ID);
  const createdLead = await client.createCrmLead(AE_ID, {
    lead_code: "LEAD-101",
    contact_name: "A. Contact",
    organization_name: "Example Org",
  }, "crm-lead-idem-1");
  const createdOpportunity = await client.createCrmOpportunity(AE_ID, {
    lead_id: LEAD_ID,
    party_link_id: PARTY_LINK_ID,
    title: "Expansion opportunity",
    currency_code: "SAR",
    expected_value_minor: "125000",
    probability_bps: 6500,
  }, "crm-opportunity-idem-1");

  assert.equal(leads.data?.items[0]?.id, LEAD_ID);
  assert.equal(opportunities.data?.items[0]?.id, OPPORTUNITY_ID);
  assert.equal(createdLead.status, 201);
  assert.equal(createdLead.data?.id, LEAD_ID);
  assert.equal(createdOpportunity.status, 201);
  assert.equal(createdOpportunity.data?.id, OPPORTUNITY_ID);
  assert.equal(calls.length, 4);

  assert.ok(calls[0]?.url.endsWith("/api/v1/entities/" + AE_ID + "/crm/leads"));
  assert.ok(calls[1]?.url.endsWith("/api/v1/entities/" + AE_ID + "/crm/opportunities"));
  assert.equal(calls[2]?.headers.get("Authorization"), "Bearer test-token");
  assert.equal(calls[2]?.headers.get("Idempotency-Key"), "crm-lead-idem-1");
  assert.equal(calls[3]?.headers.get("Idempotency-Key"), "crm-opportunity-idem-1");

  const leadCommand = JSON.parse(calls[2]?.body ?? "{}");
  assert.equal(leadCommand.execution_mode, "CLOUD_LINKED_ONLINE_CENTRAL");
  assert.equal(leadCommand.schema_version, 1);
  assert.deepEqual(leadCommand.payload, {
    lead_code: "LEAD-101",
    contact_name: "A. Contact",
    organization_name: "Example Org",
  });

  const opportunityCommand = JSON.parse(calls[3]?.body ?? "{}");
  assert.deepEqual(opportunityCommand.payload, {
    lead_id: LEAD_ID,
    party_link_id: PARTY_LINK_ID,
    title: "Expansion opportunity",
    currency_code: "SAR",
    expected_value_minor: "125000",
    probability_bps: 6500,
  });
});

test("E3 CRM workspace is bilingual, labels pipeline value as non-posting, and respects create permission", () => {
  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizan.test",
    bearerToken: "test-token",
    allowedOrigins: ["https://api.mizan.test"],
    isOnline: () => true,
    fetchImpl: async () => new Response(JSON.stringify({ ok: true, data: { items: [] } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  });
  const tenantContext = {
    ...createEmptyTenantContext(),
    accountingEntityId: AE_ID,
    currencyCode: "SAR",
    currencyScale: 2,
    actorPermissions: ["crm_lead.read", "crm_opportunity.read"],
  };

  const render = (locale: "ar" | "en", context = tenantContext, online = true) =>
    renderToStaticMarkup(React.createElement(CrmWorkspaceView, {
      locale,
      isOnline: online,
      tenantContext: context,
      entityContext: null,
      apiClient: client,
      customers: [],
    }));

  const arHtml = render("ar");
  assert.ok(arHtml.includes('data-testid="e3-crm-workspace"'));
  assert.ok(arHtml.includes("إدارة علاقات العملاء"));
  assert.ok(arHtml.includes("القيم المتوقعة تقديرات"));
  assert.ok(arHtml.includes('data-testid="crm-create-readonly"'));
  assert.equal(arHtml.includes('data-testid="crm-create-lead-form"'), false);
  assert.equal(arHtml.includes('data-testid="crm-create-opportunity-form"'), false);

  const enHtml = render("en");
  assert.ok(enHtml.includes("Customer Relationship Management"));
  assert.ok(enHtml.includes("Expected values are sales-pipeline estimates, not posted revenue."));

  const manageContext = {
    ...tenantContext,
    actorPermissions: ["crm_lead.read", "crm_opportunity.read", "crm_lead.create", "crm_opportunity.create"],
  };
  const manageHtml = render("en", manageContext);
  assert.ok(manageHtml.includes('data-testid="crm-create-lead-form"'));
  assert.ok(manageHtml.includes('data-testid="crm-create-opportunity-form"'));


  const legacyOnlyContext = {
    ...tenantContext,
    actorPermissions: ["party_identity.read", "party_link.create"],
  };
  const legacyOnlyHtml = render("en", legacyOnlyContext);
  assert.ok(legacyOnlyHtml.includes('data-testid="crm-readonly"'));
  assert.equal(legacyOnlyHtml.includes('data-testid="crm-create-lead-form"'), false);
  assert.equal(legacyOnlyHtml.includes('data-testid="crm-create-opportunity-form"'), false);

  const offlineHtml = render("en", manageContext, false);
  assert.ok(offlineHtml.includes('data-testid="crm-online-only"'));
  assert.match(offlineHtml, /disabled/);
});

test("E3 CRM request guard rejects late tenant and superseded list responses", () => {
  const guard = createCrmRequestGuard();
  const firstTenantRequest = guard.begin();
  assert.equal(guard.isCurrent(firstTenantRequest), true);

  guard.invalidate();
  assert.equal(guard.isCurrent(firstTenantRequest), false);

  const secondTenantRequest = guard.begin();
  assert.equal(guard.isCurrent(secondTenantRequest), true);

  const newerRequest = guard.begin();
  assert.equal(guard.isCurrent(secondTenantRequest), false);
  assert.equal(guard.isCurrent(newerRequest), true);
});
