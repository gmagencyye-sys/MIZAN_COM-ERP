export type LocaleCode = "ar" | "en";

export interface Dictionary {
  readonly appTitle: string;
  readonly appSubtitle: string;
  readonly onlineOnlyNotice: string;
  readonly offlineLockTitle: string;
  readonly offlineLockBody: string;
  readonly installApp: string;
  readonly switchLang: string;
  readonly switchTheme: string;
  readonly wipeSession: string;
  readonly contextWorkspace: string;
  readonly contextEntity: string;
  readonly contextPeriod: string;
  readonly contextBranch: string;
  readonly navOverview: string;
  readonly navLedger: string;
  readonly navCommercial: string;
  readonly navReconciliation: string;
  readonly navInventory: string;
  readonly navTreasury: string;
  readonly navExpenses: string;
  readonly navAssets: string;
  readonly navFx: string;
  readonly navPeriodClose: string;
  readonly navReports: string;
  readonly navGovernance: string;
  readonly navOperations: string;
  readonly navOnboarding: string;
  readonly navBatches: string;
  readonly navNotifications: string;
  readonly onboardingTitle: string;
  readonly teamInvitationsTitle: string;
  readonly barcodesBatchesTitle: string;
  readonly notificationsCenterTitle: string;
  readonly signInTitle: string;
  readonly signUpTitle: string;
  readonly toggleSignUp: string;
  readonly toggleSignIn: string;
  readonly emailVerifiedBadge: string;
  readonly emailUnverifiedBadge: string;
  readonly backendConnectionTitle: string;
  readonly backendConnectionDesc: string;
  readonly apiBaseUrlLabel: string;
  readonly bearerTokenLabel: string;
  readonly entityIdLabel: string;
  readonly periodIdLabel: string;
  readonly currencyLabel: string;
  readonly connectAndRefresh: string;
  readonly unconfiguredTitle: string;
  readonly unconfiguredBody: string;
  readonly v1ModulesHeading: string;
  readonly searchModulesPlaceholder: string;
  readonly allPriorities: string;
  readonly journalHeading: string;
  readonly journalSubtitle: string;
  readonly postJournalBtn: string;
  readonly addLineBtn: string;
  readonly balancedLabel: string;
  readonly unbalancedLabel: string;
  readonly trialBalanceHeading: string;
  readonly exportCsvBtn: string;
  readonly printBtn: string;
  readonly debitNoteHeading: string;
  readonly debitNoteSubtitle: string;
  readonly pureFinancialInvariantNote: string;
  readonly postDebitNoteBtn: string;
  readonly reconciliationHeading: string;
  readonly reconciliationSubtitle: string;
  readonly strictModeLabel: string;
  readonly refreshReconciliationBtn: string;
  readonly governanceHeading: string;
  readonly governanceSubtitle: string;
  readonly auditLogHeading: string;
  readonly inventoryHeading: string;
  readonly operationsHeading: string;
  readonly idempotencyLookupTitle: string;
  readonly checkIdempotencyBtn: string;
  readonly noDataEmptyTitle: string;
  readonly noDataEmptyBody: string;
}

