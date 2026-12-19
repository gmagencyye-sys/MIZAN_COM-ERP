import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  MizanWebApiClient,
  type OnboardBootstrapRequest,
  type MeWorkspacesResult,
} from "../src/api/mizanApiClient";
import { OnboardingWizardView } from "../src/components/onboarding/OnboardingWizardView";
import { getDictionary } from "../src/domain/i18n";

test("Wave 2A: 1. hasBearerToken correctly reflects token presence without network calls", async () => {
  // Client without token callback
  const clientNoToken = new MizanWebApiClient({
    baseUrl: "https://api.mizan.test",
    allowedOrigins: ["https://api.mizan.test"],
    windowOrigin: "https://api.mizan.test",
    fetchImpl: async () => {
      throw new Error("fetch should never be called");
    },
  });
  assert.equal(await clientNoToken.hasBearerToken(), false);

  // Client with empty token callback
  const clientEmptyToken = new MizanWebApiClient({
    baseUrl: "https://api.mizan.test",
    allowedOrigins: ["https://api.mizan.test"],
    windowOrigin: "https://api.mizan.test",
    getBearerToken: async () => "   ",
    fetchImpl: async () => {
      throw new Error("fetch should never be called");
    },
  });
  assert.equal(await clientEmptyToken.hasBearerToken(), false);

  // Client with valid token callback
  const clientWithToken = new MizanWebApiClient({
    baseUrl: "https://api.mizan.test",
    allowedOrigins: ["https://api.mizan.test"],
    windowOrigin: "https://api.mizan.test",
    getBearerToken: async () => "mock-jwt-token-xyz",
    fetchImpl: async () => {
      throw new Error("fetch should never be called");
    },
  });
  assert.equal(await clientWithToken.hasBearerToken(), true);
});

test("Wave 2A: 2. listMyNotifications and getMyNotificationPreferences block unauthenticated network requests", async () => {
  let fetchCalled = false;
  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizan.test",
    allowedOrigins: ["https://api.mizan.test"],
    windowOrigin: "https://api.mizan.test",
    isOnline: () => true,
    fetchImpl: async () => {
      fetchCalled = true;
      return new Response("{}", { status: 200 });
    },
  });

  const notifRes = await client.listMyNotifications({ status: "unread" });
  assert.equal(notifRes.ok, false);
  assert.equal(notifRes.status, 401);
  assert.equal(fetchCalled, false, "listMyNotifications must NOT call fetch when unauthenticated");

  const prefRes = await client.getMyNotificationPreferences();
  assert.equal(prefRes.ok, false);
  assert.equal(prefRes.status, 401);
  assert.equal(fetchCalled, false, "getMyNotificationPreferences must NOT call fetch when unauthenticated");

  const wsRes = await client.getMeWorkspaces();
  assert.equal(wsRes.ok, false);
  assert.equal(wsRes.status, 401);
  assert.equal(fetchCalled, false, "getMeWorkspaces must NOT call fetch when unauthenticated");
});

test("Wave 2A: 3. onboardBootstrap transmits canonical ADR-023 payload and normalizes response", async () => {
  let recordedUrl = "";
  let recordedMethod = "";
  let recordedHeaders: Record<string, string> = {};
  let recordedBody: any = null;

  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizan.test",
    allowedOrigins: ["https://api.mizan.test"],
    windowOrigin: "https://api.mizan.test",
    isOnline: () => true,
    getBearerToken: async () => "valid-id-token-123",
    fetchImpl: async (url, init) => {
      recordedUrl = String(url);
      recordedMethod = init?.method ?? "GET";
      recordedHeaders = (init?.headers as Record<string, string>) ?? {};
      recordedBody = init?.body ? JSON.parse(String(init.body)) : null;

      const mockBackendResponse = {
        ok: true,
        data: {
          principal_id: "00000000-0000-4000-8000-000000000001",
          workspace: {
            id: "11111111-1111-4111-8111-111111111111",
            display_name: "Alpha Retail HQ",
            workspace_type: "standard",
            created_new: true,
          },
          accounting_entity: {
            id: "22222222-2222-4222-8222-222222222222",
            workspace_id: "11111111-1111-4111-8111-111111111111",
            entity_name: "Alpha Trading LLC",
            display_name: "Alpha Trading LLC",
            entity_type: "legal_entity",
            entity_profile_mode: "SMALL_BUSINESS",
            feature_flags: {},
            setup_state: "configured",
            base_currency_code: "SAR",
            base_currency_minor_unit_scale: 2,
            entity_timezone: "UTC",
          },
          legal_entity_id: null,
          tax_number: null,
          main_site_id: null,
          coa_accounts_created: 25,
          posting_maps_created: 30,
          fiscal_periods_created: 12,
          role_code: "owner",
          replayed: false,
        },
        meta: { request_id: "req-1", timestamp_utc: "2026-03-01T00:00:00.000Z" },
      };

      return new Response(JSON.stringify(mockBackendResponse), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      });
    },
  });

  const payload: OnboardBootstrapRequest = {
    entity_name: "Alpha Trading LLC",
    entity_profile_mode: "SMALL_BUSINESS",
    base_currency_code: "SAR",
    workspace_name: "Alpha Retail HQ",
  };

  const res = await client.onboardBootstrap(payload);
  assert.equal(res.ok, true);
  assert.equal(res.status, 201);
  assert.equal(recordedMethod, "POST");
  assert.equal(recordedUrl, "https://api.mizan.test/api/v1/onboarding/bootstrap");
  assert.equal(recordedHeaders["Authorization"], "Bearer valid-id-token-123");

  // Verify transmitted payload matches ADR-023 exactly (no command envelope wrapping)
  assert.equal(recordedBody.entity_name, "Alpha Trading LLC");
  assert.equal(recordedBody.entity_profile_mode, "SMALL_BUSINESS");
  assert.equal(recordedBody.base_currency_code, "SAR");
  assert.equal(recordedBody.workspace_name, "Alpha Retail HQ");
  assert.equal("mode" in recordedBody, false, "Must NOT contain legacy 'mode'");
  assert.equal("entity_legal_name" in recordedBody, false, "Must NOT contain legacy 'entity_legal_name'");
  assert.equal("base_currency" in recordedBody, false, "Must NOT contain legacy 'base_currency'");

  // Verify response normalization provides both structured and flat properties
  assert.equal(res.data?.workspace.id, "11111111-1111-4111-8111-111111111111");
  assert.equal(res.data?.workspace_id, "11111111-1111-4111-8111-111111111111");
  assert.equal(res.data?.accounting_entity.id, "22222222-2222-4222-8222-222222222222");
  assert.equal(res.data?.accounting_entity_id, "22222222-2222-4222-8222-222222222222");
  assert.equal(res.data?.accounting_entity.entity_profile_mode, "SMALL_BUSINESS");
  assert.equal(res.data?.profile_mode, "SMALL_BUSINESS");
  assert.equal(res.data?.base_currency, "SAR");
});

