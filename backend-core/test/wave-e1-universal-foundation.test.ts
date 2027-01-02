import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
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
import {
  CANONICAL_PERMISSIONS,
  CORE_PERMISSIONS,
  CANONICAL_PERMISSION_SET,
  PERMISSION_CATALOG_METADATA,
} from "../src/security/permissions.js";
import { createMizanBackendApp } from "../src/http/app.js";
import { createInMemoryPersistencePort } from "../src/db/persistence-port.js";
import type { MembershipStore, TokenVerifier } from "../src/security/trusted-context.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TEST_AE_ID = "00000000-0000-4000-8000-000000000001";
const TEST_AE_B_ID = "00000000-0000-4000-8000-000000000011";
const TEST_WORKSPACE_ID = "00000000-0000-4000-8000-000000000002";
const TEST_WORKSPACE_B_ID = "00000000-0000-4000-8000-000000000012";
const TEST_USER_OWNER_ID = "00000000-0000-4000-8000-000000000003";
const TEST_USER_OPERATOR_ID = "00000000-0000-4000-8000-000000000004";
const TEST_USER_VIEWER_ID = "00000000-0000-4000-8000-000000000005";
const TEST_USER_OWNER_B_ID = "00000000-0000-4000-8000-000000000006";

const entitySnapshotA = {
  accounting_entity_id: TEST_AE_ID,
  accounting_entity_name: "Wave E1 Test Corp",
  legal_entity_id: "00000000-0000-4000-8000-000000000094",
  legal_entity_name: "Wave E1 Test Corp LLC",
  legal_registration_no: "CR-E1-001",
  tax_registration_no: null,
  site_id: null,
  site_code: null,
  site_name: null,
  entity_timezone: "UTC",
};

const entitySnapshotB = {
  accounting_entity_id: TEST_AE_B_ID,
  accounting_entity_name: "Tenant B Corp",
  legal_entity_id: "00000000-0000-4000-8000-000000000095",
  legal_entity_name: "Tenant B Corp LLC",
  legal_registration_no: "CR-E1-002",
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
      if (token === "valid-operator-token") {
        return {
          firebaseUid: "firebase_user_operator",
          email: "operator@mizancom.com",
          emailVerified: true,
          signInProvider: "password",
        };
      }
      if (token === "valid-viewer-token") {
        return {
          firebaseUid: "firebase_user_viewer",
          email: "viewer@mizancom.com",
          emailVerified: true,
          signInProvider: "password",
        };
      }
      if (token === "valid-owner-b-token") {
        return {
          firebaseUid: "firebase_user_owner_b",
          email: "owner.b@mizancom.com",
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
          principalId: TEST_USER_OWNER_ID,
          username: "owner.e1",
          displayName: "Owner E1",
          accountingEntityId: TEST_AE_ID,
          workspaceId: TEST_WORKSPACE_ID,
          roleCode: "owner",
          isActive: true,
          entitySnapshot: entitySnapshotA,
        };
      }
      if (firebaseUid === "firebase_user_operator" && accountingEntityId === TEST_AE_ID) {
        return {
          principalId: TEST_USER_OPERATOR_ID,
          username: "operator.e1",
          displayName: "Operator E1",
          accountingEntityId: TEST_AE_ID,
          workspaceId: TEST_WORKSPACE_ID,
          roleCode: "operator",
          isActive: true,
          entitySnapshot: entitySnapshotA,
        };
      }
      if (firebaseUid === "firebase_user_viewer" && accountingEntityId === TEST_AE_ID) {
        return {
          principalId: TEST_USER_VIEWER_ID,
          username: "viewer.e1",
          displayName: "Viewer E1",
          accountingEntityId: TEST_AE_ID,
          workspaceId: TEST_WORKSPACE_ID,
          roleCode: "viewer",
          isActive: true,
          entitySnapshot: entitySnapshotA,
        };
      }
      if (firebaseUid === "firebase_user_owner_b" && accountingEntityId === TEST_AE_B_ID) {
        return {
          principalId: TEST_USER_OWNER_B_ID,
          username: "owner.b",
          displayName: "Owner B",
          accountingEntityId: TEST_AE_B_ID,
          workspaceId: TEST_WORKSPACE_B_ID,
          roleCode: "owner",
          isActive: true,
          entitySnapshot: entitySnapshotB,
        };
      }
      return null;
    },
    async resolveActivePrincipal(firebaseUid: string) {
      const map: Record<string, { principalId: string; username: string; displayName: string; isActive: boolean }> = {
        firebase_user_owner: {
          principalId: TEST_USER_OWNER_ID,
          username: "owner.e1",
          displayName: "Owner E1",
          isActive: true,
        },
        firebase_user_operator: {
          principalId: TEST_USER_OPERATOR_ID,
          username: "operator.e1",
          displayName: "Operator E1",
          isActive: true,
        },
        firebase_user_viewer: {
          principalId: TEST_USER_VIEWER_ID,
          username: "viewer.e1",
          displayName: "Viewer E1",
          isActive: true,
        },
        firebase_user_owner_b: {
          principalId: TEST_USER_OWNER_B_ID,
          username: "owner.b",
          displayName: "Owner B",
          isActive: true,
        },
      };
      return map[firebaseUid] ?? null;
    },
  };
}

