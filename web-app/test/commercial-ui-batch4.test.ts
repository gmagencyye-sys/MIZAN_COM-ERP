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
