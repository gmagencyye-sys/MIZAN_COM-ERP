# MIZANCOM ERP360 — Living Spec & Module Parity Reference

> **وثيقة مرجعية حيّة مضغوطة** مبنية على الواقع الحي في `/app/applet` وعلى لقطة الحقيقة الخارجية `docs/EXTERNAL_TRUTH_SNAPSHOT.json` (آخر خط أساس أخضر: **Run 122** `51417876904` على `c740e6a024375feff748f1fbb73712d56206ed93`: `10/10 SUCCESS` | آخر تشغيل مرصود: **Run 124** `51457514692` على `3a48e5a33df89e8fc9522dc9b4144549486a482a`: `7/10 FAILURE, 0 P0` | `Room v8` MATCH) + الإصلاح الجراحي **`Run 125`** (`LOCAL_VERIFIED_PENDING_SYNC`).

---

## 1. الهوية والنطاق والمسارات النشطة
- **المنتج:** `MIZANCOM ERP360` — نظام ERP تجاري موحّد بعميلَين أصليَين (`Dual-Native`) فوق خلفية موحدة.
- **المستودع / الفرع النشط:** `gmagencyye-sys/MIZAN_COM-ERP` / `main`.
- **المسارات النشطة حصراً:** `app/` (Android Native)، `web-app/` (Web PWA)، `backend-core/` (REST API + PostgreSQL)، `e2e/` (Playwright)، `.github/workflows/` (CI).
- **مسارات أرشيفية مستبعدة من القراءة/التعديل الروتيني:** `aistudio-web/`، `public/assets/aistudio/`، `.aistudio/`، `src/assets/images/`، `web-app/dev-dist/` (موثقة كمرشحات تنظيف في `docs/CLEANUP_CANDIDATES.md`).

---

## 2. هرمية السلطة (`Normative Authority` vs `Empirical Evidence`)
1. **قرار المالك الصريح** في المهمة الحالية (عند فتح قفل افتراضي ضمن نطاق محدد).
2. **الدستور المعماري المجمّد (`Normative`):** `docs/v2_migration/ADR_023_DUAL_NATIVE_UNIFIED_ARCHITECTURE.md` وملاحق الأقفال (`CON-01..15`).
3. **العقود البرمجية الحية (`Contract`):** `backend-core/src/security/permissions.ts` (`187`)، `backend-core/openapi/mizan-v2.openapi.json` (`3.1.0`, `191/245`)، `backend-core/src/db/migrations/0001..0023*.sql`، `web-app/src/domain/modulesCatalog.ts` (`33`)، `app/schemas/.../8.json`.
4. **الحقيقة الإمبيريقية الخارجية (`Empirical`):** `docs/EXTERNAL_TRUTH_SNAPSHOT.json` — المرجع المعتمد لنتائج CI (`Run 120 / Run 122 / Run 123 / Run 124`) و`Neon Staging` و`Railway Staging` (`Run 82`).
5. **سجل التنفيذ (`Append-Only`):** `MIZAN_EXECUTION_PROGRESS.md` (أثر تاريخي لا يتقدم على اللقطة الخارجية أو الشيفرة الحية).
6. **مستندات قديمة تحتاج توحيداً لاحقاً (لا يُعتمد عليها كأرقام حية):** `README.md`، `metadata.json`، `v1.0.1/v1.0.2` (لا تُنسخ شاراتها التاريخية كدليل حالي).

---

## 3. خلاصة الثوابت المعمارية (`ADR-023`)
المرجع الكامل: `docs/v2_migration/ADR_023_DUAL_NATIVE_UNIFIED_ARCHITECTURE.md` (لا يُنسخ حرفياً هنا منعاً للازدواجية):
- **Android Native:** `Kotlin + Jetpack Compose + Material 3 + Room v8` (فصل صارم بين `CLOUD` بلا كتابة مالية في `Room`، و`STANDALONE_LOCAL` بلا مزامنة أو مسح محلي).
- **Web Native:** `React + TypeScript + Vite + PWA` بوضع **Online-Only** مالياً (`CON-02` — `/api/*` `NetworkOnly`، بلا دفتر محلي).
- **Unified Backend:** `Node.js (node:http) + TypeScript + Hono + REST /api/v1 + Zod + OpenAPI 3.1 + Drizzle + PostgreSQL`.
- **Identity:** `Firebase Auth` للهوية فقط (تحقق خادمي + `checkRevoked` + رفض Anonymous + `email_verified` للدعوات).
- **ممنوعات دائمة:** `WebView`، منطق ترحيل مزدوج بالعملاء، `Flutter` / `Cloudflare Workers` / `Better Auth`، الكتابة المالية في `Firestore` (`CON-10`)، الترحيل الآلي بالذكاء الاصطناعي (`CON-07`)، إنشاء `AGENTS.md`/`GEMINI.md`.

---

## 3ب. نظام الهوية والتصميم الموحّد (`C3-Brand + C3-UI` — Red & Gold Enterprise)
- **الاسم الرسمي الوحيد الظاهر للمستخدم:** **`MIZANCOM ERP360`** (بالعربية والإنجليزية عبر الويب وأندرويد وPWA والتصديرات وOpenAPI، مع حظر أسماء المنتج القديمة في الواجهات والحفاظ على المعرّفات التقنية ومصطلح `ميزان المراجعة` / `الميزانية` المحاسبي).
- **مفهوم الشعار (`Meridian Orbit`):** حرف `M` هندسي متوازن + خط اتزان أفقي + مدار 360° متقطع + نقطة محور ذهبية؛ موثق في `docs/brand/brand-tokens.json` و`docs/brand/MIZANCOM_ERP360_BRAND_GUIDELINES.md`.
- **لوحة الألوان المعتمدة (WCAG 2.2 AA المحققة):**
  - **الوضع النهاري (`Light`):** Primary `Imperial Burgundy` `#881C2D` (تباين `9.33:1` على الأبيض) / Hover `#6B1221` / Container `#FCEBEF`؛ Secondary `Sovereign Gold` `#F2C14E` (ونص ذهبي `#8A5E00` بتباين `5.70:1`)؛ خلفية `#F7F5F2`، سطح `#FFFFFF`، نص `#1D2430` / `#525C6A`.
  - **الوضع الليلي (`Dark`):** Primary `#F06478` (`5.18:1` على السطح `#1A222E`) / Container `#5A1220`؛ خلفية `#11161E`، سطح `#1A222E`، ذهبي `#F2C14E` (`9.54:1` على السطح)، نص `#F4F3F1` / `#B4BCC8`.