test("Wave E1 — Axis A: Universal 60-Module Catalog, SQL 0022 Semantic Parity & Crosswalk Integrity", async () => {
  assert.equal(UNIVERSAL_60_MODULE_DEFINITIONS.length, 60, "Must contain exactly 60 modules");

  // Verify Wave Distribution: E1: 2, E2: 17, E3: 16, E4: 17, E5: 8 = 60
  const counts = { E1: 0, E2: 0, E3: 0, E4: 0, E5: 0 };
  for (const m of UNIVERSAL_60_MODULE_DEFINITIONS) {
    counts[m.execution_wave]++;
    assert.ok(
      CANONICAL_PERMISSION_SET.has(m.required_read_permission),
      `Module ${m.module_code} permission '${m.required_read_permission}' must be in CANONICAL_PERMISSION_SET`
    );
  }
  assert.deepEqual(counts, { E1: 2, E2: 17, E3: 16, E4: 17, E5: 8 }, "Wave distribution must match 2+17+16+17+8 = 60");
  assert.equal(MODULE_WAVE_DISTRIBUTION.E1, 2);
  assert.equal(MODULE_WAVE_DISTRIBUTION.E2, 17);
  assert.equal(MODULE_WAVE_DISTRIBUTION.E3, 16);
  assert.equal(MODULE_WAVE_DISTRIBUTION.E4, 17);
  assert.equal(MODULE_WAVE_DISTRIBUTION.E5, 8);

  // Check E1 = [M48, M55]
  const m48 = getCrosswalkByFunctionalId(48);
  assert.ok(m48 && m48.execution_wave === "E1" && m48.module_code === "M48");
  const m55 = getCrosswalkByFunctionalId(55);
  assert.ok(m55 && m55.execution_wave === "E1" && m55.module_code === "M55");

  // Check Rentals is module 44 in E4
  const rentals = getCrosswalkByFunctionalId(44);
  assert.ok(rentals, "Module 44 Rentals must exist");
  assert.equal(rentals.execution_wave, "E4");
  assert.equal(rentals.module_code, "M44");

  // Check M59 A4 Printing restored in E5
  const m59 = getCrosswalkByFunctionalId(59);
  assert.ok(m59, "Module 59 A4 Printing must exist");
  assert.equal(m59.module_code, "M59");
  assert.equal(m59.name_en, "A4 Printing & Stationery Layouts");
  assert.equal(m59.execution_wave, "E5");
  assert.equal(m59.canonical_path, "/printing/a4");
  assert.equal(m59.required_read_permission, "print_layout.read");
  assert.deepEqual(m59.dependencies, ["M58"]);
  assert.equal(m59.is_implemented, false);

  // Check Thermal 80mm Printing is module 60 in E5
  const thermal = getCrosswalkByFunctionalId(60);
  assert.ok(thermal, "Module 60 Thermal Printing must exist");
  assert.equal(thermal.execution_wave, "E5");
  assert.equal(thermal.module_code, "M60");

  // Check M57 3-way separation: WEB-M57, FUNCTIONAL-57 (E5), and device.* bound to M57
  const m57 = getCrosswalkByFunctionalId(57);
  assert.ok(m57, "Module 57 must exist");
  assert.equal(m57.module_code, "M57");
  assert.equal(m57.execution_wave, "E5");

  const legacy57 = getCrosswalkByLegacyCode("M57");
  assert.ok(legacy57);
  assert.equal(legacy57.functional_module_id, 57);

  // Check device.* permission mapping
  const deviceMeta = PERMISSION_CATALOG_METADATA.find((p) => p.resource === "device");
  assert.ok(deviceMeta, "device resource permissions must exist");
  assert.equal(deviceMeta.moduleCode, "M57");

  // Check total permissions is exactly 257 (254 Core + 3 Media/Identity) with no #258
  assert.equal(CANONICAL_PERMISSIONS.length, 257, "Must strictly have 257 permissions");
  assert.equal(CORE_PERMISSIONS.length, 254, "Must strictly have 254 core permissions");
  assert.ok(!CANONICAL_PERMISSIONS.includes("super.admin" as any), "Super Admin permission #258 does not exist");

  // Parse SQL 0023 universal_modules_registry tuples and assert exact 1:1 semantic parity with TS definitions
  const sql0022 = readFileSync(
    resolve(__dirname, "../src/db/migrations/0022_e1_universal_foundation.sql"),
    "utf8"
  );
  const sql0023 = readFileSync(
    resolve(__dirname, "../src/db/migrations/0023_e1_registry_sync_and_e2_completion.sql"),
    "utf8"
  );
  const sql0029 = readFileSync(
    resolve(__dirname, "../src/db/migrations/0029_e4_e5_rbac_catalog_expansion.sql"),
    "utf8"
  );
  const sql0041 = readFileSync(
    resolve(__dirname, "../src/db/migrations/0041_e4_m50_approval_workflows_hardening.sql"),
    "utf8"
  );
  const tupleRegex =
    /^\s*\((\d+),\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*'(\[[^\]]*\])'::jsonb,\s*(true|false)\)[,;]?$/gm;
  const sqlModules: {
    id: number;
    code: string;
    nameEn: string;
    nameAr: string;
    wave: string;
    releaseTarget: string;
    canonicalPath: string;
    perm: string;
    deps: string[];
    implemented: boolean;
  }[] = [];
  for (const match of sql0023.matchAll(tupleRegex)) {
    sqlModules.push({
      id: Number.parseInt(match[1]!, 10),
      code: match[2]!,
      nameEn: match[3]!,
      nameAr: match[4]!,
      wave: match[5]!,
      releaseTarget: match[6]!,
      canonicalPath: match[7]!,
      perm: match[8]!,
      deps: JSON.parse(match[9]!) as string[],
      implemented: match[10] === "true",
    });
  }
  assert.equal(sqlModules.length, 60, "0023 SQL seed must contain exact 60 module tuples");

  // Migration 0023 is immutable historical truth; Migration 0029 is the forward-only overlay.
  const post0029PermissionOverrides = new Map<string, { legacy: string; current: string }>([
    ["M38", { legacy: "expense_claim.read", current: "payroll_run.read" }],
    ["M40", { legacy: "entity.read", current: "project.read" }],
    ["M41", { legacy: "entity.read", current: "work_order.read" }],
    ["M42", { legacy: "item.read", current: "bom.read" }],
    ["M43", { legacy: "item.read", current: "production_order.read" }],
    ["M44", { legacy: "entity.read", current: "booking.read" }],
    ["M46", { legacy: "party_identity.read", current: "crm_lead.read" }],
    ["M50", { legacy: "approval.read", current: "approval_workflow.read" }],
    ["M53", { legacy: "report.financial.read", current: "custom_report.read" }],
    ["M54", { legacy: "tax_policy.read", current: "e_invoice.read" }],
    ["M59", { legacy: "export.pdf", current: "print_layout.read" }],
    ["M60", { legacy: "entity.read", current: "printer_profile.read" }],
  ]);
  assert.equal(post0029PermissionOverrides.size, 12, "0029 must explicitly overlay exactly 12 module permissions");
  for (const [moduleCode, override] of post0029PermissionOverrides) {
    assert.ok(
      sql0029.includes(`WHEN '${moduleCode}' THEN '${override.current}'`),
      `0029 must explicitly update ${moduleCode} to ${override.current}`
    );
  }
  assert.ok(
    sql0029.includes("WHERE module_code IN ('M38','M40','M41','M42','M43','M44','M46','M50','M53','M54','M59','M60')"),
    "0029 must target exactly the 12 expected read-permission mappings"
  );

  const m48LabelOverride = {
    legacy: { nameEn: "Roles & 187 Permissions", nameAr: "الأدوار والصلاحيات (187)" },
    current: { nameEn: "Roles & Permissions", nameAr: "الأدوار والصلاحيات" },
  } as const;
  assert.ok(
    sql0029.includes("SET name_en = 'Roles & Permissions',\n      name_ar = 'الأدوار والصلاحيات'"),
    "0029 must explicitly rename M48 to the current permission-neutral label"
  );
  assert.ok(
    sql0029.includes("AND name_en = 'Roles & 187 Permissions'\n    AND name_ar = 'الأدوار والصلاحيات (187)'"),
    "0029 must guard the exact historical M48 label before updating it"
  );

  const closedPost0023 = new Set(["M07", "M08", "M09", "M11", "M13", "M14", "M35", "M36", "M37", "M38", "M39", "M40", "M41", "M42", "M43", "M44", "M46", "M47", "M49", "M56"]);
  const implementedBy0041 = new Set(["M50"]);
  assert.ok(sql0041.includes("UPDATE public.universal_modules_registry"), "0041 must forward-overlay M50 implementation state");
  for (const sqlMod of sqlModules) {
    const tsMod = getCrosswalkByFunctionalId(sqlMod.id);
    assert.ok(tsMod, `Missing TS definition for SQL module ${sqlMod.id}`);
    assert.equal(sqlMod.code, tsMod.module_code);
    if (sqlMod.code === "M48") {
      assert.equal(sqlMod.nameEn, m48LabelOverride.legacy.nameEn, "0023 must retain the historical M48 English label");
      assert.equal(sqlMod.nameAr, m48LabelOverride.legacy.nameAr, "0023 must retain the historical M48 Arabic label");
      assert.equal(tsMod.name_en, m48LabelOverride.current.nameEn, "M48 TypeScript label must reflect the 0029 forward overlay");
      assert.equal(tsMod.name_ar, m48LabelOverride.current.nameAr, "M48 TypeScript Arabic label must reflect the 0029 forward overlay");
    } else {
      assert.equal(sqlMod.nameEn, tsMod.name_en);
      assert.equal(sqlMod.nameAr, tsMod.name_ar);
    }
    assert.equal(sqlMod.wave, tsMod.execution_wave, `Wave mismatch for ${sqlMod.code}`);
    assert.equal(sqlMod.releaseTarget, tsMod.release_target);
    assert.equal(sqlMod.canonicalPath, tsMod.canonical_path);

    const permissionOverride = post0029PermissionOverrides.get(sqlMod.code);
    if (permissionOverride) {
      assert.equal(
        sqlMod.perm,
        permissionOverride.legacy,
        `0023 historical permission for ${sqlMod.code} must remain unchanged`
      );
      assert.equal(
        tsMod.required_read_permission,
        permissionOverride.current,
        `Current ${sqlMod.code} permission must reflect the 0029 forward overlay`
      );
    } else {
      assert.equal(sqlMod.perm, tsMod.required_read_permission);
    }

    if (sqlMod.code === "M41") {
      assert.deepEqual(sqlMod.deps, ["M32"]);
      assert.deepEqual(tsMod.dependencies, ["M32", "M37"]);
    } else if (sqlMod.code === "M40") {
      assert.deepEqual(sqlMod.deps, ["M35"]);
      assert.deepEqual(tsMod.dependencies, ["M35", "M37"]);
    } else {
      assert.deepEqual(sqlMod.deps, tsMod.dependencies);
    }
    if (closedPost0023.has(tsMod.module_code)) {
      assert.equal(tsMod.is_implemented, true, `Post-0023 closed module ${tsMod.module_code} must be is_implemented=true`);
    } else if (implementedBy0041.has(tsMod.module_code)) {
      assert.equal(sqlMod.implemented, false, `0023 historical seed for ${tsMod.module_code} must remain unchanged`);
      assert.equal(tsMod.is_implemented, true, `0041 forward overlay for ${tsMod.module_code} must be is_implemented=true`);
    } else {
      assert.equal(sqlMod.implemented, tsMod.is_implemented, `Unexpected is_implemented drift for ${tsMod.module_code}`);
    }
  }

  // Static hardening checks on 0022 and createPgPersistencePort
  const challengePolicySection = sql0022.slice(sql0022.indexOf("CREATE TABLE IF NOT EXISTS public.device_auth_challenges"));
  assert.equal(
    /WITH\s+CHECK\s*\(\s*true\s*\)/i.test(challengePolicySection),
    false,
    "0022 device_auth_challenges RLS policy must NEVER use WITH CHECK (true)"
  );
  const pgRepoSrc = readFileSync(resolve(__dirname, "../src/db/pg-repository.ts"), "utf8");
  assert.equal(
    pgRepoSrc.includes("InMemoryUniversalFoundationPort"),
    false,
    "pg-repository.ts must NEVER wire InMemoryUniversalFoundationPort into createPgPersistencePort"
  );
});

