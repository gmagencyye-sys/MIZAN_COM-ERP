/**
 * Pure BigInt Executive Dashboard Metric Calculators (Zero IEEE-754 floats, Zero fabricated numbers).
 * Per CON-13: zero hardcoded currency codes; callers always pass entity currency from the backend.
 */

import type {
  Batch3ExpenseClaim,
  O2cSalesInvoice,
  P2pSupplierInvoice,
  SubledgerReconciliationReport,
} from "../api/mizanApiClient";

export interface ExecutiveKpiSnapshot {
  readonly currencyCode: string | null;
  readonly currencyScale: number | null;
  readonly postedSalesTotalMinor: bigint;
  readonly openReceivablesMinor: bigint;
  readonly postedSalesCount: number;
  readonly draftSalesCount: number;
  readonly openPayablesMinor: bigint;
  readonly postedSupplierInvoiceCount: number;
  readonly draftSupplierInvoiceCount: number;
  readonly cashAndBankMinor: bigint | null;
  readonly inventoryValueMinor: bigint | null;
  readonly submittedExpensesCount: number;
  readonly unreconciledSubledgersCount: number;
  readonly hasAnyOperationalData: boolean;
}

export interface CurrencyTotalEntry {
  readonly currencyCode: string;
  readonly minor: bigint;
}

export interface DocumentStatusBreakdown {
  readonly draft: number;
  readonly posted: number;
  readonly other: number;
  readonly total: number;
}

export interface ExecutiveAnalyticsSnapshot {
  readonly baseCurrencyCode: string | null;
  readonly baseScale: number | null;
  readonly hasMultiCurrency: boolean;
  readonly distinctCurrencies: readonly string[];
  readonly salesByCurrency: readonly CurrencyTotalEntry[];
  readonly purchasesByCurrency: readonly CurrencyTotalEntry[];
  readonly expensesByCurrency: readonly CurrencyTotalEntry[];
  readonly salesBaseMinor: bigint;
  readonly purchasesAndExpensesBaseMinor: bigint;
  readonly arPositionMinor: bigint;
  readonly apPositionMinor: bigint;
  readonly cashAndBankPositionMinor: bigint | null;
  readonly salesStatus: DocumentStatusBreakdown;
  readonly purchasesStatus: DocumentStatusBreakdown;
  readonly expensesStatus: DocumentStatusBreakdown;
  readonly hasChartData: boolean;
}

export type RoleDashboardFocus = "executive" | "sales" | "purchasing" | "accounting";

export interface RoleFocusMetadata {
  readonly focus: RoleDashboardFocus;
  readonly badgeLabel: string;
  readonly subtitle: string;
  readonly prioritizedKpis: readonly ("sales" | "payables" | "liquidity" | "inventory")[];
  readonly prioritizedActions: readonly (
    | "new-sales-invoice"
    | "new-journal-entry"
    | "new-cash-receipt"
    | "add-customer"
    | "add-item"
    | "stock-movement"
  )[];
}

function parseMinorSafe(raw: string | null | undefined): bigint {
  if (!raw || typeof raw !== "string") return 0n;
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) return 0n;
  return BigInt(trimmed);
}

function addCurrencyAmount(
  map: Map<string, bigint>,
  currencyCode: string | null | undefined,
  amountMinor: bigint
): void {
  const code = currencyCode?.trim().toUpperCase();
  if (!code) return;
  map.set(code, (map.get(code) ?? 0n) + amountMinor);
}

function mapToSortedEntries(map: Map<string, bigint>): CurrencyTotalEntry[] {
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currencyCode, minor]) => ({ currencyCode, minor }));
}