const AR: Dictionary = {
  appTitle: "ميزان ERP",
  appSubtitle: "نظام إدارة الأعمال والمحاسبة المتكامل",
  onlineOnlyNotice: "متصل مباشرة بالخادم المركزي — بياناتك محمية ومحدّثة لحظياً",
  offlineLockTitle: "انقطع الاتصال بالشبكة — تم إيقاف الترحيل المالي مؤقتاً",
  offlineLockBody:
    "لحماية سلامة الحسابات، يتطلب ترحيل القيود والفواتير اتصالاً نشطاً بالإنترنت. أعد الاتصال لاستئناف العمل.",
  installApp: "تثبيت التطبيق",
  switchLang: "English",
  switchTheme: "تبديل المظهر",
  wipeSession: "تسجيل الخروج",
  contextWorkspace: "مساحة العمل",
  contextEntity: "المنشأة",
  contextPeriod: "الفترة المالية",
  contextBranch: "الفرع",
  navOverview: "لوحة القيادة",
  navLedger: "القيود والأستاذ العام",
  navCommercial: "المبيعات والعملاء",
  navReconciliation: "المطابقة المالية",
  navInventory: "المخزون والمستودعات",
  navTreasury: "الخزينة والبنوك",
  navExpenses: "المصروفات التشغيلية",
  navAssets: "الأصول الثابتة",
  navFx: "العملات وإعادة التقييم",
  navPeriodClose: "إغلاق الفترات",
  navReports: "التقارير المالية",
  navGovernance: "الصلاحيات وسجل التدقيق",
  navOperations: "متابعة العمليات",
  navOnboarding: "تهيئة المنشأة والفريق",
  navBatches: "الباركود والدفعات",
  navNotifications: "المهام والتنبيهات",
  onboardingTitle: "إعداد المنشأة ومساحة العمل",
  teamInvitationsTitle: "دعوات الفريق وأعضاء المنشأة",
  barcodesBatchesTitle: "الباركود والعبوات وتتبع الدفعات وتواريخ الصلاحية",
  notificationsCenterTitle: "مركز الإشعارات والتنبيهات",
  signInTitle: "تسجيل الدخول",
  signUpTitle: "إنشاء حساب جديد",
  toggleSignUp: "ليس لديك حساب؟ أنشئ حساباً جديداً",
  toggleSignIn: "لديك حساب بالفعل؟ سجّل دخولك",
  emailVerifiedBadge: "بريد موثّق",
  emailUnverifiedBadge: "بريد غير موثّق",
  backendConnectionTitle: "إعداد الاتصال بالخادم (للمسؤولين)",
  backendConnectionDesc:
    "تُقرأ جميع البيانات المالية مباشرة من الخادم المركزي وقاعدة البيانات. لا تُعرض أرقام تقديرية عند عدم الاتصال.",
  apiBaseUrlLabel: "رابط الخادم (VITE_MIZAN_API_BASE_URL)",
  bearerTokenLabel: "رمز المصادقة Bearer Token (في الذاكرة المؤقتة فقط)",
  entityIdLabel: "معرّف المنشأة المحاسبية (UUID)",
  periodIdLabel: "معرّف الفترة المالية (UUID)",
  currencyLabel: "العملة والدقة",
  connectAndRefresh: "تحديث البيانات",
  unconfiguredTitle: "الخدمة غير مهيأة بعد",
  unconfiguredBody:
    "تواصل مع مسؤول النظام لاستكمال ربط الخادم، أو راجع إعدادات الاتصال ضمن الإعدادات ← التشخيص التقني.",
  v1ModulesHeading: "دليل وحدات الإصدار V1.0 المعتمدة (33 وحدة)",
  searchModulesPlaceholder: "ابحث برمز الوحدة (M01..M58) أو الاسم أو المسار...",
  allPriorities: "كل الأولويات",
  journalHeading: "تسجيل وترحيل القيود اليومية",
  journalSubtitle: "تحقق فوري من توازن طرفي القيد قبل الاعتماد والترحيل إلى الأستاذ العام.",
  postJournalBtn: "ترحيل القيد",
  addLineBtn: "إضافة سطر قيد",
  balancedLabel: "القيد متوازن",
  unbalancedLabel: "القيد غير متوازن",
  trialBalanceHeading: "ميزان المراجعة",
  exportCsvBtn: "تصدير CSV",
  printBtn: "طباعة",
  debitNoteHeading: "إشعار مدين مالي (Pure Financial Debit Note)",
  debitNoteSubtitle: "يخفّض حساب المورد مقابل حساب التسوية دون أي أصناف مخزنية.",
  pureFinancialInvariantNote:
    "إشعار مالي صرف لتعديل رصيد المورد فقط دون التأثير على كميات المخزون.",
  postDebitNoteBtn: "ترحيل إشعار المدين",
  reconciliationHeading: "المطابقة المالية بين الدفاتر والأستاذ العام",
  reconciliationSubtitle:
    "مقارنة أرصدة العملاء والموردين والمخزون والنقدية مع حسابات الرقابة لضمان التطابق التام.",
  strictModeLabel: "وضع الفحص الصارم عند وجود أي فرق",
  refreshReconciliationBtn: "تشغيل المطابقة",
  governanceHeading: "الأدوار ومصفوفة الصلاحيات",
  governanceSubtitle: "إدارة صلاحيات الوصول حسب الدور الوظيفي لكل عضو في المنشأة.",
  auditLogHeading: "سجل التدقيق والعمليات",
  inventoryHeading: "المخزون والمستودعات",
  operationsHeading: "متابعة العمليات واسترداد الطلبات",
  idempotencyLookupTitle: "التحقق من حالة عملية سابقة",
  checkIdempotencyBtn: "فحص الحالة",
  noDataEmptyTitle: "لا توجد سجلات بعد",
  noDataEmptyBody: "ابدأ بإضافة بيانات منشأتك أو حدّث البيانات من الخادم.",
};

