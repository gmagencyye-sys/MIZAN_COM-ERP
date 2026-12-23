import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, FileText, Landmark, LayoutGrid, Search, Users, X } from "lucide-react";
import type { LocaleCode } from "../../domain/i18n";
import { searchQuickJumpItems, type WorkspaceSectionId } from "../../domain/modulesCatalog";
import type {
  Batch3BankAccount,
  Batch3ExpenseClaim,
  Batch3FixedAsset,
  EntityContextData,
  O2cCustomer,
  O2cItem,
  O2cSalesInvoice,
  P2pSupplier,
  P2pSupplierInvoice,
} from "../../api/mizanApiClient";

export interface GlobalSearchResultItem {
  readonly id: string;
  readonly category: "screen" | "record";
  readonly title: string;
  readonly subtitle: string;
  readonly badge: string;
  readonly section: WorkspaceSectionId;
  readonly subTab?: string;
}

export interface GlobalSearchModalProps {
  readonly open: boolean;
  readonly locale: LocaleCode;
  readonly onClose: () => void;
  readonly onNavigate: (section: WorkspaceSectionId, subTab?: string) => void;
  readonly entityContext?: EntityContextData | null;
  readonly customers?: readonly O2cCustomer[];
  readonly suppliers?: readonly P2pSupplier[];
  readonly salesInvoices?: readonly O2cSalesInvoice[];
  readonly supplierInvoices?: readonly P2pSupplierInvoice[];
  readonly items?: readonly O2cItem[];
  readonly fixedAssets?: readonly Batch3FixedAsset[];
  readonly bankAccounts?: readonly Batch3BankAccount[];
  readonly expenses?: readonly Batch3ExpenseClaim[];
}

