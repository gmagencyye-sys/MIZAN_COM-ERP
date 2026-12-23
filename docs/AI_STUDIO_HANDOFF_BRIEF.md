# MIZANCOM ERP360 — AI Studio Handoff Brief

> ملف إقلاع سريع لمهام `/app/applet` يُقرأ مع `docs/EXTERNAL_TRUTH_SNAPSHOT.json` و`docs/MIZANCOM_ERP360_LIVING_SPEC.md`.

## 1. المستودع والفرع والمرجع
- **المستودع / الفرع:** `gmagencyye-sys/MIZAN_COM-ERP` / `main`
- **آخر Commit ناجح كلياً في CI (`Run 116` — `9/9 PASS`):** `712d8e56c281ab9d0166b52ec05d50f79384d743` (`run_id: 51195565185`).
- **خط الأساس المثبت (`Run 119` — `9/10 PASS`):** `24bfd1a706f8c5397163d4eefe65c4e728c0027e` (`run_id: 51213734899`؛ نجاح Android `236/236`، Backend `116/116`، PG16/17 `49/49`، Web `79/79`، Firestore `7/7`، E2E `3/3`، وAndroid `assembleDebug`).
- **التعديل المحلي الحالي:** إغلاق جراحي لقصور ارتفاع زر أعمدة الفواتير `o2c-invoices-columns-btn` (ظهر بارتفاع 40px) ومسح الشاشات التسع لتحقيق **`10/10`** في **`Run 120`**.

## 2. الدفعة المنجزة محلياً والخطوة القادمة
- **المنجز محلياً (لأجل `Run 120`):**
  1. **تصحيح عيب زر أعمدة الفواتير:** استبدال `min-h-[40px] sm:min-h-[34px]` بـ `min-h-[44px] lg:min-h-[34px]` في `O2cWorkspaceView.tsx:2058`.
  2. **مسح استباقي وضبط عناصر الشاشات التسع:** استبدال أصناف `sm:min-h-[...]` التي كانت تنشط على أجهزة التابلت (768px >= 640px) لتصبح `lg:min-h-[...]`، مع ضمان `min-h-[44px]` على الهاتف والتابلت في `FinancialReportsView.tsx`، `ChartOfAccountsView.tsx`، `JournalLedgerView.tsx`، `OverviewView.tsx`، `App.tsx`، `PeriodCloseView.tsx`، و`NotificationsCenterView.tsx`.
  3. **حزام أمان مؤلف في `index.css`:** إضافة قاعدة صريحة للشاشات `< 1024px` تضمن ألا يقل أي عنصر تفاعلي في `header` أو `main` أو شريط الوصول السريع عن `44px`.
- **الخطوة التالية:** مزامنة يدوية واحدة إلى `main` ← تشغيل GitHub Actions `Run 120` لتحقيق **`10/10`**.

## 3. قرارات المالك المعتمدة
- **`ADR-023` (مجمّد):** `Dual-Native` (`Kotlin/Compose/M3/Room v8` + `React/TS/Vite/PWA` + `Node/Hono/REST /api/v1/Zod/OpenAPI 3.1/Drizzle/PG`) بلا `WebView` أو تكرار ترحيل بالعملاء.
- **الهوية الرسمية:** `MIZANCOM ERP360` بنمط **Red & Gold Enterprise** (`#881C2D` / `#F2C14E` / Dark `#F06478`).
- **الأقفال `CON-01..CON-15` و`OD-FEFO-01`:** سارية بالكامل (`Web Online-Only`, `Firestore` مقفل مالياً, `ServerAiGateway Fail-Closed 503`, `Room v8` مجمّد, `CON-13` حياد عالمي).

## 4. المسارات النشطة ومخرجات الدفعة (`Run 120 Closure`)
- `web-app/src/components/o2c/O2cWorkspaceView.tsx` (تصحيح o2c-invoices-columns-btn إلى 44px).
- `web-app/src/components/{batch3/FinancialReportsView.tsx, batch3/PeriodCloseView.tsx, accounting/ChartOfAccountsView.tsx, JournalLedgerView.tsx, OverviewView.tsx, notifications/NotificationsCenterView.tsx}`.
- `web-app/src/App.tsx` و`web-app/src/index.css`.
- `docs/{EXTERNAL_TRUTH_SNAPSHOT.json, AI_STUDIO_HANDOFF_BRIEF.md, MIZANCOM_ERP360_LIVING_SPEC.md}`، و`MIZAN_EXECUTION_PROGRESS.md`.

