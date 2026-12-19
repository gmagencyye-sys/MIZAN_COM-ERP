import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  formatDomainCodeLabel,
  getDictionary,
} from "../src/domain/i18n";
import {
  createEmptyTenantContext,
  type ActiveTenantContext,
} from "../src/domain/onlineOnlyGuard";
import {
  MizanWebApiClient,
  type AuditEventRecord,
  type Batch3BankAccount,
  type Batch3CashAccount,
  type Batch3ExpenseClaim,
  type Batch3FiscalPeriodDetail,
  type Batch3FixedAsset,
  type Batch3FxRevaluationBatch,
  type SubledgerReconciliationReport,
} from "../src/api/mizanApiClient";
import { EmptyOrErrorState } from "../src/components/ui/EmptyOrErrorState";
import {
  summarizeAmountsByCurrencyBigInt,
  TableSummaryBar,
} from "../src/components/ui/TableSummaryBar";
import { ActionHintButton, InlineImpactNote } from "../src/components/ui/ActionHintButton";
import { DocumentStatusBadge } from "../src/components/ui/DocumentStatusBadge";
import { FixedAssetsView } from "../src/components/batch3/FixedAssetsView";
import { FxRatesRevalView } from "../src/components/batch3/FxRatesRevalView";
import { PeriodCloseView } from "../src/components/batch3/PeriodCloseView";
import { ExpenseClaimsView } from "../src/components/batch3/ExpenseClaimsView";
import {
  EMPTY_TREASURY_BUNDLE,
  TreasuryBankReconView,
} from "../src/components/batch3/TreasuryBankReconView";
import { GovernanceRbacView } from "../src/components/GovernanceRbacView";
import { ReconciliationView } from "../src/components/ReconciliationView";
import { NotificationsCenterView } from "../src/components/notifications/NotificationsCenterView";

function makeClient() {
  return new MizanWebApiClient({
    baseUrl: "http://localhost:8787",
    isOnline: () => true,
  });
}

function makeTenantContext(overrides: Partial<ActiveTenantContext> = {}): ActiveTenantContext {
  return {
    ...createEmptyTenantContext(),
    workspaceId: "ws-1",
    accountingEntityId: "ae-1",
    accountingEntityName: "Test Company",
    fiscalPeriodId: "fp-1",
    currencyCode: "EUR",
    currencyScale: 2,
    actorRoleCode: "owner",
    actorPermissions: [],
    ...overrides,
  };
}

test("Batch 3.1: formatDomainCodeLabel translates known codes and never leaks unknown SNAKE_CASE codes", () => {
  const known = [
    "BATCH_EXPIRING",
    "STOCK_LOW",
    "APPROVAL_PENDING",
    "posted",
    "draft",
    "reversed",
    "fiscal_period.lock",
    "proposed",
    "capitalized",
    "disposed",
    "reimbursed",
    "unreconciled_fail_closed",
  ];
  for (const code of known) {
    const ar = formatDomainCodeLabel(code, "ar");
    const en = formatDomainCodeLabel(code, "en");
    assert.ok(ar.length > 0, `Empty AR label for ${code}`);
    assert.ok(en.length > 0, `Empty EN label for ${code}`);
    assert.equal(ar.includes("_"), false, `AR leaked underscore for ${code}: ${ar}`);
    assert.equal(en.includes("_"), false, `EN leaked underscore for ${code}: ${en}`);
  }

  const mysteryAr = formatDomainCodeLabel("SOME_MYSTERY_CODE", "ar");
  const mysteryEn = formatDomainCodeLabel("SOME_MYSTERY_CODE", "en");
  assert.equal(mysteryAr.includes("SOME_MYSTERY_CODE"), false);
  assert.equal(mysteryAr.includes("_"), false);
  assert.equal(mysteryEn.includes("SOME_MYSTERY_CODE"), false);
  assert.equal(mysteryEn.includes("_"), false);
  assert.equal(mysteryEn, "Some Mystery Code");
});