- **الخطوط والتنفيذ المتناسق:** `Plus Jakarta Sans` + `IBM Plex Sans Arabic` + `IBM Plex Mono` (`tabular-nums`, `dir="ltr"`)، إطارات مسطحة `1px hairline`، حد لمس `44px` للويب و`48dp` لأندرويد، أصول SVG/PNG/OG للويب، أيقونات Android Adaptive Vector (`mipmap-anydpi-v26` + `mdpi..xxxhdpi`)، وتوحيد ألوان تصديرات `PDF / PNG / XLSX`.

---

## 3ج. تحصينات الأمان والتزامن وقيود المعدل (`C3-B`)
- **قائمة السماح الإيجابية لقواعد البيانات:** فرض `test-db-allowlist.ts` في جميع اختبارات PG لمنع أي استدعاء لقواعد خارجية أو غير معزولة خارج بيئة CI المحلية (`isolated-db.ts`).
- **حصر التزامن على الدفعات المنتهية (`OD-FEFO-01` Concurrency Lock):** إثبات اختباري في `batch-b0-fefo-inventory-integrity.test.ts` بقفل صفوف الدفعات والمخزون (`FOR UPDATE`) لمنع أي تداخل أو تسريب عند استدعاءات الصرف المتزامنة.
- **إغلاق `CON-13` الشامل عبر العملاء:** إزالة جميع القيم الافتراضية الصامتة (`.default(2)` و`.default(0)`) لـ `unit_scale` و`tax_rate_bps` في Zod schemas، وفرض اختيار المستخدم الحتمي في Web UI وAndroid ViewModel/Screen، مع تحقيق وضع الإخفاق الصارم `Fail-Closed` إذا غابت هذه القيم.
- **محدد المعدل بالذاكرة وتوافق OpenAPI:** وسيط خادمي بالذاكرة (`rate-limiter.ts`) يعتمد على الـ IP مع دعم `trustProxy`؛ يحد المسارات الحساسة بـ 60 طلب/دقيقة للمصادقة والتأسيس والذكاء الاصطناعي وبـ 300 طلب/دقيقة للمزامنة، مع ترويسات `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` ورسائل خطأ `429 Too Many Requests`.
- **أهداف اللمس للمحمول `≥ 44px` وحزمة CI `10/10`:** توسيع مهلة حارس أندرويد إلى 30 دقيقة وإضافة وظيفة `mobile-viewport-e2e` (مع فحص التبديل بين الوضعين الفاتح والداكن) ليصبح CI يختبر 10 فحوصات كاملة، مع ضبط كافة عناصر الإدخال والأزرار على الشاشات الأصغر من 1024px لتلبي معايير إمكانية الوصول `min-height: 44px`.
- **تدقيق الصلاحيات `187` وقواعد Firestore:** التحقق من قفل الكتابة المالية في Firestore (`CON-10`) وتطابق مفاتيح الصلاحيات الـ 187 في `permissions.ts` دون تعديل على الملفات المحمية.
- **سجل المرشحين للتنظيف المستقبلي:** حصر وقفل 126 ملفاً في `docs/CLEANUP_CANDIDATES.md` كأرشيف للقراءة فقط دون حذف أو نقل.

---

## 4. مصفوفة الوحدات الشاملة (`M01..M60`)

**قواعد القراءة الصادقة:** الرموز مأخوذة من المفردات المنضبطة بالقسم 7. شاشات Android Cloud الفعلية الموجودة على القرص (`7`): `O2cCloudScreen`, `P2pInventoryCloudScreen`, `Batch3CloudScreen`, `CloudOnboardingScreen`, `CloudTeamScreen`, `CloudBatchesExpiryScreen`, `CloudNotificationsScreen`. **لا** تُعتمد شارات `v1.0.2` التاريخية كإثبات تكافؤ.

