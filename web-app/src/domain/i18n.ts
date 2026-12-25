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
  // Batch 3 unified accounting & table terminology (UX-05 / UX-08 / DEFECT-002 / DEFECT-004)
  readonly actionRetry: string;
  readonly actionClearFilters: string;
  readonly actionPost: string;
  readonly actionReverse: string;
  readonly actionReview: string;
  readonly actionApprove: string;
  readonly actionReject: string;
  readonly actionSubmit: string;
  readonly actionReimburse: string;
  readonly actionClosePeriod: string;
  readonly actionAnnualClose: string;
  readonly actionRequestReopen: string;
  readonly actionReopen: string;
  readonly actionLock: string;
  readonly actionCapitalize: string;
  readonly actionDispose: string;
  readonly actionChecklist: string;
  readonly actionRefresh: string;
  readonly actionPrevious: string;
  readonly actionNext: string;
  readonly stateLoadingTitle: string;
  readonly stateLoadingBody: string;
  readonly stateErrorTitle: string;
  readonly stateNoContextTitle: string;
  readonly stateNoContextBody: string;
  readonly stateFilteredEmptyTitle: string;
  readonly stateFilteredEmptyBody: string;
  readonly tableLoadedSummary: string;
  readonly tableMultiCurrencyNotice: string;
  readonly tableSearchPlaceholder: string;
  readonly tableAllStatuses: string;
  readonly tableSortLabel: string;
  readonly colCode: string;
  readonly colName: string;
  readonly colStatus: string;
  readonly colCost: string;
  readonly colAccumDepr: string;
  readonly colActions: string;
  readonly colDocNumber: string;
  readonly colDate: string;
  readonly colRunDate: string;
  readonly colTotal: string;
  readonly colPair: string;
  readonly colEffectiveDate: string;
  readonly colRate: string;
  readonly colSource: string;
  readonly colRevision: string;
  readonly colRange: string;
  readonly colCloseVersion: string;
  readonly colAccount: string;
  readonly colClass: string;
  readonly colCurrency: string;
  readonly colActor: string;
  readonly colTarget: string;
  readonly colAction: string;
  readonly colTimestamp: string;
  readonly termReceivables: string;
  readonly termPayables: string;
  readonly termBankRecon: string;
  readonly termMatching: string;
  readonly termPeriodClose: string;
  readonly reasonOffline: string;
  readonly reasonNoEntity: string;
  readonly reasonBusy: string;
  readonly reasonNoDataToExport: string;
  readonly reasonMissingSelection: string;
}

