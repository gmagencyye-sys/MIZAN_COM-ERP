import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getDictionary, type LocaleCode } from "../src/domain/i18n";
import {
  computeExecutiveAnalytics,
  computeExecutiveKpis,
  getRoleFocusMetadata,
  resolveRoleDashboardFocus,
} from "../src/domain/executiveMetrics";
import {
  createEmptyTenantContext,
  type ActiveTenantContext,
} from "../src/domain/onlineOnlyGuard";
import {
  MizanWebApiClient,
  type Batch3BankAccount,
  type Batch3ExpenseClaim,
  type Batch3FiscalPeriodDetail,
  type Batch3FixedAsset,
  type O2cCustomer,
  type O2cItem,
  type O2cSalesInvoice,
  type P2pSupplier,
  type P2pSupplierInvoice,
  type SubledgerReconciliationReport,
} from "../src/api/mizanApiClient";
import { ExecutiveChartsPanel } from "../src/components/ui/ExecutiveChartsPanel";
import {
  buildGlobalSearchResults,
  GlobalSearchModal,
} from "../src/components/ui/GlobalSearchModal";
import { WorkflowNextStepBar } from "../src/components/ui/WorkflowNextStepBar";
import { DataTableToolbar } from "../src/components/ui/DataTableToolbar";
import { LayoutShell } from "../src/components/LayoutShell";
import { OverviewView } from "../src/components/OverviewView";
import { JournalLedgerView } from "../src/components/JournalLedgerView";
import { PeriodCloseView } from "../src/components/batch3/PeriodCloseView";
import { O2cWorkspaceView, type O2cDataBundle } from "../src/components/o2c/O2cWorkspaceView";
import {
  P2pInventoryWorkspaceView,
  type P2pDataBundle,
} from "../src/components/p2p/P2pInventoryWorkspaceView";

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
    accountingEntityName: "شركة الميزان التجارية",
    fiscalPeriodId: "fp-1",
    currencyCode: "EUR",
    currencyScale: 2,
    actorRoleCode: "owner",
    actorPermissions: [],
    ...overrides,
  };
}

function extractTestIds(html: string): string[] {
  const ids: string[] = [];
  const regex = /data-testid="([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    ids.push(match[1]);
  }
  return ids;
}

function assertUniqueTestIds(html: string, label: string): void {
  const ids = extractTestIds(html);
  const counts = new Map<string, number>();
  for (const id of ids) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const duplicates = [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([id, count]) => `${id} (x${count})`);
  assert.deepEqual(
    duplicates,
    [],
    `[${label}] Duplicate data-testid attributes detected: ${duplicates.join(", ")}`
  );
}

const sampleSalesInvoices: readonly O2cSalesInvoice[] = [
  {
    id: "sinv-1",
    document_number: "SINV-2026-001",
    status: "posted",
    is_validated: true,
    validated_at_utc: "2026-04-10T00:00:00.000Z",
    party_id: "cust-1",
    customer_name: "شركة النور للتجارة",
    fiscal_period_id: "fp-1",
    site_id: null,
    issue_date: "2026-04-10",
    due_date: "2026-05-10",
    currency_code: "EUR",
    exchange_rate: "1.000000",
    subtotal_minor: "10000",
    tax_total_minor: "0",
    grand_total_minor: "10000",
    base_amount_minor: "10000",
    returned_total_minor: "0",
    allocated_total_minor: "2500",
    outstanding_minor: "7500",
    journal_entry_id: "je-1",
    version: 1,
    notes: null,
    created_at_utc: "2026-04-10T00:00:00.000Z",
  },
  {
    id: "sinv-2",
    document_number: "SINV-2026-002",
    status: "posted",
    is_validated: true,
    validated_at_utc: "2026-04-11T00:00:00.000Z",
    party_id: "cust-1",
    customer_name: "شركة النور للتجارة",
    fiscal_period_id: "fp-1",
    site_id: null,
    issue_date: "2026-04-11",
    due_date: "2026-05-11",
    currency_code: "GBP",
    exchange_rate: "1.150000",
    subtotal_minor: "5000",
    tax_total_minor: "0",
    grand_total_minor: "5000",
    base_amount_minor: "5750",
    returned_total_minor: "0",
    allocated_total_minor: "0",
    outstanding_minor: "5000",
    journal_entry_id: "je-2",
    version: 1,
    notes: null,
    created_at_utc: "2026-04-11T00:00:00.000Z",
  },
  {
    id: "sinv-3",
    document_number: "SINV-2026-003",
    status: "draft",
    is_validated: false,
    validated_at_utc: null,
    party_id: "cust-1",
    customer_name: "شركة النور للتجارة",
    fiscal_period_id: "fp-1",
    site_id: null,
    issue_date: "2026-04-12",
    due_date: "2026-05-12",
    currency_code: "EUR",
    exchange_rate: "1.000000",
    subtotal_minor: "3000",
    tax_total_minor: "0",
    grand_total_minor: "3000",
    base_amount_minor: "3000",
    returned_total_minor: "0",
    allocated_total_minor: "0",
    outstanding_minor: "3000",
    journal_entry_id: null,
    version: 1,
    notes: null,
    created_at_utc: "2026-04-12T00:00:00.000Z",
  },
];