| Module ID | الوحدة | Android | Web | Backend/API | PostgreSQL | Evidence Ref | Gap |
|---|---|---|---|---|---|---|---|
| `M01` | الأستاذ العام (GL) | `BUILD_VERIFIED` (Local `Room`; Cloud via B3) | `INTEGRATION_VERIFIED` (`JournalLedgerView`) | `TEST_VERIFIED` (`/journal-entries`, `/reverse`) | `LIVE_VERIFIED` (`0002,0010..12`) | `EV-001`, Run 82 | لا شاشة Cloud مستقلة بكل تفاصيل GL خارج `Batch3` |
| `M02` | شجرة الحسابات (CoA) | `BUILD_VERIFIED` (Local; Cloud onboarding) | `INTEGRATION_VERIFIED` (`ChartOfAccountsView`) | `TEST_VERIFIED` (`/accounts`, `coa-templates`) | `LIVE_VERIFIED` (`0002,0017`) | `EV-001`, Run 82 | تكافؤ Cloud متدرج |
| `M03` | اليوميات والفترات | `BUILD_VERIFIED` (Local; `Batch3CloudScreen`) | `INTEGRATION_VERIFIED` (`PeriodCloseView`) | `TEST_VERIFIED` (`/fiscal-periods/*`) | `LIVE_VERIFIED` (`0002,0015`) | `EV-001`, Run 82 | التحقق الفيزيائي `NOT_VERIFIED` |
| `M04` | العملاء | `BUILD_VERIFIED` (`O2cCloudScreen` — B1) | `INTEGRATION_VERIFIED` (`O2cWorkspaceView`) | `TEST_VERIFIED` (`/customers`) | `LIVE_VERIFIED` (`0003,0013`) | `EV-001`, Run 82 | `DEVICE_VERIFIED` معلق |
| `M05` | الموردون | `BUILD_VERIFIED` (`P2pInventoryCloudScreen`) | `INTEGRATION_VERIFIED` (`P2pInventoryWorkspaceView`) | `TEST_VERIFIED` (`/suppliers`) | `LIVE_VERIFIED` (`0003,0014`) | `EV-001`, Run 82 | `DEVICE_VERIFIED` معلق |
| `M06` | الأطراف الموحدة | `CODE_PRESENT` (Local `parties`; Cloud O2C/P2P) | `INTEGRATION_VERIFIED` (O2C/P2P) | `TEST_VERIFIED` (`/parties*`) | `LIVE_VERIFIED` (`0003,0016` SEC-01) | `EV-001..003` | واجهة إدارة موحدة في Android Cloud محدودة |
| `M07` | CRM | `NOT_VERIFIED` (غير منفذ) | `NOT_VERIFIED` (بطاقة فقط) | `BLOCKED` (مؤجل `V2.0`) | `CODE_PRESENT` (`0009` DDL+RLS) | `0009` | مؤجل `V2.0` |
| `M08` | عروض الأسعار | `CODE_PRESENT` (Local `trade_orders`) | `NOT_VERIFIED` (بطاقة فقط) | `BLOCKED` (مؤجل `V1.1`) | `CODE_PRESENT` (`0009` DDL+RLS) | `0009` | مؤجل `V1.1` |
| `M09` | أوامر البيع | `CODE_PRESENT` (Local `trade_orders`) | `NOT_VERIFIED` (بطاقة فقط) | `BLOCKED` (مؤجل `V1.1`) | `CODE_PRESENT` (`0009` DDL+RLS) | `0009` | مؤجل `V1.1` |
| `M10` | فواتير المبيعات | `BUILD_VERIFIED` (`O2cCloudScreen` — B1) | `INTEGRATION_VERIFIED` (`O2cWorkspaceView`) | `TEST_VERIFIED` (`/sales-invoices/*`) | `LIVE_VERIFIED` (`0004,0013,0021`) | `EV-001,002` | `DEVICE_VERIFIED` معلق |
| `M11` | تسليم المبيعات والصرف | `BUILD_VERIFIED` (ضمن B1 `O2cCloudScreen`) | `INTEGRATION_VERIFIED` (O2C + `BarcodeBatchesView`) | `TEST_VERIFIED` (FIFO/WAVG+FEFO `BLOCK`) | `LIVE_VERIFIED` (`0013,0021`) | `EV-001,002` | مغطى بقفل التزامن واختبار B0 |
| `M12` | مرتجعات المبيعات | `TEST_VERIFIED` (`O2cCloudScreen` — B2 `18/18`) | `INTEGRATION_VERIFIED` (`O2cWorkspaceView`) | `TEST_VERIFIED` (`/sales-returns`) | `LIVE_VERIFIED` (`0013,0021`) | `Run 112`, `0013` | `DEVICE_VERIFIED` معلق |
| `M13` | طلبات الشراء | `CODE_PRESENT` (Local `trade_orders`) | `NOT_VERIFIED` (بطاقة فقط) | `BLOCKED` (مؤجل `V1.1`) | `CODE_PRESENT` (`0009`) | `0009` | مؤجل `V1.1` |
| `M14` | أوامر الشراء | `CODE_PRESENT` (Local `trade_orders`) | `NOT_VERIFIED` (بطاقة فقط) | `BLOCKED` (مؤجل `V1.1`) | `CODE_PRESENT` (`0009` DDL+RLS) | `0009` | مؤجل `V1.1` |
| `M15` | استلام البضائع (GRN) | `BUILD_VERIFIED` (`P2pInventoryCloudScreen`) | `INTEGRATION_VERIFIED` (`P2pInventoryWorkspaceView`) | `TEST_VERIFIED` (`/goods-receipts/*`) | `LIVE_VERIFIED` (`0014,0021`) | `EV-001,002` | `DEVICE_VERIFIED` معلق |
| `M16` | فواتير الموردين | `BUILD_VERIFIED` (`P2pInventoryCloudScreen`) | `INTEGRATION_VERIFIED` (P2P + `DebitNoteView`) | `TEST_VERIFIED` (`/supplier-invoices/*`) | `LIVE_VERIFIED` (`0014`) | `EV-001` | `DEVICE_VERIFIED` معلق |
| `M17` | مرتجعات المشتريات وإشعار مدين | `BUILD_VERIFIED` (`P2pInventoryCloudScreen`) | `INTEGRATION_VERIFIED` (P2P + `DebitNoteView`) | `TEST_VERIFIED` (`/purchase-returns/*`, `/debit-notes`) | `LIVE_VERIFIED` (`0008,0014,0021`) | `EV-001,002` | `OD-FEFO-01` (تسمح بالمنتهي) |
| `M18` | المخزون والباركود والدفعات | `BUILD_VERIFIED` (`CloudBatchesExpiryScreen`) | `INTEGRATION_VERIFIED` (`BarcodeBatchesView`) | `TEST_VERIFIED` (`/items`, barcodes/batches) | `LIVE_VERIFIED` (`0003,0019..21`) | `EV-001..004` | `STOCK_LOW` مصحح في `0021` |
| `M19` | المستودعات (`CON-05`) | `BUILD_VERIFIED` (O2C B1 + P2P Cloud) | `INTEGRATION_VERIFIED` (`P2pInventoryWorkspaceView`) | `TEST_VERIFIED` (`/warehouses`) | `LIVE_VERIFIED` (`0003,0014`) | `EV-001` | `DEVICE_VERIFIED` معلق |
| `M20` | التحويلات المخزنية | `BUILD_VERIFIED` (`P2pInventoryCloudScreen`) | `INTEGRATION_VERIFIED` (`P2pInventoryWorkspaceView`) | `TEST_VERIFIED` (`/transfers/*`, FEFO `BLOCK`) | `LIVE_VERIFIED` (`0014,0021`) | `EV-001,002` | `DEVICE_VERIFIED` معلق |
| `M21` | الجرد والتسويات | `BUILD_VERIFIED` (`P2pInventoryCloudScreen`) | `INTEGRATION_VERIFIED` (`P2pInventoryWorkspaceView`) | `TEST_VERIFIED` (`/counts/*`, `/adjustments`) | `LIVE_VERIFIED` (`0014,0021`) | `EV-001,002` | `OD-FEFO-01` (تسمح بالمنتهي للسالب) |
| `M22` | وحدات القياس | `BUILD_VERIFIED` (Local + O2C/P2P Cloud) | `INTEGRATION_VERIFIED` (`BarcodeBatchesView`) | `TEST_VERIFIED` (كسور صحيحة `num/den`) | `LIVE_VERIFIED` (`0003,0019..20`) | `EV-001` | `CON-13` منجز بالكامل |
| `M23` | التقييم (`FIFO/WAVG` & `FEFO`) | `BUILD_VERIFIED` (`P2pInventoryCloudScreen`) | `INTEGRATION_VERIFIED` (P2P + `BarcodeBatchesView`) | `TEST_VERIFIED` (`FIFO/WAVG` GL + `FEFO`) | `LIVE_VERIFIED` (`0013,0014,0021`) | `EV-001..004` | مغطى باختبار التزامن B0 |
| `M24` | نقاط البيع (POS) | `CODE_PRESENT` (Local `cash_sessions`) | `NOT_VERIFIED` (بطاقة فقط) | `BLOCKED` (مؤجل `V1.1`) | `CODE_PRESENT` (`0009` DDL+RLS) | `0009` | مؤجل `V1.1` |
| `M25` | الصناديق النقدية | `BUILD_VERIFIED` (`Batch3CloudScreen`) | `INTEGRATION_VERIFIED` (`TreasuryBankReconView`) | `TEST_VERIFIED` (`/cash-accounts`) | `LIVE_VERIFIED` (`0015`) | `EV-001` | `DEVICE_VERIFIED` معلق |
| `M26` | تحويلات الخزينة والعملات | `BUILD_VERIFIED` (`Batch3CloudScreen`) | `INTEGRATION_VERIFIED` (`FxRatesRevalView`, Treasury) | `TEST_VERIFIED` (`/treasury-transfers/*`) | `LIVE_VERIFIED` (`0015`) | `EV-001` | `DEVICE_VERIFIED` معلق |
| `M27` | الحسابات البنكية | `BUILD_VERIFIED` (`Batch3CloudScreen`) | `INTEGRATION_VERIFIED` (`TreasuryBankReconView`) | `TEST_VERIFIED` (`/bank-accounts`) | `LIVE_VERIFIED` (`0015`) | `EV-001` | `DEVICE_VERIFIED` معلق |
| `M28` | سندات القبض والصرف | `TEST_VERIFIED` (O2C `B2` + P2P Cloud) | `INTEGRATION_VERIFIED` (O2C + P2P) | `TEST_VERIFIED` (`/cash-receipts`, `/payments`) | `LIVE_VERIFIED` (`0013,0014`) | `Run 112` | `DEVICE_VERIFIED` معلق |
| `M29` | التسوية البنكية | `BUILD_VERIFIED` (`Batch3CloudScreen`) | `INTEGRATION_VERIFIED` (`TreasuryBankReconView`) | `TEST_VERIFIED` (`/bank-reconciliations/*`) | `LIVE_VERIFIED` (`0015`) | `EV-001` | `DEVICE_VERIFIED` معلق |
| `M30` | تخصيص المدفوعات | `TEST_VERIFIED` (`O2cCloudScreen` — B2) | `INTEGRATION_VERIFIED` (ضمن O2C/P2P) | `TEST_VERIFIED` (`/allocations`, `/payable-allocations`) | `LIVE_VERIFIED` (`0013,0014`) | `Run 112` | مغطى وظيفياً خارج الـ33 |
| `M31` | الذمم والأعمار (AR/AP) | `TEST_VERIFIED` (`O2cReceivablesCloudComponents` — C2 Part 2) | `INTEGRATION_VERIFIED` (O2C/P2P + `ReconciliationView`) | `TEST_VERIFIED` (`/receivables`, `/customer-statement`, `/aging`) | `LIVE_VERIFIED` (`0013,0014`) | `Run 112` (`26/26`) | مغطى وظيفياً خارج الـ33 |
| `M32` | الأصول الثابتة | `BUILD_VERIFIED` (`Batch3CloudScreen`) | `INTEGRATION_VERIFIED` (`FixedAssetsView`) | `TEST_VERIFIED` (`/fixed-assets/*`) | `LIVE_VERIFIED` (`0015`) | `EV-001` | `DEVICE_VERIFIED` معلق |
| `M33` | الإهلاك | `BUILD_VERIFIED` (`Batch3CloudScreen`) | `INTEGRATION_VERIFIED` (`FixedAssetsView`) | `TEST_VERIFIED` (`/depreciation-runs/*`) | `LIVE_VERIFIED` (`0015`) | `EV-001` | `DEVICE_VERIFIED` معلق |
| `M34` | المصروفات التشغيلية | `BUILD_VERIFIED` (`Batch3CloudScreen`) | `INTEGRATION_VERIFIED` (`ExpenseClaimsView`) | `TEST_VERIFIED` (`/expenses/*`) | `LIVE_VERIFIED` (`0015`) | `EV-001` | `DEVICE_VERIFIED` معلق |
| `M35` | الإيرادات الآجلة والمتكررة | `CODE_PRESENT` (Local templates) | `NOT_VERIFIED` | `BLOCKED` (مؤجل `V1.1`) | `CODE_PRESENT` (`0009`) | `0009` | مؤجل `V1.1` |
| `M36` | الموارد البشرية والإجازات | `CODE_PRESENT` (`HrExpensesScreen` Local) | `NOT_VERIFIED` | `BLOCKED` (مؤجل `V1.2`) | `CODE_PRESENT` (`0009`) | `0009` | مؤجل `V1.2` |
| `M37` | سجل الموظفين | `CODE_PRESENT` (Local `employees`) | `NOT_VERIFIED` | `BLOCKED` (مؤجل `V1.2`) | `CODE_PRESENT` (`0009`) | `0009` | مؤجل `V1.2` |
| `M38` | مسيرات الرواتب | `CODE_PRESENT` (Local `payroll_*`) | `NOT_VERIFIED` | `BLOCKED` (مؤجل `V1.2`) | `CODE_PRESENT` (`0009`) | `0009` | مؤجل `V1.2` (حجب PII) |
| `M39` | المشاريع | `NOT_VERIFIED` | `NOT_VERIFIED` | `BLOCKED` (مؤجل `V1.2`) | `CODE_PRESENT` (`0009`) | `0009` | مؤجل `V1.2` |
| `M40` | تتبع الوقت | `NOT_VERIFIED` | `NOT_VERIFIED` | `BLOCKED` (مؤجل `V1.2`) | `CODE_PRESENT` (`0009`) | `0009` | مؤجل `V1.2` |
| `M41` | أوامر العمل | `NOT_VERIFIED` | `NOT_VERIFIED` | `BLOCKED` (مؤجل `V2.0`) | `CODE_PRESENT` (`0009`) | `0009` | مؤجل `V2.0` |
| `M42` | التصنيع وBOM | `NOT_VERIFIED` | `NOT_VERIFIED` | `BLOCKED` (مؤجل `V2.0`) | `CODE_PRESENT` (`0009`) | `0009` | مؤجل `V2.0` |
| `M43` | الحجوزات | `NOT_VERIFIED` | `NOT_VERIFIED` | `BLOCKED` (مؤجل `V2.0`) | `CODE_PRESENT` (`0009`) | `0009` | مؤجل `V2.0` |
| `M44` | التأجير والتمليك | `CODE_PRESENT` (Local `rental_*`) | `NOT_VERIFIED` | `BLOCKED` (مؤجل `V1.2`) | `CODE_PRESENT` (`0009`) | `0009` | مؤجل `V1.2` |
| `M45` | الاعتمادات (Maker-Checker) | `TEST_VERIFIED` (`GovernanceCloudScreen` — C2 Part 1) | `TEST_VERIFIED` (`ApprovalsInboxView`) | `TEST_VERIFIED` (`/approvals*`) | `LIVE_VERIFIED` (`0004`) | `Run 112` (`21/21`) | صندوق موحد كامل في `V1.2` |
| `M46` | مسارات العمل الديناميكية | `NOT_VERIFIED` | `NOT_VERIFIED` | `BLOCKED` (مؤجل `V2.0`) | `CODE_PRESENT` (`0009`) | `0009` | مؤجل `V2.0` |
| `M47` | الفروع والمواقع | `CODE_PRESENT` (Local `branches`; Cloud تأسيس) | `CODE_PRESENT` (`SiteSelector` / Onboarding) | `TEST_VERIFIED` (`main_site_id` بـ`0017`) | `LIVE_VERIFIED` (`0001,0017`) | `EV-001` | CRUD متعدد الفروع `V1.1` |
| `M48` | الأدوار والصلاحيات والفريق | `BUILD_VERIFIED` (`CloudOnboarding`, `CloudTeam`) | `TEST_VERIFIED` (`GovernanceRbacView`, `OperationalModuleView` v1-manifest) | `TEST_VERIFIED` (`permissions.ts` `187`) | `LIVE_VERIFIED` (`0001,0016..18`) | `EV-001` | اختبار Firebase live `NOT_VERIFIED` |
| `M49` | المرفقات والأرشيف | `CODE_PRESENT` (Local attachments) | `CODE_PRESENT` (`mizanApiClient` media avatar/logo) | `TEST_VERIFIED` (`media_assets` + OpenAPI 3.1 `C3-A`) | `LIVE_VERIFIED` (`0007,0009`) | `0007,0009` | المرفقات المستندية العامة `V1.1` |
| `M50` | مركز المستندات والتسلسل | `CODE_PRESENT` (Local counters) | `INTEGRATION_VERIFIED` (أرقام خادمية) | `TEST_VERIFIED` (`document_sequence_counters`) | `LIVE_VERIFIED` (`0002`) | `EV-001` | قوالب مخصصة `V1.1` |
| `M51` | الإشعارات والتنبيهات | `BUILD_VERIFIED` (`CloudNotificationsScreen`) | `TEST_VERIFIED` (`NotificationsCenterView`) | `TEST_VERIFIED` (`/me/notifications*`) | `LIVE_VERIFIED` (`0019..21`) | `EV-001,002` | Email/Push خارجي `Fail-Closed` |
| `M52` | التقارير المالية وميزان المراجعة | `BUILD_VERIFIED` (`Batch3CloudScreen` + Local) | `INTEGRATION_VERIFIED` (`FinancialReportsView`, `OverviewView`) | `TEST_VERIFIED` (`trial-balance`, P&L, BS) | `LIVE_VERIFIED` (`0005,0015`) | `EV-001` | `DEVICE_VERIFIED` معلق |
| `M53` | التكاملات الخارجية | `NOT_VERIFIED` | `NOT_VERIFIED` | `BLOCKED` (`Fail-Closed 503`) | `NOT_VERIFIED` | — | مؤجل `V2.0` |
| `M54` | إدارة API وWebhooks | `NOT_VERIFIED` | `NOT_VERIFIED` | `BLOCKED` (مؤجل `V2.0`) | `NOT_VERIFIED` | — | OpenAPI داخلي فقط `191/245` |
| `M55` | سجل التدقيق والامتثال | `TEST_VERIFIED` (`GovernanceCloudScreen` — C2 Part 1) | `INTEGRATION_VERIFIED` (`GovernanceRbacView`) | `TEST_VERIFIED` (`/audit-events`) | `LIVE_VERIFIED` (`0002`) | `Run 112` (`21/21`) | `DEVICE_VERIFIED` معلق |
| `M56` | النسخ الاحتياطي والاستعادة | `CODE_PRESENT` (Local `.mizanbak`) | `PROHIBITED` (Online-Only بالمتصفح) | `CODE_PRESENT` (مفاتيح `RBAC` فقط) | `NOT_VERIFIED` | — | النسخ السحابي الخادمي مؤجل |
| `M57` | المزامنة والأوفلاين | `CODE_PRESENT` (مقفول بـ`TD-06`) | `PROHIBITED` (`CON-02` Online-Only) | `TEST_VERIFIED` (`Idempotency-Key`) | `LIVE_VERIFIED` | `EV-001` | `TD-06` مفتوح لحسم المالك |
| `M58` | التصدير الآمن CSV/PDF | `CODE_PRESENT` (Local PDF/CSV) | `TEST_VERIFIED` (`csvSanitizer.ts`) | `TEST_VERIFIED` (تقارير Batch3) | — | Run 82 (`69/69`) | توحيد قوالب PDF `V1.1` |
| `M59` | الطباعة المكتبية `A4` | `CODE_PRESENT` (`printer_profiles`) | `NOT_VERIFIED` (طباعة متصفح خام) | — | — | — | `V1.1` + `DEVICE_VERIFIED` معلق |
| `M60` | الطباعة الحرارية `80mm` | `CODE_PRESENT` (`ESC/POS`) | `PROHIBITED` (بلا جسر عتادي) | — | — | — | الطابعة الفيزيائية `NOT_VERIFIED` |

