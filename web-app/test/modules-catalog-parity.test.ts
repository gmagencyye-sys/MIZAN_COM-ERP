import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { WEB_UNIVERSAL_60_MODULES } from "../src/domain/modulesCatalog";

const __dirname = dirname(fileURLToPath(import.meta.url));

interface BackendModuleEntry {
  readonly module_code: string;
  readonly name_en: string;
  readonly name_ar: string;
  readonly execution_wave: string;
  readonly release_target: string;
  readonly canonical_path: string;
  readonly required_read_permission: string;
  readonly is_implemented: boolean;
}

function parseBackendUniversalCatalog(): BackendModuleEntry[] {
  const srcPath = resolve(__dirname, "../../backend-core/src/contracts/universal-registry-schemas.ts");
  const src = readFileSync(srcPath, "utf8");
  const tupleRegex =
    /\{\s*functional_module_id:\s*\d+,\s*module_code:\s*"([^"]+)",\s*name_en:\s*"([^"]+)",\s*name_ar:\s*"([^"]+)",\s*execution_wave:\s*"(E[1-5])",\s*release_target:\s*"([^"]+)",\s*canonical_path:\s*"([^"]+)",\s*required_read_permission:\s*"([^"]+)",\s*dependencies:\s*\[[^\]]*\],\s*is_implemented:\s*(true|false)\s*\}/g;

  const entries: BackendModuleEntry[] = [];
  for (const match of src.matchAll(tupleRegex)) {
    entries.push({
      module_code: match[1]!,
      name_en: match[2]!,
      name_ar: match[3]!,
      execution_wave: match[4]!,
      release_target: match[5]!,
      canonical_path: match[6]!,
      required_read_permission: match[7]!,
      is_implemented: match[8] === "true",
    });
  }
  return entries;
}

describe("Web App 60-Module Catalog Parity (V1.0 Universal)", () => {
  it("matches universal-registry-schemas.ts 100% across all 60 modules M01..M60", () => {
    const backendModules = parseBackendUniversalCatalog();
    assert.equal(backendModules.length, 60, "Expected 60 parsed modules from universal-registry-schemas.ts");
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

    for (const backendMod of backendModules) {
      const webMod = WEB_UNIVERSAL_60_MODULES.find((m) => m.code === backendMod.module_code);
      assert.ok(webMod, `Missing ${backendMod.module_code} in WEB_UNIVERSAL_60_MODULES`);
      assert.equal(webMod.releaseTarget, backendMod.release_target);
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