test("Batch 3.2: EmptyOrErrorState strictly separates loading, error (with Retry), no_context, empty, and filtered-empty", () => {
  const loadingHtml = renderToStaticMarkup(
    React.createElement(EmptyOrErrorState, { state: "loading", locale: "ar" })
  );
  assert.ok(loadingHtml.includes('data-testid="view-state-loading"'));
  assert.ok(loadingHtml.includes('role="status"'));

  const errorHtml = renderToStaticMarkup(
    React.createElement(EmptyOrErrorState, {
      state: "error",
      locale: "ar",
      errorMessage: "HTTP 500 (INTERNAL): Server failure",
      onRetry: () => undefined,
    })
  );
  assert.ok(errorHtml.includes('data-testid="view-state-error"'));
  assert.ok(errorHtml.includes('role="alert"'));
  assert.ok(errorHtml.includes("HTTP 500"));
  assert.ok(errorHtml.includes('data-testid="state-retry-btn"'));

  const noCtxHtml = renderToStaticMarkup(
    React.createElement(EmptyOrErrorState, { state: "no_context", locale: "ar" })
  );
  assert.ok(noCtxHtml.includes('data-testid="view-state-no-context"'));

  const emptyHtml = renderToStaticMarkup(
    React.createElement(EmptyOrErrorState, { state: "empty", locale: "ar" })
  );
  assert.ok(emptyHtml.includes('data-testid="view-state-empty"'));
  assert.equal(emptyHtml.includes('data-testid="state-clear-filters-btn"'), false);

  const filteredHtml = renderToStaticMarkup(
    React.createElement(EmptyOrErrorState, {
      state: "empty",
      locale: "ar",
      isFiltered: true,
      onClearFilters: () => undefined,
    })
  );
  assert.ok(filteredHtml.includes('data-testid="view-state-empty-filtered"'));
  assert.ok(filteredHtml.includes('data-testid="state-clear-filters-btn"'));
});

test("Batch 3.3: TableSummaryBar and summarizeAmountsByCurrencyBigInt keep currencies separate with exact BigInt precision", () => {
  const big1 = "900719925474099300"; // beyond Number.MAX_SAFE_INTEGER
  const big2 = "700";
  const totals = summarizeAmountsByCurrencyBigInt([
    { currencyCode: "EUR", minor: big1, scale: 2 },
    { currencyCode: "EUR", minor: big2, scale: 2 },
    { currencyCode: "JPY", minor: "5000", scale: 0 },
  ]);

  assert.equal(totals.length, 2);
  assert.equal(totals[0]?.currencyCode, "EUR");
  assert.equal(totals[0]?.totalMinor, 900719925474100000n);
  assert.equal(totals[1]?.currencyCode, "JPY");
  assert.equal(totals[1]?.totalMinor, 5000n);

  const html = renderToStaticMarkup(
    React.createElement(TableSummaryBar, {
      locale: "ar",
      loadedCount: 3,
      filteredCount: 3,
      currencyAmounts: [
        { currencyCode: "EUR", minor: big1, scale: 2 },
        { currencyCode: "EUR", minor: big2, scale: 2 },
        { currencyCode: "JPY", minor: "5000", scale: 0 },
      ],
      isPartialServerSet: true,
    })
  );
  assert.ok(html.includes('data-testid="table-summary-total-EUR"'));
  assert.ok(html.includes('data-testid="table-summary-total-JPY"'));
  assert.ok(html.includes('data-testid="table-summary-multicurrency-notice"'));
  assert.ok(html.includes("9,007,199,254,741,000.00 EUR"));
  assert.ok(html.includes("5,000 JPY"));
});

test("Batch 3.4: ActionHintButton links real disabled state to visible reason via aria-describedby and title", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      "div",
      null,
      React.createElement(ActionHintButton, {
        type: "button",
        testId: "sample-post-btn",
        disabled: true,
        disabledReason: "يتطلب اتصالاً نشطاً بالإنترنت لتنفيذ هذا الإجراء.",
        hintId: "sample-post-hint",
        children: "ترحيل",
      }),
      React.createElement(InlineImpactNote, {
        text: "الترحيل يثبّت القيد نهائياً",
        tone: "warning",
        testId: "sample-impact-note",
      })
    )
  );
  assert.ok(html.includes('disabled=""') || html.includes("disabled"));
  assert.ok(html.includes('aria-describedby="sample-post-hint"'));
  assert.ok(html.includes('id="sample-post-hint"'));
  assert.ok(html.includes('data-testid="sample-post-btn-reason"'));
  assert.ok(html.includes('title="يتطلب اتصالاً نشطاً بالإنترنت لتنفيذ هذا الإجراء."'));
  assert.ok(html.includes('data-testid="sample-impact-note"'));
});