---

## 5. بيان الـ `33` وحدة المعتمد للويب V1.0 (`WEB_V1_0_THIRTY_THREE_MODULES`)
المصدر الحي: `web-app/src/domain/modulesCatalog.ts` (`33` وحدة دقيقة — **`M30` و`M31` مغطّاتان وظيفياً داخل O2C/P2P/Reconciliation دون إضافتهما إلى عداد الـ 33**):

| الأولوية | العدد | الرموز المعتمدة | المسار الكانوني / التغطية في Web PWA | حالة `Android Cloud` | حالة `Android Local` | حالة `Backend REST` |
|---|---|---|---|---|---|---|
| `P0` | `4` | `M01, M02, M03, M55` | `JournalLedgerView`, `ChartOfAccountsView`, `PeriodCloseView`, `GovernanceRbacView` | جزئي عبر `Batch3Cloud` و`Onboarding` | `CODE_PRESENT` (`Room v8`) | `TEST_VERIFIED` |
| `P1` | `6` | `M45, M48, M52, M56, M57, M58` | `ApprovalsInboxView`, `GovernanceRbacView`, `FinancialReportsView`, `csvSanitizer` (`M56/M57` بطاقات/ضوابط) | `M48/M52` `BUILD_VERIFIED`؛ `M56` محلي فقط | `CODE_PRESENT` | `M45/M48/M52/M57` `TEST_VERIFIED` |
| `P2A` | `9` | `M04, M05, M06, M18, M19, M20, M21, M22, M23` | `O2cWorkspaceView`, `P2pInventoryWorkspaceView`, `BarcodeBatchesView` | `BUILD_VERIFIED` (`O2c B1` + `P2p` + `Batches`) | `CODE_PRESENT` | `TEST_VERIFIED` |
| `P2B` | `11` | `M10, M11, M12, M15, M16, M17, M25, M26, M27, M28, M29` | `O2cWorkspaceView`, `P2pInventoryWorkspaceView`, `DebitNoteView`, `TreasuryBankReconView` | `TEST_VERIFIED` (`B2` + `C2 Part 2`، والباقي `BUILD_VERIFIED`) | `CODE_PRESENT` | `TEST_VERIFIED` |
| `P2C` | `3` | `M32, M33, M34` | `FixedAssetsView`, `ExpenseClaimsView` | `BUILD_VERIFIED` (`Batch3CloudScreen`) | `CODE_PRESENT` | `TEST_VERIFIED` |

