# MIZANCOM ERP360 — AI Studio Handoff Brief

> ملف إقلاع سريع لمهام `/app/applet` يُقرأ مع `docs/EXTERNAL_TRUTH_SNAPSHOT.json` و`docs/MIZANCOM_ERP360_LIVING_SPEC.md`.

## 1. المستودع والفرع والمرجع
- **المستودع / الفرع:** `gmagencyye-sys/MIZAN_COM-ERP` / `main`
- **آخر Commit محقق عبر CI (`Run 116` — `9/9 PASS`):** `712d8e56c281ab9d0166b52ec05d50f79384d743` (`run_id: 51195565185`؛ Android `235/235`, Web `79/79`, Backend `107/107`, PG `49/49`, Firestore `7/7`, Browser E2E `3/3`).
- **التعديل المحلي الحالي:** إغلاق **`C3-B`** (الأمان الموحد، إغلاق `CON-13` التام، قيود المعدل، حزمة `10/10` في CI) موجّه إلى `Run 117`.
- الـ `HEAD` الفعلي يُقرأ من GitHub فقط لغياب `.git` محلياً داخل `/app/applet`.

## 2. الدفعة المنجزة محلياً والخطوة القادمة
- **المنجز محلياً (لأجل `Run 117`):**
  1. **قائمة السماح الإيجابية لقواعد البيانات:** منع الاتصال بأي قاعدة غير محلية/معزولة عبر `test-db-allowlist.ts` في جميع اختبارات PG (`14` ملفاً).
  2. **إثبات حصر التزامن `FEFO`:** محاكاة صريحة لاتصالين متزامنين على دفعة تنتهي صلاحيتها في `batch-b0-fefo-inventory-integrity.test.ts`.
  3. **إغلاق `CON-13` الشامل:** إزالة كل افتراضات `unit_scale` و`tax_rate_bps` في Zod schemas وKotlin contracts وWeb components، وتحقيق وضع الإخفاق الحتمي `Fail-Closed`.
  4. **محدد المعدل بالذاكرة وتوافق OpenAPI:** حماية المسارات الحساسة (`/auth/*`, `/onboarding/*`, `/ai/*`, `/sync/*`) مع ترويسات `RateLimit-*` وكود `429`.
  5. **أهداف اللمس للمحمول `≥ 44px` وCI `10/10`:** توسيع مهلة حارس أندرويد إلى 30 دقيقة وإضافة وظيفة `mobile-viewport-e2e` ليصبح المجموع 10 فحوصات؛ وضبط قياسات الأزرار والحقول في الشاشات الصغيرة.
  6. **توثيق وتدقيق الصلاحيات `187` وقواعد Firestore:** جرد وقفل أمني كامل دون تعديل على الملفات المحمية.
  7. **جرد المرشحين للتنظيف المستقبلي:** توثيق 126 ملفاً (5.76 ميجابايت) في `docs/CLEANUP_CANDIDATES.md` دون حذف أو نقل أي ملف.
- **الخطوة التالية:** مزامنة يدوية واحدة إلى `main` ← تشغيل GitHub Actions `Run 117` لتحقيق **`10/10`**.

## 3. قرارات المالك المعتمدة
- **`ADR-023` (مجمّد):** `Dual-Native` (`Kotlin/Compose/M3/Room v8` + `React/TS/Vite/PWA` + `Node/Hono/REST /api/v1/Zod/OpenAPI 3.1/Drizzle/PG`) بلا `WebView` أو تكرار ترحيل بالعملاء.
- **اعتماد الهوية الرسمية:** `MIZANCOM ERP360` بنمط **Red & Gold Enterprise** (`#881C2D` / `#F2C14E` / Dark `#F06478`).
- **الأقفال `CON-01..CON-15` و`OD-FEFO-01`:** سارية بالكامل (`Web Online-Only`, `Firestore` مقفل مالياً, `ServerAiGateway Fail-Closed 503`, `Room v8` مجمّد, `CON-13` حياد عالمي).

## 4. المسارات النشطة ومخرجات الدفعة (`C3-B`)
- `backend-core/src/{config/test-db-allowlist.ts, config/runtime-config.ts, http/rate-limiter.ts, http/node-server.ts, http/app.ts, contracts/*}`
- `backend-core/test-pg/{isolated-db.ts, *.test.ts}`، `backend-core/test/{db-url-allowlist.test.ts, con13-validation.test.ts, rate-limiting.test.ts}`
- `backend-core/openapi/mizan-v2.openapi.json`
- `web-app/src/{index.css, components/LayoutShell.tsx, components/p2p/P2pInventoryWorkspaceView.tsx, components/ui/*}`
- `app/src/main/java/com/example/{data/cloud/*, ui/screens/*, ui/viewmodel/*}`، `app/src/test/java/com/example/Wave2b2AndroidCloudUxTest.kt`
- `e2e/mobile-viewport-e2e.mjs`، `.github/workflows/mizan-ci-postgres-and-android.yml`
- `docs/{CLEANUP_CANDIDATES.md, EXTERNAL_TRUTH_SNAPSHOT.json, AI_STUDIO_HANDOFF_BRIEF.md, MIZANCOM_ERP360_LIVING_SPEC.md}`، `MIZAN_EXECUTION_PROGRESS.md`.