export function buildGlobalSearchResults(params: {
  readonly query: string;
  readonly locale: LocaleCode;
  readonly entityContext?: EntityContextData | null;
  readonly customers?: readonly O2cCustomer[];
  readonly suppliers?: readonly P2pSupplier[];
  readonly salesInvoices?: readonly O2cSalesInvoice[];
  readonly supplierInvoices?: readonly P2pSupplierInvoice[];
  readonly items?: readonly O2cItem[];
  readonly fixedAssets?: readonly Batch3FixedAsset[];
  readonly bankAccounts?: readonly Batch3BankAccount[];
  readonly expenses?: readonly Batch3ExpenseClaim[];
}): GlobalSearchResultItem[] {
  const isAr = params.locale === "ar";
  const q = params.query.trim().toLowerCase();

  const screenMatches: GlobalSearchResultItem[] = searchQuickJumpItems(q)
    .slice(0, q ? 8 : 6)
    .map((item) => ({
      id: `screen:${item.key}`,
      category: "screen",
      title: isAr ? item.labelAr : item.labelEn,
      subtitle: isAr ? item.groupLabelAr : item.groupLabelEn,
      badge: isAr ? "شاشة" : "Screen",
      section: item.section,
      subTab: item.subTab,
    }));

  if (!q) {
    return screenMatches;
  }

  const recordMatches: GlobalSearchResultItem[] = [];
  const pushMatch = (item: GlobalSearchResultItem) => {
    if (recordMatches.length < 24) recordMatches.push(item);
  };

  for (const c of params.customers ?? []) {
    if (
      c.display_name.toLowerCase().includes(q) ||
      (c.code ?? "").toLowerCase().includes(q) ||
      (c.tax_number ?? "").toLowerCase().includes(q)
    ) {
      pushMatch({
        id: `cust:${c.id}`,
        category: "record",
        title: c.display_name,
        subtitle: c.code ?? c.tax_number ?? "",
        badge: isAr ? "عميل" : "Customer",
        section: "commercial",
        subTab: "o2c:customers",
      });
    }
  }

  for (const s of params.suppliers ?? []) {
    if (
      s.display_name.toLowerCase().includes(q) ||
      s.code.toLowerCase().includes(q) ||
      (s.tax_number ?? "").toLowerCase().includes(q)
    ) {
      pushMatch({
        id: `sup:${s.id}`,
        category: "record",
        title: s.display_name,
        subtitle: s.code,
        badge: isAr ? "مورد" : "Supplier",
        section: "inventory",
        subTab: "p2p:suppliers",
      });
    }
  }

  for (const inv of params.salesInvoices ?? []) {
    if (
      inv.document_number.toLowerCase().includes(q) ||
      (inv.customer_name ?? "").toLowerCase().includes(q)
    ) {
      pushMatch({
        id: `sinv:${inv.id}`,
        category: "record",
        title: inv.document_number,
        subtitle: `${inv.customer_name ?? ""} · ${inv.issue_date}`.trim(),
        badge: isAr ? "فاتورة مبيعات" : "Sales Invoice",
        section: "commercial",
        subTab: "o2c:invoices",
      });
    }
  }

  for (const bill of params.supplierInvoices ?? []) {
    if (
      bill.document_number.toLowerCase().includes(q) ||
      (bill.supplier_name ?? "").toLowerCase().includes(q) ||
      (bill.supplier_reference ?? "").toLowerCase().includes(q)
    ) {
      pushMatch({
        id: `pinv:${bill.id}`,
        category: "record",
        title: bill.document_number,
        subtitle: `${bill.supplier_name ?? ""} · ${bill.issue_date}`.trim(),
        badge: isAr ? "فاتورة شراء" : "Supplier Bill",
        section: "inventory",
        subTab: "p2p:supplier-invoices",
      });
    }
  }

  for (const it of params.items ?? []) {
    if (it.sku.toLowerCase().includes(q) || it.name.toLowerCase().includes(q)) {
      pushMatch({
        id: `item:${it.id}`,
        category: "record",
        title: it.name,
        subtitle: it.sku,
        badge: isAr ? "صنف" : "Item",
        section: "commercial",
        subTab: "o2c:catalog",
      });
    }
  }

  for (const acc of params.entityContext?.ledger_accounts ?? []) {
    if (acc.code.toLowerCase().includes(q) || acc.name.toLowerCase().includes(q)) {
      pushMatch({
        id: `acc:${acc.id}`,
        category: "record",
        title: `${acc.code} - ${acc.name}`,
        subtitle: acc.currency_code,
        badge: isAr ? "حساب" : "GL Account",
        section: "ledger",
        subTab: "ledger:coa",
      });
    }
  }

  for (const asset of params.fixedAssets ?? []) {
    if (asset.asset_code.toLowerCase().includes(q) || asset.name.toLowerCase().includes(q)) {
      pushMatch({
        id: `fa:${asset.id}`,
        category: "record",
        title: asset.name,
        subtitle: asset.asset_code,
        badge: isAr ? "أصل ثابت" : "Fixed Asset",
        section: "assets",
      });
    }
  }

  for (const bank of params.bankAccounts ?? []) {
    if (
      bank.code.toLowerCase().includes(q) ||
      bank.name.toLowerCase().includes(q) ||
      bank.bank_name.toLowerCase().includes(q)
    ) {
      pushMatch({
        id: `bank:${bank.id}`,
        category: "record",
        title: bank.name,
        subtitle: `${bank.code} · ${bank.bank_name}`,
        badge: isAr ? "حساب بنكي" : "Bank Account",
        section: "treasury",
      });
    }
  }

  for (const exp of params.expenses ?? []) {
    if (
      exp.document_number.toLowerCase().includes(q) ||
      exp.payee_name.toLowerCase().includes(q)
    ) {
      pushMatch({
        id: `exp:${exp.id}`,
        category: "record",
        title: exp.document_number,
        subtitle: exp.payee_name,
        badge: isAr ? "مصروف" : "Expense",
        section: "expenses",
      });
    }
  }

  return [...screenMatches, ...recordMatches];
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  open,
  locale,
  onClose,
  onNavigate,
  entityContext = null,
  customers = [],
  suppliers = [],
  salesInvoices = [],
  supplierInvoices = [],
  items = [],
  fixedAssets = [],
  bankAccounts = [],
  expenses = [],
}) => {
  const isAr = locale === "ar";
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const ArrowIcon = isAr ? ArrowLeft : ArrowRight;

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    inputRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const results = useMemo(
    () =>
      buildGlobalSearchResults({
        query,
        locale,
        entityContext,
        customers,
        suppliers,
        salesInvoices,
        supplierInvoices,
        items,
        fixedAssets,
        bankAccounts,
        expenses,
      }),
    [
      query,
      locale,
      entityContext,
      customers,
      suppliers,
      salesInvoices,
      supplierInvoices,
      items,
      fixedAssets,
      bankAccounts,
      expenses,
    ]
  );

  if (!open) return null;

  const handleSelect = (item: GlobalSearchResultItem) => {
    onNavigate(item.section, item.subTab);
    onClose();
  };

  return (
    <div
      data-testid="global-search-modal"
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? "البحث الشامل في النظام" : "Global System Search"}
      className="no-print fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-24 px-4"
    >
      <div
        data-testid="global-search-backdrop"
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-[1px]"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-5 h-5 text-[#155E59] shrink-0" aria-hidden="true" />
          <label htmlFor="global-search-input" className="sr-only">
            {isAr ? "ابحث عن شاشة أو عميل أو فاتورة أو حساب" : "Search screens, customers, invoices, or accounts"}
          </label>
          <input
            ref={inputRef}
            id="global-search-input"
            data-testid="global-search-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && results.length > 0) {
                e.preventDefault();
                handleSelect(results[0]!);
              }
            }}
            placeholder={
              isAr
                ? "ابحث عن شاشة، عميل، مورد، فاتورة، صنف، أو حساب..."
                : "Search screens, customers, suppliers, invoices, items, or GL accounts..."
            }
            className="flex-1 min-h-[44px] bg-transparent text-base sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            data-testid="global-search-close-btn"
            onClick={onClose}
            aria-label={isAr ? "إغلاق البحث" : "Close search"}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2 space-y-1">
          {results.length === 0 ? (
            <div
              data-testid="global-search-empty"
              className="py-10 px-4 text-center text-sm text-slate-500 dark:text-slate-400"
            >
              {isAr
                ? "لا توجد شاشات أو سجلات محمّلة مطابقة لبحثك."
                : "No matching screens or loaded records found."}
            </div>
          ) : (
            results.map((item) => {
              const Icon =
                item.category === "screen"
                  ? LayoutGrid
                  : item.section === "treasury"
                    ? Landmark
                    : item.subTab === "o2c:customers" || item.subTab === "p2p:suppliers"
                      ? Users
                      : FileText;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item)}
                  className="w-full min-h-[44px] flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-start transition-colors"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 text-[#155E59] dark:text-teal-400 shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {item.title}
                      </span>
                      {item.subtitle && (
                        <span className="block text-xs text-slate-500 dark:text-slate-400 truncate">
                          {item.subtitle}
                        </span>
                      )}
                    </span>
                  </span>

                  <span className="inline-flex items-center gap-2 shrink-0">
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                      {item.badge}
                    </span>
                    <ArrowIcon className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between gap-3 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            {isAr
              ? "يشمل الشاشات والبيانات المحمّلة للمنشأة النشطة فقط."
              : "Searches screens and loaded records for the active entity only."}
          </span>
          <span dir="ltr" className="font-mono-tabular hidden sm:inline">
            Esc
          </span>
        </div>
      </div>
    </div>
  );
};
