import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient } from "../src/api/mizanApiClient";
import { ConfigurationStudioView } from "../src/components/settings/ConfigurationStudioView";
import { getDictionary } from "../src/domain/i18n";
import { createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webAppRoot = path.resolve(__dirname, "..");

const TEST_AE_ID = "00000000-0000-4000-8000-000000000001";
const TEST_SITE_ID = "00000000-0000-4000-8000-000000000022";
const TEST_DEVICE_ID = "00000000-0000-4000-8000-000000000033";
const TEST_RES_ID = "00000000-0000-4000-8000-000000000044";
const TEST_TARGET_ID = "00000000-0000-4000-8000-000000000055";

test("Wave E1 ConfigurationStudioView SSR: renders no_context guard when AE or authSession missing", () => {
  const dictAr = getDictionary("ar");
  const noContextHtml = renderToStaticMarkup(
    React.createElement(ConfigurationStudioView, {
      locale: "ar",
      dict: dictAr,
      tenantContext: createEmptyTenantContext(),
      apiBaseUrl: "https://api.mizancom.test",
      authSession: {
        configured: true,
        signedIn: true,
        uid: "u1",
        email: "owner@mizancom.test",
        displayName: "Owner",
        emailVerified: true,
      },
    })
  );
  assert.ok(noContextHtml.includes('data-testid="configuration-studio-no-context"'));

  const unauthHtml = renderToStaticMarkup(
    React.createElement(ConfigurationStudioView, {
      locale: "en",
      dict: getDictionary("en"),
      tenantContext: {
        ...createEmptyTenantContext(),
        accountingEntityId: TEST_AE_ID,
        accountingEntityName: "MIZANCOM Entity",
      },
      apiBaseUrl: "https://api.mizancom.test",
      authSession: {
        configured: true,
        signedIn: false,
        uid: null,
        email: null,
        displayName: null,
        emailVerified: false,
      },
    })
  );
  assert.ok(unauthHtml.includes('data-testid="configuration-studio-no-context"'));
});

test("Wave E1 ConfigurationStudioView SSR: renders all 7 live studio tabs when AE and session are active", () => {
  const html = renderToStaticMarkup(
    React.createElement(ConfigurationStudioView, {
      locale: "ar",
      dict: getDictionary("ar"),
      tenantContext: {
        ...createEmptyTenantContext(),
        workspaceId: "00000000-0000-4000-8000-000000000010",
        accountingEntityId: TEST_AE_ID,
        accountingEntityName: "شركة ميزان كوم للتجارة",
      },
      apiBaseUrl: "https://api.mizancom.test",
      authSession: {
        configured: true,
        signedIn: true,
        uid: "fb-owner",
        email: "owner@mizancom.test",
        displayName: "Owner",
        emailVerified: true,
      },
    })
  );
  assert.ok(html.includes('data-testid="configuration-studio-view"'));
  assert.ok(!html.includes('data-testid="configuration-studio-no-context"'));
  for (const tabId of [
    "studio-tab-hierarchy",
    "studio-tab-catalog",
    "studio-tab-quotas",
    "studio-tab-custom_fields",
    "studio-tab-rules",
    "studio-tab-compliance",
    "studio-tab-devices",
  ]) {
    assert.ok(html.includes(`data-testid="${tabId}"`), `Missing tab button ${tabId}`);
  }
});

test("Wave E1 Static Guards: zero mock arrays, zero phantom permissions, and #881C2D uppercase hex in index.css", () => {
  const studioSource = fs.readFileSync(
    path.join(webAppRoot, "src/components/settings/ConfigurationStudioView.tsx"),
    "utf8"
  );
  assert.equal(studioSource.includes("SIXTY_MODULE_REGISTRY"), false);
  assert.equal(studioSource.includes("simReservationResult"), false);
  for (const invalidPerm of [
    "rbac.view",
    "device.view",
    "invoice.view",
    "journal.view",
    "reports.view",
    "audit.view",
    "p2p.view",
  ]) {
    assert.equal(studioSource.includes(invalidPerm), false, `Found phantom permission '${invalidPerm}'`);
  }

  const indexCss = fs.readFileSync(path.join(webAppRoot, "src/index.css"), "utf8");
  assert.ok(indexCss.includes("#881C2D"), "index.css must use uppercase #881C2D");
  assert.equal(indexCss.includes("#881c2d"), false, "index.css must not contain lowercase #881c2d");
});

test("Wave E1 MizanWebApiClient: wires all 24 live REST endpoints with Bearer, Idempotency-Key, and X-Request-Hash", async () => {
  interface CapturedCall {
    url: string;
    method: string;
    headers: Record<string, string>;
    body: unknown;
  }
  const calls: CapturedCall[] = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ url, method, headers, body });
    return new Response(JSON.stringify({ ok: true, data: {} }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizancom.test",
    bearerToken: "test-jwt-token",
    allowedOrigins: ["https://api.mizancom.test"],
    isOnline: () => true,
    fetchImpl: mockFetch,
  });

  await client.getUniversalCatalog(TEST_AE_ID);
  await client.setModuleEntitlement(TEST_AE_ID, "M44", { status: "DISABLED", notes: "test" }, "idem-1");
  await client.listConfigurations(TEST_AE_ID);
  await client.putConfiguration(
    TEST_AE_ID,
    {
      scope_type: "ACCOUNTING_ENTITY",
      config_namespace: "pos",
      config_key: "receipt_title",
      config_value: "MIZANCOM",
      value_type: "string",
    },
    "idem-2"
  );
  await client.resolveEffectiveConfig(TEST_AE_ID, "pos", "receipt_title", TEST_SITE_ID);
  await client.getQuotaStatus(TEST_AE_ID);
  await client.reserveQuota(
    TEST_AE_ID,
    { resource_type: "JOURNAL_ENTRY", reserved_amount: "10", idempotency_key: "idem-q-rsv-1" },
    "idem-3"
  );
  await client.consumeQuota(
    TEST_AE_ID,
    { resource_type: "JOURNAL_ENTRY", delta_amount: "10", reservation_id: TEST_RES_ID, idempotency_key: "idem-q-con-1" },
    "idem-4"
  );
  await client.releaseQuota(TEST_AE_ID, TEST_RES_ID, "idem-5");
  await client.listCustomFieldDefs(TEST_AE_ID, "SALES_INVOICE");
  await client.createCustomFieldDef(
    TEST_AE_ID,
    {
      target_entity_type: "SALES_INVOICE",
      field_key: "po_ref",
      field_label_en: "PO Reference",
      field_label_ar: "مرجع الشراء",
      data_type: "text",
    },
    "idem-6"
  );
  await client.setCustomFieldValue(TEST_AE_ID, {
    target_entity_id: TEST_TARGET_ID,
    field_key: "po_ref",
    value: "PO-99",
  });
  await client.getCustomFieldValues(TEST_AE_ID, TEST_TARGET_ID);
  await client.listDeclarativeRules(TEST_AE_ID, "ON_INVOICE_SUBMIT");
  await client.createDeclarativeRule(
    TEST_AE_ID,
    {
      rule_code: "RULE_1",
      rule_name_en: "Rule 1",
      rule_name_ar: "قاعدة 1",
      target_event: "ON_INVOICE_SUBMIT",
      ast_expression: { op: "GT", field: "total_amount_minor", value: 5000 },
      action_type: "ALERT",
    },
    "idem-7"
  );
  await client.evaluateDeclarativeRules(TEST_AE_ID, {
    target_event: "ON_INVOICE_SUBMIT",
    context_data: { total_amount_minor: "6000" },
  });
  await client.listCompliancePacks();
  await client.listEntityComplianceSubscriptions(TEST_AE_ID);
  await client.subscribeCompliancePack(TEST_AE_ID, { pack_code: "ZATCA_PHASE_2", status: "ACTIVE" }, "idem-8");
  await client.enrollMyDevice(
    TEST_AE_ID,
    { device_name: "Web Chrome", platform: "web", public_key_spki_base64: "A".repeat(88) },
    "idem-9"
  );
  await client.listMyDevices();
  await client.createDeviceChallenge({ device_id: TEST_DEVICE_ID, client_timestamp: "2026-12-23T10:00:00.000Z" });
  await client.verifyDeviceSignature({
    device_id: TEST_DEVICE_ID,
    challenge_nonce: "n".repeat(40),
    signature_base64: "s".repeat(40),
    payload_canonical_hash: "a".repeat(64),
  });
  await client.listEntityDevices(TEST_AE_ID);
  await client.updateEntityDeviceStatus(TEST_AE_ID, TEST_DEVICE_ID, { status: "REVOKED", revocation_reason: "Lost" }, "idem-10");

  assert.equal(calls.length, 25);
  assert.equal(calls[0]!.url, `https://api.mizancom.test/api/v1/entities/${TEST_AE_ID}/modules/universal-catalog`);
  assert.equal(calls[1]!.method, "PUT");
  assert.equal(calls[1]!.headers["Idempotency-Key"], "idem-1");
  assert.ok(calls[1]!.headers["X-Request-Hash"]);
  assert.equal(calls[4]!.url, `https://api.mizancom.test/api/v1/entities/${TEST_AE_ID}/config/resolve?namespace=pos&key=receipt_title&site_id=${TEST_SITE_ID}`);
  assert.equal((calls[19]!.body as any).accounting_entity_id, TEST_AE_ID);
  assert.equal(calls[19]!.headers["Idempotency-Key"], "idem-9");
  assert.ok(calls[19]!.headers["X-Request-Hash"]);
  assert.equal(calls[24]!.method, "POST");
  assert.equal((calls[24]!.body as any).revocation_reason, "Lost");

  for (const c of calls) {
    assert.equal(c.headers["Authorization"], "Bearer test-jwt-token");
    if (c.method === "POST" || c.method === "PUT") {
      assert.ok(c.headers["Idempotency-Key"], `Missing Idempotency-Key on ${c.method} ${c.url}`);
    }
  }
});