const sampleSupplierInvoices: readonly P2pSupplierInvoice[] = [
  {
    id: "pinv-1",
    document_number: "PINV-2026-001",
    party_link_id: "sup-1",
    supplier_name: "مورد التجهيزات الحديثة",
    fiscal_period_id: "fp-1",
    supplier_reference: "SUP-REF-1",
    issue_date: "2026-04-06",
    due_date: "2026-05-06",
    currency_code: "EUR",
    subtotal_minor: "6000",
    tax_total_minor: "0",
    grand_total_minor: "6000",
    outstanding_minor: "4000",
    status: "posted",
    workflow_status: "posted",
    match_status: "matched",
    match_exceptions: [],
    journal_entry_id: "je-p1",
    version: 1,
    created_at_utc: "2026-04-06T00:00:00.000Z",
  },
];

const sampleExpenses: readonly Batch3ExpenseClaim[] = [
  {
    id: "exp-1",
    document_number: "EXP-2026-001",
    fiscal_period_id: "fp-1",
    expense_date: "2026-04-14",
    payee_name: "صيانة مركبات",
    payment_source_type: "cash",
    currency_code: "EUR",
    exchange_rate: "1.000000",
    subtotal_minor: "1500",
    tax_minor: "0",
    recoverable_tax_minor: "0",
    total_minor: "1500",
    total_base_minor: "1500",
    status: "posted",
    duplicate_warning: false,
    journal_entry_id: "je-e1",
    reversal_of_id: null,
  },
];

const sampleRecon: SubledgerReconciliationReport = {
  accounting_entity_id: "ae-1",
  generated_at_utc: "2026-04-30T00:00:00.000Z",
  overall_status: "RECONCILED",
  rows: [
    {
      subledger_code: "CASH",
      control_account_mapped: true,
      subledger_minor: "55000",
      gl_minor: "55000",
      variance_minor: "0",
      reconciled: true,
      fail_closed_reason: null,
    },
  ],
};

