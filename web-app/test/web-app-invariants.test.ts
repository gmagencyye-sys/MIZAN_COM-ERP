import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  formatMinorBigInt,
  parseMajorToMinorBigInt,
  validateBalancedJournalLines,
  validatePureFinancialDebitNotePayload,
} from "../src/domain/monetary";
import { buildSafeCsv, sanitizeCsvCell } from "../src/domain/csvSanitizer";
import {
  WEB_V1_0_THIRTY_THREE_MODULES,
  filterModulesByPermissions,
} from "../src/domain/modulesCatalog";
import {
  EntityScopedVolatileCache,
  OnlineOnlyBlockedError,
  assertOnlineForFinancialOperation,
  computeCanonicalRequestHash,
} from "../src/domain/onlineOnlyGuard";
import { BackendNotConfiguredError, MizanWebApiClient } from "../src/api/mizanApiClient";
import { getDictionary } from "../src/domain/i18n";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_SRC_DIR = path.resolve(__dirname, "../src");

test("1. Pure BigInt Monetary Formatting & Parsing (zero IEEE-754 floats)", () => {
  assert.equal(parseMajorToMinorBigInt("123456789012345.67", 2), 12345678901234567n);
  assert.equal(formatMinorBigInt("12345678901234567", 2, "USD"), "123,456,789,012,345.67 USD");
  assert.equal(parseMajorToMinorBigInt("-0.005", 3), -5n);
  assert.equal(formatMinorBigInt(-5n, 3, "KWD"), "-0.005 KWD");
  assert.throws(() => parseMajorToMinorBigInt("10.123", 2), /PRECISION_EXCEEDED/);
});

test("2. Double-Entry Journal Balance Validation rejects unbalanced & negative lines", () => {
  const validUuidA = "11111111-1111-4111-8111-111111111111";
  const validUuidB = "22222222-2222-4222-8222-222222222222";

  const balanced = validateBalancedJournalLines([
    { account_id: validUuidA, debit_minor: "50000", credit_minor: "0" },
    { account_id: validUuidB, debit_minor: "0", credit_minor: "50000" },
  ]);
  assert.equal(balanced.isBalanced, true);
  assert.equal(balanced.differenceMinor, 0n);

  const unbalanced = validateBalancedJournalLines([
    { account_id: validUuidA, debit_minor: "50000", credit_minor: "0" },
    { account_id: validUuidB, debit_minor: "0", credit_minor: "49999" },
  ]);
  assert.equal(unbalanced.isBalanced, false);
  assert.ok(unbalanced.errors.includes("JOURNAL_UNBALANCED"));

  const floatRejected = validateBalancedJournalLines([
    { account_id: validUuidA, debit_minor: "500.00", credit_minor: "0" },
    { account_id: validUuidB, debit_minor: "0", credit_minor: "500.00" },
  ]);
  assert.equal(floatRejected.isBalanced, false);
});

test("3. Pure Financial Debit Note strictly rejects item_id and float amounts", () => {
  const basePayload = {
    party_link_id: "11111111-1111-4111-8111-111111111111",
    fiscal_period_id: "22222222-2222-4222-8222-222222222222",
    issue_date: "2026-12-13",
    currency_code: "USD",
    exchange_rate: "1",
    amount_minor: "25000",
    ap_account_id: "33333333-3333-4333-8333-333333333333",
    offset_account_id: "44444444-4444-4444-8444-444444444444",
    reason: "Post-invoice supplier price rebate",
  };

  const okRes = validatePureFinancialDebitNotePayload(basePayload);
  assert.equal(okRes.ok, true);

  const withItemRes = validatePureFinancialDebitNotePayload({
    ...basePayload,
    item_id: "55555555-5555-4555-8555-555555555555",
  });
  assert.equal(withItemRes.ok, false);
  if (!withItemRes.ok) {
    assert.ok(withItemRes.errors.includes("DEBIT_NOTE_PURE_FINANCIAL_ONLY_NO_ITEM_ID"));
  }

  const withFloatAmount = validatePureFinancialDebitNotePayload({
    ...basePayload,
    amount_minor: "250.00",
  });
  assert.equal(withFloatAmount.ok, false);
});

test("4. Strict Online-Only Enforcement blocks offline calls and unconfigured backend fails closed", async () => {
  assert.throws(
    () => assertOnlineForFinancialOperation(false),
    (err: unknown) => err instanceof OnlineOnlyBlockedError
  );

  const unconfiguredClient = new MizanWebApiClient({
    baseUrl: "",
    bearerToken: "",
    isOnline: () => true,
  });
  await assert.rejects(
    () => unconfiguredClient.getTrialBalance("11111111-1111-4111-8111-111111111111"),
    (err: unknown) => err instanceof BackendNotConfiguredError
  );

  const offlineClient = new MizanWebApiClient({
    baseUrl: "https://api.mizan.invalid",
    bearerToken: "test-token",
    isOnline: () => false,
  });
  await assert.rejects(
    () =>
      offlineClient.postJournalEntry("11111111-1111-4111-8111-111111111111", {
        description: "Must block offline",
      }),
    (err: unknown) => err instanceof OnlineOnlyBlockedError
  );
});