*(خارج الـ 33 وتوجد كشاشات نشطة في Wave 2B: `M51` — `NotificationsCenterView` / `CloudNotificationsScreen`.)*

---

## 6. بنية Backend وPostgreSQL
- **المسار البرمجي:** `backend-core/src/` (Hono + Zod + Drizzle + `node:http`).
- **الترحيلات الأمامية فقط (`23`):** `backend-core/src/db/migrations/0001..0023*.sql` — أحدثها `0023_e1_registry_sync_and_e2_completion.sql` (`0021` موثق تاريخياً على Staging).
- **OpenAPI 3.1.0:** `backend-core/openapi/mizan-v2.openapi.json` — `191` paths / `245` operations (مطابق آلياً بـ `route-openapi-parity.test.ts`).
- **عزل البيانات والأمان:** **`135` جدول `FORCE RLS`** حالياً في المخطط الكانوني (`0001..0023`)؛ (تاريخياً على `Neon Staging PG 17.12` عند `0021`: `LIVE_VERIFIED` لـ `122` جدول `FORCE RLS`). `item_batch_movements` محمي بـ `ENABLE+FORCE RLS` ومُشغّلين `Append-Only`؛ `DELETE/TRUNCATE/BYPASSRLS = false` لكل من `mizan_app` و`mizan_internal`.
- **المطابقة:** `v_trial_balance (security_invoker)` و`v_reconciliation_inventory` مع تصفير `FLOAT/REAL/DOUBLE`.

