import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { WEB_UNIVERSAL_60_MODULES } from "../src/domain/modulesCatalog";
import { UNIVERSAL_60_MODULE_DEFINITIONS } from "../../backend-core/src/contracts/universal-registry-schemas.js";

describe("Web App 60-Module Catalog Parity (V1.0 Universal)", () => {
  it("matches universal-registry-schemas.ts 100% across all 60 modules M01..M60", () => {
    assert.equal(WEB_UNIVERSAL_60_MODULES.length, 60);
    const codes = new Set(WEB_UNIVERSAL_60_MODULES.map((m) => m.code));
    assert.equal(codes.size, 60);

    for (let i = 1; i <= 60; i++) {
      const code = `M${String(i).padStart(2, "0")}`;
      assert.ok(codes.has(code), `Missing module ${code} in WEB_UNIVERSAL_60_MODULES`);
    }

    const waveCounts = {
      E1: WEB_UNIVERSAL_60_MODULES.filter((m) => m.executionWave === "E1").length,
      E2: WEB_UNIVERSAL_60_MODULES.filter((m) => m.executionWave === "E2").length,
      E3: WEB_UNIVERSAL_60_MODULES.filter((m) => m.executionWave === "E3").length,
      E4: WEB_UNIVERSAL_60_MODULES.filter((m) => m.executionWave === "E4").length,
      E5: WEB_UNIVERSAL_60_MODULES.filter((m) => m.executionWave === "E5").length,
    };
    assert.deepEqual(waveCounts, { E1: 2, E2: 17, E3: 16, E4: 17, E5: 8 });

    for (const backendMod of UNIVERSAL_60_MODULE_DEFINITIONS) {
      const webMod = WEB_UNIVERSAL_60_MODULES.find((m) => m.code === backendMod.module_code);
      assert.ok(webMod, `Missing ${backendMod.module_code} in WEB_UNIVERSAL_60_MODULES`);
      assert.equal(webMod.releaseTarget, "V1.0 Universal");
      assert.equal(webMod.executionWave, backendMod.execution_wave);
      assert.equal(webMod.nameEn, backendMod.name_en);
      assert.equal(webMod.nameAr, backendMod.name_ar);
      assert.equal(webMod.canonicalPath, backendMod.canonical_path);
      assert.equal(webMod.requiredReadPermission, backendMod.required_read_permission);
      assert.equal(webMod.isImplemented, backendMod.is_implemented);
    }

    const m59 = WEB_UNIVERSAL_60_MODULES.find((m) => m.code === "M59");
    const m60 = WEB_UNIVERSAL_60_MODULES.find((m) => m.code === "M60");
    assert.equal(m59?.nameEn, "A4 Printing & Stationery Layouts");
    assert.equal(m60?.nameEn, "Thermal Printing 80mm & Hardware");
    assert.equal(m59?.isImplemented, false);
    assert.equal(m60?.isImplemented, false);
  });
});
