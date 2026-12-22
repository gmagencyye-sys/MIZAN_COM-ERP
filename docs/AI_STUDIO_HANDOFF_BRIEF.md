# MIZANCOM ERP360 — AI Studio Handoff Brief

> ملف إقلاع سريع لمهام `/app/applet` يُقرأ مع `docs/EXTERNAL_TRUTH_SNAPSHOT.json` و`docs/MIZANCOM_ERP360_LIVING_SPEC.md`.

## 1. المستودع والفرع والمرجع
- **المستودع / الفرع:** `gmagencyye-sys/MIZAN_COM-ERP` / `main`
- **آخر Commit محقق عبر CI (`Run 115` — `9/9 PASS`):** `1f7d1382376cbc71bcad8cbe0b80e78535ff9281` (`run_id: 51181378922`؛ و`Run 114`: `f1382204ccb39a7102ef7433ac5e23449fe38a66`, `run_id: 51179410613`).
- **التعديل المحلي غير المزامَن بعد:** إغلاق **`C3-Brand + C3-UI`** (`Red & Gold Enterprise — Meridian Orbit`) موجّه إلى `Run 116`.
- الـ `HEAD` الفعلي يُقرأ من GitHub فقط لغياب `.git` محلياً داخل `/app/applet`.

## 2. الدفعة المنجزة محلياً والخطوة القادمة
- **المنجز محلياً (لأجل `Run 116`):** توحيد الهوية الرسمية **`MIZANCOM ERP360`** وإزالة جميع الأسماء القديمة من الواجهات والتصديرات والبيانات الوصفية وOpenAPI؛ إنتاج حزمة أصول Web SVG/PNG/OG وأيقونات Android Adaptive Vector (`mipmap-anydpi-v26` + `mdpi..xxxhdpi`)؛ تطبيق نظام التصميم المعتمد **Red & Gold Enterprise** (`#881C2D` / `#F2C14E` / Dark `#F06478`) في `web-app/` (`index.css`, `MizanBrandLogo.tsx`, `LayoutShell.tsx`, `OverviewView.tsx`, `ExecutiveChartsPanel.tsx`) و`app/` (`Color.kt`, `MizanBrandMark`, `WelcomeAndAuthScreens.kt`, `DashboardScreen.kt`, `MizanAppRoot.kt`, `DocumentExporter.kt`, `ReportPngExporter.kt`, `LightweightXlsxWriter.kt`, الشاشات والرسائل).
- **الخطوة التالية:** Sync يدوي واحد إلى `main` ← تحقق CI (`Run 116` `9/9`)، ثم البدء بـ `C3-B` (تنظيف `CON-13` في Backend Zod وAndroid Kotlin).

## 3. قرارات المالك المعتمدة
- **`ADR-023` (مجمّد):** `Dual-Native` (`Kotlin/Compose/M3/Room v8` + `React/TS/Vite/PWA` + `Node/Hono/REST /api/v1/Zod/OpenAPI 3.1/Drizzle/PG`) بلا `WebView` أو تكرار ترحيل بالعملاء.
- **اعتماد الهوية البصرية (`C3-Brand + C3-UI`):** **Red & Gold Enterprise** وفق هندسة **Meridian Orbit** (`Imperial Burgundy #881C2D`, `Sovereign Gold #F2C14E`, Dark `#F06478`, `#F7F5F2`/`#11161E`/`#1A222E`) وتوحيد الاسم المرئي إلى **`MIZANCOM ERP360`**.
- **الأقفال `CON-01..CON-15` و`OD-FEFO-01`:** سارية بالكامل (`Web Online-Only`, `Firestore` مقفل مالياً, `ServerAiGateway Fail-Closed 503`, `Room v8` مجمّد, `CON-13` حياد عالمي).

## 4. المسارات النشطة ومخرجات الدفعة (`C3-Brand + C3-UI`)
- `docs/brand/{brand-tokens.json, MIZANCOM_ERP360_BRAND_GUIDELINES.md, logo-*.svg, og-image.svg}`
- `web-app/public/{favicon.svg, brand/*.svg, icons/*.png}`، `web-app/src/{index.css, App.tsx, domain/i18n.ts, components/**}`، `web-app/test/{c3-brand-and-ui.test.ts, c3a-hardening-and-wiring.test.ts}`
- `app/src/main/res/{drawable/ic_launcher_*.xml, mipmap-*/ic_launcher*.*}`، `app/src/main/java/com/example/{ui/**, domain/**, data/cloud/CloudSyncRepository.kt}`
- `backend-core/src/contracts/openapi-generator.ts` + `backend-core/openapi/mizan-v2.openapi.json`، `docs/{EXTERNAL_TRUTH_SNAPSHOT.json, AI_STUDIO_HANDOFF_BRIEF.md, MIZANCOM_ERP360_LIVING_SPEC.md}`، `MIZAN_EXECUTION_PROGRESS.md`.