test("Wave E1 — Axis B: Global Configuration Studio Hierarchy & Zero-Country-Lock", async () => {
  const repo = new InMemoryUniversalFoundationPort();

  const resolved = await repo.resolveEffectiveConfig(
    TEST_AE_ID,
    TEST_WORKSPACE_ID,
    null,
    "accounting",
    "default_coa_mode"
  );
  assert.equal(resolved.effective_value, "STANDARD");
  assert.equal(resolved.resolved_scope, "PLATFORM");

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
    TEST_USER_OWNER_ID
  );

  const resolvedWorkspace = await repo.resolveEffectiveConfig(
    TEST_AE_ID,
    TEST_WORKSPACE_ID,
    null,
    "accounting",
    "default_coa_mode"
  );
  assert.equal(resolvedWorkspace.effective_value, "CUSTOM_ENTERPRISE");
  assert.equal(resolvedWorkspace.resolved_scope, "WORKSPACE");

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
    TEST_USER_OWNER_ID
  );

  const resolvedAe = await repo.resolveEffectiveConfig(
    TEST_AE_ID,
    TEST_WORKSPACE_ID,
    null,
    "accounting",
    "default_coa_mode"
  );
  assert.equal(resolvedAe.effective_value, "IFRS_YEMEN");
  assert.equal(resolvedAe.resolved_scope, "ACCOUNTING_ENTITY");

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
        TEST_USER_OWNER_ID
      );
    },
    (err: any) => err instanceof UniversalFoundationError && err.httpStatus === 403
  );
});

