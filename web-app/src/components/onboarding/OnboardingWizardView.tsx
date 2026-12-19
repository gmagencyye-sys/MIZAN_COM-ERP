import React, { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarRange,
  CheckCircle2,
  Compass,
  Layers,
  ShieldCheck,
  Store,
  UserRound,
} from "lucide-react";
import type {
  MizanWebApiClient,
  MeWorkspacesResult,
  EntityProfileMode,
  OnboardBootstrapRequest,
} from "../../api/mizanApiClient";
import type { LocaleCode, Dictionary } from "../../domain/i18n";
import type { WorkspaceSectionId } from "../../domain/modulesCatalog";
import {
  FormSectionCard,
  InlineFieldError,
  PrePostingReviewCard,
} from "../ui/FormSectionCard";

export interface OnboardingReadinessCounts {
  readonly accountsCount?: number;
  readonly customersCount?: number;
  readonly suppliersCount?: number;
  readonly itemsCount?: number;
  readonly warehousesCount?: number;
  readonly transactionsCount?: number;
}

export interface OnboardingWizardViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly isOnline: boolean;
  readonly apiClient: MizanWebApiClient;
  readonly meWorkspaces: MeWorkspacesResult | null;
  readonly onWorkspaceSwitched: (workspaceId: string, entityId: string) => void;
  readonly onRefreshWorkspaces: () => Promise<void>;
  readonly currentAccountingEntityId?: string;
  readonly readinessCounts?: OnboardingReadinessCounts;
  readonly onNavigateToSection?: (section: WorkspaceSectionId, subTab?: string) => void;
}

interface ModeOption {
  readonly id: EntityProfileMode;
  readonly titleAr: string;
  readonly titleEn: string;
  readonly descAr: string;
  readonly descEn: string;
  readonly bulletsAr: readonly string[];
  readonly bulletsEn: readonly string[];
  readonly Icon: React.ComponentType<{ className?: string }>;
}

const MODE_OPTIONS: readonly ModeOption[] = [
  {
    id: "PERSONAL",
    titleAr: "حساب شخصي / مهني حر",
    titleEn: "Personal / Freelancer",
    descAr: "مصمم للأفراد وأصحاب المهن الحرة لإدارة الدخل والمصروفات ببساطة.",
    descEn: "Built for individuals and freelancers managing income and expenses simply.",
    bulletsAr: ["دليل حسابات مبسّط", "دفتر واحد سهل المتابعة", "مقبوضات ومصروفات مباشرة"],
    bulletsEn: ["Streamlined chart of accounts", "Single easy-to-follow ledger", "Direct receipts & expenses"],
    Icon: UserRound,
  },
  {
    id: "SMALL_BUSINESS",
    titleAr: "منشأة تجارية / صغيرة ومتوسطة",
    titleEn: "Small & Medium Business",
    descAr: "مناسب للمتاجر والشركات التجارية مع مبيعات ومشتريات ومخزون متكامل.",
    descEn: "Tailored for retail and trading businesses with sales, purchases, and inventory.",
    bulletsAr: ["فروع ومستودعات متعددة", "باركودات وتتبع دفعات", "فواتير مبيعات ومشتريات"],
    bulletsEn: ["Multi-branch & warehouses", "Barcodes & batch tracking", "Full sales & purchase billing"],
    Icon: Store,
  },
  {
    id: "ENTERPRISE",
    titleAr: "مؤسسة / مجموعة شركات",
    titleEn: "Enterprise / Group",
    descAr: "للمؤسسات الكبيرة ذات الكيانات المتعددة ودورات الاعتماد والرقابة الثنائية.",
    descEn: "For larger organizations with multiple entities and maker-checker approvals.",
    bulletsAr: ["إدارة عدة كيانات قانونية", "اعتمادات وموافقات ثنائية", "رقابة وتدقيق شامل"],
    bulletsEn: ["Multi-entity management", "Maker-checker approvals", "Comprehensive audit controls"],
    Icon: Building2,
  },
];

