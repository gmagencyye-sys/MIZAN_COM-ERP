# MIZANCOM ERP360 — AI Studio Handoff Brief

> ملف إقلاع سريع لمهام `/app/applet` يُقرأ مع `docs/EXTERNAL_TRUTH_SNAPSHOT.json` و`docs/MIZANCOM_ERP360_LIVING_SPEC.md` و`docs/v2_migration/E1_E2_CLOSURE_EVIDENCE_MATRIX.md`.

## 1. المستودع والفرع والمرجع
- **المستودع / الفرع:** `gmagencyye-sys/MIZAN_COM-ERP` / `main`
- **آخر تشغيل أخضر كامل (`Run 125` — `10/10 SUCCESS`, `0 P0`):** Commit `03e434c86fc066d3da895075bccc6a85fce252c7` (`51462516021`).
- **آخر تشغيل مرصود (`Run 126` — `9/10 FAILURE`):** Commit `2000b1d1ba0a25148ee09ae7c5048561c14cd2d3` (`51467025765`) — نجحت 9 وظائف وفشلت فقط `Real Browser Batch 3 Final V1.0 E2E` عند `e2e/batch3-browser-e2e.mjs:1634` (`undefined.trim()` في `GovernanceRbacView.tsx:57`).

## 2. الإصلاح المنجز في VM والخطوة القادمة
- **حزمة التحضير لـ `Run 127` (معلّقة لمراجعة المالك — صفر نطاق `E3`):**
  1. **`M55` (`mizanApiClient.ts:164-200,1476-1525`):** تطبيع عقد `/audit-events` بصرامة Fail-Closed (`action/entity_table/entity_id/created_at_utc` ← `action_type/target_table/target_id/created_at`) مع الحفاظ الكامل على عقد الخادم/Android (`GovernanceCloudViewModel.kt`) واختبارات PG، وإضافة `web-app/test/audit-events-wire-normalization.test.ts` وتحقق المتصفح (`GovernanceRbacView` search + pagination في `batch3-browser-e2e.mjs`).
  2. **`M45` (`e2e/batch3-browser-e2e.mjs`):** إثبات `403` لـ Accountant، وإضافة Maker (`admin` يملك `approval.approve`) لإثبات **`409 SELF_APPROVAL_FORBIDDEN`** وبقاء الطلب `pending` في PG، ثم اعتماد Checker عبر الواجهة (`checker_user_id <> maker_user_id`).
  3. **`M48` (`ConfigurationStudioView.tsx` + `e2e/batch3-browser-e2e.mjs`):** تحديث فعلي من `STANDARD` إلى `EXTENDED_UNIVERSAL` عبر UI والتحقق من بقائه بعد `reload()` في UI وREST (`/config/resolve`) و`configuration_entries` و`audit_logs`.
- **الخطوة التالية:** مراجعة المالك واعتماد الرفع لتشغيل **`Run 127`** (ممنوع بدء `Wave E3` قبل نجاح `10/10`).

## 3. قرارات المالك المعتمدة
- **`ADR-023` (نافذ مجمّد):** `Kotlin/Compose/Room v8` + `React/TS/Vite/PWA` Online-Only + `Node/Hono/REST /api/v1/Zod/OpenAPI 3.1/Drizzle/PG`.
- **مسودتا `ADR-024 / ADR-025`:** بحالة `DRAFT`؛ `Room v9 + SQLCipher` بحالة `PROPOSED`؛ `TD-06` بحالة `OPEN`.
- **الهوية الرسمية:** `MIZANCOM ERP360` بنمط **Red & Gold Enterprise** (`#881C2D` / `#F2C14E`).

## 4. المسارات المعدّلة في التحضير الحالي
- `web-app/src/api/mizanApiClient.ts`, `web-app/src/components/GovernanceRbacView.tsx`, `web-app/src/components/settings/ConfigurationStudioView.tsx`, `web-app/src/App.tsx`.
- `web-app/test/audit-events-wire-normalization.test.ts`, `backend-core/test-pg/wave3-v1-operational-closure.test.ts`, `e2e/batch3-browser-e2e.mjs`.
- `docs/{v2_migration/E1_E2_CLOSURE_EVIDENCE_MATRIX.md, EXTERNAL_TRUTH_SNAPSHOT.json, AI_STUDIO_HANDOFF_BRIEF.md, MIZANCOM_ERP360_LIVING_SPEC.md}` و`MIZAN_EXECUTION_PROGRESS.md`.

