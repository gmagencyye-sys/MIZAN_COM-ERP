import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MizanWebApiClient, EntityContextData, O2cItem, E3PriceTier } from "../../api/mizanApiClient";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type { LocaleCode } from "../../domain/i18n";

interface PriceTiersViewProps {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
  readonly items: readonly O2cItem[];
}

export function createPriceTierRequestGuard() {
  let generation = 0;
  return {
    begin: () => ++generation,
    invalidate: () => {
      generation += 1;
    },
    isCurrent: (requestGeneration: number) => requestGeneration === generation,
  };
}

function formatScaledQuantity(raw: string, scale: number | undefined): string {
  try {
    const value = BigInt(raw);
    if (!Number.isInteger(scale) || (scale ?? 0) <= 0) return value.toString();
    const factor = 10n ** BigInt(scale!);
    const whole = value / factor;
    const remainder = value % factor;
    if (remainder === 0n) return whole.toString();
    return whole.toString() + "." + remainder.toString().padStart(scale!, "0").replace(/0+$/, "");
  } catch {
    return raw;
  }
}

function formatMinorAmount(raw: string, scale: number | null, currency: string): string {
  try {
    const value = BigInt(raw);
    if (scale === null || !Number.isInteger(scale) || scale < 0) {
      return raw + " " + currency + " (minor)";
    }
    const factor = 10n ** BigInt(scale);
    const whole = value / factor;
    const fraction = value % factor;
    const wholeLabel = whole.toLocaleString("en-US");
    const fractionLabel = scale > 0 ? "." + fraction.toString().padStart(scale, "0") : "";
    return wholeLabel + fractionLabel + " " + currency;
  } catch {
    return raw + " " + currency;
  }
}