## 5. المسارات والملفات المحظورة
- `8.json`، `MizanDatabase.kt`، الترحيلات `0001..0021`، `ADR_023`، `firestore.rules`، `permissions.ts`، `O2cWorkspaceView.tsx`، `Batch3Shared.tsx`، `company-accounting`، `debug.keystore.base64`، وإنشاء `AGENTS.md`/`GEMINI.md`.
- **استبعاد الأرشيف من التعديل والحذف:** `aistudio-web/`، `public/assets/aistudio/`، `.aistudio/`، `src/assets/images/`، `web-app/dev-dist/`.

## 6. الثوابت المعمارية والأرقام الذهبية الحية
- `21` ترحيلاً (`0001..0021`) | `122` جدول `FORCE RLS` | `187` صلاحية (`CANONICAL_PERMISSIONS_187`).
- OpenAPI `3.1.0`: `166` paths / `214` operations | بيان Web V1.0: `33` وحدة | CI: `10 Jobs` في `Run 117`.
- `Room v8` (`8.json`, `63` كياناً): `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- صفر أرقام عائمة (`BIGINT/BigInt` و`NUMERIC(18,6)` و`num/den`)؛ `workspaceId ≠ accountingEntityId` دائماً.

## 7. آخر نتيجة تنفيذ محلية معلنة (`REPORTED`)
- **`LOCAL_VERIFIED` (`C3-B`):** اجتياز `backend-core` (`116/116` + `sql:audit` + `openapi:generate` + `build` + تجميع ملفات الاختبار) و`web-app` (`79/79` + `typecheck` + `build` + PWA `sw.js`) والفحص الاستاتيكي لـ Android Kotlin و`8.json` وقواعد WCAG والتحقق من `mobile-viewport-e2e.mjs`.
- **قاعدة صدق:** النتائج المحلية لا تُثبت `CI` أو Android Gradle أو `Browser E2E` أو `Staging` حتى تتحقق في GitHub Actions.

## 8. الأدلة الخارجية المرجعية (`docs/EXTERNAL_TRUTH_SNAPSHOT.json`)
- **`Run 116`** (`51195565185`, `712d8e56`): **`9/9 SUCCESS`** — Android **`235/235`**, Web **`79/79`**, Backend **`107/107`**, PG16/17 **`49/49`**, Firestore **`7/7`**, Browser E2E **`3/3`** (`0.00` variance).
- **بصمة `Room v8`:** مطابقة دائمة (`c86a20fe...`) | `public/assets/aistudio/` غير ممسوس (`UNCHANGED`).
- **`Staging` على `HEAD` الحالي:** `NOT_VERIFIED` (آخر تحقق حي يعود إلى `Run 82`).

## 9. شروط قبول الدفعة والاختبارات المطلوبة
- اجتياز فحوص Web (`79/79` + `typecheck` + `build`) وBackend (`116/116` + `sql:audit` + `openapi:generate`) وثبات بصمة `8.json` وفحص Kotlin النظيف.
- **بوابة GitHub CI المطلوبة بعد Sync (`Run 117`):** نجاح **`10/10`** (`backend_pg16/17` [2] + `android-room-v8-guard` [30m] + `firestore-rules-test` + `web-app-pwa` + `web-o2c-browser-e2e` + `web-p2p-browser-e2e` + `web-batch3-browser-e2e` + `mobile-viewport-e2e` + `backend-docker-verify`).

## 10. العوائق والتحفّظات المفتوحة
- **`NOT_VERIFIED`:** تشغيل `C3-B` في CI (`Run 117`) و`Android Gradle` و`Playwright E2E` التفاعلي، Staging على `HEAD`، Google Sign-In الحقيقي، النسخ والاستعادة E2E، الجهاز الفيزيائي `DEVICE_VERIFIED`، والإنتاج.
- **نقص بيئي محلي:** غياب `JDK` و`Android SDK` و`psql` و`Chromium` و`.git` داخل `/app/applet`.

## 11. الخطوة التالية الوحيدة
- إتمام مزامنة يدوية واحدة لمخرجات **`C3-B`** إلى فرع `main` وتشغيل GitHub Actions `Run 117` لتحقيق هدف **`10/10`**.
