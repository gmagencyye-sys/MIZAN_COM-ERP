# MIZANCOM ERP360 — AI Studio Handoff Brief

> ملف إقلاع سريع لمهام `/app/applet` يُقرأ مع `docs/EXTERNAL_TRUTH_SNAPSHOT.json` و`docs/MIZANCOM_ERP360_LIVING_SPEC.md`.

## 1. المستودع والفرع والمرجع
- **المستودع / الفرع:** `gmagencyye-sys/MIZAN_COM-ERP` / `main`
- **آخر خط أساس أخضر (`Run 122` — `10/10 SUCCESS`):** Commit `c740e6a024375feff748f1fbb73712d56206ed93` (`51417876904`).
- **آخر تشغيل مرصود (`Run 124` — `7/10 FAILURE`, `0 P0`):** Commit `3a48e5a33df89e8fc9522dc9b4144549486a482a` (`51457514692`).
- **الحالة الحالية:** إصلاح جراحي لـ **`Run 125`** فوق `Run 124` (صفر نطاق E3؛ `Run 123` محفوظ تاريخياً `5/10 FAILURE`).

## 2. الدفعة المنجزة محلياً والخطوة القادمة
- **المنجز محلياً (`Run 125 Final Merged Surgical Repair`):**
  1. إصلاح عمود SQL في موضعَي `accounting_entity_party_links`: `party_identity_id → workspace_party_id` في `wave-e1-universal-foundation.pg.test.ts:809` و`e2e/batch3-browser-e2e.mjs:1797` (مع إبقاء حقل REST `party_identity_id` سليماً).
  2. إثبات وإصلاح السبب الجذري لخطأ `.trim()` في `batch3`: عدم تطابق عقد `v_trial_balance` (`debit_minor/credit_minor/net_base_minor`) مع `TrialBalanceRow` (`total_debit_minor/total_credit_minor/net_minor`) عند تركيب `JournalLedgerView.tsx:1611 → monetary.ts:65`؛ أضيف `normalizeTrialBalanceRow` (Fail-Closed) في `mizanApiClient.ts` + اختبار ارتداد `trial-balance-wire-normalization.test.ts`.
  3. توسيع `attachDiagnostics` في `e2e/batch3-browser-e2e.mjs` لطباعة مقتطف `stack` معقّم (حد أقصى `8` إطارات بلا أسرار/ترويسات) مع إبقاء محددات M03/M06 سليمة.
  4. توثيق تباين `M59`: Excel الخارجي `B63 = A4 Printing`, `C63 = Post-V1.0 / V1.x` (غير موجود محلياً) مقابل الموجة المعتمدة `E5` والترحيل `0023` (`A4 Printing & Stationery Layouts`).
- **الخطوة التالية:** مزامنة يدوية واحدة إلى `main` ← تشغيل GitHub Actions **`Run 125`**.

## 3. قرارات المالك المعتمدة
- **`ADR-023` (نافذ مجمّد):** `Kotlin/Compose/Room v8` + `React/TS/Vite/PWA` Online-Only + `Node/Hono/REST /api/v1/Zod/OpenAPI 3.1/Drizzle/PG`.
- **مسودتا `ADR-024 / ADR-025`:** بحالة `DRAFT`؛ `Room v9 + SQLCipher` بحالة `PROPOSED`؛ `TD-06` بحالة `OPEN`.
- **الهوية الرسمية:** `MIZANCOM ERP360` بنمط **Red & Gold Enterprise** (`#881C2D` / `#F2C14E`).

## 4. المسارات النشطة ومخرجات الدفعة
- `backend-core/test-pg/wave-e1-universal-foundation.pg.test.ts`، `e2e/batch3-browser-e2e.mjs`.
- `web-app/src/api/mizanApiClient.ts`، `web-app/test/trial-balance-wire-normalization.test.ts`.
- التوثيق الموحّد: `docs/{EXTERNAL_TRUTH_SNAPSHOT.json, AI_STUDIO_HANDOFF_BRIEF.md, MIZANCOM_ERP360_LIVING_SPEC.md, v2_migration/OWNER_CONFLICT_DECISION_TABLE.md}` و`MIZAN_EXECUTION_PROGRESS.md`.