test("Batch 3.5: DocumentStatusBadge supports all Batch 3 status tokens without leaking underscores", () => {
  for (const status of [
    "proposed",
    "capitalized",
    "disposed",
    "calculated",
    "preview",
    "reimbursed",
    "reopened",
    "reconciled",
    "unreconciled_fail_closed",
  ]) {
    const arHtml = renderToStaticMarkup(
      React.createElement(DocumentStatusBadge, { status, locale: "ar" })
    );
    const enHtml = renderToStaticMarkup(
      React.createElement(DocumentStatusBadge, { status, locale: "en" })
    );
    const arText = arHtml.replace(/<[^>]+>/g, "");
    const enText = enHtml.replace(/<[^>]+>/g, "");
    assert.equal(arText.includes("_"), false, `AR badge leaked underscore for ${status}`);
    assert.equal(enText.includes("_"), false, `EN badge leaked underscore for ${status}`);
    assert.notEqual(arText, "غير محددة", `AR badge fell back to unknown for ${status}`);
    assert.notEqual(enText, "Unknown", `EN badge fell back to unknown for ${status}`);
  }
});

test("Batch 3.6: Arabic SSR renders of Batch 3 views contain zero hardcoded English table headers", () => {
  const apiClient = makeClient();
  const tenantContext = makeTenantContext();
  const sampleAsset: Batch3FixedAsset = {
    id: "fa-1",
    asset_code: "FA-001",
    name: "خادم رئيسي",
    category_id: "cat-1",
    acquisition_date: "2026-01-10",
    in_service_date: "2026-01-10",
    status: "proposed",
    acquisition_cost_minor: "100000",
    acquisition_cost_base_minor: "100000",
    accumulated_depreciation_base_minor: "0",
    net_book_value_base_minor: "100000",
    currency_code: "EUR",
    useful_life_months: 36,
    salvage_value_minor: "0",
    source_type: "manual",
    source_id: null,
    capitalization_je_id: null,
  };
  const samplePeriod: Batch3FiscalPeriodDetail = {
    id: "fp-1",
    code: "2026-04",
    name: "أبريل 2026",
    start_date: "2026-04-01",
    end_date: "2026-04-30",
    status: "open",
    close_type: null,
    close_version: 0,
    closed_at_utc: null,
    version: "1",
    pending_reopen_requests: [],
  };
  const sampleExpense: Batch3ExpenseClaim = {
    id: "exp-1",
    document_number: "EXP-001",
    fiscal_period_id: "fp-1",
    expense_date: "2026-04-12",
    payee_name: "مورد صيانة",
    payment_source_type: "payable",
    currency_code: "EUR",
    exchange_rate: "1.000000",
    subtotal_minor: "25000",
    tax_minor: "0",
    total_minor: "25000",
    total_base_minor: "25000",
    recoverable_tax_minor: "0",
    status: "submitted",
    duplicate_warning: false,
    journal_entry_id: null,
    reversal_of_id: null,
  };
  const sampleReval: Batch3FxRevaluationBatch = {
    id: "fxr-1",
    document_number: "FXR-001",
    fiscal_period_id: "fp-1",
    revaluation_date: "2026-04-30",
    exchange_rate_date: "2026-04-30",
    status: "calculated",
    reversal_policy: "auto_next_period",
    total_gain_loss_base_minor: "1500",
    journal_entry_id: null,
    reversal_of_id: null,
  };
  const sampleCash: Batch3CashAccount = {
    id: "ca-1",
    code: "CASH-1",
    name: "الصندوق الرئيسي",
    currency_code: "EUR",
    site_id: null,
    opening_balance_minor: "50000",
    current_balance_minor: "50000",
    ledger_account_id: "acc-1",
    is_active: true,
    version: "1",
  };
  const sampleBank: Batch3BankAccount = {
    id: "ba-1",
    code: "BNK-1",
    name: "البنك الجاري",
    bank_name: "البنك التجاري",
    iban_masked: null,
    currency_code: "EUR",
    site_id: null,
    opening_balance_minor: "200000",
    current_balance_minor: "200000",
    ledger_account_id: "acc-2",
    is_active: true,
    version: "1",
  };

  const faHtml = renderToStaticMarkup(
    React.createElement(FixedAssetsView, {
      locale: "ar",
      isOnline: true,
      tenantContext,
      entityContext: null,
      apiClient,
      categories: [],
      assets: [sampleAsset],
      depreciationRuns: [],
      reconReport: null,
      cashAccounts: [sampleCash],
      bankAccounts: [sampleBank],
      onRefreshAll: async () => undefined,
    })
  );
  const fxHtml = renderToStaticMarkup(
    React.createElement(FxRatesRevalView, {
      locale: "ar",
      isOnline: true,
      tenantContext,
      entityContext: null,
      apiClient,
      exchangeRates: [],
      proposals: [],
      revaluations: [sampleReval],
      onRefreshAll: async () => undefined,
    })
  );
  const pcHtml = renderToStaticMarkup(
    React.createElement(PeriodCloseView, {
      locale: "ar",
      isOnline: true,
      tenantContext,
      apiClient,
      periods: [samplePeriod],
      onRefreshAll: async () => undefined,
    })
  );
  const expHtml = renderToStaticMarkup(
    React.createElement(ExpenseClaimsView, {
      locale: "ar",
      isOnline: true,
      tenantContext,
      entityContext: null,
      apiClient,
      expenses: [sampleExpense],
      cashAccounts: [sampleCash],
      bankAccounts: [sampleBank],
      onRefreshAll: async () => undefined,
    })
  );
  const trHtml = renderToStaticMarkup(
    React.createElement(TreasuryBankReconView, {
      locale: "ar",
      isOnline: true,
      tenantContext,
      entityContext: null,
      apiClient,
      data: { ...EMPTY_TREASURY_BUNDLE, cashAccounts: [sampleCash], bankAccounts: [sampleBank] },
      onRefreshAll: async () => undefined,
    })
  );

  for (const [label, html] of [
    ["FixedAssetsView", faHtml],
    ["FxRatesRevalView", fxHtml],
    ["PeriodCloseView", pcHtml],
    ["ExpenseClaimsView", expHtml],
    ["TreasuryBankReconView", trHtml],
  ] as const) {
    for (const forbiddenHeader of [
      ">Code</th>",
      ">Name</th>",
      ">Status</th>",
      ">Cost</th>",
      ">Accum. Depr</th>",
      ">Actions</th>",
      ">Pair</th>",
      ">Doc #</th>",
      ">Close Ver.</th>",
      ">Range</th>",
    ]) {
      assert.equal(
        html.includes(forbiddenHeader),
        false,
        `${label} leaked English header ${forbiddenHeader} in AR mode`
      );
    }
  }

  // Hidden E2E status token preserved on PeriodCloseView
  assert.ok(pcHtml.includes('data-testid="period-status-2026-04"'));
  assert.ok(pcHtml.includes("open"));
  // Empty proposals in FxRatesRevalView shows explicit empty state instead of header-only table
  assert.ok(fxHtml.includes('data-testid="fx-proposals-empty"'));
});