const EN: Dictionary = {
  appTitle: "MIZAN ERP",
  appSubtitle: "Integrated Business Accounting & Operations",
  onlineOnlyNotice: "Connected directly to central server — real-time protected records",
  offlineLockTitle: "Connection Lost — Financial Posting Paused",
  offlineLockBody:
    "To protect your accounting records, posting entries and invoices requires an active connection. Reconnect to resume.",
  installApp: "Install App",
  switchLang: "العربية",
  switchTheme: "Toggle Theme",
  wipeSession: "Sign Out",
  contextWorkspace: "Workspace",
  contextEntity: "Company",
  contextPeriod: "Fiscal Period",
  contextBranch: "Branch",
  navOverview: "Dashboard",
  navLedger: "Journals & Ledger",
  navCommercial: "Sales & Customers",
  navReconciliation: "Reconciliation",
  navInventory: "Inventory & Warehouses",
  navTreasury: "Treasury & Banks",
  navExpenses: "Operating Expenses",
  navAssets: "Fixed Assets",
  navFx: "FX & Revaluation",
  navPeriodClose: "Period Close",
  navReports: "Financial Reports",
  navGovernance: "Permissions & Audit",
  navOperations: "Operations Tracking",
  navOnboarding: "Company Setup & Team",
  navBatches: "Barcodes & Batches",
  navNotifications: "Tasks & Alerts",
  onboardingTitle: "Company & Workspace Setup",
  teamInvitationsTitle: "Team Invitations & Members",
  barcodesBatchesTitle: "Barcodes, Packaging & Batch Expiry Tracking",
  notificationsCenterTitle: "Notifications & Alerts Center",
  signInTitle: "Sign In",
  signUpTitle: "Create Account",
  toggleSignUp: "Need an account? Create one",
  toggleSignIn: "Already have an account? Sign in",
  emailVerifiedBadge: "Email Verified",
  emailUnverifiedBadge: "Email Unverified",
  backendConnectionTitle: "Server Connection Settings (Admins)",
  backendConnectionDesc:
    "All financial records load directly from the central server and database. Zero estimated figures are shown while disconnected.",
  apiBaseUrlLabel: "Backend API Base URL (VITE_MIZAN_API_BASE_URL)",
  bearerTokenLabel: "Firebase Bearer Token (in-memory session only)",
  entityIdLabel: "Accounting Entity ID (UUID)",
  periodIdLabel: "Fiscal Period ID (UUID)",
  currencyLabel: "Currency & Scale",
  connectAndRefresh: "Refresh Data",
  unconfiguredTitle: "Service Not Connected Yet",
  unconfiguredBody:
    "Contact your administrator to finish server setup, or review connection settings in Settings → Developer Diagnostics.",
  v1ModulesHeading: "Authoritative V1.0 Module Directory (33 Modules)",
  searchModulesPlaceholder: "Search by module code (M01..M58), name, or canonical path...",
  allPriorities: "All Priorities",
  journalHeading: "Journal Entries & General Ledger",
  journalSubtitle: "Verify balanced debits and credits before posting to your general ledger.",
  postJournalBtn: "Post Journal Entry",
  addLineBtn: "Add Line",
  balancedLabel: "Balanced",
  unbalancedLabel: "Unbalanced",
  trialBalanceHeading: "Trial Balance",
  exportCsvBtn: "Export CSV",
  printBtn: "Print",
  debitNoteHeading: "Pure Financial Debit Note",
  debitNoteSubtitle: "Adjusts supplier payable balance against an offset account without inventory items.",
  pureFinancialInvariantNote:
    "Pure financial adjustment affecting supplier balances only with zero inventory movement.",
  postDebitNoteBtn: "Post Debit Note",
  reconciliationHeading: "Subledger-to-GL Reconciliation",
  reconciliationSubtitle:
    "Compare customer, supplier, inventory, and cash balances against general ledger control accounts.",
  strictModeLabel: "Strict audit mode (halt on any discrepancy)",
  refreshReconciliationBtn: "Run Reconciliation",
  governanceHeading: "Roles & Permissions",
  governanceSubtitle: "Manage role-based access permissions across your team.",
  auditLogHeading: "Audit Log",
  inventoryHeading: "Inventory & Warehouses",
  operationsHeading: "Operations Tracking & Recovery",
  idempotencyLookupTitle: "Check Previous Operation Status",
  checkIdempotencyBtn: "Check Status",
  noDataEmptyTitle: "No Records Yet",
  noDataEmptyBody: "Add your company data or refresh to load records from the server.",
};

export function getDictionary(locale: LocaleCode): Dictionary {
  return locale === "ar" ? AR : EN;
}
