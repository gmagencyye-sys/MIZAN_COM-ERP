# MIZANCOM ERP360 — AI Studio Handoff Brief

> ملف إقلاع سريع لمهام `/app/applet` يُقرأ مع `docs/EXTERNAL_TRUTH_SNAPSHOT.json` و`docs/MIZANCOM_ERP360_LIVING_SPEC.md`.

## 1. المستودع والفرع والمرجع
- **المستودع / الفرع:** `gmagencyye-sys/MIZAN_COM-ERP` / `main`
- **آخر Commit محقق عبر CI (`Run 113` — `9/9 PASS`):** `ebdcf818d848fd127bd91afd6c9bf87583fefea6` (`run_id: 51174440348`)
- **التعديل المحلي غير المزامَن بعد:** التصحيح الجراحي لما بعد `Run 113` (موجّه إلى `Run 114`).
- الـ `HEAD` الفعلي يُقرأ من GitHub فقط لغياب `.git` محلياً داخل `/app/applet`.

## 2. الدفعة المنجزة محلياً والخطوة القادمة
- **المنجز محلياً (لأجل `Run 114`):** إغلاق `CON-13` الجراحي في `O2cWorkspaceView.tsx` (`uomScale` `null` مع اختيار صريح `0..6`، و`tax_rate_bps` `number | null` مع خيار فارغ ثم الضرائب النشطة ثم `0%` صريح وحساب إجمالي `Fail-Closed`)، وقصر `tenantContext.currencyScale` في `Batch3Shared.resolveCurrencyScale` على العملة الأساسية، وتحديث `e2e/o2c-browser-e2e.mjs` لاختيار `inv-line-tax-select-0 = "0"` صراحةً.
- **الخطوة التالية:** Sync يدوي واحد إلى `main` ← تحقق CI (`Run 114` `9/9`)، ثم انتظار قرار المالك لمهمة `C3-Brand` و`C3-B`.

## 3. قرارات المالك المعتمدة
- **`ADR-023` (مجمّد):** `Dual-Native` (`Kotlin/Compose/M3/Room v8` + `React/TS/Vite/PWA` + `Node/Hono/REST /api/v1/Zod/OpenAPI 3.1/Drizzle/PG`) بلا `WebView` أو تكرار ترحيل بالعملاء.
- **الأقفال `CON-01..CON-15` كاملة:** `CON-01` (`Workspace→AE→LegalEntity→Site`)، **`CON-02`** (Web `Online-Only`)، `CON-03` (`V1.0..V2.0`)، `CON-04/08/09/12`، `CON-05`، **`CON-06`** (منع `git commit/push/deploy` والأسرار)، **`CON-07`** (`ServerAiGateway` `Fail-Closed 503` ومنع الترحيل الآلي بالذكاء)، **`CON-10`** (قفل `Firestore`)، **`CON-11/14`** (تجميد `Room v8` وبصمة `8.json`)، **`CON-13`** (الحياد العالمي بلا عملة أو مقياس أو ضريبة افتراضية مفروضة)، **`CON-15`** (الترحيلات الأمامية وتطابق العقود).
- **`OD-FEFO-01`:** `O2C` و`Transfer Dispatch` تفعّلان `expiry_policy='BLOCK'`؛ `Purchase Return` و`Negative Count/Adjustment` تسمحان بالمنتهي (`enforceExpiryBlock: false`).

## 4. المسارات النشطة ومخرجات التصحيح الجراحي (`Run 114`)
- `web-app/src/components/o2c/O2cWorkspaceView.tsx`, `web-app/src/components/batch3/Batch3Shared.tsx`, `web-app/test/c3a-hardening-and-wiring.test.ts`
- `e2e/o2c-browser-e2e.mjs` (إضافة اختيار صريح `inv-line-tax-select-0 = "0"`)
- `docs/EXTERNAL_TRUTH_SNAPSHOT.json`, `docs/AI_STUDIO_HANDOFF_BRIEF.md`, `docs/MIZANCOM_ERP360_LIVING_SPEC.md`, `MIZAN_EXECUTION_PROGRESS.md` (`Append-Only`).