export const PriceTiersView: React.FC<PriceTiersViewProps> = ({
  locale,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
  items,
}) => {
  const isAr = locale === "ar";
  const aeId = tenantContext.accountingEntityId.trim();
  const baseCurrency = entityContext?.base_currency?.code ?? tenantContext.currencyCode ?? "";
  const currencies = entityContext?.currencies ?? [];
  const currencyOptions = useMemo<ReadonlyArray<{
    readonly code: string;
    readonly name: string;
    readonly minor_unit_scale: number | null;
    readonly is_base?: boolean;
  }>>(() => {
    if (currencies.length > 0) return currencies;
    const knownScale = entityContext?.base_currency?.minor_unit_scale ?? tenantContext.currencyScale;
    return baseCurrency
      ? [{ code: baseCurrency, name: baseCurrency, minor_unit_scale: knownScale, is_base: true }]
      : [];
  }, [currencies, baseCurrency, entityContext?.base_currency?.minor_unit_scale, tenantContext.currencyScale]);
  const [selectedItemId, setSelectedItemId] = useState(items.find((item) => item.is_active)?.id ?? "");
  const [tierCode, setTierCode] = useState("WHOLESALE");
  const [currencyCode, setCurrencyCode] = useState(baseCurrency);
  const [minQtyScaled, setMinQtyScaled] = useState("100");
  const [unitPriceMinor, setUnitPriceMinor] = useState("");
  const [resolveQtyScaled, setResolveQtyScaled] = useState("100");
  const [resolveTierCode, setResolveTierCode] = useState("");
  const [tiers, setTiers] = useState<readonly E3PriceTier[]>([]);
  const [tiersEntityId, setTiersEntityId] = useState(aeId);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resolvedTier, setResolvedTier] = useState<E3PriceTier | null>(null);
  const [resolvedEntityId, setResolvedEntityId] = useState(aeId);
  const requestGuardRef = useRef(createPriceTierRequestGuard());
  const activeAeIdRef = useRef(aeId);
  activeAeIdRef.current = aeId;
  const visibleTiers = tiersEntityId === aeId ? tiers : [];
  const visibleResolvedTier = resolvedEntityId === aeId ? resolvedTier : null;

  const selectedItem = useMemo(
    () => items.find((item) => item.id === selectedItemId) ?? null,
    [items, selectedItemId]
  );
  const selectedCurrencyScale =
    currencyOptions.find((currency) => currency.code === currencyCode)?.minor_unit_scale ??
    (currencyCode === baseCurrency ? entityContext?.base_currency?.minor_unit_scale ?? tenantContext.currencyScale : null);
  const canManage = tenantContext.actorPermissions.includes("item.price.manage");
  const activeItems = useMemo(() => items.filter((item) => item.is_active), [items]);

  useEffect(() => {
    if (activeItems.length === 0) {
      setSelectedItemId("");
      return;
    }
    if (!activeItems.some((item) => item.id === selectedItemId)) {
      setSelectedItemId(activeItems[0]!.id);
    }
  }, [activeItems, selectedItemId]);

  useEffect(() => {
    const availableCodes = currencyOptions.map((currency) => currency.code);
    if (baseCurrency && availableCodes.includes(baseCurrency) && !availableCodes.includes(currencyCode)) {
      setCurrencyCode(baseCurrency);
    } else if (!availableCodes.includes(currencyCode)) {
      setCurrencyCode(availableCodes[0] ?? "");
    }
  }, [baseCurrency, currencyOptions, currencyCode]);

  const refresh = useCallback(async () => {
    const requestAeId = aeId;
    const requestGeneration = requestGuardRef.current.begin();
    const isCurrentRequest = () =>
      requestGuardRef.current.isCurrent(requestGeneration) &&
      activeAeIdRef.current === requestAeId;

    // Clear any prior-entity data before issuing a request. visibleTiers
    // also hides rows synchronously as soon as the active AE prop changes.
    setTiers([]);
    setTiersEntityId(requestAeId);
    setResolvedTier(null);
    setResolvedEntityId(requestAeId);

    if (!requestAeId || !isOnline) {
      if (isCurrentRequest()) {
        setLoading(false);
        if (!isOnline) setError(isAr ? "يلزم الاتصال بالإنترنت لعرض شرائح الأسعار." : "An online connection is required to view price tiers.");
      }
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const result = await apiClient.listPriceTiers(requestAeId);
      if (!isCurrentRequest()) return;
      if (!result.ok || !result.data) {
        throw new Error(result.errorMessage ?? (isAr ? "تعذر تحميل شرائح الأسعار." : "Could not load price tiers."));
      }
      setTiers(Array.isArray(result.data.items) ? result.data.items : []);
      setTiersEntityId(requestAeId);
    } catch (err) {
      if (!isCurrentRequest()) return;
      setError(err instanceof Error ? err.message : (isAr ? "تعذر تحميل شرائح الأسعار." : "Could not load price tiers."));
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  }, [aeId, apiClient, isOnline, isAr]);

  useEffect(() => {
    void refresh();
    return () => requestGuardRef.current.invalidate();
  }, [refresh]);

  useEffect(() => {
    // Clear entity-scoped interaction state on every tenant boundary change.
    setBusy(false);
    setError(null);
    setNotice(null);
    setUnitPriceMinor("");
    setTiers([]);
    setTiersEntityId(aeId);
    setResolvedTier(null);
    setResolvedEntityId(aeId);
  }, [aeId]);

  const handleCreate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice(null);
    setError(null);
    if (!isOnline || !aeId) {
      setError(isAr ? "اختر منشأة متصلة بالإنترنت أولاً." : "Select an online accounting entity first.");
      return;
    }
    if (!canManage) {
      setError(isAr ? "لا تملك صلاحية إدارة شرائح الأسعار." : "You do not have permission to manage price tiers.");
      return;
    }
    if (!selectedItemId || !activeItems.some((item) => item.id === selectedItemId)) {
      setError(isAr ? "اختر صنفاً نشطاً." : "Select an active item.");
      return;
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/.test(tierCode.trim())) {
      setError(isAr ? "رمز الشريحة يجب أن يتكون من 2 إلى 40 حرفاً أو رقماً." : "Tier code must be 2–40 letters, digits, underscores, or hyphens.");
      return;
    }
    if (!/^[1-9][0-9]*$/.test(minQtyScaled.trim())) {
      setError(isAr ? "الحد الأدنى للكمية يجب أن يكون عدداً صحيحاً موجباً بوحدات القياس المصغّرة." : "Minimum quantity must be a positive integer in scaled units.");
      return;
    }
    if (!/^(0|[1-9][0-9]*)$/.test(unitPriceMinor.trim())) {
      setError(isAr ? "سعر الوحدة يجب أن يكون عدداً صحيحاً غير سالب بوحدات العملة الصغرى." : "Unit price must be a non-negative integer in minor currency units.");
      return;
    }
    if (!currencyCode) {
      setError(isAr ? "لا توجد عملة منشأة محددة." : "No entity currency is configured.");
      return;
    }

    const requestAeId = aeId;
    setBusy(true);
    try {
      const result = await apiClient.createPriceTier(requestAeId, {
        item_id: selectedItemId,
        tier_code: tierCode.trim(),
        currency_code: currencyCode,
        min_qty_scaled: minQtyScaled.trim(),
        unit_price_minor: unitPriceMinor.trim(),
      });
      if (activeAeIdRef.current !== requestAeId) return;
      if (!result.ok || !result.data) {
        throw new Error(result.errorMessage ?? (isAr ? "تعذر حفظ شريحة السعر." : "Could not save price tier."));
      }
      setNotice(isAr ? "تم حفظ شريحة السعر وتسجيل حدث التدقيق." : "Price tier saved and audit event recorded.");
      setUnitPriceMinor("");
      await refresh();
    } catch (err) {
      if (activeAeIdRef.current === requestAeId) {
        setError(err instanceof Error ? err.message : (isAr ? "تعذر حفظ شريحة السعر." : "Could not save price tier."));
      }
    } finally {
      if (activeAeIdRef.current === requestAeId) setBusy(false);
    }
  };

  const handleResolve = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setResolvedTier(null);
    setError(null);
    setNotice(null);
    if (!isOnline || !aeId) {
      setError(isAr ? "يلزم الاتصال بالإنترنت لحساب سعر الشريحة." : "An online connection is required to resolve a price tier.");
      return;
    }
    if (!selectedItemId || !/^[1-9][0-9]*$/.test(resolveQtyScaled.trim()) || !currencyCode) {
      setError(isAr ? "تحقق من الصنف والكمية والعملة." : "Check the item, quantity, and currency.");
      return;
    }
    const requestAeId = aeId;
    setBusy(true);
    try {
      const result = await apiClient.resolvePriceTier(requestAeId, {
        itemId: selectedItemId,
        currencyCode,
        qtyScaled: resolveQtyScaled.trim(),
        tierCode: resolveTierCode.trim() || undefined,
      });
      if (activeAeIdRef.current !== requestAeId) return;
      if (!result.ok || !result.data) {
        throw new Error(result.errorMessage ?? (isAr ? "تعذر تحديد الشريحة." : "Could not resolve price tier."));
      }
      setResolvedTier(result.data.tier);
      setResolvedEntityId(requestAeId);
      if (!result.data.tier) {
        setNotice(isAr ? "لا توجد شريحة مطابقة لهذه الكمية والعملة." : "No matching tier was found for this quantity and currency.");
      }
    } catch (err) {
      if (activeAeIdRef.current === requestAeId) {
        setError(err instanceof Error ? err.message : (isAr ? "تعذر تحديد الشريحة." : "Could not resolve price tier."));
      }
    } finally {
      if (activeAeIdRef.current === requestAeId) setBusy(false);
    }
  };

  const formatPrice = (tier: E3PriceTier) =>
    formatMinorAmount(
      tier.unit_price_minor,
      currencyOptions.find((currency) => currency.code === tier.currency_code)?.minor_unit_scale ??
        (tier.currency_code === baseCurrency ? selectedCurrencyScale : null),
      tier.currency_code
    );

  return (
    <section className="space-y-5" dir={isAr ? "rtl" : "ltr"} data-testid="e3-price-tiers-workspace">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            {isAr ? "التسعير حسب شرائح الكمية" : "Quantity Price Tiers"}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {isAr
              ? "تعريف أسعار حسب الصنف والعملة وحدّ الكمية، مع اختبار الشريحة المطابقة من الخادم."
              : "Define item prices by currency and quantity threshold, then resolve the matching tier on the server."}
          </p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading || !isOnline || !aeId}
          className="min-h-[40px] rounded-md border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50 dark:border-slate-700">
          {isAr ? "تحديث" : "Refresh"}
        </button>
      </header>

      {!aeId && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          {isAr ? "اختر منشأة محاسبية للمتابعة." : "Select an accounting entity to continue."}
        </div>
      )}

      {!canManage && (
        <div className="rounded-lg border border-slate-200 p-3 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-300" data-testid="price-tier-readonly">
          {isAr ? "يمكنك استعراض الشرائح، لكن إنشاءها يتطلب صلاحية إدارة التسعير." : "You can view price tiers, but creating them requires pricing-management permission."}
        </div>
      )}

      {error && <div role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">{error}</div>}
      {notice && <div role="status" aria-live="polite" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">{notice}</div>}

      {canManage && (
        <form onSubmit={handleCreate} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950" data-testid="price-tier-create-form">
          <h2 className="font-semibold text-slate-900 dark:text-slate-100">{isAr ? "إضافة شريحة سعر" : "Add Price Tier"}</h2>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <label className="grid gap-1 text-sm">
              <span>{isAr ? "الصنف" : "Item"}</span>
              <select value={selectedItemId} onChange={(event) => setSelectedItemId(event.target.value)} required
                data-testid="price-tier-item-select"
                className="min-h-[42px] rounded-md border border-slate-300 bg-transparent px-3 dark:border-slate-700">
                <option value="">{isAr ? "اختر الصنف" : "Select item"}</option>
                {activeItems.map((item) => <option key={item.id} value={item.id}>{item.sku} — {item.name}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              <span>{isAr ? "رمز الشريحة" : "Tier Code"}</span>
              <input value={tierCode} onChange={(event) => setTierCode(event.target.value)} required maxLength={40}
                data-testid="price-tier-code"
                className="min-h-[42px] rounded-md border border-slate-300 bg-transparent px-3" />
            </label>
            <label className="grid gap-1 text-sm">
              <span>{isAr ? "العملة" : "Currency"}</span>
              <select value={currencyCode} onChange={(event) => setCurrencyCode(event.target.value)} required
                data-testid="price-tier-currency"
                className="min-h-[42px] rounded-md border border-slate-300 bg-transparent px-3 dark:border-slate-700">
                <option value="">{isAr ? "اختر العملة" : "Select currency"}</option>
                {currencyOptions.map((currency) => <option key={currency.code} value={currency.code}>{currency.code} — {currency.name}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              <span>{isAr ? "الحد الأدنى للكمية (وحدات مصغّرة)" : "Minimum Quantity (scaled units)"}</span>
              <input value={minQtyScaled} onChange={(event) => setMinQtyScaled(event.target.value)} inputMode="numeric" pattern="[1-9][0-9]*" required
                data-testid="price-tier-min-qty"
                className="min-h-[42px] rounded-md border border-slate-300 bg-transparent px-3" />
              <span className="text-xs text-slate-500">{selectedItem ? (isAr ? "دقة الوحدة: " : "Unit scale: ") + String(selectedItem.unit_scale ?? "—") : ""}</span>
            </label>
            <label className="grid gap-1 text-sm">
              <span>{isAr ? "سعر الوحدة (وحدات العملة الصغرى)" : "Unit Price (minor units)"}</span>
              <input value={unitPriceMinor} onChange={(event) => setUnitPriceMinor(event.target.value)} inputMode="numeric" pattern="(0|[1-9][0-9]*)" required
                data-testid="price-tier-unit-price"
                className="min-h-[42px] rounded-md border border-slate-300 bg-transparent px-3" />
              <span className="text-xs text-slate-500">{isAr ? "أدخل رقماً صحيحاً دون فاصلة عشرية." : "Enter an integer without decimal separators."}</span>
            </label>
          </div>
          <div className="flex justify-end">
            <button type="submit" disabled={busy || loading || !isOnline || !aeId || activeItems.length === 0 || !currencyCode}
              data-testid="price-tier-create-submit"
              className="min-h-[42px] rounded-md bg-[#881C2D] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {busy ? (isAr ? "جارٍ الحفظ..." : "Saving...") : (isAr ? "حفظ الشريحة" : "Save Tier")}
            </button>
          </div>
        </form>
      )}

      <form onSubmit={handleResolve} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950" data-testid="price-tier-resolve-form">
        <h2 className="font-semibold text-slate-900 dark:text-slate-100">{isAr ? "اختبار اختيار الشريحة" : "Resolve a Price Tier"}</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="grid gap-1 text-sm">
            <span>{isAr ? "الكمية المصغّرة" : "Scaled Quantity"}</span>
            <input value={resolveQtyScaled} onChange={(event) => setResolveQtyScaled(event.target.value)} inputMode="numeric" pattern="[1-9][0-9]*" required
              data-testid="price-tier-resolve-qty"
              className="min-h-[42px] rounded-md border border-slate-300 bg-transparent px-3" />
          </label>
          <label className="grid gap-1 text-sm">
            <span>{isAr ? "رمز الشريحة (اختياري)" : "Tier Code (optional)"}</span>
            <input value={resolveTierCode} onChange={(event) => setResolveTierCode(event.target.value)} maxLength={40}
              className="min-h-[42px] rounded-md border border-slate-300 bg-transparent px-3" />
          </label>
          <div className="flex items-end">
            <button type="submit" disabled={busy || loading || !isOnline || !aeId || !selectedItemId || !currencyCode}
              data-testid="price-tier-resolve-submit"
              className="min-h-[42px] rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50 dark:border-slate-700">
              {isAr ? "احتساب الشريحة" : "Resolve"}
            </button>
          </div>
        </div>
        {visibleResolvedTier && (
          <div className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800" data-testid="price-tier-resolved-value">
            <div className="font-semibold">{visibleResolvedTier.tier_code} · {formatPrice(visibleResolvedTier)}</div>
            <div className="mt-1 text-slate-600 dark:text-slate-400">
              {isAr ? "الحد الأدنى: " : "Minimum: "}
              {formatScaledQuantity(visibleResolvedTier.min_qty_scaled, selectedItem?.unit_scale)} {selectedItem?.name ?? ""}
            </div>
          </div>
        )}
      </form>

      <section className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800" aria-labelledby="price-tier-list-title">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 p-3 dark:border-slate-800">
          <h2 id="price-tier-list-title" className="font-semibold">{isAr ? "الشرائح المسجلة" : "Recorded Price Tiers"}</h2>
          <span className="text-xs text-slate-500">{visibleTiers.length}</span>
        </div>
        {loading ? (
          <p className="p-4 text-sm text-slate-500">{isAr ? "جارٍ تحميل الشرائح..." : "Loading price tiers..."}</p>
        ) : visibleTiers.length === 0 ? (
          <p className="p-4 text-sm text-slate-500">{isAr ? "لا توجد شرائح مسجلة لهذه المنشأة." : "No price tiers are recorded for this entity."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-sm">
              <thead className="bg-slate-50 text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2 text-start">{isAr ? "الصنف" : "Item"}</th>
                  <th className="px-3 py-2 text-start">{isAr ? "الرمز" : "Code"}</th>
                  <th className="px-3 py-2 text-end">{isAr ? "الحد الأدنى" : "Minimum"}</th>
                  <th className="px-3 py-2 text-end">{isAr ? "السعر" : "Unit Price"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {visibleTiers.map((tier) => {
                  const item = items.find((candidate) => candidate.id === tier.item_id);
                  return (
                    <tr key={tier.id} data-testid="price-tier-row">
                      <td className="px-3 py-2">{item ? item.sku + " — " + item.name : tier.item_id}</td>
                      <td className="px-3 py-2 font-mono">{tier.tier_code}</td>
                      <td className="px-3 py-2 text-end font-mono">{formatScaledQuantity(tier.min_qty_scaled, item?.unit_scale)}</td>
                      <td className="px-3 py-2 text-end font-mono">{formatPrice(tier)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
};
