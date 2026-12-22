# MIZANCOM ERP360 — AI Studio Handoff Brief

> ملف إقلاع سريع لمهام `/app/applet` يُقرأ مع `docs/EXTERNAL_TRUTH_SNAPSHOT.json` و`docs/MIZANCOM_ERP360_LIVING_SPEC.md`.

## 1. المستودع والفرع والمرجع
- **المستودع / الفرع:** `gmagencyye-sys/MIZAN_COM-ERP` / `main`
- **آخر Commit محقق عبر CI (`Run 112` — `9/9 PASS`):** `9814b64d6c89bb689f93e8fa8c3f0025d5e10965` (`run_id: 51151618916`)
- **التعديل المحلي غير المزامَن بعد:** الدفعة `C3-A` (`PENDING_MANUAL_SYNC` على `9814b64d`).
- الـ `HEAD` الفعلي يُقرأ من GitHub فقط لغياب `.git` محلياً داخل `/app/applet`.

## 2. الدفعة المنجزة محلياً والخطوة القادمة
- **المنجز محلياً في `C3-A`:** إغلاق `CON-13` Fail-Closed في `web-app/src/`، ربط `BarcodeBatchesView` و`DebitNoteView` و`OperationalModuleView` (`/modules/v1-manifest`)، إضافة `Google Sign-In` و`Password Reset` وتصلب Workbox `/api/*` `NetworkOnly`، إكمال OpenAPI 3.1 + عميل الوسائط (`/profile/avatar`, `/logo`, `/media-assets/{asset_id}`)، وتوحيد الهوية إلى `MIZANCOM ERP360`.
- **الخطوة التالية:** Sync يدوي إلى `main` ← تحقق CI (Run 113 `9/9`)، ثم انتظار قرار المالك لفتح **`C3-B`** (تنظيف `CON-13` في Backend Zod وAndroid Kotlin).

## 3. قرارات المالك المعتمدة
- **`ADR-023` (مجمّد):** `Dual-Native` (`Kotlin/Compose/M3/Room v8` + `React/TS/Vite/PWA` + `Node/Hono/REST /api/v1/Zod/OpenAPI 3.1/Drizzle/PG`) بلا `WebView` أو تكرار ترحيل بالعملاء.
- **الأقفال `CON-01..CON-15` كاملة:** `CON-01` (`Workspace→AE→LegalEntity→Site`)، **`CON-02`** (Web `Online-Only`)، `CON-03` (`V1.0..V2.0`)، `CON-04/08/09/12`، `CON-05`، **`CON-06`** (منع `git commit/push/deploy` والأسرار)، **`CON-07`** (`ServerAiGateway` `Fail-Closed 503` ومنع الترحيل الآلي بالذكاء)، **`CON-10`** (قفل `Firestore`)، **`CON-11/14`** (تجميد `Room v8` وبصمة `8.json`)، **`CON-13`** (الحياد العالمي بلا عملة أو مقياس افتراضي مفروض)، **`CON-15`** (الترحيلات الأمامية وتطابق العقود).
- **`OD-FEFO-01`:** `O2C` و`Transfer Dispatch` تفعّلان `expiry_policy='BLOCK'`؛ `Purchase Return` و`Negative Count/Adjustment` تسمحان بالمنتهي (`enforceExpiryBlock: false`).

## 4. المسارات النشطة ومخرجات `C3-A`
- `web-app/src/`, `web-app/test/`, `web-app/index.html`, `web-app/vite.config.ts`
- `backend-core/src/contracts/openapi-generator.ts`, `backend-core/openapi/mizan-v2.openapi.json`
- `app/src/main/res/values/strings.xml` (`app_name` فقط)، `README.md`, `metadata.json`, `docs/`, `MIZAN_EXECUTION_PROGRESS.md` (`Append-Only`).

## 5. المسارات والملفات المحظورة
- `8.json`، `MizanDatabase.kt`، `ADR_023`، الترحيلات `0001..0021`، `company-accounting`، وإنشاء `AGENTS.md` أو `GEMINI.md`.
- **استبعاد الأرشيف من البحث والتنفيذ:** `aistudio-web/`، `public/assets/aistudio/`، `.aistudio/`.

## 6. الثوابت المعمارية والأرقام الذهبية الحية
- `21` ترحيلاً (`0001..0021`) | `122` جدول `FORCE RLS` | `187` صلاحية (`CANONICAL_PERMISSIONS_187`).
- OpenAPI `3.1.0`: `166` paths / `214` operations | بيان Web V1.0: `33` وحدة | CI: `9 Jobs`.
- `Room v8` (`8.json`, `63` كياناً): `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- صفر أرقام عائمة (`BIGINT/BigInt` و`NUMERIC(18,6)` و`num/den`)؛ `workspaceId ≠ accountingEntityId` دائماً.

## 7. آخر نتيجة تنفيذ محلية معلنة (`REPORTED`)
- **`LOCAL_VERIFIED (C3-A)`:** إغلاق بنود `C3-A` الخمسة محلياً مع فحوص `web-app` و`backend-core` (`typecheck`, `test`, `build`, `sql:audit`, `openapi:generate`) وبانتظار المزامنة اليدوية.
- **قاعدة صدق:** النتائج المحلية لا تُثبت `CI` أو `Browser E2E` أو `Staging` أو الجهاز الفيزيائي حتى تُتحقق عبر GitHub Actions.

## 8. الأدلة الخارجية المرجعية (`docs/EXTERNAL_TRUTH_SNAPSHOT.json`)
- **`Run 112`** (`51151618916`, Commit `9814b64d`): **`9/9 SUCCESS`**.
- **Android XML (`35` حزم):** **`235/235 PASS`** (`0 failed`, `0 errors`, `0 skipped`) — يشمل `B2 (18/18)`، `C1 (16/16)`، `C2 Part 1 (21/21)`، و`C2 Part 2 (26/26`: `7 REST + 14 ViewModel + 5 UI Robolectric`).
- **بصمة `Room v8` (`8.json`):** مطابقة تماماً (`c86a20fe...`) و`public/assets/aistudio/` غير ممسوس (`UNCHANGED`).
- **`Staging` السابق (`EV-002..007`):** Neon PG `17.12` وRailway على خط `Run 82` (`active_p0_count = 0`, `main` `protected=false`).

## 9. شروط قبول الدفعة والاختبارات المطلوبة
- نجاح `web-app` (`typecheck` + `test` + `build` + `dist/sw.js` `NetworkOnly` بدون `/api/`) و`backend-core` (`typecheck` + `build` + `sql:audit` + `openapi:generate` + `test`).
- **بوابة GitHub CI المطلوبة بعد Sync:** نجاح `9/9` (`backend_pg16/17` + `web_app_pwa` + `Playwright E2E` + `:app:assembleDebug` + `235+` Android tests + ثبات `8.json`).

## 10. العوائق والتحفّظات المفتوحة
- **`C3-B` مؤجّل:** تنظيف افتراضات `scale=2` في `backend-core` Zod `.default(2)` وAndroid Kotlin fallback parsers خارج نطاق `C3-A`.
- **`NOT_VERIFIED`:** `C3-A` في CI و`Playwright E2E` و`Staging/Production` والجهاز الفيزيائي `DEVICE_VERIFIED` والطابعة الحرارية.
- **نقص بيئي محلي:** غياب `JDK` و`Android SDK` و`psql` و`Chromium` و`.git` داخل `/app/applet`.

## 11. الخطوة التالية الوحيدة
- إتمام Sync يدوي واحد لمخرجات `C3-A` إلى `main` وتشغيل GitHub Actions `Run 113`.