export function computeExecutiveKpis(params: {
  readonly currencyCode: string | null;
  readonly currencyScale: number | null;
  readonly salesInvoices: readonly O2cSalesInvoice[];
  readonly supplierInvoices: readonly P2pSupplierInvoice[];
  readonly expenses: readonly Batch3ExpenseClaim[];
  readonly reconciliationReport: SubledgerReconciliationReport | null;
  readonly customersCount: number;
  readonly suppliersCount: number;
  readonly itemsCount: number;
}): ExecutiveKpiSnapshot {
  const baseCurrency = params.currencyCode?.trim().toUpperCase() || null;
  const scale = params.currencyScale ?? null;

  let postedSalesTotalMinor = 0n;
  let openReceivablesMinor = 0n;
  let postedSalesCount = 0;
  let draftSalesCount = 0;

  for (const inv of params.salesInvoices) {
    if (inv.status === "draft") {
      draftSalesCount += 1;
    } else if (inv.status === "posted") {
      postedSalesCount += 1;
      const matchesBase = !baseCurrency || inv.currency_code.toUpperCase() === baseCurrency;
      if (matchesBase) {
        postedSalesTotalMinor += parseMinorSafe(inv.grand_total_minor);
        openReceivablesMinor += parseMinorSafe(inv.outstanding_minor);
      } else if (inv.base_amount_minor) {
        postedSalesTotalMinor += parseMinorSafe(inv.base_amount_minor);
      }
    }
  }

  let openPayablesMinor = 0n;
  let postedSupplierInvoiceCount = 0;
  let draftSupplierInvoiceCount = 0;

  for (const bill of params.supplierInvoices) {
    if (bill.status === "draft") {
      draftSupplierInvoiceCount += 1;
    } else if (bill.status === "posted") {
      postedSupplierInvoiceCount += 1;
      const matchesBase = !baseCurrency || bill.currency_code.toUpperCase() === baseCurrency;
      if (matchesBase) {
        openPayablesMinor += parseMinorSafe(bill.outstanding_minor);
      }
    }
  }

  const submittedExpensesCount = params.expenses.filter((e) => e.status === "submitted").length;

  let cashAndBankMinor: bigint | null = null;
  let inventoryValueMinor: bigint | null = null;
  let unreconciledSubledgersCount = 0;

  if (params.reconciliationReport) {
    for (const row of params.reconciliationReport.rows) {
      if (row.subledger_code === "CASH") {
        cashAndBankMinor = parseMinorSafe(row.subledger_minor);
      } else if (row.subledger_code === "INVENTORY") {
        inventoryValueMinor = parseMinorSafe(row.subledger_minor);
      }
      if (!row.reconciled) {
        unreconciledSubledgersCount += 1;
      }
    }
  }

  const hasAnyOperationalData =
    params.salesInvoices.length > 0 ||
    params.supplierInvoices.length > 0 ||
    params.customersCount > 0 ||
    params.suppliersCount > 0 ||
    params.itemsCount > 0 ||
    params.expenses.length > 0;

  return {
    currencyCode: baseCurrency,
    currencyScale: scale,
    postedSalesTotalMinor,
    openReceivablesMinor,
    postedSalesCount,
    draftSalesCount,
    openPayablesMinor,
    postedSupplierInvoiceCount,
    draftSupplierInvoiceCount,
    cashAndBankMinor,
    inventoryValueMinor,
    submittedExpensesCount,
    unreconciledSubledgersCount,
    hasAnyOperationalData,
  };
}

export function computeExecutiveAnalytics(params: {
  readonly kpis: ExecutiveKpiSnapshot;
  readonly salesInvoices: readonly O2cSalesInvoice[];
  readonly supplierInvoices: readonly P2pSupplierInvoice[];
  readonly expenses: readonly Batch3ExpenseClaim[];
}): ExecutiveAnalyticsSnapshot {
  const baseCurrency = params.kpis.currencyCode;
  const salesMap = new Map<string, bigint>();
  const purchasesMap = new Map<string, bigint>();
  const expensesMap = new Map<string, bigint>();
  const currencySet = new Set<string>();
  if (baseCurrency) currencySet.add(baseCurrency);

  let salesDraft = 0;
  let salesPosted = 0;
  let salesOther = 0;
  for (const inv of params.salesInvoices) {
    const code = inv.currency_code?.trim().toUpperCase();
    if (code) currencySet.add(code);
    if (inv.status === "draft") {
      salesDraft += 1;
    } else if (inv.status === "posted") {
      salesPosted += 1;
      addCurrencyAmount(salesMap, code, parseMinorSafe(inv.grand_total_minor));
    } else {
      salesOther += 1;
    }
  }

  let purchDraft = 0;
  let purchPosted = 0;
  let purchOther = 0;
  let purchasesBaseMinor = 0n;
  for (const bill of params.supplierInvoices) {
    const code = bill.currency_code?.trim().toUpperCase();
    if (code) currencySet.add(code);
    if (bill.status === "draft") {
      purchDraft += 1;
    } else if (bill.status === "posted") {
      purchPosted += 1;
      const grand = parseMinorSafe(bill.grand_total_minor);
      addCurrencyAmount(purchasesMap, code, grand);
      if (!baseCurrency || code === baseCurrency) {
        purchasesBaseMinor += grand;
      }
    } else {
      purchOther += 1;
    }
  }

  let expDraft = 0;
  let expPosted = 0;
  let expOther = 0;
  let expensesBaseMinor = 0n;
  for (const exp of params.expenses) {
    const code = exp.currency_code?.trim().toUpperCase();
    if (code) currencySet.add(code);
    if (exp.status === "draft" || exp.status === "submitted" || exp.status === "approved") {
      expDraft += 1;
    } else if (exp.status === "posted" || exp.status === "reimbursed") {
      expPosted += 1;
      addCurrencyAmount(expensesMap, code, parseMinorSafe(exp.total_minor));
      expensesBaseMinor += parseMinorSafe(exp.total_base_minor);
    } else {
      expOther += 1;
    }
  }

  const distinctCurrencies = [...currencySet].sort();
  const hasMultiCurrency = distinctCurrencies.length > 1;
  const salesBaseMinor = params.kpis.postedSalesTotalMinor;
  const purchasesAndExpensesBaseMinor = purchasesBaseMinor + expensesBaseMinor;

  const hasChartData =
    params.salesInvoices.length > 0 ||
    params.supplierInvoices.length > 0 ||
    params.expenses.length > 0 ||
    params.kpis.cashAndBankMinor !== null;

  return {
    baseCurrencyCode: baseCurrency,
    baseScale: params.kpis.currencyScale,
    hasMultiCurrency,
    distinctCurrencies,
    salesByCurrency: mapToSortedEntries(salesMap),
    purchasesByCurrency: mapToSortedEntries(purchasesMap),
    expensesByCurrency: mapToSortedEntries(expensesMap),
    salesBaseMinor,
    purchasesAndExpensesBaseMinor,
    arPositionMinor: params.kpis.openReceivablesMinor,
    apPositionMinor: params.kpis.openPayablesMinor,
    cashAndBankPositionMinor: params.kpis.cashAndBankMinor,
    salesStatus: {
      draft: salesDraft,
      posted: salesPosted,
      other: salesOther,
      total: params.salesInvoices.length,
    },
    purchasesStatus: {
      draft: purchDraft,
      posted: purchPosted,
      other: purchOther,
      total: params.supplierInvoices.length,
    },
    expensesStatus: {
      draft: expDraft,
      posted: expPosted,
      other: expOther,
      total: params.expenses.length,
    },
    hasChartData,
  };
}