## 5. المسارات والملفات المحظورة
- `8.json`، `MizanDatabase.kt`، الترحيلات `0001..0021`، `ADR_023`، `firestore.rules`، `.github/`، `e2e/`، `permissions.ts`، `O2cWorkspaceView.tsx`، `Batch3Shared.tsx`، `company-accounting`، وإنشاء `AGENTS.md`/`GEMINI.md`.
- **استبعاد الأرشيف من البحث والتنفيذ:** `aistudio-web/`، `public/assets/aistudio/`، `.aistudio/`.

## 6. الثوابت المعمارية والأرقام الذهبية الحية
- `21` ترحيلاً (`0001..0021`) | `122` جدول `FORCE RLS` | `187` صلاحية (`CANONICAL_PERMISSIONS_187`).
- OpenAPI `3.1.0`: `166` paths / `214` operations | بيان Web V1.0: `33` وحدة | CI: `9 Jobs`.
- `Room v8` (`8.json`, `63` كياناً): `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- صفر أرقام عائمة (`BIGINT/BigInt` و`NUMERIC(18,6)` و`num/den`)؛ `workspaceId ≠ accountingEntityId` دائماً.

## 7. آخر نتيجة تنفيذ محلية معلنة (`REPORTED`)
- **`LOCAL_VERIFIED` (`C3-Brand + C3-UI`):** اجتياز `backend-core` (`107/107` + `sql:audit` + `openapi:generate` + `build`) و`web-app` (`79/79` + `typecheck` + `vite build` + PWA `sw.js`) والفحص الاستاتيكي لـ Android Kotlin/XML/PNG/WCAG 2.2 AA، بانتظار Sync اليدوي.
- **قاعدة صدق:** النتائج المحلية لا تُثبت `CI` أو Android Gradle أو `Browser E2E` أو `Staging` حتى تتحقق في GitHub Actions.

## 8. الأدلة الخارجية المرجعية (`docs/EXTERNAL_TRUTH_SNAPSHOT.json`)
- **`Run 114`** (`51179410613`, `f1382204`): **`9/9 SUCCESS`** — Android **`235/235`**, Web **`75/75`**, Backend **`107/107`**, PG16/17 **`49/49`**, Browser E2E **`3/3`** (`0.00` variance).
- **`Run 115`** (`51181378922`, `1f7d1382`): **`9/9 SUCCESS`** | بصمة `Room v8` مطابقة (`c86a20fe...`) | `public/assets/aistudio/` غير ممسوس (`UNCHANGED`).
- **`Staging` على `HEAD` الحالي:** `NOT_VERIFIED` (آخر تحقق حي يعود إلى `Run 82`).

## 9. شروط قبول الدفعة والاختبارات المطلوبة
- اجتياز فحوص Web (`79/79` + `typecheck` + `build`) وBackend (`107/107` + `sql:audit` + `openapi:generate`) وحارس Android Kotlin/XML/WCAG الاستاتيكي وخلّو الواجهات من الأسماء القديمة.
- **بوابة GitHub CI المطلوبة بعد Sync (`Run 116`):** نجاح `9/9` (`backend_pg16/17` + `web_app_pwa` + `Playwright E2E` + `:app:assembleDebug` + `235` Android tests + ثبات `8.json`).

## 10. العوائق والتحفّظات المفتوحة
- **`NOT_VERIFIED`:** تغييرات `C3-Brand + C3-UI` في CI (`Run 116`) و`Android Gradle` و`Playwright E2E`، Staging على `HEAD`، Google Sign-In الحقيقي، النسخ والاستعادة E2E، الجهاز الفيزيائي `DEVICE_VERIFIED`، والإنتاج.
- **نقص بيئي محلي:** غياب `JDK` و`Android SDK` و`psql` و`Chromium` و`.git` داخل `/app/applet`.

## 11. الخطوة التالية الوحيدة
- إتمام Sync يدوي واحد لمخرجات **`C3-Brand + C3-UI`** إلى `main` وتشغيل GitHub Actions `Run 116`.
