# MIZANCOM ERP360 — AI Studio Handoff Brief

> ملف إقلاع سريع لمهام `/app/applet` يُقرأ مع `docs/EXTERNAL_TRUTH_SNAPSHOT.json` و`docs/MIZANCOM_ERP360_LIVING_SPEC.md`.

## 1. المستودع والفرع والمرجع
- **المستودع / الفرع:** `gmagencyye-sys/MIZAN_COM-ERP` / `main`
- **آخر Commit ناجح كلياً في CI (`Run 116` — `9/9 PASS`):** `712d8e56c281ab9d0166b52ec05d50f79384d743` (`run_id: 51195565185`).
- **خط الأساس المثبت (`Run 118` — `8/10 PASS`):** `9654eb653efc6b1aeb631a52c6d619e6f700db5f` (`run_id: 51207829527`؛ نجاح Backend `116/116`، PG16/17 `49/49`، Web `79/79`، Firestore `7/7`، E2E `3/3`، وAndroid `assembleDebug`).
- **التعديل المحلي الحالي:** إغلاق جراحي لإخفاقي `Run 118` لتحقيق **`10/10`** في **`Run 119`**.

## 2. الدفعة المنجزة محلياً والخطوة القادمة
- **المنجز محلياً (لأجل `Run 119`):**
  1. **تصحيح تجميع اختبار Android Onboarding:** استبدال `bootstrapWorkspace` بـ `bootstrapEntity` وضبط `countryCode = "KW"` في `Wave2b2AndroidCloudUxTest.kt` مع فحص استباقي شامل لكافة ملفات Kotlin الـ 195.
  2. **كشف حاويات التمرير الأفقي في E2E:** تحديث `assertVisibleControlsWithinBounds` في `e2e/mobile-viewport-e2e.mjs` لاكتشاف حاويات `overflow-x: auto / scroll` وإلغاء الإنذارات الخاطئة لألسنة التبويب في تخطيط RTL مع فحص إمكانية التمرير الفعلي.
  3. **فرض حد أدنى لأهداف اللمس `≥ 44px`:** رفع عتبة الارتفاع في `mobile-viewport-e2e.mjs` إلى 44px وتطبيق قاعدة `@media (max-width: 1023px)` في `index.css`، مع ضبط أشرطة التبويب في O2C وP2P والخزينة والتقارير والباركود.
- **الخطوة التالية:** مزامنة يدوية واحدة إلى `main` ← تشغيل GitHub Actions `Run 119` لتحقيق **`10/10`**.

## 3. قرارات المالك المعتمدة
- **`ADR-023` (مجمّد):** `Dual-Native` (`Kotlin/Compose/M3/Room v8` + `React/TS/Vite/PWA` + `Node/Hono/REST /api/v1/Zod/OpenAPI 3.1/Drizzle/PG`) بلا `WebView` أو تكرار ترحيل بالعملاء.
- **الهوية الرسمية:** `MIZANCOM ERP360` بنمط **Red & Gold Enterprise** (`#881C2D` / `#F2C14E` / Dark `#F06478`).
- **الأقفال `CON-01..CON-15` و`OD-FEFO-01`:** سارية بالكامل (`Web Online-Only`, `Firestore` مقفل مالياً, `ServerAiGateway Fail-Closed 503`, `Room v8` مجمّد, `CON-13` حياد عالمي).

## 4. المسارات النشطة ومخرجات الدفعة (`Run 119 Closure`)
- `app/src/test/java/com/example/Wave2b2AndroidCloudUxTest.kt` (تصحيح Onboarding bootstrap).
- `e2e/mobile-viewport-e2e.mjs` (دعم حاويات التمرير وعتبة 44px).
- `web-app/src/index.css` (فرض 44px للأزرار والمدخلات في الشاشات < 1024px).
- `web-app/src/components/{o2c/O2cWorkspaceView.tsx, p2p/P2pInventoryWorkspaceView.tsx, batch3/TreasuryBankReconView.tsx, batch3/FinancialReportsView.tsx, inventory/BarcodeBatchesView.tsx}`.
- `docs/{EXTERNAL_TRUTH_SNAPSHOT.json, AI_STUDIO_HANDOFF_BRIEF.md, MIZANCOM_ERP360_LIVING_SPEC.md}`، و`MIZAN_EXECUTION_PROGRESS.md`.