const AR: Dictionary = {
  appTitle: "MIZANCOM ERP360",
  appSubtitle: "منصة موحّدة لإدارة الأعمال والموارد والعمليات",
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
  v1ModulesHeading: "دليل وحدات الإصدار V1.0 Universal المعتمدة (60 وحدة)",
  searchModulesPlaceholder: "ابحث برمز الوحدة (M01..M60) أو الاسم أو المسار...",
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
  actionRetry: "إعادة المحاولة",
  actionClearFilters: "مسح الفلاتر",
  actionPost: "ترحيل",
  actionReverse: "عكس",
  actionReview: "مراجعة",
  actionApprove: "اعتماد",
  actionReject: "رفض",
  actionSubmit: "إرسال للاعتماد",
  actionReimburse: "سداد وتعويض",
  actionClosePeriod: "إغلاق الفترة",
  actionAnnualClose: "إقفال سنوي",
  actionRequestReopen: "طلب إعادة فتح",
  actionReopen: "إعادة فتح",
  actionLock: "قفل نهائي",
  actionCapitalize: "رسملة",
  actionDispose: "استبعاد",
  actionChecklist: "قائمة التحقق",
  actionRefresh: "تحديث",
  actionPrevious: "السابق",
  actionNext: "التالي",
  stateLoadingTitle: "جارٍ تحميل البيانات...",
  stateLoadingBody: "يتم جلب أحدث السجلات مباشرة من الخادم.",
  stateErrorTitle: "تعذّر تحميل البيانات من الخادم",
  stateNoContextTitle: "لا توجد منشأة نشطة",
  stateNoContextBody: "اختر منشأة أو حدّث بيانات الاتصال لعرض السجلات.",
  stateFilteredEmptyTitle: "لا توجد نتائج مطابقة للبحث أو الفلتر",
  stateFilteredEmptyBody: "عدّل كلمات البحث أو امسح الفلاتر لعرض جميع السجلات المحمّلة.",
  tableLoadedSummary: "ملخص السجلات المحمّلة",
  tableMultiCurrencyNotice: "تتعدد العملات في النتائج — يُعرض إجمالي كل عملة منفصلاً دون جمع.",
  tableSearchPlaceholder: "بحث بالرقم أو الاسم أو التاريخ...",
  tableAllStatuses: "كل الحالات",
  tableSortLabel: "الترتيب",
  colCode: "الرمز",
  colName: "الاسم",
  colStatus: "الحالة",
  colCost: "التكلفة",
  colAccumDepr: "مجمع الإهلاك",
  colActions: "الإجراءات",
  colDocNumber: "رقم المستند",
  colDate: "التاريخ",
  colRunDate: "تاريخ التشغيل",
  colTotal: "الإجمالي",
  colPair: "زوج العملات",
  colEffectiveDate: "تاريخ السريان",
  colRate: "السعر",
  colSource: "المصدر",
  colRevision: "المراجعة",
  colRange: "النطاق الزمني",
  colCloseVersion: "إصدار الإغلاق",
  colAccount: "الحساب",
  colClass: "التصنيف",
  colCurrency: "العملة",
  colActor: "المنفّذ",
  colTarget: "المستند / السجل المتأثر",
  colAction: "نوع العملية",
  colTimestamp: "الوقت والتاريخ",
  termReceivables: "الذمم المدينة",
  termPayables: "الذمم الدائنة",
  termBankRecon: "التسوية البنكية",
  termMatching: "المطابقة",
  termPeriodClose: "إغلاق الفترة",
  reasonOffline: "يتطلب اتصالاً نشطاً بالإنترنت لتنفيذ هذا الإجراء.",
  reasonNoEntity: "يلزم اختيار منشأة محاسبية نشطة أولاً.",
  reasonBusy: "توجد عملية قيد التنفيذ حالياً — انتظر اكتمالها.",
  reasonNoDataToExport: "لا توجد بيانات محمّلة حالياً للتصدير.",
  reasonMissingSelection: "أكمل الحقول والاختيارات المطلوبة لتفعيل الزر.",
};