## 5. المسارات والملفات المحظورة
- `app/` (`Kotlin`, `Room v8`, `8.json`)، الترحيلات `0001..0023`، `CANONICAL_PERMISSIONS_187`، `firestore.rules`، `.github/workflows/`، `package.json`/`package-lock.json`، `ADR-023`، root `AGENTS.md`/`GEMINI.md`.
- الأسرار، `debug.keystore.base64`، `company-accounting`، ونطاق `Wave E3`.

## 6. الثوابت المعمارية والأرقام الذهبية الحية
- `23` ترحيلاً (`0001..0023`) | `135` جدول `FORCE RLS` | `187` صلاحية قياسية (صفر #188) | `191` مسار / `245` عملية OpenAPI 3.1.
- السجل الوظيفي (`60` وحدة): `E1: 2, E2: 17, E3: 16, E4: 17, E5: 8` (`M44=E4`, `M57=E5`, `M59=E5`, `M60=E5`).
- بصمة `Room v8` (`8.json`): `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (ثابتة ومتطابقة).
- صفر أرقام عائمة مالياً (`BIGINT/BigInt` و`NUMERIC(18,6)`).

## 7. نتائج التحقق الحالية في VM وحدوده الصادقة
- **`VM_VERIFIED_PENDING_GITHUB_CI`:** `sql:audit` (`23 migrations PASS` عبر Node 22 `--experimental-strip-types`) + `node --check` (`4/4 .mjs PASS`) + تطابق `data-testid` و`Room v8` SHA-256.
- **`BLOCKED` داخل VM:** `npm ci` (`registry.npmjs.org`) و`Docker PG` (`registry-1.docker.io`) محجوبان بقيود DNS/الشبكة في VM (لا تتوفر `node_modules` أو صور PG محلياً).

## 8. الأدلة الخارجية المرجعية (`docs/EXTERNAL_TRUTH_SNAPSHOT.json`)
- **`Run 125`** (`51462516021` | `03e434c8`): **`10/10 SUCCESS`, `0 P0`** (`PG16 50/50`, `PG17 50/50`, `Batch 3` بتباين `0.00`).
- **`Run 126`** (`51467025765` | `2000b1d1`): **`9/10 FAILURE`** (نجحت 9 وظائف؛ فشلت `Batch 3` فقط عند `:1634` بسبب عقد `/audit-events`).

## 9. شروط قبول الدفعة والاختبارات المطلوبة
- ثبات `Room v8` (`8.json`)، و`187` صلاحية قياسية، و`23` ترحيلاً، و`0.00` تباين في التسويات الخمس.
- اجتياز **`Run 127` (`10/10 SUCCESS`)** في GitHub Actions شاملة `M55`, `M45 (403 + 409 SELF_APPROVAL_FORBIDDEN + Checker)`, و`M48`.

## 10. العوائق والتحفّظات المفتوحة
- **`BLOCKED` في VM:** تشغيل `npm ci` / `tsc` / `vitest/node:test` / `test:pg` / `Playwright` داخل VM بسبب حجب `registry.npmjs.org` و`registry-1.docker.io`.
- **`BLOCKED — SOURCE NOT FOUND`:** ملف Excel `MIZAN_Functional_Diff_Register_v1.0.1_ADR023_FINAL.xlsx` غير موجود محلياً.
- **`NOT_VERIFIED`:** `Run 127 CI`، `Staging`، `Live Firestore`، الجهاز الفيزيائي، الطابعة، والإنتاج.

## 11. الخطوة التالية الوحيدة
- توقّف لمراجعة المالك (`Review Changes`) والاعتماد اليدوي للرفع وتشغيل **`Run 127`**؛ وبعد نجاح `10/10` يبدأ التخطيط لـ **`Wave E3`**.
