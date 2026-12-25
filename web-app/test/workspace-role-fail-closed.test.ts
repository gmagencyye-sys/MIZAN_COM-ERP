import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient } from "../src/api/mizanApiClient";
import { TeamInvitationsView } from "../src/components/onboarding/TeamInvitationsView";
import { getDictionary } from "../src/domain/i18n";

const AE_ID = "10000000-0000-4000-8000-000000000001";

function makeClient(fetchImpl: typeof fetch = async () => new Response(JSON.stringify({
  ok: true,
  data: { accounting_entity_id: AE_ID, invitations: [], members: [] },
}), { status: 200, headers: { "content-type": "application/json" } })) {
  return new MizanWebApiClient({
    baseUrl: "https://api.mizan.test",
    bearerToken: "test-token",
    allowedOrigins: ["https://api.mizan.test"],
    isOnline: () => true,
    fetchImpl,
  });
}

test("A-X16: absent workspace and entity roles normalize to viewer, never owner", async () => {
  const client = makeClient(async () => new Response(JSON.stringify({
    ok: true,
    data: {
      principal: { email: "viewer@example.test" },
      workspaces: [{
        id: "20000000-0000-4000-8000-000000000001",
        workspace_name: "Unassigned workspace",
        entities: [{
          id: AE_ID,
          entity_code: "UNASSIGNED",
          legal_name: "Unassigned Entity",
          base_currency_code: "SAR",
          profile_mode: "BUSINESS",
          entity_profile_mode: "BUSINESS",
        }],
      }],
      pending_invitations: [],
    },
  }), { status: 200, headers: { "content-type": "application/json" } }));
  const result = await client.getMeWorkspaces();
  assert.equal(result.ok, true);
  const workspace = result.data?.workspaces[0];
  assert.equal(workspace?.workspace_role, "viewer");
  assert.equal(workspace?.role_code, "viewer");
  assert.equal(workspace?.entities[0]?.entity_role, "viewer");
  assert.equal(workspace?.entities[0]?.role_code, "viewer");
});

test("A-X16: no member-management or role-assignment permission means no administrative controls", () => {
  const html = renderToStaticMarkup(React.createElement(TeamInvitationsView, {
    locale: "en",
    dict: getDictionary("en"),
    isOnline: true,
    apiClient: makeClient(),
    accountingEntityId: AE_ID,
    actorPermissions: [],
  }));
  assert.ok(html.includes('data-testid="team-admin-actions-hidden"'));
  assert.equal(html.includes('data-testid="team-invite-form"'), false);
  assert.equal(html.includes('data-testid="team-invitation-revoke"'), false);
  assert.equal(html.includes('data-testid="team-member-role-select"'), false);
  assert.ok(html.includes('data-testid="team-accept-invite-form"'));
});

test("A-X16: explicit member and role permissions expose permitted administration controls", () => {
  const html = renderToStaticMarkup(React.createElement(TeamInvitationsView, {
    locale: "en",
    dict: getDictionary("en"),
    isOnline: true,
    apiClient: makeClient(),
    accountingEntityId: AE_ID,
    actorPermissions: ["entity.members.read", "entity.members.manage", "role.assign"],
  }));
  assert.ok(html.includes('data-testid="team-invite-form"'));
  assert.equal(html.includes('data-testid="team-admin-actions-hidden"'), false);
});