test("Wave E1 — Axis D: Quotas Ledger, Atomic Reservation & Release", async () => {
  const repo = new InMemoryUniversalFoundationPort();

  const status = await repo.getQuotaStatus(TEST_AE_ID);
  assert.ok(status.resources);
  assert.equal(status.resources.JOURNAL_ENTRY.limit, "100000");

  const res = await repo.reserveQuota(
    TEST_AE_ID,
    {
      resource_type: "JOURNAL_ENTRY",
      reserved_amount: "100",
      ttl_seconds: 60,
    },
    "idem-rsv-direct-1",
    TEST_USER_OWNER_ID
  );
  assert.equal(res.reserved_amount, "100");
  assert.equal(res.status, "ACTIVE");

  const consumeRes = await repo.consumeQuota(
    TEST_AE_ID,
    {
      resource_type: "JOURNAL_ENTRY",
      delta_amount: "100",
      reservation_id: res.id,
    },
    "idem-con-direct-1",
    TEST_USER_OWNER_ID
  );
  assert.equal(consumeRes.balance_after, "100");

  await assert.rejects(
    async () => {
      await repo.reserveQuota(
        TEST_AE_ID,
        {
          resource_type: "JOURNAL_ENTRY",
          reserved_amount: "9999999999",
          ttl_seconds: 60,
        },
        "idem-rsv-direct-2",
        TEST_USER_OWNER_ID
      );
    },
    (err: any) => err instanceof UniversalFoundationError && err.httpStatus === 503 && err.errorCode === "QUOTA_EXCEEDED"
  );
});

test("Wave E1 — Axis E, F, G: Custom Fields, Declarative Rules (incl. stringified integer), Compliance Packs", async () => {
  const repo = new InMemoryUniversalFoundationPort();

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
    TEST_USER_OWNER_ID
  );
  assert.equal(field.field_key, "driver_id_card");

  const invoiceTargetId = "00000000-0000-4000-8000-000000000099";
  await repo.setCustomFieldValue(TEST_AE_ID, {
    target_entity_id: invoiceTargetId,
    field_key: "driver_id_card",
    value: "1029384756",
  });
  assert.equal((await repo.getCustomFieldValues(TEST_AE_ID, invoiceTargetId, true))["driver_id_card"], "1029384756");
  assert.equal((await repo.getCustomFieldValues(TEST_AE_ID, invoiceTargetId, false))["driver_id_card"], "***REDACTED***");

  const rule = await repo.createDeclarativeRule(
    TEST_AE_ID,
    {
      rule_code: "HIGH_VALUE_DISCOUNT_GUARD",
      rule_name_en: "High Value Transaction Audit",
      rule_name_ar: "تدقيق المعاملات عالية القيمة",
      target_event: "ON_INVOICE_SUBMIT",
      ast_expression: { op: "GT", field: "total_amount_minor", value: 500000 },
      action_type: "ROUTE_APPROVAL",
      action_payload: { required_role: "FINANCE_MANAGER" },
      is_enabled: true,
    },
    TEST_USER_OWNER_ID
  );
  assert.equal(rule.rule_code, "HIGH_VALUE_DISCOUNT_GUARD");

  const evalMatchStr = await repo.evaluateRules(TEST_AE_ID, "ON_INVOICE_SUBMIT", {
    total_amount_minor: "600000",
  });
  assert.equal(evalMatchStr[0]?.matched, true);

  const evalNoMatch = await repo.evaluateRules(TEST_AE_ID, "ON_INVOICE_SUBMIT", {
    total_amount_minor: "400000",
  });
  assert.equal(evalNoMatch[0]?.matched, false);

  const packs = await repo.listCompliancePacks();
  const zatca = packs.find((p) => p.pack_code === "ZATCA_PHASE_2");
  assert.ok(zatca && zatca.default_enabled === false);

  const sub = await repo.subscribeCompliancePack(
    TEST_AE_ID,
    { pack_code: "ZATCA_PHASE_2", status: "ACTIVE", configuration_data: { compliance_mode: "SIMULATION" } },
    TEST_USER_OWNER_ID
  );
  assert.equal(sub.status, "ACTIVE");
});

