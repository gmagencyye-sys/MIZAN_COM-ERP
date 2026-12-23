# MIZANCOM ERP360 — AI Studio Handoff Brief

> ملف إقلاع سريع لمهام `/app/applet` يُقرأ مع `docs/EXTERNAL_TRUTH_SNAPSHOT.json` و`docs/MIZANCOM_ERP360_LIVING_SPEC.md` و`docs/v2_migration/E1_E2_CLOSURE_EVIDENCE_MATRIX.md`.

## 1. المستودع والفرع والمرجع
- **المستودع / الفرع:** `gmagencyye-sys/MIZAN_COM-ERP` / `main`
- **آخر تشغيل أخضر مثبت (`Run 125` — `10/10 SUCCESS`, `0 P0`):** Commit `03e434c86fc066d3da895075bccc6a85fce252c7` (`51462516021`).
- **الدفعة الحالية:** حزمة إغلاق **`Run 126`** النهائية لأدلة **`E1` و`E2`** فوق `Run 125` (صفر نطاق E3؛ جاهز للتقدّم إلى **`Wave E3`** بعد نجاح `Run 126`).

## 2. الدفعة المنجزة محلياً والخطوة القادمة
- **المنجز محلياً (`Run 126 Final E1/E2 Closure Pack`):**
  1. إضافة إثبات Browser E2E حقيقي لـ **`M48` (`Configuration Studio` — E1)** داخل `e2e/batch3-browser-e2e.mjs` (`GET /config`, `PUT /config`, `GET /modules/universal-catalog`, Reload، وتحقق PG المباشر من `configuration_entries` و`audit_logs: configuration.upsert`).
  2. إضافة إثبات Browser E2E حقيقي لـ **`M45` (`ApprovalsInboxView` — E2)** داخل `e2e/batch3-browser-e2e.mjs` (منع Maker غير مغلّف `403`, اعتماد Checker عبر الواجهة, Reload على فلتر `approved`، وتحقق PG المباشر من `approval_instances` `checker <> maker` و`audit_logs: approval.approved`).
  3. إنشاء مصفوفة الأدلة الرسمية `docs/v2_migration/E1_E2_CLOSURE_EVIDENCE_MATRIX.md` (مرجع `file:line` حي لـ `E1` + المحاور الثمانية + `17` وحدة `E2`).
  4. تحديث `EXTERNAL_TRUTH_SNAPSHOT.json`, `LIVING_SPEC.md`, `AI_STUDIO_HANDOFF_BRIEF.md`, و`MIZAN_EXECUTION_PROGRESS.md` بنتيجة **Run 125 (`10/10`)**.
- **الخطوة التالية:** مزامنة يدوية واحدة إلى `main` ← **`Run 126`** ← ثم بدء **`Wave E3`**.

## 3. قرارات المالك المعتمدة
- **`ADR-023` (نافذ مجمّد):** `Kotlin/Compose/Room v8` + `React/TS/Vite/PWA` Online-Only + `Node/Hono/REST /api/v1/Zod/OpenAPI 3.1/Drizzle/PG`.
- **مسودتا `ADR-024 / ADR-025`:** بحالة `DRAFT`؛ `Room v9 + SQLCipher` بحالة `PROPOSED`؛ `TD-06` بحالة `OPEN`.
- **الهوية الرسمية:** `MIZANCOM ERP360` بنمط **Red & Gold Enterprise** (`#881C2D` / `#F2C14E`).

## 4. المسارات النشطة ومخرجات الدفعة
- `e2e/batch3-browser-e2e.mjs` (صفر تعديل على كود الإنتاج).
- `docs/v2_migration/E1_E2_CLOSURE_EVIDENCE_MATRIX.md`.
- `docs/{EXTERNAL_TRUTH_SNAPSHOT.json, AI_STUDIO_HANDOFF_BRIEF.md, MIZANCOM_ERP360_LIVING_SPEC.md}` و`MIZAN_EXECUTION_PROGRESS.md`.

## 5. المسارات والملفات المحظورة
- `app/` (`Kotlin`, `Room v8`, `8.json`)، الترحيلات `0001..0023`، `CANONICAL_PERMISSIONS_187`، `firestore.rules`، `.github/workflows/`، `ADR-023`.
- الأسرار، `debug.keystore.base64`، `company-accounting`، نطاق `E3`، وتشغيل `test:pg`/Docker/Playwright/Gradle محلياً.

## 6. الثوابت المعمارية والأرقام الذهبية الحية
- `23` ترحيلاً (`0001..0023`) | `135` جدول `FORCE RLS` | `187` صلاحية قياسية (صفر #188) | `191` مسار / `245` عملية OpenAPI 3.1.
- السجل الوظيفي (`60` وحدة): `E1: 2, E2: 17, E3: 16, E4: 17, E5: 8` (`M44=E4`, `M57=E5`, `M59=E5`, `M60=E5`).
- بصمة `Room v8` (`8.json`): `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- صفر أرقام عائمة مالياً (`BIGINT/BigInt` و`NUMERIC(18,6)`).

## 7. آخر نتيجة تنفيذ محلية معلنة (`LOCAL_VERIFIED_PENDING_SYNC`)
- **Backend:** `typecheck` + `124/124 PASS` + `build` + `sql:audit` (`23 migrations PASS`) = `EXIT 0`.
- **Web:** `typecheck` + `90/90 PASS` + `build` = `EXIT 0`.
- **E2E & Python3 Checks:** `node --check` (`4/4 .mjs PASS`) + تطابق كل `data-testid` وroute وعمود SQL في `batch3-browser-e2e.mjs` + بصمة `8.json` والوثائق.

## 8. الأدلة الخارجية المرجعية (`docs/EXTERNAL_TRUTH_SNAPSHOT.json`)
- **`Run 125`** (`51462516021` | `03e434c86fc066d3da895075bccc6a85fce252c7`): **`10/10 SUCCESS`, `0 P0`** (`PG16 50/50`, `PG17 50/50`, `Batch 3` مع `M03/M06` بتباين `0.00`).
- **الأرشيف التاريخي:** `Run 120` (`10/10`), `Run 121` (`7/10`), `Run 122` (`10/10`), `Run 123` (`5/10`), `Run 124` (`7/10`).

## 9. شروط قبول الدفعة والاختبارات المطلوبة
- ثبات `Room v8` (`8.json`)، و`187` صلاحية قياسية، و`23` ترحيلاً بلا أي ترحيل جديد.
- اجتياز **`Run 126` (`10/10 SUCCESS`)** في GitHub Actions شاملة مسارَي `M48` و`M45` الجديدَين داخل `Batch 3 Browser E2E`.

## 10. العوائق والتحفّظات المفتوحة
- **`BLOCKED LOCALLY — PENDING GITHUB CI`:** تشغيل `M48/M45` التفاعلي في Playwright ضمن `Run 126`.
- **`BLOCKED — SOURCE NOT FOUND`:** ملف Excel `MIZAN_Functional_Diff_Register_v1.0.1_ADR023_FINAL.xlsx` غير موجود محلياً (تباين `M59` موثق في `OWNER_CONFLICT_DECISION_TABLE.md`).
- **`NOT_VERIFIED`:** `Run 126`، `Staging` على SHA الجديد، الجهاز الفيزيائي، والإنتاج.

## 11. الخطوة التالية الوحيدة
- تنفيذ **مزامنة يدوية واحدة فقط** لحزمة إغلاق **`Run 126`** إلى فرع `main`، وبعد نجاح `10/10` يبدأ التخطيط والتنفيذ لـ **`Wave E3`**.
