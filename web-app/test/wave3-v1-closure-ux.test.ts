import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  CANONICAL_POSTING_MAP_KEYS_30,
  MizanWebApiClient,
} from "../src/api/mizanApiClient";
import { getDictionary } from "../src/domain/i18n";
import { WEB_V1_0_THIRTY_THREE_MODULES } from "../src/domain/modulesCatalog";
import { createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";
import { ChartOfAccountsView } from "../src/components/accounting/ChartOfAccountsView";
import { ApprovalsInboxView } from "../src/components/governance/ApprovalsInboxView";
import { JournalLedgerView } from "../src/components/JournalLedgerView";
import { PeriodCloseView } from "../src/components/batch3/PeriodCloseView";
import { FinancialReportsView } from "../src/components/batch3/FinancialReportsView";
import { GovernanceRbacView } from "../src/components/GovernanceRbacView";
import { OperationalModuleView } from "../src/components/OperationalModuleView";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const dummyClient = new MizanWebApiClient({
  baseUrl: "https://api.mizan.invalid",
  getBearerToken: async () => "dummy-token-w3",
  isOnline: () => true,
});

const fullTenantCtx = {
  ...createEmptyTenantContext(),
  accountingEntityId: "22222222-2222-4222-8222-222222222222",
  accountingEntityName: "Wave 3 Entity",
  currencyCode: "SAR",
  currencyScale: 2,
  actorRoleCode: "owner" as const,
  actorPermissions: [
    "journal_entry.read",
    "journal_entry.create",
    "account.read",
    "account.create",
    "account.update",
    "account.deactivate",
    "account.posting_map.manage",
    "fiscal_period.create",
    "fiscal_period.close",
    "report.read",
    "report.aging.read",
    "party_link.statement.read",
    "approval.read",
    "approval.approve",
    "approval.reject",
    "export.pdf",
  ],
};

test("Wave 3 UX: official 33-module manifest count and 30 posting map keys remain exact", () => {
  assert.equal(WEB_V1_0_THIRTY_THREE_MODULES.length, 33);
  assert.equal(CANONICAL_POSTING_MAP_KEYS_30.length, 30);
});

test("Wave 3 UX: renders ChartOfAccounts, ApprovalsInbox, JournalLedger, PeriodClose, FinancialReports, GovernanceRbac, and OperationalModule cleanly in AR RTL and EN LTR", () => {
  for (const locale of ["ar", "en"] as const) {
    const dict = getDictionary(locale);

    const coaHtml = renderToStaticMarkup(
      React.createElement(ChartOfAccountsView, {
        locale,
        isOnline: true,
        tenantContext: fullTenantCtx,
        entityContext: null,
        apiClient: dummyClient,
      })
    );
    assert.ok(coaHtml.includes("coa-tab-accounts"));
    assert.ok(coaHtml.includes("coa-tab-posting-maps"));

    const approvalsHtml = renderToStaticMarkup(
      React.createElement(ApprovalsInboxView, {
        locale,
        isOnline: true,
        tenantContext: fullTenantCtx,
        apiClient: dummyClient,
      })
    );
    assert.ok(approvalsHtml.includes("approvals-inbox-view"));

    const journalHtml = renderToStaticMarkup(
      React.createElement(JournalLedgerView, {
        locale,
        dict,
        isOnline: true,
        tenantContext: fullTenantCtx,
        entityContext: null,
        apiClient: dummyClient,
        trialBalanceRows: [],
        onPostJournal: async () => "ok",
      })
    );
    assert.ok(journalHtml.includes("journal-line-account-0"));

    const periodHtml = renderToStaticMarkup(
      React.createElement(PeriodCloseView, {
        locale,
        isOnline: true,
        tenantContext: fullTenantCtx,
        apiClient: dummyClient,
        periods: [],
        onRefreshAll: async () => {},
      })
    );
    assert.ok(periodHtml.includes("create-fiscal-period-form"));
    assert.ok(periodHtml.includes("fp-code-input"));
    assert.ok(periodHtml.includes("fp-create-btn"));

    const reportsHtml = renderToStaticMarkup(
      React.createElement(FinancialReportsView, {
        locale,
        isOnline: true,
        tenantContext: fullTenantCtx,
        entityContext: null,
        apiClient: dummyClient,
        customers: [],
      })
    );
    assert.ok(reportsHtml.includes("print-report-pdf-btn"));
    assert.ok(reportsHtml.includes("ar_aging") || reportsHtml.includes("AR Aging") || reportsHtml.includes("أعمار الذمم المدينة"));

    const govHtml = renderToStaticMarkup(
      React.createElement(GovernanceRbacView, {
        locale,
        dict,
        rbacCatalog: null,
        auditEvents: [
          {
            id: "ev-1",
            action_type: "account.created",
            target_table: "ledger_accounts",
            target_id: "12345678-1234-4234-8234-123456789012",
            actor_user_id: "user-1",
            created_at: "2026-03-01T10:00:00.000Z",
          },
        ],
        auditTotalCount: 120,
        auditLimit: 50,
        auditOffset: 50,
        onAuditPageChange: () => {},
      })
    );
    assert.ok(govHtml.includes("audit-pagination-bar"));
    assert.ok(govHtml.includes("audit-pagination-prev"));
    assert.ok(govHtml.includes("audit-pagination-next"));

    const opHtml = renderToStaticMarkup(
      React.createElement(OperationalModuleView, {
        locale,
        dict,
        section: "operations",
        isOnline: true,
        onLookupIdempotency: async () => "ok",
      })
    );
    assert.ok(opHtml.includes("LOCAL_COMMITTED"));
    assert.ok(opHtml.includes("CLOUD_POSTED"));
  }
});

test("Wave 3 UX: print CSS uses clean A4 @media print, FinancialReports gates window.print on export.pdf, and App clears Wave 3 state on wipe", () => {
  const css = fs.readFileSync(path.join(rootDir, "src/index.css"), "utf8");
  assert.ok(css.includes("@media print"));
  assert.ok(css.includes("size: A4"));
  assert.ok(css.includes(".no-print"));
  assert.ok(css.includes(".print-only"));

  const reportsSrc = fs.readFileSync(path.join(rootDir, "src/components/batch3/FinancialReportsView.tsx"), "utf8");
  assert.ok(reportsSrc.includes("window.print()"));
  assert.ok(reportsSrc.includes("export.pdf"));

  const appSrc = fs.readFileSync(path.join(rootDir, "src/App.tsx"), "utf8");
  assert.ok(appSrc.includes("setAuditTotalCount(0)"));
  assert.ok(appSrc.includes("setAuditOffset(0)"));
  assert.ok(appSrc.includes("ledger-tab-coa"));
  assert.ok(appSrc.includes("governance-tab-approvals"));
  assert.ok(!appSrc.includes("localStorage.setItem"));
  assert.ok(!appSrc.includes("indexedDB.open"));

  const clientSrc = fs.readFileSync(path.join(rootDir, "src/api/mizanApiClient.ts"), "utf8");
  for (const method of [
    "listJournalEntries",
    "getJournalEntryDetail",
    "listAccounts",
    "createAccount",
    "updateAccount",
    "deactivateAccount",
    "listPostingMaps",
    "upsertPostingMap",
    "createFiscalPeriod",
    "listReceivables",
    "getCustomerStatement",
    "getUnifiedAgingReport",
    "listApprovals",
    "submitApprovalRequest",
    "getApprovalDetail",
    "decideApproval",
  ]) {
    assert.ok(clientSrc.includes(`  ${method}(`), `Missing API client method ${method}`);
  }
  assert.ok(clientSrc.includes('redirect: "error"'));
  assert.ok(clientSrc.includes("isPostable"));
  assert.ok(clientSrc.includes("isActive"));
  assert.ok(clientSrc.includes("supports_reject"));
  assert.ok(clientSrc.includes("reject_block_reason"));

  const coaSrc = fs.readFileSync(path.join(rootDir, "src/components/accounting/ChartOfAccountsView.tsx"), "utf8");
  assert.ok(coaSrc.includes("coa-postable-filter"));
  assert.ok(coaSrc.includes("coa-pagination"));
  assert.ok(coaSrc.includes("account_class"));
  assert.ok(coaSrc.includes("normal_side"));

  const approvalsSrc = fs.readFileSync(path.join(rootDir, "src/components/governance/ApprovalsInboxView.tsx"), "utf8");
  assert.ok(approvalsSrc.includes("supports_reject"));
  assert.ok(approvalsSrc.includes("approval-reject-blocked"));
});