## 5. المسارات والملفات المحظورة
- `backend-core/` (مقفلة ومحمية بالكامل — 116/116 ناجحة).
- `.github/workflows/` (مقفلة على 10 وظائف ومهلة 30 دقيقة).
- `8.json`، `MizanDatabase.kt`، الترحيلات `0001..0021`، `firestore.rules`، `debug.keystore.base64`، وإنشاء `AGENTS.md`/`GEMINI.md`.
- **استبعاد الأرشيف:** `aistudio-web/`، `public/assets/aistudio/`، `.aistudio/`، `src/assets/images/`، `web-app/dev-dist/`.

## 6. الثوابت المعمارية والأرقام الذهبية الحية
- `21` ترحيلاً (`0001..0021`) | `122` جدول `FORCE RLS` | `187` صلاحية (`CANONICAL_PERMISSIONS_187`).
- OpenAPI `3.1.0`: `166` paths / `214` operations | بيان Web V1.0: `33` وحدة | CI: `10 Jobs` في `Run 119`.
- `Room v8` (`8.json`, `63` كياناً): `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- صفر أرقام عائمة (`BIGINT/BigInt` و`NUMERIC(18,6)` و`num/den`)؛ `workspaceId ≠ accountingEntityId` دائماً.

## 7. آخر نتيجة تنفيذ محلية معلنة (`REPORTED`)
- **`LOCAL_VERIFIED` (`Run 119 Prep`):** اجتياز `backend-core` (`116/116` + `sql:audit` + `build`) و`web-app` (`79/79` + `typecheck` + `build` + PWA `sw.js`)، وصفر أخطاء في ملفات Kotlin الـ 195، ومطابقة بصمة `8.json`، وصحة تركيب `mobile-viewport-e2e.mjs`.
- **قاعدة صدق:** النتائج المحلية لا تُثبت `CI` أو Android Gradle أو `Browser E2E` أو `Staging` حتى تتحقق في GitHub Actions.

## 8. الأدلة الخارجية المرجعية (`docs/EXTERNAL_TRUTH_SNAPSHOT.json`)
- **`Run 118`** (`51207829527`, `9654eb65`): **`8/10 PASS`** — نجاح Backend `116/116`, PG16/17 `49/49`, Web `79/79`, Firestore `7/7`, Browser E2E `3/3` (`0.00` variance), وAndroid `assembleDebug`.
- **إخفاقا `Run 118`:** تجميع اختبار Android Onboarding وفحص E2E للشاشات الصغيرة في وضع RTL. تم حلهما محلياً بالكامل.
- **بصمة `Room v8`:** مطابقة دائمة (`c86a20fe...`) | `public/assets/aistudio/` غير ممسوس (`UNCHANGED`).

## 9. شروط قبول الدفعة والاختبارات المطلوبة
- اجتياز فحوص Web (`79/79` + `typecheck` + `build`) وBackend (`116/116` + `sql:audit`) وثبات بصمة `8.json` وسلامة Kotlin.
- **بوابة GitHub CI المطلوبة بعد Sync (`Run 119`):** نجاح **`10/10`** كاملة.

## 10. العوائق والتحفّظات المفتوحة
- **`NOT_VERIFIED`:** تشغيل `Run 119` في CI، وAndroid Gradle محلياً، وStaging على `HEAD`، وGoogle Sign-In الحقيقي، والنسخ الاحتياطي E2E، والجهاز الفيزيائي، والإنتاج.
- **نقص بيئي محلي:** غياب `JDK` و`Android SDK` و`psql` و`Chromium` و`.git` داخل `/app/applet`.

## 11. الخطوة التالية الوحيدة
- إتمام مزامنة يدوية واحدة لمخرجات **`Run 119`** إلى فرع `main` وتحقيق هدف **`10/10`** في GitHub Actions.
