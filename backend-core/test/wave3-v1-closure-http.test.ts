import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { computeCanonicalRequestHash } from "../src/contracts/canonical-hash.js";
import { CANONICAL_POSTING_MAP_KEYS_30 } from "../src/contracts/v1-closure-schemas.js";
import {
  createInMemoryCoreRepository,
  createInMemoryPersistencePort,
} from "../src/db/persistence-port.js";
import { createMizanBackendApp } from "../src/http/app.js";
import type {
  ActivePrincipalRecord,
  LiveMembershipRecord,
  MembershipStore,
  TokenVerifier,
} from "../src/security/trusted-context.js";

describe("Wave 3 — V1.0 Operational Closure HTTP Contract Suite", () => {
  const workspaceId = randomUUID();
  const aeId = randomUUID();
  const legalEntityId = randomUUID();
  const siteId = randomUUID();
  const ownerId = randomUUID();
  const adminId = randomUUID();
  const viewerId = randomUUID();

  const entitySnapshot = {
    accounting_entity_id: aeId,
    accounting_entity_name: "Wave 3 Test Corp",
    legal_entity_id: legalEntityId,
    legal_entity_name: "Wave 3 Test Corp LLC",
    legal_registration_no: "CR-W3-001",
    tax_registration_no: null,
    site_id: siteId,
    site_code: "HQ",
    site_name: "Headquarters",
    entity_timezone: "UTC",
  };

  const tokens = new Map([
    ["tok-owner-w3", { firebaseUid: "fb-owner-w3", email: "owner@w3.test", signInProvider: "password" }],
    ["tok-admin-w3", { firebaseUid: "fb-admin-w3", email: "admin@w3.test", signInProvider: "password" }],
    ["tok-viewer-w3", { firebaseUid: "fb-viewer-w3", email: "viewer@w3.test", signInProvider: "password" }],
  ]);

  const tokenVerifier: TokenVerifier = {
    async verifyBearerToken(token) {
      const hit = tokens.get(token);
      if (!hit) throw new Error("UNKNOWN_TOKEN");
      return hit;
    },
  };

  const memberships: LiveMembershipRecord[] = [
    {
      principalId: ownerId,
      username: "owner.w3",
      displayName: "Owner W3",
      accountingEntityId: aeId,
      workspaceId,
      roleCode: "owner",
      isActive: true,
      entitySnapshot,
    },
    {
      principalId: adminId,
      username: "admin.w3",
      displayName: "Admin W3",
      accountingEntityId: aeId,
      workspaceId,
      roleCode: "admin",
      isActive: true,
      entitySnapshot,
    },
    {
      principalId: viewerId,
      username: "viewer.w3",
      displayName: "Viewer W3",
      accountingEntityId: aeId,
      workspaceId,
      roleCode: "viewer",
      isActive: true,
      entitySnapshot,
    },
  ];

  const membershipStore: MembershipStore = {
    async resolveActivePrincipal(uid): Promise<ActivePrincipalRecord | null> {
      if (uid === "fb-owner-w3") return { principalId: ownerId, username: "owner.w3", displayName: "Owner W3", isActive: true };
      if (uid === "fb-admin-w3") return { principalId: adminId, username: "admin.w3", displayName: "Admin W3", isActive: true };
      if (uid === "fb-viewer-w3") return { principalId: viewerId, username: "viewer.w3", displayName: "Viewer W3", isActive: true };
      return null;
    },
    async resolveLiveMembership(uid, targetAeId) {
      const p = await this.resolveActivePrincipal(uid);
      if (!p) return null;
      return memberships.find((m) => m.principalId === p.principalId && m.accountingEntityId === targetAeId) ?? null;
    },
  };

  const repo = createInMemoryCoreRepository();
  repo.baseCurrencyCodeByEntity.set(aeId, { code: "SAR", minorUnitScale: 2 });
  const fpId = randomUUID();
  repo.periods.set(fpId, {
    id: fpId,
    accountingEntityId: aeId,
    status: "open",
    startDate: "2026-01-01",
    endDate: "2026-01-31",
  });
  const accCashId = randomUUID();
  const accRevId = randomUUID();
  repo.accounts.set(accCashId, {
    id: accCashId,
    accountingEntityId: aeId,
    currencyCode: "SAR",
    currencyMinorUnitScale: 2,
    isPostable: true,
    isFxPosition: false,
  });
  repo.accounts.set(accRevId, {
    id: accRevId,
    accountingEntityId: aeId,
    currencyCode: "SAR",
    currencyMinorUnitScale: 2,
    isPostable: true,
    isFxPosition: false,
  });

  const persistence = createInMemoryPersistencePort(repo);
  const app = createMizanBackendApp({
    tokenVerifier,
    membershipStore,
    persistence,
    clock: { nowUtcIso: () => "2026-03-01T12:00:00.000Z" },
  });

  async function callApi(
    method: "GET" | "POST" | "PATCH" | "PUT",
    path: string,
    token: string,
    payload?: Record<string, unknown>,
    idemKey?: string,
    expectedVersion?: number
  ) {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (idemKey) headers["Idempotency-Key"] = idemKey;
    if (payload !== undefined) {
      headers["Content-Type"] = "application/json";
      if (method !== "GET") {
        const { requestHash } = computeCanonicalRequestHash({
          method,
          path: path.split("?")[0]!,
          accountingEntityId: aeId,
          payload,
          ...(expectedVersion !== undefined ? { expectedVersion } : {}),
        });
        headers["X-Request-Hash"] = requestHash;
      }
    }
    const res = await app.request(path, {
      method,
      headers,
      ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
    });
    const json = (await res.json()) as Record<string, unknown>;
    return { status: res.status, json };
  }

  it("M02: enforces CoA CRUD, duplicate code, parent cycle, RBAC, and all 30 posting map keys", async () => {
    assert.equal(CANONICAL_POSTING_MAP_KEYS_30.length, 30);

    // Viewer denied account.create
    const denied = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/accounts`,
      "tok-viewer-w3",
      {
        code: "9999",
        name: "Unauthorized",
        account_class: "expense",
        normal_side: "debit",
        currency_code: "SAR",
      },
      "w3-viewer-deny-1"
    );
    assert.equal(denied.status, 403);

    // Create parent account
    const parentRes = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/accounts`,
      "tok-owner-w3",
      {
        code: "1000",
        name: "Assets Header",
        account_class: "asset",
        normal_side: "debit",
        currency_code: "SAR",
        is_postable: false,
      },
      "w3-acc-parent-1"
    );
    assert.equal(parentRes.status, 201);
    const parentId = ((parentRes.json["data"] as Record<string, unknown>)["id"]) as string;

    // Duplicate code rejected
    const dupRes = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/accounts`,
      "tok-owner-w3",
      {
        code: "1000",
        name: "Duplicate",
        account_class: "asset",
        normal_side: "debit",
        currency_code: "SAR",
      },
      "w3-acc-dup-1"
    );
    assert.equal(dupRes.status, 409);

    // Create child account
    const childRes = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/accounts`,
      "tok-owner-w3",
      {
        code: "1100",
        name: "Accounts Receivable",
        account_class: "asset",
        normal_side: "debit",
        currency_code: "SAR",
        parent_id: parentId,
        is_postable: true,
      },
      "w3-acc-child-1"
    );
    assert.equal(childRes.status, 201);
    const childId = ((childRes.json["data"] as Record<string, unknown>)["id"]) as string;

    // Self-parent cycle rejected with 409 ACCOUNT_CYCLE_DETECTED
    const selfCycleRes = await callApi(
      "PATCH",
      `/api/v1/entities/${aeId}/accounts/${parentId}`,
      "tok-owner-w3",
      { expected_version: 1, parent_id: parentId },
      "w3-acc-self-cycle-1",
      1
    );
    assert.equal(selfCycleRes.status, 409);
    assert.equal(((selfCycleRes.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "ACCOUNT_CYCLE_DETECTED");

    // Ancestor cycle rejected with 409 ACCOUNT_CYCLE_DETECTED
    const cycleRes = await callApi(
      "PATCH",
      `/api/v1/entities/${aeId}/accounts/${parentId}`,
      "tok-owner-w3",
      { expected_version: 1, parent_id: childId },
      "w3-acc-cycle-1",
      1
    );
    assert.equal(cycleRes.status, 409);
    assert.equal(((cycleRes.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "ACCOUNT_CYCLE_DETECTED");

    // Postable parent rejected with 409 INVALID_PARENT_ACCOUNT
    const postableParentRes = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/accounts`,
      "tok-owner-w3",
      {
        code: "1105",
        name: "Bad Child Under Postable",
        account_class: "asset",
        normal_side: "debit",
        currency_code: "SAR",
        parent_id: childId,
        is_postable: true,
      },
      "w3-acc-postable-parent-1"
    );
    assert.equal(postableParentRes.status, 409);
    assert.equal(((postableParentRes.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "INVALID_PARENT_ACCOUNT");

    // Marking header account with active child as postable rejected with 409 INVALID_PARENT_ACCOUNT
    const makeParentPostable = await callApi(
      "PATCH",
      `/api/v1/entities/${aeId}/accounts/${parentId}`,
      "tok-owner-w3",
      { expected_version: 1, is_postable: true },
      "w3-acc-parent-postable-1",
      1
    );
    assert.equal(makeParentPostable.status, 409);
    assert.equal(((makeParentPostable.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "INVALID_PARENT_ACCOUNT");

    // Paginated GET /accounts with filters
    const accPage = await callApi(
      "GET",
      `/api/v1/entities/${aeId}/accounts?limit=1&offset=0&is_postable=true`,
      "tok-owner-w3"
    );
    assert.equal(accPage.status, 200);
    const accPageData = accPage.json["data"] as Record<string, unknown>;
    assert.equal(accPageData["limit"], 1);
    assert.equal(accPageData["offset"], 0);
    assert.equal(accPageData["total_count"], 1);
    assert.equal((accPageData["items"] as unknown[]).length, 1);

    // Valid posting map succeeds; wrong classification and invalid key rejected
    const pmOk = await callApi(
      "PUT",
      `/api/v1/entities/${aeId}/posting-maps/ar_control`,
      "tok-owner-w3",
      { account_id: childId, is_active: true },
      "w3-pm-ok-1"
    );
    assert.equal(pmOk.status, 200);

    const pmWrongClass = await callApi(
      "PUT",
      `/api/v1/entities/${aeId}/posting-maps/sales_revenue`,
      "tok-owner-w3",
      { account_id: childId, is_active: true },
      "w3-pm-wrong-class-1"
    );
    assert.equal(pmWrongClass.status, 422);
    assert.equal(((pmWrongClass.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "INVALID_POSTING_MAP_ACCOUNT");

    // Create expense account and verify ar_control rejects expense
    const expRes = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/accounts`,
      "tok-owner-w3",
      {
        code: "5100",
        name: "Operating Expense",
        account_class: "expense",
        normal_side: "debit",
        currency_code: "SAR",
        is_postable: true,
      },
      "w3-acc-exp-1"
    );
    assert.equal(expRes.status, 201);
    const expId = ((expRes.json["data"] as Record<string, unknown>)["id"]) as string;

    const pmArExp = await callApi(
      "PUT",
      `/api/v1/entities/${aeId}/posting-maps/ar_control`,
      "tok-owner-w3",
      { account_id: expId, is_active: true },
      "w3-pm-ar-exp-1"
    );
    assert.equal(pmArExp.status, 422);
    assert.equal(((pmArExp.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "INVALID_POSTING_MAP_ACCOUNT");

    const pmBad = await callApi(
      "PUT",
      `/api/v1/entities/${aeId}/posting-maps/nonexistent_key`,
      "tok-owner-w3",
      { account_id: childId, is_active: true },
      "w3-pm-bad-1"
    );
    assert.equal(pmBad.status, 422);

    // Cannot mark account referenced by active posting map as is_fx_position = true
    const fxToggleBlocked = await callApi(
      "PATCH",
      `/api/v1/entities/${aeId}/accounts/${childId}`,
      "tok-owner-w3",
      { expected_version: 1, is_fx_position: true },
      "w3-acc-fx-block-1",
      1
    );
    assert.equal(fxToggleBlocked.status, 409);
    assert.equal(((fxToggleBlocked.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "ACCOUNT_IN_USE");

    // Cannot deactivate account referenced by active posting map
    const deactBlocked = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/accounts/${childId}/deactivate`,
      "tok-owner-w3",
      { expected_version: 1, reason: "Test block" },
      "w3-deact-block-1",
      1
    );
    assert.equal(deactBlocked.status, 409);
  });

  it("M03: creates fiscal periods and blocks duplicates, overlaps, and inverted ranges", async () => {
    const invRange = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/fiscal-periods`,
      "tok-owner-w3",
      { code: "2026-BAD", name: "Inverted", start_date: "2026-06-30", end_date: "2026-06-01" },
      "w3-fp-bad-1"
    );
    assert.equal(invRange.status, 422);

    const ok = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/fiscal-periods`,
      "tok-owner-w3",
      { code: "2026-02", name: "February 2026", start_date: "2026-02-01", end_date: "2026-02-28" },
      "w3-fp-ok-1"
    );
    assert.equal(ok.status, 201);

    const dup = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/fiscal-periods`,
      "tok-owner-w3",
      { code: "2026-02", name: "Dup", start_date: "2026-03-01", end_date: "2026-03-31" },
      "w3-fp-dup-1"
    );
    assert.equal(dup.status, 409);

    const overlap = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/fiscal-periods`,
      "tok-owner-w3",
      { code: "2026-OVL", name: "Overlap", start_date: "2026-02-15", end_date: "2026-03-15" },
      "w3-fp-ovl-1"
    );
    assert.equal(overlap.status, 409);

    // Viewer denied
    const viewerDeny = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/fiscal-periods`,
      "tok-viewer-w3",
      { code: "2026-04", name: "April", start_date: "2026-04-01", end_date: "2026-04-30" },
      "w3-fp-viewer-1"
    );
    assert.equal(viewerDeny.status, 403);
  });

  it("M01, AR/AP & M55: returns journal register, aging validation, and paginated audit envelope", async () => {
    const reg = await callApi("GET", `/api/v1/entities/${aeId}/journal-entries?limit=10&offset=0`, "tok-owner-w3");
    assert.equal(reg.status, 200);
    assert.equal((reg.json["data"] as Record<string, unknown>)["total_count"], 0);

    const arRecv = await callApi("GET", `/api/v1/entities/${aeId}/receivables`, "tok-owner-w3");
    assert.equal(arRecv.status, 200);

    const badAging = await callApi("GET", `/api/v1/entities/${aeId}/reports/aging?ledger_type=invalid`, "tok-owner-w3");
    assert.equal(badAging.status, 422);

    const arAging = await callApi("GET", `/api/v1/entities/${aeId}/reports/aging?ledger_type=ar&as_of_date=2026-03-01`, "tok-owner-w3");
    assert.equal(arAging.status, 200);

    const apAging = await callApi("GET", `/api/v1/entities/${aeId}/reports/aging?ledger_type=ap&as_of_date=2026-03-01`, "tok-owner-w3");
    assert.equal(apAging.status, 200);

    const stmt = await callApi(
      "GET",
      `/api/v1/entities/${aeId}/customers/${randomUUID()}/statement?from_date=2026-01-01&to_date=2026-03-01`,
      "tok-owner-w3"
    );
    assert.equal(stmt.status, 200);

    const audit = await callApi("GET", `/api/v1/entities/${aeId}/audit-events?limit=25&offset=0`, "tok-owner-w3");
    assert.equal(audit.status, 200);
    const auditData = audit.json["data"] as Record<string, unknown>;
    assert.equal(auditData["limit"], 25);
    assert.equal(auditData["offset"], 0);
    assert.equal(typeof auditData["total_count"], "number");
    assert.ok(Array.isArray(auditData["events"]));
  });

  it("M45: enforces maker-checker submit, self-approval block, mandatory reject note, checker approve, and duplicate guard", async () => {
    const docId = randomUUID();
    const subRes = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/approvals/submit`,
      "tok-owner-w3",
      { document_type: "expense_claim", document_id: docId, note: "Need review" },
      "w3-app-sub-1"
    );
    assert.equal(subRes.status, 201);
    const approvalId = ((subRes.json["data"] as Record<string, unknown>)["id"]) as string;

    // Self-approve blocked
    const selfRes = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/approvals/${approvalId}/decide`,
      "tok-owner-w3",
      { decision: "approve", note: "Self ok" },
      "w3-app-self-1"
    );
    assert.equal(selfRes.status, 409);

    // Reject without note rejected with 422
    const badReject = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/approvals/${approvalId}/decide`,
      "tok-admin-w3",
      { decision: "reject" },
      "w3-app-badrej-1"
    );
    assert.equal(badReject.status, 422);

    // Viewer denied approval.approve
    const viewerApprove = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/approvals/${approvalId}/decide`,
      "tok-viewer-w3",
      { decision: "approve" },
      "w3-app-view-1"
    );
    assert.equal(viewerApprove.status, 403);

    // Checker approves
    const approveRes = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/approvals/${approvalId}/decide`,
      "tok-admin-w3",
      { decision: "approve", note: "Verified receipts" },
      "w3-app-ok-1"
    );
    assert.equal(approveRes.status, 200);
    assert.equal((approveRes.json["data"] as Record<string, unknown>)["status"], "approved");

    // Duplicate decision blocked
    const dupDec = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/approvals/${approvalId}/decide`,
      "tok-admin-w3",
      { decision: "reject", note: "Too late" },
      "w3-app-dup-1"
    );
    assert.equal(dupDec.status, 409);

    // Idempotent replay of original checker key succeeds
    const replay = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/approvals/${approvalId}/decide`,
      "tok-admin-w3",
      { decision: "approve", note: "Verified receipts" },
      "w3-app-ok-1"
    );
    assert.equal(replay.status, 200);

    // Unsupported native reject (supplier_invoice) exposes supports_reject=false and fails closed with 409
    const supInvDocId = randomUUID();
    const supSub = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/approvals/submit`,
      "tok-owner-w3",
      { document_type: "supplier_invoice", document_id: supInvDocId, note: "Review AP bill" },
      "w3-app-sup-sub-1"
    );
    assert.equal(supSub.status, 201);
    const supSubData = supSub.json["data"] as Record<string, unknown>;
    assert.equal(supSubData["supports_reject"], false);
    assert.ok(typeof supSubData["reject_block_reason"] === "string" && (supSubData["reject_block_reason"] as string).length > 0);
    const supApprovalId = supSubData["id"] as string;

    const supReject = await callApi(
      "POST",
      `/api/v1/entities/${aeId}/approvals/${supApprovalId}/decide`,
      "tok-admin-w3",
      { decision: "reject", note: "Not supported" },
      "w3-app-sup-rej-1"
    );
    assert.equal(supReject.status, 409);
    assert.equal(((supReject.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "REJECTION_NOT_SUPPORTED");
  });
});
