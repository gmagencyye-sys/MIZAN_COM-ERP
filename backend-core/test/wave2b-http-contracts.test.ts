import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { createMizanBackendApp } from "../src/http/app.js";
import {
  createInMemoryCoreRepository,
  createInMemoryPersistencePort,
} from "../src/db/persistence-port.js";
import type {
  ActivePrincipalRecord,
  LiveMembershipRecord,
  MembershipStore,
  TokenVerifier,
} from "../src/security/trusted-context.js";
import { CANONICAL_PERMISSIONS, CORE_PERMISSIONS, hasPermission } from "../src/security/permissions.js";

describe("Wave 2B — Barcodes, Batches, FEFO Preview & M51 Notifications Center HTTP Suite", () => {
  const workspaceId = randomUUID();
  const aeAlphaId = randomUUID();
  const legalEntityId = randomUUID();
  const siteId = randomUUID();

  const ownerPrincipalId = randomUUID();
  const operatorPrincipalId = randomUUID();
  const viewerPrincipalId = randomUUID();

  const entityAlphaSnapshot = {
    accounting_entity_id: aeAlphaId,
    accounting_entity_name: "Alpha Retail Enterprise",
    legal_entity_id: legalEntityId,
    legal_entity_name: "Alpha Retail LLC",
    legal_registration_no: "CR-2026-B1",
    tax_registration_no: "VAT-300099",
    site_id: siteId,
    site_code: "HQ",
    site_name: "Main Distribution Center",
    entity_timezone: "Asia/Riyadh",
  };

  const tokenMap = new Map<
    string,
    { firebaseUid: string; email: string; signInProvider: string }
  >([
    ["tok-owner-alpha-long", { firebaseUid: "fb-owner-w2b", email: "owner@alpha.test", signInProvider: "password" }],
    ["tok-operator-alpha-long", { firebaseUid: "fb-op-w2b", email: "op@alpha.test", signInProvider: "password" }],
    ["tok-viewer-alpha-long", { firebaseUid: "fb-viewer-w2b", email: "viewer@alpha.test", signInProvider: "password" }],
  ]);

  const tokenVerifier: TokenVerifier = {
    async verifyBearerToken(token: string) {
      const claims = tokenMap.get(token);
      if (!claims) throw new Error("invalid token");
      return claims;
    },
  };

  const memberships: LiveMembershipRecord[] = [
    {
      principalId: ownerPrincipalId,
      username: "owner.w2b",
      displayName: "Owner W2B",
      accountingEntityId: aeAlphaId,
      workspaceId,
      roleCode: "owner",
      isActive: true,
      entitySnapshot: entityAlphaSnapshot,
    },
    {
      principalId: operatorPrincipalId,
      username: "operator.w2b",
      displayName: "Operator W2B",
      accountingEntityId: aeAlphaId,
      workspaceId,
      roleCode: "operator",
      isActive: true,
      entitySnapshot: entityAlphaSnapshot,
    },
    {
      principalId: viewerPrincipalId,
      username: "viewer.w2b",
      displayName: "Viewer W2B",
      accountingEntityId: aeAlphaId,
      workspaceId,
      roleCode: "viewer",
      isActive: true,
      entitySnapshot: entityAlphaSnapshot,
    },
  ];

  const membershipStore: MembershipStore = {
    async resolveLiveMembership(firebaseUid: string, accountingEntityId: string): Promise<LiveMembershipRecord | null> {
      const expectedPrincipalId =
        firebaseUid === "fb-owner-w2b"
          ? ownerPrincipalId
          : firebaseUid === "fb-op-w2b"
          ? operatorPrincipalId
          : viewerPrincipalId;
      const mem = memberships.find(
        (m) => m.principalId === expectedPrincipalId && m.accountingEntityId === accountingEntityId
      );
      return mem ?? null;
    },
    async resolveActivePrincipal(firebaseUid: string): Promise<ActivePrincipalRecord | null> {
      const expectedPrincipalId =
        firebaseUid === "fb-owner-w2b"
          ? ownerPrincipalId
          : firebaseUid === "fb-op-w2b"
          ? operatorPrincipalId
          : viewerPrincipalId;
      const mem = memberships.find((m) => m.principalId === expectedPrincipalId);
      if (!mem) return null;
      return {
        principalId: mem.principalId,
        username: mem.username,
        displayName: mem.displayName,
        isActive: true,
      };
    },
  };

  const repo = createInMemoryCoreRepository();
  const persistence = createInMemoryPersistencePort(repo);
  const app = createMizanBackendApp({
    tokenVerifier,
    membershipStore,
    persistence,
    clock: { nowUtcIso: () => "2026-06-01T10:00:00.000Z" },
  });

  const operatorMembershipId = randomUUID();
  (persistence.onboarding as { seedMember?: (m: unknown) => void } | undefined)?.seedMember?.({
    id: operatorMembershipId,
    accounting_entity_id: aeAlphaId,
    principal_id: operatorPrincipalId,
    role_code: "operator",
    status: "active",
  });

  const testItemId = randomUUID();
  const testWarehouseId = randomUUID();

  it("verifies permissions catalog has 257 items (254 Core) and verifies item.barcode.manage and warehouse permissions", () => {
    assert.equal(CANONICAL_PERMISSIONS.length, 257);
    assert.equal(CORE_PERMISSIONS.length, 254);
    assert.equal(hasPermission("owner", "item.barcode.manage"), true);
    assert.equal(hasPermission("admin", "item.barcode.manage"), true);
    assert.equal(hasPermission("operator", "item.barcode.manage"), false);
    assert.equal(hasPermission("viewer", "item.barcode.manage"), false);

    assert.equal(hasPermission("owner", "stock_adjustment.create"), true);
    assert.equal(hasPermission("operator", "stock_adjustment.create"), false);
    assert.equal(hasPermission("viewer", "stock_adjustment.create"), false);
  });

  it("1. registers packaging barcode with conversion multiplier and looks up barcode", async () => {
    // Owner registers carton barcode with multiplier = 12
    const regRes = await app.request(`/api/v1/entities/${aeAlphaId}/items/${testItemId}/barcodes`, {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-owner-alpha-long",
        "Content-Type": "application/json",
        "Idempotency-Key": "idem-bc-00000001",
      },
      body: JSON.stringify({
        barcode: "6281001234567",
        package_name: "Carton of 12",
        conversion_numerator: 12,
        conversion_denominator: 1,
        unit_price_minor: "12000",
        unit_cost_minor: "9000",
        is_active: true,
      }),
    });
    assert.equal(regRes.status, 201);
    const regJson = (await regRes.json()) as { ok: boolean; data: { barcode: string; conversion_numerator: string | number; conversion_denominator: string | number } };
    assert.equal(regJson.ok, true);
    assert.equal(regJson.data.barcode, "6281001234567");
    assert.equal(String(regJson.data.conversion_numerator), "12");
    assert.equal(String(regJson.data.conversion_denominator), "1");

    // Fast-lane barcode lookup
    const lookupRes = await app.request(`/api/v1/entities/${aeAlphaId}/items/by-barcode/6281001234567`, {
      method: "GET",
      headers: {
        Authorization: "Bearer tok-owner-alpha-long",
      },
    });
    assert.equal(lookupRes.status, 200);
    const lookupJson = (await lookupRes.json()) as { ok: boolean; data: { barcode: { barcode: string; package_name: string } } };
    assert.equal(lookupJson.ok, true);
    assert.equal(lookupJson.data.barcode.barcode, "6281001234567");
    assert.equal(lookupJson.data.barcode.package_name, "Carton of 12");
  });

  it("2. enforces zero floats in barcode registration", async () => {
    const floatRes = await app.request(`/api/v1/entities/${aeAlphaId}/items/${testItemId}/barcodes`, {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-owner-alpha-long",
        "Content-Type": "application/json",
        "Idempotency-Key": "idem-bc-float-01",
      },
      body: JSON.stringify({
        barcode: "6281009999999",
        package_name: "Float Multiplier",
        conversion_numerator: 12.5, // Invalid float
        conversion_denominator: 1,
      }),
    });
    assert.equal(floatRes.status, 422);
    const floatJson = (await floatRes.json()) as { ok: boolean; error: { code: string } };
    assert.equal(floatJson.ok, false);
    assert.equal(floatJson.error.code, "VALIDATION_FAILED");
  });

  it("3. creates batch/lot with production_date & traceability fields, rejects expiry < production, lists, and updates status", async () => {
    const supplierLinkId = randomUUID();
    const sourceDocId = randomUUID();

    // Reject expiry_date < production_date
    const invalidDateRes = await app.request(`/api/v1/entities/${aeAlphaId}/batches`, {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-owner-alpha-long",
        "Content-Type": "application/json",
        "Idempotency-Key": "idem-batch-bad-date-01",
      },
      body: JSON.stringify({
        item_id: testItemId,
        warehouse_id: testWarehouseId,
        lot_number: "LOT-BAD-DATE",
        quantity_on_hand_scaled: "100",
        unit_scale: 2,
        production_date: "2026-08-01",
        received_date: "2026-08-02",
        expiry_date: "2026-07-01",
      }),
    });
    assert.equal(invalidDateRes.status, 422);

    // Create Batch A (expires 2026-07-01)
    const createResA = await app.request(`/api/v1/entities/${aeAlphaId}/batches`, {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-owner-alpha-long",
        "Content-Type": "application/json",
        "Idempotency-Key": "idem-batch-00000001",
      },
      body: JSON.stringify({
        item_id: testItemId,
        warehouse_id: testWarehouseId,
        lot_number: "LOT-2026-A",
        quantity_on_hand_scaled: "5000",
        unit_scale: 2,
        production_date: "2026-04-15",
        received_date: "2026-05-01",
        expiry_date: "2026-07-01",
        supplier_party_id: supplierLinkId,
        source_document_type: "goods_receipt",
        source_document_id: sourceDocId,
      }),
    });
    assert.equal(createResA.status, 201);
    const batchA = (
      (await createResA.json()) as {
        data: {
          id: string;
          lot_number: string;
          status: string;
          production_date: string | null;
          supplier_party_id: string | null;
          source_document_type: string | null;
          source_document_id: string | null;
        };
      }
    ).data;
    assert.equal(batchA.lot_number, "LOT-2026-A");
    assert.equal(batchA.status, "ACTIVE");
    assert.equal(batchA.production_date, "2026-04-15");
    assert.equal(batchA.supplier_party_id, supplierLinkId);
    assert.equal(batchA.source_document_type, "goods_receipt");
    assert.equal(batchA.source_document_id, sourceDocId);

    // Create Batch B (expires earlier: 2026-06-15)
    const createResB = await app.request(`/api/v1/entities/${aeAlphaId}/batches`, {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-owner-alpha-long",
        "Content-Type": "application/json",
        "Idempotency-Key": "idem-batch-00000002",
      },
      body: JSON.stringify({
        item_id: testItemId,
        warehouse_id: testWarehouseId,
        lot_number: "LOT-2026-B",
        quantity_on_hand_scaled: "3000",
        unit_scale: 2,
        received_date: "2026-05-01",
        expiry_date: "2026-06-15",
      }),
    });
    assert.equal(createResB.status, 201);

    // List batches for item
    const listRes = await app.request(`/api/v1/entities/${aeAlphaId}/batches?item_id=${testItemId}`, {
      method: "GET",
      headers: {
        Authorization: "Bearer tok-owner-alpha-long",
      },
    });
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as { ok: boolean; data: unknown[] };
    assert.equal(listJson.ok, true);
    assert.equal(listJson.data.length >= 2, true);

    // Update batch status to QUARANTINED
    const patchRes = await app.request(`/api/v1/entities/${aeAlphaId}/batches/${batchA.id}`, {
      method: "PATCH",
      headers: {
        Authorization: "Bearer tok-owner-alpha-long",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        status: "QUARANTINED",
      }),
    });
    assert.equal(patchRes.status, 200);
    const patched = ((await patchRes.json()) as { data: { status: string } }).data;
    assert.equal(patched.status, "QUARANTINED");

    // Reset status back to ACTIVE for FEFO test
    await app.request(`/api/v1/entities/${aeAlphaId}/batches/${batchA.id}`, {
      method: "PATCH",
      headers: {
        Authorization: "Bearer tok-owner-alpha-long",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        status: "ACTIVE",
      }),
    });
  });

  it("4. performs FEFO Allocation Preview in strict First-Expired, First-Out order", async () => {
    // Request allocation of 4000 units.
    // Batch B (expires 2026-06-15, qty=3000) should be allocated first, then Batch A (expires 2026-07-01, qty=1000).
    const fefoRes = await app.request(`/api/v1/entities/${aeAlphaId}/batches/fefo-allocate-preview`, {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-owner-alpha-long",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        item_id: testItemId,
        warehouse_id: testWarehouseId,
        requested_quantity_scaled: "4000",
      }),
    });
    assert.equal(fefoRes.status, 200);
    const fefoJson = (await fefoRes.json()) as {
      ok: boolean;
      data: {
        allocated_quantity_scaled: string;
        remaining_unallocated_scaled: string;
        allocations: { lot_number: string; allocated_quantity_scaled: string }[];
      };
    };
    assert.equal(fefoJson.ok, true);
    assert.equal(fefoJson.data.allocated_quantity_scaled, "4000");
    assert.equal(fefoJson.data.remaining_unallocated_scaled, "0");
    assert.equal(fefoJson.data.allocations.length, 2);
    // Batch B should be first
    assert.equal(fefoJson.data.allocations[0]?.lot_number, "LOT-2026-B");
    assert.equal(fefoJson.data.allocations[0]?.allocated_quantity_scaled, "3000");
    // Batch A should fulfill remaining 1000
    assert.equal(fefoJson.data.allocations[1]?.lot_number, "LOT-2026-A");
    assert.equal(fefoJson.data.allocations[1]?.allocated_quantity_scaled, "1000");
  });

  it("5. manages user/entity notification preferences (12 categories, 4 channels, SECURITY_ALERT lock) and evaluates live alerts", async () => {
    // Get default global preferences
    const getPrefsRes = await app.request("/api/v1/me/notification-preferences", {
      method: "GET",
      headers: {
        Authorization: "Bearer tok-owner-alpha-long",
      },
    });
    assert.equal(getPrefsRes.status, 200);
    const prefs = (
      (await getPrefsRes.json()) as {
        data: {
          accounting_entity_id: string | null;
          global_enabled: boolean;
          expiry_alerts_enabled: boolean;
          expiry_lead_days: number[];
          categories: Record<string, boolean>;
          channels: Record<string, boolean>;
        };
      }
    ).data;
    assert.equal(prefs.accounting_entity_id, null);
    assert.equal(prefs.global_enabled, true);
    assert.equal(prefs.expiry_alerts_enabled, true);
    assert.deepEqual(prefs.expiry_lead_days, [30, 15, 7, 1]);
    assert.equal(Object.keys(prefs.categories).length, 12);
    assert.equal(prefs.channels["in_app"], true);

    // Update per-entity preferences and attempt to disable SECURITY_ALERT & in_app (both must stay locked to true)
    const putPrefsRes = await app.request(`/api/v1/me/notification-preferences?accounting_entity_id=${aeAlphaId}`, {
      method: "PUT",
      headers: {
        Authorization: "Bearer tok-owner-alpha-long",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        accounting_entity_id: aeAlphaId,
        global_enabled: true,
        expiry_alerts_enabled: true,
        expiry_lead_days: [60, 30, 14, 7, 1],
        reminder_time_local: "08:30",
        timezone: "Asia/Riyadh",
        categories: {
          BATCH_EXPIRING: true,
          BATCH_EXPIRED: true,
          STOCK_LOW: true,
          INSTALLMENT_DUE: true,
          AR_INVOICE_OVERDUE: true,
          AP_BILL_DUE: true,
          APPROVAL_PENDING: true,
          TEAM_INVITATION: true,
          TEAM_ROLE_CHANGED: true,
          FISCAL_PERIOD_CLOSING: true,
          SECURITY_ALERT: false,
          SYSTEM_BACKUP: true,
        },
        channels: {
          in_app: false,
          email: true,
          sms: true,
          browser_push: true,
        },
      }),
    });
    assert.equal(putPrefsRes.status, 200);
    const updatedPrefs = (
      (await putPrefsRes.json()) as {
        data: {
          accounting_entity_id: string | null;
          expiry_lead_days: number[];
          categories: Record<string, boolean>;
          channels: Record<string, boolean>;
        };
      }
    ).data;
    assert.equal(updatedPrefs.accounting_entity_id, aeAlphaId);
    assert.deepEqual(updatedPrefs.expiry_lead_days, [60, 30, 14, 7, 1]);
    assert.equal(updatedPrefs.categories["SECURITY_ALERT"], true, "SECURITY_ALERT must remain locked to true");
    assert.equal(updatedPrefs.channels["in_app"], true, "in_app channel must remain locked to true");
    assert.equal(updatedPrefs.channels["sms"], true);
    assert.equal(updatedPrefs.channels["browser_push"], true);

    // Evaluate live alerts
    const evalRes = await app.request(`/api/v1/entities/${aeAlphaId}/notifications/evaluate-alerts`, {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-owner-alpha-long",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ as_of_date: "2026-06-01", channel_dispatch: "all_configured" }),
    });
    assert.equal(evalRes.status, 200);
    const evalJson = (await evalRes.json()) as {
      ok: boolean;
      data: {
        alerts_generated_count: number;
        alerts: { category: string }[];
        channel_results: Record<string, { status: string }>;
      };
    };
    assert.equal(evalJson.ok, true);
    assert.equal(evalJson.data.alerts_generated_count, 2);
    assert.equal(evalJson.data.alerts[0]?.category, "BATCH_EXPIRING");
    assert.equal(evalJson.data.channel_results["in_app"]?.status, "DELIVERED");
    assert.equal(evalJson.data.channel_results["email"]?.status, "PROVIDER_NOT_CONFIGURED");
    assert.equal(evalJson.data.channel_results["sms"]?.status, "PROVIDER_NOT_CONFIGURED");
    assert.equal(evalJson.data.channel_results["browser_push"]?.status, "PROVIDER_NOT_CONFIGURED");

    // List notifications with category filter
    const notifsRes = await app.request("/api/v1/me/notifications?status=unread&category=BATCH_EXPIRING", {
      method: "GET",
      headers: {
        Authorization: "Bearer tok-owner-alpha-long",
      },
    });
    assert.equal(notifsRes.status, 200);
    const notifs = ((await notifsRes.json()) as { data: { category: string }[] }).data;
    assert.equal(notifs.length, 2);
    assert.equal(notifs[0]?.category, "BATCH_EXPIRING");

    // Mark all read
    const markAllRes = await app.request("/api/v1/me/notifications/read-all", {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-owner-alpha-long",
      },
    });
    assert.equal(markAllRes.status, 200);
  });

  it("6. strictly enforces RBAC: operator/viewer cannot manage barcodes and viewer cannot create batches", async () => {
    // Operator tries to register barcode -> 403 Forbidden (requires item.barcode.manage)
    const opBcRes = await app.request(`/api/v1/entities/${aeAlphaId}/items/${testItemId}/barcodes`, {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-operator-alpha-long",
        "Content-Type": "application/json",
        "Idempotency-Key": "idem-bc-op-00000001",
      },
      body: JSON.stringify({
        barcode: "6289999999998",
        package_name: "Operator Pack",
      }),
    });
    assert.equal(opBcRes.status, 403);

    // Viewer tries to register barcode -> 403 Forbidden (requires item.barcode.manage)
    const viewerBcRes = await app.request(`/api/v1/entities/${aeAlphaId}/items/${testItemId}/barcodes`, {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-viewer-alpha-long",
        "Content-Type": "application/json",
        "Idempotency-Key": "idem-bc-viewer-0001",
      },
      body: JSON.stringify({
        barcode: "6289999999999",
        package_name: "Illegal Pack",
      }),
    });
    assert.equal(viewerBcRes.status, 403);

    // Viewer tries to create batch -> 403 Forbidden (requires warehouse.read)
    const viewerBatchRes = await app.request(`/api/v1/entities/${aeAlphaId}/batches`, {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-viewer-alpha-long",
        "Content-Type": "application/json",
        "Idempotency-Key": "idem-batch-viewer-01",
      },
      body: JSON.stringify({
        item_id: testItemId,
        warehouse_id: testWarehouseId,
        lot_number: "LOT-ILLEGAL",
        quantity_on_hand_scaled: "100",
        unit_scale: 2,
        received_date: "2026-06-01",
      }),
    });
    assert.equal(viewerBatchRes.status, 403);
  });

  it("7. P1-A: keeps mandatory SECURITY_ALERT active on in_app even when global_enabled = false", async () => {
    // 1. Disable global_enabled for Operator Alpha
    const disableGlobalRes = await app.request(`/api/v1/me/notification-preferences?accounting_entity_id=${aeAlphaId}`, {
      method: "PUT",
      headers: {
        Authorization: "Bearer tok-operator-alpha-long",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        accounting_entity_id: aeAlphaId,
        global_enabled: false,
        categories: { SECURITY_ALERT: false },
        channels: { in_app: false },
      }),
    });
    assert.equal(disableGlobalRes.status, 200);
    const prefsData = ((await disableGlobalRes.json()) as {
      data: { global_enabled: boolean; categories: Record<string, boolean>; channels: Record<string, boolean> };
    }).data;
    assert.equal(prefsData.global_enabled, false);
    assert.equal(prefsData.categories["SECURITY_ALERT"], true);
    assert.equal(prefsData.channels["in_app"], true);

    // 2. evaluateAlerts when global_enabled = false returns 0 alerts, attempted = false, status = "DISABLED"
    const evalRes = await app.request(`/api/v1/entities/${aeAlphaId}/notifications/evaluate-alerts`, {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-operator-alpha-long",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ as_of_date: "2026-06-05" }),
    });
    assert.equal(evalRes.status, 200);
    const evalJson = (await evalRes.json()) as {
      data: {
        alerts_generated_count: number;
        channel_results: Record<string, { attempted: boolean; status: string; reason?: string }>;
      };
    };
    assert.equal(evalJson.data.alerts_generated_count, 0);
    assert.equal(evalJson.data.channel_results["in_app"]?.attempted, false);
    assert.equal(evalJson.data.channel_results["in_app"]?.status, "DISABLED");
    assert.match(evalJson.data.channel_results["in_app"]?.reason ?? "", /SECURITY_ALERT/i);

    // 3. Real HTTP route: Owner Alpha modifies Operator Alpha's role while Operator has global_enabled = false
    const patchMemberRes = await app.request(`/api/v1/entities/${aeAlphaId}/members/${operatorMembershipId}`, {
      method: "PATCH",
      headers: {
        Authorization: "Bearer tok-owner-alpha-long",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        role_code: "viewer",
        status: "active",
      }),
    });
    assert.equal(patchMemberRes.status, 200);
    const patchJson = (await patchMemberRes.json()) as { data: { principal_id: string; role_code: string } };
    assert.equal(patchJson.data.principal_id, operatorPrincipalId);
    assert.equal(patchJson.data.role_code, "viewer");

    // 4. Operator Alpha sees the SECURITY_ALERT in their in_app notifications feed
    const opFeedRes = await app.request("/api/v1/me/notifications?category=SECURITY_ALERT&status=unread", {
      method: "GET",
      headers: { Authorization: "Bearer tok-operator-alpha-long" },
    });
    assert.equal(opFeedRes.status, 200);
    const opSecRows = ((await opFeedRes.json()) as { data: { dedupe_key: string; category: string; severity: string }[] }).data;
    assert.equal(opSecRows.length, 1);
    assert.equal(opSecRows[0]?.category, "SECURITY_ALERT");
    assert.equal(opSecRows[0]?.severity, "CRITICAL");
    assert.match(opSecRows[0]?.dedupe_key ?? "", new RegExp(`member_sec_${operatorMembershipId}`));

    // 5. Strict isolation: Owner Alpha does NOT see Operator Alpha's SECURITY_ALERT
    const ownerFeedRes = await app.request("/api/v1/me/notifications?category=SECURITY_ALERT&status=unread", {
      method: "GET",
      headers: { Authorization: "Bearer tok-owner-alpha-long" },
    });
    assert.equal(ownerFeedRes.status, 200);
    const ownerSecRows = ((await ownerFeedRes.json()) as { data: unknown[] }).data;
    assert.equal(ownerSecRows.length, 0);

    // 6. Dedupe isolation: duplicate emission returns null
    assert.ok(persistence.wave2b, "wave2b port must be attached");
    const dup = await persistence.wave2b.emitSecurityAlert({
      accountingEntityId: aeAlphaId,
      principalId: operatorPrincipalId,
      title: "Security Alert: Membership Role or Status Changed",
      body: "Duplicate event.",
      dedupeKey: opSecRows[0]!.dedupe_key,
      nowUtcIso: "2026-06-05T12:01:00.000Z",
    });
    assert.equal(dup, null);
  });
});