test("Batch 5.1: Executive BigInt analytics split multi-currency totals without mixing and compute honest zero state", () => {
  const emptyKpis = computeExecutiveKpis({
    currencyCode: "EUR",
    currencyScale: 2,
    salesInvoices: [],
    supplierInvoices: [],
    expenses: [],
    reconciliationReport: null,
    customersCount: 0,
    suppliersCount: 0,
    itemsCount: 0,
  });
  const emptyAnalytics = computeExecutiveAnalytics({
    kpis: emptyKpis,
    salesInvoices: [],
    supplierInvoices: [],
    expenses: [],
  });
  assert.equal(emptyAnalytics.hasChartData, false);
  assert.equal(emptyAnalytics.hasMultiCurrency, false);
  assert.equal(emptyAnalytics.salesBaseMinor, 0n);
  assert.equal(emptyAnalytics.purchasesAndExpensesBaseMinor, 0n);
  assert.equal(emptyAnalytics.cashAndBankPositionMinor, null);

  const kpis = computeExecutiveKpis({
    currencyCode: "EUR",
    currencyScale: 2,
    salesInvoices: sampleSalesInvoices,
    supplierInvoices: sampleSupplierInvoices,
    expenses: sampleExpenses,
    reconciliationReport: sampleRecon,
    customersCount: 1,
    suppliersCount: 1,
    itemsCount: 1,
  });
  const analytics = computeExecutiveAnalytics({
    kpis,
    salesInvoices: sampleSalesInvoices,
    supplierInvoices: sampleSupplierInvoices,
    expenses: sampleExpenses,
  });

  assert.equal(analytics.hasChartData, true);
  assert.equal(analytics.hasMultiCurrency, true);
  assert.deepEqual(analytics.distinctCurrencies, ["EUR", "GBP"]);
  // Posted EUR (10000) + base_amount_minor for GBP invoice (5750) = 15750n
  assert.equal(analytics.salesBaseMinor, 15750n);
  // Posted EUR bill (6000) + posted expense (1500) = 7500n
  assert.equal(analytics.purchasesAndExpensesBaseMinor, 7500n);
  assert.deepEqual(analytics.salesByCurrency, [
    { currencyCode: "EUR", minor: 10000n },
    { currencyCode: "GBP", minor: 5000n },
  ]);
  assert.equal(analytics.salesStatus.posted, 2);
  assert.equal(analytics.salesStatus.draft, 1);
  assert.equal(analytics.cashAndBankPositionMinor, 55000n);
});

test("Batch 5.2: ExecutiveChartsPanel renders all 3 SVG charts + multi-currency panel and honest zero state", () => {
  const kpis = computeExecutiveKpis({
    currencyCode: "EUR",
    currencyScale: 2,
    salesInvoices: sampleSalesInvoices,
    supplierInvoices: sampleSupplierInvoices,
    expenses: sampleExpenses,
    reconciliationReport: sampleRecon,
    customersCount: 1,
    suppliersCount: 1,
    itemsCount: 1,
  });
  const analytics = computeExecutiveAnalytics({
    kpis,
    salesInvoices: sampleSalesInvoices,
    supplierInvoices: sampleSupplierInvoices,
    expenses: sampleExpenses,
  });

  for (const locale of ["ar", "en"] as const satisfies readonly LocaleCode[]) {
    const html = renderToStaticMarkup(
      React.createElement(ExecutiveChartsPanel, { locale, analytics })
    );
    assertUniqueTestIds(html, `ExecutiveChartsPanel:${locale}`);
    assert.ok(html.includes('data-testid="executive-charts-panel"'));
    assert.ok(html.includes('data-testid="chart-sales-vs-spend"'));
    assert.ok(html.includes('data-testid="chart-liquidity-position"'));
    assert.ok(html.includes('data-testid="chart-doc-statuses"'));
    assert.ok(html.includes('data-testid="charts-multicurrency-breakdown"'));
    assert.ok(html.includes("<svg"));
    assert.ok(html.includes("157.50 EUR"));
    assert.ok(html.includes("50.00 GBP"));
  }
});

test("Batch 5.3: Role-aware dashboard focus resolves metadata cleanly for Accountant, Sales, Purchasing, and Owner", () => {
  assert.equal(resolveRoleDashboardFocus("accountant"), "accounting");
  assert.equal(resolveRoleDashboardFocus("operator"), "sales");
  assert.equal(resolveRoleDashboardFocus("warehouse"), "purchasing");
  assert.equal(resolveRoleDashboardFocus("owner"), "executive");

  const accMetaAr = getRoleFocusMetadata("accounting", "ar");
  assert.equal(accMetaAr.prioritizedKpis[0], "liquidity");
  assert.equal(accMetaAr.prioritizedActions[0], "new-journal-entry");

  const salesMetaEn = getRoleFocusMetadata("sales", "en");
  assert.equal(salesMetaEn.prioritizedKpis[0], "sales");
  assert.equal(salesMetaEn.prioritizedActions[0], "new-sales-invoice");
});