const EN: Dictionary = {
  appTitle: "MIZANCOM ERP360",
  appSubtitle: "Unified Enterprise Accounting & Operations Platform",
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
  v1ModulesHeading: "Authoritative V1.0 Universal Module Directory (60 Modules)",
  searchModulesPlaceholder: "Search by module code (M01..M60), name, or canonical path...",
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
  actionRetry: "Retry",
  actionClearFilters: "Clear Filters",
  actionPost: "Post",
  actionReverse: "Reverse",
  actionReview: "Review",
  actionApprove: "Approve",
  actionReject: "Reject",
  actionSubmit: "Submit",
  actionReimburse: "Reimburse",
  actionClosePeriod: "Close Period",
  actionAnnualClose: "Annual Close",
  actionRequestReopen: "Request Reopen",
  actionReopen: "Reopen",
  actionLock: "Lock",
  actionCapitalize: "Capitalize",
  actionDispose: "Dispose",
  actionChecklist: "Checklist",
  actionRefresh: "Refresh",
  actionPrevious: "Previous",
  actionNext: "Next",
  stateLoadingTitle: "Loading records...",
  stateLoadingBody: "Fetching the latest records directly from the server.",
  stateErrorTitle: "Failed to load records from server",
  stateNoContextTitle: "No Active Company Selected",
  stateNoContextBody: "Select a company or refresh connection settings to load records.",
  stateFilteredEmptyTitle: "No matching records",
  stateFilteredEmptyBody: "Adjust your search or clear active filters to view all loaded records.",
  tableLoadedSummary: "Loaded records summary",
  tableMultiCurrencyNotice: "Multiple currencies present — totals are shown per currency without combining.",
  tableSearchPlaceholder: "Search by code, name, or date...",
  tableAllStatuses: "All Statuses",
  tableSortLabel: "Sort",
  colCode: "Code",
  colName: "Name",
  colStatus: "Status",
  colCost: "Cost",
  colAccumDepr: "Accum. Depr",
  colActions: "Actions",
  colDocNumber: "Doc #",
  colDate: "Date",
  colRunDate: "Run Date",
  colTotal: "Total",
  colPair: "Pair",
  colEffectiveDate: "Effective",
  colRate: "Rate",
  colSource: "Source",
  colRevision: "Rev",
  colRange: "Range",
  colCloseVersion: "Close Ver.",
  colAccount: "Account",
  colClass: "Class",
  colCurrency: "Currency",
  colActor: "Actor",
  colTarget: "Target Record",
  colAction: "Action",
  colTimestamp: "Timestamp",
  termReceivables: "Accounts Receivable",
  termPayables: "Accounts Payable",
  termBankRecon: "Bank Reconciliation",
  termMatching: "Matching",
  termPeriodClose: "Period Close",
  reasonOffline: "An active internet connection is required for this action.",
  reasonNoEntity: "Select an active accounting entity first.",
  reasonBusy: "An operation is currently in progress — please wait.",
  reasonNoDataToExport: "No loaded records available to export.",
  reasonMissingSelection: "Complete required fields or selections to enable this action.",
};

export function getDictionary(locale: LocaleCode): Dictionary {
  return locale === "ar" ? AR : EN;
}

