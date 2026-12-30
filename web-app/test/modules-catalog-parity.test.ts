import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  WEB_UNIVERSAL_60_MODULES,
  type WebUniversalModuleDescriptor,
} from "../src/domain/modulesCatalog";

const __dirname = dirname(fileURLToPath(import.meta.url));

interface BackendModuleEntry {
  readonly functional_module_id: number;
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
    /\{\s*functional_module_id:\s*(\d+),\s*module_code:\s*"([^"]+)",\s*name_en:\s*"([^"]+)",\s*name_ar:\s*"([^"]+)",\s*execution_wave:\s*"(E[1-5])",\s*release_target:\s*"([^"]+)",\s*canonical_path:\s*"([^"]+)",\s*required_read_permission:\s*"([^"]+)",\s*dependencies:\s*\[[^\]]*\],\s*is_implemented:\s*(true|false)\s*\}/g;

  const entries: BackendModuleEntry[] = [];
  for (const match of src.matchAll(tupleRegex)) {
    entries.push({
      functional_module_id: Number(match[1]),
      module_code: match[2]!,
      name_en: match[3]!,
      name_ar: match[4]!,
      execution_wave: match[5]!,
      release_target: match[6]!,
      canonical_path: match[7]!,
      required_read_permission: match[8]!,
      is_implemented: match[9] === "true",
    });
  }
  return entries;
}

function assertUniversalCatalogParity(
  backendModules: readonly BackendModuleEntry[],
  webModules: readonly WebUniversalModuleDescriptor[]
): void {
  assert.equal(backendModules.length, 60, "Expected 60 parsed modules from universal-registry-schemas.ts");
  assert.equal(webModules.length, 60, "Expected 60 modules in WEB_UNIVERSAL_60_MODULES");

  const backendIds = new Set<number>();
  const webIds = new Set<number>();
  const webCodes = new Set<string>();

  for (const webMod of webModules) {
    assert.ok(
      Number.isInteger(webMod.functional_module_id) &&
        webMod.functional_module_id >= 1 &&
        webMod.functional_module_id <= 60,
      `Web module ${webMod.code} has out-of-range functional_module_id: ${webMod.functional_module_id}`
    );
    assert.equal(
      webMod.functional_module_id,
      Number(webMod.code.slice(1)),
      `Web module ${webMod.code} functional_module_id (${webMod.functional_module_id}) must match code suffix`
    );
    assert.equal(webIds.has(webMod.functional_module_id), false, `Duplicate web functional_module_id: ${webMod.functional_module_id}`);
    assert.equal(webCodes.has(webMod.code), false, `Duplicate web module code: ${webMod.code}`);
    webIds.add(webMod.functional_module_id);
    webCodes.add(webMod.code);
  }

  for (let i = 1; i <= 60; i++) {
    const code = `M${String(i).padStart(2, "0")}`;
    assert.ok(webIds.has(i), `Missing web functional_module_id ${i}`);
    assert.ok(webCodes.has(code), `Missing module ${code} in WEB_UNIVERSAL_60_MODULES`);
  }

  for (const backendMod of backendModules) {
    assert.ok(
      Number.isInteger(backendMod.functional_module_id) &&
        backendMod.functional_module_id >= 1 &&
        backendMod.functional_module_id <= 60,
      `Backend module ${backendMod.module_code} has out-of-range functional_module_id: ${backendMod.functional_module_id}`
    );
    assert.equal(
      backendMod.functional_module_id,
      Number(backendMod.module_code.slice(1)),
      `Backend module ${backendMod.module_code} functional_module_id (${backendMod.functional_module_id}) must match code suffix`
    );
    assert.equal(
      backendIds.has(backendMod.functional_module_id),
      false,
      `Duplicate backend functional_module_id: ${backendMod.functional_module_id}`
    );
    backendIds.add(backendMod.functional_module_id);

    const webMod = webModules.find((m) => m.code === backendMod.module_code);
    assert.ok(webMod, `Missing ${backendMod.module_code} in WEB_UNIVERSAL_60_MODULES`);
    assert.equal(
      webMod.functional_module_id,
      backendMod.functional_module_id,
      `functional_module_id mismatch for ${backendMod.module_code}`
    );
    assert.equal(webMod.releaseTarget, backendMod.release_target);
    assert.equal(webMod.executionWave, backendMod.execution_wave);
    assert.equal(webMod.nameEn, backendMod.name_en);
    assert.equal(webMod.nameAr, backendMod.name_ar);
    assert.equal(webMod.canonicalPath, backendMod.canonical_path);
    assert.equal(webMod.requiredReadPermission, backendMod.required_read_permission);
    assert.equal(webMod.isImplemented, backendMod.is_implemented);
  }

  for (let i = 1; i <= 60; i++) {
    assert.ok(backendIds.has(i), `Missing backend functional_module_id ${i}`);
  }
}

