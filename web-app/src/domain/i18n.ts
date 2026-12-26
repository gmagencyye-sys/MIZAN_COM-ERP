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
  readonly m37Title: string;
  readonly m37Subtitle: string;
  readonly m37Search: string;
  readonly m37IncludeInactive: string;
  readonly m37Create: string;
  readonly m37Edit: string;
  readonly m37Code: string;
  readonly m37Name: string;
  readonly m37JobTitle: string;
  readonly m37Department: string;
  readonly m37CostCenter: string;
  readonly m37NoCostCenter: string;
  readonly m37BaseSalary: string;
  readonly m37Allowances: string;
  readonly m37Deductions: string;
  readonly m37HireDate: string;
  readonly m37Status: string;
  readonly m38Title: string;
  readonly m38Subtitle: string;
  readonly m38Create: string;
  readonly m38Edit: string;
  readonly m38RunCode: string;
  readonly m38Period: string;
  readonly m38ChoosePeriod: string;
  readonly m38ChooseCurrency: string;
  readonly m38ChooseAccount: string;
  readonly m38SalaryAccount: string;
  readonly m38PayableAccount: string;
  readonly m38DeductionsAccount: string;
  readonly m38Employees: string;
  readonly m38NoEmployees: string;
  readonly m38Runs: string;
  readonly m38SelectRun: string;
  readonly m38Gross: string;
  readonly m38Deductions: string;
  readonly m38Net: string;
  readonly m38Paid: string;
  readonly m38Remaining: string;
  readonly m38Source: string;
  readonly m38CashAccount: string;
  readonly m38BankAccount: string;
  readonly m38PaymentMethod: string;
  readonly m38ExternalReference: string;
  readonly m38Allocations: string;
  readonly m38Disburse: string;
  readonly m38AllocationRequired: string;
  readonly m38Saved: string;
  readonly m38Created: string;
  readonly m38ActionSuccess: string;
  readonly m38Disbursed: string;
  readonly actionSave: string;
  readonly actionCancel: string;
  readonly actionEdit: string;
  readonly cash: string;
  readonly bank: string;
  readonly m37BaseSalaryRequired: string;
  readonly m37CompensationInvalid: string;
  readonly m37CompensationPermission: string;
  readonly m37Saved: string;
  readonly m37StatusUpdated: string;
  readonly m37EmployeesLoadFailed: string;
  readonly m37EmployeeUpdateFailed: string;
  readonly m37EmployeeCreateFailed: string;
  readonly m37StatusChangeFailed: string;
  readonly m37SaveFailed: string;
  readonly m37StatusFailed: string;
  readonly m38RunListLoadFailed: string;
  readonly m38EmployeeListLoadFailed: string;
  readonly m38RunDetailLoadFailed: string;
  readonly m38DraftUpdateFailed: string;
  readonly m38RunCreateFailed: string;
  readonly m38TransitionFailed: string;
  readonly m38DisburseFailed: string;
  readonly m38ReadPermissionRequired: string;
  readonly reasonOffline: string;
  readonly reasonNoEntity: string;
  readonly reasonBusy: string;
  readonly reasonNoDataToExport: string;
  readonly reasonMissingSelection: string;
  readonly m39Title: string;
  readonly m39Subtitle: string;
  readonly m39AssetsTab: string;
  readonly m39ContractsTab: string;
  readonly m39CreateAsset: string;
  readonly m39AssetCode: string;
  readonly m39AssetName: string;
  readonly m39AssetCategory: string;
  readonly m39StandardRate: string;
  readonly m39Location: string;
  readonly m39Profitability: string;
  readonly m39CreateContract: string;
  readonly m39ContractNumber: string;
  readonly m39LeaseType: string;
  readonly m39BillingFrequency: string;
  readonly m39StartDate: string;
  readonly m39EndDate: string;
  readonly m39FirstDueDate: string;
  readonly m39InstallmentCount: string;
  readonly m39PeriodicRent: string;
  readonly m39SecurityDeposit: string;
  readonly m39DownPayment: string;
  readonly m39BalloonPayment: string;
  readonly m39GuarantorName: string;
  readonly m39GuarantorPhone: string;
  readonly m39Tenant: string;
  readonly m39ReceivableAccount: string;
  readonly m39RevenueAccount: string;
  readonly m39DepositLiabilityAccount: string;
  readonly m39ForfeitureIncomeAccount: string;
  readonly m39Activate: string;
  readonly m39Close: string;
  readonly m39Terminate: string;
  readonly m39DepositCollect: string;
  readonly m39DepositSettle: string;
  readonly m39RefundAmount: string;
  readonly m39ForfeitAmount: string;
  readonly m39Installments: string;
  readonly m39Accrue: string;
  readonly m39Collect: string;
  readonly m39Waive: string;
  readonly m39OverdueOnly: string;
  readonly m39ExpiringDays: string;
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
  m37Title: "الموظفون وشؤون العاملين (M37)",
  m37Subtitle: "إدارة بيانات الموظفين وحالاتهم وربطهم بمراكز التكلفة.",
  m37Search: "ابحث برقم الموظف أو الاسم أو الوظيفة",
  m37IncludeInactive: "إظهار غير النشطين",
  m37Create: "إنشاء موظف",
  m37Edit: "تعديل بيانات الموظف",
  m37Code: "رقم الموظف",
  m37Name: "اسم الموظف",
  m37JobTitle: "المسمى الوظيفي",
  m37Department: "الإدارة / القسم",
  m37CostCenter: "مركز التكلفة",
  m37NoCostCenter: "دون مركز تكلفة",
  m37BaseSalary: "الراتب الأساسي (وحدات صغرى)",
  m37Allowances: "البدلات (وحدات صغرى)",
  m37Deductions: "الاستقطاعات (وحدات صغرى)",
  m37HireDate: "تاريخ التعيين",
  m37Status: "الحالة",
  m38Title: "مسيرات الرواتب والصرف (M38)",
  m38Subtitle: "إنشاء المسير واعتماده وترحيله وصرفه عبر M28 مع متابعة الرصيد المتبقي.",
  m38Create: "إنشاء مسير رواتب",
  m38Edit: "تعديل مسودة المسير",
  m38RunCode: "رمز المسير",
  m38Period: "الفترة المالية",
  m38ChoosePeriod: "اختر فترة مالية مفتوحة",
  m38ChooseCurrency: "اختر عملة المنشأة",
  m38ChooseAccount: "اختر الحساب",
  m38SalaryAccount: "حساب مصروف الرواتب",
  m38PayableAccount: "حساب مستحقات الرواتب",
  m38DeductionsAccount: "حساب مستحقات الاستقطاعات",
  m38Employees: "الموظفون النشطون",
  m38NoEmployees: "لا يوجد موظفون نشطون بهذه العملة",
  m38Runs: "المسيرات",
  m38SelectRun: "اختر مسيراً لعرض التفاصيل",
  m38Gross: "الإجمالي قبل الاستقطاعات",
  m38Deductions: "الاستقطاعات",
  m38Net: "صافي الرواتب",
  m38Paid: "المدفوع",
  m38Remaining: "المتبقي",
  m38Source: "مصدر الدفع",
  m38CashAccount: "حساب الصندوق",
  m38BankAccount: "الحساب البنكي",
  m38PaymentMethod: "طريقة الدفع",
  m38ExternalReference: "مرجع خارجي (اختياري)",
  m38Allocations: "تخصيصات الصرف لكل سطر",
  m38Disburse: "تنفيذ الصرف",
  m38AllocationRequired: "أدخل تخصيصاً موجباً لسطر واحد على الأقل.",
  m38Saved: "تم حفظ مسودة المسير.",
  m38Created: "تم إنشاء مسودة المسير.",
  m38ActionSuccess: "تم تنفيذ العملية وإعادة تحميل بيانات المسير.",
  m38Disbursed: "تم تسجيل الصرف وإعادة تحميل الرصيد.",
  actionSave: "حفظ",
  actionCancel: "إلغاء",
  actionEdit: "تعديل",
  cash: "نقدي",
  bank: "بنكي",
  m37BaseSalaryRequired: "الراتب الأساسي مطلوب كسلسلة وحدات صغرى صحيحة.",
  m37CompensationInvalid: "أدخل مبالغ التعويض كسلاسل أعداد صحيحة غير سالبة.",
  m37CompensationPermission: "يتطلب إنشاء الموظف صلاحية الاطلاع على بيانات التعويض.",
  m37Saved: "تم حفظ بيانات الموظف.",
  m37StatusUpdated: "تم تحديث حالة الموظف.",
  m37EmployeesLoadFailed: "تعذر تحميل قائمة الموظفين.",
  m37EmployeeUpdateFailed: "تعذر تحديث بيانات الموظف.",
  m37EmployeeCreateFailed: "تعذر إنشاء الموظف.",
  m37StatusChangeFailed: "تعذر تغيير حالة الموظف.",
  m37SaveFailed: "تعذر حفظ بيانات الموظف.",
  m37StatusFailed: "تعذر تحديث حالة الموظف.",
  m38RunListLoadFailed: "تعذر تحميل مسيرات الرواتب.",
  m38EmployeeListLoadFailed: "تعذر تحميل قائمة الموظفين النشطين.",
  m38RunDetailLoadFailed: "تعذر تحميل تفاصيل مسير الرواتب.",
  m38DraftUpdateFailed: "تعذر تحديث مسودة المسير.",
  m38RunCreateFailed: "تعذر إنشاء مسير الرواتب.",
  m38TransitionFailed: "تعذر تنفيذ انتقال حالة المسير.",
  m38DisburseFailed: "تعذر صرف مستحقات الرواتب عبر M28.",
  m38ReadPermissionRequired: "يلزم توفر صلاحيتي journal_entry.read وreport.cost_margin.read.",
  reasonOffline: "يتطلب اتصالاً نشطاً بالإنترنت لتنفيذ هذا الإجراء.",
  reasonNoEntity: "يلزم اختيار منشأة محاسبية نشطة أولاً.",
  reasonBusy: "توجد عملية قيد التنفيذ حالياً — انتظر اكتمالها.",
  reasonNoDataToExport: "لا توجد بيانات محمّلة حالياً للتصدير.",
  reasonMissingSelection: "أكمل الحقول والاختيارات المطلوبة لتفعيل الزر.",
  m39Title: "الإيجارات وعقود الأصول (M39)",
  m39Subtitle: "إدارة الأصول المؤجرة وعقود الإيجار والتأمين المسترد وتحصيل الأقساط عبر M28.",
  m39AssetsTab: "الأصول المؤجَّرة",
  m39ContractsTab: "عقود الإيجار",
  m39CreateAsset: "تسجيل أصل للإيجار",
  m39AssetCode: "رمز الأصل",
  m39AssetName: "اسم الأصل",
  m39AssetCategory: "فئة الأصل",
  m39StandardRate: "الإيجار القياسي (وحدات صغرى)",
  m39Location: "الموقع",
  m39Profitability: "ملخص ربحية الأصل",
  m39CreateContract: "إنشاء عقد إيجار",
  m39ContractNumber: "رقم العقد",
  m39LeaseType: "نوع الإيجار",
  m39BillingFrequency: "دورية الأقساط",
  m39StartDate: "تاريخ البداية",
  m39EndDate: "تاريخ الانتهاء",
  m39FirstDueDate: "أول تاريخ استحقاق",
  m39InstallmentCount: "عدد الأقساط",
  m39PeriodicRent: "قيمة القسط الدوري (وحدات صغرى)",
  m39SecurityDeposit: "التأمين المسترد (وحدات صغرى)",
  m39DownPayment: "الدفعة المقدمة (وحدات صغرى)",
  m39BalloonPayment: "الدفعة الأخيرة/البالون (وحدات صغرى)",
  m39GuarantorName: "اسم الضامن",
  m39GuarantorPhone: "هاتف الضامن",
  m39Tenant: "المستأجر",
  m39ReceivableAccount: "حساب ذمم الإيجارات",
  m39RevenueAccount: "حساب إيراد الإيجارات",
  m39DepositLiabilityAccount: "حساب التزام التأمينات المستردة",
  m39ForfeitureIncomeAccount: "حساب إيراد مصادرة التأمين",
  m39Activate: "تفعيل العقد وتوليد الأقساط",
  m39Close: "إغلاق العقد",
  m39Terminate: "إنهاء العقد",
  m39DepositCollect: "استلام التأمين المسترد (M28)",
  m39DepositSettle: "رد / مصادرة التأمين المسترد",
  m39RefundAmount: "مبلغ الرد (وحدات صغرى)",
  m39ForfeitAmount: "مبلغ المصادرة (وحدات صغرى)",
  m39Installments: "جدول الأقساط",
  m39Accrue: "استحقاق محاسبي",
  m39Collect: "تحصيل عبر M28",
  m39Waive: "إعفاء",
  m39OverdueOnly: "المتأخرة فقط",
  m39ExpiringDays: "تنتهي خلال (أيام)",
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
  m37Title: "Employees & HR Directory (M37)",
  m37Subtitle: "Manage employee records, lifecycle status and cost-center assignment.",
  m37Search: "Search employee code, name or job title",
  m37IncludeInactive: "Include inactive",
  m37Create: "Create employee",
  m37Edit: "Edit employee",
  m37Code: "Employee code",
  m37Name: "Employee name",
  m37JobTitle: "Job title",
  m37Department: "Department",
  m37CostCenter: "Cost center",
  m37NoCostCenter: "No cost center",
  m37BaseSalary: "Base salary (minor units)",
  m37Allowances: "Allowances (minor units)",
  m37Deductions: "Deductions (minor units)",
  m37HireDate: "Hire date",
  m37Status: "Status",
  m38Title: "Payroll Runs & Disbursement (M38)",
  m38Subtitle: "Create, approve and post payroll runs, then disburse through M28 with remaining balances.",
  m38Create: "Create payroll run",
  m38Edit: "Edit payroll draft",
  m38RunCode: "Run code",
  m38Period: "Fiscal period",
  m38ChoosePeriod: "Choose an open fiscal period",
  m38ChooseCurrency: "Choose an entity currency",
  m38ChooseAccount: "Choose an account",
  m38SalaryAccount: "Salary expense account",
  m38PayableAccount: "Payroll payable account",
  m38DeductionsAccount: "Deductions payable account",
  m38Employees: "Active employees",
  m38NoEmployees: "No active employees in this currency",
  m38Runs: "Payroll runs",
  m38SelectRun: "Select a run to view details",
  m38Gross: "Gross total",
  m38Deductions: "Deductions",
  m38Net: "Net payroll",
  m38Paid: "Paid",
  m38Remaining: "Remaining",
  m38Source: "Payment source",
  m38CashAccount: "Cash account",
  m38BankAccount: "Bank account",
  m38PaymentMethod: "Payment method",
  m38ExternalReference: "External reference (optional)",
  m38Allocations: "Per-line disbursement allocations",
  m38Disburse: "Disburse",
  m38AllocationRequired: "Enter a positive allocation for at least one line.",
  m38Saved: "Payroll draft saved.",
  m38Created: "Payroll draft created.",
  m38ActionSuccess: "Operation succeeded and payroll data was reloaded.",
  m38Disbursed: "Disbursement recorded and balances reloaded.",
  actionSave: "Save",
  actionCancel: "Cancel",
  actionEdit: "Edit",
  cash: "Cash",
  bank: "Bank",
  m37BaseSalaryRequired: "Base salary is required as an integer minor-unit string.",
  m37CompensationInvalid: "Enter compensation amounts as non-negative integer minor-unit strings.",
  m37CompensationPermission: "Employee creation requires permission to enter compensation details.",
  m37Saved: "Employee saved.",
  m37StatusUpdated: "Employee status updated.",
  m37EmployeesLoadFailed: "Could not load the employee directory.",
  m37EmployeeUpdateFailed: "Could not update the employee.",
  m37EmployeeCreateFailed: "Could not create the employee.",
  m37StatusChangeFailed: "Could not change employee status.",
  m37SaveFailed: "Could not save the employee.",
  m37StatusFailed: "Could not update employee status.",
  m38RunListLoadFailed: "Could not load payroll runs.",
  m38EmployeeListLoadFailed: "Could not load active employees.",
  m38RunDetailLoadFailed: "Could not load payroll run details.",
  m38DraftUpdateFailed: "Could not update the payroll draft.",
  m38RunCreateFailed: "Could not create the payroll run.",
  m38TransitionFailed: "Could not perform the payroll status transition.",
  m38DisburseFailed: "Could not disburse payroll through M28.",
  m38ReadPermissionRequired: "Both journal_entry.read and report.cost_margin.read permissions are required.",
  reasonOffline: "An active internet connection is required for this action.",
  reasonNoEntity: "Select an active accounting entity first.",
  reasonBusy: "An operation is currently in progress — please wait.",
  reasonNoDataToExport: "No loaded records available to export.",
  reasonMissingSelection: "Complete required fields or selections to enable this action.",
  m39Title: "Rental Leases & Assets (M39)",
  m39Subtitle: "Manage rentable assets, lease contracts, security deposits, and M28 installment collections.",
  m39AssetsTab: "Rental Assets",
  m39ContractsTab: "Lease Contracts",
  m39CreateAsset: "Create rental asset",
  m39AssetCode: "Asset code",
  m39AssetName: "Asset name",
  m39AssetCategory: "Asset category",
  m39StandardRate: "Standard rate (minor units)",
  m39Location: "Location",
  m39Profitability: "Asset profitability summary",
  m39CreateContract: "Create lease contract",
  m39ContractNumber: "Contract number",
  m39LeaseType: "Lease type",
  m39BillingFrequency: "Billing frequency",
  m39StartDate: "Start date",
  m39EndDate: "End date",
  m39FirstDueDate: "First due date",
  m39InstallmentCount: "Installment count",
  m39PeriodicRent: "Periodic rent (minor units)",
  m39SecurityDeposit: "Security deposit (minor units)",
  m39DownPayment: "Down payment (minor units)",
  m39BalloonPayment: "Balloon payment (minor units)",
  m39GuarantorName: "Guarantor name",
  m39GuarantorPhone: "Guarantor phone",
  m39Tenant: "Tenant",
  m39ReceivableAccount: "Rental receivable account",
  m39RevenueAccount: "Rental revenue account",
  m39DepositLiabilityAccount: "Security deposit liability account",
  m39ForfeitureIncomeAccount: "Deposit forfeiture income account",
  m39Activate: "Activate & generate schedule",
  m39Close: "Close contract",
  m39Terminate: "Terminate contract",
  m39DepositCollect: "Collect security deposit (M28)",
  m39DepositSettle: "Refund / forfeit deposit",
  m39RefundAmount: "Refund amount (minor units)",
  m39ForfeitAmount: "Forfeit amount (minor units)",
  m39Installments: "Installment schedule",
  m39Accrue: "Accrue",
  m39Collect: "Collect via M28",
  m39Waive: "Waive",
  m39OverdueOnly: "Overdue only",
  m39ExpiringDays: "Expiring within (days)",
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
  on_leave: { ar: "في إجازة", en: "On Leave" },
  suspended: { ar: "موقوف", en: "Suspended" },
  terminated: { ar: "منتهية الخدمة", en: "Terminated" },
  unpaid: { ar: "غير مدفوع", en: "Unpaid" },
  bank_transfer: { ar: "تحويل بنكي", en: "Bank Transfer" },
  cheque: { ar: "شيك", en: "Cheque" },
  card: { ar: "بطاقة", en: "Card" },
  other: { ar: "أخرى", en: "Other" },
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
  operating: { ar: "تأجير تشغيلي", en: "Operating Lease" },
  lease_to_own: { ar: "إيجار منتهٍ بالتمليك", en: "Lease-to-Own" },
  monthly: { ar: "شهري", en: "Monthly" },
  quarterly: { ar: "ربع سنوي", en: "Quarterly" },
  semiannual: { ar: "نصف سنوي", en: "Semiannual" },
  annual: { ar: "سنوي", en: "Annual" },
  custom: { ar: "مخصص", en: "Custom Schedule" },
  available: { ar: "متاح", en: "Available" },
  leased: { ar: "مؤجَّر", en: "Leased" },
  maintenance: { ar: "صيانة", en: "Maintenance" },
  retired: { ar: "متقاعد", en: "Retired" },
  due: { ar: "مستحق", en: "Due" },
  partial: { ar: "محصَّل جزئياً", en: "Partial" },
  waived: { ar: "معفى", en: "Waived" },
  collect: { ar: "استلام تأمين", en: "Deposit Collect" },
  refund: { ar: "رد تأمين", en: "Deposit Refund" },
  forfeit: { ar: "مصادرة تأمين", en: "Deposit Forfeit" },
  planned: { ar: "مخطط", en: "Planned" },
  completed: { ar: "مكتمل", en: "Completed" },
  time_and_materials: { ar: "الوقت والمواد", en: "Time & Materials" },
  fixed_fee: { ar: "رسوم ثابتة", en: "Fixed Fee" },
  internal: { ar: "داخلي", en: "Internal" },
  "project.created": { ar: "إنشاء مشروع", en: "Project Created" },
  "project.updated": { ar: "تحديث مشروع", en: "Project Updated" },
  "project.active": { ar: "تفعيل مشروع", en: "Project Activated" },
  "project.on_hold": { ar: "إيقاف مشروع مؤقتاً", en: "Project Put On Hold" },
  "project.completed": { ar: "إكمال مشروع", en: "Project Completed" },
  "project.cancelled": { ar: "إلغاء مشروع", en: "Project Cancelled" },
  "time_entry.created": { ar: "تسجيل ساعات عمل", en: "Time Entry Logged" },
  "time_entry.updated": { ar: "تحديث ساعات عمل", en: "Time Entry Updated" },
  "time_entry.submitted": { ar: "تقديم ساعات عمل", en: "Time Entry Submitted" },
  "time_entry.approved": { ar: "اعتماد ساعات عمل", en: "Time Entry Approved" },
  "time_entry.rejected": { ar: "رفض ساعات عمل", en: "Time Entry Rejected" },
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
