import React from "react";
import type { LocaleCode } from "../../domain/i18n";
import type { ExecutiveAnalyticsSnapshot } from "../../domain/executiveMetrics";
import { formatMinorBigInt } from "../../domain/monetary";

interface ExecutiveChartsPanelProps {
  readonly locale: LocaleCode;
  readonly analytics: ExecutiveAnalyticsSnapshot;
}

function ratioPermille(value: bigint, max: bigint): number {
  if (max <= 0n || value <= 0n) return 0;
  const clamped = value > max ? max : value;
  return Number((clamped * 1000n) / max);
}

function formatMoneySafe(
  minor: bigint | null,
  scale: number | null,
  currencyCode: string | null
): string {
  if (minor === null) return "0";
  if (scale === null || !currencyCode) return minor.toString();
  try {
    return formatMinorBigInt(minor, scale, currencyCode);
  } catch {
    return `${minor.toString()} ${currencyCode}`;
  }
}

export const ExecutiveChartsPanel: React.FC<ExecutiveChartsPanelProps> = ({
  locale,
  analytics,
}) => {
  const isAr = locale === "ar";
  const baseCcy = analytics.baseCurrencyCode;
  const baseScale = analytics.baseScale;

  // Chart 1: Sales vs Purchases & Expenses (base currency)
  const salesMinor = analytics.salesBaseMinor > 0n ? analytics.salesBaseMinor : 0n;
  const spendMinor =
    analytics.purchasesAndExpensesBaseMinor > 0n ? analytics.purchasesAndExpensesBaseMinor : 0n;
  const maxSalesSpend = salesMinor > spendMinor ? salesMinor : spendMinor;
  const salesBarWidth = (ratioPermille(salesMinor, maxSalesSpend) * 200) / 1000;
  const spendBarWidth = (ratioPermille(spendMinor, maxSalesSpend) * 200) / 1000;

  // Chart 2: AR vs AP vs Cash & Bank
  const arVal = analytics.arPositionMinor > 0n ? analytics.arPositionMinor : 0n;
  const apVal = analytics.apPositionMinor > 0n ? analytics.apPositionMinor : 0n;
  const cashVal =
    analytics.cashAndBankPositionMinor !== null && analytics.cashAndBankPositionMinor > 0n
      ? analytics.cashAndBankPositionMinor
      : 0n;
  const maxLiquidity = [arVal, apVal, cashVal].reduce((m, v) => (v > m ? v : m), 0n);
  const arBar = (ratioPermille(arVal, maxLiquidity) * 200) / 1000;
  const apBar = (ratioPermille(apVal, maxLiquidity) * 200) / 1000;
  const cashBar = (ratioPermille(cashVal, maxLiquidity) * 200) / 1000;

  // Chart 3: Document Status Breakdown
  const docGroups = [
    {
      key: "sales",
      label: isAr ? "فواتير المبيعات" : "Sales Invoices",
      counts: analytics.salesStatus,
    },
    {
      key: "purchases",
      label: isAr ? "فواتير المشتريات" : "Supplier Bills",
      counts: analytics.purchasesStatus,
    },
    {
      key: "expenses",
      label: isAr ? "مطالبات المصروفات" : "Expense Claims",
      counts: analytics.expensesStatus,
    },
  ];
  const maxDocsTotal = Math.max(1, ...docGroups.map((g) => g.counts.total));

  return (
    <section
      data-testid="executive-charts-panel"
      aria-labelledby="executive-charts-heading"
      className="space-y-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2
            id="executive-charts-heading"
            className="text-base font-bold text-slate-900 dark:text-white"
          >
            {isAr ? "الرسوم البيانية للأداء والموقف المالي" : "Performance & Financial Position Charts"}
          </h2>
          {!analytics.hasChartData && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isAr
                ? "لا توجد عمليات مسجلة بعد — تعرض الرسوم القيَم الفعلية (0) وتُحدَّث تلقائياً مع أول مستند."
                : "No transactions recorded yet — charts display actual 0 values and update live upon posting."}
            </p>
          )}
        </div>
        {baseCcy && (
          <span
            dir="ltr"
            className="text-xs font-medium text-slate-500 dark:text-slate-400 font-mono-tabular"
          >
            {isAr ? `عملة العرض الأساسية: ${baseCcy}` : `Base Currency: ${baseCcy}`}
          </span>
        )}
      </div>

      {analytics.hasMultiCurrency && (
        <div
          data-testid="charts-multicurrency-breakdown"
          className="rounded-lg border border-amber-200 dark:border-amber-800/80 bg-amber-50/60 dark:bg-amber-950/25 px-4 py-3 text-xs text-amber-950 dark:text-amber-200 space-y-1.5"
        >
          <div className="font-semibold">
            {isAr
              ? "تنبيه تعدد العملات — تُفصل كل عملة بدقة دون جمع عملات مختلفة:"
              : "Multi-currency active — amounts are separated per currency without cross-currency mixing:"}
          </div>
          <div className="flex flex-wrap gap-3 tabular-nums">
            {analytics.salesByCurrency.map((entry) => (
              <span key={`s-${entry.currencyCode}`} dir="ltr" className="font-mono-tabular">
                {isAr ? "مبيعات" : "Sales"} {entry.currencyCode}:{" "}
                {formatMoneySafe(entry.minor, baseScale, entry.currencyCode)}
              </span>
            ))}
            {analytics.purchasesByCurrency.map((entry) => (
              <span key={`p-${entry.currencyCode}`} dir="ltr" className="font-mono-tabular">
                {isAr ? "مشتريات" : "Purchases"} {entry.currencyCode}:{" "}
                {formatMoneySafe(entry.minor, baseScale, entry.currencyCode)}
              </span>
            ))}
            {analytics.expensesByCurrency.map((entry) => (
              <span key={`e-${entry.currencyCode}`} dir="ltr" className="font-mono-tabular">
                {isAr ? "مصروفات" : "Expenses"} {entry.currencyCode}:{" "}
                {formatMoneySafe(entry.minor, baseScale, entry.currencyCode)}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Chart 1: Sales vs Purchases & Expenses */}
        <article
          data-testid="chart-sales-vs-spend"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
        >
          <div className="space-y-0.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {isAr ? "المبيعات مقابل المشتريات والمصروفات" : "Sales vs Purchases & Expenses"}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr ? "المستندات المرحلة بعملة الأساس" : "Posted documents in base currency"}
            </p>
          </div>

          <svg
            viewBox="0 0 240 84"
            className="w-full h-24"
            role="img"
            aria-label={
              isAr
                ? `رسم بياني للمبيعات (${formatMoneySafe(salesMinor, baseScale, baseCcy)}) مقابل المشتريات والمصروفات (${formatMoneySafe(spendMinor, baseScale, baseCcy)})`
                : `Sales (${formatMoneySafe(salesMinor, baseScale, baseCcy)}) versus Purchases & Expenses (${formatMoneySafe(spendMinor, baseScale, baseCcy)}) bar chart`
            }
          >
            <rect x="20" y="14" width="200" height="20" rx="4" className="fill-[#EFECE7] dark:fill-[#222D3C]" />
            <rect
              x="20"
              y="14"
              width={salesMinor > 0n ? Math.max(4, salesBarWidth) : 0}
              height="20"
              rx="4"
              className="fill-[#881C2D] dark:fill-[#F06478]"
            />
            <rect x="20" y="48" width="200" height="20" rx="4" className="fill-[#EFECE7] dark:fill-[#222D3C]" />
            <rect
              x="20"
              y="48"
              width={spendMinor > 0n ? Math.max(4, spendBarWidth) : 0}
              height="20"
              rx="4"
              className="fill-[#D99B1E] dark:fill-[#F2C14E]"
            />
          </svg>

          <dl className="space-y-1.5 text-xs pt-1 border-t border-[#E6E2DB] dark:border-[#293444]">
            <div className="flex items-center justify-between gap-2">
              <dt className="flex items-center gap-2 text-[#525C6A] dark:text-[#B4BCC8]">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#881C2D] dark:bg-[#F06478] inline-block" />
                <span>{isAr ? "المبيعات المرحلة" : "Posted Sales"}</span>
              </dt>
              <dd dir="ltr" className="font-mono-tabular font-bold text-[#1D2430] dark:text-[#F4F3F1]">
                {formatMoneySafe(salesMinor, baseScale, baseCcy)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="flex items-center gap-2 text-[#525C6A] dark:text-[#B4BCC8]">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#D99B1E] dark:bg-[#F2C14E] inline-block" />
                <span>{isAr ? "المشتريات والمصروفات" : "Purchases & Expenses"}</span>
              </dt>
              <dd dir="ltr" className="font-mono-tabular font-bold text-[#1D2430] dark:text-[#F4F3F1]">
                {formatMoneySafe(spendMinor, baseScale, baseCcy)}
              </dd>
            </div>
          </dl>
        </article>

        {/* Chart 2: Receivables, Payables & Cash/Bank Position */}
        <article
          data-testid="chart-liquidity-position"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
        >
          <div className="space-y-0.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {isAr ? "الذمم والسيولة النقدية" : "Receivables, Payables & Liquidity"}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr ? "المستحق تحصيله ومستحقات الموردين والنقدية" : "Open AR, open AP, and reconciled cash/bank"}
            </p>
          </div>

          <svg
            viewBox="0 0 240 96"
            className="w-full h-24"
            role="img"
            aria-label={
              isAr
                ? `موقف الذمم والسيولة: ذمم العملاء ${formatMoneySafe(arVal, baseScale, baseCcy)}، ذمم الموردين ${formatMoneySafe(apVal, baseScale, baseCcy)}، النقدية والبنوك ${analytics.cashAndBankPositionMinor === null ? "غير محمّل" : formatMoneySafe(cashVal, baseScale, baseCcy)}`
                : `Financial position chart: AR ${formatMoneySafe(arVal, baseScale, baseCcy)}, AP ${formatMoneySafe(apVal, baseScale, baseCcy)}, Cash & Bank ${analytics.cashAndBankPositionMinor === null ? "pending sync" : formatMoneySafe(cashVal, baseScale, baseCcy)}`
            }
          >
            <rect x="20" y="10" width="200" height="18" rx="4" className="fill-slate-100 dark:fill-slate-800" />
            <rect
              x="20"
              y="10"
              width={arVal > 0n ? Math.max(4, arBar) : 0}
              height="18"
              rx="4"
              className="fill-sky-600 dark:fill-sky-400"
            />
            <rect x="20" y="38" width="200" height="18" rx="4" className="fill-slate-100 dark:fill-slate-800" />
            <rect
              x="20"
              y="38"
              width={apVal > 0n ? Math.max(4, apBar) : 0}
              height="18"
              rx="4"
              className="fill-rose-500 dark:fill-rose-400"
            />
            <rect x="20" y="66" width="200" height="18" rx="4" className="fill-slate-100 dark:fill-slate-800" />
            <rect
              x="20"
              y="66"
              width={cashVal > 0n ? Math.max(4, cashBar) : 0}
              height="18"
              rx="4"
              className="fill-emerald-600 dark:fill-emerald-400"
            />
          </svg>

          <dl className="space-y-1.5 text-xs pt-1 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <dt className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-sky-600 dark:bg-sky-400 inline-block" />
                <span>{isAr ? "ذمم العملاء (AR)" : "Open Receivables (AR)"}</span>
              </dt>
              <dd dir="ltr" className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                {formatMoneySafe(arVal, baseScale, baseCcy)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 dark:bg-rose-400 inline-block" />
                <span>{isAr ? "ذمم الموردين (AP)" : "Open Payables (AP)"}</span>
              </dt>
              <dd dir="ltr" className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                {formatMoneySafe(apVal, baseScale, baseCcy)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600 dark:bg-emerald-400 inline-block" />
                <span>{isAr ? "النقدية والبنوك" : "Cash & Bank"}</span>
              </dt>
              <dd dir="ltr" className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                {analytics.cashAndBankPositionMinor === null
                  ? "0"
                  : formatMoneySafe(analytics.cashAndBankPositionMinor, baseScale, baseCcy)}
              </dd>
            </div>
          </dl>
        </article>

        {/* Chart 3: Document Status Breakdown */}
        <article
          data-testid="chart-doc-statuses"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
        >
          <div className="space-y-0.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {isAr ? "توزيع حالات المستندات" : "Document Status Breakdown"}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr ? "مرحّل مقابل مسودة أو قيد المراجعة" : "Posted vs draft/pending documents"}
            </p>
          </div>

          <svg
            viewBox="0 0 240 96"
            className="w-full h-24"
            role="img"
            aria-label={
              isAr
                ? `توزيع حالات المستندات: المبيعات ${analytics.salesStatus.posted} مرحل و${analytics.salesStatus.draft} مسودة، المشتريات ${analytics.purchasesStatus.posted} مرحل و${analytics.purchasesStatus.draft} مسودة، المصروفات ${analytics.expensesStatus.posted} مرحل و${analytics.expensesStatus.draft} قيد المراجعة`
                : `Document statuses: Sales ${analytics.salesStatus.posted} posted/${analytics.salesStatus.draft} draft, Bills ${analytics.purchasesStatus.posted} posted/${analytics.purchasesStatus.draft} draft, Expenses ${analytics.expensesStatus.posted} posted/${analytics.expensesStatus.draft} pending`
            }
          >
            {docGroups.map((group, idx) => {
              const y = 10 + idx * 28;
              const postedW = (group.counts.posted / maxDocsTotal) * 200;
              const draftW = (group.counts.draft / maxDocsTotal) * 200;
              const otherW = (group.counts.other / maxDocsTotal) * 200;
              return (
                <g key={group.key}>
                  <rect x="20" y={y} width="200" height="18" rx="4" className="fill-[#EFECE7] dark:fill-[#222D3C]" />
                  {postedW > 0 && (
                    <rect
                      x="20"
                      y={y}
                      width={postedW}
                      height="18"
                      rx="3"
                      className="fill-[#881C2D] dark:fill-[#F06478]"
                    />
                  )}
                  {draftW > 0 && (
                    <rect
                      x={20 + postedW}
                      y={y}
                      width={draftW}
                      height="18"
                      rx="2"
                      className="fill-[#D99B1E] dark:fill-[#F2C14E]"
                    />
                  )}
                  {otherW > 0 && (
                    <rect
                      x={20 + postedW + draftW}
                      y={y}
                      width={otherW}
                      height="18"
                      rx="2"
                      className="fill-slate-400 dark:fill-slate-500"
                    />
                  )}
                </g>
              );
            })}
          </svg>

          <dl className="space-y-1.5 text-xs pt-1 border-t border-[#E6E2DB] dark:border-[#293444]">
            {docGroups.map((g) => (
              <div key={g.key} className="flex items-center justify-between gap-2">
                <dt className="text-[#525C6A] dark:text-[#B4BCC8]">{g.label}</dt>
                <dd className="tabular-nums font-medium text-[#1D2430] dark:text-[#F4F3F1]">
                  <span className="text-[#881C2D] dark:text-[#F06478] font-bold">{g.counts.posted}</span>{" "}
                  {isAr ? "مرحل" : "posted"} ·{" "}
                  <span className="text-[#8A5E00] dark:text-[#F2C14E] font-bold">{g.counts.draft}</span>{" "}
                  {isAr ? "مسودة" : "draft"}
                </dd>
              </div>
            ))}
          </dl>
        </article>
      </div>
    </section>
  );
};