test("Batch 3.7: GovernanceRbacView Audit Log humanizes actions while preserving exact actor_user_id", () => {
  const dict = getDictionary("ar");
  const sampleEvent: AuditEventRecord = {
    id: "evt-12345678-aaaa",
    action_type: "fiscal_period.lock",
    target_table: "fiscal_periods",
    target_id: "fp-99887766-bbbb",
    actor_user_id: "uid_exact_actor_001",
    created_at: "2026-04-30T10:20:30.000Z",
  };
  const html = renderToStaticMarkup(
    React.createElement(GovernanceRbacView, {
      locale: "ar",
      dict,
      rbacCatalog: null,
      auditEvents: [sampleEvent],
      hasContext: true,
    })
  );
  assert.ok(html.includes("قفل نهائي لفترة مالية"));
  assert.ok(html.includes("uid_exact_actor_001"));
  assert.ok(html.includes("2026-04-30 10:20:30 UTC"));
  assert.ok(html.includes("<details"));
  assert.equal(html.includes(">Action</th>"), false);
  assert.equal(html.includes(">Actor</th>"), false);
  assert.ok(html.includes("نوع العملية"));
  assert.ok(html.includes("المنفّذ"));
  // Export disabled button reason visible when no audit rows
  const emptyHtml = renderToStaticMarkup(
    React.createElement(GovernanceRbacView, {
      locale: "ar",
      dict,
      rbacCatalog: null,
      auditEvents: [],
      loadError: "HTTP 403 (FORBIDDEN): Missing permission",
      onRetryAudit: () => undefined,
      hasContext: true,
    })
  );
  assert.ok(emptyHtml.includes('data-testid="audit-error"'));
  assert.ok(emptyHtml.includes('data-testid="state-retry-btn"'));
  assert.ok(emptyHtml.includes('data-testid="audit-export-csv-btn-reason"'));
});