export const OnboardingWizardView: React.FC<OnboardingWizardViewProps> = ({
  locale,
  dict,
  isOnline,
  apiClient,
  meWorkspaces,
  onWorkspaceSwitched,
  onRefreshWorkspaces,
  currentAccountingEntityId,
  readinessCounts,
  onNavigateToSection,
}) => {
  const isAr = locale === "ar";
  const ArrowIcon = isAr ? ArrowLeft : ArrowRight;

  // Canonical operating modes: PERSONAL, SMALL_BUSINESS, ENTERPRISE
  const [mode, setMode] = useState<EntityProfileMode>("SMALL_BUSINESS");
  const [entityName, setEntityName] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  // Explicit empty base currency: zero implicit defaults
  const [currency, setCurrency] = useState("");
  const [legalName, setLegalName] = useState("");
  const [taxNumber, setTaxNumber] = useState("");
  const [countryCode, setCountryCode] = useState("");
  const [fiscalPeriodStart, setFiscalPeriodStart] = useState("");
  const [fiscalPeriodEnd, setFiscalPeriodEnd] = useState("");
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Switch profile mode state
  const [targetMode, setTargetMode] = useState<EntityProfileMode>("SMALL_BUSINESS");
  const [modeBusy, setModeBusy] = useState(false);

  const activeAeId =
    currentAccountingEntityId ||
    meWorkspaces?.workspaces[0]?.accounting_entities?.[0]?.id ||
    meWorkspaces?.workspaces[0]?.entities?.[0]?.accounting_entity_id ||
    "";

  const activeProfileMode =
    meWorkspaces?.workspaces[0]?.accounting_entities?.[0]?.entity_profile_mode ??
    meWorkspaces?.workspaces[0]?.entities?.[0]?.profile_mode ??
    meWorkspaces?.principal?.profile_mode ??
    "";

  const cleanEntityName = entityName.trim();
  const cleanCurrency = currency.trim().toUpperCase();
  const cleanLegalName = legalName.trim();
  const cleanTaxNumber = taxNumber.trim();
  const cleanCountryCode = countryCode.trim().toUpperCase();

  // Inline validation errors
  const fieldErrors = useMemo(() => {
    const errs: {
      entityName?: string;
      currency?: string;
      legalName?: string;
      countryCode?: string;
      fiscalRange?: string;
    } = {};

    if ((attemptedSubmit || entityName.length > 0) && cleanEntityName.length < 2) {
      errs.entityName = isAr
        ? "أدخل اسم المنشأة أو الدفتر (حرفان على الأقل)."
        : "Enter the company or ledger name (at least 2 characters).";
    }

    if (attemptedSubmit && !cleanCurrency) {
      errs.currency = isAr
        ? "يجب تحديد رمز عملة الأساس (3 أحرف دولية مثل EUR أو GBP)."
        : "Base currency code is required (3-letter ISO-4217 code such as EUR or GBP).";
    } else if (cleanCurrency.length > 0 && !/^[A-Z]{3}$/.test(cleanCurrency)) {
      errs.currency = isAr
        ? "رمز العملة يجب أن يتكون من 3 أحرف إنجليزية كبيرة فقط."
        : "Currency code must be exactly 3 uppercase English letters.";
    }

    if ((cleanTaxNumber || cleanCountryCode) && !cleanLegalName) {
      errs.legalName = isAr
        ? "الاسم القانوني مطلوب عند إدخال الرقم الضريبي أو رمز الدولة."
        : "Official legal name is required whenever a tax number or country code is provided.";
    }

    if (cleanCountryCode.length > 0 && !/^[A-Z]{2}$/.test(cleanCountryCode)) {
      errs.countryCode = isAr
        ? "رمز الدولة يجب أن يتكون من حرفين إنجليزيين (ISO)."
        : "Country code must be exactly 2 uppercase English letters (ISO).";
    }

    if (fiscalPeriodStart && fiscalPeriodEnd && fiscalPeriodEnd < fiscalPeriodStart) {
      errs.fiscalRange = isAr
        ? "تاريخ نهاية الفترة المالية يجب أن يكون بعد تاريخ البداية أو مساوياً له."
        : "Fiscal period end date must be on or after the start date.";
    }

    return errs;
  }, [
    attemptedSubmit,
    cleanCountryCode,
    cleanCurrency,
    cleanEntityName,
    cleanLegalName,
    cleanTaxNumber,
    entityName.length,
    fiscalPeriodEnd,
    fiscalPeriodStart,
    isAr,
  ]);

  const step1Complete = Boolean(mode);
  const step2Complete =
    cleanEntityName.length >= 2 &&
    /^[A-Z]{3}$/.test(cleanCurrency) &&
    !fieldErrors.legalName &&
    !fieldErrors.countryCode;
  const step3Complete = step2Complete && !fieldErrors.fiscalRange;

  const selectedModeOption = MODE_OPTIONS.find((m) => m.id === mode) ?? MODE_OPTIONS[1];

  // Setup readiness checklist for active entity
  const hasEntity = Boolean(
    activeAeId ||
      (meWorkspaces &&
        meWorkspaces.workspaces.some(
          (w) =>
            (w.entities && w.entities.length > 0) ||
            (w.accounting_entities && w.accounting_entities.length > 0)
        ))
  );

  const readinessSteps = useMemo(() => {
    const accountsCount = readinessCounts?.accountsCount ?? 0;
    const partiesCount =
      (readinessCounts?.customersCount ?? 0) + (readinessCounts?.suppliersCount ?? 0);
    const catalogCount =
      (readinessCounts?.itemsCount ?? 0) + (readinessCounts?.warehousesCount ?? 0);
    const txCount = readinessCounts?.transactionsCount ?? 0;

    return [
      {
        id: "entity",
        title: isAr ? "إنشاء المنشأة وتحديد العملة" : "Create entity & base currency",
        done: hasEntity,
        section: "onboarding" as WorkspaceSectionId,
        subTab: "onboarding:wizard",
        actionLabel: isAr ? "إعداد المنشأة" : "Set up entity",
      },
      {
        id: "coa",
        title: isAr ? "مراجعة دليل الحسابات" : "Review chart of accounts",
        done: accountsCount > 0,
        section: "ledger" as WorkspaceSectionId,
        subTab: "ledger:coa",
        actionLabel: isAr ? "دليل الحسابات" : "Open accounts",
      },
      {
        id: "parties",
        title: isAr ? "إضافة عميل أو مورد" : "Add a customer or supplier",
        done: partiesCount > 0,
        section: "commercial" as WorkspaceSectionId,
        subTab: "o2c:customers",
        actionLabel: isAr ? "إضافة عميل" : "Add customer",
      },
      {
        id: "catalog",
        title: isAr ? "إضافة صنف أو مستودع" : "Add an item or warehouse",
        done: catalogCount > 0,
        section: "commercial" as WorkspaceSectionId,
        subTab: "o2c:catalog",
        actionLabel: isAr ? "فتح الأصناف" : "Open catalog",
      },
      {
        id: "first-doc",
        title: isAr ? "إصدار أول فاتورة أو قيد يومية" : "Issue first invoice or journal",
        done: txCount > 0,
        section: "commercial" as WorkspaceSectionId,
        subTab: "o2c:invoices",
        actionLabel: isAr ? "فاتورة جديدة" : "New invoice",
      },
    ];
  }, [hasEntity, isAr, readinessCounts]);

  const completedReadinessCount = readinessSteps.filter((s) => s.done).length;
  const readinessPercent = Math.round(
    (completedReadinessCount / readinessSteps.length) * 100
  );

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttemptedSubmit(true);
    setError(null);
    setMessage(null);

    if (cleanEntityName.length < 2) {
      setError(
        isAr
          ? "يرجى تعبئة اسم المنشأة أو الدفتر المحاسبي (حرفان على الأقل)."
          : "Entity or ledger display name is required (at least 2 characters)."
      );
      return;
    }
    if (!/^[A-Z]{3}$/.test(cleanCurrency)) {
      setError(
        isAr
          ? "يرجى إدخال رمز عملة أساس صحيح مكوّن من 3 أحرف (ISO-4217) قبل المتابعة."
          : "Please enter a valid 3-letter ISO-4217 base currency code before continuing."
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
    if (cleanCountryCode && !/^[A-Z]{2}$/.test(cleanCountryCode)) {
      setError(
        isAr
          ? "رمز الدولة يجب أن يتكون من حرفين فقط."
          : "Country code must be 2 uppercase letters."
      );
      return;
    }
    if (fiscalPeriodStart && fiscalPeriodEnd && fiscalPeriodEnd < fiscalPeriodStart) {
      setError(
        isAr
          ? "تحقق من تواريخ الفترة المالية: تاريخ النهاية أقدم من البداية."
          : "Check fiscal period dates: end date is earlier than start date."
      );
      return;
    }

    setBusy(true);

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
        setError(
          res.errorMessage || (isAr ? "تعذّر إنشاء المنشأة، يرجى مراجعة البيانات والمحاولة مجدداً." : "Could not create entity. Please review your details and try again.")
        );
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
          ? `تم إنشاء المنشأة "${entDisplayName}" ومساحة العمل "${wsName}" بنجاح وتجهيز دليل الحسابات والدفاتر.`
          : `Entity "${entDisplayName}" and workspace "${wsName}" were created successfully with chart of accounts ready.`
      );

      await onRefreshWorkspaces();
      if (wsId && aeId) {
        onWorkspaceSwitched(wsId, aeId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? "حدث خطأ غير متوقع أثناء التهيئة." : "Onboarding failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchMode = async () => {
    if (!activeAeId) {
      setError(
        isAr
          ? "لا توجد منشأة نشطة حالياً لتحديث نمط التشغيل."
          : "No active entity selected to update operating mode."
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
        const chosen = MODE_OPTIONS.find((m) => m.id === targetMode);
        setMessage(
          isAr
            ? `تم تحديث نمط التشغيل إلى: ${chosen?.titleAr ?? targetMode}`
            : `Operating mode updated to: ${chosen?.titleEn ?? targetMode}`
        );
        await onRefreshWorkspaces();
      } else {
        setError(res.errorMessage || (isAr ? "تعذّر تحديث نمط المنشأة." : "Failed to update operating mode."));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? "تعذّر تحديث النمط." : "Profile mode update error.");
    } finally {
      setModeBusy(false);
    }
  };

  const modeTitle = (m: string) => {
    const found = MODE_OPTIONS.find((opt) => opt.id === m);
    if (!found) return m || "—";
    return isAr ? found.titleAr : found.titleEn;
  };

  return (
    <div className="space-y-6" data-testid="onboarding-wizard-view">
      {/* Header & Visual 3-Step Indicator */}
      <header className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 sm:p-6 space-y-5">
        <div className="space-y-1.5">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            {dict.onboardingTitle}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
            {isAr
              ? "أكمل ثلاث خطوات بسيطة لتجهيز منشأتك ودفاترك المحاسبية ودليل الحسابات خلال دقائق."
              : "Complete three clear steps to set up your company, ledgers, and chart of accounts in minutes."}
          </p>
        </div>

        <ol
          aria-label={isAr ? "خطوات إعداد المنشأة" : "Onboarding steps"}
          className="grid grid-cols-1 sm:grid-cols-3 gap-3"
        >
          {[
            {
              num: 1,
              label: isAr ? "طبيعة النشاط" : "Business Type",
              done: step1Complete,
            },
            {
              num: 2,
              label: isAr ? "هوية المنشأة والعملة" : "Identity & Currency",
              done: step2Complete,
            },
            {
              num: 3,
              label: isAr ? "الفترة المالية والتفعيل" : "Fiscal Period & Review",
              done: step3Complete,
            },
          ].map((s) => (
            <li
              key={s.num}
              className={`flex items-center gap-3 rounded-md border px-3.5 py-2.5 text-sm transition-colors ${
                s.done
                  ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200"
                  : "border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 text-slate-700 dark:text-slate-300"
              }`}
            >
              <span
                className={`w-6 h-6 rounded-md inline-flex items-center justify-center text-xs font-bold tabular-nums shrink-0 ${
                  s.done
                    ? "bg-emerald-600 text-white"
                    : "bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                }`}
              >
                {s.done ? <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> : s.num}
              </span>
              <span className="font-semibold truncate">{s.label}</span>
            </li>
          ))}
        </ol>
      </header>

      {message && (
        <div
          role="status"
          data-testid="onboarding-success-banner"
          className="p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-sm font-medium text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5"
        >
          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <span>{message}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          data-testid="onboarding-error-banner"
          className="p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg text-sm font-medium text-rose-800 dark:text-rose-200"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleBootstrap} noValidate className="space-y-5">
        {/* Step 1: Nature of Business */}
        <FormSectionCard
          step={1}
          completed={step1Complete}
          title={isAr ? "طبيعة النشاط التجاري" : "Nature of Your Business"}
          subtitle={
            isAr
              ? "اختر النموذج الأنسب لحجم عملك؛ ويمكنك الترقية أو التبديل لاحقاً في أي وقت."
              : "Choose the mode that best fits your business size. You can switch later anytime."
          }
          testId="onboarding-step-1"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4" role="radiogroup" aria-label={isAr ? "نمط المنشأة" : "Business mode"}>
            {MODE_OPTIONS.map((option) => {
              const selected = mode === option.id;
              const Icon = option.Icon;
              const bullets = isAr ? option.bulletsAr : option.bulletsEn;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  data-testid={`onboarding-mode-${option.id}`}
                  onClick={() => setMode(option.id)}
                  className={`flex flex-col items-start gap-3 p-4 rounded-lg border text-start transition-colors h-full ${
                    selected
                      ? "border-[#155E59] bg-teal-50/70 dark:bg-teal-950/30 text-slate-900 dark:text-white"
                      : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300"
                  }`}
                >
                  <div className="w-full flex items-center justify-between gap-2">
                    <span
                      className={`p-2 rounded-md ${
                        selected
                          ? "bg-[#155E59] text-white"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400" dir="ltr">
                      {option.id}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="text-sm font-bold text-slate-900 dark:text-white">
                      {isAr ? option.titleAr : option.titleEn}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {isAr ? option.descAr : option.descEn}
                    </p>
                  </div>
                  <ul className="space-y-1.5 pt-2 border-t border-slate-200/70 dark:border-slate-800 w-full text-xs text-slate-700 dark:text-slate-300">
                    {bullets.map((item) => (
                      <li key={item} className="flex items-center gap-1.5">
                        <CheckCircle2
                          className={`w-3.5 h-3.5 shrink-0 ${
                            selected ? "text-[#155E59] dark:text-teal-400" : "text-slate-400"
                          }`}
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </button>
              );
            })}
          </div>
        </FormSectionCard>

        {/* Step 2: Entity Identity & Base Currency */}
        <FormSectionCard
          step={2}
          completed={step2Complete}
          title={isAr ? "هوية المنشأة والعملة الأساسية" : "Entity Identity & Base Currency"}
          subtitle={
            isAr
              ? "أدخل الاسم التجاري وعملة الأساس الخاصة بك. لا نفرض أي عملة افتراضية نيابةً عنك."
              : "Enter your company name and explicit base currency. We never assume a default currency for you."
          }
          testId="onboarding-step-2"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="onboard-entity-name"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
              >
                {isAr ? "اسم المنشأة أو الدفتر" : "Company / Ledger Name"}{" "}
                <span className="text-rose-600" aria-hidden="true">*</span>
              </label>
              <input
                id="onboard-entity-name"
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={entityName}
                onChange={(e) => setEntityName(e.target.value)}
                aria-invalid={Boolean(fieldErrors.entityName)}
                aria-describedby={fieldErrors.entityName ? "onboard-entity-name-err" : undefined}
                placeholder={isAr ? "مثال: مؤسسة الأفق للتجارة" : "e.g. Horizon Trading Co."}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
              />
              <InlineFieldError id="onboard-entity-name-err" message={fieldErrors.entityName} />
            </div>

            <div>
              <label
                htmlFor="onboard-workspace-name"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
              >
                {isAr ? "اسم مساحة العمل" : "Workspace Name"}{" "}
                <span className="text-xs font-normal text-slate-500">
                  ({isAr ? "اختياري" : "Optional"})
                </span>
              </label>
              <input
                id="onboard-workspace-name"
                type="text"
                maxLength={120}
                value={workspaceName}
                onChange={(e) => setWorkspaceName(e.target.value)}
                placeholder={isAr ? "الافتراضي نفس اسم المنشأة" : "Defaults to company name"}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
              />
            </div>

            <div>
              <label
                htmlFor="onboard-currency-code"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
              >
                {isAr ? "رمز العملة الأساسية (ISO-4217)" : "Base Currency Code (ISO-4217)"}{" "}
                <span className="text-rose-600" aria-hidden="true">*</span>
              </label>
              <input
                id="onboard-currency-code"
                type="text"
                dir="ltr"
                required
                maxLength={3}
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                aria-invalid={Boolean(fieldErrors.currency)}
                aria-describedby="onboard-currency-help"
                placeholder="EUR / GBP / JPY / CAD"
                className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm uppercase font-mono-tabular border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
              />
              <p id="onboard-currency-help" className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? "أدخل رمز عملتك الدولية المكون من 3 أحرف صراحةً (مثل EUR أو GBP أو AED)."
                  : "Enter your 3-letter international currency code explicitly (e.g. EUR, GBP, AED)."}
              </p>
              <InlineFieldError message={fieldErrors.currency} />
            </div>

            <div>
              <label
                htmlFor="onboard-legal-name"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
              >
                {isAr ? "الاسم القانوني الرسمي" : "Official Legal Name"}{" "}
                <span className="text-xs font-normal text-slate-500">
                  ({isAr ? "اختياري" : "Optional"})
                </span>
              </label>
              <input
                id="onboard-legal-name"
                type="text"
                maxLength={160}
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                aria-invalid={Boolean(fieldErrors.legalName)}
                placeholder={isAr ? "شركة الأفق للتجارة المحدودة" : "Horizon Trading LLC"}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
              />
              <InlineFieldError message={fieldErrors.legalName} />
            </div>
          </div>

          {/* Optional Legal & Tax Metadata */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 space-y-3">
            <div className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400">
              <ShieldCheck className="w-4 h-4 text-[#155E59] dark:text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {isAr
                  ? "بيانات التسجيل القانوني والضريبي اختيارية؛ في حال تعبئة الرقم الضريبي أو رمز الدولة يجب إدخال الاسم القانوني الرسمي أعلاه."
                  : "Tax and country details are optional. If you enter a tax number or country code, please also provide the official legal name above."}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="onboard-tax-number"
                  className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
                >
                  {isAr ? "الرقم الضريبي" : "Tax / VAT Number"}{" "}
                  <span className="text-xs font-normal text-slate-500">
                    ({isAr ? "اختياري" : "Optional"})
                  </span>
                </label>
                <input
                  id="onboard-tax-number"
                  type="text"
                  dir="ltr"
                  maxLength={64}
                  value={taxNumber}
                  onChange={(e) => setTaxNumber(e.target.value)}
                  placeholder="300000000000003"
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm font-mono-tabular border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
                />
              </div>

              <div>
                <label
                  htmlFor="onboard-country-code"
                  className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
                >
                  {isAr ? "رمز الدولة (حرفان ISO)" : "Country Code (2-letter ISO)"}{" "}
                  <span className="text-xs font-normal text-slate-500">
                    ({isAr ? "اختياري" : "Optional"})
                  </span>
                </label>
                <input
                  id="onboard-country-code"
                  type="text"
                  dir="ltr"
                  maxLength={2}
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                  aria-invalid={Boolean(fieldErrors.countryCode)}
                  placeholder="AE / GB / DE / CA"
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm uppercase font-mono-tabular border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
                />
                <InlineFieldError message={fieldErrors.countryCode} />
              </div>
            </div>
          </div>
        </FormSectionCard>

        {/* Step 3: Fiscal Period & Activation Summary */}
        <FormSectionCard
          step={3}
          completed={step3Complete}
          title={isAr ? "الفترة المالية وملخص التفعيل" : "Fiscal Period & Activation Summary"}
          subtitle={
            isAr
              ? "حدد تواريخ أول فترة مالية اختيارياً، ثم راجع ملخص اختيارك قبل إنشاء المنشأة."
              : "Optionally set your first fiscal period dates, then review your summary before creating the entity."
          }
          testId="onboarding-step-3"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="onboard-period-start"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
              >
                {isAr ? "تاريخ بداية الفترة المالية" : "Fiscal Period Start Date"}{" "}
                <span className="text-xs font-normal text-slate-500">
                  ({isAr ? "اختياري" : "Optional"})
                </span>
              </label>
              <input
                id="onboard-period-start"
                type="date"
                dir="ltr"
                value={fiscalPeriodStart}
                onChange={(e) => setFiscalPeriodStart(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm font-mono-tabular border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
              />
            </div>

            <div>
              <label
                htmlFor="onboard-period-end"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
              >
                {isAr ? "تاريخ نهاية الفترة المالية" : "Fiscal Period End Date"}{" "}
                <span className="text-xs font-normal text-slate-500">
                  ({isAr ? "اختياري" : "Optional"})
                </span>
              </label>
              <input
                id="onboard-period-end"
                type="date"
                dir="ltr"
                value={fiscalPeriodEnd}
                onChange={(e) => setFiscalPeriodEnd(e.target.value)}
                aria-invalid={Boolean(fieldErrors.fiscalRange)}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm font-mono-tabular border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
              />
            </div>
          </div>
          <InlineFieldError message={fieldErrors.fiscalRange} />

          {/* Live Final Activation Summary */}
          <PrePostingReviewCard
            testId="onboarding-final-summary"
            title={isAr ? "ملخص الإعداد قبل التفعيل" : "Final Setup Summary"}
            tone={step3Complete ? "success" : "neutral"}
            items={[
              {
                label: isAr ? "طبيعة النشاط" : "Business Mode",
                value: isAr ? selectedModeOption.titleAr : selectedModeOption.titleEn,
              },
              {
                label: isAr ? "اسم المنشأة" : "Entity Name",
                value: cleanEntityName || (isAr ? "لم يُدخل بعد" : "Not entered"),
                tone: cleanEntityName.length >= 2 ? "default" : "warning",
              },
              {
                label: isAr ? "عملة الأساس" : "Base Currency",
                value: cleanCurrency || (isAr ? "غير محددة" : "Not set"),
                tone: /^[A-Z]{3}$/.test(cleanCurrency) ? "success" : "warning",
                ltr: Boolean(cleanCurrency),
              },
              {
                label: isAr ? "الفترة المالية" : "Fiscal Period",
                value:
                  fiscalPeriodStart || fiscalPeriodEnd
                    ? `${fiscalPeriodStart || "—"} → ${fiscalPeriodEnd || "—"}`
                    : isAr
                      ? "تلقائية عند الإنشاء"
                      : "Default on creation",
                ltr: Boolean(fiscalPeriodStart || fiscalPeriodEnd),
              },
            ]}
            note={
              isAr
                ? `عند الضغط على زر التفعيل سيتم إنشاء مساحة العمل "${workspaceName.trim() || cleanEntityName || "—"}" وتجهيز دليل الحسابات والدفاتر بالعملة المختارة.`
                : `Activating will create workspace "${workspaceName.trim() || cleanEntityName || "—"}" and prepare your chart of accounts and ledgers in the chosen currency.`
            }
          />

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
              <CalendarRange className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {isAr
                  ? "يمكن تعديل البيانات القانونية والفترات المالية الإضافية لاحقاً من الإعدادات."
                  : "Additional fiscal periods and legal details can be updated later from Settings."}
              </span>
            </span>
            <button
              type="submit"
              data-testid="onboarding-submit-btn"
              disabled={busy || !isOnline}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-[#155E59] hover:bg-[#0F4C48] text-white text-sm font-semibold rounded-md transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <Layers className="w-4 h-4" aria-hidden="true" />
              <span>
                {busy
                  ? isAr
                    ? "جارٍ إنشاء وتجهيز المنشأة..."
                    : "Creating entity..."
                  : isAr
                    ? "إنشاء وتفعيل المنشأة"
                    : "Create & Activate Entity"}
              </span>
            </button>
          </div>
        </FormSectionCard>
      </form>

      {/* Setup Readiness Progress Card */}
      <section
        data-testid="setup-readiness-card"
        aria-labelledby="setup-readiness-title"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Compass className="w-5 h-5 text-[#155E59] dark:text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h3 id="setup-readiness-title" className="text-base font-bold text-slate-900 dark:text-white">
                {isAr ? "تقدّم جاهزية المنشأة" : "Setup Readiness Progress"}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {isAr
                  ? `أنجزت ${completedReadinessCount} من ${readinessSteps.length} خطوات أساسية لتشغيل النظام بالكامل.`
                  : `Completed ${completedReadinessCount} of ${readinessSteps.length} essential setup steps.`}
              </p>
            </div>
          </div>
          <span
            dir="ltr"
            data-testid="setup-readiness-percent"
            className="text-lg font-bold tabular-nums text-[#155E59] dark:text-teal-300"
          >
            {readinessPercent}%
          </span>
        </div>

        <div
          role="progressbar"
          aria-valuenow={readinessPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={isAr ? "نسبة جاهزية الإعداد" : "Setup readiness percentage"}
          className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
        >
          <div
            className="h-full bg-[#155E59] dark:bg-teal-500 transition-all duration-300"
            style={{ width: `${readinessPercent}%` }}
          />
        </div>

        <ol className="divide-y divide-slate-100 dark:divide-slate-800">
          {readinessSteps.map((step, idx) => (
            <li
              key={step.id}
              className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-6 h-6 rounded-md inline-flex items-center justify-center text-xs font-bold tabular-nums shrink-0 ${
                    step.done
                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                      : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                  }`}
                >
                  {step.done ? <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> : idx + 1}
                </span>
                <span
                  className={`text-sm font-medium ${
                    step.done
                      ? "text-slate-500 dark:text-slate-400 line-through"
                      : "text-slate-900 dark:text-white"
                  }`}
                >
                  {step.title}
                </span>
              </div>
              {onNavigateToSection && !step.done && step.id !== "entity" && (
                <button
                  type="button"
                  onClick={() => onNavigateToSection(step.section, step.subTab)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                >
                  <span>{step.actionLabel}</span>
                  <ArrowIcon className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
              {step.done && (
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  {isAr ? "مكتملة" : "Completed"}
                </span>
              )}
            </li>
          ))}
        </ol>
      </section>

      {/* Operating Mode Switcher Card */}
      <FormSectionCard
        title={isAr ? "تحديث نمط تشغيل المنشأة الحالية" : "Switch Current Entity Operating Mode"}
        subtitle={
          isAr
            ? `النمط النشط حالياً: ${activeProfileMode ? modeTitle(activeProfileMode) : "غير محدد بعد"}`
            : `Currently active mode: ${activeProfileMode ? modeTitle(activeProfileMode) : "Not selected yet"}`
        }
      >
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-80">
            <label
              htmlFor="onboard-switch-mode-select"
              className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
            >
              {isAr ? "اختر النمط الجديد" : "Select new mode"}
            </label>
            <select
              id="onboard-switch-mode-select"
              value={targetMode}
              onChange={(e) => setTargetMode(e.target.value as EntityProfileMode)}
              className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
            >
              {MODE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {isAr ? opt.titleAr : opt.titleEn}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => void handleSwitchMode()}
            disabled={modeBusy || !isOnline || !activeAeId}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 border border-[#155E59] text-[#155E59] dark:text-teal-300 dark:border-teal-500 text-sm font-semibold rounded-md hover:bg-teal-50 dark:hover:bg-teal-950/30 transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {modeBusy
              ? isAr
                ? "جارٍ التحديث..."
                : "Updating..."
              : isAr
                ? "تحديث نمط المنشأة"
                : "Update Operating Mode"}
          </button>
        </div>
      </FormSectionCard>
    </div>
  );
};
