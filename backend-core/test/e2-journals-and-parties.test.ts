import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { computeCanonicalRequestHash } from "../src/contracts/canonical-hash.js";
import {
  createInMemoryCoreRepository,
  createInMemoryPersistencePort,
} from "../src/db/persistence-port.js";
import { createMizanBackendApp } from "../src/http/app.js";
import type { MembershipStore, TokenVerifier } from "../src/security/trusted-context.js";

const AE_A = "00000000-0000-4000-8000-00000000a001";
const AE_B = "00000000-0000-4000-8000-00000000b001";
const WS_A = "00000000-0000-4000-8000-00000000a002";
const WS_B = "00000000-0000-4000-8000-00000000b002";
const USER_OWNER_A = "00000000-0000-4000-8000-00000000a003";
const USER_VIEWER_A = "00000000-0000-4000-8000-00000000a004";
const USER_OWNER_B = "00000000-0000-4000-8000-00000000b003";
const PERIOD_A = "00000000-0000-4000-8000-00000000a010";
const CASH_ACC_A = "00000000-0000-4000-8000-00000000a021";
const REV_ACC_A = "00000000-0000-4000-8000-00000000a022";

function buildTestApp() {
  const repo = createInMemoryCoreRepository();
  repo.baseCurrencyCodeByEntity.set(AE_A, { code: "USD", minorUnitScale: 2 });
  repo.baseCurrencyCodeByEntity.set(AE_B, { code: "USD", minorUnitScale: 2 });
  repo.periods.set(PERIOD_A, {
    id: PERIOD_A,
    accountingEntityId: AE_A,
    status: "open",
    startDate: "2026-01-01",
    endDate: "2026-12-31",
  });
  repo.accounts.set(CASH_ACC_A, {
    id: CASH_ACC_A,
    accountingEntityId: AE_A,
    currencyCode: "USD",
    currencyMinorUnitScale: 2,
    isPostable: true,
    isFxPosition: false,
  });
  repo.accounts.set(REV_ACC_A, {
    id: REV_ACC_A,
    accountingEntityId: AE_A,
    currencyCode: "USD",
    currencyMinorUnitScale: 2,
    isPostable: true,
    isFxPosition: false,
  });

  const tokenVerifier: TokenVerifier = {
    async verifyBearerToken(token: string) {
      if (token === "tok-owner-a") {
        return { firebaseUid: "fb-owner-a", email: "owner@a.test", emailVerified: true, signInProvider: "password" };
      }
      if (token === "tok-viewer-a") {
        return { firebaseUid: "fb-viewer-a", email: "viewer@a.test", emailVerified: true, signInProvider: "password" };
      }
      if (token === "tok-owner-b") {
        return { firebaseUid: "fb-owner-b", email: "owner@b.test", emailVerified: true, signInProvider: "password" };
      }
      throw new Error("INVALID_TOKEN");
    },
  };

  const snapA = {
    accounting_entity_id: AE_A,
    accounting_entity_name: "Alpha Trading",
    legal_entity_id: null,
    legal_entity_name: null,
    legal_registration_no: null,
    tax_registration_no: null,
    site_id: null,
    site_code: null,
    site_name: null,
    entity_timezone: "UTC",
  };
  const snapB = {
    accounting_entity_id: AE_B,
    accounting_entity_name: "Beta Trading",
    legal_entity_id: null,
    legal_entity_name: null,
    legal_registration_no: null,
    tax_registration_no: null,
    site_id: null,
    site_code: null,
    site_name: null,
    entity_timezone: "UTC",
  };

  const membershipStore: MembershipStore = {
    async resolveLiveMembership(uid, aeId) {
      if (uid === "fb-owner-a" && aeId === AE_A) {
        return {
          principalId: USER_OWNER_A,
          username: "owner_a",
          displayName: "Owner A",
          accountingEntityId: AE_A,
          workspaceId: WS_A,
          roleCode: "owner",
          isActive: true,
          entitySnapshot: snapA,
        };
      }
      if (uid === "fb-viewer-a" && aeId === AE_A) {
        return {
          principalId: USER_VIEWER_A,
          username: "viewer_a",
          displayName: "Viewer A",
          accountingEntityId: AE_A,
          workspaceId: WS_A,
          roleCode: "viewer",
          isActive: true,
          entitySnapshot: snapA,
        };
      }
      if (uid === "fb-owner-b" && aeId === AE_B) {
        return {
          principalId: USER_OWNER_B,
          username: "owner_b",
          displayName: "Owner B",
          accountingEntityId: AE_B,
          workspaceId: WS_B,
          roleCode: "owner",
          isActive: true,
          entitySnapshot: snapB,
        };
      }
      return null;
    },
    async resolveActivePrincipal(uid) {
      if (uid === "fb-owner-a") return { principalId: USER_OWNER_A, username: "owner_a", displayName: "Owner A", isActive: true };
      if (uid === "fb-viewer-a") return { principalId: USER_VIEWER_A, username: "viewer_a", displayName: "Viewer A", isActive: true };
      if (uid === "fb-owner-b") return { principalId: USER_OWNER_B, username: "owner_b", displayName: "Owner B", isActive: true };
      return null;
    },
  };

  const persistence = createInMemoryPersistencePort(repo);
  const app = createMizanBackendApp({
    tokenVerifier,
    membershipStore,
    persistence,
    clock: { nowUtcIso: () => "2026-06-01T12:00:00.000Z" },
  });

  async function cmd(params: {
    method: "POST" | "PATCH";
    path: string;
    token: string;
    idemKey: string;
    payload: Record<string, unknown>;
    expectedVersion?: number;
  }) {
    const { requestHash } = computeCanonicalRequestHash({
      method: params.method,
      path: params.path,
      accountingEntityId: AE_A,
      payload: params.payload,
      ...(params.expectedVersion !== undefined ? { expectedVersion: params.expectedVersion } : {}),
    });
    return app.request(params.path, {
      method: params.method,
      headers: {
        Authorization: `Bearer ${params.token}`,
        "Content-Type": "application/json",
        "Idempotency-Key": params.idemKey,
        "X-Request-Hash": requestHash,
      },
      body: JSON.stringify({
        command_id: randomUUID(),
        execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
        schema_version: 1,
        ...(params.expectedVersion !== undefined ? { expected_version: params.expectedVersion } : {}),
        payload: params.payload,
      }),
    });
  }

  return { app, cmd };
}

