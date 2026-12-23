# MIZANCOM ERP360 — AI Studio Handoff Brief

> ملف إقلاع سريع لمهام `/app/applet` يُقرأ مع `docs/EXTERNAL_TRUTH_SNAPSHOT.json` و`docs/MIZANCOM_ERP360_LIVING_SPEC.md`.

## 1. المستودع والفرع والمرجع
- **المستودع / الفرع:** `gmagencyye-sys/MIZAN_COM-ERP` / `main`
- **آخر خط أساس ناجح كامل (`Run 120` — `10/10`):** Commit `d3037701ff4ba9675879f58a756a6677e635c628` (`51220038080`).
- **آخر تشغيل مرصود (`Run 121` — `7/10 FAILURE`):** Commit `c190324d41662e489dc570897e16900e44832db6` (`51402795431` — نجح Android `236/236` وWeb وE2E 4، وفشلت `PG16`, `PG17`, `Docker Runtime`).
- **الحالة الحالية:** إغلاق **Run 122 Final Hardened Fix** محلياً لاستهداف **`10/10`** في **Run 122**.

## 2. الدفعة المنجزة محلياً والخطوة القادمة
- **المنجز محلياً (`Wave E1 — Run 122 Prep`):**
  1. **إصلاح PostgreSQL وDocker في CI:** تحديث فحص Docker داخل `.github/workflows/mizan-ci-postgres-and-android.yml` (الأسطر 429–466) من `21` إلى **`22` ترحيلاً**، وتحصين سياسة `p_rls_device_auth_challenges` في `0022` (حذف `WITH CHECK (true)`)، وتطابق `M55=E1` و`M57=E5`.
  2. **ربط مستودع PG الحقيقي المعاملاتي:** توصيل `createPgUniversalFoundationRepository` داخل `pg-repository.ts` (إزالة `InMemoryUniversalFoundationPort` من مسار PG الحقيقي)، ودعم مقارنة الأرقام النصية في AST وتطبيع مفتاح `mXX.enabled` الصغير (`lowercase`)، ومطابقة كشف تعارض `409` في `reserveQuota`/`consumeQuota`.
  3. **جناح اختبار PG الحقيقي:** إنشاء `backend-core/test-pg/wave-e1-universal-foundation.pg.test.ts` للتحقق من `134 FORCE RLS` وعزل المستأجرين والبقاء عبر إعادة الاتصال وتدقيق `fn_append_audit_log` (ينفذ في CI).
  4. **واجهة `ConfigurationStudioView.tsx` حية 100% REST:** إزالة أي بيانات وهمية أو محاكاة، وتمرير `24` دالة في `mizanApiClient.ts`، وضبط لون التركيز `#881C2D`، وإضافة 4 اختبارات SSR وساكنة في الويب (`83/83 PASS`).
- **الخطوة التالية:** مزامنة يدوية واحدة إلى `main` ← تشغيل GitHub Actions **`Run 122`**.

## 3. قرارات المالك المعتمدة
- **`ADR-023` (نافذ مجمّد):** `Kotlin/Compose/Room v8` + `React/TS/Vite/PWA` Online-Only + `Node/Hono/REST /api/v1/Zod/OpenAPI 3.1/Drizzle/PG`.
- **مسودتا `ADR-024 / ADR-025`:** بحالة `DRAFT — READY FOR OWNER APPROVAL`؛ ومقترح `Room v9 + SQLCipher` بـ `E5` بحالة `PROPOSED — OWNER APPROVAL REQUIRED`.
- **الهوية الرسمية:** `MIZANCOM ERP360` بنمط **Red & Gold Enterprise** (`#881C2D` / `#F2C14E`) ومحور `(32, 34)`.

