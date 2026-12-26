# MIZANCOM ERP360 — Living Spec & Module Parity Reference

> **آخر تحديث مرجعي — PR #14 (2026-12-26):** Code HEAD `c66f2e2f69e07bcbe56898bd43e969a77b4d9821` اجتاز Run #405 (`51974318613`) بنتيجة **10/10 SUCCESS**. M40 مغلق رأسياً على Backend/PG/Web/Chromium؛ Android M40 parity يبقى OPEN (E5). المرجع الحالي لفرع PR14: 30 migrations، OpenAPI 3.1.0 (261 paths / 340 operations)، 151 FORCE RLS، 257 صلاحية، catalogue 48/12، vertical closure 47/60 مع M57 PARTIAL. `ADR-024/025 = ACCEPTED`; `TD-06 = OPEN`; `TD-07/CON-14 = OPEN`; `AUD-09 Android alignment = OPEN (E5)`; C01–C09 NOT_VERIFIED. `main` عند قاعدة PR14 يبقى عند 29 migrations حتى الدمج.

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
3. **العقود البرمجية الحية (`Contract`):** `backend-core/src/security/permissions.ts` (`257` canonical permissions)، `backend-core/openapi/mizan-v2.openapi.json` (`3.1.0`, `261 paths / 340 operations` على Code HEAD PR14)، `backend-core/src/db/migrations/0001..0030*.sql` على فرع PR14 (و0001..0029 على `main` قبل الدمج)، `web-app/src/domain/modulesCatalog.ts` (`WEB_UNIVERSAL_60_MODULES`, 60; legacy manifest 33 entries)، `app/schemas/.../8.json` (Room v8 frozen).
4. **الحقيقة الإمبيريقية الخارجية (`Empirical`):** `docs/EXTERNAL_TRUTH_SNAPSHOT.json` — المرجع المعتمد لنتائج CI (`Run 120..125`) ومصفوفة إغلاق E1/E2 (`docs/v2_migration/E1_E2_CLOSURE_EVIDENCE_MATRIX.md`) و`Neon Staging` و`Railway Staging` (`Run 82`).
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
- **تدقيق الصلاحيات `257` وقواعد Firestore:** التحقق من قفل الكتابة المالية في Firestore (`CON-10`) وتطابق مفاتيح الصلاحيات الـ 257 في `permissions.ts` دون تعديل على الملفات المحمية؛ لا توجد صلاحية #258.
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
| `M07` | CRM | `NOT_VERIFIED` (غير منفذ) | `NOT_VERIFIED` (بطاقة فقط) | `BLOCKED` (إغلاق إلزامي ضمن V1.0 Universal) | `CODE_PRESENT` (`0009` DDL+RLS) | `0009` | إغلاق إلزامي ضمن V1.0 Universal |
| `M08` | عروض الأسعار | `CODE_PRESENT` (Local `trade_orders`) | `NOT_VERIFIED` (بطاقة فقط) | `BLOCKED` (إغلاق إلزامي ضمن V1.0 Universal) | `CODE_PRESENT` (`0009` DDL+RLS) | `0009` | إغلاق إلزامي ضمن V1.0 Universal |
| `M09` | أوامر البيع | `CODE_PRESENT` (Local `trade_orders`) | `NOT_VERIFIED` (بطاقة فقط) | `BLOCKED` (إغلاق إلزامي ضمن V1.0 Universal) | `CODE_PRESENT` (`0009` DDL+RLS) | `0009` | إغلاق إلزامي ضمن V1.0 Universal |
| `M10` | فواتير المبيعات | `BUILD_VERIFIED` (`O2cCloudScreen` — B1) | `INTEGRATION_VERIFIED` (`O2cWorkspaceView`) | `TEST_VERIFIED` (`/sales-invoices/*`) | `LIVE_VERIFIED` (`0004,0013,0021`) | `EV-001,002` | `DEVICE_VERIFIED` معلق |
| `M11` | تسليم المبيعات والصرف | `BUILD_VERIFIED` (ضمن B1 `O2cCloudScreen`) | `INTEGRATION_VERIFIED` (O2C + `BarcodeBatchesView`) | `TEST_VERIFIED` (FIFO/WAVG+FEFO `BLOCK`) | `LIVE_VERIFIED` (`0013,0021`) | `EV-001,002` | مغطى بقفل التزامن واختبار B0 |
| `M12` | مرتجعات المبيعات | `TEST_VERIFIED` (`O2cCloudScreen` — B2 `18/18`) | `INTEGRATION_VERIFIED` (`O2cWorkspaceView`) | `TEST_VERIFIED` (`/sales-returns`) | `LIVE_VERIFIED` (`0013,0021`) | `Run 112`, `0013` | `DEVICE_VERIFIED` معلق |
| `M13` | طلبات الشراء | `CODE_PRESENT` (Local `trade_orders`) | `NOT_VERIFIED` (بطاقة فقط) | `BLOCKED` (إغلاق إلزامي ضمن V1.0 Universal) | `CODE_PRESENT` (`0009`) | `0009` | إغلاق إلزامي ضمن V1.0 Universal |
| `M14` | أوامر الشراء | `CODE_PRESENT` (Local `trade_orders`) | `NOT_VERIFIED` (بطاقة فقط) | `BLOCKED` (إغلاق إلزامي ضمن V1.0 Universal) | `CODE_PRESENT` (`0009` DDL+RLS) | `0009` | إغلاق إلزامي ضمن V1.0 Universal |
| `M15` | استلام البضائع (GRN) | `BUILD_VERIFIED` (`P2pInventoryCloudScreen`) | `INTEGRATION_VERIFIED` (`P2pInventoryWorkspaceView`) | `TEST_VERIFIED` (`/goods-receipts/*`) | `LIVE_VERIFIED` (`0014,0021`) | `EV-001,002` | `DEVICE_VERIFIED` معلق |
| `M16` | فواتير الموردين | `BUILD_VERIFIED` (`P2pInventoryCloudScreen`) | `INTEGRATION_VERIFIED` (P2P + `DebitNoteView`) | `TEST_VERIFIED` (`/supplier-invoices/*`) | `LIVE_VERIFIED` (`0014`) | `EV-001` | `DEVICE_VERIFIED` معلق |
| `M17` | مرتجعات المشتريات وإشعار مدين | `BUILD_VERIFIED` (`P2pInventoryCloudScreen`) | `INTEGRATION_VERIFIED` (P2P + `DebitNoteView`) | `TEST_VERIFIED` (`/purchase-returns/*`, `/debit-notes`) | `LIVE_VERIFIED` (`0008,0014,0021`) | `EV-001,002` | `OD-FEFO-01` (تسمح بالمنتهي) |
| `M18` | المخزون والباركود والدفعات | `BUILD_VERIFIED` (`CloudBatchesExpiryScreen`) | `INTEGRATION_VERIFIED` (`BarcodeBatchesView`) | `TEST_VERIFIED` (`/items`, barcodes/batches) | `LIVE_VERIFIED` (`0003,0019..21`) | `EV-001..004` | `STOCK_LOW` مصحح في `0021` |
| `M19` | المستودعات (`CON-05`) | `BUILD_VERIFIED` (O2C B1 + P2P Cloud) | `INTEGRATION_VERIFIED` (`P2pInventoryWorkspaceView`) | `TEST_VERIFIED` (`/warehouses`) | `LIVE_VERIFIED` (`0003,0014`) | `EV-001` | `DEVICE_VERIFIED` معلق |
| `M20` | التحويلات المخزنية | `BUILD_VERIFIED` (`P2pInventoryCloudScreen`) | `INTEGRATION_VERIFIED` (`P2pInventoryWorkspaceView`) | `TEST_VERIFIED` (`/transfers/*`, FEFO `BLOCK`) | `LIVE_VERIFIED` (`0014,0021`) | `EV-001,002` | `DEVICE_VERIFIED` معلق |
| `M21` | الجرد والتسويات | `BUILD_VERIFIED` (`P2pInventoryCloudScreen`) | `INTEGRATION_VERIFIED` (`P2pInventoryWorkspaceView`) | `TEST_VERIFIED` (`/counts/*`, `/adjustments`) | `LIVE_VERIFIED` (`0014,0021`) | `EV-001,002` | `OD-FEFO-01` (تسمح بالمنتهي للسالب) |
| `M22` | وحدات القياس | `BUILD_VERIFIED` (Local + O2C/P2P Cloud) | `INTEGRATION_VERIFIED` (`BarcodeBatchesView`) | `TEST_VERIFIED` (كسور صحيحة `num/den`) | `LIVE_VERIFIED` (`0003,0019..20`) | `EV-001` | `CON-13` منجز بالكامل |
| `M23` | التقييم (`FIFO/WAVG` & `FEFO`) | `BUILD_VERIFIED` (`P2pInventoryCloudScreen`) | `INTEGRATION_VERIFIED` (P2P + `BarcodeBatchesView`) | `TEST_VERIFIED` (`FIFO/WAVG` GL + `FEFO`) | `LIVE_VERIFIED` (`0013,0014,0021`) | `EV-001..004` | مغطى باختبار التزامن B0 |
| `M24` | نقاط البيع (POS) | `CODE_PRESENT` (Local `cash_sessions`) | `NOT_VERIFIED` (بطاقة فقط) | `BLOCKED` (إغلاق إلزامي ضمن V1.0 Universal) | `CODE_PRESENT` (`0009` DDL+RLS) | `0009` | إغلاق إلزامي ضمن V1.0 Universal |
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
| `M35` | الإيرادات الآجلة والمتكررة | `CODE_PRESENT` (Local templates) | `NOT_VERIFIED` | `BLOCKED` (إغلاق إلزامي ضمن V1.0 Universal) | `CODE_PRESENT` (`0009`) | `0009` | إغلاق إلزامي ضمن V1.0 Universal |
| `M36` | الموارد البشرية والإجازات | `CODE_PRESENT` (`HrExpensesScreen` Local) | `NOT_VERIFIED` | `BLOCKED` (إغلاق إلزامي ضمن V1.0 Universal) | `CODE_PRESENT` (`0009`) | `0009` | إغلاق إلزامي ضمن V1.0 Universal |
| `M37` | سجل الموظفين | `CODE_PRESENT` (Local `employees`) | `NOT_VERIFIED` | `BLOCKED` (إغلاق إلزامي ضمن V1.0 Universal) | `CODE_PRESENT` (`0009`) | `0009` | إغلاق إلزامي ضمن V1.0 Universal |
| `M38` | مسيرات الرواتب | `CODE_PRESENT` (Local `payroll_*`) | `NOT_VERIFIED` | `BLOCKED` (إغلاق إلزامي ضمن V1.0 Universal) | `CODE_PRESENT` (`0009`) | `0009` | إغلاق إلزامي ضمن V1.0 Universal (حجب PII) |
| `M39` | المشاريع | `NOT_VERIFIED` | `NOT_VERIFIED` | `BLOCKED` (إغلاق إلزامي ضمن V1.0 Universal) | `CODE_PRESENT` (`0009`) | `0009` | إغلاق إلزامي ضمن V1.0 Universal |
| `M40` | المشاريع وسجل ساعات العمل | `OPEN (E5 parity)` | `INTEGRATION_VERIFIED` (`ProjectsTimeView.tsx:411,480,778`) | `TEST_VERIFIED` (`projects-time-routes.ts:145-454`; OpenAPI 3.1.0) | `CI_VERIFIED` (`0030`; PG16/17; 151 FORCE RLS) | PR14 Run #405 | Android M40 parity OPEN حتى E5؛ SQL/Drizzle composite-FK representation P2 |
| `M41` | أوامر العمل | `NOT_VERIFIED` | `NOT_VERIFIED` | `BLOCKED` (إغلاق إلزامي ضمن V1.0 Universal) | `CODE_PRESENT` (`0009`) | `0009` | إغلاق إلزامي ضمن V1.0 Universal |
| `M42` | التصنيع وBOM | `NOT_VERIFIED` | `NOT_VERIFIED` | `BLOCKED` (إغلاق إلزامي ضمن V1.0 Universal) | `CODE_PRESENT` (`0009`) | `0009` | إغلاق إلزامي ضمن V1.0 Universal |
| `M43` | الحجوزات | `NOT_VERIFIED` | `NOT_VERIFIED` | `BLOCKED` (إغلاق إلزامي ضمن V1.0 Universal) | `CODE_PRESENT` (`0009`) | `0009` | إغلاق إلزامي ضمن V1.0 Universal |
| `M44` | التأجير والتمليك | `CODE_PRESENT` (Local `rental_*`) | `NOT_VERIFIED` | `BLOCKED` (إغلاق إلزامي ضمن V1.0 Universal) | `CODE_PRESENT` (`0009`) | `0009` | إغلاق إلزامي ضمن V1.0 Universal |
| `M45` | الاعتمادات (Maker-Checker) | `TEST_VERIFIED` (`GovernanceCloudScreen` — C2 Part 1) | `TEST_VERIFIED` (`ApprovalsInboxView`) | `TEST_VERIFIED` (`/approvals*`) | `LIVE_VERIFIED` (`0004`) | `Run 112` (`21/21`) | إلزام V1.0 Universal؛ التنفيذ والإثبات الرأسي ما زالا مطلوبين |
| `M46` | مسارات العمل الديناميكية | `NOT_VERIFIED` | `NOT_VERIFIED` | `BLOCKED` (إغلاق إلزامي ضمن V1.0 Universal) | `CODE_PRESENT` (`0009`) | `0009` | إغلاق إلزامي ضمن V1.0 Universal |
| `M47` | الفروع والمواقع | `CODE_PRESENT` (Local `branches`; Cloud تأسيس) | `CODE_PRESENT` (`SiteSelector` / Onboarding) | `TEST_VERIFIED` (`main_site_id` بـ`0017`) | `LIVE_VERIFIED` (`0001,0017`) | `EV-001` | إلزام V1.0 Universal؛ التنفيذ والإثبات الرأسي ما زالا مطلوبين |
| `M48` | الأدوار والصلاحيات والفريق | `BUILD_VERIFIED` (`CloudOnboarding`, `CloudTeam`) | `TEST_VERIFIED` (`GovernanceRbacView`, `OperationalModuleView` v1-manifest) | `TEST_VERIFIED` (`permissions.ts` `187`) | `LIVE_VERIFIED` (`0001,0016..18`) | `EV-001` | اختبار Firebase live `NOT_VERIFIED` |
| `M49` | المرفقات والأرشيف | `CODE_PRESENT` (Local attachments) | `CODE_PRESENT` (`mizanApiClient` media avatar/logo) | `TEST_VERIFIED` (`media_assets` + OpenAPI 3.1 `C3-A`) | `LIVE_VERIFIED` (`0007,0009`) | `0007,0009` | إلزام V1.0 Universal؛ التنفيذ والإثبات الرأسي ما زالا مطلوبين |
| `M50` | مركز المستندات والتسلسل | `CODE_PRESENT` (Local counters) | `INTEGRATION_VERIFIED` (أرقام خادمية) | `TEST_VERIFIED` (`document_sequence_counters`) | `LIVE_VERIFIED` (`0002`) | `EV-001` | إلزام V1.0 Universal؛ التنفيذ والإثبات الرأسي ما زالا مطلوبين |
| `M51` | الإشعارات والتنبيهات | `BUILD_VERIFIED` (`CloudNotificationsScreen`) | `TEST_VERIFIED` (`NotificationsCenterView`) | `TEST_VERIFIED` (`/me/notifications*`) | `LIVE_VERIFIED` (`0019..21`) | `EV-001,002` | Email/Push خارجي `Fail-Closed` |
| `M52` | التقارير المالية وميزان المراجعة | `BUILD_VERIFIED` (`Batch3CloudScreen` + Local) | `INTEGRATION_VERIFIED` (`FinancialReportsView`, `OverviewView`) | `TEST_VERIFIED` (`trial-balance`, P&L, BS) | `LIVE_VERIFIED` (`0005,0015`) | `EV-001` | `DEVICE_VERIFIED` معلق |
| `M53` | التكاملات الخارجية | `NOT_VERIFIED` | `NOT_VERIFIED` | `BLOCKED` (`Fail-Closed 503`) | `NOT_VERIFIED` | — | إغلاق إلزامي ضمن V1.0 Universal |
| `M54` | إدارة API وWebhooks | `NOT_VERIFIED` | `NOT_VERIFIED` | `BLOCKED` (إغلاق إلزامي ضمن V1.0 Universal) | `NOT_VERIFIED` | — | OpenAPI داخلي فقط `216 paths / 280 operations` |
| `M55` | سجل التدقيق والامتثال | `TEST_VERIFIED` (`GovernanceCloudScreen` — C2 Part 1) | `INTEGRATION_VERIFIED` (`GovernanceRbacView`) | `TEST_VERIFIED` (`/audit-events`) | `LIVE_VERIFIED` (`0002`) | `Run 112` (`21/21`) | `DEVICE_VERIFIED` معلق |
| `M56` | النسخ الاحتياطي والاستعادة المشفرة | `CODE_PRESENT` (Local archive; Room v8 frozen) | `INTEGRATION_VERIFIED` (واجهة النسخ والتحقق) | `TEST_VERIFIED` (AES-256-GCM/SHA-256/verify-restore) | `CI_VERIFIED` (Run #358 PG16/17 + Chromium) | PR #8 / Run #358 | إلزام V1.0؛ الاستعادة الفعلية على Staging تبقى `NOT_VERIFIED` |
| `M57` | المزامنة وثقة الجهاز | `CODE_PRESENT` (Room v8 محفوظ) | `PROHIBITED` (Web Online-Only؛ لا دفتر أو Outbox مالي) | `is_implemented=true` في السجل الموروث بسبب بنية جزئية؛ `PARTIAL / TEST_VERIFIED` لعقود Idempotency فقط | `NOT VERIFIED` للمزامنة السحابية الحية؛ غير مغلق رأسياً | `TD-06 / TD-07` | إلزام V1.0 / E5؛ M57 ما زال مفتوحاً لاستكمال Cloud-Linked sync/device trust؛ لا تعديل Android قبل E5 unlock |
| `M58` | التصدير الآمن CSV/PDF | `CODE_PRESENT` (Local PDF/CSV) | `TEST_VERIFIED` (`csvSanitizer.ts`) | `TEST_VERIFIED` (تقارير Batch3) | — | Run 82 (`69/69`) | إلزام V1.0 Universal؛ التنفيذ والإثبات الرأسي ما زالا مطلوبين |
| `M59` | الطباعة المكتبية `A4` | `CODE_PRESENT` (`printer_profiles`) | `NOT_VERIFIED` (طباعة متصفح خام) | — | `NOT_VERIFIED` (طباعة فيزيائية) | — | إلزام V1.0 Universal؛ الطباعة على جهاز فعلي ما زالت `NOT_VERIFIED` |
| `M60` | الطباعة الحرارية `80mm` | `CODE_PRESENT` (`ESC/POS`) | `CODE_PRESENT / NOT_VERIFIED` (تكامل Web مع العتاد) | — | `NOT_VERIFIED` (طابعة فيزيائية) | — | إلزام V1.0 Universal؛ الاختبار الفيزيائي للطابعة ما زال `NOT_VERIFIED` |

---

## 5. تعداد الشاشات/الوحدات المسجلة في واجهة Web الحالية (33 إدخالاً)
المصدر الحي: `web-app/src/domain/modulesCatalog.ts`. هذا تعداد لسطح واجهة الويب الحالي فقط، وليس تعريفاً لنطاق الإصدار أو سقفاً لوحدات المنتج. التزام الإصدار الحاكم هو `V1.0 Universal` ويشمل جميع الوحدات الستين `M01–M60` عبر `E1–E5`; الوحدات غير الظاهرة في هذا الكتالوج تظل التزاماً واجب الإكمال ضمن V1.0.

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
- **الترحيلات الأمامية فقط:** `0001..0025`؛ في HEAD الحالي لـPR #8 يوجد **25 ترحيلاً**، وآخرها `0025_m07_m14_m13_e3_final_closure.sql`. الترحيلات المنشورة `0001..0024` لم تُعدّل؛ و`0026` غير منشأ.
- **OpenAPI 3.1.0:** `backend-core/openapi/mizan-v2.openapi.json` — `191` paths / `245` operations (مطابق آلياً بـ `route-openapi-parity.test.ts`).
- **عزل البيانات والأمان:** اختبار PostgreSQL في Run #358 يثبت **144 جدولاً** بـ`ENABLE + FORCE RLS`؛ وأضافت `0025` خمسة جداول محمية. لا `FLOAT/REAL/DOUBLE` في الترحيلات.
- **المطابقة:** `v_trial_balance (security_invoker)`, `v_reconciliation_inventory` و`v_reconciliation_cash`; اختبار POS CASH في Run #358 يثبت `subledger_minor = gl_minor = 41500` و`variance_minor = 0`.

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
- **Run 124 (`51457514692`, `3a48e5a33df89e8fc9522dc9b4144549486a482a`, `2026-12-23`):** **`7/10 FAILURE`, `0 P0`** — نجحت `O2C` و`P2P` و`Docker 23` و`Android/Room v8` و`Web` و`Mobile Viewport` و`Firestore`؛ وفشلت فقط `PG16/PG17` (`workspace_party_id`) و`Batch 3` (عدم تطابق عقد `v_trial_balance`).
- **Run 125 (`51462516021`, `03e434c86fc066d3da895075bccc6a85fce252c7`, `2026-12-23`):** **`10/10 SUCCESS`, `0 P0`** — اجتازت جميع الوظائف العشر: `PG16 (50/50)`، `PG17 (50/50)`، `Batch 3 Browser E2E` (مع `M03/M06` وتباين `0.00`)، `O2C`، `P2P`، `Docker 23 migrations`، `Android + Room v8`، `Web`، `Mobile Viewport`، و`Firestore`.
- **Neon / Railway Staging:** `LIVE_VERIFIED` تاريخياً على بنية Run 120 (`0021`/`122`); `STAGING_AT_HEAD_SHA` = `NOT_VERIFIED`.
- **`NOT_VERIFIED`:** بوابة **`Run 126`** لإثبات `M48` و`M45` في `Batch 3 Browser E2E`، ومزوّد `Google Sign-In` الحقيقي، والنسخ الاحتياطي E2E، والجهاز الفيزيائي `DEVICE_VERIFIED`، والإنتاج.

---

## 8. الثوابت المالية والمخزنية والأمنية
- **صفر فواصل عائمة:** المبالغ `BIGINT/BigInt`، الصرف `NUMERIC(18,6)`، الكميات صحيحة أو `numerator/denominator`؛ منع جمع عملات مختلفة؛ الحياد العالمي والإغلاق الشامل (`CON-13`).
- **القيد المزدوج:** توازن عند `COMMIT`، المستندات المرحّلة `Append-Only`، التصحيح بالعكس/الإشعار المرتبط، حماية الفترات المغلقة، منع المخزون السالب والتخصيص الزائد تحت التزامن.
- **المخزون والدفعات (`OD-FEFO-01`):** `FEFO` تشغيلي (`expiry_date ASC NULLS LAST, created_at_utc ASC, id ASC FOR UPDATE`) و`FIFO/WAVG` محاسبي لـ `COGS`. `O2C` و`Transfer Dispatch` تمنع المنتهي (`BLOCK`)؛ `Purchase Return` و`Negative Count/Adjustment` تسمح به (`enforceExpiryBlock: false`). قفل الصفوف الحصري محمي ومثبت اختبارياً لمنع تضارب الاتصالات المتزامنة.
- **RBAC:** `CANONICAL_PERMISSIONS_187` مجمّد؛ `Idempotency-Key` + `X-Request-Hash`؛ رموز الدعوات `SHA-256` فقط؛ حماية آخر مالك نشط؛ قفل الكتابة المالية في Firestore (`CON-10`).

---

## 9. حدود التحقق مقابل التزام الإصدار
- **نطاق الإصدار الملزم:** `V1.0 Universal` يتضمن جميع الوحدات الستين `M01–M60` عبر `E1–E5` بلا استثناء. تسميات مراحل `V1.1/V1.2/V2.0` في السجلات التاريخية تصف تسلسلاً تقنياً سابقاً ولا تستبعد أي وحدة من التزام V1.0 الحالي.
- **الذي تحقق في PR #8:** شريحة `E3 + M56` على HEAD `9d687961178f36953fa981247de1f5e30584f554` مع Run #358 بنتيجة `10/10 SUCCESS`. هذا لا يعني أن الوحدات الستين مكتملة.
- **الذي يبقى إلزامياً ومفتوحاً على V1.0:** بقية `M01–M60` التي لم تُغلق بأدلة رأسية مطابقة، `ADR-024/025 = ACCEPTED — OWNER APPROVED FOR V1.0 UNIVERSAL`, `TD-06`, `TD-07 / Room v9 + SQLCipher`, `AUD-09`, `M57`, وجميع بوابات `C01–C09`.
- **حدود CI:** `C01–C09 = NOT_VERIFIED` حتى تُرفق أدلة Staging/Cloud SQL restore وFirestore الحي والجهاز الفعلي والطابعة والإنتاج بحسب تعريف كل بوابة. نجاح المحاكيات أو CI لا يساوي تحققاً حياً.

---

## 10. التعارضات والتحفظات المفتوحة والمحسومة
1. **مزوّد قاعدة البيانات السحابية:** نص `ADR-023` يذكر `Cloud SQL` بينما Staging الفعلي يعمل على `Neon + Railway`.
2. **`CONF-08`:** غموض/بتر نصّي في القرارين `OD-2026-12-13-03/04` بمصادر الحوكمة القديمة.
3. **`TD-06` (`CON-02`):** مصير مسودات Android أوفلاين (`OFFLINE_DRAFT`) وسياسة المزامنة المستقبلية.
4. **`AUD-09` (`CON-13`):** `BACKEND_CANONICAL_LOCKED (0..6 BigInt + Golden Vectors) / ANDROID_ALIGNMENT_PENDING_E5_UNLOCK`. نجاح Backend في Run #364 لا يغلق مواءمة Android/Room v8 المؤجلة إلى E5 بعد Owner unlock.
5. **توحيد الهوية والتصميم (`C3-Brand + C3-UI` — محسوم في `Run 116`):** مثبت في CI `Run 116` (`9/9 SUCCESS`) على `MIZANCOM ERP360` + `Red & Gold Enterprise` (`Meridian Orbit`).
6. **تحفظات `P1` وضوابط الاختبار (محسومة في `C3-B`):**
   - حارس `DATABASE_URL` تم ترقيته إلى قائمة سماح إيجابية صارمة (`test-db-allowlist.ts` و`isolated-db.ts`) في كافة اختبارات PG.
   - حاجز التزامن في `Batch B0` تم ترقيته إلى محاكاة صريحة لاتصالين متزامنين على دفعة تنتهي صلاحيتها في `batch-b0-fefo-inventory-integrity.test.ts`.
7. **فرع `main`:** غير محمي على GitHub (`protected=false`, `BLOCKED_OPTIONAL` بانتظار قرار إداري من المالك).
8. **فارق الأرشيف:** مرشحات التنظيف موثقة بالكامل في `docs/CLEANUP_CANDIDATES.md` (126 ملفاً، 5.76 ميجابايت) تحت وضع القراءة فقط.



---

## 11. إغلاق الموجتَين `E1` و`E2` — نتيجة **Run 125 (`10/10`)**، **Run 126 (`9/10 FAILURE`)**، وتحضيرات **`Run 127`**
- **آخر خط أساس أخضر كامل (`CI_VERIFIED`):** **`Run 125`** (`51462516021` | `03e434c86fc066d3da895075bccc6a85fce252c7`): **`10/10 SUCCESS`, `0 P0`**.
- **آخر تشغيل CI مكتمل (`Run 126` — `51467025765` | `2000b1d1ba0a25148ee09ae7c5048561c14cd2d3`):** **`9/10 FAILURE`** — نجحت 9 وظائف شاملة PG16/PG17/Docker/Android/O2C/P2P/Web/Mobile/Firestore، وفشلت `Real Browser Batch 3 Final V1.0 E2E` عند `e2e/batch3-browser-e2e.mjs:1634` بسبب عدم تطابق عقد `/audit-events` (`undefined.trim()` في `GovernanceRbacView.tsx:57`).
- **مصفوفة الأدلة الرسمية المعتمدة:** `docs/v2_migration/E1_E2_CLOSURE_EVIDENCE_MATRIX.md` (مع فصل صريح بين `Audit Write Persistence` و`Audit Read REST / Governance UI`).
- **[سجل تاريخي مرجعي غير حاكم — Run 127] حزمة تحضير (معلّقة لمراجعة المالك — صفر ترحيلات جديدة، صفر تعديل `app/`, `8.json`, `0001..0023`, أو نطاق `E3`):**
  1. **`M55` (`mizanApiClient.ts` + `GovernanceRbacView.tsx` + `audit-events-wire-normalization.test.ts`):** تطبيع Fail-Closed لعقد `/audit-events` (`action/entity_table/entity_id/created_at_utc`) دون كسر Android أو OpenAPI أو PG، مع تحقق Browser E2E لـ search وpagination.
  2. **`M45` (`e2e/batch3-browser-e2e.mjs`):** إبقاء إثبات `403` لـ Accountant + إضافة Maker يملك `approval.approve` لإثبات **`409 SELF_APPROVAL_FORBIDDEN`** وبقاء الطلب `pending` في PG + اعتماد Checker عبر UI.
  3. **`M48` (`ConfigurationStudioView.tsx` + `e2e/batch3-browser-e2e.mjs`):** تبديل فعلي من `STANDARD` إلى `EXTENDED_UNIVERSAL` والتحقق من بقائه بعد `reload()` عبر UI وREST و`configuration_entries` و`audit_logs`.
- **الصدق الدليلي:** `sql:audit` (`23` ترحيلاً) و`node --check` (`4/4 .mjs`) منفّذان في VM؛ أمّا `npm ci`/`Docker PG`/`Playwright` فمحجوبة بقيود DNS/الشبكة في VM، و`Run 127` بانتظار موافقة المالك والرفع.


## Owner Universal Re-Ratification — 2026-12-25 (controlling; supersedes prior scope notes)

- **V1.0 Universal = all 60 modules `M01–M60` across `E1–E5`, without exception.** Earlier `42`-module / `18`-exclusion wording is withdrawn and has no current release authority.
- `ADR-024 = DRAFT`; `ADR-025 = DRAFT`; `AUD-09 = BACKEND_CANONICAL_LOCKED (0..6 BigInt + Golden Vectors) / ANDROID_ALIGNMENT_PENDING_E5_UNLOCK`; `AUD-10 = CLOSED`; `AUD-08 = CI_VERIFIED / LIVE_NOT_VERIFIED`; `TD-06 = OPEN (Android/M57 only)`; `TD-07 / CON-14 = OPEN (Room v9 + SQLCipher, E5)`; M57 remains partial and mandatory. Preserve `app/**` and Room v8 until explicit E5 Android unlock.
- ADR-023 Online-Only remains frozen: no Web financial ledger, IndexedDB ledger or financial outbox. `TD-06 = OPEN` means the debt remains tracked and must be resolved, not that offline Web financial writes are authorized.
- **M59 discrepancy preserved verbatim:** `فروقات_الوحدات!B63 = A4 Printing`; `فروقات_الوحدات!C63 = Post-V1.0 / V1.x`; Owner roadmap `A4 Printing & Stationery Layouts`. M59 remains mandatory V1.0.
- **PR #8 evidence:** code HEAD `9d687961178f36953fa981247de1f5e30584f554`; Run #358 `51749867039` = `10/10 SUCCESS`. PR #8 covers `E3 + M56` only. PR #7 is CLOSED; PR #8 base is `main` SHA `7a5a19540a5c813debe695da0389cbcd48ce40f7`.
- `C01–C09 = NOT_VERIFIED`; live staging restore, deployed Firestore, physical Android, printer and production cannot be inferred from CI.
- Do not mark V1.0 complete until all 60 modules satisfy the full vertical proof chain and all nine live gates are proven.

### Current E3 + M56 evidence (Run #358)
Batch 3 Chromium: M07 quotations/revisions/conversion, M09 POS, M11 delivery and M14 PO→GR→supplier invoice pass. M13 run-due and M28 AR/AP allocation flows pass with PostgreSQL persistence and Idempotency. M56 browser backup passes AES-256-GCM, SHA-256, verify-restore and audit. PostgreSQL 16/17 pass the E3/M56 fixtures; POS CASH reconciliation equals 41500 to GL 41500 with zero variance; 144 tables FORCE RLS; 25 forward migrations; no float money types. Room v8 hash unchanged.

### Next mandatory execution
PR #9: unify the V1.0 Universal constitution and full 60-module catalogue; resolve/record `ADR-024`, `ADR-025` and `AUD-09`; then progress into E4/E5 without deferring any of their modules outside V1.0.

---

## PR #9 historical code-and-CI record (superseded by PR #10)

Run #364 (`51758273286`) completed 10/10 SUCCESS on exact code HEAD `949ba405911449c9873aaf7485a67692e71f3318`. Web: 107/107, including numeric functional_module_id parity and tampered-ID rejection. Android APK and Unit/Robolectric succeeded; Room v8 checksum remained unchanged. M57's inherited true flag only records partial structure; live Cloud-Linked sync remains open. AUD-10=CLOSED; AUD-08=CI_VERIFIED / LIVE_NOT_VERIFIED; TD-07/CON-14=OPEN in E5. M59 discrepancy remains verbatim as stated in the controlling header. C01–C09 are NOT_VERIFIED.


## PR #11 — E4 Slice 2 implementation and evidence update (2026-12-25)



---

## PR #11 — E4 Slice 2: M37 Employees + M38 Payroll / M28 Disbursement (2026-12-25)

### Exact code and CI evidence
- PR #11: `feat/pr11-e4-m37-m38-hr-employees-payroll` → `main`; base `00d7d74365658f8a97a88e4b5d4e719c83fc83d6`; exact tested code HEAD `6827fb4ebbc5aeb296b2891ffe89819c8cfaa76b`.
- Run #388 ([388 — 51843424882](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/51843424882)) completed **10/10 SUCCESS** on that exact HEAD; all 10 jobs passed, zero failures.
- PR #11 remains **OPEN + DRAFT** until the post-documentation HEAD receives its own 10/10 run.
- This section records the code-head run only. The documentation commit's CI starts after that commit and is not evidence for this snapshot.

### M37 — Employees & HR Directory
- UI: `web-app/src/components/e4/EmployeesView.tsx:39-45,85-104,134-186`.
- REST: `backend-core/src/http/hr-payroll-routes.ts:116-181`; read uses `entity.members.read`, mutations use `entity.members.manage`.
- PostgreSQL: additive employee validation, currency and cost-center constraints in Migration 0027.
- Chromium proved create → REST 201 → PostgreSQL values/cost-center link → browser reload persistence (`e2e/batch3-browser-e2e.mjs:3085-3154`).

### M38 — Payroll Runs & Disbursement via M28
- UI: `web-app/src/components/e4/PayrollRunsView.tsx:303-355`.
- REST: `backend-core/src/http/hr-payroll-routes.ts:184-305`; read: `journal_entry.read` + `report.cost_margin.read`; draft create/update: `journal_draft.create/update`; approval: `approval.approve`; posting: `journal_entry.post`; cancellation: `journal_draft.delete` or `approval.reject`; disbursement: `payment.post`.
- Migration: `backend-core/src/db/migrations/0027_e4_m37_m38_hr_employees_and_payroll.sql` (forward-only, additive).
- Chromium/PG proof: gross 210000, deductions 10000, net 200000; active employee-period claim; distinct Maker/Checker; approved and posted accrual with balanced journal; partial cash payment 80000 followed by final 120000; two posted payments/disbursement records; allocation total 200000; no over-allocation; final reload rehydrates posted + paid; audit actions recorded.
- Direct PG assertions require AR/AP/INVENTORY/CASH/FIXED_ASSETS variance = `"0"`; Batch 3 completed successfully and log reports `0.00` variance across all five.

### RBAC disclosure — M38 catalogue/REST alignment remains OPEN
- Universal catalogue: `required_read_permission = expense_claim.read` at `backend-core/src/contracts/universal-registry-schemas.ts:113`.
- Actual REST GET list/detail: `journal_entry.read` **and** `report.cost_margin.read` at `hr-payroll-routes.ts:185-200`.
- Compensation-field projection additionally requires `sales_invoice.margin.read`, `item.cost.read`, and `report.cost_margin.read` (`backend-core/src/security/permissions.ts:304-307`).
- This is an explicit open catalogue-to-REST RBAC alignment item; REST enforcement remains authoritative. No permission #188 was introduced.

### Run #388 technical totals
- Forward migrations: **27** (`0001..0027`); SQL/Drizzle audit: **0 FLOAT/REAL/DOUBLE**.
- PostgreSQL 16 and 17 each: **143/143** backend unit tests, **58/58** live PostgreSQL tests, **149 FORCE RLS** tables.
- Web PWA: **116/116** tests; TypeScript and production build PASS.
- OpenAPI 3.1.0: **237 paths / 309 operations**.
- Canonical RBAC: **187 permissions**; no #188.
- Android APK + Unit/Robolectric PASS on first attempt. Room v8 Freeze Check passed with SHA-256 `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- Room v8 Git blob SHA is `6439c93eb940c02546814e89c3c41d78bbec1648` on both PR HEAD and base `main`; the blob is identical across both refs.

### 60-module scope versus vertical closure
- Catalogue flags: **46/60** `is_implemented=true`; **14/60 false**: `M39,M40,M41,M42,M43,M44,M46,M47,M49,M50,M53,M54,M59,M60`.
- Vertically proven: **45/60**, excluding inherited partial **M57**. Catalogue flags are not vertical closure.
- All 60 modules M01–M60 across E1–E5 remain mandatory V1.0 Universal obligations. PR #11 does not declare V1.0 complete.
- All 14 false modules above remain mandatory V1.0 delivery; M57 stays PARTIAL/open.

### Governance and remaining gates
- `ADR-024 = ACCEPTED`; `ADR-025 = ACCEPTED`.
- `TD-06 = OPEN`; `TD-07 / CON-14 = OPEN`; `AUD-09 Android alignment = OPEN`; `M57 = PARTIAL`.
- `C01–C09 = NOT_VERIFIED`; CI evidence does not substitute for physical/live verification.
- `M59` discrepancy remains verbatim: `فروقات_الوحدات!B63 = A4 Printing`; `فروقات_الوحدات!C63 = Post-V1.0 / V1.x`; Owner roadmap label = `A4 Printing & Stationery Layouts`.
- `company-accounting` remains NOT_INSPECTED / NOT_TOUCHED. The historical `E1_E2_CLOSURE_EVIDENCE_MATRIX.md` is unchanged.
- Next planned slice after PR #11 governance completion: **PR #12 — E4 Slice 3, M39 Asset & Property Rental Leases**.


## PR #12 — M39 Rental Leases: current vertical closure and Android parity (2026-12-26)

- Exact code HEAD `732e4cf959f4990effcf1fffcffb6edbf3afd2a9`; PR Run #393 (`51860151339`) **10/10 SUCCESS**. PR #11 `main` merge `5d909e632426a18a5abc366d69b76a49b978cf4e` was confirmed by push Run #390 (`51846869424`) 10/10.
- Web Native remains Online-Only: `RentalLeasesView.tsx` calls typed `MizanWebApiClient` endpoints; route guards are in `rental-leases-routes.ts:125-550`; Migration 0028 provides tenant-scoped lease, collection and deposit storage.
- M39 Chromium proof `e2e/batch3-browser-e2e.mjs:3870-4109`: asset with cost center; create/activate lease; M28 deposit receipt; installment accrual; partial/full collection; deposit refund; termination; asset `available`; PostgreSQL persistence after reload; five balanced journals and zero AR/AP/Inventory/Cash/Fixed Assets variance.
- Android native surfaces: `RentalsScreen.kt:102,146` main screen; contracts/installments `:288,577`; profitability `:358,776`; maintenance `:366,864`. ViewModel operations `RentalLeaseViewModel.kt:115,144,162,195,230`; repository operations `RentalLeaseRepository.kt:197,346,559,781,917`.
- **P2 parity disclosure:** Android has Room maintenance-log UI/entity/write paths; Web M39 has no matching Online-Only maintenance CRUD/API path. Android Cloud Mode disables local Room writes; this is not claimed cloud-equivalent or closed and remains mandatory V1.0.
- RBAC: `fixed_asset.read` / `account.read` Owner/Admin/Accountant/Viewer; create/update, journal draft/post, cash receipt and payment post Owner/Admin/Accountant; `approval.approve` Owner/Admin; Operator has no M39 permissions. Canonical count remains 187.
- Current totals: 28 migrations, 151 FORCE RLS, OpenAPI 251/327, catalogue 47/60 and vertical closure 46/60 with M57 PARTIAL. All 60 modules and C01–C09 remain V1.0 obligations.
- Governance defaults remain `ADR-024/025 = DRAFT`, `TD-06 = OPEN`; Room v8 and `app/**` remain frozen pending explicit E5 unlock.

---

## PR #13 — RBAC 257 Catalog and M38 Alignment (2026-12-26)

Code HEAD 2e9447e663591285ea72fed7db4beeb691a1abf2; Run #400 (51882570525) = 10/10 SUCCESS. Canonical RBAC 257 = 254 Core + 3 Media/Identity; 70 new permission keys; 200 explicit grants (Owner 70, Admin 70, Accountant 20, Operator 28, Viewer 12). Migration 0029 makes 29 forward migrations and updates twelve module read mappings plus M48 label; M47/M49 unchanged, no new tables/RLS, migrations 0001..0028 immutable. M38 registry/REST/Web read gate now aligns on payroll_run.read; report.cost_margin.read remains for sensitive projections. M38 P2 CLOSED.

Run #400: PG16/PG17 each 148/148 unit and 62/62 live PG; 151 FORCE RLS; zero FLOAT/REAL/DOUBLE; Web 118/118; Android APK/Robolectric and Room v8 check PASS; O2C/P2P/Batch3 Chromium, Firestore, Docker and Mobile/Tablet PASS. No new financial/inventory posting slice is claimed; existing reconciliations remain 0.00 and five protected zero assertions are unchanged.

Findings: 0 P0 / 0 P1 in PR13. P2: descriptive Docker migration comment says 23 while runtime verifies 29; prior M39 Android maintenance/Web Online-Only parity remains open. Catalogue 47/60; vertical 46/60; M57 PARTIAL. ADR-023 FROZEN; ADR-024/025 ACCEPTED; TD-06, TD-07/CON-14, AUD-09 OPEN; C01–C09 NOT_VERIFIED. All M01–M60 mandatory V1.0 Universal.

---

## PR #14 — E4 Slice 4: M40 Projects & Time Tracking (2026-12-26)

### 1. New E2E-working features
- Web UI: `web-app/src/components/e4/ProjectsTimeView.tsx:411,480,756,778` — project lifecycle, assignable-employee picker, time-entry forms, BigInt summary and cost redaction.
- Typed Web API: `web-app/src/api/mizanApiClient.ts:4980-5121`.
- REST/OpenAPI: `backend-core/src/http/projects-time-routes.ts:145-454`; includes `GET /projects/assignable-employees`, projects, statuses, time entries and Maker/Checker actions.
- PostgreSQL repository: `backend-core/src/db/pg-projects-time-repository.ts:224-326,347-415,611-692,725-838,982-1224`; tenant-scoped transactions, audit, idempotency, row locks and BigInt calculations.
- Migration: `backend-core/src/db/migrations/0030_e4_m40_projects_and_time_tracking.sql:1-303`; fail-closed legacy checks, AE-composite FKs, pinned trigger search_path and approved-row immutability.
- Tests: `backend-core/test-pg/e4-m40-projects-time.pg.test.ts:221-785`; `web-app/test/e4-m40-web.test.ts:12-47`; Chromium `e2e/batch3-browser-e2e.mjs:4109-4220`.
- Registry M40 is implemented in both catalogs: `backend-core/src/contracts/universal-registry-schemas.ts:115`; `web-app/src/domain/modulesCatalog.ts:145`. M40 dependencies are M35 and M37. Catalog flags are now 48/60 true and 12/60 false.

### 2. Closed accounting / inventory operations with reconciled effect
- M40 adds project and time-management records only; it creates no automatic journal entries, cash postings, inventory movements or accounting transactions.
- M40 tests assert the five reconciliation views remain exactly zero. Batch 3 browser/PG logs confirm 0.00 variance for AR/AP/INVENTORY/CASH/FIXED_ASSETS. No new accounting or inventory posting slice is claimed closed by PR #14.

### 3. GitHub Actions 10 jobs and independent container evidence
- Exact code HEAD: `c66f2e2f69e07bcbe56898bd43e969a77b4d9821`; PR #14 Run #405 (`51974318613`) = **10/10 SUCCESS**, completed `2026-12-26T16:23:54Z`.
- PG16 and PG17 each: 151/151 backend unit tests; 65/65 live PostgreSQL tests; true TCP two-connection concurrency with independent PIDs; 30 migrations; 151 FORCE RLS; zero FLOAT/REAL/DOUBLE.
- M40 PG proofs: CRUD; AUD-09 BigInt; Maker/Checker and 403 self-approval denial; approved-row SQL UPDATE/DELETE freeze; five-role RBAC; cost redaction; AE A/B isolation; M56 snapshot inclusion and AE isolation; 0.00 reconciliations.
- Web: 121/121 tests, typecheck and production build PASS. Chromium marker: `E4_M40_PROJECTS_TIME_BROWSER_E2E=PASS` (45 minutes × 10,000 minor units = 7,500; Maker/Checker; reload and PostgreSQL persistence). O2C, P2P/Inventory, Batch3, Mobile/Tablet, Firestore, Docker and Android/Robolectric also PASS.
- Room v8 checksum verified unchanged: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- These are GitHub Actions container/emulator tests, not C01–C09 physical/production verification; all C01–C09 remain NOT_VERIFIED.

### 4. Findings and governance
- **0 P0 proven; 0 open P1 in PR #14 scope.**
- P2: Migration 0030 enforces AE-composite FKs in PostgreSQL, while Drizzle does not declare every corresponding composite relationship. Runtime PostgreSQL constraints were exercised and passed; retain this SQL/Drizzle representation gap as disclosed.
- P2: M39 Android maintenance-log functionality still lacks a Web Online-Only CRUD/API counterpart.
- Android M40 parity remains **OPEN (E5)**. PR #14 closes M40 only on Backend/PG/Web/Chromium; no Android source or Room v8 unlock is implied.
- ADR-023 FROZEN; ADR-024/025 ACCEPTED; TD-06, TD-07/CON-14 and Android AUD-09 remain OPEN; M57 PARTIAL; C01–C09 NOT_VERIFIED. All M01–M60 remain mandatory V1.0 Universal.
- M59 discrepancy preserved verbatim: `فروقات_الوحدات!B63 = A4 Printing`; `فروقات_الوحدات!C63 = Post-V1.0 / V1.x`; Owner label `A4 Printing & Stationery Layouts`.
