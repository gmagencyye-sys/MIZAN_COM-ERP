import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getDictionary } from "../src/domain/i18n";
import { createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";
import { MizanWebApiClient } from "../src/api/mizanApiClient";
import {
  DocumentStatusBadge,
  getDocumentStatusLabel,
} from "../src/components/ui/DocumentStatusBadge";
import {
  FormSectionCard,
  InlineFieldError,
  PrePostingReviewCard,
  PrerequisiteGuidance,
} from "../src/components/ui/FormSectionCard";
import { OnboardingWizardView } from "../src/components/onboarding/OnboardingWizardView";
import { JournalLedgerView } from "../src/components/JournalLedgerView";
import { ChartOfAccountsView } from "../src/components/accounting/ChartOfAccountsView";
import {
  EMPTY_O2C_BUNDLE,
  O2cWorkspaceView,
} from "../src/components/o2c/O2cWorkspaceView";
import {
  EMPTY_P2P_BUNDLE,
  P2pInventoryWorkspaceView,
} from "../src/components/p2p/P2pInventoryWorkspaceView";

function makeClient() {
  return new MizanWebApiClient({
    baseUrl: "http://localhost:8787",
    isOnline: () => true,
  });
}

test("Batch 2.1: DocumentStatusBadge renders localized AR/EN labels without leaking raw snake_case codes", () => {
  const cases = [
    "draft",
    "validated",
    "posted",
    "partially_paid",
    "paid",
    "recount_required",
    "partially_received",
    "reversed",
    "active",
    "inactive",
  ];
  for (const status of cases) {
    const arHtml = renderToStaticMarkup(
      React.createElement(DocumentStatusBadge, { status, locale: "ar" })
    );
    const enHtml = renderToStaticMarkup(
      React.createElement(DocumentStatusBadge, { status, locale: "en" })
    );
    const arLabel = getDocumentStatusLabel(status, "ar");
    const enLabel = getDocumentStatusLabel(status, "en");

    assert.ok(arHtml.includes(arLabel), `AR badge missing label for ${status}`);
    assert.ok(enHtml.includes(enLabel), `EN badge missing label for ${status}`);
    const arText = arHtml.replace(/<[^>]+>/g, "");
    const enText = enHtml.replace(/<[^>]+>/g, "");
    assert.equal(arText, arLabel, `AR badge visible text mismatch for ${status}`);
    assert.equal(enText, enLabel, `EN badge visible text mismatch for ${status}`);
    assert.equal(
      arText.includes(status) && status.includes("_"),
      false,
      `AR badge leaked raw code: ${status}`
    );
    assert.equal(
      enText.includes(status) && status.includes("_"),
      false,
      `EN badge leaked raw code: ${status}`
    );
  }
});

test("Batch 2.2: FormSectionCard primitives render accessible step cards, errors, guidance, and review summaries", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      "div",
      null,
      React.createElement(
        FormSectionCard,
        {
          step: 1,
          completed: true,
          title: "بيانات المنشأة",
          subtitle: "وصف مختصر",
          testId: "sample-step",
          children: React.createElement(
            "div",
            null,
            React.createElement(InlineFieldError, {
              id: "sample-err",
              message: "الحقل مطلوب",
            }),
            React.createElement(PrerequisiteGuidance, {
              locale: "ar",
              testId: "sample-prereq",
              title: "يلزم إضافة عميل",
              description: "أضف عميلاً قبل الفوترة",
              actionLabel: "إضافة عميل",
              onAction: () => undefined,
            }),
            React.createElement(PrePostingReviewCard, {
              testId: "sample-review",
              title: "ملخص المراجعة",
              items: [
                { label: "الإجمالي", value: "100.00", ltr: true, tone: "success" },
              ],
              note: "الأثر المحاسبي متوازن",
            })
          ),
        }
      )
    )
  );
  assert.ok(html.includes('data-testid="sample-step"'));
  assert.ok(html.includes('id="sample-err"'));
  assert.ok(html.includes('role="alert"'));
  assert.ok(html.includes('data-testid="sample-prereq"'));
  assert.ok(html.includes('data-testid="sample-review"'));
  assert.ok(html.includes("tabular-nums"));
});