---

## 7. معجم حالات الأدلة وملخص البوابات المرجعية
| المصطلح | المعنى المنضبط |
|---|---|
| `CODE_PRESENT` | شيفرة موجودة على القرص دون إثبات تشغيل حي للوحدة نفسها |
| `BUILD_VERIFIED` | بناء ناجح فقط (`assembleDebug` / `vite build` / `docker`) |
| `TEST_VERIFIED` | اختبارات آلية ناجحة (Unit / PG / Rules Emulator) |
| `INTEGRATION_VERIFIED` | اختبار E2E متكامل في المتصفح (Playwright) |
| `SECURITY_VERIFIED` | تحقق فعلي من `RLS` والصلاحيات والمُشغّلات على PostgreSQL |
| `LIVE_VERIFIED` | تحقق حي على Neon/Railway أو GitHub API بتاريخ موثق |
| `DEVICE_VERIFIED` | تحقق فعلي على جهاز Android مادي (**معلق حالياً**) |
| `REPORTED` | منقول من تقرير سابق لم يُعد فحصه الآن |
| `NOT_VERIFIED` | لم يُختبر ضمن البوابة الحالية |
| `BLOCKED` | مؤجل معمارياً أو محجوب بقرار/صلاحية |
| `HISTORICAL` | مرجع أرشيفي غير حاكم |
| `PROHIBITED` | محظور دستورياً (`ADR-023` / `CON-*`) |