## 5. المسارات والملفات المحظورة
- `app/` بكافة ملفاته (بما فيه Kotlin و`8.json` و`MizanDatabase.kt`).
- `backend-core/` (مقفلة ومحمية بالكامل — 116/116 ناجحة).
- `.github/workflows/` (مقفلة على 10 وظائف ومهلة 30 دقيقة).
- الترحيلات `0001..0021`، `firestore.rules`، `debug.keystore.base64`، وإنشاء `AGENTS.md`/`GEMINI.md`.
- **استبعاد الأرشيف:** `aistudio-web/`، `public/assets/aistudio/`، `.aistudio/`، `src/assets/images/`، `web-app/dev-dist/`.

## 6. الثوابت المعمارية والأرقام الذهبية الحية
- `21` ترحيلاً (`0001..0021`) | `122` جدول `FORCE RLS` | `187` صلاحية (`CANONICAL_PERMISSIONS_187`).
- OpenAPI `3.1.0`: `166` paths / `214` operations | بيان Web V1.0: `33` وحدة | CI: `10 Jobs` في `Run 120`.
- `Room v8` (`8.json`, `63` كياناً): `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- اختبارات Android XML المحققة في Run 119: **`236/236 PASS`** (`0 failed / 0 skipped`).
- صفر أرقام عائمة (`BIGINT/BigInt` و`NUMERIC(18,6)` و`num/den`)؛ `workspaceId ≠ accountingEntityId` دائماً.

## 7. آخر نتيجة تنفيذ محلية معلنة (`REPORTED`)
- **`LOCAL_VERIFIED_PENDING_CI` (`Run 120 Prep`):** اجتياز `backend-core` (`116/116` + `sql:audit` + `build`) و`web-app` (`79/79` + `typecheck` + `build` + PWA `sw.js`)، ومطابقة بصمة `8.json`، وسلامة تركيب `mobile-viewport-e2e.mjs`.
- **قاعدة صدق:** النتائج المحلية لا تُثبت `CI` أو `Browser E2E` أو `Staging` حتى تتحقق في GitHub Actions.

## 8. الأدلة الخارجية المرجعية (`docs/EXTERNAL_TRUTH_SNAPSHOT.json`)
- **`Run 119`** (`51213734899`, `24bfd1a7`): **`9/10 PASS`** — نجاح Android `236/236`, Backend `116/116`, PG16/17 `49/49`, Web `79/79`, Firestore `7/7`, Browser E2E `3/3` (`0.00` variance), وAndroid `assembleDebug`.
- **إخفاق `Run 119` الوحيد:** ارتفاع `o2c-invoices-columns-btn` ظهر بقيمة 40px بدلاً من `>= 44px`. تم حله جراحياً.
- **بصمة `Room v8`:** مطابقة دائمة (`c86a20fe...`) | `public/assets/aistudio/` غير ممسوس (`UNCHANGED`).

## 9. شروط قبول الدفعة والاختبارات المطلوبة
- اجتياز فحوص Web (`79/79` + `typecheck` + `build`) وBackend (`116/116` + `sql:audit`) وثبات بصمة `8.json`.
- **بوابة GitHub CI المطلوبة بعد Sync (`Run 120`):** نجاح **`10/10`** كاملة.

## 10. العوائق والتحفّظات المفتوحة
- **`NOT_VERIFIED`:** تشغيل `Run 120` في CI، وAndroid Gradle محلياً، وStaging على `HEAD`، وGoogle Sign-In الحقيقي، والنسخ الاحتياطي E2E، والجهاز الفيزيائي، والإنتاج.
- **نقص بيئي محلي:** غياب `JDK` و`Android SDK` و`psql` و`Chromium` و`.git` داخل `/app/applet`.

## 11. الخطوة التالية الوحيدة
- إتمام مزامنة يدوية واحدة لمخرجات **`Run 120`** إلى فرع `main` وتحقيق هدف **`10/10`** في GitHub Actions.
