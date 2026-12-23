# MIZANCOM ERP360 — AI Studio Handoff Brief

> ملف إقلاع سريع لمهام `/app/applet` يُقرأ مع `docs/EXTERNAL_TRUTH_SNAPSHOT.json` و`docs/MIZANCOM_ERP360_LIVING_SPEC.md`.

## 1. المستودع والفرع والمرجع
- **المستودع / الفرع:** `gmagencyye-sys/MIZAN_COM-ERP` / `main`
- **آخر خط أساس أخضر (`Run 122` — `10/10 SUCCESS`):** Commit `c740e6a024375feff748f1fbb73712d56206ed93` (`51417876904`).
- **آخر تشغيل مرصود (`Run 123` — `5/10 FAILURE`, `0 P0`):** Commit `a8b8d4f0fb51722b24cd72b95e2d940ee4c566c9` (`51451215825`).
- **الحالة الحالية:** إصلاح جراحي لـ **`Run 124`** فوق `Run 123` (صفر نطاق E3).

## 2. الدفعة المنجزة محلياً والخطوة القادمة
- **المنجز محلياً (`Run 124 Surgical CI Repair & E1/E2 Closure`):**
  1. تحديث عدّاد الترحيلات `22 → 23` (مع فحص `0022` في `[21]` و`0023` في `[22]`) في: `e2e/o2c-browser-e2e.mjs` و`e2e/p2p-browser-e2e.mjs` و`e2e/batch3-browser-e2e.mjs`.
  2. إصلاح fixture اختبار `backend-core/test-pg/wave-e1-universal-foundation.pg.test.ts` (زرع `currencies`/`fiscal_periods`/`ledger_accounts`/`posting_maps` لـ `aeA` + منشأة `aeNoCurr` بلا عملة أساس) دون إضعاف `resolveControlAccountAndCurrencyForLink`، مع إثبات M03 (دفتر + قيد مرتبط + عكس) وM06 (`201`) وحالة سلبية `409 BASE_CURRENCY_NOT_CONFIGURED`.
  3. إضافة فحص Browser E2E حقيقي لـ `M03` (Named Journals) و`M06` (Unified Parties) داخل `e2e/batch3-browser-e2e.mjs` (UI → REST → PG → Reload).
  4. تدقيق مصدر `M59`: ملف `.xlsx` غير موجود محلياً (`BLOCKED — SOURCE NOT FOUND`)؛ موثّق كـ `A4 Printing` في `docs/governance/MIZAN_Functional_Diff_Register_v1.0.2_ADR023_Run49.md:108`.
- **الخطوة التالية:** مزامنة يدوية واحدة إلى `main` ← تشغيل GitHub Actions **`Run 124`**.

## 3. قرارات المالك المعتمدة
- **`ADR-023` (نافذ مجمّد):** `Kotlin/Compose/Room v8` + `React/TS/Vite/PWA` Online-Only + `Node/Hono/REST /api/v1/Zod/OpenAPI 3.1/Drizzle/PG`.
- **مسودتا `ADR-024 / ADR-025`:** بحالة `DRAFT`؛ `Room v9 + SQLCipher` بحالة `PROPOSED`؛ `TD-06` بحالة `OPEN`.
- **الهوية الرسمية:** `MIZANCOM ERP360` بنمط **Red & Gold Enterprise** (`#881C2D` / `#F2C14E`).

## 4. المسارات النشطة ومخرجات الدفعة
- `e2e/{o2c-browser-e2e.mjs, p2p-browser-e2e.mjs, batch3-browser-e2e.mjs}`
- `backend-core/test-pg/wave-e1-universal-foundation.pg.test.ts`
- التوثيق: `docs/v2_migration/OWNER_CONFLICT_DECISION_TABLE.md`, `docs/{EXTERNAL_TRUTH_SNAPSHOT.json, AI_STUDIO_HANDOFF_BRIEF.md}`, `MIZAN_EXECUTION_PROGRESS.md`.

## 5. المسارات والملفات المحظورة
- `app/` بالكامل (`Kotlin`, `MizanDatabase.kt`, `8.json`)، الترحيلات `0001..0022`، `CANONICAL_PERMISSIONS_187`، `firestore.rules`، `.github/workflows/`، `pg-e2-repository.ts` (Fail-Closed).
- `FULL_60_MODULE_CATALOG`، `debug.keystore.base64`، `AGENTS.md`/`GEMINI.md`، `company-accounting`، وأي نطاق `E3`.
- حظر تشغيل `test:pg` أو Docker أو Playwright أو Gradle محلياً.

## 6. الثوابت المعمارية والأرقام الذهبية الحية
- `23` ترحيلاً (`0001..0023`) | `135` جدول `FORCE RLS` | `187` صلاحية قياسية (صفر #188) | `191` مسار / `245` عملية OpenAPI 3.1.
- السجل الوظيفي (`60` وحدة): `E1: 2, E2: 17, E3: 16, E4: 17, E5: 8` (`M44=E4`, `M57=E5`, `M59=E5`, `M60=E5`).
- بصمة `Room v8` (`8.json`): `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- صفر أرقام عائمة مالياً (`BIGINT/BigInt` و`NUMERIC(18,6)`).

## 7. آخر نتيجة تنفيذ محلية معلنة (`LOCAL_VERIFIED_PENDING_SYNC`)
- **Backend:** `typecheck` + `124/124 PASS` + `build` + `sql:audit` (`23 migrations PASS`) = `EXIT 0`.
- **Web:** `typecheck` + `88/88 PASS` + `build` = `EXIT 0`.
- **E2E Syntax & Static Check:** `node --check` على `e2e/*.mjs` (`4/4 PASS`) + تطابق `data-testid` ومسارات `e2-routes.ts`.

## 8. الأدلة الخارجية المرجعية (`docs/EXTERNAL_TRUTH_SNAPSHOT.json`)
- **`Run 122`** (`51417876904` | `c740e6a024375feff748f1fbb73712d56206ed93`): **`10/10 SUCCESS`**.
- **`Run 123`** (`51451215825` | `a8b8d4f0fb51722b24cd72b95e2d940ee4c566c9`): **`5/10 FAILURE`, `0 P0`**.

## 9. شروط قبول الدفعة والاختبارات المطلوبة
- ثبات `Room v8` (`8.json`)، و`187` صلاحية قياسية، وبقاء `resolveControlAccountAndCurrencyForLink` Fail-Closed.
- اجتياز **`Run 124` (`10/10 SUCCESS`)** في GitHub Actions شاملة `PG16/PG17` و`O2C/P2P/Batch3 Browser E2E` مع تغطية `M03/M06`.

## 10. العوائق والتحفّظات المفتوحة
- **`BLOCKED LOCALLY — PENDING GITHUB CI`:** اختبارات `PG16/PG17` الحية (`test:pg`) و`Browser E2E` التفاعلي على التعديلات الحالية.
- **`BLOCKED — SOURCE NOT FOUND`:** ملف `MIZAN_Functional_Diff_Register_v1.0.1_ADR023_FINAL.xlsx` غير متوفر محلياً.
- **`NOT_VERIFIED`:** تشغيل `Run 124`، وStaging على SHA الجديد، والأجهزة الفيزيائية، والإنتاج.

## 11. الخطوة التالية الوحيدة
- تنفيذ **مزامنة يدوية واحدة فقط** لإصلاحات **`Run 124`** إلى فرع `main` والانتظار لنتيجة GitHub Actions `Run 124`.
