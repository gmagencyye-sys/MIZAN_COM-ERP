import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient, type RbacCatalogResponse } from "../src/api/mizanApiClient";
import { GovernanceRbacView } from "../src/components/GovernanceRbacView";
import { runGatedAuditExport } from "../src/domain/auditExport";
import { getDictionary } from "../src/domain/i18n";

const AE = "11111111-1111-4111-8111-111111111111";

function clientWith(status: number, body: unknown, seen: string[] = []) {
  return new MizanWebApiClient({
    baseUrl: "https://api.mizan.com",
    windowOrigin: "https://erp.mizan.com",
    allowedOrigins: ["https://api.mizan.com"],
    isOnline: () => true,
    getBearerToken: async () => "token-e1a-web",
    fetchImpl: async (input) => {
      seen.push(String(input));
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    },
  });
}

test("M55 web: a 403 (or a thrown error) from export-csv never downloads; 2xx downloads once", async () => {
  let downloads = 0;
  const run = (status: number) => {
    const client = clientWith(status, status === 200 ? { ok: true, data: { recorded: true } } : { ok: false, error: { code: "FORBIDDEN", message: "denied" } });
    return runGatedAuditExport({
      canExport: true,
      record: async () => (await client.recordAuditCsvExport(AE, { row_count: 1 })).ok,
      download: () => downloads++,
    });
  };
  assert.equal(await run(403), false);
  assert.equal(await runGatedAuditExport({ canExport: true, record: async () => { throw new Error("net"); }, download: () => downloads++ }), false);
  assert.equal(await runGatedAuditExport({ canExport: false, record: async () => true, download: () => downloads++ }), false);
  assert.equal(downloads, 0);
  assert.equal(await run(200), true);
  assert.equal(downloads, 1);
});

test("M55 web: all five filters reach the server query string", async () => {
  const seen: string[] = [];
  const client = clientWith(200, { ok: true, data: { events: [], total_count: 0 } }, seen);
  await client.getAuditEvents(AE, 25, 0, {
    action: "a.b", entity_table: "t", actor: "Salma", date_from: "2026-01-01", date_to: "2026-01-31",
  });
  const q = new URL(seen[0]!).searchParams;
  assert.deepEqual(
    ["action", "entity_table", "actor", "date_from", "date_to", "offset"].map((k) => q.get(k)),
    ["a.b", "t", "Salma", "2026-01-01", "2026-01-31", "0"]
  );
});

const catalog: RbacCatalogResponse = {
  canonical_count: 3,
  actor_role: "accountant",
  actor_permissions: ["audit_event.read"],
  catalog: [
    { key: "a.read", resource: "a", moduleCode: "M01", category: "core" },
    { key: "b.read", resource: "b", moduleCode: "M02", category: "core" },
    { key: "c.read", resource: "c", moduleCode: "M03", category: "media_identity" },
  ],
};

const render = (rbacCatalog: RbacCatalogResponse | null, extra: Partial<React.ComponentProps<typeof GovernanceRbacView>> = {}) =>
  renderToStaticMarkup(
    React.createElement(GovernanceRbacView, {
      locale: "en",
      dict: getDictionary("en"),
      rbacCatalog,
      auditEvents: [{
        id: "ev-1", action_type: "x.y", target_table: "t", target_id: "12345678-aaaa",
        actor_user_id: "u-1", created_at: "2026-03-01T10:00:00.000Z",
        actor_name: "Salma Name", actor_role: "owner-role", document_number: "DOC-9",
        summary: "Summary text", request_id: "req-9", site_id: "site-9",
      }],
      onExportAuditCsv: async () => true,
      ...extra,
    })
  );

// The class list contains "disabled:opacity-40", so match the HTML attribute itself.
const exportDisabled = (html: string) => {
  const tag = html.match(/<button[^>]*data-testid="audit-export-csv-btn"[^>]*>/)?.[0];
  assert.ok(tag, "export button rendered");
  return tag.includes(' disabled=""');
};

test("M48 web: RBAC counters come from the server catalog with no undefined", () => {
  const html = render(catalog);
  assert.ok(html.includes("3 total (2 core + 1 media/identity)"));
  assert.ok(!html.includes("undefined"));
});

test("M55 web: export is disabled without audit_event.export and while grants are unknown", () => {
  assert.equal(exportDisabled(render(catalog)), true);
  assert.equal(exportDisabled(render(null)), true);
  assert.equal(exportDisabled(render({ ...catalog, actor_permissions: ["audit_event.export"] })), false);
});

test("M55 web: the six server fields are visible", () => {
  const html = render(catalog);
  for (const v of ["Salma Name", "owner-role", "DOC-9", "Summary text", "req-9", "site-9"]) {
    assert.ok(html.includes(v), v);
  }
});

const exporter: RbacCatalogResponse = { ...catalog, actor_permissions: ["audit_event.export"] };

test("M55 web: export stays off while rows belong to a previous filter or a request is in flight", () => {
  const selected = { auditFilters: { action: "journal_entry.post" } };
  assert.equal(exportDisabled(render(exporter, { ...selected, auditResultFilters: {} })), true);
  assert.equal(exportDisabled(render(exporter, { ...selected, auditResultFilters: selected.auditFilters, auditPending: true })), true);
  assert.equal(exportDisabled(render(exporter, { ...selected, auditResultFilters: selected.auditFilters })), false);
});

test("M55 web: an action absent from the loaded page can still be entered", () => {
  assert.match(render(exporter), /<input[^>]*data-testid="audit-filter-action"/);
});

// P2-6: static wiring guard only (no DOM here); it does not replay the race in a browser.
test("entity switch invalidates in-flight audit work and remounts the audit view", async () => {
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const wipe = app.slice(app.indexOf("const clearVolatileFinancialState"), app.indexOf("document.documentElement.lang"));
  assert.match(wipe, /auditRequestSeqRef\.current \+= 1/);
  assert.match(wipe, /auditContextRef\.current \+= 1/);
  assert.match(app, /key=\{tenantContext\.accountingEntityId\}/);
  const page = app.slice(app.indexOf("const handleAuditPageChange"), app.indexOf("<LayoutShell"));
  const failure = page.slice(page.indexOf("catch (err)"), page.indexOf("finally"));
  assert.match(failure, /expectedGen/);
  assert.match(failure, /expectedAeId/);
});
