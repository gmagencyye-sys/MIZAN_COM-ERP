import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient, type EntityContextData } from "../src/api/mizanApiClient";
import {
  buildSiteEditPayload, canShowSiteEditButton, getAttachmentActionVisibility,
  getPurgeConfirmationCopy, getSiteParentOptions, SitesAttachmentsView,
} from "../src/components/e4/SitesAttachmentsView";
import type { M47SiteRecord } from "../src/api/mizanApiClient";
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
  assert.deepEqual(viewer, { canDownload: true, canArchive: false, canPurge: false, canCancelPurge: false });
  const operator = getAttachmentActionVisibility(new Set(["attachment.read", "attachment.delete"]), "operator", "archived");
  assert.deepEqual(operator, { canDownload: true, canArchive: false, canPurge: false, canCancelPurge: false });
  const owner = getAttachmentActionVisibility(new Set(["attachment.read", "attachment.delete"]), "owner", "archived");
  assert.deepEqual(owner, { canDownload: true, canArchive: false, canPurge: true, canCancelPurge: false });
});

test("M47 site edit preserves code, name and selected parent and explicitly reactivates only on transition", () => {
  const payload = buildSiteEditPayload({
    code: "BR-02", displayName: "North Branch", parentSiteId: "parent-1", active: true, wasActive: false,
  });
  assert.deepEqual(payload, {
    code: "BR-02", display_name: "North Branch", parent_site_id: "parent-1", is_active: true,
  });
  const ordinaryEdit = buildSiteEditPayload({
    code: "BR-03", displayName: "South Branch", parentSiteId: "", active: true, wasActive: true,
  });
  assert.deepEqual(ordinaryEdit, {
    code: "BR-03", display_name: "South Branch", parent_site_id: null,
  });
});

test("M47 parent selection offers active sites except the site being edited", () => {
  const site = (id: string, is_active: boolean): M47SiteRecord => ({
    id, code: id.toUpperCase(), display_name: id, parent_site_id: null, is_main: false, is_active,
    version: 1, created_at_utc: "2026-01-01T00:00:00.000Z", updated_at_utc: "2026-01-01T00:00:00.000Z",
  });
  const options = getSiteParentOptions([site("parent", true), site("self", true), site("inactive", false)], "self");
  assert.deepEqual(options.map((item) => item.id), ["parent"]);
});

test("M47 edit button is hidden without site.update", () => {
  assert.equal(canShowSiteEditButton(new Set(["site.read"])), false);
  assert.equal(canShowSiteEditButton(new Set(["site.read", "site.update"])), true);
});

test("M49 purge confirmation copy is explicit in Arabic and English", () => {
  const en = getPurgeConfirmationCopy("en");
  assert.equal(en.title, "Confirm permanent purge");
  assert.match(en.description, /permanent and cannot be undone/);
  assert.equal(en.confirm, "Confirm permanent purge");
  assert.equal(en.cancel, "Cancel");
  const ar = getPurgeConfirmationCopy("ar");
  assert.equal(ar.title, "تأكيد الإتلاف النهائي");
  assert.match(ar.description, /نهائي ولا يمكن التراجع عنه/);
  assert.equal(ar.confirm, "أؤكد الإتلاف النهائي");
  assert.equal(ar.cancel, "إلغاء");
});

test("M49 purge_pending shows Resume Purge and Cancel Purge only during requested stage for owner/admin", () => {
  const reqOwner = getAttachmentActionVisibility(new Set(["attachment.read", "attachment.delete"]), "owner", "purge_pending", "requested");
  assert.deepEqual(reqOwner, { canDownload: true, canArchive: false, canPurge: true, canCancelPurge: true });
  const delOwner = getAttachmentActionVisibility(new Set(["attachment.read", "attachment.delete"]), "owner", "purge_pending", "deleting");
  assert.deepEqual(delOwner, { canDownload: true, canArchive: false, canPurge: true, canCancelPurge: false });
  const op = getAttachmentActionVisibility(new Set(["attachment.read", "attachment.delete"]), "operator", "purge_pending", "requested");
  assert.deepEqual(op, { canDownload: true, canArchive: false, canPurge: false, canCancelPurge: false });
});

test("M47/M49 Web source preserves edit form state on error and saves edits before deactivation", async () => {
  const { readFileSync } = await import("node:fs");
  const { resolve } = await import("node:path");
  const src = readFileSync(resolve(process.cwd(), "src/components/e4/SitesAttachmentsView.tsx"), "utf8");
  assert.match(src, /if \(result\.ok\) setEditingSite\(null\)/);
  assert.match(src, /if \(fieldsChanged\)/);
  assert.match(src, /cancelAttachmentPurge/);
});