- **Run 116 (`51195565185`, `712d8e56c281ab9d0166b52ec05d50f79384d743`, `2026-12-22`):** **`9/9 SUCCESS`** — Android (`assembleDebug` + `35 suites / 235/235 PASS`، وبصمة `8.json` مطابقة)، Web (`79/79 PASS` + PWA)، Backend (`107/107 PASS` + `PG16/17 49/49 PASS` + Firestore Rules `7/7 PASS`)، Browser E2E (`3/3` بتباين `0.00`).
- **Run 118 (`51207829527`, `9654eb653efc6b1aeb631a52c6d619e6f700db5f`, `2026-12-23`):** **`8/10 PASS`** — نجاح Backend (`116/116`)، PG16/17 (`49/49`)، Web (`79/79`)، Firestore (`7/7`)، Browser E2E (`3/3` بتباين `0.00`)، Docker، وAndroid `assembleDebug`.
- **Run 119 (`51213734899`, `24bfd1a706f8c5397163d4eefe65c4e728c0027e`, `2026-12-23`):** **`9/10 PASS`** — نجاح Android (`assembleDebug` + `35 XML suites / 236/236 PASS` وبصمة `8.json` مطابقة)، Backend (`116/116`)، PG16/17 (`49/49`)، Web (`79/79`)، Firestore (`7/7`)، Browser E2E (`3/3`)، وDocker. الإخفاق الوحيد: ظهور زر `o2c-invoices-columns-btn` بارتفاع 40px بدلاً من `>= 44px`.
- **Run 120 (`51220038080`, `d3037701ff4ba9675879f58a756a6677e635c628`, `2026-12-23`):** **`10/10 SUCCESS`** — نجاح Android (`assembleDebug` + `35 XML suites / 236/236 PASS` وبصمة `8.json` مطابقة `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`)، Backend (`116/116 PASS`)، PG16/17 (`49/49 PASS`)، Web (`79/79 PASS`)، Firestore (`7/7 PASS`)، Browser E2E (`3/3 PASS` بتباين `0.00`)، وDocker.
- **Run 122 (`51417876904`, `c740e6a024375feff748f1fbb73712d56206ed93`, `2026-12-23`):** **`10/10 SUCCESS`** — آخر خط أساس أخضر كامل في GitHub CI بعد `Wave E1` (`0022`, `134` جدول `FORCE RLS`).
- **Run 123 (`51451215825`, `a8b8d4f0fb51722b24cd72b95e2d940ee4c566c9`, `2026-12-23`):** **`5/10 FAILURE`, `0 P0`** — نجحت Docker 23 ترحيلاً وAndroid/`Room v8` وWeb وMobile Viewport وFirestore؛ وفشلت 3 Browser E2E (عدّاد ترحيلات `22`) و`PG16/PG17` (fixture اختبار `wave-e1`).
- **Run 124 (`51457514692`, `3a48e5a33df89e8fc9522dc9b4144549486a482a`, `2026-12-23`):** **`7/10 FAILURE`, `0 P0`** — نجحت `O2C` و`P2P` و`Docker 23` و`Android/Room v8` و`Web` و`Mobile Viewport` و`Firestore`؛ وفشلت فقط `PG16/PG17` (عمود SQL `party_identity_id → workspace_party_id`) و`Batch 3 Browser E2E` (عدم تطابق عقد `v_trial_balance` المسبب لخطأ `.trim()` + `pl.workspace_party_id`).
- **Neon / Railway Staging:** `LIVE_VERIFIED` تاريخياً على بنية Run 120 (`0021`/`122`); `STAGING_AT_HEAD_SHA` = `NOT_VERIFIED`.
- **`NOT_VERIFIED`:** بوابة **`Run 125`** في GitHub CI، واختبارات `PG16/PG17` و`Batch 3 Browser E2E` بعد إصلاحات Run 125، ومزوّد `Google Sign-In` الحقيقي، والنسخ الاحتياطي E2E، والجهاز الفيزيائي `DEVICE_VERIFIED`، والإنتاج.

---

## 8. الثوابت المالية والمخزنية والأمنية
- **صفر فواصل عائمة:** المبالغ `BIGINT/BigInt`، الصرف `NUMERIC(18,6)`، الكميات صحيحة أو `numerator/denominator`؛ منع جمع عملات مختلفة؛ الحياد العالمي والإغلاق الشامل (`CON-13`).
- **القيد المزدوج:** توازن عند `COMMIT`، المستندات المرحّلة `Append-Only`، التصحيح بالعكس/الإشعار المرتبط، حماية الفترات المغلقة، منع المخزون السالب والتخصيص الزائد تحت التزامن.
- **المخزون والدفعات (`OD-FEFO-01`):** `FEFO` تشغيلي (`expiry_date ASC NULLS LAST, created_at_utc ASC, id ASC FOR UPDATE`) و`FIFO/WAVG` محاسبي لـ `COGS`. `O2C` و`Transfer Dispatch` تمنع المنتهي (`BLOCK`)؛ `Purchase Return` و`Negative Count/Adjustment` تسمح به (`enforceExpiryBlock: false`). قفل الصفوف الحصري محمي ومثبت اختبارياً لمنع تضارب الاتصالات المتزامنة.
- **RBAC:** `CANONICAL_PERMISSIONS_187` مجمّد؛ `Idempotency-Key` + `X-Request-Hash`؛ رموز الدعوات `SHA-256` فقط؛ حماية آخر مالك نشط؛ قفل الكتابة المالية في Firestore (`CON-10`).

---

## 9. داخل النطاق مقابل خارج النطاق
- **داخل النطاق المنفّذ/المتحقق:** `V1.0` الأساسي + `Wave 2A/2B` + `Batch B0..C2` + `C3-A..C3-B` + `C3-Brand + C3-UI` (**Run 120** `10/10 SUCCESS`) + **`Wave E1`** (**Run 122** `10/10 SUCCESS`) + **`E2` وإصلاحات `Run 125`** (`LOCAL_VERIFIED_PENDING_SYNC`).
- **خارج النطاق حالياً (مؤجل أو محظور):** `V1.1` (`M08, M09, M13, M14, M24, M35, M47 CRUD, M49/M50/M59/M60` الكاملة)، `V1.2` (`M36..M40, M44, M45 dynamic`)، `V2.0` (`M07, M41..M43, M46, M53, M54`)، `Room v9 / SQLCipher`، `company-accounting`، وحذف المرشحات الأرشيفية الموثقة في `CLEANUP_CANDIDATES.md`.

