import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getDictionary, type LocaleCode } from "../src/domain/i18n";
import {
  createEmptyTenantContext,
  type ActiveTenantContext,
} from "../src/domain/onlineOnlyGuard";
import {
  MizanWebApiClient,
  type AuditEventRecord,
  type Batch3BankAccount,
  type Batch3CashAccount,
  type Batch3DepreciationRun,
  type Batch3ExpenseClaim,
  type Batch3FiscalPeriodDetail,
  type Batch3FixedAsset,
  type Batch3ExchangeRateProposal,
  type Batch3FxRevaluationBatch,
  type SubledgerReconciliationReport,
  type TrialBalanceRow,
} from "../src/api/mizanApiClient";
import { LayoutShell } from "../src/components/LayoutShell";
import {
  MobileRecordCard,
  MobileRecordField,
  ResponsiveDataList,
} from "../src/components/ui/ResponsiveDataList";
import { OverviewView } from "../src/components/OverviewView";
import { OnboardingWizardView } from "../src/components/onboarding/OnboardingWizardView";
import { JournalLedgerView } from "../src/components/JournalLedgerView";
import { ChartOfAccountsView } from "../src/components/accounting/ChartOfAccountsView";
import { ReconciliationView } from "../src/components/ReconciliationView";
import { GovernanceRbacView } from "../src/components/GovernanceRbacView";
import { NotificationsCenterView } from "../src/components/notifications/NotificationsCenterView";
import { ExpenseClaimsView } from "../src/components/batch3/ExpenseClaimsView";
import { PeriodCloseView } from "../src/components/batch3/PeriodCloseView";
import { FixedAssetsView } from "../src/components/batch3/FixedAssetsView";
import { FxRatesRevalView } from "../src/components/batch3/FxRatesRevalView";
import {
  EMPTY_TREASURY_BUNDLE,
  TreasuryBankReconView,
} from "../src/components/batch3/TreasuryBankReconView";
import { FinancialReportsView } from "../src/components/batch3/FinancialReportsView";
import {
  O2cWorkspaceView,
  type O2cDataBundle,
  type O2cTabId,
} from "../src/components/o2c/O2cWorkspaceView";
import {
  P2pInventoryWorkspaceView,
  type P2pDataBundle,
  type P2pTabId,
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

test("Batch 4.1: LayoutShell mobile chrome, RTL/LTR shell markers, and zero duplicate data-testids", () => {
  const tenantContext = makeTenantContext();
  for (const locale of ["ar", "en"] as const satisfies readonly LocaleCode[]) {
    const dict = getDictionary(locale);
    const html = renderToStaticMarkup(
      React.createElement(LayoutShell, {
        locale,
        dict,
        darkMode: false,
        isOnline: true,
        canInstall: false,
        activeSection: "overview",
        tenantContext,
        unreadNotificationsCount: 3,
        onSelectSection: () => undefined,
        onToggleLocale: () => undefined,
        onToggleDarkMode: () => undefined,
        onInstallPwa: () => undefined,
        onWipeSession: () => undefined,
        children: React.createElement("div", { "data-testid": "shell-child" }, "Content"),
      })
    );

    assertUniqueTestIds(html, `LayoutShell:${locale}`);
    assert.ok(
      locale === "ar"
        ? html.includes("إدارة الأعمال والمحاسبة")
        : html.includes("Business ERP")
    );
    assert.ok(html.includes("overflow-x-clip"));
    assert.ok(html.includes("pb-24"));
    assert.ok(html.includes('data-testid="mobile-menu-btn"'));
    assert.ok(html.includes('data-testid="mobile-quick-bar"'));
    assert.ok(html.includes('data-testid="mobile-quick-overview"'));
    assert.ok(html.includes('data-testid="mobile-quick-sales"'));
    assert.ok(html.includes('data-testid="mobile-quick-ledger"'));
    assert.ok(html.includes('data-testid="mobile-quick-notifications"'));
    assert.ok(html.includes('data-testid="mobile-quick-menu"'));
    assert.ok(html.includes('data-testid="topbar-connection-indicator"'));
    assert.ok(html.includes('data-testid="locale-toggle-btn"'));
    assert.ok(html.includes("min-h-[44px]"));

    const openDrawerHtml = renderToStaticMarkup(
      React.createElement(LayoutShell, {
        locale,
        dict,
        darkMode: false,
        isOnline: true,
        canInstall: false,
        activeSection: "overview",
        tenantContext,
        unreadNotificationsCount: 3,
        initialMobileNavOpen: true,
        onSelectSection: () => undefined,
        onToggleLocale: () => undefined,
        onToggleDarkMode: () => undefined,
        onInstallPwa: () => undefined,
        onWipeSession: () => undefined,
        children: React.createElement("div", { "data-testid": "shell-child" }, "Content"),
      })
    );
    assert.ok(openDrawerHtml.includes('data-testid="mobile-nav-drawer"'));
    assert.ok(openDrawerHtml.includes('data-testid="mobile-nav-panel"'));
    assertUniqueTestIds(openDrawerHtml, `LayoutShell:openDrawer:${locale}`);
  }
});

test("Batch 4.2: ResponsiveDataList separates desktop table (hidden md:block) from mobile cards (md:hidden)", () => {
  interface Row {
    id: string;
    code: string;
    amount: string;
  }
  const rows: Row[] = [
    { id: "r1", code: "INV-001", amount: "120.00 EUR" },
    { id: "r2", code: "INV-002", amount: "340.50 EUR" },
  ];

  const html = renderToStaticMarkup(
    React.createElement(ResponsiveDataList<Row>, {
      locale: "ar",
      items: rows,
      getKey: (r) => r.id,
      desktopTestId: "desktop-list-sample",
      mobileListTestId: "mobile-list-sample",
      renderTable: () =>
        React.createElement(
          "table",
          null,
          React.createElement(
            "tbody",
            null,
            rows.map((r) =>
              React.createElement(
                "tr",
                { key: r.id, "data-testid": `row-${r.code}` },
                React.createElement("td", null, r.code)
              )
            )
          )
        ),
      renderCard: (r) =>
        React.createElement(
          MobileRecordCard,
          {
            testId: `mobile-card-${r.code}`,
            title: r.code,
            highlightLabel: "الإجمالي",
            highlightAmount: r.amount,
            footer: React.createElement("button", { type: "button" }, "تفاصيل"),
          },
          React.createElement(MobileRecordField, {
            label: "الرمز",
            value: r.code,
            ltr: true,
          })
        ),
    })
  );

  assertUniqueTestIds(html, "ResponsiveDataList");
  assert.ok(html.includes('class="hidden md:block overflow-x-auto max-w-full"'));
  assert.ok(html.includes('class="md:hidden space-y-3"'));
  assert.ok(html.includes('data-testid="row-INV-001"'));
  assert.ok(html.includes('data-testid="mobile-card-INV-001"'));
  assert.ok(html.includes('dir="ltr"'));
  assert.ok(html.includes("tabular-nums"));
  assert.ok(html.includes("min-h-[44px]"));

  const emptyHtml = renderToStaticMarkup(
    React.createElement(ResponsiveDataList<Row>, {
      locale: "ar",
      items: [],
      getKey: (r) => r.id,
      emptyState: React.createElement("div", { "data-testid": "sample-empty" }, "فارغ"),
      renderTable: () => React.createElement("table"),
      renderCard: () => React.createElement("div"),
    })
  );
  assert.ok(emptyHtml.includes('data-testid="sample-empty"'));
  assert.equal(emptyHtml.includes("mobile-card-"), false);
});

test("Batch 4.3: Primary business views render uniquely (zero duplicate data-testids) in AR & EN", () => {
  const apiClient = makeClient();
  const tenantContext = makeTenantContext();

  const sampleTb: TrialBalanceRow[] = [
    {
      account_id: "acc-1",
      account_code: "1010",
      account_name: "Cash",
      normal_side: "debit",
      total_debit_minor: "50000",
      total_credit_minor: "0",
      net_minor: "50000",
    },
  ];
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
  const sampleAsset: Batch3FixedAsset = {
    id: "fa-1",
    asset_code: "FA-001",
    name: "شاحنة توصيل",
    category_id: "cat-1",
    status: "capitalized",
    acquisition_date: "2026-01-15",
    in_service_date: "2026-01-15",
    currency_code: "EUR",
    acquisition_cost_minor: "1000000",
    acquisition_cost_base_minor: "1000000",
    salvage_value_minor: "100000",
    useful_life_months: 60,
    accumulated_depreciation_base_minor: "50000",
    source_type: "manual",
    source_id: null,
    capitalization_je_id: null,
  };
  const sampleDepr: Batch3DepreciationRun = {
    id: "depr-1",
    document_number: "DEP-2026-04",
    fiscal_period_id: "fp-1",
    run_date: "2026-04-30",
    status: "posted",
    line_count: 1,
    total_depreciation_minor: "15000",
    journal_entry_id: "je-dep-1",
    reversal_of_id: null,
  };
  const sampleExpense: Batch3ExpenseClaim = {
    id: "ex-1",
    document_number: "EXP-001",
    fiscal_period_id: "fp-1",
    expense_date: "2026-04-12",
    payee_name: "وقود",
    payment_source_type: "cash",
    currency_code: "EUR",
    exchange_rate: "1.000000",
    subtotal_minor: "25000",
    tax_minor: "0",
    recoverable_tax_minor: "0",
    total_minor: "25000",
    total_base_minor: "25000",
    status: "submitted",
    duplicate_warning: false,
    journal_entry_id: null,
    reversal_of_id: null,
  };
  const sampleProposal: Batch3ExchangeRateProposal = {
    id: "fxp-1",
    document_number: "FXP-001",
    from_currency: "EUR",
    to_currency: "GBP",
    effective_date: "2026-04-20",
    proposed_rate: "0.855000",
    source: "manual",
    status: "pending",
    proposed_by_name: "أحمد",
    reviewed_by_name: null,
    review_note: null,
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
    iban_masked: "XX12****8901",
    currency_code: "EUR",
    site_id: null,
    opening_balance_minor: "200000",
    current_balance_minor: "200000",
    ledger_account_id: "acc-2",
    is_active: true,
    version: "1",
  };
  const sampleRecon: SubledgerReconciliationReport = {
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
  const sampleAudit: AuditEventRecord = {
    id: "evt-1",
    action_type: "fiscal_period.lock",
    target_table: "fiscal_periods",
    target_id: "fp-1",
    actor_user_id: "uid_actor_1",
    created_at: "2026-04-30T10:20:30.000Z",
  };

  for (const locale of ["ar", "en"] as const satisfies readonly LocaleCode[]) {
    const dict = getDictionary(locale);

    const overviewHtml = renderToStaticMarkup(
      React.createElement(OverviewView, {
        locale,
        dict,
        apiBaseUrl: "http://localhost:8787",
        isOnline: true,
        authSession: {
          configured: true,
          signedIn: false,
          uid: null,
          email: null,
          displayName: null,
          emailVerified: false,
        },
        authError: null,
        authBusy: false,
        tenantContext,
        isSyncing: false,
        lastSyncMessage: null,
        onUpdateConfig: () => undefined,
        onSignInEmail: async () => undefined,
        onSignOut: async () => undefined,
        onTriggerSync: () => undefined,
        onNavigateSection: () => undefined,
      })
    );
    assertUniqueTestIds(overviewHtml, `OverviewView:${locale}`);

    const onboardingHtml = renderToStaticMarkup(
      React.createElement(OnboardingWizardView, {
        locale,
        dict,
        isOnline: true,
        apiClient,
        meWorkspaces: null,
        onWorkspaceSwitched: () => undefined,
        onRefreshWorkspaces: async () => undefined,
      })
    );
    assertUniqueTestIds(onboardingHtml, `OnboardingWizardView:${locale}`);

    const ledgerHtml = renderToStaticMarkup(
      React.createElement(JournalLedgerView, {
        locale,
        dict,
        isOnline: true,
        tenantContext,
        apiClient,
        trialBalanceRows: sampleTb,
        onPostJournal: async () => "ok",
      })
    );
    assertUniqueTestIds(ledgerHtml, `JournalLedgerView:${locale}`);
    assert.ok(ledgerHtml.includes('data-testid="mobile-journal-lines-list"'));
    assert.ok(ledgerHtml.includes('data-testid="mobile-card-tb-acc-1"'));

    const coaHtml = renderToStaticMarkup(
      React.createElement(ChartOfAccountsView, {
        locale,
        isOnline: true,
        tenantContext,
        entityContext: null,
        apiClient,
      })
    );
    assertUniqueTestIds(coaHtml, `ChartOfAccountsView:${locale}`);
    assert.ok(coaHtml.includes("overflow-x-auto"));

    const reconHtml = renderToStaticMarkup(
      React.createElement(ReconciliationView, {
        locale,
        dict,
        isOnline: true,
        tenantContext,
        report: sampleRecon,
        onRunReconciliation: async () => undefined,
      })
    );
    assertUniqueTestIds(reconHtml, `ReconciliationView:${locale}`);
    assert.ok(reconHtml.includes('data-testid="mobile-card-recon-AR"'));

    const govHtml = renderToStaticMarkup(
      React.createElement(GovernanceRbacView, {
        locale,
        dict,
        rbacCatalog: null,
        auditEvents: [sampleAudit],
        hasContext: true,
      })
    );
    assertUniqueTestIds(govHtml, `GovernanceRbacView:${locale}`);
    assert.ok(govHtml.includes('data-testid="mobile-card-audit-evt-1"'));

    const notifHtml = renderToStaticMarkup(
      React.createElement(NotificationsCenterView, {
        locale,
        dict,
        isOnline: true,
        apiClient,
        accountingEntityId: "ae-1",
        hasBootstrappedWorkspace: true,
      })
    );
    assertUniqueTestIds(notifHtml, `NotificationsCenterView:${locale}`);

    const expHtml = renderToStaticMarkup(
      React.createElement(ExpenseClaimsView, {
        locale,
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
    assertUniqueTestIds(expHtml, `ExpenseClaimsView:${locale}`);
    assert.ok(expHtml.includes('data-testid="mobile-card-expense-EXP-001"'));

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
    assert.ok(pcHtml.includes('data-testid="mobile-card-period-2026-04"'));
    const periodStatusTagMatch = pcHtml.match(/<[^>]*data-testid="period-status-2026-04"[^>]*>/);
    assert.ok(periodStatusTagMatch, `period-status-2026-04 missing (${locale})`);
    assert.equal(
      /\bhidden\b|aria-hidden="true"/.test(periodStatusTagMatch[0]),
      false,
      `period-status-2026-04 must stay visibly rendered (${locale})`
    );

    const faHtml = renderToStaticMarkup(
      React.createElement(FixedAssetsView, {
        locale,
        isOnline: true,
        tenantContext,
        entityContext: null,
        apiClient,
        categories: [],
        assets: [sampleAsset],
        depreciationRuns: [sampleDepr],
        reconReport: null,
        cashAccounts: [sampleCash],
        bankAccounts: [sampleBank],
        onRefreshAll: async () => undefined,
      })
    );
    assertUniqueTestIds(faHtml, `FixedAssetsView:${locale}`);
    assert.ok(faHtml.includes('data-testid="mobile-card-fa-FA-001"'));

    const fxHtml = renderToStaticMarkup(
      React.createElement(FxRatesRevalView, {
        locale,
        isOnline: true,
        tenantContext,
        entityContext: null,
        apiClient,
        exchangeRates: [],
        proposals: [sampleProposal],
        revaluations: [sampleReval],
        onRefreshAll: async () => undefined,
      })
    );
    assertUniqueTestIds(fxHtml, `FxRatesRevalView:${locale}`);
    assert.ok(fxHtml.includes('data-testid="mobile-card-fx-reval-FXR-001"'));

    const trHtml = renderToStaticMarkup(
      React.createElement(TreasuryBankReconView, {
        locale,
        isOnline: true,
        tenantContext,
        entityContext: null,
        apiClient,
        data: {
          ...EMPTY_TREASURY_BUNDLE,
          cashAccounts: [sampleCash],
          bankAccounts: [sampleBank],
        },
        onRefreshAll: async () => undefined,
      })
    );
    assertUniqueTestIds(trHtml, `TreasuryBankReconView:${locale}`);
    assert.ok(trHtml.includes('data-testid="mobile-card-cash-CASH-1"'));

    const frHtml = renderToStaticMarkup(
      React.createElement(FinancialReportsView, {
        locale,
        isOnline: true,
        tenantContext,
        entityContext: null,
        apiClient,
      })
    );
    assertUniqueTestIds(frHtml, `FinancialReportsView:${locale}`);
    assert.ok(frHtml.includes("overflow-x-auto"));
  }
});

test("Batch 4.4: Static guards — O2C/P2P mobile cards, Treasury recon-detail-status visibility, CSS mobile rules, and CON-13", () => {
  const srcDir = path.resolve(process.cwd(), "src");

  const css = fs.readFileSync(path.join(srcDir, "index.css"), "utf8");
  assert.ok(css.includes("overflow-x: clip"), "index.css must clip horizontal overflow");
  assert.ok(css.includes("font-size: 16px"), "index.css must prevent iOS input auto-zoom");
  assert.ok(css.includes("min-height: 44px"), "index.css must enforce 44px touch targets on mobile");

  const treasurySrc = fs.readFileSync(
    path.join(srcDir, "components/batch3/TreasuryBankReconView.tsx"),
    "utf8"
  );
  const reconMatch = treasurySrc.match(
    /<[^>]*data-testid="recon-detail-status"[^>]*>/
  );
  assert.ok(reconMatch, "recon-detail-status element must exist in TreasuryBankReconView.tsx");
  assert.equal(
    /\bhidden\b|aria-hidden="true"/.test(reconMatch[0]),
    false,
    "recon-detail-status must stay visible (not hidden/aria-hidden)"
  );
  const reconCount = (treasurySrc.match(/data-testid="recon-detail-status"/g) ?? []).length;
  assert.equal(reconCount, 1, "recon-detail-status must appear exactly once");

  const o2cSrc = fs.readFileSync(
    path.join(srcDir, "components/o2c/O2cWorkspaceView.tsx"),
    "utf8"
  );
  assert.ok(o2cSrc.includes("mobile-card-o2c-cust-"));
  assert.ok(o2cSrc.includes("mobile-card-o2c-inv-"));
  assert.ok(o2cSrc.includes("overflow-x-auto max-w-full"));
  assert.equal((o2cSrc.match(/data-testid=\{`inv-row-/g) ?? []).length, 1);
  assert.equal((o2cSrc.match(/data-testid=\{`inv-inspect-/g) ?? []).length, 1);

  const p2pSrc = fs.readFileSync(
    path.join(srcDir, "components/p2p/P2pInventoryWorkspaceView.tsx"),
    "utf8"
  );
  assert.ok(p2pSrc.includes("mobile-card-p2p-sup-"));
  assert.ok(p2pSrc.includes("overflow-x-auto max-w-full"));
  assert.equal((p2pSrc.match(/data-testid="p2p-suppliers-table"/g) ?? []).length, 1);
  assert.equal((p2pSrc.match(/data-testid=\{`p2p-sup-row-/g) ?? []).length, 1);
  assert.equal((p2pSrc.match(/data-testid=\{`p2p-sup-status-/g) ?? []).length, 1);
  assert.equal((p2pSrc.match(/data-testid=\{`p2p-sup-edit-/g) ?? []).length, 1);

  // CON-13 zero hardcoded default currencies in web-app/src/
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

test("Batch 4.5: O2C & P2P all tabs render mobile cards cleanly with zero duplicate data-testids", () => {
  const apiClient = makeClient();
  const tenantContext = makeTenantContext();

  const o2cBundle: O2cDataBundle = {
    customers: [
      {
        id: "cust-1",
        party_identity_id: "pi-1",
        accounting_entity_id: "ae-1",
        code: "CUST-1",
        display_name: "عميل تجريبي",
        party_role: "customer",
        tax_number: "TX-1",
        phone: "123456",
        email: "cust@example.test",
        credit_limit_minor: "100000",
        payment_terms_days: 30,
        ar_account_id: "acc-ar",
        notes: null,
        is_active: true,
        version: 1,
        created_at_utc: "2026-04-01T00:00:00.000Z",
        updated_at_utc: "2026-04-01T00:00:00.000Z",
      },
    ],
    uoms: [{ id: "uom-1", code: "PCS", name: "Piece", unit_scale: 0 }],
    items: [
      {
        id: "item-1",
        accounting_entity_id: "ae-1",
        sku: "SKU-1",
        name: "صنف تجريبي",
        item_type: "stock",
        uom_id: "uom-1",
        uom_code: "PCS",
        unit_scale: 0,
        valuation_method: "fifo",
        default_unit_price_minor: "5000",
        inventory_account_id: "acc-inv",
        cogs_account_id: "acc-cogs",
        revenue_account_id: "acc-rev",
        is_active: true,
        version: 1,
        created_at_utc: "2026-04-01T00:00:00.000Z",
        updated_at_utc: "2026-04-01T00:00:00.000Z",
      },
    ],
    warehouses: [
      {
        id: "wh-1",
        accounting_entity_id: "ae-1",
        site_id: null,
        code: "WH-1",
        name: "المستودع الرئيسي",
        status: "active",
        allow_negative_stock: false,
        version: 1,
        created_at_utc: "2026-04-01T00:00:00.000Z",
        updated_at_utc: "2026-04-01T00:00:00.000Z",
      },
    ],
    salesInvoices: [
      {
        id: "sinv-1",
        document_number: "SINV-001",
        status: "posted",
        is_validated: true,
        validated_at_utc: "2026-04-10T00:00:00.000Z",
        party_id: "cust-1",
        customer_name: "عميل تجريبي",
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
    ],
    salesReturns: [
      {
        id: "sret-1",
        document_number: "SRET-001",
        status: "draft",
        sales_invoice_id: "sinv-1",
        party_id: "cust-1",
        fiscal_period_id: "fp-1",
        return_date: "2026-04-12",
        currency_code: "EUR",
        exchange_rate: "1.000000",
        subtotal_minor: "2000",
        tax_total_minor: "0",
        total_minor: "2000",
        base_amount_minor: "2000",
        reason: "Damaged",
        journal_entry_id: null,
        version: 1,
        created_at_utc: "2026-04-12T00:00:00.000Z",
      },
    ],
    cashReceipts: [
      {
        id: "rcpt-1",
        draft_id: null,
        document_number: "CR-001",
        status: "posted",
        party_id: "cust-1",
        fiscal_period_id: "fp-1",
        receipt_date: "2026-04-15",
        currency_code: "EUR",
        exchange_rate: "1.000000",
        amount_minor: "2500",
        base_amount_minor: "2500",
        allocated_minor: "2500",
        unallocated_minor: "0",
        cash_account_id: "ca-1",
        bank_account_id: null,
        reference: "REC-1",
        notes: null,
        journal_entry_id: "je-2",
        version: 1,
        created_at_utc: "2026-04-15T00:00:00.000Z",
      },
    ],
    allocations: [
      {
        id: "alloc-1",
        sales_invoice_id: "sinv-1",
        sales_invoice_number: "SINV-001",
        cash_receipt_id: "rcpt-1",
        cash_receipt_number: "CR-001",
        allocated_minor: "2500",
        base_allocated_minor: "2500",
        created_by_user_id: "uid-1",
        created_at_utc: "2026-04-15T00:00:00.000Z",
      },
    ],
  };

  const o2cExpectedCards: readonly { readonly tab: O2cTabId; readonly cardId: string }[] = [
    { tab: "customers", cardId: "mobile-card-o2c-cust-CUST-1" },
    { tab: "catalog", cardId: "mobile-card-o2c-item-SKU-1" },
    { tab: "invoices", cardId: "mobile-card-o2c-inv-SINV-001" },
    { tab: "returns", cardId: "mobile-card-o2c-ret-SRET-001" },
    { tab: "receipts", cardId: "mobile-card-o2c-rcpt-CR-001" },
    { tab: "allocations", cardId: "mobile-card-o2c-alloc-alloc-1" },
  ];

  const p2pBundle: P2pDataBundle = {
    suppliers: [
      {
        id: "sup-1",
        workspace_party_id: "wp-1",
        accounting_entity_id: "ae-1",
        code: "SUP-1",
        display_name: "مورد تجريبي",
        party_kind: "supplier",
        supplier_status: "active",
        is_active: true,
        tax_number: "STX-1",
        phone: "123456",
        email: "sup@example.test",
        address_text: null,
        currency_code: "EUR",
        payment_terms_days: 30,
        ap_account_id: "acc-ap",
        control_account_id: "acc-ap",
        duplicate_tax_review_flag: false,
        duplicate_tax_review_note: null,
        open_payable_minor: "8000",
        open_invoice_count: 1,
        notes: null,
        version: 1,
        created_at_utc: "2026-04-01T00:00:00.000Z",
        updated_at_utc: "2026-04-01T00:00:00.000Z",
      },
    ],
    tolerances: null,
    goodsReceipts: [
      {
        id: "gr-1",
        document_number: "GR-001",
        party_link_id: "sup-1",
        supplier_name: "مورد تجريبي",
        warehouse_id: "wh-1",
        warehouse_code: "WH-1",
        fiscal_period_id: "fp-1",
        receipt_date: "2026-04-05",
        currency_code: "EUR",
        status: "posted",
        workflow_status: "accepted",
        external_po_reference: "PO-1",
        version: 1,
        lines: [
          {
            id: "grl-1",
            line_no: 1,
            item_id: "item-1",
            sku: "SKU-1",
            uom_id: "uom-1",
            unit_scale: 0,
            received_qty_scaled: "10",
            accepted_qty_scaled: "10",
            rejected_qty_scaled: "0",
            unit_cost_minor: "1000",
          },
        ],
        created_at_utc: "2026-04-05T00:00:00.000Z",
      },
    ],
    supplierInvoices: [
      {
        id: "pinv-1",
        document_number: "PINV-001",
        party_link_id: "sup-1",
        supplier_name: "مورد تجريبي",
        fiscal_period_id: "fp-1",
        supplier_reference: "SREF-001",
        issue_date: "2026-04-06",
        due_date: "2026-05-06",
        currency_code: "EUR",
        subtotal_minor: "10000",
        tax_total_minor: "0",
        grand_total_minor: "10000",
        outstanding_minor: "8000",
        status: "posted",
        workflow_status: "posted",
        match_status: "matched",
        match_exceptions: [],
        journal_entry_id: "je-p1",
        version: 1,
        created_at_utc: "2026-04-06T00:00:00.000Z",
      },
    ],
    purchaseReturns: [
      {
        id: "pret-1",
        document_number: "PRET-001",
        party_link_id: "sup-1",
        supplier_name: "مورد تجريبي",
        goods_receipt_id: "gr-1",
        supplier_invoice_id: "pinv-1",
        return_date: "2026-04-08",
        currency_code: "EUR",
        total_minor: "1000",
        status: "draft",
        workflow_status: "draft",
        goods_condition: "defective",
        reason: "Defect",
        version: 1,
        created_at_utc: "2026-04-08T00:00:00.000Z",
      },
    ],
    supplierDebitNotes: [],
    payments: [
      {
        id: "pay-1",
        document_number: "SPAY-001",
        party_link_id: "sup-1",
        supplier_name: "مورد تجريبي",
        payment_date: "2026-04-09",
        currency_code: "EUR",
        amount_minor: "2000",
        allocated_minor: "2000",
        unallocated_minor: "0",
        payment_method: "bank_transfer",
        status: "posted",
        workflow_status: "posted",
        external_reference: "WIRE-1",
        version: 1,
        created_at_utc: "2026-04-09T00:00:00.000Z",
      },
    ],
    payablesAging: {
      accounting_entity_id: "ae-1",
      as_of_date: "2026-04-30",
      total_open_payable_minor: "8000",
      buckets: {
        current: "8000",
        days_1_30: "0",
        days_31_60: "0",
        days_61_90: "0",
        days_90_plus: "0",
      },
      items: [
        {
          supplier_invoice_id: "pinv-1",
          document_number: "PINV-001",
          supplier_reference: "SREF-001",
          supplier_name: "مورد تجريبي",
          due_date: "2026-05-06",
          currency_code: "EUR",
          days_past_due: 0,
          aging_bucket: "current",
          outstanding_minor: "8000",
        },
      ],
    },
    transfers: [
      {
        id: "trn-1",
        document_number: "TRN-001",
        from_warehouse_id: "wh-1",
        from_warehouse_code: "WH-1",
        to_warehouse_id: "wh-2",
        to_warehouse_code: "WH-2",
        transfer_date: "2026-04-11",
        status: "draft",
        workflow_status: "draft",
        in_transit_location_code: null,
        version: 1,
        lines: [
          {
            id: "trnl-1",
            line_no: 1,
            item_id: "item-1",
            sku: "SKU-1",
            requested_qty_scaled: "5",
            dispatched_qty_scaled: "0",
            received_qty_scaled: "0",
          },
        ],
        created_at_utc: "2026-04-11T00:00:00.000Z",
      },
    ],
    counts: [
      {
        id: "cnt-1",
        document_number: "CNT-001",
        warehouse_id: "wh-1",
        warehouse_code: "WH-1",
        fiscal_period_id: "fp-1",
        count_date: "2026-04-20",
        status: "draft",
        workflow_status: "planned",
        snapshot_taken_at_utc: "2026-04-20T00:00:00.000Z",
        version: 1,
        lines: [
          {
            id: "cntl-1",
            item_id: "item-1",
            sku: "SKU-1",
            expected_qty_scaled: "10",
            counted_qty_scaled: "10",
            first_counted_qty_scaled: "10",
            second_counted_qty_scaled: null,
            recount_count: 0,
            variance_qty_scaled: "0",
            unit_scale: 0,
            reason: null,
          },
        ],
        created_at_utc: "2026-04-20T00:00:00.000Z",
      },
    ],
    stockCard: {
      accounting_entity_id: "ae-1",
      balances: [
        {
          warehouse_id: "wh-1",
          warehouse_code: "WH-1",
          warehouse_name: "المستودع الرئيسي",
          item_id: "item-1",
          sku: "SKU-1",
          item_name: "صنف تجريبي",
          valuation_method: "fifo",
          uom_code: "PCS",
          unit_scale: 0,
          on_hand_qty_scaled: "10",
          reserved_qty_scaled: "0",
          available_qty_scaled: "10",
        },
      ],
      movements: [
        {
          id: "mv-1",
          document_number: "GR-001",
          warehouse_code: "WH-1",
          sku: "SKU-1",
          movement_type: "receipt",
          quantity_scaled: "10",
        },
      ],
    },
    valuation: {
      accounting_entity_id: "ae-1",
      cost_visible: true,
      total_valuation_minor: "10000",
      reconciliation: {
        subledger_minor: "10000",
        gl_minor: "10000",
        variance_minor: "0",
        reconciled: true,
      },
      layers: [
        {
          id: "lyr-1",
          warehouse_code: "WH-1",
          sku: "SKU-1",
          item_name: "صنف تجريبي",
          valuation_method: "fifo",
          received_at_utc: "2026-04-05T00:00:00.000Z",
          remaining_qty_scaled: "10",
          unit_cost_minor: "1000",
          layer_value_minor: "10000",
        },
      ],
    },
  };

  const p2pExpectedCards: readonly { readonly tab: P2pTabId; readonly cardIds: readonly string[] }[] = [
    { tab: "suppliers", cardIds: ["mobile-card-p2p-sup-SUP-1"] },
    { tab: "goods-receipts", cardIds: ["mobile-card-p2p-gr-GR-001"] },
    { tab: "supplier-invoices", cardIds: ["mobile-card-p2p-inv-SREF-001"] },
    { tab: "purchase-returns", cardIds: ["mobile-card-p2p-pr-PRET-001"] },
    { tab: "payments", cardIds: ["mobile-card-p2p-pay-SPAY-001"] },
    { tab: "payables-aging", cardIds: ["mobile-card-p2p-aging-pinv-1"] },
    { tab: "transfers", cardIds: ["mobile-card-p2p-trn-TRN-001"] },
    { tab: "counts", cardIds: ["mobile-card-p2p-cnt-CNT-001"] },
    {
      tab: "stock-valuation",
      cardIds: [
        "mobile-card-p2p-bal-WH-1-SKU-1",
        "mobile-card-p2p-layer-lyr-1",
        "mobile-card-p2p-mv-mv-1",
      ],
    },
  ];

  for (const locale of ["ar", "en"] as const satisfies readonly LocaleCode[]) {
    for (const { tab, cardId } of o2cExpectedCards) {
      const html = renderToStaticMarkup(
        React.createElement(O2cWorkspaceView, {
          locale,
          isOnline: true,
          tenantContext,
          entityContext: null,
          apiClient,
          data: o2cBundle,
          isLoading: false,
          onRefreshAll: async () => undefined,
          requestedTab: { tab, nonce: 1 },
        })
      );
      assert.ok(html.includes(`data-testid="${cardId}"`), `Missing ${cardId} on O2C tab ${tab} (${locale})`);
      assertUniqueTestIds(html, `O2cWorkspaceView:${tab}:${locale}`);
    }

    for (const { tab, cardIds } of p2pExpectedCards) {
      const html = renderToStaticMarkup(
        React.createElement(P2pInventoryWorkspaceView, {
          locale,
          isOnline: true,
          tenantContext,
          entityContext: null,
          apiClient,
          items: o2cBundle.items,
          uoms: o2cBundle.uoms,
          warehouses: o2cBundle.warehouses,
          data: p2pBundle,
          isLoading: false,
          onRefreshAll: async () => undefined,
          requestedTab: { tab, nonce: 1 },
        })
      );
      for (const cardId of cardIds) {
        assert.ok(html.includes(`data-testid="${cardId}"`), `Missing ${cardId} on P2P tab ${tab} (${locale})`);
      }
      assertUniqueTestIds(html, `P2pInventoryWorkspaceView:${tab}:${locale}`);
    }
  }
});
