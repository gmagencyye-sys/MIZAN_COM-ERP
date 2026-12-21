# MIZANCOM ERP360 — AI Studio Handoff Brief

> ملف إقلاع سريع لمهام `/app/applet` يُقرأ مع `docs/EXTERNAL_TRUTH_SNAPSHOT.json` و`docs/MIZANCOM_ERP360_LIVING_SPEC.md`.

## 1. المستودع والفرع والمرجع
- **المستودع / الفرع:** `gmagencyye-sys/MIZAN_COM-ERP` / `main`
- **Code/CI/Staging Baseline:** `64b0fcb536a232d12f7a374ba005a6b4dc4f5756` (Run 82 — `9/9 PASS`)
- **آخر Commit توثيقي:** `9e8ae3f05d54837f6172272f87725df7882e2f72`
- الـ `HEAD` الفعلي يُقرأ من GitHub فقط لغياب `.git` محلياً داخل `/app/applet`.

## 2. الدفعة القادمة وهدفها المحدد
- **`Batch B2`** (معلّقة على موافقة المالك الصريحة بعد إغلاق بوابة التوثيق).
- **الهدف:** Android Native O2C Cloud UI — Part 2: مرتجعات المبيعات (`M12`)، سندات القبض (`M28`)، والتخصيصات (`M30`) فوق `O2cCloudViewModel` عبر `REST /api/v1` ← `PostgreSQL` بلا أي كتابة في `Room`، مع اختبارات `Robolectric`.

## 3. قرارات المالك المعتمدة
- **`ADR-023` (مجمّد):** `Dual-Native` (`Kotlin/Compose/M3/Room v8` + `React/TS/Vite/PWA` + `Node/Hono/REST /api/v1/Zod/OpenAPI 3.1/Drizzle/PG`) بلا `WebView` أو تكرار ترحيل بالعملاء.
- **الأقفال `CON-01..CON-15` كاملة:** `CON-01` (هرمية `Workspace→AE→LegalEntity→Site`)، **`CON-02`** (Web `Online-Only`)، `CON-03` (نطاق `V1.0..V2.0`)، `CON-04/08/09/12` (قيود المحاسبة والحوكمة والأمان المعتمدة)، `CON-05` (حراس المستودعات)، **`CON-06`** (منع `git commit/push/deploy` والأسرار)، **`CON-07`** (`ServerAiGateway` خادمي `Fail-Closed 503` ومنع الترحيل الآلي بالذكاء)، **`CON-10`** (قفل `Firestore` عن الكتابة المالية)، **`CON-11`** (تجميد `Room v8`)، **`CON-13`** (الحياد العالمي بلا عملة افتراضية مفروضة)، **`CON-14`** (تثبيت بصمة `8.json`)، **`CON-15`** (الترحيلات الأمامية وتطابق العقود).
- **`OD-FEFO-01`:** `O2C` و`Transfer Dispatch` تفعّلان `expiry_policy='BLOCK'`؛ `Purchase Return` و`Negative Count/Adjustment` تسمحان بالمنتهي (`enforceExpiryBlock: false`).

## 4. الملفات والمسارات المسموح بفحصها/تعديلها في `Batch B2`
- `app/src/main/`، `app/src/test/`، و`MIZAN_EXECUTION_PROGRESS.md` (`Append-Only`).

## 5. المسارات والملفات المحظورة
- `8.json`، `MizanDatabase.kt`، `ADR_023`، الترحيلات `0001..0021`، `docs/EXTERNAL_TRUTH_SNAPSHOT.json` (للقراءة فقط)، `company-accounting`، وإنشاء `AGENTS.md` أو `GEMINI.md`.
- **استبعاد الأرشيف من البحث والتنفيذ:** `aistudio-web/`، `public/assets/aistudio/`، `.aistudio/`.

