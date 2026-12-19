import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getDictionary } from "../src/domain/i18n";
import {
  BUSINESS_NAV_GROUPS,
  searchQuickJumpItems,
} from "../src/domain/modulesCatalog";
import { computeExecutiveKpis } from "../src/domain/executiveMetrics";
import { createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";
import { MizanWebApiClient } from "../src/api/mizanApiClient";
import { LayoutShell } from "../src/components/LayoutShell";
import { OverviewView } from "../src/components/OverviewView";
import { NotificationsCenterView } from "../src/components/notifications/NotificationsCenterView";

test("Batch 1.1: Business navigation defines exactly 7 groups and unique nav-* testIds", () => {
  assert.equal(BUSINESS_NAV_GROUPS.length, 7);
  const expectedIds = [
    "dashboard",
    "sales",
    "purchasing",
    "inventory",
    "accounting",
    "treasury",
    "reports_admin",
  ];
  assert.deepEqual(
    BUSINESS_NAV_GROUPS.map((g) => g.id),
    expectedIds
  );

  const testIds: string[] = [];
  for (const group of BUSINESS_NAV_GROUPS) {
    assert.ok(group.items.length >= 1);
    for (const item of group.items) {
      if (item.testId) {
        testIds.push(item.testId);
      }
    }
  }
  const uniqueTestIds = new Set(testIds);
  assert.equal(uniqueTestIds.size, testIds.length, "Every nav-* testId must be unique");
  for (const required of [
    "nav-overview",
    "nav-notifications",
    "nav-commercial",
    "nav-inventory",
    "nav-batches",
    "nav-ledger",
    "nav-reconciliation",
    "nav-assets",
    "nav-fx",
    "nav-expenses",
    "nav-period_close",
    "nav-treasury",
    "nav-reports",
    "nav-governance",
    "nav-onboarding",
    "nav-operations",
    "nav-settings",
  ]) {
    assert.ok(uniqueTestIds.has(required), `Missing required testId: ${required}`);
  }
});

test("Batch 1.2: Quick Jump search supports Arabic and English queries", () => {
  const arSales = searchQuickJumpItems("فواتير");
  assert.ok(arSales.some((i) => i.key === "commercial"));

  const arExpiry = searchQuickJumpItems("صلاحية");
  assert.ok(arExpiry.some((i) => i.key === "batches"));

  const enBank = searchQuickJumpItems("reconciliation");
  assert.ok(enBank.some((i) => i.key === "reconciliation" || i.key === "treasury"));

  const enSettings = searchQuickJumpItems("diagnostics");
  assert.ok(enSettings.some((i) => i.key === "settings"));

  const empty = searchQuickJumpItems("   ");
  const totalItems = BUSINESS_NAV_GROUPS.reduce((acc, g) => acc + g.items.length, 0);
  assert.equal(empty.length, totalItems);
});

test("Batch 1.3: computeExecutiveKpis uses exact BigInt arithmetic with zero floats", () => {
  const empty = computeExecutiveKpis({
    currencyCode: null,
    currencyScale: null,
    salesInvoices: [],
    supplierInvoices: [],
    expenses: [],
    reconciliationReport: null,
    customersCount: 0,
    suppliersCount: 0,
    itemsCount: 0,
  });
  assert.equal(empty.postedSalesTotalMinor, 0n);
  assert.equal(empty.openReceivablesMinor, 0n);
  assert.equal(empty.openPayablesMinor, 0n);
  assert.equal(empty.submittedExpensesCount, 0);
  assert.equal(empty.hasAnyOperationalData, false);

  const sample = computeExecutiveKpis({
    currencyCode: "EUR",
    currencyScale: 2,
    salesInvoices: [
      {
        id: "si-1",
        status: "posted",
        currency_code: "EUR",
        grand_total_minor: "9007199254740993",
        outstanding_minor: "9007199254740993",
      },
      {
        id: "si-2",
        status: "posted",
        currency_code: "EUR",
        grand_total_minor: "2",
        outstanding_minor: "2",
      },
      {
        id: "si-3",
        status: "draft",
        currency_code: "EUR",
        grand_total_minor: "50000",
        outstanding_minor: "50000",
      },
    ] as never,
    supplierInvoices: [
      {
        id: "pi-1",
        status: "posted",
        currency_code: "EUR",
        outstanding_minor: "25000",
      },
      {
        id: "pi-2",
        status: "draft",
        currency_code: "EUR",
        outstanding_minor: "9999",
      },
    ] as never,
    expenses: [
      { id: "ex-1", status: "submitted" },
      { id: "ex-2", status: "approved" },
      { id: "ex-3", status: "paid" },
    ] as never,
    reconciliationReport: null,
    customersCount: 2,
    suppliersCount: 1,
    itemsCount: 4,
  });

  // Proves exact BigInt precision beyond Number.MAX_SAFE_INTEGER (2^53 - 1)
  assert.equal(sample.postedSalesTotalMinor, 9007199254740995n);
  assert.equal(sample.openReceivablesMinor, 9007199254740995n);
  assert.equal(sample.openPayablesMinor, 25000n);
  assert.equal(sample.submittedExpensesCount, 1);
  assert.equal(sample.postedSalesCount, 2);
  assert.equal(sample.draftSalesCount, 1);
  assert.equal(sample.hasAnyOperationalData, true);
});

test("Batch 1.4: UX-06 isolates technical strings from OverviewView and LayoutShell and keeps permanent auth labels", () => {
  const dictAr = getDictionary("ar");
  const baseTenant = createEmptyTenantContext();

  const overviewHtml = renderToStaticMarkup(
    React.createElement(OverviewView, {
      locale: "ar",
      dict: dictAr,
      apiBaseUrl: "https://staging.example.invalid",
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
      tenantContext: baseTenant,
      isSyncing: false,
      lastSyncMessage: null,
      onUpdateConfig: () => {},
      onSignInEmail: async () => {},
      onSignOut: async () => {},
      onTriggerSync: () => {},
      onNavigateSection: () => {},
    })
  );

  assert.ok(overviewHtml.includes('data-testid="executive-dashboard"'));
  assert.ok(overviewHtml.includes('data-testid="guided-setup-card"'));
  assert.ok(overviewHtml.includes('for="mizan-auth-email"'));
  assert.ok(overviewHtml.includes('id="mizan-auth-email"'));
  assert.ok(overviewHtml.includes('for="mizan-auth-password"'));
  assert.ok(overviewHtml.includes('id="mizan-auth-password"'));

  const forbiddenTokens = [
    "VITE_MIZAN_API_BASE_URL",
    "VITE_FIREBASE_",
    "/api/v1",
    "Authorization: Bearer",
    "ID Token",
    "ADR-023",
    "BigInt",
    "M01",
    "M55",
    "M58",
    "Fail-Closed",
  ];
  for (const token of forbiddenTokens) {
    assert.equal(
      overviewHtml.includes(token),
      false,
      `OverviewView must not leak technical token: ${token}`
    );
  }

  const shellHtml = renderToStaticMarkup(
    React.createElement(
      LayoutShell,
      {
        locale: "ar",
        dict: dictAr,
        darkMode: false,
        isOnline: true,
        canInstall: false,
        activeSection: "overview",
        tenantContext: {
          ...baseTenant,
          accountingEntityId: "11111111-1111-4111-8111-111111111111",
          accountingEntityName: "شركة النخبة التجارية",
          fiscalPeriodId: "22222222-2222-4222-8222-222222222222",
          currencyCode: "EUR",
        },
        onSelectSection: () => {},
        onToggleLocale: () => {},
        onToggleDarkMode: () => {},
        onInstallPwa: () => {},
        onWipeSession: () => {},
        children: React.createElement("div", null, "Content"),
      }
    )
  );

  assert.ok(shellHtml.includes("شركة النخبة التجارية"));
  assert.ok(shellHtml.includes('data-testid="sidebar-quick-jump"'));
  for (const token of forbiddenTokens) {
    assert.equal(
      shellHtml.includes(token),
      false,
      `LayoutShell must not leak technical token: ${token}`
    );
  }
});

test("Batch 1.5: NotificationsCenterView shows bootstrap guard before workspace exists (P1 fix)", () => {
  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizan.test",
    getBearerToken: async () => null,
    isOnline: () => true,
  });

  const html = renderToStaticMarkup(
    React.createElement(NotificationsCenterView, {
      locale: "ar",
      dict: getDictionary("ar"),
      isOnline: true,
      apiClient: client,
      accountingEntityId: "",
      hasBootstrappedWorkspace: false,
    })
  );

  assert.ok(html.includes('data-testid="notifications-bootstrap-required"'));
  assert.equal(html.includes("لا توجد إشعارات"), false);
  assert.equal(html.includes("(M51)"), false);
});