## 4. المسارات النشطة ومخرجات الدفعة (`Run 122 Prep`)
- `backend-core/src/db/{migrations/0022_e1_universal_foundation.sql, pg-universal-foundation-repo.ts, pg-repository.ts}`
- `backend-core/src/contracts/{universal-registry-schemas.ts, openapi-generator.ts}` و`backend-core/openapi/mizan-v2.openapi.json`
- `backend-core/src/http/universal-foundation-routes.ts`
- `backend-core/test/wave-e1-universal-foundation.test.ts` و`backend-core/test-pg/wave-e1-universal-foundation.pg.test.ts`
- `.github/workflows/mizan-ci-postgres-and-android.yml` (الأسطر 429–466 فقط)
- `web-app/src/{index.css, api/mizanApiClient.ts, components/settings/ConfigurationStudioView.tsx}` و`web-app/test/wave-e1-configuration-studio.test.ts`
- التوثيق: `docs/v2_migration/OWNER_CONFLICT_DECISION_TABLE.md` و`docs/{EXTERNAL_TRUTH_SNAPSHOT.json, AI_STUDIO_HANDOFF_BRIEF.md}` و`MIZAN_EXECUTION_PROGRESS.md`.

## 5. المسارات والملفات المحظورة
- `app/` بالكامل (`Kotlin`, `MizanDatabase.kt`, `8.json`).
- الترحيلات المنشورة `0001..0021`، `firestore.rules`، `FULL_60_MODULE_CATALOG`، `debug.keystore.base64`، `AGENTS.md`/`GEMINI.md`.
- `aistudio-web/`، `public/assets/aistudio/` (12 ملفاً ثابتاً)، `.aistudio/`، `web-app/dev-dist/`.
- حظر تشغيل `test:pg` محلياً أو الاتصال بـ `DATABASE_URL` خارجي.

## 6. الثوابت المعمارية والأرقام الذهبية الحية
- `22` ترحيلاً (`0001..0022`) | `134` جدول `FORCE RLS` | `187` صلاحية قياسية (صفر #188).
- السجل الوظيفي (`60` وحدة): `E1: 2, E2: 17, E3: 16, E4: 17, E5: 8` (`M44` تأجير في `E4`، `M57` في `E5`، `M60` طباعة 80mm في `E5`).
- بصمة `Room v8` (`8.json`): `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- صفر أرقام عائمة مالياً (`BIGINT/BigInt` و`NUMERIC(18,6)`).

## 7. آخر نتيجة تنفيذ محلية معلنة (`LOCAL_VERIFIED_PENDING_CI`)
- **Backend:** `openapi:generate` + `typecheck` + `build` + **`121/121 PASS` (24 suites)** + `sql:audit` (`22 migrations PASS`) = `EXIT 0`.
- **Web:** `typecheck` + **`83/83 PASS`** + `build` (Vite + Workbox) = `EXIT 0`.
- **E2E Syntax:** `node --check` على `e2e/*.mjs` (`4/4 PASS`).

## 8. الأدلة الخارجية المرجعية (`docs/EXTERNAL_TRUTH_SNAPSHOT.json`)
- **`Run 120`** (`51220038080`): **`10/10 SUCCESS`**.
- **`Run 121`** (`51402795431`): **`7/10 FAILURE`** (`PG16`, `PG17`, `Docker Runtime` — ونجحت `Android 236/236`, `Room v8`, `Web`, `Browser E2E 4`).

## 9. شروط قبول الدفعة والاختبارات المطلوبة
- خلو `pg-repository.ts` من `InMemoryUniversalFoundationPort` في مسار PG، وخلو `ConfigurationStudioView.tsx` من أي بيانات مصطنعة.
- نجاح `Backend 121/121`، `Web 83/83`، ثبات `8.json`، وبوابة **`Run 122` (`10/10 SUCCESS`)** في GitHub Actions.

## 10. العوائق والتحفّظات المفتوحة
- **`BLOCKED LOCALLY — PENDING GITHUB CI`:** اختبارات `PG16/PG17` الحية (`test:pg`)، وبناء Docker Runtime، وAndroid Gradle/Robolectric، وBrowser E2E التفاعلي.
- **`NOT_VERIFIED`:** تشغيل `Run 122` الفعلي، وStaging على SHA الجديد، والأجهزة الفيزيائية، والإنتاج.

## 11. الخطوة التالية الوحيدة
- تنفيذ **مزامنة يدوية واحدة فقط** لحزمة **Run 122** إلى فرع `main` والانتظار لنتيجة GitHub Actions `Run 122`.
