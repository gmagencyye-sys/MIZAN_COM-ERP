import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CreatePosSessionPayloadSchema,
  CreateRentalContractPayloadSchema,
  FOUNDATIONAL_PLATFORM_CAPABILITIES,
  FULL_60_MODULE_CATALOG,
  V1_1_TO_V2_0_TWENTY_SEVEN_MODULES,
} from "../src/contracts/v2-enterprise-schemas.js";
import { UNIVERSAL_60_MODULE_DEFINITIONS } from "../src/contracts/universal-registry-schemas.js";
import { CANONICAL_PERMISSION_SET } from "../src/security/permissions.js";

describe("V1.0 Universal 60-Module Catalog Parity (E1..E5)", () => {
  it("covers all 60 unique module codes M01..M60 in V1.0 with 100% parity to universal-registry-schemas", () => {
    assert.equal(V1_1_TO_V2_0_TWENTY_SEVEN_MODULES.length, 27);
    assert.equal(FULL_60_MODULE_CATALOG.length, 60);
    assert.equal(UNIVERSAL_60_MODULE_DEFINITIONS.length, 60);
    assert.equal(FULL_60_MODULE_CATALOG.filter((m) => m.isImplemented).length, 56);
    assert.equal(FULL_60_MODULE_CATALOG.filter((m) => !m.isImplemented).length, 4);

    const codeSet = new Set(FULL_60_MODULE_CATALOG.map((m) => m.code));
    assert.equal(codeSet.size, 60);

    for (let i = 1; i <= 60; i++) {
      const code = `M${String(i).padStart(2, "0")}`;
      assert.ok(codeSet.has(code), `Missing canonical module code ${code}`);
    }

    const byReleaseWave = {
      "V1.0": FULL_60_MODULE_CATALOG.filter((m) => m.releaseWave === "V1.0").length,
      "V1.1": FULL_60_MODULE_CATALOG.filter((m) => m.releaseWave === "V1.1").length,
      "V1.2": FULL_60_MODULE_CATALOG.filter((m) => m.releaseWave === "V1.2").length,
      "V2.0": FULL_60_MODULE_CATALOG.filter((m) => m.releaseWave === "V2.0").length,
    };
    assert.deepEqual(byReleaseWave, { "V1.0": 60, "V1.1": 0, "V1.2": 0, "V2.0": 0 });

    const byExecWave = {
      E1: FULL_60_MODULE_CATALOG.filter((m) => m.executionWave === "E1").length,
      E2: FULL_60_MODULE_CATALOG.filter((m) => m.executionWave === "E2").length,
      E3: FULL_60_MODULE_CATALOG.filter((m) => m.executionWave === "E3").length,
      E4: FULL_60_MODULE_CATALOG.filter((m) => m.executionWave === "E4").length,
      E5: FULL_60_MODULE_CATALOG.filter((m) => m.executionWave === "E5").length,
    };
    assert.deepEqual(byExecWave, { E1: 2, E2: 17, E3: 16, E4: 17, E5: 8 });

    // 100% parity between universal-registry-schemas.ts and v2-enterprise-schemas.ts
    for (const u of UNIVERSAL_60_MODULE_DEFINITIONS) {
      const e = FULL_60_MODULE_CATALOG.find((m) => m.code === u.module_code);
      assert.ok(e, `Missing ${u.module_code} in FULL_60_MODULE_CATALOG`);
      assert.equal(e.nameEn, u.name_en);
      assert.equal(e.nameAr, u.name_ar);
      assert.equal(e.executionWave, u.execution_wave);
      assert.equal(e.canonicalPath, u.canonical_path);
      assert.equal(e.requiredReadPermission, u.required_read_permission);
      assert.equal(e.isImplemented, u.is_implemented);
    }

    // M59 & M60 canonical resolution + platform capabilities kept distinct
    const m59 = FULL_60_MODULE_CATALOG.find((m) => m.code === "M59");
    const m60 = FULL_60_MODULE_CATALOG.find((m) => m.code === "M60");
    assert.equal(m59?.nameEn, "A4 Printing & Stationery Layouts");
    assert.equal(m60?.nameEn, "Thermal Printing 80mm & Hardware");
    assert.equal(FOUNDATIONAL_PLATFORM_CAPABILITIES.length, 2);

    // Honest is_implemented: M35/M36 (PR #10), M37/M38 (PR #11), M39 (PR #12), and M40 (PR #14) are closed. M41 (PR #15) is delivered only for the Backend/PG/Web/Chromium slice; Android M41 remains OPEN for E5. M42 (PR #19) is delivered for Backend/PG/Web/Chromium; Android M42 parity remains OPEN for E5. M50 (PR #33) is represented as implemented by the authorized M50 registry overlay. M57 remains PARTIAL.
    for (const code of ["M35", "M36", "M37", "M38", "M39", "M40", "M41", "M42", "M43", "M44", "M46", "M47", "M49", "M50"]) {
      const mod = FULL_60_MODULE_CATALOG.find((m) => m.code === code);
      assert.equal(mod?.isImplemented, true, `Closed E4 module ${code} must be isImplemented=true`);
    }
    for (const code of ["M53", "M54", "M59", "M60"]) {
      const mod = FULL_60_MODULE_CATALOG.find((m) => m.code === code);
      assert.equal(mod?.isImplemented, false, `Unbuilt module ${code} must remain isImplemented=false`);
    }
  });

  it("maps every single module's requiredReadPermission to a valid canonical 257-permission key", () => {
    for (const mod of FULL_60_MODULE_CATALOG) {
      assert.ok(
        CANONICAL_PERMISSION_SET.has(mod.requiredReadPermission),
        `Module ${mod.code} references unknown permission '${mod.requiredReadPermission}'`
      );
    }
  });

  it("validates strict BigInt minor-unit POS session and Rental Contract Zod schemas", () => {
    const posOk = CreatePosSessionPayloadSchema.safeParse({
      cash_account_id: "11111111-1111-4111-8111-111111111111",
      session_code: "POS-HQ-001",
      currency_code: "USD",
      opening_float_minor: "50000",
    });
    assert.equal(posOk.success, true);

    const posFloatRejected = CreatePosSessionPayloadSchema.safeParse({
      cash_account_id: "11111111-1111-4111-8111-111111111111",
      session_code: "POS-HQ-002",
      currency_code: "USD",
      opening_float_minor: "500.00",
    });
    assert.equal(posFloatRejected.success, false);

    const rentalOk = CreateRentalContractPayloadSchema.safeParse({
      rental_asset_id: "11111111-1111-4111-8111-111111111111",
      party_link_id: "22222222-2222-4222-8222-222222222222",
      contract_number: "RENT-2026-001",
      start_date: "2026-01-01",
      end_date: "2026-12-31",
      currency_code: "USD",
      periodic_rent_minor: "150000",
      security_deposit_minor: "300000",
    });
    assert.equal(rentalOk.success, true);
  });
});