## 5. المسارات والملفات المحظورة
- `8.json`، `MizanDatabase.kt`، `app/`، `backend-core/`، `ADR_023`، الترحيلات `0001..0021`، `firestore.rules`، `.github/`، `company-accounting`، وإنشاء `AGENTS.md` أو `GEMINI.md`.
- **استبعاد الأرشيف من البحث والتنفيذ:** `aistudio-web/`، `public/assets/aistudio/`، `.aistudio/`.

## 6. الثوابت المعمارية والأرقام الذهبية الحية
- `21` ترحيلاً (`0001..0021`) | `122` جدول `FORCE RLS` | `187` صلاحية (`CANONICAL_PERMISSIONS_187`).
- OpenAPI `3.1.0`: `166` paths / `214` operations | بيان Web V1.0: `33` وحدة | CI: `9 Jobs`.
- `Room v8` (`8.json`, `63` كياناً): `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- صفر أرقام عائمة (`BIGINT/BigInt` و`NUMERIC(18,6)` و`num/den`)؛ `workspaceId ≠ accountingEntityId` دائماً.

## 7. آخر نتيجة تنفيذ محلية معلنة (`REPORTED`)
- **`LOCAL_VERIFIED` (التصحيح الجراحي `Run 114`):** تشغيل واجتياز `web-app` (`typecheck`, `test`, `build`) و`backend-core` (`typecheck`, `test`, `build`, `sql:audit`) و`node --check e2e/o2c-browser-e2e.mjs` وبانتظار المزامنة اليدوية.
- **قاعدة صدق:** النتائج المحلية لا تُثبت `CI` أو `Browser E2E` أو `Staging` أو الجهاز الفيزيائي حتى تُتحقق عبر GitHub Actions.

## 8. الأدلة الخارجية المرجعية (`docs/EXTERNAL_TRUTH_SNAPSHOT.json`)
- **`Run 113`** (`51174440348`, Commit `ebdcf818`): **`9/9 SUCCESS`** (`C3-A` مدمج ومُحقّق عبر CI).
- **Android XML (`35` حزم):** **`235/235 PASS`** (`0 failed`, `0 errors`, `0 skipped`)؛ **Web:** **`74/74 PASS`**؛ **Backend:** **`107/107 PASS`**.
- **بصمة `Room v8` (`8.json`):** مطابقة تماماً (`c86a20fe...`) و`public/assets/aistudio/` غير ممسوس (`UNCHANGED`).
- **`Staging` على `HEAD` الحالي:** `NOT_VERIFIED` (آخر تحقق حي قديم يعود إلى `Run 82`).

## 9. شروط قبول الدفعة والاختبارات المطلوبة
- نجاح `web-app` (`typecheck` + `test` + `build` + تغطية اختبارات التراجع لـ `uomScale`, `tax_rate_bps`, `resolveCurrencyScale`) و`backend-core` (`typecheck` + `test` + `build` + `sql:audit`) و`node --check e2e/o2c-browser-e2e.mjs`.
- **بوابة GitHub CI المطلوبة بعد Sync (`Run 114`):** نجاح `9/9` (`backend_pg16/17` + `web_app_pwa` + `Real Browser O2C E2E` + `Playwright Batch3 E2E` + `:app:assembleDebug` + `235` Android tests + ثبات `8.json`).

## 10. العوائق والتحفّظات المفتوحة
- **`NOT_VERIFIED`:** تصحيحات `Run 114` في CI و`Playwright E2E`، Staging على Commit `ebdcf818`، Google Sign-In Provider الحقيقي، النسخ والاستعادة E2E، الجهاز الفيزيائي `DEVICE_VERIFIED`، والإنتاج.
- **نقص بيئي محلي:** غياب `JDK` و`Android SDK` و`psql` و`Chromium` و`.git` داخل `/app/applet`.

## 11. الخطوة التالية الوحيدة
- إتمام Sync يدوي واحد لمخرجات التصحيح الجراحي إلى `main` وتشغيل GitHub Actions `Run 114`.
