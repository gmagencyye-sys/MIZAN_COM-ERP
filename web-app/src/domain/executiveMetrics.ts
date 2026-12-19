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
  readonly currencyScale: number;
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

function parseMinorSafe(raw: string | null | undefined): bigint {
  if (!raw || typeof raw !== "string") return 0n;
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) return 0n;
  return BigInt(trimmed);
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
  const scale = params.currencyScale ?? 2;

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