export function resolveRoleDashboardFocus(roleCode: string | null | undefined): RoleDashboardFocus {
  const normalized = roleCode?.trim().toLowerCase() ?? "";
  if (normalized === "accountant" || normalized === "auditor" || normalized === "finance") {
    return "accounting";
  }
  if (normalized === "operator" || normalized === "sales" || normalized === "cashier") {
    return "sales";
  }
  if (normalized === "purchasing" || normalized === "inventory" || normalized === "warehouse") {
    return "purchasing";
  }
  return "executive";
}

export function getRoleFocusMetadata(
  focus: RoleDashboardFocus,
  locale: "ar" | "en"
): RoleFocusMetadata {
  const isAr = locale === "ar";
  switch (focus) {
    case "accounting":
      return {
        focus,
        badgeLabel: isAr ? "تركيز المحاسب: القيود والمطابقة والسيولة" : "Accountant Focus: Ledger & Liquidity",
        subtitle: isAr
          ? "ترتيب أولوياتك المحاسبية: السيولة، الذمم، ثم القيود والمطابقة."
          : "Prioritized for daily accounting: liquidity, receivables/payables, and ledger reconciliation.",
        prioritizedKpis: ["liquidity", "sales", "payables", "inventory"],
        prioritizedActions: [
          "new-journal-entry",
          "new-cash-receipt",
          "new-sales-invoice",
          "stock-movement",
          "add-customer",
          "add-item",
        ],
      };
    case "sales":
      return {
        focus,
        badgeLabel: isAr ? "تركيز العمليات والمبيعات: الفوترة والتحصيل" : "Sales Focus: Invoicing & Collections",
        subtitle: isAr
          ? "ترتيب أولوياتك التشغيلية: المبيعات والتحصيل والعملاء والأصناف."
          : "Prioritized for sales operations: invoicing, cash receipts, customers, and items.",
        prioritizedKpis: ["sales", "inventory", "liquidity", "payables"],
        prioritizedActions: [
          "new-sales-invoice",
          "new-cash-receipt",
          "add-customer",
          "add-item",
          "stock-movement",
          "new-journal-entry",
        ],
      };
    case "purchasing":
      return {
        focus,
        badgeLabel: isAr ? "تركيز المشتريات والمخزون: الموردون والتوريد" : "Purchasing Focus: Suppliers & Stock",
        subtitle: isAr
          ? "ترتيب أولوياتك للمشتريات والمخزون: التزامات الموردين وتقييم المخزون."
          : "Prioritized for purchasing & stock: supplier payables, inventory value, and transfers.",
        prioritizedKpis: ["payables", "inventory", "liquidity", "sales"],
        prioritizedActions: [
          "stock-movement",
          "add-item",
          "new-sales-invoice",
          "add-customer",
          "new-cash-receipt",
          "new-journal-entry",
        ],
      };
    default:
      return {
        focus: "executive",
        badgeLabel: isAr ? "نظرة تنفيذية شاملة" : "Executive Full View",
        subtitle: isAr
          ? "تابع مبيعاتك ومشترياتك وسيولتك النقدية والمهام العاجلة في مكان واحد واضح ومنظم."
          : "Track sales, payables, cash liquidity, and urgent tasks in one clear workspace.",
        prioritizedKpis: ["sales", "payables", "liquidity", "inventory"],
        prioritizedActions: [
          "new-sales-invoice",
          "new-journal-entry",
          "new-cash-receipt",
          "add-customer",
          "add-item",
          "stock-movement",
        ],
      };
  }
}
