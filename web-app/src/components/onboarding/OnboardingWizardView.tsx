import React, { useState } from "react";
import type {
  MizanWebApiClient,
  MeWorkspacesResult,
  EntityProfileMode,
  OnboardBootstrapRequest,
} from "../../api/mizanApiClient";
import type { LocaleCode, Dictionary } from "../../domain/i18n";

export interface OnboardingWizardViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly isOnline: boolean;
  readonly apiClient: MizanWebApiClient;
  readonly meWorkspaces: MeWorkspacesResult | null;
  readonly onWorkspaceSwitched: (workspaceId: string, entityId: string) => void;
  readonly onRefreshWorkspaces: () => Promise<void>;
  readonly currentAccountingEntityId?: string;
}

export const OnboardingWizardView: React.FC<OnboardingWizardViewProps> = ({
  locale,
  dict,
  isOnline,
  apiClient,
  meWorkspaces,
  onWorkspaceSwitched,
  onRefreshWorkspaces,
  currentAccountingEntityId,
}) => {
  const isAr = locale === "ar";

  // Operating mode (ADR-023: PERSONAL, SMALL_BUSINESS, ENTERPRISE)
  const [mode, setMode] = useState<EntityProfileMode>("SMALL_BUSINESS");
  const [entityName, setEntityName] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  // CON-13: ZERO implicit currency default! User must enter currency explicitly.
  const [currency, setCurrency] = useState("");
  const [legalName, setLegalName] = useState("");
  const [taxNumber, setTaxNumber] = useState("");
  const [countryCode, setCountryCode] = useState("");
  const [fiscalPeriodStart, setFiscalPeriodStart] = useState("");
  const [fiscalPeriodEnd, setFiscalPeriodEnd] = useState("");

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Switch profile mode state
  const [targetMode, setTargetMode] = useState<EntityProfileMode>("SMALL_BUSINESS");
  const [modeBusy, setModeBusy] = useState(false);

  // Active accounting entity ID for profile mode switcher
  const activeAeId =
    currentAccountingEntityId ||
    meWorkspaces?.workspaces[0]?.accounting_entities?.[0]?.id ||
    meWorkspaces?.workspaces[0]?.entities?.[0]?.accounting_entity_id ||
    "";

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEntityName = entityName.trim();
    const cleanCurrency = currency.trim().toUpperCase();
    const cleanLegalName = legalName.trim();
    const cleanTaxNumber = taxNumber.trim();
    const cleanCountryCode = countryCode.trim().toUpperCase();

    if (!cleanEntityName) {
      setError(
        isAr
          ? "يرجى تعبئة اسم المنشأة / الدفتر المحاسبي (على الأقل حرفين)."
          : "Entity / ledger display name is required (at least 2 characters)."
      );
      return;
    }
    if (!cleanCurrency) {
      setError(
        isAr
          ? "يرجى إدخال رمز عملة الأساس ISO-4217 صراحةً (التزام CON-13 بدون افتراض مسبق)."
          : "Base currency code (ISO-4217) must be explicitly entered (CON-13 mandate: zero implicit defaults)."
      );
      return;
    }
    if ((cleanTaxNumber || cleanCountryCode) && !cleanLegalName) {
      setError(
        isAr
          ? "الاسم القانوني للمنشأة مطلوب عند إدخال الرقم الضريبي أو رمز الدولة."
          : "Official legal entity name is required whenever country code or tax number is supplied."
      );
      return;
    }

    setBusy(true);
    setError(null);
    setMessage(null);

    try {
      const payload: OnboardBootstrapRequest = {
        entity_name: cleanEntityName,
        entity_profile_mode: mode,
        base_currency_code: cleanCurrency,
        workspace_name: workspaceName.trim() || undefined,
        legal_name: cleanLegalName || undefined,
        tax_number: cleanTaxNumber || undefined,
        country_code: cleanCountryCode || undefined,
        fiscal_period_start_date: fiscalPeriodStart || undefined,
        fiscal_period_end_date: fiscalPeriodEnd || undefined,
      };

      const res = await apiClient.onboardBootstrap(payload);

      if (!res.ok || !res.data) {
        setError(res.errorMessage || (isAr ? "فشل إنشاء المنشأة." : "Failed to bootstrap entity."));
        return;
      }

      const wsId = res.data.workspace?.id ?? res.data.workspace_id ?? "";
      const wsName = res.data.workspace?.display_name ?? res.data.workspace_name ?? "";
      const aeId = res.data.accounting_entity?.id ?? res.data.accounting_entity_id ?? "";
      const entDisplayName =
        res.data.accounting_entity?.display_name ??
        res.data.accounting_entity?.entity_name ??
        res.data.legal_name ??
        cleanEntityName;

      setMessage(
        isAr
          ? `تم إنشاء المنشأة '${entDisplayName}' ومساحة العمل '${wsName}' بنجاح وتوليد شجرة الحسابات!`
          : `Entity '${entDisplayName}' and workspace '${wsName}' bootstrapped successfully with Chart of Accounts!`
      );

      await onRefreshWorkspaces();
      if (wsId && aeId) {
        onWorkspaceSwitched(wsId, aeId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Onboarding failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchMode = async () => {
    if (!activeAeId) {
      setError(
        isAr
          ? "لا توجد منشأة محاسبية نشطة لتبديل وضعها التشغيلي."
          : "No active accounting entity found to switch profile mode."
      );
      return;
    }

    setModeBusy(true);
    setError(null);
    setMessage(null);

    try {
      const res = await apiClient.updateEntityProfileMode(activeAeId, {
        entity_profile_mode: targetMode,
      });

      if (res.ok) {
        setMessage(
          isAr
            ? `تم تحديث وضع المنشأة التشغيلي إلى: ${targetMode}`
            : `Entity operating profile mode updated to: ${targetMode}`
        );
        await onRefreshWorkspaces();
      } else {
        setError(res.errorMessage || (isAr ? "فشل تحديث وضع المنشأة" : "Failed to update profile mode"));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Profile mode update error");
    } finally {
      setModeBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 shadow-xs">
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-2">
          {dict.onboardingTitle}
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400 mb-6">
          {isAr
            ? "التسجيل الذاتي والتهيئة الذرية لمساحة العمل والمنشأة المحاسبية مع شجرة الحسابات والدفاتر وفق الأوضاع التشغيلية الثلاثة المعتمدة (ADR-023: PERSONAL / SMALL_BUSINESS / ENTERPRISE)."
            : "Self-registration and atomic provisioning for workspace, accounting entity, and chart of accounts across the 3 canonical operating modes (ADR-023: PERSONAL / SMALL_BUSINESS / ENTERPRISE)."}
        </p>

        {message && (
          <div className="mb-4 p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-md text-xs text-emerald-700 dark:text-emerald-300">
            {message}
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-md text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleBootstrap} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isAr ? "نمط المنشأة التشغيلي (ADR-023) *" : "Operating Architecture Mode (ADR-023) *"}
            </label>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => setMode("PERSONAL")}
                className={`p-3 text-start rounded-lg border text-xs transition-colors ${
                  mode === "PERSONAL"
                    ? "border-teal-600 bg-teal-50 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200"
                    : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-700 dark:text-slate-300"
                }`}
              >
                <div className="font-bold mb-1">
                  {isAr ? "مهني حر / حساب شخصي (PERSONAL)" : "Personal / Freelancer (PERSONAL)"}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isAr
                    ? "شجرة حسابات مبسّطة، فرع واحد، بدون فواتير معقدة"
                    : "Streamlined single-branch COA, simplified ledger, direct receipts"}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setMode("SMALL_BUSINESS")}
                className={`p-3 text-start rounded-lg border text-xs transition-colors ${
                  mode === "SMALL_BUSINESS"
                    ? "border-teal-600 bg-teal-50 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200"
                    : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-700 dark:text-slate-300"
                }`}
              >
                <div className="font-bold mb-1">
                  {isAr ? "منشأة تجارية / تجزئة (SMALL_BUSINESS)" : "Small Business / Retail (SMALL_BUSINESS)"}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isAr
                    ? "تعدد الفروع، مستودعات، نقاط بيع POS، باركودات ومخزون دفعات"
                    : "Multi-branch, warehouses, POS lanes, barcodes & batch inventory"}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setMode("ENTERPRISE")}
                className={`p-3 text-start rounded-lg border text-xs transition-colors ${
                  mode === "ENTERPRISE"
                    ? "border-teal-600 bg-teal-50 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200"
                    : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-700 dark:text-slate-300"
                }`}
              >
                <div className="font-bold mb-1">
                  {isAr ? "مؤسسة / تكتل شركات (ENTERPRISE)" : "Enterprise / Conglomerate (ENTERPRISE)"}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isAr
                    ? "تعدد الكيانات، استبعاد المعاملات المتبادلة، واعتمادات ثنائية M45"
                    : "Multi-entity consolidation, intercompany eliminations & M45 maker-checker"}
                </div>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "اسم المنشأة / الدفتر المحاسبي *" : "Entity / Ledger Display Name *"}
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={entityName}
                onChange={(e) => setEntityName(e.target.value)}
                placeholder={isAr ? "مؤسسة ميزان للأعمال" : "Mizan Business Entity"}
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "اسم مساحة العمل (اختياري، الافتراضي نفس اسم المنشأة)" : "Workspace Name (Optional)"}
              </label>
              <input
                type="text"
                maxLength={120}
                value={workspaceName}
                onChange={(e) => setWorkspaceName(e.target.value)}
                placeholder={isAr ? "مساحة عمل ميزان الرئيسية" : "Mizan Main Workspace"}
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isAr
                  ? "رمز عملة الأساس (CON-13: إلزامي بدون افتراض مسبق) *"
                  : "Base Currency Code (CON-13: Required, Zero Default) *"}
              </label>
              <input
                type="text"
                required
                maxLength={3}
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                placeholder="SAR / YER / EUR / GBP / AED / EGP"
                className="w-full px-3 py-2 text-xs uppercase border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
              <span className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 block">
                {isAr
                  ? "رمز أيزو ثلاثي صالح (مثل SAR, YER, EUR, GBP, AED, KWD)"
                  : "Valid 3-letter ISO-4217 code (e.g. SAR, YER, EUR, GBP, AED)"}
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "الاسم القانوني الرسمي (اختياري)" : "Official Legal Name (Optional)"}
              </label>
              <input
                type="text"
                maxLength={160}
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                placeholder={isAr ? "شركة ميزان للتجارة المحدودة" : "Mizan Trading Co. LLC"}
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-3 bg-slate-50 dark:bg-slate-800/40 rounded-md border border-slate-200 dark:border-slate-800">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "الرقم الضريبي / VAT (اختياري)" : "Tax / VAT Registration (Optional)"}
              </label>
              <input
                type="text"
                maxLength={64}
                value={taxNumber}
                onChange={(e) => setTaxNumber(e.target.value)}
                placeholder="300000000000003"
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "رمز الدولة (ISO 3166-1 alpha-2، اختياري)" : "Country Code (ISO 2-letter, Optional)"}
              </label>
              <input
                type="text"
                maxLength={2}
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                placeholder="SA / YE / US / AE / EG"
                className="w-full px-3 py-2 text-xs uppercase border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "بداية الفترة المالية (اختياري)" : "Fiscal Period Start Date (Optional)"}
              </label>
              <input
                type="date"
                value={fiscalPeriodStart}
                onChange={(e) => setFiscalPeriodStart(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "نهاية الفترة المالية (اختياري)" : "Fiscal Period End Date (Optional)"}
              </label>
              <input
                type="date"
                value={fiscalPeriodEnd}
                onChange={(e) => setFiscalPeriodEnd(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={busy || !isOnline}
              className="px-5 py-2.5 bg-[#155E59] hover:bg-[#114b47] text-white text-xs font-semibold rounded-md shadow-xs transition-colors disabled:opacity-50"
            >
              {busy ? (isAr ? "جارٍ التهيئة الذرية..." : "Bootstrapping...") : (isAr ? "إنشاء وتفعيل المنشأة" : "Bootstrap Entity & Workspace")}
            </button>
          </div>
        </form>
      </div>

      {/* Profile Mode Switcher Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 shadow-xs">
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-2">
          {isAr ? "ترقية / تبديل وضع المنشأة التشغيلي (ADR-023)" : "Upgrade / Switch Operating Profile Mode (ADR-023)"}
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-400 mb-4">
          {isAr
            ? "الوضع التشغيلي النشط: "
            : "Active operating profile mode: "}
          <span className="font-semibold text-teal-600 dark:text-teal-400">
            {meWorkspaces?.workspaces[0]?.accounting_entities?.[0]?.entity_profile_mode ??
              meWorkspaces?.workspaces[0]?.entities?.[0]?.profile_mode ??
              meWorkspaces?.principal?.profile_mode ??
              "—"}
          </span>
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={targetMode}
            onChange={(e) => setTargetMode(e.target.value as EntityProfileMode)}
            className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
          >
            <option value="PERSONAL">PERSONAL — مهني حر / حساب شخصي</option>
            <option value="SMALL_BUSINESS">SMALL_BUSINESS — منشأة تجارية / تجزئة</option>
            <option value="ENTERPRISE">ENTERPRISE — مؤسسة / تكتل شركات</option>
          </select>

          <button
            type="button"
            onClick={handleSwitchMode}
            disabled={modeBusy || !isOnline || !activeAeId}
            className="px-4 py-2 border border-teal-600 text-teal-700 dark:text-teal-300 text-xs font-semibold rounded-md hover:bg-teal-50 dark:hover:bg-teal-950/30 transition-colors disabled:opacity-50"
          >
            {modeBusy ? (isAr ? "جارٍ التحديث..." : "Updating...") : (isAr ? "تحديث وضع المنشأة" : "Update Profile Mode")}
          </button>
        </div>
      </div>
    </div>
  );
};