test("Batch 2.3: OnboardingWizardView renders 3 guided steps, readiness card, zero default currency, and zero dev jargon", () => {
  const dict = getDictionary("ar");
  const html = renderToStaticMarkup(
    React.createElement(OnboardingWizardView, {
      locale: "ar",
      dict,
      isOnline: true,
      apiClient: makeClient(),
      meWorkspaces: null,
      onWorkspaceSwitched: () => undefined,
      onRefreshWorkspaces: async () => undefined,
      currentAccountingEntityId: "",
      readinessCounts: {
        accountsCount: 10,
        customersCount: 0,
        suppliersCount: 1,
        itemsCount: 0,
        warehousesCount: 0,
        transactionsCount: 0,
      },
      onNavigateToSection: () => undefined,
    })
  );

  for (const id of [
    "onboarding-step-1",
    "onboarding-step-2",
    "onboarding-step-3",
    "onboarding-mode-PERSONAL",
    "onboarding-mode-SMALL_BUSINESS",
    "onboarding-mode-ENTERPRISE",
    "onboarding-final-summary",
    "onboarding-submit-btn",
    "setup-readiness-card",
    "setup-readiness-percent",
  ]) {
    assert.ok(html.includes(`data-testid="${id}"`), `Missing onboarding testId: ${id}`);
  }
  assert.ok(html.includes("for="), "Expected permanent <label htmlFor> attributes");
  assert.equal(html.includes('value="USD"'), false);
  assert.equal(html.includes('value="SAR"'), false);
  for (const jargon of ["ADR-023", "CON-13", "Wave 2A", "M45", "UUID", "Payload", "REST"]) {
    assert.equal(html.includes(jargon), false, `Onboarding leaked dev jargon: ${jargon}`);
  }
});

test("Batch 2.4: JournalLedgerView shows prerequisite banner when COA empty and preserves required testIds", () => {
  const dict = getDictionary("ar");
  const tenant = createEmptyTenantContext();
  const html = renderToStaticMarkup(
    React.createElement(JournalLedgerView, {
      locale: "ar",
      dict,
      isOnline: true,
      tenantContext: tenant,
      entityContext: null,
      apiClient: makeClient(),
      trialBalanceRows: [],
      onOpenCoa: () => undefined,
      onPostJournal: async () => "OK",
    })
  );
  assert.ok(html.includes('data-testid="journal-accounts-prerequisite"'));
  assert.ok(html.includes('data-testid="journal-prepost-summary"'));
  assert.ok(html.includes('data-testid="journal-line-account-0"'));
  assert.ok(html.includes('data-testid="journal-register-section"'));
  assert.ok(html.includes('data-testid="journal-register-search"'));
  assert.ok(html.includes("for="));
});

test("Batch 2.5: ChartOfAccountsView hides (M02), keeps exact option values, and preserves coa-* testIds", () => {
  const tenant = {
    ...createEmptyTenantContext(),
    actorPermissions: ["account.create"],
  };
  const html = renderToStaticMarkup(
    React.createElement(ChartOfAccountsView, {
      locale: "ar",
      isOnline: true,
      tenantContext: tenant,
      entityContext: null,
      apiClient: makeClient(),
      onRefreshEntityContext: async () => undefined,
    })
  );
  assert.equal(html.includes("(M02)"), false);
  assert.ok(html.includes('data-testid="coa-tab-accounts"'));
  assert.ok(html.includes('data-testid="coa-tab-posting-maps"'));
  assert.ok(html.includes('data-testid="coa-create-form"'));
  assert.ok(html.includes('value="asset"'));
  assert.ok(html.includes('value="debit"'));
  assert.ok(html.includes('value="credit"'));
  assert.ok(html.includes("for="));
});