const DOMAIN_CODE_LABELS: Record<string, { readonly ar: string; readonly en: string }> = {
  // Workflow & Document Statuses
  draft: { ar: "مسودة", en: "Draft" },
  validated: { ar: "تم التحقق", en: "Validated" },
  pending: { ar: "قيد الاعتماد", en: "Pending" },
  submitted: { ar: "قيد الاعتماد", en: "Submitted" },
  requested: { ar: "مطلوب", en: "Requested" },
  matched: { ar: "مطابق", en: "Matched" },
  exception: { ar: "استثناء للمراجعة", en: "Exception" },
  inspected: { ar: "تم الفحص", en: "Inspected" },
  partially_accepted: { ar: "مقبول جزئياً", en: "Partially Accepted" },
  accepted: { ar: "مقبول", en: "Accepted" },
  approved: { ar: "معتمد", en: "Approved" },
  rejected: { ar: "مرفوض", en: "Rejected" },
  posted: { ar: "مرحّل", en: "Posted" },
  partially_paid: { ar: "مدفوع جزئياً", en: "Partially Paid" },
  paid: { ar: "مدفوع بالكامل", en: "Paid" },
  reimbursed: { ar: "تم سداده وتعويضه", en: "Reimbursed" },
  disputed: { ar: "محل اعتراض", en: "Disputed" },
  void: { ar: "ملغى", en: "Void" },
  voided: { ar: "ملغى", en: "Voided" },
  reversed: { ar: "معكوس", en: "Reversed" },
  reversal: { ar: "قيد عكسي", en: "Reversal" },
  dispatched: { ar: "تم الشحن", en: "Dispatched" },
  partially_received: { ar: "مستلم جزئياً", en: "Partially Received" },
  received: { ar: "مستلم بالكامل", en: "Received" },
  recount_required: { ar: "يتطلب إعادة عد", en: "Recount Required" },
  reviewed: { ar: "تمت المراجعة", en: "Reviewed" },
  calculated: { ar: "تم الاحتساب", en: "Calculated" },
  preview: { ar: "معاينة", en: "Preview" },
  proposed: { ar: "مقترح", en: "Proposed" },
  capitalized: { ar: "مرسمل", en: "Capitalized" },
  disposed: { ar: "مستبعد", en: "Disposed" },
  open: { ar: "مفتوحة", en: "Open" },
  reopened: { ar: "أعيد فتحها", en: "Reopened" },
  closing: { ar: "قيد الإغلاق", en: "Closing" },
  closed: { ar: "مغلقة", en: "Closed" },
  locked: { ar: "مقفلة نهائياً", en: "Locked" },
  active: { ar: "نشط", en: "Active" },
  on_hold: { ar: "موقوف مؤقتاً", en: "On Hold" },
  inactive: { ar: "غير نشط", en: "Inactive" },
  cancelled: { ar: "ملغى", en: "Cancelled" },
  reconciled: { ar: "مطابق", en: "Reconciled" },
  unreconciled_fail_closed: { ar: "غير مطابق — إيقاف آمن", en: "Unreconciled (Fail-Closed)" },
  // Notification Categories & Severities
  batch_expiring: { ar: "قرب انتهاء صلاحية دفعة", en: "Batch Expiring" },
  batch_expired: { ar: "دفعة منتهية الصلاحية", en: "Batch Expired" },
  stock_low: { ar: "نقص مخزون", en: "Low Stock" },
  stock_out: { ar: "نفاد مخزون", en: "Out of Stock" },
  approval_pending: { ar: "طلب اعتماد معلّق", en: "Pending Approval" },
  invoice_overdue: { ar: "فاتورة متأخرة السداد", en: "Invoice Overdue" },
  payment_due: { ar: "استحقاق سداد", en: "Payment Due" },
  period_close_reminder: { ar: "تذكير إغلاق الفترة", en: "Period Close Reminder" },
  reconciliation_variance: { ar: "فرق في المطابقة المالية", en: "Reconciliation Variance" },
  security_alert: { ar: "تنبيه أمني", en: "Security Alert" },
  invitation_received: { ar: "دعوة انضمام جديدة", en: "Invitation Received" },
  system_notice: { ar: "إشعار تشغيلي", en: "System Notice" },
  critical: { ar: "حرج", en: "Critical" },
  warning: { ar: "تحذير", en: "Warning" },
  info: { ar: "معلومة", en: "Info" },
  // Fixed Asset Sources
  manual_cash: { ar: "شراء نقدي مباشر", en: "Direct Cash Purchase" },
  manual_bank: { ar: "شراء بنكي مباشر", en: "Direct Bank Purchase" },
  supplier_invoice_line: { ar: "سطر فاتورة مورد", en: "Supplier Invoice Line" },
  cip: { ar: "مشروع تحت التنفيذ", en: "Construction in Progress" },
  opening: { ar: "رصيد افتتاحي", en: "Opening Balance" },
  // FX Revaluation Policies
  manual_or_explicit: { ar: "عكس يدوي أو صريح", en: "Manual / Explicit Reversal" },
  next_period_auto_reverse: { ar: "عكس تلقائي في الفترة التالية", en: "Auto-Reverse Next Period" },
  // Expense Payment Sources
  payable: { ar: "آجل (ذمم دائنة / للتعويض)", en: "Payable (Reimburse Later)" },
  cash: { ar: "نقداً (الصندوق)", en: "Cash" },
  bank: { ar: "تحويل بنكي", en: "Bank" },
  // Bank Adjustment Types
  bank_fee: { ar: "رسوم ومصاريف بنكية", en: "Bank Fee" },
  interest_income: { ar: "فوائد دائنة", en: "Interest Income" },
  other_bank_charge: { ar: "مصروفات بنكية أخرى", en: "Other Bank Charge" },
  // Subledger Codes
  ar: { ar: "الذمم المدينة", en: "Accounts Receivable" },
  ap: { ar: "الذمم الدائنة", en: "Accounts Payable" },
  inventory: { ar: "المخزون", en: "Inventory" },
  fixed_assets: { ar: "الأصول الثابتة", en: "Fixed Assets" },
  // Account Classes
  asset: { ar: "أصول", en: "Asset" },
  liability: { ar: "التزامات", en: "Liability" },
  equity: { ar: "حقوق ملكية", en: "Equity" },
  revenue: { ar: "إيرادات", en: "Revenue" },
  expense: { ar: "مصروفات", en: "Expense" },
  fx_position: { ar: "مركز عملات أجنبية", en: "FX Position" },
  // Common Audit Actions
  "journal_entry.post": { ar: "ترحيل قيد يومية", en: "Post Journal Entry" },
  "journal_entry.reverse": { ar: "عكس قيد يومية", en: "Reverse Journal Entry" },
  "sales_invoice.post": { ar: "ترحيل فاتورة مبيعات", en: "Post Sales Invoice" },
  "supplier_invoice.post": { ar: "ترحيل فاتورة مورد", en: "Post Supplier Invoice" },
  "fiscal_period.create": { ar: "إنشاء فترة مالية", en: "Create Fiscal Period" },
  "fiscal_period.close": { ar: "إغلاق فترة مالية", en: "Close Fiscal Period" },
  "fiscal_period.annual_close": { ar: "إقفال سنوي", en: "Annual Close" },
  "fiscal_period.reopen": { ar: "إعادة فتح فترة مالية", en: "Reopen Fiscal Period" },
  "fiscal_period.lock": { ar: "قفل نهائي لفترة مالية", en: "Lock Fiscal Period" },
  "export.csv": { ar: "تصدير ملف CSV", en: "Export CSV" },
  "export.pdf": { ar: "تصدير PDF", en: "Export PDF" },
  "fixed_asset.create": { ar: "تسجيل أصل ثابت", en: "Create Fixed Asset" },
  "fixed_asset.capitalize": { ar: "رسملة أصل ثابت", en: "Capitalize Fixed Asset" },
  "fixed_asset.dispose": { ar: "استبعاد أصل ثابت", en: "Dispose Fixed Asset" },
  "depreciation.post": { ar: "ترحيل إهلاك", en: "Post Depreciation" },
  "expense_claim.approve": { ar: "اعتماد مطالبة مصروف", en: "Approve Expense Claim" },
  "expense_claim.reimburse": { ar: "سداد وتعويض مصروف", en: "Reimburse Expense Claim" },
  "bank_reconciliation.close": { ar: "إغلاق تسوية بنكية", en: "Close Bank Reconciliation" },
  "bank_reconciliation.import": { ar: "استيراد كشف بنكي", en: "Import Bank Statement" },
};

/**
 * Formats an internal domain code (e.g. BATCH_EXPIRING, posted, fiscal_period.lock)
 * into a localized human-readable label. Never leaks raw SNAKE_CASE codes to users.
 */
export function formatDomainCodeLabel(
  code: string | null | undefined,
  locale: LocaleCode
): string {
  if (!code || !code.trim()) {
    return locale === "ar" ? "غير محدد" : "Unspecified";
  }
  const raw = code.trim();
  const dotted = raw.toLowerCase().replace(/[\s-]+/g, "_");
  const exact = DOMAIN_CODE_LABELS[raw.toLowerCase()] ?? DOMAIN_CODE_LABELS[dotted];
  if (exact) {
    return locale === "ar" ? exact.ar : exact.en;
  }

  // Safe humanized fallback for unknown codes — strips underscores/dots so raw SNAKE_CASE never leaks.
  if (locale === "ar") {
    return "حالة أو عملية مسجّلة";
  }
  return raw
    .replace(/[._-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : ""))
    .join(" ");
}