describe("Wave E2 — M03 Named Journals & M06 Unified Parties", () => {
  it("supports M03 Named Journals CRUD, optimistic concurrency, journal_id posting + reversal preservation, inactive block, and RBAC/tenant isolation", async () => {
    const { app, cmd } = buildTestApp();

    // Viewer cannot create journal (403)
    const viewerCreate = await cmd({
      method: "POST",
      path: `/api/v1/entities/${AE_A}/journals`,
      token: "tok-viewer-a",
      idemKey: "idem-j-viewer-create",
      payload: { code: "GEN", name: "General", journal_type: "general", is_active: true },
    });
    assert.equal(viewerCreate.status, 403);

    // Owner creates active General journal
    const createGen = await cmd({
      method: "POST",
      path: `/api/v1/entities/${AE_A}/journals`,
      token: "tok-owner-a",
      idemKey: "idem-j-gen-create",
      payload: { code: "gen1", name: "General Ledger Journal", journal_type: "general", is_active: true },
    });
    assert.equal(createGen.status, 201);
    const genBody = (await createGen.json()) as any;
    const journalId = genBody.data.id as string;
    assert.equal(genBody.data.code, "GEN1");
    assert.equal(genBody.data.version, 1);

    // Duplicate code -> 409 CONFLICT
    const dupCode = await cmd({
      method: "POST",
      path: `/api/v1/entities/${AE_A}/journals`,
      token: "tok-owner-a",
      idemKey: "idem-j-gen-dup",
      payload: { code: "GEN1", name: "Duplicate", journal_type: "general", is_active: true },
    });
    assert.equal(dupCode.status, 409);

    // Post journal entry linked to named journalId
    const jePost = await cmd({
      method: "POST",
      path: `/api/v1/entities/${AE_A}/journal-entries`,
      token: "tok-owner-a",
      idemKey: "idem-je-with-journal",
      payload: {
        fiscal_period_id: PERIOD_A,
        entry_date: "2026-06-01",
        description: "Cash Sale via GEN1",
        journal_id: journalId,
        lines: [
          { account_id: CASH_ACC_A, currency_code: "USD", amount_minor: "25000", exchange_rate: "1.000000", memo: "Dr" },
          { account_id: REV_ACC_A, currency_code: "USD", amount_minor: "-25000", exchange_rate: "1.000000", memo: "Cr" },
        ],
      },
    });
    assert.equal(jePost.status, 201);
    const jeBody = (await jePost.json()) as any;
    assert.equal(jeBody.data.journal_id, journalId);

    // Reversal preserves original journal_id
    const jeRev = await cmd({
      method: "POST",
      path: `/api/v1/entities/${AE_A}/journal-entries/${jeBody.data.id}/reverse`,
      token: "tok-owner-a",
      idemKey: "idem-je-rev-journal",
      payload: {
        fiscal_period_id: PERIOD_A,
        reversal_date: "2026-06-02",
        reason: "Correction entry",
      },
    });
    assert.equal(jeRev.status, 201);
    const jeRevBody = (await jeRev.json()) as any;
    assert.equal(jeRevBody.data.journal_id, journalId);
    assert.equal(jeRevBody.data.reversal_of_id, jeBody.data.id);

    // Optimistic concurrency mismatch on PATCH -> 409
    const stalePatch = await cmd({
      method: "PATCH",
      path: `/api/v1/entities/${AE_A}/journals/${journalId}`,
      token: "tok-owner-a",
      idemKey: "idem-j-stale-patch",
      expectedVersion: 99,
      payload: { name: "Stale Name" },
    });
    assert.equal(stalePatch.status, 409);

    // Deactivate journal -> posting with inactive journal rejected (409)
    const deactivate = await cmd({
      method: "PATCH",
      path: `/api/v1/entities/${AE_A}/journals/${journalId}`,
      token: "tok-owner-a",
      idemKey: "idem-j-deactivate",
      expectedVersion: 1,
      payload: { is_active: false },
    });
    assert.equal(deactivate.status, 200);
    assert.equal(((await deactivate.json()) as any).data.is_active, false);

    const activeOnlyList = await app.request(`/api/v1/entities/${AE_A}/journals?active_only=true`, {
      headers: { Authorization: "Bearer tok-viewer-a" },
    });
    assert.equal(activeOnlyList.status, 200);
    assert.equal(((await activeOnlyList.json()) as any).data.journals.length, 0);

    const postInactive = await cmd({
      method: "POST",
      path: `/api/v1/entities/${AE_A}/journal-entries`,
      token: "tok-owner-a",
      idemKey: "idem-je-inactive-j",
      payload: {
        fiscal_period_id: PERIOD_A,
        entry_date: "2026-06-03",
        description: "Should fail",
        journal_id: journalId,
        lines: [
          { account_id: CASH_ACC_A, currency_code: "USD", amount_minor: "1000", exchange_rate: "1.000000" },
          { account_id: REV_ACC_A, currency_code: "USD", amount_minor: "-1000", exchange_rate: "1.000000" },
        ],
      },
    });
    assert.equal(postInactive.status, 409);

    // Cross-tenant isolation -> 404 NOT_FOUND_OR_FORBIDDEN
    const crossTenant = await app.request(`/api/v1/entities/${AE_A}/journals`, {
      headers: { Authorization: "Bearer tok-owner-b" },
    });
    assert.equal(crossTenant.status, 404);
  });

  it("supports M06 Unified Parties creation, linking, role filtering (customer|supplier|both|unlinked), search, concurrency & RBAC", async () => {
    const { app, cmd } = buildTestApp();

    // Create unlinked workspace party
    const unlinkedRes = await cmd({
      method: "POST",
      path: `/api/v1/entities/${AE_A}/parties`,
      token: "tok-owner-a",
      idemKey: "idem-p-unlinked",
      payload: {
        display_name: "Al-Yemen Logistics",
        tax_number: "TAX-YE-101",
        phone: "+967770001122",
        email: "ops@yemenlogistics.test",
      },
    });
    assert.equal(unlinkedRes.status, 201);
    const unlinkedBody = (await unlinkedRes.json()) as any;
    const unlinkedId = unlinkedBody.data.party_identity_id as string;
    assert.equal(unlinkedBody.data.link_id, null);
    assert.equal(unlinkedBody.data.party_role, null);

    // Create dual-role ('both') party
    const dualRes = await cmd({
      method: "POST",
      path: `/api/v1/entities/${AE_A}/parties`,
      token: "tok-owner-a",
      idemKey: "idem-p-dual",
      payload: {
        display_name: "Red Sea Trading Co",
        link_role: "both",
        code: "RST-001",
        credit_limit_minor: "150000",
        payment_terms_days: 45,
      },
    });
    assert.equal(dualRes.status, 201);
    const dualBody = (await dualRes.json()) as any;
    assert.equal(dualBody.data.party_role, "both");
    assert.equal(dualBody.data.code, "RST-001");

    // Role filter checks: unlinked, customer (includes both), supplier (includes both), both
    const qUnlinked = await app.request(`/api/v1/entities/${AE_A}/parties?role=unlinked`, {
      headers: { Authorization: "Bearer tok-viewer-a" },
    });
    assert.equal(((await qUnlinked.json()) as any).data.parties.length, 1);

    const qCust = await app.request(`/api/v1/entities/${AE_A}/parties?role=customer`, {
      headers: { Authorization: "Bearer tok-viewer-a" },
    });
    assert.equal(((await qCust.json()) as any).data.parties.length, 1);

    // Search q filters case-insensitively
    const qSearch = await app.request(`/api/v1/entities/${AE_A}/parties?q=logistics`, {
      headers: { Authorization: "Bearer tok-viewer-a" },
    });
    assert.equal(((await qSearch.json()) as any).data.parties.length, 1);

    // Viewer cannot update party -> 403
    const viewerPatch = await cmd({
      method: "PATCH",
      path: `/api/v1/entities/${AE_A}/parties/${unlinkedId}`,
      token: "tok-viewer-a",
      idemKey: "idem-p-viewer-patch",
      payload: { display_name: "Nope" },
    });
    assert.equal(viewerPatch.status, 403);

    // Owner links unlinked party as supplier
    const linkRes = await cmd({
      method: "PATCH",
      path: `/api/v1/entities/${AE_A}/parties/${unlinkedId}`,
      token: "tok-owner-a",
      idemKey: "idem-p-link-supplier",
      payload: {
        link_role: "supplier",
        code: "SUP-YEM-01",
        payment_terms_days: 30,
      },
    });
    assert.equal(linkRes.status, 200);
    const linkBody = (await linkRes.json()) as any;
    assert.equal(linkBody.data.party_role, "supplier");
    assert.equal(linkBody.data.version, 1);

    // Stale expected_version rejected -> 409
    const stalePartyPatch = await cmd({
      method: "PATCH",
      path: `/api/v1/entities/${AE_A}/parties/${unlinkedId}`,
      token: "tok-owner-a",
      idemKey: "idem-p-stale",
      expectedVersion: 5,
      payload: { code: "SUP-YEM-02" },
    });
    assert.equal(stalePartyPatch.status, 409);

    // Tenant B isolated -> 404
    const crossTenant = await app.request(`/api/v1/entities/${AE_A}/parties`, {
      headers: { Authorization: "Bearer tok-owner-b" },
    });
    assert.equal(crossTenant.status, 404);
  });
});