test("Batch 2.6: O2C & P2P workspaces preserve critical E2E markers and hide raw status badges inside accessible spans", () => {
  const tenant = createEmptyTenantContext();
  const o2cEmptyHtml = renderToStaticMarkup(
    React.createElement(O2cWorkspaceView, {
      locale: "ar",
      isOnline: true,
      tenantContext: tenant,
      entityContext: null,
      apiClient: makeClient(),
      data: EMPTY_O2C_BUNDLE,
      isLoading: false,
      onRefreshAll: async () => undefined,
      requestedTab: { tab: "invoices", nonce: 1 },
    })
  );
  assert.ok(o2cEmptyHtml.includes('data-testid="o2c-inv-customer-prerequisite"'));
  assert.ok(o2cEmptyHtml.includes('data-testid="o2c-invoice-review-summary"'));

  const o2cWithCustomerHtml = renderToStaticMarkup(
    React.createElement(O2cWorkspaceView, {
      locale: "ar",
      isOnline: true,
      tenantContext: tenant,
      entityContext: null,
      apiClient: makeClient(),
      data: {
        ...EMPTY_O2C_BUNDLE,
        customers: [
          {
            id: "cust-1",
            code: "C-01",
            name: "Customer One",
            is_active: true,
            credit_limit_minor: "0",
            payment_terms_days: 30,
          } as never,
        ],
      },
      isLoading: false,
      onRefreshAll: async () => undefined,
      requestedTab: { tab: "invoices", nonce: 1 },
    })
  );
  assert.ok(o2cWithCustomerHtml.includes('data-testid="o2c-inv-catalog-prerequisite"'));

  const p2pTenant = {
    ...createEmptyTenantContext(),
    actorPermissions: ["stock_adjustment.create"],
  };
  const p2pHtml = renderToStaticMarkup(
    React.createElement(P2pInventoryWorkspaceView, {
      locale: "ar",
      isOnline: true,
      tenantContext: p2pTenant,
      entityContext: null,
      apiClient: makeClient(),
      items: [],
      uoms: [],
      warehouses: [],
      data: {
        ...EMPTY_P2P_BUNDLE,
        goodsReceipts: [
          {
            id: "gr-1",
            document_number: "GR-001",
            party_link_id: "sup-1",
            supplier_name: "Supplier One",
            workflow_status: "inspected",
            lines: [],
          } as never,
        ],
      },
      isLoading: false,
      onRefreshAll: async () => undefined,
      requestedTab: { tab: "goods-receipts", nonce: 1 },
    })
  );
  assert.ok(p2pHtml.includes('data-testid="p2p-gr-supplier-prerequisite"'));
  assert.ok(p2pHtml.includes('data-testid="p2p-gr-catalog-prerequisite"'));
  assert.ok(p2pHtml.includes('data-testid="p2p-gr-review-summary"'));
  assert.ok(p2pHtml.includes('aria-hidden="true" data-testid="p2p-gr-status-GR-001">inspected</span>'));
});

test("Batch 2.7: CON-13 zero hardcoded default currency literals in Batch 2 source files", () => {
  const batch2Files = [
    "src/components/ui/DocumentStatusBadge.tsx",
    "src/components/ui/FormSectionCard.tsx",
    "src/components/onboarding/OnboardingWizardView.tsx",
    "src/components/JournalLedgerView.tsx",
    "src/components/accounting/ChartOfAccountsView.tsx",
    "src/components/o2c/O2cWorkspaceView.tsx",
    "src/components/p2p/P2pInventoryWorkspaceView.tsx",
  ];
  for (const rel of batch2Files) {
    const content = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
    assert.equal(/'USD'|"USD"|'SAR'|"SAR"/.test(content), false, `Found default currency literal in ${rel}`);
  }
});
