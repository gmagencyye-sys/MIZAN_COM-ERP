# MIZANCOM ERP360 — AI Studio Handoff Brief

> ملف إقلاع سريع لمهام `/app/applet` يُقرأ مع `docs/EXTERNAL_TRUTH_SNAPSHOT.json` و`docs/MIZANCOM_ERP360_LIVING_SPEC.md`.

## 1. المستودع والفرع والمرجع
- **المستودع / الفرع:** `gmagencyye-sys/MIZAN_COM-ERP` / `main`
- **آخر خط أساس ناجح مثبت (`Run 122` — `10/10 SUCCESS`):** Commit `c740e6a024375feff748f1fbb73712d56206ed93` (`51417876904`).
- **المرجع التاريخي (`Run 120` — `10/10 SUCCESS`):** Commit `d3037701ff4ba9675879f58a756a6677e635c628` (`51220038080`).
- **الحالة الحالية:** إغلاق **E1 Evidence-Based Closure + E2 Full Completion** محلياً لاستهداف **`10/10`** في **Run 123**.

## 2. الدفعة المنجزة محلياً والخطوة القادمة
- **المنجز محلياً (`E1 Closure + E2 Completion` — بلا أي نطاق E3):**
  1. **تصحيح السجل الوظيفي (`E1`):** تفعيل جميع المحاور الستة (`implemented, enabled, entitled, authorized, released, quota_available`)، تصحيح 11 تبديلاً بين الموجات، استعادة `M59` (`A4 Printing & Stationery Layouts`, `E5`)، وضبط `M03.canonical_path = "/journals"`.
  2. **ترحيل `0023` وواجهات Backend (`E2`):** إضافة `0023_e1_registry_sync_and_e2_completion.sql` لجدول `public.journals` بـ `ENABLE + FORCE RLS` و`REVOKE TRUNCATE` وعمود `journal_id` في `journal_entries` ومزامنة 60 وحدة، وتحديث OpenAPI (`191` مساراً / `245` عملية).
  3. **إكمال واجهة الويب (`E2`):**
     - `JournalLedgerView.tsx`: اختيار الدفتر المسمّى `M03`، لوحة إدارة الدفاتر، حمولة `PostJournalEntryPayloadSchema` الموقّعة (`amount_minor`)، عكس القيود اليومية، وإزالة أي عملة افتراضية ثابتة (`CON-13`).
     - `FinancialReportsView.tsx`: تبويب `supplier_statement`، جداول تفصيل الإيرادات والمصروفات والأصول والالتزامات وحقوق الملكية، وتسميات وصول `<label>` واضحة.
     - `UnifiedPartiesView.tsx` (`M06`) + ربطه في `App.tsx` + منتقي `cust-role-select` (`customer | both`) في `O2cWorkspaceView.tsx`.
  4. **اختبارات الويب الجديدة (`e2-completion-ux.test.ts`):** `88/88 PASS` شاملة حارس `CON-13` و`Zero-Country-Lock`.
- **الخطوة التالية:** مزامنة يدوية واحدة إلى `main` ← تشغيل GitHub Actions **`Run 123`**.

## 3. قرارات المالك المعتمدة
- **`ADR-023` (نافذ مجمّد):** `Kotlin/Compose/Room v8` + `React/TS/Vite/PWA` Online-Only + `Node/Hono/REST /api/v1/Zod/OpenAPI 3.1/Drizzle/PG`.
- **مسودتا `ADR-024 / ADR-025`:** بحالة `DRAFT — READY FOR OWNER APPROVAL`؛ `Room v9 + SQLCipher` بحالة `PROPOSED`؛ `TD-06` بحالة `OPEN`.
- **الهوية الرسمية:** `MIZANCOM ERP360` بنمط **Red & Gold Enterprise** (`#881C2D` / `#F2C14E`).

