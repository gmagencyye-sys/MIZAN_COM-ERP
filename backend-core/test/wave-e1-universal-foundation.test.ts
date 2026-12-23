import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createSign } from "node:crypto";
import {
  UNIVERSAL_60_MODULE_DEFINITIONS,
  MODULE_WAVE_DISTRIBUTION,
  getCrosswalkByFunctionalId,
  getCrosswalkByLegacyCode,
} from "../src/contracts/universal-registry-schemas.js";
import {
  InMemoryUniversalFoundationPort,
  UniversalFoundationError,
} from "../src/db/pg-universal-foundation-repo.js";
import { CANONICAL_PERMISSIONS_187, PERMISSION_CATALOG_METADATA } from "../src/security/permissions.js";
import { createMizanBackendApp } from "../src/http/app.ts";
import { createInMemoryPersistencePort } from "../src/db/persistence-port.js";
import type { MembershipStore, TokenVerifier } from "../src/security/trusted-context.js";

const TEST_AE_ID = "00000000-0000-4000-8000-000000000001";
const TEST_WORKSPACE_ID = "00000000-0000-4000-8000-000000000002";
const TEST_USER_ID = "00000000-0000-4000-8000-000000000003";

const entitySnapshot = {
  accounting_entity_id: TEST_AE_ID,
  accounting_entity_name: "Wave E1 Test Corp",
  legal_entity_id: "00000000-0000-4000-8000-000000000004",
  legal_entity_name: "Wave E1 Test Corp LLC",
  legal_registration_no: "CR-E1-001",
  tax_registration_no: null,
  site_id: null,
  site_code: null,
  site_name: null,
  entity_timezone: "UTC",
};

function createMockTokenVerifier(): TokenVerifier {
  return {
    async verifyBearerToken(token: string) {
      if (token === "valid-owner-token") {
        return {
          firebaseUid: "firebase_user_owner",
          email: "owner@mizancom.com",
          emailVerified: true,
          signInProvider: "password",
        };
      }
      throw new Error("Invalid mock token");
    },
  };
}

function createMockMembershipStore(): MembershipStore {
  return {
    async resolveLiveMembership(firebaseUid: string, accountingEntityId: string) {
      if (firebaseUid === "firebase_user_owner" && accountingEntityId === TEST_AE_ID) {
        return {
          principalId: TEST_USER_ID,
          username: "owner.e1",
          displayName: "Owner E1",
          accountingEntityId: TEST_AE_ID,
          workspaceId: TEST_WORKSPACE_ID,
          roleCode: "owner",
          isActive: true,
          entitySnapshot,
        };
      }
      return null;
    },
  };
}

test("Wave E1 — Axis A: Universal 60-Module Catalog & Crosswalk Integrity", async () => {
  assert.equal(UNIVERSAL_60_MODULE_DEFINITIONS.length, 60, "Must contain exactly 60 modules");

  // Verify Wave Distribution: E1: 2, E2: 17, E3: 16, E4: 17, E5: 8 = 60
  const counts = { E1: 0, E2: 0, E3: 0, E4: 0, E5: 0 };
  for (const m of UNIVERSAL_60_MODULE_DEFINITIONS) {
    counts[m.execution_wave]++;
  }
  assert.deepEqual(counts, { E1: 2, E2: 17, E3: 16, E4: 17, E5: 8 }, "Wave distribution must match 2+17+16+17+8 = 60");
  assert.equal(MODULE_WAVE_DISTRIBUTION.E1, 2);
  assert.equal(MODULE_WAVE_DISTRIBUTION.E2, 17);
  assert.equal(MODULE_WAVE_DISTRIBUTION.E3, 16);
  assert.equal(MODULE_WAVE_DISTRIBUTION.E4, 17);
  assert.equal(MODULE_WAVE_DISTRIBUTION.E5, 8);

  // Check Rentals is module 44 in E4
  const rentals = getCrosswalkByFunctionalId(44);
  assert.ok(rentals, "Module 44 Rentals must exist");
  assert.equal(rentals.execution_wave, "E4");
  assert.equal(rentals.module_code, "M44");

  // Check Thermal 80mm Printing is module 60 in E5
  const thermal = getCrosswalkByFunctionalId(60);
  assert.ok(thermal, "Module 60 Thermal Printing must exist");
  assert.equal(thermal.execution_wave, "E5");
  assert.equal(thermal.module_code, "M60");

  // Check M57 3-way separation: WEB-M57, FUNCTIONAL-57, and device.* bound to M57
  const m57 = getCrosswalkByFunctionalId(57);
  assert.ok(m57, "Module 57 must exist");
  assert.equal(m57.module_code, "M57");
  assert.equal(m57.execution_wave, "E1");

  const legacy57 = getCrosswalkByLegacyCode("M57");
  assert.ok(legacy57);
  assert.equal(legacy57.functional_module_id, 57);

  // Check device.* permission mapping
  const deviceMeta = PERMISSION_CATALOG_METADATA.find((p) => p.resource === "device");
  assert.ok(deviceMeta, "device resource permissions must exist");
  assert.equal(deviceMeta.moduleCode, "M57");

  // Check total permissions is strictly 187 with no #188
  assert.equal(CANONICAL_PERMISSIONS_187.length, 187, "Must strictly have 187 permissions");
  assert.ok(!CANONICAL_PERMISSIONS_187.includes("super.admin" as any), "Super Admin permission #188 does not exist");
});

