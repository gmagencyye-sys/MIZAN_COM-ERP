import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { MizanWebApiClient, type EntityContextData } from "../src/api/mizanApiClient";
import * as firebaseAuth from "../src/auth/firebaseAuth";
import {
  computeExecutiveAnalytics,
  computeExecutiveKpis,
} from "../src/domain/executiveMetrics";
import { getDictionary } from "../src/domain/i18n";
import { createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";
import { resolveCurrencyScale } from "../src/components/batch3/Batch3Shared";
import { BarcodeBatchesView } from "../src/components/inventory/BarcodeBatchesView";
import { DebitNoteView } from "../src/components/DebitNoteView";
import { OperationalModuleView } from "../src/components/OperationalModuleView";
import { OverviewView } from "../src/components/OverviewView";
import {
  EMPTY_O2C_BUNDLE,
  O2cWorkspaceView,
  estimateInvoiceTotalsMinor,
} from "../src/components/o2c/O2cWorkspaceView";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webAppRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(webAppRoot, "..");

const dummyClient = new MizanWebApiClient({
  baseUrl: "https://api.mizan.invalid",
  getBearerToken: async () => "dummy-token-c3a",
  isOnline: () => true,
});

const dummyTenantCtx = {
  ...createEmptyTenantContext(),
  accountingEntityId: "22222222-2222-4222-8222-222222222222",
  accountingEntityName: "C3-A Test Entity",
  fiscalPeriodId: "33333333-3333-4333-8333-333333333333",
  currencyCode: "SAR",
  currencyScale: 2,
  actorRoleCode: "owner" as const,
  actorPermissions: [
    "debit_note.create",
    "debit_note.post",
    "item_batch.read",
    "item_batch.create",
  ],
};

test("C3-A Workstream A: CON-13 fail-closed currencyScale & unit_scale guarantees", () => {
  const kpisNullScale = computeExecutiveKpis({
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
  assert.equal(kpisNullScale.currencyScale, null);
  assert.equal(kpisNullScale.currencyCode, null);

  const analyticsNullScale = computeExecutiveAnalytics({
    kpis: kpisNullScale,
    salesInvoices: [],
    supplierInvoices: [],
    expenses: [],
  });
  assert.equal(analyticsNullScale.baseScale, null);
  assert.equal(analyticsNullScale.baseCurrencyCode, null);

  const emptyCtx = createEmptyTenantContext();
  assert.equal(resolveCurrencyScale(null, emptyCtx, "JPY"), null);

  const batchesHtml = renderToStaticMarkup(
    React.createElement(BarcodeBatchesView, {
      locale: "en",
      dict: getDictionary("en"),
      isOnline: true,
      apiClient: dummyClient,
      accountingEntityId: dummyTenantCtx.accountingEntityId,
      initialSubTab: "batches",
      uoms: [
        {
          id: "uom-kg",
          code: "KG",
          name: "Kilogram",
          unit_scale: 3,
        },
      ],
      items: [
        {
          id: "item-1",
          sku: "SKU-01",
          name: "Dates",
          uom_id: "uom-kg",
          unit_scale: 3,
        },
      ],
      warehouses: [{ id: "wh-1", code: "WH-01", name: "Main WH" }],
      suppliers: [{ id: "sup-1", code: "SUP-01", name: "Al-Noor Trading" }],
    })
  );
  assert.ok(batchesHtml.includes("batch-unit-scale-select"));
  assert.ok(!batchesHtml.includes("scale=2"));

  for (const rel of [
    "src/App.tsx",
    "src/domain/executiveMetrics.ts",
    "src/components/batch3/Batch3Shared.tsx",
    "src/components/batch3/FxRatesRevalView.tsx",
    "src/components/batch3/FixedAssetsView.tsx",
    "src/components/batch3/TreasuryBankReconView.tsx",
    "src/components/batch3/FinancialReportsView.tsx",
  ]) {
    const src = fs.readFileSync(path.join(webAppRoot, rel), "utf8");
    assert.ok(!src.includes("?? 2"), `${rel} must not contain '?? 2' scale fallback`);
  }

  const coaSrc = fs.readFileSync(
    path.join(webAppRoot, "src/components/accounting/ChartOfAccountsView.tsx"),
    "utf8"
  );
  assert.ok(!coaSrc.includes("minor_unit_scale: 2"));

  const o2cSrc = fs.readFileSync(
    path.join(webAppRoot, "src/components/o2c/O2cWorkspaceView.tsx"),
    "utf8"
  );
  assert.ok(o2cSrc.includes("inv-line-unit-scale-select-"));
  assert.ok(!o2cSrc.includes("unit_scale: 2"));

  const batchesSrc = fs.readFileSync(
    path.join(webAppRoot, "src/components/inventory/BarcodeBatchesView.tsx"),
    "utf8"
  );
  assert.ok(!batchesSrc.includes("/ 100n"));
  assert.ok(!batchesSrc.includes("scale=2"));
});

test("C3-A Workstream B: DebitNoteView & OperationalModuleView & App.tsx live server wiring", async () => {
  for (const locale of ["ar", "en"] as const) {
    const dnHtml = renderToStaticMarkup(
      React.createElement(DebitNoteView, {
        locale,
        dict: getDictionary(locale),
        isOnline: true,
        tenantContext: dummyTenantCtx,
        suppliers: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            workspace_party_id: "77777777-7777-4777-8777-777777777777",
            accounting_entity_id: dummyTenantCtx.accountingEntityId,
            code: "SUP-001",
            display_name: "Gulf Supplies",
            party_kind: "supplier",
            supplier_status: "active",
            is_active: true,
            tax_number: null,
            phone: null,
            email: null,
            address_text: null,
            currency_code: "SAR",
            payment_terms_days: 30,
            ap_account_id: "55555555-5555-4555-8555-555555555555",
            control_account_id: "55555555-5555-4555-8555-555555555555",
            duplicate_tax_review_flag: false,
            duplicate_tax_review_note: null,
            open_payable_minor: "0",
            open_invoice_count: 0,
            notes: null,
            version: 1,
            created_at_utc: "2026-03-01T00:00:00.000Z",
            updated_at_utc: "2026-03-01T00:00:00.000Z",
          },
        ],
        supplierInvoices: [
          {
            id: "44444444-4444-4444-8444-444444444444",
            document_number: "PINV-2026-01",
            party_link_id: "11111111-1111-4111-8111-111111111111",
            fiscal_period_id: dummyTenantCtx.fiscalPeriodId,
            supplier_reference: null,
            issue_date: "2026-03-01",
            due_date: "2026-03-31",
            currency_code: "SAR",
            subtotal_minor: "15000",
            tax_total_minor: "0",
            grand_total_minor: "15000",
            outstanding_minor: "15000",
            status: "posted",
            workflow_status: "approved",
            match_status: "matched",
            match_exceptions: [],
            journal_entry_id: null,
            version: 1,
            created_at_utc: "2026-03-01T00:00:00.000Z",
          },
        ],
        ledgerAccounts: [
          {
            id: "55555555-5555-4555-8555-555555555555",
            code: "2100",
            name: "Accounts Payable",
            account_class: "liability",
            currency_code: "SAR",
            is_postable: true,
          },
          {
            id: "66666666-6666-4666-8666-666666666666",
            code: "5100",
            name: "Purchase Returns Offset",
            account_class: "expense",
            currency_code: "SAR",
            is_postable: true,
          },
        ],
        onPostDebitNote: async () => "ok",
      })
    );
    assert.ok(dnHtml.includes("debit-note-supplier-select"));
    assert.ok(dnHtml.includes("debit-note-invoice-select"));
    assert.ok(dnHtml.includes("debit-note-ap-account-select"));
    assert.ok(dnHtml.includes("debit-note-offset-account-select"));
    assert.ok(dnHtml.includes("SUP-001"));
    assert.ok(dnHtml.includes("Gulf Supplies"));
    assert.ok(dnHtml.includes("PINV-2026-01"));
    assert.ok(dnHtml.includes("2100"));
    assert.ok(dnHtml.includes("5100"));
    assert.ok(!dnHtml.includes("item_id"));

    const opHtml = renderToStaticMarkup(
      React.createElement(OperationalModuleView, {
        locale,
        dict: getDictionary(locale),
        section: "operations",
        isOnline: true,
        accountingEntityId: dummyTenantCtx.accountingEntityId,
        v1ManifestOverride: {
          accounting_entity_id: dummyTenantCtx.accountingEntityId,
          actor_role: "accountant",
          module_count: 33,
          modules: [
            {
              code: "M32",
              priority: "P2C",
              nameEn: "Fixed Assets",
              nameAr: "الأصول الثابتة",
              canonicalPath: "/fixed-assets",
              requiredReadPermission: "fixed_asset.read",
              accessible: true,
            },
            {
              code: "M33",
              priority: "P2C",
              nameEn: "Depreciation Runs",
              nameAr: "الإهلاك الدوري",
              canonicalPath: "/depreciation-runs",
              requiredReadPermission: "depreciation.read",
              accessible: false,
            },
          ],
        },
        onLookupIdempotency: async () => "ok",
      })
    );
    assert.ok(opHtml.includes("v1-manifest-actor-role"));
    assert.ok(opHtml.includes("accountant"));
    assert.ok(opHtml.includes("v1-manifest-rbac-badge-M32"));
    assert.ok(opHtml.includes("v1-manifest-rbac-badge-M33"));
    assert.ok(opHtml.includes(locale === "ar" ? "مصرّح" : "Accessible"));
    assert.ok(opHtml.includes(locale === "ar" ? "مقيّد" : "Restricted"));
  }

  let capturedUrl = "";
  const clientWithMock = new MizanWebApiClient({
    baseUrl: "https://api.mizan.invalid",
    getBearerToken: async () => "dummy-token-c3a",
    isOnline: () => true,
    fetchImpl: (async (input: RequestInfo | URL) => {
      capturedUrl = typeof input === "string" ? input : input.toString();
      return new Response(
        JSON.stringify({
          ok: true,
          data: {
            accounting_entity_id: dummyTenantCtx.accountingEntityId,
            actor_role: "owner",
            module_count: 33,
            modules: [],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch,
  });

  const res = await clientWithMock.getV1ModuleManifest(dummyTenantCtx.accountingEntityId);
  assert.equal(res.ok, true);
  assert.equal(
    capturedUrl,
    `https://api.mizan.invalid/api/v1/entities/${dummyTenantCtx.accountingEntityId}/modules/v1-manifest`
  );

  const appSrc = fs.readFileSync(path.join(webAppRoot, "src/App.tsx"), "utf8");
  assert.ok(appSrc.includes("suppliers={p2pData.suppliers}"));
  assert.ok(appSrc.includes("supplierInvoices={p2pData.supplierInvoices}"));
  assert.ok(appSrc.includes("ledgerAccounts={entityContext?.ledger_accounts ?? []}"));
  assert.ok(appSrc.includes("uoms={o2cData.uoms}"));
  assert.ok(appSrc.includes("accountingEntityId={tenantContext.accountingEntityId}"));
});

test("C3-A Workstream C: Firebase Auth Google Sign-In, Password Reset & Workbox NetworkOnly", () => {
  assert.equal(typeof firebaseAuth.signInWithFirebaseGoogle, "function");
  assert.equal(typeof firebaseAuth.sendFirebasePasswordReset, "function");

  const authSrc = fs.readFileSync(path.join(webAppRoot, "src/auth/firebaseAuth.ts"), "utf8");
  assert.ok(authSrc.includes("GoogleAuthProvider"));
  assert.ok(authSrc.includes("signInWithPopup"));
  assert.ok(authSrc.includes("sendPasswordResetEmail"));
  assert.ok(authSrc.includes("inMemoryPersistence"));
  assert.ok(authSrc.includes("ANONYMOUS_AUTH_FORBIDDEN"));

  const configuredHtml = renderToStaticMarkup(
    React.createElement(OverviewView, {
      locale: "en",
      dict: getDictionary("en"),
      apiBaseUrl: "https://api.mizan.invalid",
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
      tenantContext: createEmptyTenantContext(),
      isSyncing: false,
      lastSyncMessage: null,
      onUpdateConfig: () => {},
      onSignInEmail: async () => {},
      onSignInGoogle: async () => {},
      onSendPasswordReset: async () => ({ ok: true, message: "sent" }),
      onSignOut: async () => {},
      onTriggerSync: () => {},
      onNavigateSection: () => {},
    })
  );
  assert.ok(configuredHtml.includes("auth-google-btn"));
  assert.ok(configuredHtml.includes("auth-forgot-password-btn"));

  const unconfiguredHtml = renderToStaticMarkup(
    React.createElement(OverviewView, {
      locale: "en",
      dict: getDictionary("en"),
      apiBaseUrl: "https://api.mizan.invalid",
      isOnline: true,
      authSession: {
        configured: false,
        signedIn: false,
        uid: null,
        email: null,
        displayName: null,
        emailVerified: false,
      },
      authError: null,
      authBusy: false,
      tenantContext: createEmptyTenantContext(),
      isSyncing: false,
      lastSyncMessage: null,
      onUpdateConfig: () => {},
      onSignInEmail: async () => {},
      onSignOut: async () => {},
      onTriggerSync: () => {},
      onNavigateSection: () => {},
    })
  );
  assert.ok(unconfiguredHtml.includes("auth-unconfigured-notice"));

  const viteSrc = fs.readFileSync(path.join(webAppRoot, "vite.config.ts"), "utf8");
  assert.ok(viteSrc.includes('url.pathname.startsWith("/api/")'));
  assert.ok(viteSrc.includes('handler: "NetworkOnly"'));
});

test("C3-A Workstream D: Media OpenAPI 3.1 contracts & Web client binary/JSON handling", async () => {
  const openapi = JSON.parse(
    fs.readFileSync(path.join(repoRoot, "backend-core/openapi/mizan-v2.openapi.json"), "utf8")
  ) as {
    paths: Record<string, Record<string, { requestBody?: unknown; responses?: Record<string, { content?: unknown }> }>>;
    components?: { schemas?: Record<string, unknown> };
  };

  const schemas = openapi.components?.schemas ?? {};
  for (const name of [
    "MediaAssetOutput",
    "MediaAssetResponseEnvelope",
    "MediaAssetWithContentResponseEnvelope",
    "UploadMediaImageRequest",
    "UploadEntityLogoRequest",
  ]) {
    assert.ok(Boolean(schemas[name]), `Missing OpenAPI schema ${name}`);
  }

  assert.ok(openapi.paths["/profile/avatar"]?.get?.responses?.["200"]?.content);
  assert.ok(openapi.paths["/profile/avatar"]?.put?.requestBody);
  assert.ok(openapi.paths["/profile/avatar"]?.put?.responses?.["200"]?.content);
  assert.ok(openapi.paths["/entities/{ae_id}/logo"]?.put?.requestBody);
  assert.ok(openapi.paths["/entities/{ae_id}/logo"]?.put?.responses?.["200"]?.content);
  assert.ok(
    openapi.paths["/entities/{ae_id}/media-assets/{asset_id}"]?.get?.responses?.["200"]?.content
  );

  let mode: "avatar" | "private" = "avatar";
  const mediaClient = new MizanWebApiClient({
    baseUrl: "https://api.mizan.invalid",
    getBearerToken: async () => "dummy-token-c3a",
    isOnline: () => true,
    fetchImpl: (async () => {
      if (mode === "avatar") {
        return new Response(new Uint8Array([137, 80, 78, 71]), {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      }
      return new Response(
        JSON.stringify({
          ok: true,
          data: {
            id: "asset-1",
            owner_scope: "entity",
            mime_type: "image/png",
            byte_size: 4,
            created_at_utc: "2026-04-01T00:00:00.000Z",
          },
          content_base64: "iVBORw==",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch,
  });

  const avatarRes = await mediaClient.getProfileAvatar();
  assert.equal(avatarRes.ok, true);
  assert.equal(avatarRes.data?.mimeType, "image/png");
  assert.equal(avatarRes.data?.blob.size, 4);

  mode = "private";
  const privateRes = await mediaClient.getPrivateMediaAsset(
    dummyTenantCtx.accountingEntityId,
    "asset-1"
  );
  assert.equal(privateRes.ok, true);
  assert.equal(privateRes.data?.asset.id, "asset-1");
  assert.equal(privateRes.data?.content_base64, "iVBORw==");
});

test("C3-A Workstream E + C3-Brand: Unified MIZANCOM ERP360 commercial branding", () => {
  assert.equal(getDictionary("en").appTitle, "MIZANCOM ERP360");
  assert.equal(getDictionary("ar").appTitle, "MIZANCOM ERP360");

  const indexHtml = fs.readFileSync(path.join(webAppRoot, "index.html"), "utf8");
  assert.ok(indexHtml.includes("<title>MIZANCOM ERP360"));

  const viteSrc = fs.readFileSync(path.join(webAppRoot, "vite.config.ts"), "utf8");
  assert.ok(viteSrc.includes('name: "MIZANCOM ERP360"'));
  assert.ok(viteSrc.includes('short_name: "MIZANCOM ERP360"'));
  assert.ok(viteSrc.includes('theme_color: "#881C2D"'));

  const metadata = JSON.parse(
    fs.readFileSync(path.join(repoRoot, "metadata.json"), "utf8")
  ) as { name: string };
  assert.equal(metadata.name, "MIZANCOM ERP360");

  const androidStrings = fs.readFileSync(
    path.join(repoRoot, "app/src/main/res/values/strings.xml"),
    "utf8"
  );
  assert.ok(androidStrings.includes('<string name="app_name">MIZANCOM ERP360</string>'));
});

test("Run 114 Surgical Closure: O2C UOM scale, fail-closed tax_rate_bps (null/0%/active), and resolveCurrencyScale foreign isolation", () => {
  const o2cSrc = fs.readFileSync(
    path.join(webAppRoot, "src/components/o2c/O2cWorkspaceView.tsx"),
    "utf8"
  );
  assert.ok(!o2cSrc.includes("useState(2)"), "uomScale must not default to 2");
  assert.ok(!o2cSrc.includes("tax_rate_bps: 0"), "tax_rate_bps must not default or reset to 0");

  const sampleEntityCtx: EntityContextData = {
    accounting_entity_id: dummyTenantCtx.accountingEntityId,
    accounting_entity_name: "Run 114 Test Entity",
    workspace_id: "11111111-1111-4111-8111-111111111111",
    legal_entity_id: null,
    legal_entity_name: null,
    country_code: "SA",
    base_currency: {
      code: "SAR",
      name: "Saudi Riyal",
      minor_unit_scale: 2,
    },
    currencies: [
      { code: "SAR", name: "Saudi Riyal", minor_unit_scale: 2, is_base: true },
      { code: "KWD", name: "Kuwaiti Dinar", minor_unit_scale: 3, is_base: false },
    ],
    sites: [],
    fiscal_periods: [
      {
        id: dummyTenantCtx.fiscalPeriodId,
        period_code: "2026-04",
        start_date: "2026-04-01",
        end_date: "2026-04-30",
        status: "open",
      },
    ],
    tax_rates: [
      {
        id: "99999999-9999-4999-8999-999999999999",
        code: "VAT-15",
        name: "Saudi VAT 15%",
        rate_bps: 1500,
        country_code: "SA",
        is_zatca_applicable: true,
        is_active: true,
      },
    ],
    ledger_accounts: [],
    cash_accounts: [],
    bank_accounts: [],
    uoms: [],
    posting_maps: {},
    actor: {
      user_id: "user-run114",
      username: "owner",
      display_name: "Run 114 Owner",
      role_code: "owner",
      permissions: ["uom.create", "sales_invoice.create", "sales_invoice.update"],
    },
  };

  // 1) UOM scale without selection: empty initial option + 0..6 choices + no preselected scale 2
  const catalogHtml = renderToStaticMarkup(
    React.createElement(O2cWorkspaceView, {
      locale: "en",
      isOnline: true,
      tenantContext: dummyTenantCtx,
      entityContext: sampleEntityCtx,
      apiClient: dummyClient,
      data: EMPTY_O2C_BUNDLE,
      isLoading: false,
      onRefreshAll: async () => {},
      requestedTab: { tab: "catalog", nonce: 1 },
    })
  );
  assert.ok(catalogHtml.includes('data-testid="uom-scale-select"'));
  assert.ok(catalogHtml.includes('<option value="" selected="">'));
  for (const s of [0, 1, 2, 3, 4, 5, 6]) {
    assert.ok(catalogHtml.includes(`value="${s}"`), `Missing UOM scale option ${s}`);
  }
  assert.ok(!catalogHtml.includes('<option value="2" selected="">'));

  // 2) Tax without selection: SSR renders blank first -> active rates -> explicit 0%; estimator fails closed
  const invoicesHtml = renderToStaticMarkup(
    React.createElement(O2cWorkspaceView, {
      locale: "en",
      isOnline: true,
      tenantContext: dummyTenantCtx,
      entityContext: sampleEntityCtx,
      apiClient: dummyClient,
      data: EMPTY_O2C_BUNDLE,
      isLoading: false,
      onRefreshAll: async () => {},
      requestedTab: { tab: "invoices", nonce: 2 },
    })
  );
  assert.ok(invoicesHtml.includes('data-testid="inv-line-tax-select-0"'));
  const taxSelectIdx = invoicesHtml.indexOf('data-testid="inv-line-tax-select-0"');
  const taxSelectSlice = invoicesHtml.slice(taxSelectIdx, taxSelectIdx + 900);
  const blankOptPos = taxSelectSlice.indexOf('<option value="" selected="">');
  const vatOptPos = taxSelectSlice.indexOf('value="rate:');
  const zeroOptPos = taxSelectSlice.indexOf('value="category:exempt"');
  assert.ok(blankOptPos > 0 && vatOptPos > blankOptPos && zeroOptPos > vatOptPos);
  assert.ok(invoicesHtml.includes("— (Select Tax)"));
  assert.ok(invoicesHtml.includes("— (Incomplete)"));

  const missingTaxEst = estimateInvoiceTotalsMinor([
    {
      item_id: "",
      warehouse_id: "",
      description: "Service A",
      quantity_scaled: "200",
      unit_scale: 2,
      unit_price_minor: "5000",
      tax_rate_bps: null,
    },
  ]);
  assert.equal(missingTaxEst.hasMissingTax, true);
  assert.equal(missingTaxEst.taxMinor, null);
  assert.equal(missingTaxEst.grandTotalMinor, null);

  // 3) Explicit zero-tax category (no client-supplied basis-point rate)
  const explicitZeroTaxEst = estimateInvoiceTotalsMinor([
    {
      item_id: "",
      warehouse_id: "",
      description: "Exempt Supply",
      quantity_scaled: "200",
      unit_scale: 2,
      unit_price_minor: "5000",
      tax_rate_bps: null,
      tax_category: "exempt",
    },
  ]);
  assert.equal(explicitZeroTaxEst.hasMissingTax, false);
  assert.equal(explicitZeroTaxEst.hasInvalidNumber, false);
  assert.equal(explicitZeroTaxEst.subtotalMinor, 10000n);
  assert.equal(explicitZeroTaxEst.taxMinor, 0n);
  assert.equal(explicitZeroTaxEst.grandTotalMinor, 10000n);

  // 4) Actual active tax rate (1500 bps = 15%)
  const activeTaxEst = estimateInvoiceTotalsMinor([
    {
      item_id: "",
      warehouse_id: "",
      description: "Taxable Supply",
      quantity_scaled: "200",
      unit_scale: 2,
      unit_price_minor: "5000",
      tax_rate_bps: 1500,
    },
  ]);
  assert.equal(activeTaxEst.hasMissingTax, false);
  assert.equal(activeTaxEst.hasInvalidNumber, false);
  assert.equal(activeTaxEst.subtotalMinor, 10000n);
  assert.equal(activeTaxEst.taxMinor, 1500n);
  assert.equal(activeTaxEst.grandTotalMinor, 11500n);

  // 5) resolveCurrencyScale: base currency, known foreign currency, and unknown foreign currency
  assert.equal(resolveCurrencyScale(sampleEntityCtx, dummyTenantCtx, "SAR"), 2);
  assert.equal(resolveCurrencyScale(sampleEntityCtx, dummyTenantCtx, "KWD"), 3);
  assert.equal(resolveCurrencyScale(sampleEntityCtx, dummyTenantCtx, "JPY"), null);

  const entityWithoutCurrencies: EntityContextData = {
    ...sampleEntityCtx,
    currencies: [],
  };
  assert.equal(resolveCurrencyScale(entityWithoutCurrencies, dummyTenantCtx, "SAR"), 2);
  assert.equal(resolveCurrencyScale(entityWithoutCurrencies, dummyTenantCtx, "EUR"), null);
});