test("Batch 5.4: GlobalSearchModal & buildGlobalSearchResults match screens and loaded records cleanly", () => {
  const customers: O2cCustomer[] = [
    {
      id: "c1",
      party_identity_id: "pi1",
      accounting_entity_id: "ae-1",
      code: "C-100",
      display_name: "مؤسسة الأفق",
      party_role: "customer",
      tax_number: "TX-900",
      phone: null,
      email: null,
      credit_limit_minor: "0",
      payment_terms_days: 30,
      ar_account_id: "acc-ar",
      notes: null,
      is_active: true,
      version: 1,
      created_at_utc: "2026-04-01T00:00:00.000Z",
      updated_at_utc: "2026-04-01T00:00:00.000Z",
    },
  ];
  const suppliers: P2pSupplier[] = [
    {
      id: "s1",
      workspace_party_id: "wp1",
      accounting_entity_id: "ae-1",
      code: "S-200",
      display_name: "مورد التجهيزات الحديثة",
      party_kind: "supplier",
      supplier_status: "active",
      is_active: true,
      tax_number: null,
      phone: null,
      email: null,
      address_text: null,
      currency_code: "EUR",
      payment_terms_days: 30,
      ap_account_id: "acc-ap",
      control_account_id: "acc-ap",
      duplicate_tax_review_flag: false,
      duplicate_tax_review_note: null,
      open_payable_minor: "0",
      open_invoice_count: 0,
      notes: null,
      version: 1,
      created_at_utc: "2026-04-01T00:00:00.000Z",
      updated_at_utc: "2026-04-01T00:00:00.000Z",
    },
  ];
  const items: O2cItem[] = [
    {
      id: "it-1",
      accounting_entity_id: "ae-1",
      sku: "SKU-LAPTOP",
      name: "حاسوب محمول",
      item_type: "stock",
      uom_id: "u1",
      uom_code: "PCS",
      unit_scale: 0,
      valuation_method: "fifo",
      default_unit_price_minor: "1000",
      inventory_account_id: "acc-inv",
      cogs_account_id: "acc-cogs",
      revenue_account_id: "acc-rev",
      is_active: true,
      version: 1,
      created_at_utc: "2026-04-01T00:00:00.000Z",
      updated_at_utc: "2026-04-01T00:00:00.000Z",
    },
  ];
  const fixedAssets: Batch3FixedAsset[] = [
    {
      id: "fa-1",
      asset_code: "ASSET-01",
      name: "مولد كهربائي",
      category_id: "cat-1",
      status: "capitalized",
      acquisition_date: "2026-01-01",
      in_service_date: "2026-01-01",
      currency_code: "EUR",
      acquisition_cost_minor: "10000",
      acquisition_cost_base_minor: "10000",
      salvage_value_minor: "0",
      useful_life_months: 60,
      accumulated_depreciation_base_minor: "0",
      source_type: "manual",
      source_id: null,
      capitalization_je_id: null,
    },
  ];
  const bankAccounts: Batch3BankAccount[] = [
    {
      id: "ba-1",
      code: "BNK-MAIN",
      name: "الحساب الرئيسي",
      bank_name: "البنك الدولي",
      iban_masked: "XX12",
      currency_code: "EUR",
      site_id: null,
      opening_balance_minor: "0",
      current_balance_minor: "0",
      ledger_account_id: "acc-bank",
      is_active: true,
      version: "1",
    },
  ];

  const custMatches = buildGlobalSearchResults({
    query: "الأفق",
    locale: "ar",
    customers,
    suppliers,
    salesInvoices: sampleSalesInvoices,
    supplierInvoices: sampleSupplierInvoices,
    items,
    fixedAssets,
    bankAccounts,
    expenses: sampleExpenses,
  });
  assert.ok(custMatches.some((m) => m.id === "cust:c1" && m.subTab === "o2c:customers"));

  const invMatches = buildGlobalSearchResults({
    query: "SINV-2026-001",
    locale: "en",
    salesInvoices: sampleSalesInvoices,
  });
  assert.ok(invMatches.some((m) => m.id === "sinv:sinv-1" && m.subTab === "o2c:invoices"));

  const screenMatches = buildGlobalSearchResults({
    query: "reconciliation",
    locale: "en",
  });
  assert.ok(screenMatches.some((m) => m.section === "reconciliation"));

  for (const locale of ["ar", "en"] as const satisfies readonly LocaleCode[]) {
    const openHtml = renderToStaticMarkup(
      React.createElement(GlobalSearchModal, {
        open: true,
        locale,
        onClose: () => undefined,
        onNavigate: () => undefined,
        customers,
        suppliers,
        salesInvoices: sampleSalesInvoices,
        items,
        fixedAssets,
        bankAccounts,
      })
    );
    assertUniqueTestIds(openHtml, `GlobalSearchModal:${locale}`);
    assert.ok(openHtml.includes('data-testid="global-search-modal"'));
    assert.ok(openHtml.includes('data-testid="global-search-input"'));
    assert.ok(openHtml.includes('data-testid="global-search-close-btn"'));

    const closedHtml = renderToStaticMarkup(
      React.createElement(GlobalSearchModal, {
        open: false,
        locale,
        onClose: () => undefined,
        onNavigate: () => undefined,
      })
    );
    assert.equal(closedHtml, "");
  }
});

