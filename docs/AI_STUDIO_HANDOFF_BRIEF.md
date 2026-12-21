# MIZANCOM ERP360 — AI Studio Handoff Brief

> **ملف إقلاع سريع لمهام `/app/applet`.** اقرأه أولاً قبل أي مهمة، مع `docs/EXTERNAL_TRUTH_SNAPSHOT.json` و`docs/MIZANCOM_ERP360_LIVING_SPEC.md`. لا تخلط بين التخطيط والتقرير الخارجي والحالة الحية.

## 1. الهوية والخط الأساسي المعتمد
- **المستودع / الفرع:** `gmagencyye-sys/MIZAN_COM-ERP` / `main`
- **الالتزام المرجعي (HEAD):** `64b0fcb536a232d12f7a374ba005a6b4dc4f5756` (`2026-12-21T01:24:04Z`)
- **المسارات النشطة حصراً:** `app/`, `web-app/`, `backend-core/`, `e2e/`, `.github/workflows/`
- **بوابة الإغلاق الأخيرة:** `STAGING-P0-0021-RAILWAY-DEPLOY` = **`ACCEPTED`** | **`active_p0_count = 0`**
- **GitHub Actions Run 82 (`50707225284`):** **`9/9` Jobs PASS** (`backend_pg16`, `backend_pg17` [107 unit + 49 PG + `b0_two_connection=PASS`], `android_room_v8`, `firestore_rules_emulator` [7/7], `web_app_pwa` [69/69], `web_o2c_browser_e2e`, `web_p2p_inventory_browser_e2e`, `web_batch3_browser_e2e`, `backend_docker_verify` [21 migrations, non-root, sha256 match]).

## 2. الأرقام الذهبية الحية (Baseline)
- **PostgreSQL migrations:** `21` (`0001..0021` — آخر ترحيل `0021_batch_b0_fefo_inventory_integrity.sql`, SHA-256: `350cfbba76ad3ee0c3e6bff5dfdc21ce8a645edc31dc701f53c03f7f87a9c5f9`).
- **Neon Staging (`empty-cake-50699040` / PG `17.12`):** `21` ترحيلاً، `122` جدول `FORCE RLS`، `item_batch_movements` محمي بـ `ENABLE+FORCE RLS` ومُشغّلين `Append-Only`، `DELETE/TRUNCATE/BYPASSRLS = false` لـ `mizan_app` و`mizan_internal`.
- **Railway Staging (`mizan-backend-staging`):** deployment `3d1cb8ef-0513-490c-999a-807fd071e7eb` `SUCCESS` مطابق لـ `main`، `1/1` replica، `GET /api/v1/health` HTTP `200` (`2026-12-21T02:04:37.832Z`).
- **RBAC / OpenAPI:** `CANONICAL_PERMISSIONS_187` (`187` مفتاحاً) | OpenAPI `3.1.0`: `166` paths / `214` operations.
- **Web V1.0 Manifest:** `33` وحدة في `web-app/src/domain/modulesCatalog.ts`.
- **Room v8 المجمد (`8.json`):** `63` كياناً، SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.

## 3. المرجعية المعمارية والأقفال الثابتة (`ADR-023`)
- **Dual-Native:** Android (`Kotlin/Compose/M3/Room`) + Web (`React/TS/Vite/PWA`) + Backend (`Node/Hono/REST /api/v1/Zod/OpenAPI 3.1/Drizzle/PG`). يُمنع `WebView` أو تكرار الترحيل بالعملاء.
- **الدقة المالية والحياد (`CON-13`):** صفر `FLOAT/REAL/DOUBLE/Number`؛ مبالغ `BIGINT/BigInt`، أسعار صرف `NUMERIC(18,6)`، كميات صحيحة/كسور صحيحة. لا عملة افتراضية مفروضة؛ العملة/الدولة/الضريبة اختيارات صريحة ومستقلة.
- **المخزون والتكلفة (`OD-FEFO-01`):** `FEFO` تشغيلي و`FIFO/WAVG` محاسبي (`COGS`). `O2C` و`Transfer Dispatch` تفعّلان `expiry_policy='BLOCK'`؛ بينما `Purchase Return` و`Negative Count/Adjustment` تسمحان بصرف المنتهي (`enforceExpiryBlock: false`).
- **العزل والأمان:** `workspaceId ≠ accountingEntityId` دائماً؛ `CLOUD` لا يكتب مالياً في `Room`؛ الويب `Online-Only` (`CON-02`)؛ `Firestore` مقفل عن الكتابة المالية (`CON-10`)؛ `ServerAiGateway` خادمي بوضع `Fail-Closed (503)` (`CON-07`).