## 5. المسارات والملفات المحظورة
- `app/` (`Kotlin`, `Room v8`, `8.json`)، الترحيلات `0001..0022`، `CANONICAL_PERMISSIONS_187`، `firestore.rules`، `.github/workflows/`، `ADR-023`.
- `pg-e2-repository.ts` (`409 BASE_CURRENCY_NOT_CONFIGURED`)، `debug.keystore.base64`، `company-accounting`، `E3`، و`test:pg`/Docker/Playwright/Gradle محلياً.

## 6. الثوابت المعمارية والأرقام الذهبية الحية
- `23` ترحيلاً (`0001..0023`) | `135` جدول `FORCE RLS` | `187` صلاحية قياسية (صفر #188) | `191` مسار / `245` عملية OpenAPI 3.1.
- السجل الوظيفي (`60` وحدة): `E1: 2, E2: 17, E3: 16, E4: 17, E5: 8` (`M44=E4`, `M57=E5`, `M59=E5`, `M60=E5`).
- بصمة `Room v8` (`8.json`): `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- صفر أرقام عائمة مالياً (`BIGINT/BigInt` و`NUMERIC(18,6)`).

## 7. آخر نتيجة تنفيذ محلية معلنة (`LOCAL_VERIFIED_PENDING_SYNC`)
- **Backend:** `typecheck` + `124/124 PASS` + `build` + `sql:audit` (`23 migrations PASS`) + `tsc` لملف `wave-e1` = `EXIT 0`.
- **Web:** `typecheck` + `90/90 PASS` (شاملة اختبار ارتداد `TrialBalance` و`JournalLedgerView`) + `build` = `EXIT 0`.
- **E2E & Python3 Checks:** `node --check` (`4/4 .mjs PASS`) + فحص SQL-aware لعمود `workspace_party_id` وبصمة `8.json` والوثائق.

## 8. الأدلة الخارجية المرجعية (`docs/EXTERNAL_TRUTH_SNAPSHOT.json`)
- **`Run 122`** (`51417876904` | `c740e6a024375feff748f1fbb73712d56206ed93`): **`10/10 SUCCESS`**.
- **`Run 123`** (`51451215825` | `a8b8d4f0fb51722b24cd72b95e2d940ee4c566c9`): **`5/10 FAILURE`, `0 P0`**.
- **`Run 124`** (`51457514692` | `3a48e5a33df89e8fc9522dc9b4144549486a482a`): **`7/10 FAILURE`, `0 P0`** (نجحت O2C/P2P/Docker23/Android/Web/Mobile/Firestore).

## 9. شروط قبول الدفعة والاختبارات المطلوبة
- ثبات `Room v8` (`8.json`)، و`187` صلاحية قياسية، وبقاء RLS و`409 BASE_CURRENCY_NOT_CONFIGURED` Fail-Closed.
- اجتياز **`Run 125` (`10/10 SUCCESS`)** في GitHub Actions شاملة `PG16/PG17` و`Batch 3 Browser E2E` (مع `M03/M06` و`JournalLedgerView`).

## 10. العوائق والتحفّظات المفتوحة
- **`BLOCKED LOCALLY — PENDING GITHUB CI`:** اختبارات `PG16/PG17` الحية (`test:pg`) و`Browser E2E` التفاعلي على التعديلات الحالية.
- **`BLOCKED — SOURCE NOT FOUND`:** ملف Excel `MIZAN_Functional_Diff_Register_v1.0.1_ADR023_FINAL.xlsx` غير موجود داخل `/app/applet` (تباين `M59` موثق بشفافية).
- **`NOT_VERIFIED`:** تشغيل `Run 125`، وStaging على SHA الجديد، والأجهزة الفيزيائية، والإنتاج.

## 11. الخطوة التالية الوحيدة
- تنفيذ **مزامنة يدوية واحدة فقط** لإصلاحات **`Run 125`** إلى فرع `main` والانتظار لنتيجة GitHub Actions `Run 125`.