test("Wave E1 — Axis B: Global Configuration Studio Hierarchy & Zero-Country-Lock", async () => {
  const repo = new InMemoryUniversalFoundationPort();

  // Test Platform scope fallback
  const resolved = await repo.resolveEffectiveConfig(
    TEST_AE_ID,
    TEST_WORKSPACE_ID,
    null,
    "accounting",
    "default_coa_mode"
  );
  assert.equal(resolved.effective_value, "STANDARD");
  assert.equal(resolved.resolved_scope, "PLATFORM");

  // Put Workspace-level config
  await repo.putConfiguration(
    TEST_AE_ID,
    TEST_WORKSPACE_ID,
    {
      scope_type: "WORKSPACE",
      config_namespace: "accounting",
      config_key: "default_coa_mode",
      config_value: "CUSTOM_ENTERPRISE",
      value_type: "string",
    },
    TEST_USER_ID
  );

  // Resolving should now yield WORKSPACE
  const resolvedWorkspace = await repo.resolveEffectiveConfig(
    TEST_AE_ID,
    TEST_WORKSPACE_ID,
    null,
    "accounting",
    "default_coa_mode"
  );
  assert.equal(resolvedWorkspace.effective_value, "CUSTOM_ENTERPRISE");
  assert.equal(resolvedWorkspace.resolved_scope, "WORKSPACE");

  // Put AccountingEntity-level config
  await repo.putConfiguration(
    TEST_AE_ID,
    TEST_WORKSPACE_ID,
    {
      scope_type: "ACCOUNTING_ENTITY",
      config_namespace: "accounting",
      config_key: "default_coa_mode",
      config_value: "IFRS_YEMEN",
      value_type: "string",
    },
    TEST_USER_ID
  );

  // Resolving should now yield ACCOUNTING_ENTITY
  const resolvedAe = await repo.resolveEffectiveConfig(
    TEST_AE_ID,
    TEST_WORKSPACE_ID,
    null,
    "accounting",
    "default_coa_mode"
  );
  assert.equal(resolvedAe.effective_value, "IFRS_YEMEN");
  assert.equal(resolvedAe.resolved_scope, "ACCOUNTING_ENTITY");

  // Tenant Owner trying to write to PLATFORM scope must be rejected
  await assert.rejects(
    async () => {
      await repo.putConfiguration(
        TEST_AE_ID,
        TEST_WORKSPACE_ID,
        {
          scope_type: "PLATFORM",
          config_namespace: "accounting",
          config_key: "default_coa_mode",
          config_value: "HACKED",
          value_type: "string",
        },
        TEST_USER_ID
      );
    },
    (err: any) => err instanceof UniversalFoundationError && err.httpStatus === 403
  );
});