---

## 10. التعارضات والتحفظات المفتوحة والمحسومة
1. **مزوّد قاعدة البيانات السحابية:** نص `ADR-023` يذكر `Cloud SQL` بينما Staging الفعلي يعمل على `Neon + Railway`.
2. **`CONF-08`:** غموض/بتر نصّي في القرارين `OD-2026-12-13-03/04` بمصادر الحوكمة القديمة.
3. **`TD-06` (`CON-02`):** مصير مسودات Android أوفلاين (`OFFLINE_DRAFT`) وسياسة المزامنة المستقبلية.
4. **`CONF-03 / AUD-09` (`CON-13` — محسوم في `C3-B`):** إزالة كافة افتراضات `unit_scale` و`tax_rate_bps` في Zod وKotlin وWeb، وتحقيق وضع الإخفاق الحتمي `Fail-Closed`.
5. **توحيد الهوية والتصميم (`C3-Brand + C3-UI` — محسوم في `Run 116`):** مثبت في CI `Run 116` (`9/9 SUCCESS`) على `MIZANCOM ERP360` + `Red & Gold Enterprise` (`Meridian Orbit`).
6. **تحفظات `P1` وضوابط الاختبار (محسومة في `C3-B`):**
   - حارس `DATABASE_URL` تم ترقيته إلى قائمة سماح إيجابية صارمة (`test-db-allowlist.ts` و`isolated-db.ts`) في كافة اختبارات PG.
   - حاجز التزامن في `Batch B0` تم ترقيته إلى محاكاة صريحة لاتصالين متزامنين على دفعة تنتهي صلاحيتها في `batch-b0-fefo-inventory-integrity.test.ts`.
7. **فرع `main`:** غير محمي على GitHub (`protected=false`, `BLOCKED_OPTIONAL` بانتظار قرار إداري من المالك).
8. **فارق الأرشيف:** مرشحات التنظيف موثقة بالكامل في `docs/CLEANUP_CANDIDATES.md` (126 ملفاً، 5.76 ميجابايت) تحت وضع القراءة فقط.



---

## 11. إغلاق الموجة `E1` وإكمال الموجة `E2` — الإصلاح الجراحي `Run 125` (`LOCAL_VERIFIED_PENDING_SYNC`)
- **خط الأساس الأخضر خارجياً:** `Run 122` (`51417876904` | Commit `c740e6a024375feff748f1fbb73712d56206ed93`): `10/10 SUCCESS`.
- **آخر تشغيل مرصود:** `Run 124` (`51457514692` | Commit `3a48e5a33df89e8fc9522dc9b4144549486a482a`): `7/10 FAILURE`, `0 P0`.
- **نطاق الإغلاق `E1`:** استكمال المحاور الستة (`implemented`, `enabled`, `entitled`, `authorized`, `released`, `quota_available`) وتوزيع السجل الوظيفي المعياري (`E1: 2, E2: 17, E3: 16, E4: 17, E5: 8`) وضبط `M03.canonical_path = "/journals"`.
  - **توثيق تباين `M59` بصدق:** ملف Excel `MIZAN_Functional_Diff_Register_v1.0.1_ADR023_FINAL.xlsx` (غير موجود محلياً داخل `/app/applet`) يذكر في `فروقات_الوحدات!B63 = A4 Printing` ودورة حياة `C63 = Post-V1.0 / V1.x`؛ بينما يضع خارطة الطريق المعتمدة من المالك `M59` في الموجة `E5` ويسمّيه الترحيل `0023` باسم `A4 Printing & Stationery Layouts` (`docs/governance/MIZAN_Functional_Diff_Register_v1.0.2_ADR023_Run49.md:108`).
- **نطاق الإكمال `E2` (`17` وحدة نواة، بلا أي نطاق `E3`):**
  - الترحيل الأمامي `0023_e1_registry_sync_and_e2_completion.sql`: جدول `public.journals` بـ `ENABLE + FORCE RLS` و`REVOKE TRUNCATE`، وعمود `journal_id` في `journal_entries` (`23` ترحيلاً، `135` جدول `FORCE RLS`، `191` مسار / `245` عملية OpenAPI 3.1).
  - واجهات الويب (`web-app/`): دفاتر اليومية المسماة `M03` وعكس القيود في `JournalLedgerView.tsx`، شاشة `UnifiedPartiesView.tsx` (`M06`) و`cust-role-select`، تبويب `supplier_statement` وتفاصيل `income_statement`/`balance_sheet` في `FinancialReportsView.tsx`.
- **إصلاحات `Run 125` الجراحية:**
  1. تصحيح عمود SQL `party_identity_id → workspace_party_id` في `wave-e1-universal-foundation.pg.test.ts:809` و`e2e/batch3-browser-e2e.mjs:1797` (مع إبقاء حقل REST `party_identity_id` دون مساس).
  2. إصلاح عدم تطابق عقد `v_trial_balance` (`debit_minor/credit_minor/net_base_minor` مقابل `total_debit_minor/total_credit_minor/net_minor`) بإضافة `normalizeTrialBalanceRow` (Fail-Closed) في `web-app/src/api/mizanApiClient.ts` واختبار ارتداد `trial-balance-wire-normalization.test.ts` لإغلاق خطأ `TypeError: reading 'trim'` في `monetary.ts:65`.
  3. توسيع `attachDiagnostics` في `e2e/batch3-browser-e2e.mjs` لطباعة مقتطف `stack` معقّم (`8` إطارات كحد أقصى بلا أسرار/ترويسات).
- **الصدق الدليلي:** `LOCAL_VERIFIED_PENDING_SYNC` (Backend `124/124`, `sql:audit` `23` migrations; Web `90/90`, `typecheck`, `build`; `e2e/*.mjs` `4/4`). تظل اختبارات `PG16/PG17` الحية و`Batch 3 Browser E2E` بحالة `BLOCKED LOCALLY — PENDING GITHUB CI` (**`Run 125`**).