test("Batch 3.8: ReconciliationView preserves hidden E2E RECONCILED token and separates error state", () => {
  const dict = getDictionary("ar");
  const tenantContext = makeTenantContext();
  const report: SubledgerReconciliationReport = {
    accounting_entity_id: "ae-1",
    generated_at_utc: "2026-04-30T00:00:00.000Z",
    overall_status: "RECONCILED",
    rows: [
      {
        subledger_code: "AR",
        control_account_mapped: true,
        subledger_minor: "10000",
        gl_minor: "10000",
        variance_minor: "0",
        reconciled: true,
        fail_closed_reason: null,
      },
    ],
  };
  const okHtml = renderToStaticMarkup(
    React.createElement(ReconciliationView, {
      locale: "ar",
      dict,
      isOnline: true,
      tenantContext,
      report,
      onRunReconciliation: async () => undefined,
    })
  );
  assert.ok(okHtml.includes('data-testid="recon-overall-status"'));
  assert.ok(okHtml.includes("RECONCILED"));
  assert.ok(okHtml.includes("الذمم المدينة"));
  assert.ok(okHtml.includes("0.00 EUR"));

  const errHtml = renderToStaticMarkup(
    React.createElement(ReconciliationView, {
      locale: "ar",
      dict,
      isOnline: false,
      tenantContext,
      report: null,
      loadError: "HTTP 503 (OFFLINE): Network down",
      onRunReconciliation: async () => undefined,
    })
  );
  assert.ok(errHtml.includes('data-testid="recon-error"'));
  assert.ok(errHtml.includes('data-testid="recon-refresh-btn-reason"'));
  assert.ok(errHtml.includes('data-testid="recon-export-csv-btn-reason"'));
});

test("Batch 3.9: NotificationsCenterView translates category options while keeping exact option values", () => {
  const dict = getDictionary("ar");
  const html = renderToStaticMarkup(
    React.createElement(NotificationsCenterView, {
      locale: "ar",
      dict,
      isOnline: true,
      apiClient: makeClient(),
      accountingEntityId: "ae-1",
      hasBootstrappedWorkspace: true,
    })
  );
  assert.ok(html.includes('value="BATCH_EXPIRING"'));
  assert.ok(html.includes("قرب انتهاء صلاحية دفعة"));
  assert.equal(html.includes(">BATCH_EXPIRING</option>"), false);
  assert.ok(html.includes("نقص مخزون"));
});

test("Batch 3.10: CON-13 zero hardcoded default currency literals in web-app/src/", () => {
  const srcDir = path.resolve(process.cwd(), "src");
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) {
        const content = fs.readFileSync(full, "utf8");
        if (/'USD'|"USD"|'SAR'|"SAR"/.test(content)) {
          offenders.push(path.relative(srcDir, full));
        }
      }
    }
  };
  walk(srcDir);
  assert.deepEqual(offenders, [], `CON-13 violation in: ${offenders.join(", ")}`);
});
