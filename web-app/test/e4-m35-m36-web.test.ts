import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  MizanWebApiClient,
  type EntityContextData,
} from "../src/api/mizanApiClient";
import { createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";
import { searchQuickJumpItems, WEB_UNIVERSAL_60_MODULES } from "../src/domain/modulesCatalog";
import { CostCentersView } from "../src/components/e4/CostCentersView";
import { BudgetsView, formatUtilizationPctFromBps } from "../src/components/e4/BudgetsView";

const __dirname = dirname(fileURLToPath(import.meta.url));

function makeEntityContext(
  roleCode: "owner" | "admin" | "accountant" | "operator" | "viewer",
  permissions: readonly string[]
): EntityContextData {
  return {
    accounting_entity_id: "11111111-1111-4111-8111-111111111111",
    accounting_entity_name: "Mizan E4 Entity",
    workspace_id: "22222222-2222-4222-8222-222222222222",
    legal_entity_id: null,
    legal_entity_name: null,
    country_code: "SA",
    base_currency: { code: "SAR", name: "Saudi Riyal", minor_unit_scale: 2 },
    currencies: [{ code: "SAR", name: "Saudi Riyal", minor_unit_scale: 2, is_base: true }],
    sites: [],
    fiscal_periods: [
      {
        id: "33333333-3333-4333-8333-333333333333",
        period_code: "2026-Q1",
        start_date: "2026-01-01",
        end_date: "2026-03-31",
        status: "open",
      },
    ],
    tax_rates: [],
    ledger_accounts: [],
    cash_accounts: [],
    bank_accounts: [],
    uoms: [],
    posting_maps: {},
    actor: {
      user_id: "44444444-4444-4444-8444-444444444444",
      username: "user",
      display_name: "Test User",
      role_code: roleCode,
      permissions,
    },
  };
}

test("E4 Web 1: Format utilization_bps strictly in BigInt and handle over_zero_budget", () => {
  assert.equal(formatUtilizationPctFromBps("6000", "under_budget", false), "60.00%");
  assert.equal(formatUtilizationPctFromBps("10000", "on_budget", false), "100.00%");
  assert.equal(formatUtilizationPctFromBps("0", "on_budget", true), "0.00%");
  assert.equal(formatUtilizationPctFromBps(null, "over_zero_budget", false), "Over Zero Budget");
  assert.equal(formatUtilizationPctFromBps(null, "over_zero_budget", true), "تجاوز موازنة صفرية");
});

test("E4 Web 2: Quick-jump search and 60-module catalog expose M35 and M36 as implemented", () => {
  const m35 = WEB_UNIVERSAL_60_MODULES.find((m) => m.code === "M35");
  const m36 = WEB_UNIVERSAL_60_MODULES.find((m) => m.code === "M36");
  assert.equal(m35?.isImplemented, true);
  assert.equal(m36?.isImplemented, true);

  assert.ok(searchQuickJumpItems("مراكز تكلفة").some((i) => i.key === "ledger-cost-centers"));
  assert.ok(searchQuickJumpItems("budget").some((i) => i.key === "ledger-budgets"));
});

test("E4 Web 3: CostCentersView & BudgetsView render AR/EN and respect RBAC permissions", () => {
  const apiClient = new MizanWebApiClient({
    baseUrl: "http://localhost:8787",
    bearerToken: "tok-e4-web-test-token",
  });
  const tenantCtx = {
    ...createEmptyTenantContext(),
    accountingEntityId: "11111111-1111-4111-8111-111111111111",
    currencyCode: "SAR",
    currencyScale: 2,
  };

  // Viewer without create/approve/lock cannot see create forms
  const viewerCtx = makeEntityContext("viewer", ["account.read", "report.financial.read"]);
  const viewerCcHtml = renderToStaticMarkup(
    React.createElement(CostCentersView, {
      locale: "ar",
      isOnline: true,
      tenantContext: tenantCtx,
      entityContext: viewerCtx,
      apiClient,
    })
  );
  assert.ok(viewerCcHtml.includes('data-testid="cost-centers-view"'));
  assert.ok(!viewerCcHtml.includes('data-testid="cc-create-form"'));

  const viewerBudHtml = renderToStaticMarkup(
    React.createElement(BudgetsView, {
      locale: "en",
      isOnline: true,
      tenantContext: tenantCtx,
      entityContext: viewerCtx,
      apiClient,
    })
  );
  assert.ok(viewerBudHtml.includes('data-testid="budgets-view"'));
  assert.ok(!viewerBudHtml.includes('data-testid="budget-create-form"'));

  // Admin with create permissions sees both forms
  const adminCtx = makeEntityContext("admin", [
    "account.read",
    "account.create",
    "report.financial.read",
    "journal_draft.create",
    "approval.approve",
  ]);
  const adminCcHtml = renderToStaticMarkup(
    React.createElement(CostCentersView, {
      locale: "en",
      isOnline: true,
      tenantContext: tenantCtx,
      entityContext: adminCtx,
      apiClient,
    })
  );
  assert.ok(adminCcHtml.includes('data-testid="cc-create-form"'));

  const adminBudHtml = renderToStaticMarkup(
    React.createElement(BudgetsView, {
      locale: "ar",
      isOnline: true,
      tenantContext: tenantCtx,
      entityContext: adminCtx,
      apiClient,
    })
  );
  assert.ok(adminBudHtml.includes('data-testid="budget-create-form"'));
});


test("journal posting errors containing 200 render as alerts, not successful status messages", () => {
  const source = readFileSync(resolve(__dirname, "../src/components/JournalLedgerView.tsx"), "utf8");
  assert.ok(source.includes("setSubmitIsError(!/^HTTP 2\\d\\d /.test(result));"));
  assert.ok(source.includes('role={submitIsError ? "alert" : "status"}'));

  const errorMessage =
    "HTTP 409 BUDGET_EXCEEDED: account 10000000-2000-4000-8000-000000000001 exceeds budget by 200.00 SAR";
  assert.ok(/POSTED|201|200/i.test(errorMessage), "the previous heuristic misclassified this error");
  assert.equal(!/^HTTP 2\d\d /.test(errorMessage), true);

  const successMessage = 'HTTP 201 POSTED: {"resource_id":"10000000-2000-4000-8000-000000000001"}';
  assert.equal(!/^HTTP 2\d\d /.test(successMessage), false);
});