describe("Web App 60-Module Catalog Parity (V1.0 Universal)", () => {
  it("matches universal-registry-schemas.ts 100% across all 60 modules M01..M60 including numeric functional_module_id", () => {
    const backendModules = parseBackendUniversalCatalog();
    assertUniversalCatalogParity(backendModules, WEB_UNIVERSAL_60_MODULES);
    assert.equal(
      WEB_UNIVERSAL_60_MODULES.filter((module) => module.isImplemented).length,
      56,
      "PR #33 (M50) adds one implemented module to the 55-module PR #32 baseline."
    );
    assert.equal(
      WEB_UNIVERSAL_60_MODULES.filter((module) => !module.isImplemented).length,
      4,
      "Exactly four modules remain unimplemented after M50 is marked implemented."
    );

    const waveCounts = {
      E1: WEB_UNIVERSAL_60_MODULES.filter((m) => m.executionWave === "E1").length,
      E2: WEB_UNIVERSAL_60_MODULES.filter((m) => m.executionWave === "E2").length,
      E3: WEB_UNIVERSAL_60_MODULES.filter((m) => m.executionWave === "E3").length,
      E4: WEB_UNIVERSAL_60_MODULES.filter((m) => m.executionWave === "E4").length,
      E5: WEB_UNIVERSAL_60_MODULES.filter((m) => m.executionWave === "E5").length,
    };
    assert.deepEqual(waveCounts, { E1: 2, E2: 17, E3: 16, E4: 17, E5: 8 });

    for (const code of ["M37", "M38", "M39", "M40", "M41", "M42"]) {
      const module = WEB_UNIVERSAL_60_MODULES.find((m) => m.code === code);
      assert.equal(module?.functional_module_id, Number(code.slice(1)));
      assert.equal(module?.isImplemented, true);
    }
    const m57 = WEB_UNIVERSAL_60_MODULES.find((m) => m.code === "M57");
    assert.equal(m57?.isImplemented, true, "M57 remains partially implemented; its flag stays true");

    const m59 = WEB_UNIVERSAL_60_MODULES.find((m) => m.code === "M59");
    const m60 = WEB_UNIVERSAL_60_MODULES.find((m) => m.code === "M60");
    assert.equal(m59?.functional_module_id, 59);
    assert.equal(m60?.functional_module_id, 60);
    assert.equal(m59?.nameEn, "A4 Printing & Stationery Layouts");
    assert.equal(m60?.nameEn, "Thermal Printing 80mm & Hardware");
    assert.equal(m59?.isImplemented, false);
    assert.equal(m60?.isImplemented, false);
  });

  it("rejects mismatched functional_module_id even when module_code, names, and wave remain valid", () => {
    const backendModules = parseBackendUniversalCatalog();
    const tamperedBackend = backendModules.map((m) =>
      m.module_code === "M59" ? { ...m, functional_module_id: 60 } : m
    );
    assert.throws(
      () => assertUniversalCatalogParity(tamperedBackend, WEB_UNIVERSAL_60_MODULES),
      /functional_module_id/
    );

    const tamperedWeb = WEB_UNIVERSAL_60_MODULES.map((m) =>
      m.code === "M01" ? { ...m, functional_module_id: 99 } : m
    );
    assert.throws(
      () => assertUniversalCatalogParity(backendModules, tamperedWeb),
      /functional_module_id/
    );
  });
});
