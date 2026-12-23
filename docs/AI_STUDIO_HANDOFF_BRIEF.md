# MIZANCOM ERP360 — AI Studio Handoff Brief

> ملف إقلاع سريع لمهام `/app/applet` يُقرأ مع `docs/EXTERNAL_TRUTH_SNAPSHOT.json` و`docs/MIZANCOM_ERP360_LIVING_SPEC.md`.

## 1. المستودع والفرع والمرجع
- **المستودع / الفرع:** `gmagencyye-sys/MIZAN_COM-ERP` / `main`
- **آخر خط أساس مثبت (`Run 120` — `10/10 SUCCESS`):** Commit `d3037701ff4ba9675879f58a756a6677e635c628` (`run_id: 51220038080`؛ Android `236/236 PASS`، Backend `116/116`، PG16/17 `49/49`، Web `79/79`، Firestore `7/7`، E2E `3/3`، و`Room v8` MATCH).
- **التعديل الحالي:** تنفيذ حزمة **Wave E1: Universal Foundation** كاملة بنجاح محلي لاستهداف **`Run 121`**.

## 2. الدفعة المنجزة محلياً والخطوة القادمة
- **المنجز محلياً (Wave E1 — Run 121 Prep):**
  1. **مسودتا المعمارية:** إعداد `ADR-024` (المرونة العالمية Zero-Country-Lock) و`ADR-025` (ثقة الأجهزة والمزامنة والأوفلاين) بحالة `DRAFT — READY FOR OWNER APPROVAL`.
  2. **الترحيل 0022 وقاعدة البيانات:** إنشاء `0022_e1_universal_foundation.sql` (12 جدولاً جديداً: 123..134 مع `ENABLE + FORCE RLS` وسياسات RLS نطاقية صحيحة)، وتحديث Drizzle schema.ts وتأكيدات الاختبارات في 14 ملف test-pg و3 ملفات e2e إلى 22 ترحيلاً و134 جدول FORCE RLS.
  3. **المحاور الثمانية بالخلفية:** كتالوج الـ 60 وحدة وسجل الموجات (Rentals = #44 في E4، Thermal POS = #60 في E5، وفصل ثلاثية M57)، هرمية Configuration Studio (Site → AE → Workspace → Platform → Fail-Closed)، إنفاذ Feature Entitlements، تمديد الحصص الذري (Usage Ledger + Reservations)، الحقول المخصصة الآمنة (صفر أرقام عائمة وحماية PII)، محرك القواعد التعريفي المعزول (AST sandboxing بلا eval)، حزم الامتثال الإقليمية (ZATCA معطل افتراضياً CON-09)، ومؤسسة ثقة الأجهزة ECDSA P-256 مع حماية كتالوج الصلاحيات الـ 187 بلا صلاحية #188.
  4. **عقود OpenAPI واختبارات Backend:** 22 نقطة نهاية جديدة، توليد `mizan-v2.openapi.json` بنجاح، ونجاح 124/124 اختبار في backend-core عبر 24 جناحاً.
  5. **واجهة Web والأصول:** بناء `ConfigurationStudioView.tsx` بكافة التبويبات والمحاكيات وأهداف لمس >= 44px، وتحديث محور الدوران الذهبي إلى `(32, 34)` في كافة ملفات SVG ومولد أيقونات PWA، والتحقق برمجياً من نسب تباين WCAG 2.1 (جميعها تتجاوز 4.5:1 AA و7.0:1 AAA).
- **الخطوة التالية:** مزامنة يدوية واحدة إلى `main` ← تشغيل GitHub Actions `Run 121`.

## 3. قرارات المالك المعتمدة
- **`ADR-023` (مجمّد نافذ):** `Dual-Native` (`Kotlin/Compose/M3/Room v8` + `React/TS/Vite/PWA` Online-Only + `Node/Hono/REST /api/v1/Zod/OpenAPI 3.1/Drizzle/PG`).
- **مسودتا `ADR-024 / ADR-025`:** قيد مسودة الاعتماد (`DRAFT — READY FOR OWNER APPROVAL`).
- **الهوية الرسمية:** `MIZANCOM ERP360` بنمط **Red & Gold Enterprise** ومحور الدوران عند `(32, 34)`.
- **الأقفال `CON-01..CON-15` و`OD-FEFO-01`:** سارية بالكامل (حظر ترحيل مسودات السحابة الأوفلاين، حظر تعديل Platform Scope من المستأجرين، منع أي float).

## 4. المسارات النشطة ومخرجات الدفعة (Wave E1)
- `backend-core/src/db/migrations/0022_e1_universal_foundation.sql` و`backend-core/src/db/schema.ts`.
- `backend-core/src/contracts/{universal-registry-schemas.ts, openapi-generator.ts}` و`backend-core/openapi/mizan-v2.openapi.json`.
- `backend-core/src/db/{pg-universal-foundation-repo.ts, persistence-port.ts, pg-repository.ts}`.
- `backend-core/src/http/{universal-foundation-routes.ts, app.ts}` و`backend-core/test/wave-e1-universal-foundation.test.ts`.
- `web-app/src/components/settings/ConfigurationStudioView.tsx` و`web-app/src/App.tsx` و`web-app/vite.config.ts`.
- `web-app/public/favicon.svg` وكافة ملفات الشعار SVG ومولد PWA في `web-app/scripts/generate-pwa-icons.mjs`.
- مسودات التوثيق: `docs/v2_migration/ADR_024_...` و`docs/v2_migration/ADR_025_...` و`docs/{EXTERNAL_TRUTH_SNAPSHOT.json, AI_STUDIO_HANDOFF_BRIEF.md, MIZANCOM_ERP360_LIVING_SPEC.md}`.

## 5. المسارات والملفات المحظورة
- `app/` بكافة ملفاته (بما فيه Kotlin و`8.json` و`MizanDatabase.kt`).
- الترحيلات المنشورة `0001..0021`، `firestore.rules`، `debug.keystore.base64`، وإنشاء `AGENTS.md`/`GEMINI.md`.
- استبعاد الأرشيف: `aistudio-web/`، `public/assets/aistudio/` (12 ملفاً ثابتاً)، `.aistudio/`، `web-app/dev-dist/`.
- حظر تشغيل `test:pg` محلياً أو الاتصال بقاعدة بيانات خارجية.

## 6. الثوابت المعمارية والأرقام الذهبية الحية
- `22` ترحيلاً (`0001..0022`) | `134` جدول `FORCE RLS` (12 جدولاً جديداً) | `187` صلاحية قياسية ثابته (بلا #188).
- كتالوج الـ 60 وحدة وظيفية: `E1: 2, E2: 17, E3: 16, E4: 17, E5: 8 = 60`.
- بصمة `Room v8` (`8.json`): `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- صفر أرقام عائمة (`BIGINT/BigInt` و`NUMERIC(18,6)` و`DECIMAL_SCALED`).

## 7. آخر نتيجة تنفيذ محلية معلنة (`REPORTED`)
- **`LOCAL_VERIFIED_PENDING_CI` (Wave E1 / Run 121):**
  - Backend: `124/124 PASS` عبر 24 جناح اختبار + `sql:audit` (22 ترحيلاً ناجحة) + `build` ناجح كود 0.
  - Web: `79/79 PASS` + `typecheck` ناجح كود 0 + `build` ناجح (PWA Workbox 4MiB) كود 0.
  - الحسابات البرمجية: مطابقة بصمة `8.json`، ومحور الشعار `(32, 34)`، وتوافق تباين WCAG 2.1 بنسب تفوق 4.5:1.

## 8. الأدلة الخارجية المرجعية (`docs/EXTERNAL_TRUTH_SNAPSHOT.json`)
- **`Run 120`** (`51220038080`, `d3037701`): **`10/10 SUCCESS`** — نجاح Android `236/236 PASS`، Backend `116/116`، PG16/17 `49/49`، Web `79/79`، Firestore `7/7`، Browser E2E `3/3` (`0.00` variance)، و`Room v8` MATCH.
- **`Run 121` المستهدف:** نشر Wave E1 بكافة محاورها الـ 8 واختباراتها الـ 124 خادمياً و79 ويب.

## 9. شروط قبول الدفعة والاختبارات المطلوبة
- اجتياز فحوصات Web (`79/79` + `typecheck` + `build`) وBackend (`124/124` + `sql:audit` + `build`) وتوليد OpenAPI 3.1.
- ثبات بصمة `8.json` وعدم تعديل مجلد `app/` إطلاقاً.
- **بوابة GitHub CI المطلوبة بعد Sync (`Run 121`):** نجاح كامل 10/10 للوظائف المعتمدة.

## 10. العوائق والتحفّظات المفتوحة
- **`NOT_VERIFIED`:** تشغيل `Run 121` في GitHub CI، واختبارات PostgreSQL 16/17 على الترحيل 0022، وAndroid Gradle محلياً، وStaging على SHA الجديد، والنسخ الاحتياطي، والأجهزة الفيزيائية.
- **نقص بيئي محلي:** غياب `JDK` و`Android SDK` و`psql` و`Chromium` و`.git` داخل `/app/applet`.

## 11. الخطوة التالية الوحيدة
- إتمام مزامنة يدوية واحدة لحزمة **Wave E1 (Run 121)** إلى فرع `main` وتحقيق النجاح الكامل في GitHub Actions.
