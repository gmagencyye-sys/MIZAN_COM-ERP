import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient, normalizeAuditEventRecord } from "../src/api/mizanApiClient";
import { GovernanceRbacView } from "../src/components/GovernanceRbacView";
import { getDictionary } from "../src/domain/i18n";

test("M55 AuditEvents wire normalization maps canonical backend audit_logs columns cleanly and renders GovernanceRbacView without undefined.trim()", async () => {
  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizan.com",
    windowOrigin: "https://erp.mizan.com",
    allowedOrigins: ["https://api.mizan.com"],
    isOnline: () => true,
    getBearerToken: async () => "token-audit-1",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          ok: true,
          data: {
            accounting_entity_id: "11111111-1111-4111-8111-111111111111",
            total_count: 32,
            limit: 25,
            offset: 0,
            events: [
              {
                id: "evt-00000001-aaaa",
                site_id: null,
                actor_user_id: "principal-checker-001",
                actor_name: "Salma Batch3 Checker",
                actor_role: "owner",
                action: "approval.approved",
                entity_table: "approval_instances",
                entity_id: "app-99887766-bbbb",
                document_number: "FXP-000002",
                summary: "Approval approved for exchange_rate_proposal FXP-000002",
                request_id: "req-1",
                created_at_utc: "2026-05-31T10:20:30.000Z",
              },
              {
                id: "evt-00000002-cccc",
                site_id: null,
                actor_user_id: "principal-checker-001",
                actor_name: "Salma Batch3 Checker",
                actor_role: "owner",
                action: "configuration.upsert",
                entity_table: "configuration_entries",
                entity_id: "cfg-11223344-dddd",
                document_number: null,
                summary: "Upserted configuration accounting.default_coa_mode",
                request_id: "req-2",
                created_at_utc: "2026-05-31T10:25:00.000Z",
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      ),
  });

  const res = await client.getAuditEvents("11111111-1111-4111-8111-111111111111", 25, 0);
  assert.equal(res.ok, true);
  assert.ok(res.data);
  assert.equal(res.data.events.length, 2);
  assert.deepEqual(res.data.events[0], {
    id: "evt-00000001-aaaa",
    action_type: "approval.approved",
    target_table: "approval_instances",
    target_id: "app-99887766-bbbb",
    actor_user_id: "principal-checker-001",
    created_at: "2026-05-31T10:20:30.000Z",
    actor_name: "Salma Batch3 Checker",
    actor_role: "owner",
    document_number: "FXP-000002",
    summary: "Approval approved for exchange_rate_proposal FXP-000002",
    request_id: "req-1",
  });
  assert.deepEqual(res.data.events[1], {
    id: "evt-00000002-cccc",
    action_type: "configuration.upsert",
    target_table: "configuration_entries",
    target_id: "cfg-11223344-dddd",
    actor_user_id: "principal-checker-001",
    created_at: "2026-05-31T10:25:00.000Z",
    actor_name: "Salma Batch3 Checker",
    actor_role: "owner",
    summary: "Upserted configuration accounting.default_coa_mode",
    request_id: "req-2",
  });

  // Regression: GovernanceRbacView must mount and format target_table without throwing undefined.trim()
  for (const locale of ["ar", "en"] as const) {
    const html = renderToStaticMarkup(
      React.createElement(GovernanceRbacView, {
        locale,
        dict: getDictionary(locale),
        rbacCatalog: null,
        auditEvents: res.data.events,
        auditTotalCount: res.data.total_count,
        auditLimit: 25,
        auditOffset: 0,
        hasContext: true,
        onAuditPageChange: () => undefined,
      })
    );
    assert.ok(html.includes("principal-checker-001"), "Expected actor_user_id rendered");
    assert.ok(html.includes("#app-9988"), "Expected target_id prefix rendered");
    assert.ok(html.includes("2026-05-31 10:20:30 UTC"), "Expected formatted UTC timestamp");
    assert.ok(html.includes('data-testid="audit-pagination-bar"'), "Expected pagination bar when total_count > limit");
    assert.ok(html.includes('id="audit-log-search"'), "Expected deterministic audit search input");
  }
});

test("M55 AuditEvents wire normalization fails closed on missing or blank fields (never silent empty strings)", async () => {
  assert.throws(
    () =>
      normalizeAuditEventRecord({
        id: "evt-broken-1",
        action: "fiscal_period.lock",
        // entity_table / target_table missing!
        entity_id: "fp-1",
        actor_user_id: "actor-1",
        created_at_utc: "2026-05-31T00:00:00.000Z",
      }),
    /INVALID_AUDIT_EVENT_RECORD/
  );

  assert.throws(
    () =>
      normalizeAuditEventRecord({
        id: "evt-broken-2",
        action: "   ",
        entity_table: "fiscal_periods",
        entity_id: "fp-1",
        actor_user_id: "actor-1",
        created_at_utc: "2026-05-31T00:00:00.000Z",
      }),
    /INVALID_AUDIT_EVENT_RECORD/
  );

  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizan.com",
    windowOrigin: "https://erp.mizan.com",
    allowedOrigins: ["https://api.mizan.com"],
    isOnline: () => true,
    getBearerToken: async () => "token-audit-2",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          ok: true,
          data: {
            accounting_entity_id: "11111111-1111-4111-8111-111111111111",
            events: [
              {
                id: "evt-broken-3",
                action: "fiscal_period.lock",
                entity_id: "fp-1",
                actor_user_id: "actor-1",
                created_at_utc: "2026-05-31T00:00:00.000Z",
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      ),
  });

  const res = await client.getAuditEvents("11111111-1111-4111-8111-111111111111");
  assert.equal(res.ok, false);
  assert.equal(res.errorCode, "INVALID_AUDIT_EVENT_PAYLOAD");
});