test("Wave E1 — Axis D: Quotas Ledger, Atomic Reservation & Release", async () => {
  const repo = new InMemoryUniversalFoundationPort();

  // Initial status
  const status = await repo.getQuotaStatus(TEST_AE_ID);
  assert.ok(status.resources);
  assert.equal(status.resources.JOURNAL_ENTRY.limit, "100000");

  // Reserve 100 journal entries
  const res = await repo.reserveQuota(
    TEST_AE_ID,
    {
      resource_type: "JOURNAL_ENTRY",
      reserved_amount: "100",
      ttl_seconds: 60,
      idempotency_key: "idem-res-0001",
    },
    TEST_USER_ID
  );
  assert.equal(res.reserved_amount, "100");
  assert.equal(res.status, "ACTIVE");

  // Consume reservation
  const consumeRes = await repo.consumeQuota(
    TEST_AE_ID,
    {
      resource_type: "JOURNAL_ENTRY",
      delta_amount: "100",
      reservation_id: res.id,
      idempotency_key: "idem-cons-0001",
    },
    TEST_USER_ID
  );
  assert.equal(consumeRes.balance_after, "100");

  // Exceeding quota throws 503 QUOTA_EXCEEDED
  await assert.rejects(
    async () => {
      await repo.reserveQuota(
        TEST_AE_ID,
        {
          resource_type: "JOURNAL_ENTRY",
          reserved_amount: "9999999999",
          ttl_seconds: 60,
          idempotency_key: "idem-res-fail-001",
        },
        TEST_USER_ID
      );
    },
    (err: any) => err instanceof UniversalFoundationError && err.httpStatus === 503 && err.errorCode === "QUOTA_EXCEEDED"
  );
});

test("Wave E1 — Axis E: Custom Fields Engine (Type-Safe, Zero Floats, PII)", async () => {
  const repo = new InMemoryUniversalFoundationPort();

  // Create Custom Field
  const field = await repo.createCustomFieldDef(
    TEST_AE_ID,
    {
      target_entity_type: "SALES_INVOICE",
      field_key: "driver_id_card",
      field_label_en: "Driver ID Card",
      field_label_ar: "رقم هوية السائق",
      data_type: "text",
      pii_classification: "RESTRICTED_PII",
      is_required: false,
      enum_options: [],
    },
    TEST_USER_ID
  );
  assert.equal(field.field_key, "driver_id_card");
  assert.equal(field.pii_classification, "RESTRICTED_PII");

  // Set Custom Field Value
  const invoiceTargetId = "00000000-0000-4000-8000-000000000099";
  const valResult = await repo.setCustomFieldValue(TEST_AE_ID, {
    target_entity_id: invoiceTargetId,
    field_key: "driver_id_card",
    value: "1029384756",
  });
  assert.equal(valResult.success, true);

  // Retrieve Custom Field Values
  const values = await repo.getCustomFieldValues(TEST_AE_ID, invoiceTargetId);
  assert.equal(values["driver_id_card"], "1029384756");
});

test("Wave E1 — Axis F: Safe Declarative Rule Engine (AST Sandboxing)", async () => {
  const repo = new InMemoryUniversalFoundationPort();

  // Create a rule: if amount > 500000, trigger ROUTE_APPROVAL
  const rule = await repo.createDeclarativeRule(
    TEST_AE_ID,
    {
      rule_code: "HIGH_VALUE_DISCOUNT_GUARD",
      rule_name_en: "High Value Transaction Audit",
      rule_name_ar: "تدقيق المعاملات عالية القيمة",
      target_event: "ON_INVOICE_SUBMIT",
      ast_expression: {
        op: "GT",
        field: "total_amount_minor",
        value: 500000,
      },
      action_type: "ROUTE_APPROVAL",
      action_payload: { required_role: "FINANCE_MANAGER" },
      is_enabled: true,
    },
    TEST_USER_ID
  );
  assert.equal(rule.rule_code, "HIGH_VALUE_DISCOUNT_GUARD");

  // Evaluate matching: amount = 600000 -> MATCH
  const evalMatch = await repo.evaluateRules(TEST_AE_ID, "ON_INVOICE_SUBMIT", {
    total_amount_minor: 600000,
  });
  assert.equal(evalMatch.length, 1);
  assert.equal(evalMatch[0].matched, true);
  assert.equal(evalMatch[0].action_type, "ROUTE_APPROVAL");

  // Evaluate non-matching: amount = 400000 -> NO MATCH
  const evalNoMatch = await repo.evaluateRules(TEST_AE_ID, "ON_INVOICE_SUBMIT", {
    total_amount_minor: 400000,
  });
  assert.equal(evalNoMatch.length, 1);
  assert.equal(evalNoMatch[0].matched, false);
});