test("Wave E1 — HTTP API Integration Routes, 4-Axis Flags, PII Redaction, Quotas & Device Trust Hardening", async () => {
  const tokenVerifier = createMockTokenVerifier();
  const membershipStore = createMockMembershipStore();
  const persistence = createInMemoryPersistencePort();

  const app = createMizanBackendApp({
    tokenVerifier,
    membershipStore,
    persistence,
  });

  // M55 audit export must fail closed when the adapter cannot durably append the export event.
  const auditExportUnavailableRes = await app.request(
    `/api/v1/entities/${TEST_AE_ID}/audit-events/export-csv`,
    {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-owner-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ row_count: 1, action_filter: "quota.reserve" }),
    }
  );
  assert.equal(auditExportUnavailableRes.status, 503);
  const auditExportUnavailableBody: any = await auditExportUnavailableRes.json();
  assert.equal(auditExportUnavailableBody.error.code, "DEPENDENCY_UNAVAILABLE");

  // 1. Axis A: 6 independent booleans (implemented, enabled, entitled, authorized, released, quota_available)
  const catOwnerRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/modules/universal-catalog`, {
    headers: { Authorization: "Bearer valid-owner-token" },
  });
  assert.equal(catOwnerRes.status, 200);
  const catOwnerBody: any = await catOwnerRes.json();
  assert.equal(catOwnerBody.data.total_modules, 60);
  assert.deepEqual(catOwnerBody.data.wave_counts, { E1: 2, E2: 17, E3: 16, E4: 17, E5: 8 });
  const m10Owner = catOwnerBody.data.modules.find((m: any) => m.module_code === "M10");
  assert.deepEqual(
    {
      implemented: m10Owner.implemented,
      enabled: m10Owner.enabled,
      entitled: m10Owner.entitled,
      authorized: m10Owner.authorized,
      released: m10Owner.released,
      quota_available: m10Owner.quota_available,
    },
    { implemented: true, enabled: true, entitled: true, authorized: true, released: true, quota_available: true }
  );

  // Toggle enabled ONLY via PUT /config (entitled & released stay true!)
  const disableCfgRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/config`, {
    method: "PUT",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-cfg-m10-off",
    },
    body: JSON.stringify({
      scope_type: "ACCOUNTING_ENTITY",
      config_namespace: "modules",
      config_key: "m10.enabled",
      config_value: false,
      value_type: "boolean",
    }),
  });
  assert.equal(disableCfgRes.status, 200);

  // W0-A: release flags are platform-owned; the tenant write must be rejected
  const disableRelRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/config`, {
    method: "PUT",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-cfg-m01-rel-off",
    },
    body: JSON.stringify({
      scope_type: "ACCOUNTING_ENTITY",
      config_namespace: "modules",
      config_key: "m01.released",
      config_value: false,
      value_type: "boolean",
    }),
  });
  assert.equal(disableRelRes.status, 403);

  // W0-A: entitlements are platform-owned; the tenant write must be rejected
  const entM44Res = await app.request(`/api/v1/entities/${TEST_AE_ID}/modules/M44/entitlement`, {
    method: "PUT",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-ent-m44-off",
    },
    body: JSON.stringify({ status: "DISABLED", notes: "Not subscribed" }),
  });
  assert.equal(entM44Res.status, 403);

  const cfgAfterReject = await app.request(`/api/v1/entities/${TEST_AE_ID}/config`, {
    headers: { Authorization: "Bearer valid-owner-token" },
  });
  assert.equal(cfgAfterReject.status, 200);
  const cfgKeys = ((await cfgAfterReject.json()) as any).data.map((c: any) => c.config_key);
  assert.ok(!cfgKeys.includes("m01.released"), "rejected release flag must not be stored");
  assert.ok(cfgKeys.includes("m10.enabled"), "legitimate tenant setting must persist");

  const catAfterRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/modules/universal-catalog`, {
    headers: { Authorization: "Bearer valid-viewer-token" },
  });
  assert.equal(catAfterRes.status, 200);
  const catAfterBody: any = await catAfterRes.json();
  const m01After = catAfterBody.data.modules.find((m: any) => m.module_code === "M01");
  const m10After = catAfterBody.data.modules.find((m: any) => m.module_code === "M10");
  const m44After = catAfterBody.data.modules.find((m: any) => m.module_code === "M44");
  const m48Viewer = catAfterBody.data.modules.find((m: any) => m.module_code === "M48");
  const m55Viewer = catAfterBody.data.modules.find((m: any) => m.module_code === "M55");
  assert.equal(m01After.released, true);
  assert.equal(m01After.enabled, true);
  assert.equal(m10After.enabled, false);
  assert.equal(m10After.entitled, true);
  assert.equal(m10After.released, true);
  assert.equal(m10After.quota_available, true);
  assert.equal(m44After.enabled, true);
  assert.equal(m44After.entitled, true);
  assert.equal(m44After.implemented, true);
  assert.equal(m44After.released, true);
  assert.equal(m48Viewer.authorized, true, "Viewer holds role.read on M48");
  assert.equal(m55Viewer.authorized, false, "Viewer lacks audit_event.read on M55");

  // 2. Axis B: PLATFORM 403, secret masking on GET /config, cross-tenant 403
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
  assert.equal(badConfigRes.status, 403);

  const secretSaveRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/config`, {
    method: "PUT",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-key-cfg-secret",
    },
    body: JSON.stringify({
      scope_type: "ACCOUNTING_ENTITY",
      config_namespace: "webhooks",
      config_key: "hmac_signing_key",
      config_value: "super-secret-value-123",
      value_type: "string",
      is_secret: true,
    }),
  });
  assert.equal(secretSaveRes.status, 200);

  const listCfgRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/config`, {
    headers: { Authorization: "Bearer valid-owner-token" },
  });
  assert.equal(listCfgRes.status, 200);
  const listCfgBody: any = await listCfgRes.json();
  const secretEntry = listCfgBody.data.find((e: any) => e.config_key === "hmac_signing_key");
  assert.equal(secretEntry?.config_value, "***MASKED***");

  const crossTenantRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/config`, {
    headers: { Authorization: "Bearer valid-owner-b-token" },
  });
  assert.equal(crossTenantRes.status, 404);
  assert.equal(((await crossTenantRes.json()) as any).error.code, "NOT_FOUND_OR_FORBIDDEN");

  // 3. Axis D: Atomic quota reserve / consume / release / 503 QUOTA_EXCEEDED / 409 CONFLICT
  const rsvRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/quotas/reserve`, {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-http-rsv-001",
    },
    body: JSON.stringify({
      resource_type: "JOURNAL_ENTRY",
      reserved_amount: "25",
      ttl_seconds: 120,
    }),
  });
  assert.equal(rsvRes.status, 201);
  const rsvData: any = await rsvRes.json();

  // Conflict when reusing same idempotency_key with different reserved_amount
  const rsvConflictRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/quotas/reserve`, {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-http-rsv-001",
    },
    body: JSON.stringify({
      resource_type: "JOURNAL_ENTRY",
      reserved_amount: "99",
      ttl_seconds: 120,
    }),
  });
  assert.equal(rsvConflictRes.status, 409);

  const relRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/quotas/release/${rsvData.data.id}`, {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-http-rel-001",
    },
    body: JSON.stringify({}),
  });
  assert.equal(relRes.status, 200);

  const exceedRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/quotas/reserve`, {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-http-rsv-exceed",
    },
    body: JSON.stringify({
      resource_type: "JOURNAL_ENTRY",
      reserved_amount: "9999999999",
      ttl_seconds: 60,
    }),
  });
  assert.equal(exceedRes.status, 503);
  const exceedBody: any = await exceedRes.json();
  assert.equal(exceedBody.error.code, "QUOTA_EXCEEDED");

  // 4. Axis E: Custom Fields viewer 403 block, operator write, PII redaction vs owner view
  const cfDefRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/custom-fields/definitions`, {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-cf-def-001",
    },
    body: JSON.stringify({
      target_entity_type: "SALES_INVOICE",
      field_key: "national_id_number",
      field_label_en: "National ID",
      field_label_ar: "رقم الهوية الوطنية",
      data_type: "text",
      pii_classification: "RESTRICTED_PII",
      is_required: false,
      enum_options: [],
    }),
  });
  assert.equal(cfDefRes.status, 201);

  const targetId = "00000000-0000-4000-8000-000000000777";
  const viewerWriteCfRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/custom-fields/values`, {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-viewer-token",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      target_entity_id: targetId,
      field_key: "national_id_number",
      value: "9988776655",
    }),
  });
  assert.equal(viewerWriteCfRes.status, 403);

  const opWriteCfRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/custom-fields/values`, {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-operator-token",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      target_entity_id: targetId,
      field_key: "national_id_number",
      value: "9988776655",
    }),
  });
  assert.equal(opWriteCfRes.status, 200);

  const opReadCfRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/custom-fields/values/${targetId}`, {
    headers: { Authorization: "Bearer valid-operator-token" },
  });
  assert.equal(opReadCfRes.status, 200);
  assert.equal(((await opReadCfRes.json()) as any).data.national_id_number, "***REDACTED***");

  const ownerReadCfRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/custom-fields/values/${targetId}`, {
    headers: { Authorization: "Bearer valid-owner-token" },
  });
  assert.equal(ownerReadCfRes.status, 200);
  assert.equal(((await ownerReadCfRes.json()) as any).data.national_id_number, "9988776655");

  // 5. Axis H: Device Trust Enrollment Hardening & Authenticated Challenge / Verify / Replay / Admin Revoke
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const spkiBase64 = publicKey.export({ type: "spki", format: "der" }).toString("base64");

  // Spoofed user_uid rejected with 403
  const spoofEnrollRes = await app.request("/api/v1/profile/devices/enroll", {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-dev-spoof",
    },
    body: JSON.stringify({
      accounting_entity_id: TEST_AE_ID,
      user_uid: "someone_else",
      device_name: "Spoof Tablet",
      platform: "android",
      public_key_spki_base64: spkiBase64,
    }),
  });
  assert.equal(spoofEnrollRes.status, 403);

  // Missing accounting_entity_id rejected with 422
  const missingAeEnrollRes = await app.request("/api/v1/profile/devices/enroll", {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-dev-missing-ae",
    },
    body: JSON.stringify({
      device_name: "No AE Tablet",
      platform: "android",
      public_key_spki_base64: spkiBase64,
    }),
  });
  assert.equal(missingAeEnrollRes.status, 422);

  // Unauthorized AE rejected with 404 NOT_FOUND_OR_FORBIDDEN (anti-enumeration)
  const unauthAeEnrollRes = await app.request("/api/v1/profile/devices/enroll", {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-owner-b-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-dev-unauth-ae",
    },
    body: JSON.stringify({
      accounting_entity_id: TEST_AE_ID,
      device_name: "Foreign Tenant Tablet",
      platform: "android",
      public_key_spki_base64: spkiBase64,
    }),
  });
  assert.equal(unauthAeEnrollRes.status, 404);
  assert.equal(((await unauthAeEnrollRes.json()) as any).error.code, "NOT_FOUND_OR_FORBIDDEN");

  // Viewer rejected with 403
  const viewerEnrollRes = await app.request("/api/v1/profile/devices/enroll", {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-viewer-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-dev-viewer",
    },
    body: JSON.stringify({
      accounting_entity_id: TEST_AE_ID,
      device_name: "Viewer Tablet",
      platform: "web",
      public_key_spki_base64: spkiBase64,
    }),
  });
  assert.equal(viewerEnrollRes.status, 403);

  // Invalid SPKI key rejected with 422
  const invalidKeyEnrollRes = await app.request("/api/v1/profile/devices/enroll", {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-dev-bad-spki",
    },
    body: JSON.stringify({
      accounting_entity_id: TEST_AE_ID,
      device_name: "Invalid Key Device",
      platform: "android",
      public_key_spki_base64: "A".repeat(80),
    }),
  });
  assert.equal(invalidKeyEnrollRes.status, 422);

  // Operator lacks device.register -> 403
  const operatorEnrollRes = await app.request("/api/v1/profile/devices/enroll", {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-operator-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-dev-operator",
    },
    body: JSON.stringify({
      accounting_entity_id: TEST_AE_ID,
      device_name: "Operator Tablet",
      platform: "android",
      public_key_spki_base64: spkiBase64,
    }),
  });
  assert.equal(operatorEnrollRes.status, 403);

  // Valid owner enrollment succeeds (201)
  const validEnrollRes = await app.request("/api/v1/profile/devices/enroll", {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-dev-valid-owner",
    },
    body: JSON.stringify({
      accounting_entity_id: TEST_AE_ID,
      device_name: "Counter POS Tablet 1",
      platform: "android",
      public_key_spki_base64: spkiBase64,
    }),
  });
  assert.equal(validEnrollRes.status, 201);
  const enrolledDevice: any = ((await validEnrollRes.json()) as any).data;

  // Unauthenticated challenge fails with 401
  const unauthChallengeRes = await app.request("/api/v1/devices/challenge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ device_id: enrolledDevice.id, client_timestamp: new Date().toISOString() }),
  });
  assert.equal(unauthChallengeRes.status, 401);

  // Cross-user challenge fails with 403
  const crossUserChallengeRes = await app.request("/api/v1/devices/challenge", {
    method: "POST",
    headers: { Authorization: "Bearer valid-operator-token", "Content-Type": "application/json" },
    body: JSON.stringify({ device_id: enrolledDevice.id, client_timestamp: new Date().toISOString() }),
  });
  assert.equal(crossUserChallengeRes.status, 403);

  // Valid owner challenge succeeds (200)
  const challengeRes = await app.request("/api/v1/devices/challenge", {
    method: "POST",
    headers: { Authorization: "Bearer valid-owner-token", "Content-Type": "application/json" },
    body: JSON.stringify({ device_id: enrolledDevice.id, client_timestamp: new Date().toISOString() }),
  });
  assert.equal(challengeRes.status, 200);
  const challengeData: any = ((await challengeRes.json()) as any).data;

  const payloadHash = "b1c2d3e4f5061728394a5b6c7d8e9f00112233445566778899aabbccddeeff00";
  const signer = createSign("SHA256");
  signer.update(`${challengeData.challenge_nonce}:${payloadHash}`);
  const sigB64 = signer.sign(privateKey).toString("base64");

  const verifyOkRes = await app.request("/api/v1/devices/verify-signature", {
    method: "POST",
    headers: { Authorization: "Bearer valid-owner-token", "Content-Type": "application/json" },
    body: JSON.stringify({
      device_id: enrolledDevice.id,
      challenge_nonce: challengeData.challenge_nonce,
      signature_base64: sigB64,
      payload_canonical_hash: payloadHash,
    }),
  });
  assert.equal(verifyOkRes.status, 200);

  // Replay fails with 401
  const replayRes = await app.request("/api/v1/devices/verify-signature", {
    method: "POST",
    headers: { Authorization: "Bearer valid-owner-token", "Content-Type": "application/json" },
    body: JSON.stringify({
      device_id: enrolledDevice.id,
      challenge_nonce: challengeData.challenge_nonce,
      signature_base64: sigB64,
      payload_canonical_hash: payloadHash,
    }),
  });
  assert.equal(replayRes.status, 401);

  // Operator cannot list entity devices or revoke (device.read / device.revoke missing) -> 403
  const opAdminListRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/devices`, {
    headers: { Authorization: "Bearer valid-operator-token" },
  });
  assert.equal(opAdminListRes.status, 403);

  const ownerAdminListRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/devices`, {
    headers: { Authorization: "Bearer valid-owner-token" },
  });
  assert.equal(ownerAdminListRes.status, 200);
  assert.equal(((await ownerAdminListRes.json()) as any).data.length, 1);

  const revokeRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/devices/${enrolledDevice.id}/status`, {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-dev-revoke-1",
    },
    body: JSON.stringify({ status: "REVOKED", revocation_reason: "Lost hardware terminal" }),
  });
  assert.equal(revokeRes.status, 200);
  assert.equal(((await revokeRes.json()) as any).data.status, "REVOKED");
});

test("Wave E1 — Security & Negative Hardening: AST Depth > 10, Prototype Pollution, Custom Fields Validation & Quota Exhaustion Flag", async () => {
  const tokenVerifier = createMockTokenVerifier();
  const membershipStore = createMockMembershipStore();
  const persistence = createInMemoryPersistencePort();
  const app = createMizanBackendApp({ tokenVerifier, membershipStore, persistence });

  // 1. AST nesting depth > 10 rejected fail-closed (422)
  let deepAst: Record<string, unknown> = { op: "EQ", field: "x", value: 1 };
  for (let i = 0; i < 12; i++) {
    deepAst = { op: "NOT", node: deepAst };
  }
  const deepRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/rules`, {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-ast-deep-01",
    },
    body: JSON.stringify({
      rule_code: "TOO_DEEP",
      rule_name_en: "Too Deep",
      rule_name_ar: "عميق جداً",
      target_event: "ON_INVOICE_SUBMIT",
      ast_expression: deepAst,
      action_type: "FLAG_AUDIT",
      action_payload: {},
      is_enabled: true,
    }),
  });
  assert.equal(deepRes.status, 422);

  // 2. Prototype-pollution / constructor traversal field rejected safely
  const repo = new InMemoryUniversalFoundationPort();
  await repo.createDeclarativeRule(
    TEST_AE_ID,
    {
      rule_code: "PROTO_SAFE_CHECK",
      rule_name_en: "Proto Check",
      rule_name_ar: "فحص أمني",
      target_event: "ON_INVOICE_SUBMIT",
      ast_expression: { op: "EQ", field: "__proto__.polluted", value: true },
      action_type: "FLAG_AUDIT",
      action_payload: {},
      is_enabled: true,
    },
    TEST_USER_OWNER_ID
  );
  const protoEval = await repo.evaluateRules(TEST_AE_ID, "ON_INVOICE_SUBMIT", {});
  assert.equal(protoEval[0]?.matched, false);

  // 3. Invalid custom field value type rejected (integer field receiving non-integer string)
  const cfIntRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/custom-fields/definitions`, {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-cf-int-01",
    },
    body: JSON.stringify({
      target_entity_type: "SALES_INVOICE",
      field_key: "delivery_trips",
      field_label_en: "Trips",
      field_label_ar: "الرحلات",
      data_type: "integer",
      pii_classification: "NONE",
      is_required: false,
      enum_options: [],
    }),
  });
  assert.equal(cfIntRes.status, 201);

  const badValRes = await app.request(`/api/v1/entities/${TEST_AE_ID}/custom-fields/values`, {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-operator-token",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      target_entity_id: "00000000-0000-4000-8000-000000000888",
      field_key: "delivery_trips",
      value: 12.5,
    }),
  });
  assert.equal(badValRes.status, 422);

  // 4. Exhaust JOURNAL_ENTRY quota -> M10 quota_available flips to false while M48 stays true
  const consumeAll = await app.request(`/api/v1/entities/${TEST_AE_ID}/quotas/consume`, {
    method: "POST",
    headers: {
      Authorization: "Bearer valid-owner-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-consume-all-je",
    },
    body: JSON.stringify({
      resource_type: "JOURNAL_ENTRY",
      delta_amount: "100000",
    }),
  });
  assert.equal(consumeAll.status, 200);

  const catAfterQuota = await app.request(`/api/v1/entities/${TEST_AE_ID}/modules/universal-catalog`, {
    headers: { Authorization: "Bearer valid-owner-token" },
  });
  assert.equal(catAfterQuota.status, 200);
  const modsAfterQuota = ((await catAfterQuota.json()) as any).data.modules as any[];
  assert.equal(modsAfterQuota.find((m) => m.module_code === "M10")?.quota_available, false);
  assert.equal(modsAfterQuota.find((m) => m.module_code === "M48")?.quota_available, true);
});

test("Wave E1 Hardening: AST fail-closed operators/node-budget, custom field ambiguity 409, and compliance pack 404", async () => {
  const repo = new InMemoryUniversalFoundationPort();

  // 1. Empty AND/OR/NOT fail closed with 422
  await assert.rejects(
    () =>
      repo.createDeclarativeRule(
        TEST_AE_ID,
        {
          rule_code: "EMPTY_AND",
          rule_name_en: "Empty AND",
          rule_name_ar: "شرط فارغ",
          target_event: "ON_INVOICE_SUBMIT",
          ast_expression: { op: "AND", children: [] },
          action_type: "FLAG_AUDIT",
          action_payload: {},
          is_enabled: true,
        },
        TEST_USER_OWNER_ID
      ),
    (err: unknown) => err instanceof UniversalFoundationError && err.httpStatus === 422
  );
  await assert.rejects(
    () =>
      repo.createDeclarativeRule(
        TEST_AE_ID,
        {
          rule_code: "EMPTY_NOT",
          rule_name_en: "Empty NOT",
          rule_name_ar: "نفي فارغ",
          target_event: "ON_INVOICE_SUBMIT",
          ast_expression: { op: "NOT", children: [] },
          action_type: "FLAG_AUDIT",
          action_payload: {},
          is_enabled: true,
        },
        TEST_USER_OWNER_ID
      ),
    (err: unknown) => err instanceof UniversalFoundationError && err.httpStatus === 422
  );

  // 2. AST total node count > 64 rejected with 422
  const manyLeaves = Array.from({ length: 18 }, (_, i) => ({
    op: "EQ" as const,
    field: `f_${i}`,
    value: i,
  }));
  const oversizedAst = {
    op: "AND" as const,
    children: [
      { op: "OR" as const, children: manyLeaves },
      { op: "OR" as const, children: manyLeaves },
      { op: "OR" as const, children: manyLeaves },
      { op: "OR" as const, children: manyLeaves },
    ],
  };
  await assert.rejects(
    () =>
      repo.createDeclarativeRule(
        TEST_AE_ID,
        {
          rule_code: "OVERSIZED_AST",
          rule_name_en: "Oversized AST",
          rule_name_ar: "شجرة كبيرة",
          target_event: "ON_INVOICE_SUBMIT",
          ast_expression: oversizedAst,
          action_type: "FLAG_AUDIT",
          action_payload: {},
          is_enabled: true,
        },
        TEST_USER_OWNER_ID
      ),
    (err: unknown) => err instanceof UniversalFoundationError && err.httpStatus === 422
  );

  // 3. Prototype property & missing field fail closed (false) on NEQ and NOT_IN
  await repo.createDeclarativeRule(
    TEST_AE_ID,
    {
      rule_code: "PROTO_NOT_IN",
      rule_name_en: "Proto NOT_IN",
      rule_name_ar: "حماية النموذج",
      target_event: "ON_INVOICE_SUBMIT",
      ast_expression: { op: "NOT_IN", field: "toString", value: ["x"] },
      action_type: "FLAG_AUDIT",
      action_payload: {},
      is_enabled: true,
    },
    TEST_USER_OWNER_ID
  );
  const protoNotInEval = await repo.evaluateRules(TEST_AE_ID, "ON_INVOICE_SUBMIT", {});
  assert.equal(protoNotInEval.find((r) => r.rule_code === "PROTO_NOT_IN")?.matched, false);

  // 4. Ambiguous custom field key across two entity types rejects with 409 CONFLICT
  await repo.createCustomFieldDef(TEST_AE_ID, {
    target_entity_type: "CUSTOMER",
    field_key: "shared_ref",
    field_label_en: "Shared Ref Customer",
    field_label_ar: "مرجع عميل",
    data_type: "text",
    enum_options: [],
    is_required: false,
    pii_classification: "NONE",
  });
  await repo.createCustomFieldDef(TEST_AE_ID, {
    target_entity_type: "SUPPLIER",
    field_key: "shared_ref",
    field_label_en: "Shared Ref Supplier",
    field_label_ar: "مرجع مورد",
    data_type: "text",
    enum_options: [],
    is_required: false,
    pii_classification: "NONE",
  });
  await assert.rejects(
    () =>
      repo.setCustomFieldValue(TEST_AE_ID, {
        target_entity_id: "00000000-0000-4000-8000-000000000999",
        field_key: "shared_ref",
        value: "ABC",
      }),
    (err: unknown) => err instanceof UniversalFoundationError && err.httpStatus === 409
  );

  // 5. Unknown compliance pack rejects with 404 NOT_FOUND
  await assert.rejects(
    () =>
      repo.subscribeCompliancePack(
        TEST_AE_ID,
        {
          pack_code: "NON_EXISTENT_PACK",
          status: "ACTIVE",
          configuration_data: {},
        },
        TEST_USER_OWNER_ID
      ),
    (err: unknown) => err instanceof UniversalFoundationError && err.httpStatus === 404
  );
});