## 4. المسارات النشطة ومخرجات الدفعة
- `backend-core/src/db/migrations/0023_e1_registry_sync_and_e2_completion.sql` و`pg-universal-foundation-repo.ts`
- `backend-core/src/contracts/{universal-registry-schemas.ts, e2-schemas.ts, openapi-generator.ts}` و`openapi/mizan-v2.openapi.json`
- `backend-core/test/` و`backend-core/test-pg/` (تحديث تأكيدات `23` ترحيلاً و`135` جدول `FORCE RLS`)
- `web-app/src/api/mizanApiClient.ts` و`web-app/src/App.tsx`
- `web-app/src/components/{JournalLedgerView.tsx, batch3/FinancialReportsView.tsx, o2c/O2cWorkspaceView.tsx, o2c/UnifiedPartiesView.tsx}`
- `web-app/test/e2-completion-ux.test.ts`
- التوثيق: `docs/{EXTERNAL_TRUTH_SNAPSHOT.json, AI_STUDIO_HANDOFF_BRIEF.md, MIZANCOM_ERP360_LIVING_SPEC.md}`, `README.md`, `MIZAN_EXECUTION_PROGRESS.md`.

## 5. المسارات والملفات المحظورة
- `app/` بالكامل (`Kotlin`, `MizanDatabase.kt`, `8.json`).
- الترحيلات المنشورة `0001..0022`، `firestore.rules`، `FULL_60_MODULE_CATALOG`، `debug.keystore.base64`، `AGENTS.md`/`GEMINI.md`.
- `aistudio-web/`، `public/assets/aistudio/`، `.aistudio/`، `web-app/dev-dist/`.
- حظر تشغيل `test:pg` محلياً أو الاتصال بـ `DATABASE_URL` خارجي.

## 6. الثوابت المعمارية والأرقام الذهبية الحية
- `23` ترحيلاً (`0001..0023`) | `135` جدول `FORCE RLS` | `187` صلاحية قياسية (صفر #188) | `191` مسار / `245` عملية OpenAPI 3.1.
- السجل الوظيفي (`60` وحدة): `E1: 2, E2: 17, E3: 16, E4: 17, E5: 8` (`M44=E4`, `M57=E5`, `M59=E5`, `M60=E5`).
- بصمة `Room v8` (`8.json`): `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- صفر أرقام عائمة مالياً (`BIGINT/BigInt` و`NUMERIC(18,6)`).

## 7. آخر نتيجة تنفيذ محلية معلنة (`LOCAL_VERIFIED_PENDING_CI`)
- **Backend:** `openapi:generate` + `typecheck` + `build` + **`124/124 PASS` (25 suites)** + `sql:audit` (`23 migrations PASS`) = `EXIT 0`.
- **Web:** `typecheck` + **`88/88 PASS`** + `build` (Vite + Workbox) = `EXIT 0`.
- **E2E Syntax:** `node --check` على `e2e/*.mjs` (`4/4 PASS`).

## 8. الأدلة الخارجية المرجعية (`docs/EXTERNAL_TRUTH_SNAPSHOT.json`)
- **`Run 122`** (`51417876904` | `c740e6a024375feff748f1fbb73712d56206ed93`): **`10/10 SUCCESS`**.
- **`Run 120`** (`51220038080` | `d3037701ff4ba9675879f58a756a6677e635c628`): **`10/10 SUCCESS`**.

## 9. شروط قبول الدفعة والاختبارات المطلوبة
- ثبات `Room v8` (`8.json`)، و`187` صلاحية قياسية، وخلو واجهة الويب من أي عملة افتراضية ثابتة (`CON-13`) أو دولة ثابتة (`Zero-Country-Lock`).
- نجاح `Backend 124/124`، `Web 88/88`، وبوابة **`Run 123` (`10/10 SUCCESS`)** في GitHub Actions.

## 10. العوائق والتحفّظات المفتوحة
- **`BLOCKED LOCALLY — PENDING GITHUB CI`:** اختبارات `PG16/PG17` الحية (`test:pg`) على الترحيل `0023`، وبناء Docker Runtime، وAndroid Gradle/Robolectric، وBrowser E2E التفاعلي.
- **`NOT_VERIFIED`:** تشغيل `Run 123` الفعلي، وStaging على SHA الجديد، والأجهزة الفيزيائية، والإنتاج.

## 11. الخطوة التالية الوحيدة
- تنفيذ **مزامنة يدوية واحدة فقط** لحزمة **E1 Closure + E2 Completion** إلى فرع `main` والانتظار لنتيجة GitHub Actions `Run 123`.