test("Wave E1 — Axis G: Compliance Packs (ZATCA Disabled by default)", async () => {
  const repo = new InMemoryUniversalFoundationPort();

  const packs = await repo.listCompliancePacks();
  assert.ok(packs.length >= 3);
  const zatca = packs.find((p) => p.pack_code === "ZATCA_PHASE_2");
  assert.ok(zatca);
  assert.equal(zatca.country_code, "SA");

  // Subscribe entity to ZATCA
  const sub = await repo.subscribeCompliancePack(
    TEST_AE_ID,
    {
      pack_code: "ZATCA_PHASE_2",
      status: "ACTIVE",
      configuration_data: { compliance_mode: "SIMULATION" },
    },
    TEST_USER_ID
  );
  assert.equal(sub.pack_code, "ZATCA_PHASE_2");
  assert.equal(sub.status, "ACTIVE");

  const activeSubs = await repo.getEntityComplianceSubscriptions(TEST_AE_ID);
  assert.equal(activeSubs.length, 1);
  assert.equal(activeSubs[0].configuration_data["compliance_mode"], "SIMULATION");
});

test("Wave E1 — Axis H: Device Trust Foundation (ECDSA P-256 Self-Enrollment & Challenge)", async () => {
  const repo = new InMemoryUniversalFoundationPort();

  // Generate ECDSA P-256 KeyPair
  const { publicKey, privateKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const spkiBase64 = publicKey.export({ type: "spki", format: "der" }).toString("base64");

  // Enroll Device
  const enrolled = await repo.enrollDevice(
    TEST_AE_ID,
    "firebase_user_owner",
    TEST_USER_ID,
    {
      device_name: "Pixel 9 Pro Tablet (Store Counter 1)",
      platform: "android",
      public_key_spki_base64: spkiBase64,
    }
  );
  assert.equal(enrolled.status, "ACTIVE");
  assert.equal(enrolled.platform, "android");
  assert.ok(enrolled.public_key_fingerprint.length > 10);

  // Issue Challenge
  const challenge = await repo.createDeviceChallenge(enrolled.id);
  assert.ok(challenge.challenge_nonce.length > 20);

  // Sign Challenge + Payload Canonical Hash with private key
  const payloadHash = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
  const signer = createSign("SHA256");
  signer.update(`${challenge.challenge_nonce}:${payloadHash}`);
  const signatureBase64 = signer.sign(privateKey).toString("base64");

  // Verify Signature
  const verifyRes = await repo.verifyDeviceSignature(
    enrolled.id,
    challenge.challenge_nonce,
    signatureBase64,
    payloadHash
  );
  assert.equal(verifyRes.valid, true);

  // Admin Suspension & Revocation
  const suspended = await repo.updateDeviceStatus(TEST_AE_ID, enrolled.id, "SUSPENDED", "Security check");
  assert.equal(suspended.status, "SUSPENDED");

  const revoked = await repo.updateDeviceStatus(TEST_AE_ID, enrolled.id, "REVOKED", "Lost device");
  assert.equal(revoked.status, "REVOKED");
});

test("Wave E1 — HTTP API Integration Routes & Security Enforcement", async () => {
  const tokenVerifier = createMockTokenVerifier();
  const membershipStore = createMockMembershipStore();
  const persistence = createInMemoryPersistencePort();

  const app = createMizanBackendApp({
    tokenVerifier,
    membershipStore,
    persistence,
  });

  // 1. GET Universal Catalog
  const catRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/modules/universal-catalog`, {
    headers: {
      Authorization: "Bearer valid-owner-token",
    },
  });
  assert.equal(catRes.status, 200);
  const catBody: any = await catRes.json();
  assert.equal(catBody.ok, true);
  assert.equal(catBody.data.total_modules, 60);

  // 2. PUT Config PLATFORM forbidden check
  const badConfigRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/config`, {
    method: "PUT",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-key-cfg-0001",
    },
    body: JSON.stringify({
      scope_type: "PLATFORM",
      config_namespace: "accounting",
      config_key: "default_coa_mode",
      config_value: "ATTEMPTED_OVERRIDE",
      value_type: "string",
    }),
  });
  assert.equal(badConfigRes.status, 403, "Writing to PLATFORM scope via tenant API must fail with 403 FORBIDDEN");

  // 3. PUT Config ACCOUNTING_ENTITY success
  const goodConfigRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/config`, {
    method: "PUT",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-key-cfg-0002",
    },
    body: JSON.stringify({
      scope_type: "ACCOUNTING_ENTITY",
      config_namespace: "pos",
      config_key: "receipt_header_title",
      config_value: "MIZANCOM Main Store",
      value_type: "string",
    }),
  });
  assert.equal(goodConfigRes.status, 200);
});