## 4. تحذير صدق الأدلة (Evidence Honesty)
- `docs/EXTERNAL_TRUTH_SNAPSHOT.json` (`SHA-256: 9b4f14af884cfb9f46ebc42d43c5f39880633d477365bf602fa7cdf2eef0b18c`) هو المرجع الإمبيريقي الوحيد للحالة الخارجية (`Run 82`, `Neon`, `Railway`).
- **ممنوع** نسخ شارات `v1.0.2` التاريخية (`🟢`) كدليل تكافؤ حالي. افصل دائماً بين: `LIVE_VERIFIED`، `TEST_VERIFIED`، `INTEGRATION_VERIFIED`، `SECURITY_VERIFIED`، `BUILD_VERIFIED`، `CODE_PRESENT`، `REPORTED`، `NOT_VERIFIED`، `BLOCKED`.
- `README.md` (`7` migrations / `15` paths) و`metadata.json` قديمان — لا تعتمدهما كمصدر أرقام حالي.

## 5. التحفظات (`P1`) وغير المتحقق منه (`NOT_VERIFIED`)
- **حماية فرع `main`:** `protected=false`، `required_checks_enforced=false` (`BLOCKED_OPTIONAL`).
- **اختبار Batch B0 (`P1`):** (1) حاجز التزامن في `batch-b0-fefo-inventory-integrity.test.ts` يعترض `inventory_fifo_layers ... FOR UPDATE` قبل `item_batches ... FOR UPDATE`؛ (2) حارس `DATABASE_URL` يستخدم `denylist` regex ويحتاج تقوية لاحقة إلى `allowlist` صريحة.
- **غير متحقق منه (`NOT_VERIFIED`):** قواعد Firebase الحية وHosting وتسجيل تطبيق Android (المتحقق Emulator `7/7` فقط)، جاهزية أسرار GitHub، الجهاز الفيزيائي Android (`DEVICE_VERIFIED`)، الطابعة الحرارية `ESC/POS`، وعدّاد اختبارات Robolectric التفصيلي (`test_counts: null`).

## 6. قواعد الاستبعاد والممنوعات الصارمة
- **استبعاد الأرشيف من البحث الروتيني:** تجاهل `aistudio-web/` و`public/assets/aistudio/` و`.aistudio/` في `grep` وعمليات التنفيذ إلا بطلب صريح.
- **ممنوع بدون أمر مالك صريح:** `git commit/push/PR/deploy`، تعديل `Room v8`/`8.json`/`MizanDatabase.kt` أو `0001..0020` أو `ADR-023` أو `CANONICAL_PERMISSIONS_187`، لمس `company-accounting`، إنشاء `AGENTS.md`/`GEMINI.md`، أو حفظ أسرار.

## 7. التعارضات المفتوحة (بانتظار المالك — لا تحسمها)
- `Cloud SQL` في نص `ADR-023` مقابل `Neon/Railway` في Staging.
- `CONF-08` (`OD-2026-12-13-03/04` نص مصدري مبتور)؛ `TD-06` (مصير مسودات Android أوفلاين)؛ `CONF-03/AUD-09` (`minor_unit_scale` / `QTY_SCALE`).
- تحديث `README.md`/`metadata.json` وفارق ملف `c8ae41b6` المذكور في `MIZAN_REFERENCE_AUTHORITY_REGISTER.md` ضمن دفعة توثيق مستقبلية.

## 8. خريطة المراجع والخطوة التالية
- **المراجع الثلاثة المعتمدة في `docs/`:**
  1. `docs/EXTERNAL_TRUTH_SNAPSHOT.json` — الحقيقة الخارجية الحية (مجمّد بايت-لبايت).
  2. `docs/AI_STUDIO_HANDOFF_BRIEF.md` — هذا الموجز السريع.
  3. `docs/MIZANCOM_ERP360_LIVING_SPEC.md` — المواصفة الحية ومصفوفة `M01..M60` وبيان الـ `33` وحدة.
- **الخطوة التنفيذية التالية الواحدة (بانتظار موافقة المالك بعد مراجعة التوثيق):** فتح **`Batch B2`** (Android Native O2C Cloud UI — Part 2: مرتجعات المبيعات، سندات القبض، التخصيصات + اختبارات Robolectric).
