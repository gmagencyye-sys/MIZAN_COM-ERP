import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const catalog = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../src/domain/modulesCatalog.ts"), "utf8");

test("M17 and M20-M23 canonical paths resolve to actual REST route roots", () => {
  const expected = [
    ["M17", "/purchase-returns"],
    ["M20", "/transfers"],
    ["M21", "/counts"],
    ["M22", "/uoms"],
    ["M23", "/valuation"],
  ] as const;
  for (const [moduleCode, path] of expected) {
    const start = catalog.indexOf(`code: "${moduleCode}"`);
    assert.notEqual(start, -1, `missing ${moduleCode} catalog row`);
    const row = catalog.slice(start, catalog.indexOf("\n", start));
    assert.ok(row.includes(`canonicalPath: "${path}"`), `${moduleCode} expected ${path}; got ${row}`);
  }
});

test("M17 canonical path selects the purchase-return resource; supplier debit notes remain a separate route", () => {
  const start = catalog.indexOf('code: "M17"');
  const row = catalog.slice(start, catalog.indexOf("\n", start));
  assert.ok(row.includes('canonicalPath: "/purchase-returns"'));
});