test("Wave 2A: 4. getMeWorkspaces normalizes PostgreSQL accounting_entities into dual array format", async () => {
  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizan.test",
    allowedOrigins: ["https://api.mizan.test"],
    windowOrigin: "https://api.mizan.test",
    isOnline: () => true,
    getBearerToken: async () => "valid-id-token",
    fetchImpl: async () => {
      const mockPgPayload: MeWorkspacesResult = {
        requires_onboarding: false,
        principal: {
          principal_id: "00000000-0000-4000-8000-000000000001",
          username: "testuser",
          display_name: "Test User",
          email: "user@mizan.test",
          email_verified: true,
          active_role: "owner",
          profile_mode: "SMALL_BUSINESS",
          is_active: true,
        },
        workspaces: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            workspace_id: "11111111-1111-4111-8111-111111111111",
            display_name: "Primary Workspace",
            workspace_name: "Primary Workspace",
            workspace_role: "owner",
            role_code: "owner",
            workspace_type: "standard",
            accounting_entities: [
              {
                id: "22222222-2222-4222-8222-222222222222",
                accounting_entity_id: "22222222-2222-4222-8222-222222222222",
                entity_code: "ENT-01",
                legal_name: "Trading Entity Co",
                display_name: "Trading Entity Co",
                entity_role: "owner",
                role_code: "owner",
                base_currency_code: "SAR",
                profile_mode: "SMALL_BUSINESS",
                entity_profile_mode: "SMALL_BUSINESS",
              },
            ],
            entities: [],
          },
        ],
        pending_invitations: [],
      };
      return new Response(JSON.stringify({ ok: true, data: mockPgPayload }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
  });

  const res = await client.getMeWorkspaces();
  assert.equal(res.ok, true);
  const ws = res.data?.workspaces[0];
  assert.ok(ws);
  assert.equal(ws.workspace_id, "11111111-1111-4111-8111-111111111111");
  assert.equal(ws.id, "11111111-1111-4111-8111-111111111111");
  // Both arrays populated
  assert.equal(ws.accounting_entities?.length, 1);
  assert.equal(ws.entities.length, 1);
  assert.equal(ws.entities[0]?.accounting_entity_id, "22222222-2222-4222-8222-222222222222");
  assert.equal(ws.entities[0]?.legal_name, "Trading Entity Co");
});

test("Wave 2A: 5. OnboardingWizardView renders with zero implicit currency default (CON-13) and 3 canonical modes", () => {
  const dummyClient = new MizanWebApiClient({
    baseUrl: "https://api.mizan.test",
    allowedOrigins: ["https://api.mizan.test"],
    windowOrigin: "https://api.mizan.test",
    fetchImpl: async () => new Response("{}", { status: 200 }),
  });

  for (const locale of ["ar", "en"] as const) {
    const dict = getDictionary(locale);
    const html = renderToStaticMarkup(
      React.createElement(OnboardingWizardView, {
        locale,
        dict,
        isOnline: true,
        apiClient: dummyClient,
        meWorkspaces: null,
        onWorkspaceSwitched: () => {},
        onRefreshWorkspaces: async () => {},
      })
    );

    // Canonical modes must appear in the rendered UI
    assert.ok(html.includes("PERSONAL"), `Expected PERSONAL mode in ${locale}`);
    assert.ok(html.includes("SMALL_BUSINESS"), `Expected SMALL_BUSINESS mode in ${locale}`);
    assert.ok(html.includes("ENTERPRISE"), `Expected ENTERPRISE mode in ${locale}`);

    // CON-13: Currency input must NOT have a value attribute defaulting to SAR or any other currency
    // The input rendered has value=""
    assert.ok(
      html.includes('value=""') || !html.includes('value="SAR"'),
      "Currency input must NOT default to SAR in HTML"
    );
    assert.equal(html.includes('value="SAR"'), false, "Forbidden default currency SAR found in rendered HTML");
  }
});
