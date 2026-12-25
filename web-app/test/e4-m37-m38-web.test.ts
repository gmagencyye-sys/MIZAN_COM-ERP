import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient, type EntityContextData } from "../src/api/mizanApiClient";
import { createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";
import { getDictionary } from "../src/domain/i18n";
import { searchQuickJumpItems, WEB_UNIVERSAL_60_MODULES } from "../src/domain/modulesCatalog";
import { EmployeesView } from "../src/components/e4/EmployeesView";
import { PayrollRunsView } from "../src/components/e4/PayrollRunsView";

const AE_ID = "11111111-1111-4111-8111-111111111111";

function makeEntityContext(
  roleCode: "owner" | "admin" | "accountant" | "operator" | "viewer",
  permissions: readonly string[]
): EntityContextData {
  return {
    accounting_entity_id: AE_ID,
    accounting_entity_name: "Mizan E4 HR Entity",
    workspace_id: "22222222-2222-4222-8222-222222222222",
    legal_entity_id: null,
    legal_entity_name: null,
    country_code: "SA",
    base_currency: { code: "SAR", name: "Saudi Riyal", minor_unit_scale: 2 },
    currencies: [
      { code: "SAR", name: "Saudi Riyal", minor_unit_scale: 2, is_base: true },
      { code: "EUR", name: "Euro", minor_unit_scale: 2, is_base: false },
    ],
    sites: [],
    fiscal_periods: [{
      id: "33333333-3333-4333-8333-333333333333",
      period_code: "2027-07",
      start_date: "2027-07-01",
      end_date: "2027-07-31",
      status: "open",
    }],
    tax_rates: [],
    ledger_accounts: [
      { id: "44444444-4444-4444-8444-444444444441", code: "6010", name: "Salary Expense", account_class: "expense", currency_code: "SAR", is_postable: true },
      { id: "44444444-4444-4444-8444-444444444442", code: "2030", name: "Payroll Payable", account_class: "liability", currency_code: "SAR", is_postable: true },
      { id: "44444444-4444-4444-8444-444444444443", code: "2200", name: "Deductions Payable", account_class: "liability", currency_code: "SAR", is_postable: true },
    ],
    cash_accounts: [{ id: "55555555-5555-4555-8555-555555555551", code: "CSH-SAR", name: "Main Cash", ledger_account_id: "44444444-4444-4444-8444-444444444441", currency_code: "SAR", is_active: true }],
    bank_accounts: [{ id: "66666666-6666-4666-8666-666666666661", code: "BNK-SAR", name: "Main Bank", bank_name: "Mizan Bank", ledger_account_id: "44444444-4444-4444-8444-444444444441", currency_code: "SAR", is_active: true }],
    uoms: [],
    posting_maps: {},
    actor: {
      user_id: "77777777-7777-4777-8777-777777777777",
      username: "hr-test",
      display_name: "HR Test",
      role_code: roleCode,
      permissions,
    },
  };
}

const tenantContext = {
  ...createEmptyTenantContext(),
  accountingEntityId: AE_ID,
  currencyCode: "SAR",
  currencyScale: 2,
  fiscalPeriodId: "33333333-3333-4333-8333-333333333333",
};

const fullPayPermissions = [
  "entity.members.read", "entity.members.manage",
  "account.read",
  "journal_entry.read", "report.cost_margin.read",
  "sales_invoice.margin.read", "item.cost.read",
  "journal_draft.create", "journal_draft.update", "journal_draft.delete",
  "approval.approve", "approval.reject", "journal_entry.post", "payment.post",
];

test("E4 Web M37: employee directory renders bilingual UI and gates compensation with the three canonical permissions", () => {
  const apiClient = new MizanWebApiClient({ baseUrl: "https://api.test.mizancom.example",
    windowOrigin: "https://app.test.mizancom.example",
    allowedOrigins: ["https://api.test.mizancom.example"], bearerToken: "test-token" });
  const ownerContext = makeEntityContext("owner", fullPayPermissions);
  const ownerHtml = renderToStaticMarkup(React.createElement(EmployeesView, {
    locale: "ar", dict: getDictionary("ar"), isOnline: true, tenantContext, entityContext: ownerContext, apiClient,
  }));
  assert.ok(ownerHtml.includes('data-testid="employees-view"'));
  assert.ok(ownerHtml.includes('data-testid="employee-form"'));
  assert.ok(ownerHtml.includes('data-testid="employee-base-salary-input"'));

  const viewerContext = makeEntityContext("viewer", ["entity.members.read"]);
  const viewerHtml = renderToStaticMarkup(React.createElement(EmployeesView, {
    locale: "en", dict: getDictionary("en"), isOnline: true, tenantContext, entityContext: viewerContext, apiClient,
  }));
  assert.ok(viewerHtml.includes('data-testid="employees-view"'));
  assert.equal(viewerHtml.includes('data-testid="employee-form"'), false);
  assert.equal(viewerHtml.includes('data-testid="employee-base-salary-input"'), false);
  assert.ok(viewerHtml.includes('data-testid="employee-search-input"'));
  assert.ok(viewerHtml.includes('placeholder="Search employee code, name or job title"'));

  const incompleteContext = makeEntityContext("admin", [
    "entity.members.read", "entity.members.manage", "sales_invoice.margin.read", "report.cost_margin.read",
  ]);
  const incompleteHtml = renderToStaticMarkup(React.createElement(EmployeesView, {
    locale: "en", dict: getDictionary("en"), isOnline: true, tenantContext, entityContext: incompleteContext, apiClient,
  }));
  assert.equal(incompleteHtml.includes('data-testid="employee-base-salary-input"'), false);
});

test("E4 Web M38: payroll access follows REST read permissions and action permissions, not catalog shorthand", () => {
  const apiClient = new MizanWebApiClient({ baseUrl: "https://api.test.mizancom.example",
    windowOrigin: "https://app.test.mizancom.example",
    allowedOrigins: ["https://api.test.mizancom.example"], bearerToken: "test-token" });
  const accountantContext = makeEntityContext("accountant", fullPayPermissions);
  const accountantHtml = renderToStaticMarkup(React.createElement(PayrollRunsView, {
    locale: "en", dict: getDictionary("en"), isOnline: true, tenantContext, entityContext: accountantContext, apiClient,
  }));
  assert.ok(accountantHtml.includes('data-testid="payroll-runs-view"'));
  assert.ok(accountantHtml.includes('data-testid="payroll-create-form"'));
  assert.ok(accountantHtml.includes('data-testid="payroll-exchange-rate-input"'));

  const viewerContext = makeEntityContext("viewer", ["expense_claim.read"]);
  const viewerHtml = renderToStaticMarkup(React.createElement(PayrollRunsView, {
    locale: "ar", dict: getDictionary("ar"), isOnline: true, tenantContext, entityContext: viewerContext, apiClient,
  }));
  assert.equal(viewerHtml.includes('data-testid="payroll-runs-view"'), false);
  assert.ok(viewerHtml.includes("journal_entry.read"));
  assert.ok(viewerHtml.includes("report.cost_margin.read"));

  const operatorContext = makeEntityContext("operator", ["expense_claim.read", "payment.post"]);
  const operatorHtml = renderToStaticMarkup(React.createElement(PayrollRunsView, {
    locale: "en", dict: getDictionary("en"), isOnline: true, tenantContext, entityContext: operatorContext, apiClient,
  }));
  assert.equal(operatorHtml.includes('data-testid="payroll-runs-view"'), false);
});

test("E4 Web M37/M38: quick jump and universal catalog flags remain in sync (46 true / 14 false)", () => {
  const m37 = WEB_UNIVERSAL_60_MODULES.find((item) => item.code === "M37");
  const m38 = WEB_UNIVERSAL_60_MODULES.find((item) => item.code === "M38");
  const m57 = WEB_UNIVERSAL_60_MODULES.find((item) => item.code === "M57");
  assert.equal(m37?.functional_module_id, 37);
  assert.equal(m37?.isImplemented, true);
  assert.equal(m38?.functional_module_id, 38);
  assert.equal(m38?.isImplemented, true);
  assert.equal(m38?.requiredReadPermission, "expense_claim.read");
  assert.equal(m57?.isImplemented, true);
  assert.equal(WEB_UNIVERSAL_60_MODULES.filter((item) => item.isImplemented).length, 46);
  assert.equal(WEB_UNIVERSAL_60_MODULES.filter((item) => !item.isImplemented).length, 14);
  assert.ok(searchQuickJumpItems("employees").some((item) => item.key === "ledger-employees"));
  assert.ok(searchQuickJumpItems("payroll").some((item) => item.key === "ledger-payroll"));
});

test("E4 M37/M38 preserve ADR-023 Online-Only, CON-13 entity currencies, and exact money strings", () => {
  const employeesSource = readFileSync(new URL("../src/components/e4/EmployeesView.tsx", import.meta.url), "utf8");
  const payrollSource = readFileSync(new URL("../src/components/e4/PayrollRunsView.tsx", import.meta.url), "utf8");
  const apiSource = readFileSync(new URL("../src/api/mizanApiClient.ts", import.meta.url), "utf8");
  assert.match(employeesSource, /entityContext\?\.currencies/);
  assert.match(payrollSource, /entityContext\?\.currencies/);
  assert.doesNotMatch(employeesSource + payrollSource, /["'](?:SAR|USD|YER)["']/);
  assert.doesNotMatch(employeesSource + payrollSource, /\b(?:indexedDB|IDBDatabase|localStorage|financialOutbox|financial_outbox)\b/i);
  assert.match(apiSource, /base_salary_minor: string/);
  assert.match(apiSource, /exchange_rate: string/);
  assert.match(payrollSource, /BigInt\(/);
  assert.doesNotMatch(employeesSource + payrollSource, /\b(?:Number|parseFloat)\s*\(/);
});

test("M37 command client sends central command envelope and idempotency/hash headers", async () => {
  let observedUrl = "";
  let observedInit: RequestInit | undefined;
  const apiClient = new MizanWebApiClient({
    baseUrl: "https://api.test.mizancom.example",
    windowOrigin: "https://app.test.mizancom.example",
    allowedOrigins: ["https://api.test.mizancom.example"],
    bearerToken: "test-token",
    isOnline: () => true,
    fetchImpl: async (input: RequestInfo | URL, init?: RequestInit) => {
      observedUrl = String(input);
      observedInit = init;
      return new Response(JSON.stringify({
        ok: true,
        data: { id: "88888888-8888-4888-8888-888888888888", employee_code: "EMP-TEST", full_name: "Test Employee" },
        meta: {},
      }), { status: 201, headers: { "content-type": "application/json" } });
    },
  });
  const result = await apiClient.createEmployee(AE_ID, {
    employee_code: "EMP-TEST",
    full_name: "Test Employee",
    currency_code: "SAR",
    base_salary_minor: "250000",
    hire_date: "2027-07-01",
  });
  assert.equal(result.ok, true);
  assert.ok(observedUrl.endsWith("/api/v1/entities/" + AE_ID + "/employees"));
  assert.equal(observedInit?.method, "POST");
  const headers = new Headers(observedInit?.headers);
  assert.ok(headers.get("Idempotency-Key"));
  assert.ok(headers.get("X-Request-Hash"));
  const body = JSON.parse(String(observedInit?.body)) as {
    readonly command_id?: string;
    readonly execution_mode?: string;
    readonly schema_version?: number;
    readonly payload?: { readonly base_salary_minor?: string };
  };
  assert.ok(body.command_id);
  assert.equal(body.execution_mode, "CLOUD_LINKED_ONLINE_CENTRAL");
  assert.equal(body.schema_version, 1);
  assert.equal(body.payload?.base_salary_minor, "250000");
});


test("M38 disbursement client sends the M28 payload in the central command envelope", async () => {
  let observedUrl = "";
  let observedInit: RequestInit | undefined;
  const apiClient = new MizanWebApiClient({
    baseUrl: "https://api.test.mizancom.example",
    windowOrigin: "https://app.test.mizancom.example",
    allowedOrigins: ["https://api.test.mizancom.example"],
    bearerToken: "test-token",
    isOnline: () => true,
    fetchImpl: async (input: RequestInfo | URL, init?: RequestInit) => {
      observedUrl = String(input);
      observedInit = init;
      return new Response(JSON.stringify({
        ok: true,
        data: {
          id: "88888888-8888-4888-8888-888888888888",
          payment_id: "99999999-9999-4999-8999-999999999999",
          payment_document_number: "PAY-TEST-0001",
          journal_entry_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          disbursement_amount_minor: "80000",
          paid_total_minor: "80000",
          disbursement_status: "partially_paid",
        },
        meta: {},
      }), { status: 201, headers: { "content-type": "application/json" } });
    },
  });
  const runId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const result = await apiClient.disbursePayrollRun(AE_ID, runId, {
    payment_date: "2027-07-15",
    exchange_rate: "1.000000",
    payment_source_type: "cash",
    cash_account_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    payment_method: "cash",
    allocations: [{
      payroll_line_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      amount_minor: "80000",
    }],
  });
  assert.equal(result.ok, true);
  assert.ok(observedUrl.endsWith("/api/v1/entities/" + AE_ID + "/payroll-runs/" + runId + "/disburse"));
  assert.equal(observedInit?.method, "POST");
  const headers = new Headers(observedInit?.headers);
  assert.ok(headers.get("Idempotency-Key"));
  assert.ok(headers.get("X-Request-Hash"));
  const body = JSON.parse(String(observedInit?.body)) as {
    readonly command_id?: string;
    readonly execution_mode?: string;
    readonly schema_version?: number;
    readonly payload?: {
      readonly payment_date?: string;
      readonly exchange_rate?: string;
      readonly allocations?: readonly { readonly payroll_line_id: string; readonly amount_minor: string }[];
      readonly [key: string]: unknown;
    };
  };
  assert.ok(body.command_id);
  assert.equal(body.execution_mode, "CLOUD_LINKED_ONLINE_CENTRAL");
  assert.equal(body.schema_version, 1);
  assert.equal(body.payload?.payment_date, "2027-07-15");
  assert.equal(body.payload?.exchange_rate, "1.000000");
  assert.equal(body.payload?.allocations?.[0]?.amount_minor, "80000");
  assert.equal(Object.prototype.hasOwnProperty.call(body.payload ?? {}, "idempotency_key"), false);
});