## 6. الثوابت المعمارية والأرقام الذهبية الحية
- `21` ترحيلاً (`0001..0021`) | `122` جدول `FORCE RLS` | `187` صلاحية (`CANONICAL_PERMISSIONS_187`).
- OpenAPI `3.1.0`: `166` paths / `214` operations | بيان Web V1.0: `33` وحدة | CI: `9 Jobs`.
- `Room v8` (`8.json`, `63` كياناً): `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- صفر أرقام عائمة (`BIGINT/BigInt` و`NUMERIC(18,6)` و`num/den`)؛ `workspaceId ≠ accountingEntityId` دائماً.

## 7. آخر نتيجة تنفيذ محلية معلنة (`REPORTED`)
- **`REPORTED`:** تأسيس الملفات المرجعية الثلاثة داخل `docs/` (`JSON_OK`، `BYTE_EXACT_MATCH`، `60/60` صفاً لـ `M01..M60`، و`33/33` لبيان الويب) وتحديث `MIZAN_EXECUTION_PROGRESS.md`.
- **قاعدة صدق:** تقارير Gemini المحلية بوسم `REPORTED` لا تُثبت وحدها `CI` أو `Staging` أو الجهاز الفعلي.

## 8. الأدلة الخارجية المرجعية (`docs/EXTERNAL_TRUTH_SNAPSHOT.json`)
- البوابة `STAGING-P0-0021-RAILWAY-DEPLOY`: **`ACCEPTED`** | **`active_p0_count = 0`**.
- **`EV-001`** (`TEST_VERIFIED`): Run 82 (`50707225284`) `9/9 PASS`.
- **`EV-002`** (`LIVE_VERIFIED`): Neon PG `17.12` — `0021` (`sha256: 350cfbba76ad3ee0c3e6bff5dfdc21ce8a645edc31dc701f53c03f7f87a9c5f9`)، مطابقة `20/20` السابقة.
- **`EV-003`** (`SECURITY_VERIFIED`): `122` `FORCE RLS` + `item_batch_movements` (`ENABLE+FORCE RLS` ومُشغّلين `Append-Only`).
- **`EV-004`** (`SECURITY_VERIFIED`): `DELETE/TRUNCATE/BYPASSRLS = false` لـ `mizan_app` و`mizan_internal`.
- **`EV-005`/`EV-006`** (`LIVE_VERIFIED`): Railway `3d1cb8ef-0513-490c-999a-807fd071e7eb` `SUCCESS` مطابق لـ `64b0fcb5`، `1/1` replica، و`GET /api/v1/health` HTTP `200`.
- **`EV-007`** (`LIVE_VERIFIED`): `branches/main` `protected=false`، فرض فحوص الحالة `off`.
- **ممنوع** تحويل أي تقرير محلي إلى `LIVE_VERIFIED`.

## 9. شروط قبول الدفعة والاختبارات المطلوبة
- لـ `Batch B2`: صفر كتابة في `Room` بوضع `CLOUD`؛ تمرير `accountingEntityId` و`userUid` الحقيقيين؛ حماية Coroutines وRTL/LTR؛ فحص استاتيكي صارم لـ Kotlin محلياً.
- **بوابة GitHub CI المطلوبة:** نجاح `9/9` (`:app:assembleDebug` + `Robolectric` + ثبات بصمة `8.json` + عدم كسر `backend_pg16/17` و`web_app_pwa` و`E2E` و`docker`).

## 10. العوائق والتحفّظات المفتوحة
- **`P1`:** حماية فرع `main` غير مفعّلة (`BLOCKED_OPTIONAL`)؛ تحفّظا اختبار تزامن `Batch B0` (حاجز يعترض `inventory_fifo_layers` قبل `item_batches`، وحارس `DATABASE_URL` بصيغة `denylist` لا `allowlist`).
- **`NOT_VERIFIED`:** `Firebase` الحي / Hosting / تسجيل تطبيق Android (المتحقق Emulator `7/7`)، أسرار GitHub، الجهاز الفيزيائي `DEVICE_VERIFIED`، الطابعة الحرارية، وعدّاد `Robolectric` (`test_counts: null`).
- **نقص بيئي محلي:** غياب `JDK` و`psql` و`Chromium` و`.git` داخل `/app/applet`.

## 11. الخطوة التالية الوحيدة
- إغلاق بوابة التوثيق للمزامنة اليدوية، ثم انتظار قرار المالك الصريح لفتح **`Batch B2`**.