test("Batch 5.5: OverviewView, LayoutShell, WorkflowNextStepBar, and DataTableToolbar columns render Batch 5 UX elements uniquely", () => {
  const apiClient = makeClient();
  const tenantContext = makeTenantContext({ actorRoleCode: "accountant" });
  const samplePeriod: Batch3FiscalPeriodDetail = {
    id: "fp-1",
    code: "2026-04",
    name: "أبريل 2026",
    start_date: "2026-04-01",
    end_date: "2026-04-30",
    status: "open",
    close_type: null,
    close_version: 1,
    closed_at_utc: null,
    version: "1",
  };
  const emptyO2c: O2cDataBundle = {
    customers: [],
    uoms: [],
    items: [],
    warehouses: [],
    salesInvoices: [],
    salesReturns: [],
    cashReceipts: [],
    allocations: [],
  };
  const emptyP2p: P2pDataBundle = {
    suppliers: [],
    tolerances: null,
    goodsReceipts: [],
    supplierInvoices: [],
    purchaseReturns: [],
    supplierDebitNotes: [],
    payments: [],
    payablesAging: null,
    transfers: [],
    counts: [],
    stockCard: null,
    valuation: null,
  };

  for (const locale of ["ar", "en"] as const satisfies readonly LocaleCode[]) {
    const dict = getDictionary(locale);

    const shellHtml = renderToStaticMarkup(
      React.createElement(LayoutShell, {
        locale,
        dict,
        darkMode: false,
        isOnline: true,
        canInstall: false,
        activeSection: "overview",
        tenantContext,
        unreadNotificationsCount: 2,
        lastSyncedAtUtc: "2026-04-30T10:00:00.000Z",
        onOpenGlobalSearch: () => undefined,
        onSelectSection: () => undefined,
        onToggleLocale: () => undefined,
        onToggleDarkMode: () => undefined,
        onInstallPwa: () => undefined,
        onWipeSession: () => undefined,
        children: React.createElement("div", null, "body"),
      })
    );
    assertUniqueTestIds(shellHtml, `LayoutShell:${locale}`);
    assert.ok(shellHtml.includes('data-testid="global-search-trigger"'));
    assert.ok(shellHtml.includes('data-testid="topbar-last-sync"'));

    const overviewHtml = renderToStaticMarkup(
      React.createElement(OverviewView, {
        locale,
        dict,
        apiBaseUrl: "https://api.example.test",
        isOnline: true,
        authSession: {
          configured: true,
          signedIn: true,
          uid: "uid-1",
          email: "acc@example.test",
          displayName: "Acc",
          emailVerified: true,
        },
        authError: null,
        authBusy: false,
        tenantContext,
        salesInvoices: sampleSalesInvoices,
        supplierInvoices: sampleSupplierInvoices,
        expenses: sampleExpenses,
        reconciliationReport: sampleRecon,
        unreadNotificationsCount: 2,
        pendingApprovalsCount: 1,
        isSyncing: false,
        lastSyncMessage: "Synced",
        lastSyncedAtUtc: "2026-04-30T10:00:00.000Z",
        onUpdateConfig: () => undefined,
        onSignInEmail: async () => undefined,
        onSignOut: async () => undefined,
        onTriggerSync: () => undefined,
        onNavigateSection: () => undefined,
      })
    );
    assertUniqueTestIds(overviewHtml, `OverviewView:${locale}`);
    assert.ok(overviewHtml.includes('data-testid="dashboard-role-focus-badge"'));
    assert.ok(overviewHtml.includes('data-testid="dashboard-role-focus-toggle"'));
    assert.ok(overviewHtml.includes('data-testid="urgent-action-center"'));
    assert.ok(overviewHtml.includes('data-testid="overview-last-sync-time"'));
    assert.ok(overviewHtml.includes('data-testid="session-security-note"'));
    assert.ok(overviewHtml.includes('data-testid="executive-charts-panel"'));

    const wfHtml = renderToStaticMarkup(
      React.createElement(WorkflowNextStepBar, {
        locale,
        title: "Workflow",
        testId: "sample-workflow-bar",
        steps: [
          { id: "1", label: "Step 1", completed: true, onClick: () => undefined },
          { id: "2", label: "Step 2", active: true, onClick: () => undefined },
        ],
      })
    );
    assert.ok(wfHtml.includes('data-testid="sample-workflow-bar"'));

    const ledgerHtml = renderToStaticMarkup(
      React.createElement(JournalLedgerView, {
        locale,
        dict,
        isOnline: true,
        tenantContext,
        apiClient,
        trialBalanceRows: [],
        onPostJournal: async () => "ok",
        onNavigateSection: () => undefined,
      })
    );
    assertUniqueTestIds(ledgerHtml, `JournalLedgerView:${locale}`);
    assert.ok(ledgerHtml.includes('data-testid="ledger-workflow-bar"'));
    assert.ok(ledgerHtml.includes('data-testid="journal-columns-btn"'));

    const o2cHtml = renderToStaticMarkup(
      React.createElement(O2cWorkspaceView, {
        locale,
        isOnline: true,
        tenantContext,
        entityContext: null,
        apiClient,
        data: emptyO2c,
        isLoading: false,
        onRefreshAll: async () => undefined,
        requestedTab: { tab: "invoices", nonce: 1 },
      })
    );
    assertUniqueTestIds(o2cHtml, `O2cWorkspaceView:${locale}`);
    assert.ok(o2cHtml.includes('data-testid="o2c-workflow-bar"'));
    assert.ok(o2cHtml.includes('data-testid="o2c-invoices-columns-btn"'));

    const p2pHtml = renderToStaticMarkup(
      React.createElement(P2pInventoryWorkspaceView, {
        locale,
        isOnline: true,
        tenantContext,
        entityContext: null,
        apiClient,
        items: [],
        uoms: [],
        warehouses: [],
        data: emptyP2p,
        isLoading: false,
        onRefreshAll: async () => undefined,
      })
    );
    assertUniqueTestIds(p2pHtml, `P2pInventoryWorkspaceView:${locale}`);
    assert.ok(p2pHtml.includes('data-testid="p2p-workflow-bar"'));

    const toolbarHtml = renderToStaticMarkup(
      React.createElement(DataTableToolbar, {
        locale,
        searchValue: "",
        onSearchChange: () => undefined,
        columns: [
          { key: "code", label: "Code" },
          { key: "status", label: "Status" },
        ],
        hiddenColumnKeys: [],
        onToggleColumn: () => undefined,
        columnsBtnTestId: "sample-cols-btn",
      })
    );
    assert.ok(toolbarHtml.includes('data-testid="sample-cols-btn"'));

    const pcHtml = renderToStaticMarkup(
      React.createElement(PeriodCloseView, {
        locale,
        isOnline: true,
        tenantContext,
        apiClient,
        periods: [samplePeriod],
        onRefreshAll: async () => undefined,
      })
    );
    assertUniqueTestIds(pcHtml, `PeriodCloseView:${locale}`);
    assert.ok(pcHtml.includes('data-testid="period-columns-btn"'));
    assert.ok(pcHtml.includes('data-testid="period-status-2026-04"'));
  }
});

test("Batch 5.6: App diagnostics label clarifies Admins & Support and CON-13 has zero hardcoded default currencies", () => {
  const srcDir = path.resolve(process.cwd(), "src");
  const appSrc = fs.readFileSync(path.join(srcDir, "App.tsx"), "utf8");
  assert.ok(appSrc.includes('data-testid="settings-tab-diagnostics"'));
  assert.ok(appSrc.includes("Admins & Support"));
  assert.ok(appSrc.includes("والدعم التقني"));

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
