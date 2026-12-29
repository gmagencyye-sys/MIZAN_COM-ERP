import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient, type EntityContextData } from "../src/api/mizanApiClient";
import { getAttachmentActionVisibility, SitesAttachmentsView } from "../src/components/e4/SitesAttachmentsView";
import { WEB_UNIVERSAL_60_MODULES } from "../src/domain/modulesCatalog";
import { createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";

const AE = "11111111-1111-4111-8111-111111111111";
const tenant = { ...createEmptyTenantContext(), accountingEntityId: AE, actorRoleCode: "owner" as const };
function entity(permissions: readonly string[], role: "owner" | "viewer" = "owner"): EntityContextData {
  return {
    accounting_entity_id: AE, accounting_entity_name: "M47/M49 Test", workspace_id: "22222222-2222-4222-8222-222222222222",
    legal_entity_id: null, legal_entity_name: null, country_code: null, base_currency: null, currencies: [], sites: [],
    fiscal_periods: [], tax_rates: [], ledger_accounts: [], cash_accounts: [], bank_accounts: [], uoms: [], posting_maps: {},
    actor: { user_id: "77777777-7777-4777-8777-777777777777", username: "m47-m49-test", display_name: "Test", role_code: role, permissions },
  };
}
const api = new MizanWebApiClient({
  baseUrl: "https://api.test.mizancom.example", windowOrigin: "https://app.test.mizancom.example",
  allowedOrigins: ["https://api.test.mizancom.example"], bearerToken: "m47-m49-test-token", isOnline: () => true,
  fetchImpl: async () => new Response(JSON.stringify({ ok: true, data: { sites: [], attachments: [], storage: { used_storage_bytes: "0", max_storage_bytes: "1073741824" } } }), { status: 200 }),
});
const ownerPermissions = ["site.read","site.create","site.update","site.deactivate","attachment.read","attachment.upload","attachment.delete","project.read","sales_invoice.read","supplier_invoice.read","expense_claim.read","work_order.read"];

test("M47/M49 Web renders bilingual online-only surfaces with light/dark design tokens", () => {
  const en = renderToStaticMarkup(React.createElement(SitesAttachmentsView, {
    locale: "en", isOnline: true, tenantContext: tenant, entityContext: entity(ownerPermissions), apiClient: api,
  }));
  assert.match(en, /data-testid="m47-m49-workspace"/);
  assert.match(en, /Sites, Branches &amp; Attachments/);
  assert.match(en, /data-testid="m47-sites-panel"/);
  assert.match(en, /data-testid="m49-attachments-panel"/);
  assert.match(en, /data-testid="m47-create-site"/);
  assert.match(en, /data-testid="m49-upload"/);
  assert.match(en, /dark:bg-slate-900/);
  assert.match(en, /bg-white/);

  const ar = renderToStaticMarkup(React.createElement(SitesAttachmentsView, {
    locale: "ar", isOnline: true, tenantContext: tenant, entityContext: entity(ownerPermissions), apiClient: api,
  }));
  assert.match(ar, /dir="rtl"/);
  assert.match(ar, /الفروع والمواقع والمرفقات/);
});

test("M47/M49 hides create, upload, archive and purge controls without their permissions", () => {
  const viewerPermissions = ["site.read","attachment.read","project.read","sales_invoice.read","supplier_invoice.read","expense_claim.read","work_order.read"];
  const markup = renderToStaticMarkup(React.createElement(SitesAttachmentsView, {
    locale: "en", isOnline: true, tenantContext: { ...tenant, actorRoleCode: "viewer" }, entityContext: entity(viewerPermissions, "viewer"), apiClient: api,
  }));
  assert.match(markup, /data-testid="m47-sites-panel"/);
  assert.match(markup, /data-testid="m49-attachments-panel"/);
  assert.equal(markup.includes('data-testid="m47-create-site"'), false);
  assert.equal(markup.includes('data-testid="m49-upload"'), false);
  assert.equal(markup.includes("Archive"), false);
  assert.equal(markup.includes("Purge"), false);
});

test("M47/M49 offline state fails closed and disables all mutations", () => {
  const markup = renderToStaticMarkup(React.createElement(SitesAttachmentsView, {
    locale: "ar", isOnline: false, tenantContext: tenant, entityContext: entity(ownerPermissions), apiClient: api,
  }));
  assert.match(markup, /متاحة عبر الإنترنت فقط/);
  const createButton = markup.match(/<button[^>]*data-testid="m47-create-site"[^>]*>/)?.[0] ?? "";
  const uploadButton = markup.match(/<button[^>]*data-testid="m49-upload"[^>]*>/)?.[0] ?? "";
  assert.match(createButton, /disabled/);
  assert.match(uploadButton, /disabled/);
  assert.equal(markup.includes("localStorage"), false);
  assert.equal(markup.includes("indexedDB"), false);
});


test("D8 keeps M47 and M49 implemented in the Web universal registry", () => {
  const m47 = WEB_UNIVERSAL_60_MODULES.find((item) => item.code === "M47");
  const m49 = WEB_UNIVERSAL_60_MODULES.find((item) => item.code === "M49");
  assert.equal(m47?.isImplemented, true);
  assert.equal(m47?.requiredReadPermission, "site.read");
  assert.equal(m49?.isImplemented, true);
  assert.equal(m49?.requiredReadPermission, "attachment.read");
});


test("M49 action visibility requires attachment.delete and owner/admin for purge", () => {
  const viewer = getAttachmentActionVisibility(new Set(["attachment.read"]), "viewer", "active");
  assert.deepEqual(viewer, { canDownload: true, canArchive: false, canPurge: false });
  const operator = getAttachmentActionVisibility(new Set(["attachment.read", "attachment.delete"]), "operator", "archived");
  assert.deepEqual(operator, { canDownload: true, canArchive: false, canPurge: false });
  const owner = getAttachmentActionVisibility(new Set(["attachment.read", "attachment.delete"]), "owner", "archived");
  assert.deepEqual(owner, { canDownload: true, canArchive: false, canPurge: true });
});