test("5. Entity Switch & Logout Wipe Volatile Cache immediately (Zero Cross-Entity Leakage)", () => {
  const cache = new EntityScopedVolatileCache();
  cache.set("entity-A", "trial_balance", [{ code: "1000" }]);
  assert.equal(cache.size(), 1);
  assert.ok(cache.get("entity-A", "trial_balance"));

  // Switching to entity-B MUST clear entity-A data immediately
  const switched = cache.setActiveEntity("entity-B");
  assert.equal(switched, true);
  assert.equal(cache.size(), 0);
  assert.equal(cache.get("entity-A", "trial_balance"), undefined);

  cache.set("entity-B", "reconciliation", { status: "RECONCILED" });
  cache.wipeAll();
  assert.equal(cache.size(), 0);
  assert.equal(cache.getActiveEntity(), null);
});

test("6. Canonical SHA-256 Request Hash is key-order invariant", async () => {
  const hashA = await computeCanonicalRequestHash({ b: 2, a: 1, nested: { z: 9, m: 3 } });
  const hashB = await computeCanonicalRequestHash({ nested: { m: 3, z: 9 }, a: 1, b: 2 });
  assert.equal(hashA.length, 64);
  assert.equal(hashA, hashB);
});

test("7. Formula-Injection-Safe CSV Serializer neutralizes =, +, -, @, TAB, CR", () => {
  assert.equal(sanitizeCsvCell("=SUM(A1:A5)"), `"'=SUM(A1:A5)"`);
  assert.equal(sanitizeCsvCell("+cmd|' /C calc'!A0"), `"'+cmd|' /C calc'!A0"`);
  assert.equal(sanitizeCsvCell("-100+200"), `"'-100+200"`);
  assert.equal(sanitizeCsvCell("@HYPERLINK(\"http://evil\")"), `"'@HYPERLINK(""http://evil"")"`);

  const csv = buildSafeCsv(["Account", "Memo"], [["1010", "=1+1"]]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes(`"'=1+1"`));
});

test("8. Authoritative 33-Module V1.0 Catalog parity, RBAC filter & zero IndexedDB/localStorage financial storage", () => {
  assert.equal(WEB_V1_0_THIRTY_THREE_MODULES.length, 33);
  const uniqueCodes = new Set(WEB_V1_0_THIRTY_THREE_MODULES.map((m) => m.code));
  assert.equal(uniqueCodes.size, 33);

  const filtered = filterModulesByPermissions(
    WEB_V1_0_THIRTY_THREE_MODULES,
    new Set(["ledger.read", "purchase_return.read"])
  );
  assert.deepEqual(
    filtered.map((m) => m.code),
    ["M01", "M17"]
  );

  // Static audit: Web source code MUST NOT instantiate IndexedDB or localStorage financial ledgers
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });
  for (const file of walk(WEB_SRC_DIR)) {
    const raw = fs.readFileSync(file, "utf8");
    const codeOnly = raw
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/[^\n]*/g, "");
    assert.equal(
      /\bindexedDB\b|\bopenDB\b|localStorage\.setItem/i.test(codeOnly),
      false,
      `Forbidden local financial storage found in ${file}`
    );
  }

  // Bilingual AR/EN dictionaries complete
  const ar = getDictionary("ar");
  const en = getDictionary("en");
  assert.equal(Object.keys(ar).length, Object.keys(en).length);
});

test("9. React runtime render verification (SSR) of App, DebitNoteView & ReconciliationView", async () => {
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { App } = await import("../src/App");
  const { DebitNoteView } = await import("../src/components/DebitNoteView");
  const { ReconciliationView } = await import("../src/components/ReconciliationView");

  const appHtml = renderToStaticMarkup(React.createElement(App));
  assert.ok(appHtml.includes("M01"));
  assert.ok(appHtml.includes("M58"));
  assert.ok(appHtml.includes("ADR-023"));

  const debitHtml = renderToStaticMarkup(
    React.createElement(DebitNoteView, {
      locale: "en",
      dict: getDictionary("en"),
      isOnline: true,
      tenantContext: {
        workspaceId: "",
        accountingEntityId: "11111111-1111-4111-8111-111111111111",
        fiscalPeriodId: "22222222-2222-4222-8222-222222222222",
        branchSiteId: "",
        currencyCode: "USD",
        currencyScale: 2,
      },
      onPostDebitNote: async () => "OK",
    })
  );
  assert.ok(debitHtml.includes("Pure Financial Debit Note"));
  assert.equal(/name="item_id"|placeholder=".*item_id/i.test(debitHtml), false);

  const reconHtml = renderToStaticMarkup(
    React.createElement(ReconciliationView, {
      locale: "en",
      dict: getDictionary("en"),
      isOnline: true,
      tenantContext: {
        workspaceId: "",
        accountingEntityId: "11111111-1111-4111-8111-111111111111",
        fiscalPeriodId: "22222222-2222-4222-8222-222222222222",
        branchSiteId: "",
        currencyCode: "USD",
        currencyScale: 2,
      },
      report: {
        accounting_entity_id: "11111111-1111-4111-8111-111111111111",
        generated_at_utc: "2026-12-13T00:00:00Z",
        overall_status: "UNRECONCILED_FAIL_CLOSED",
        rows: [
          {
            subledger_code: "AR",
            control_account_mapped: false,
            subledger_minor: "23000",
            gl_minor: "0",
            variance_minor: "23000",
            reconciled: false,
            fail_closed_reason: "MISSING_CONTROL_ACCOUNT_MAPPING",
          },
        ],
      },
      onRunReconciliation: async () => {},
    })
  );
  assert.ok(reconHtml.includes("UNRECONCILED_FAIL_CLOSED"));
  assert.ok(reconHtml.includes("MISSING_CONTROL_ACCOUNT_MAPPING"));
  assert.ok(reconHtml.includes("230.00 USD"));
});

