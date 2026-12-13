# MIZAN ERP — خطة التنفيذ الموحدة الشاملة (`Unified Master Execution Plan`)

- **معرّف الوثيقة:** `MIZAN-GOV-UNIFIED-EXECUTION-PLAN-v1.0`
- **تاريخ الإنشاء:** `2026-12-13`
- **المكانة الحوكمية:** **خطة التنفيذ الموحدة الوحيدة** لمشروع `MIZAN ERP` تحت المرجعية المعمارية [`ADR_023_DUAL_NATIVE_UNIFIED_ARCHITECTURE.md`](../v2_migration/ADR_023_DUAL_NATIVE_UNIFIED_ARCHITECTURE.md). تستوعب هذه الخطة ما أنجز في خطط AI Studio السبع التاريخية المفهرسة في [`MIZAN_AISTUDIO_PLANS_INDEX.md`](./MIZAN_AISTUDIO_PLANS_INDEX.md) ودليل [`WEB_FULLSTACK_BOOTSTRAP_HANDOFF.md`](../v2_migration/WEB_FULLSTACK_BOOTSTRAP_HANDOFF.md)، دون فتح أي دفعة برمجية جديدة قبل موافقة المالك الصريحة.
- **الروابط الحاكمة:** [`MIZAN_MASTER_SPEC_V2_0_UNIFIED.md`](../unified_spec/MIZAN_MASTER_SPEC_V2_0_UNIFIED.md) | [`MIZAN_REFERENCE_AUTHORITY_REGISTER.md`](./MIZAN_REFERENCE_AUTHORITY_REGISTER.md) | [`MIZAN_REFERENCE_CONFLICT_REGISTER.md`](./MIZAN_REFERENCE_CONFLICT_REGISTER.md) | [`PROJECT_MASTER_STATUS.md`](../PROJECT_MASTER_STATUS.md)

---

## 1. القيود الهندسية والحوكمية غير القابلة للتجاوز

1. **معمارية `ADR-023`:** عميل Android أصلي (`Kotlin + Jetpack Compose + Room v8`) + منصة Web مستقلة (`React + TypeScript + Vite + PWA`, `Online-Only`) + خادم موحّد (`Node.js + TypeScript`, `REST /api/v1`, `Zod`, `OpenAPI 3.1`) + قاعدة سحابية (`PostgreSQL + Drizzle`) + مصادقة موحدة (`Firebase Auth`) + ذكاء اصطناعي خادمي (`Server Gemini`).
2. **تجميد مخطط `Room v8` (`8.json`):** `version = 8`, `63` جدولاً, `identityHash = a1d6dc6388c58bf16c170de1c4e3c6c3`. يُحظر إنشاء `Room v9` أو تعديل مخطط الجداول أو الترحيلات دون قرار مالك مستقل وخطة انتقال غير مدمرة.
3. **استقلال المستودع (`CON-15`):** العمل حصراً على مشروع `MIZAN-ERP` (المساحة المحلية `/app/applet`؛ مع ملاحظة عدم وجود `.git` محلياً)، ويُحظر استيراد أو دمج ملفات `gmagencyye-sys/mizan-accounting-pwa` فوقه.
4. **تأجيل الفوترة والنشر الخارجي (`CON-06`):** يُحظر تفعيل `Cloud SQL` أو `Cloud Run` أو `GCS` أو أي خدمة مدفوعة أو نشر إنتاجي دون موافقة صريحة ومستقلة.
5. **بوابات القبول الصارمة:** لا تبدأ أي دفعة برمجية مستقبلية قبل اعتماد المالك لنطاقها وقراراتها المفتوحة، ولا يُعد تقرير المنفذ اعتماداً نهائياً؛ بل يخضع لمراجعة مستقلة بعد المزامنة على GitHub.

---

## 2. السجل المرحلي الموحد للدفعات المنجزة محلياً (`Phase 0` و`Batches 1..5` ودفعة التوحيد)

| المرحلة / الدفعة | النطاق المحدد | ملف الدليل على القرص | حالة التنفيذ والأدلة (بالتصنيف المشدّد) | بوابة المراجعة المستقلة |
|---|---|---|---|---|
| **Phase 0 (`Baseline`)** | توثيق خط الأساس وحماية الملفات | [`PHASE0_BASELINE_REPORT.md`](../baseline/PHASE0_BASELINE_REPORT.md) + `BASELINE_SHA256.json` | `HISTORICAL EVIDENCE` | مكتملة تاريخياً |
| **Phase 1 — Warehouses Hardening** | تحصين وحدة المستودعات (`M19`) وضوابط الدفعة الأولى السبعة (`CON-05`) | [`BATCH1_HARDENING_REPORT.md`](../phase1/BATCH1_HARDENING_REPORT.md) + [`BATCH1_INDEPENDENT_REVIEW.md`](../phase1/BATCH1_INDEPENDENT_REVIEW.md) | `HISTORICAL EVIDENCE` (مدمج في `CON-05`) | روجعت مستقلاً تاريخياً |
| **V2 Batch 1 (`Audit & Architecture Gate`)** | اعتماد `ADR-023` و`CON-01..15` وتدقيق الامتثال والأمان الشامل لـ Android (`15` مستودعاً) وتحديث `GOLDEN_ACCOUNTING_VECTORS_22.json` | [`ANDROID_COMPLIANCE_AND_SECURITY_AUDIT_REPORT.md`](../v2_migration/ANDROID_COMPLIANCE_AND_SECURITY_AUDIT_REPORT.md) + [`BATCH1_BUILD_AND_TEST_EVIDENCE.md`](../v2_migration/BATCH1_BUILD_AND_TEST_EVIDENCE.md) | `EXECUTOR EVIDENCE LOG` (روجعت من المالك وقُبلت بشروط أُغلقت) | مقبولة من المالك |
| **V2 Batch 2 (`Android Security & Accounting Hardening`)** | إغلاق `AUD-01/02/03/05/06/07`، تشديد RBAC والعضوية الحية، وإصدار دراسة `AUD-04` | [`BATCH2_BUILD_AND_TEST_EVIDENCE.md`](../v2_migration/BATCH2_BUILD_AND_TEST_EVIDENCE.md) + [`AUD04_EXCHANGE_RATES_APPEND_ONLY_STUDY.md`](../v2_migration/AUD04_EXCHANGE_RATES_APPEND_ONLY_STUDY.md) | `EXECUTOR EVIDENCE LOG` + اعتماد المالك لبوابة الدفعة الثانية (`2026-12-13`) | معتمدة من المالك |
| **V2 Batch 3 (`Unified Backend Core & AUD-04`)** | تأسيس `backend-core/` (`0001..0005.sql`, Zod/OpenAPI, `MoneyEngineTS` + `22` متجهاً محاسبياً, `AUD-04` في Android) وتقييم `PG 16/17/18` | [`BATCH3_BUILD_AND_TEST_EVIDENCE.md`](../v2_migration/BATCH3_BUILD_AND_TEST_EVIDENCE.md) + [`POSTGRESQL_16_17_18_COMPATIBILITY_REPORT.md`](../v2_migration/POSTGRESQL_16_17_18_COMPATIBILITY_REPORT.md) | `CODE PRESENT` + `EXECUTOR REPORT` (**عيب `PERM-SLICE` وملاحظة `HONO-COMPAT` مفتوحان في §5**) | بانتظار التحقق على GitHub CI |
| **V2 Batch 4 (`Live PG RLS & Adversarial Hardening`)** | ترحيل `0006` وحزمة `test-pg/` على محرك محلي مضمّن (`PGlite`) لاختبار `FORCE RLS` والعمليات العدائية | [`BATCH4_BUILD_AND_TEST_EVIDENCE.md`](../v2_migration/BATCH4_BUILD_AND_TEST_EVIDENCE.md) | `CODE PRESENT` (`test-pg/` على القرص) + `EXECUTOR REPORT` (`LIVE CLOUD DB = NOT VERIFIED`) | بانتظار المراجعة على GitHub CI |
| **V2 Batch 5 (`Device Integration & User Media Services`)** | آلة حاسبة مالية دقيقة، صورة الملف وشعار المنشأة (`0007_media_assets_and_profiles.sql`), استيراد جهات اتصال دون `READ_CONTACTS`, وكاميرا المرفقات عند الطلب مع ثبات `Room v8` | [`BATCH5_BUILD_AND_TEST_EVIDENCE.md`](../v2_migration/BATCH5_BUILD_AND_TEST_EVIDENCE.md) | `CODE PRESENT` + `PRIOR LOCAL ARTIFACT ON DISK` (`16` XML / `106` اختباراً بتاريخ `2026-12-13T18:10..18:11Z`) + `EXECUTOR REPORT` (`GITHUB CI / DEVICE = NOT VERIFIED`) | **تنتظر المزامنة والمراجعة المستقلة على GitHub + تأكيد نص `OD-2026-12-13-04`** |
| **Doc Unification Batch (`Current`)** | توحيد كافة الوثائق والخطط وسجلات الحوكمة والأدلة (`8` مخرجات وثائقية فقط، صفر تعديل كود) | [`MIZAN_REFERENCE_AUTHORITY_REGISTER.md`](./MIZAN_REFERENCE_AUTHORITY_REGISTER.md) + [`PROJECT_MASTER_STATUS.md`](../PROJECT_MASTER_STATUS.md) | `ACTIVE — DOCUMENT UNIFICATION COMPLETE LOCALLY` | تنتظر مراجعة المالك المستقلة |

---

## 3. خارطة الدفعات التنفيذية القادمة (`GATED — تتطلب قرار مالك صريح قبل البدء`)

لا يجوز تنفيذ أي دفعة من الدفعات التالية قبل إصدار أمر تنفيذ مستقل من المالك ومعالجة اعتمادياتها المفتوحة في [`MIZAN_REFERENCE_CONFLICT_REGISTER.md`](./MIZAN_REFERENCE_CONFLICT_REGISTER.md):

| الدفعة المقترحة | الهدف والنطاق | الاعتماديات والقرارات المفتوحة الحاكمة | معايير القبول الإلزامية قبل الخروج |
|---|---|---|---|
| **Batch 6 — Backend Remediation & Contract Closure** | (1) إصلاح عيب قصّ الصلاحيات `CONF-06 (PERM-SLICE)` في `backend-core/src/security/permissions.ts` (`184 → 173` وإسقاط `11` مفتاحاً منها `ai.advisor.read` و`ai.scanner.extract`)؛ (2) معالجة `CONF-05 (HONO-COMPAT)` وفق قرار المالك؛ (3) استكمال اختبارات `backend-core` (`test/` و`test-pg/`) والتحقق من العقود مع `OD-2026-12-13-03/04` بعد تثبيت نصهما من المالك. | قرار المالك حول `CONF-05`, `CONF-06`, وتثبيت نص `CONF-08 (OD-03/04)` | تشغيل فعلي لـ `typecheck`, `build`, `sql:audit`, `test`, `test:pg` بنسبة `100% PASS` مع إثبات عدم سقوط أي صلاحية من `CANONICAL_PERMISSIONS_173` |
| **Batch 7 — Open Security & Precision Closures (`AUD-08 / AUD-09 / AUD-10`)** | (1) إغلاق الكتابة المالية المباشرة في `firestore.rules` (`CONF-02 / AUD-08`) بخطة غير مدمرة؛ (2) توحيد `minor_unit_scale` و`QTY_SCALE` (`CONF-03 / AUD-09`)؛ (3) إزالة `libs.firebase.ai` من `app/build.gradle.kts` (`CONF-04 / AUD-10`). | موافقة مستقلة على كل من `AUD-08`, `AUD-09`, `AUD-10` | `node --test firestore.test.js` + اختبارات Gradle كاملة (`0` تراجع) + ثبات `Room v8` ما لم يصدر قرار منفصل |
| **Batch 8 — Standalone Web ERP (`React + TS + Vite + PWA` — `V1.0 Core`)** | بناء منصة الويب `Online-Only` المتصلة بـ `backend-core` (`P0/P1/P2A/P2B/P2C` وفق `CON-03`): شاشات الأستاذ، الحسابات، الفترات، الأطراف، المخزون والمستودعات (`CON-05`), الفواتير والسندات، التقارير، والطباعة/التصدير بـ `RTL/LTR` و`IBM Plex Sans Arabic + Mono`. | اكتمال `Batch 6` + دليل [`WEB_FULLSTACK_BOOTSTRAP_HANDOFF.md`](../v2_migration/WEB_FULLSTACK_BOOTSTRAP_HANDOFF.md) | فحص `Online-Only` (صفر دفتر محلي)، تصفير الكاش عند تبديل المنشأة، `typecheck`, `build`, اختبارات تكامل وعزل مستأجرين |
| **Batch 9 — Controlled Android `Cloud-Linked` Sync & `TD-06` Closure** | ربط عميل Android بـ `backend-core` عبر REST (`Cloud-Linked Mode`) مع فصل `LOCAL_COMMITTED != CLOUD_POSTED` وإغلاق سياسة مسودات الأوفلاين. | قرار المالك المستقل لإغلاق `CONF-01 (TD-06)` + اكتمال `Batch 6/7` | اختبارات التزامن، فشل الشبكة، منع التكرار (`Idempotency-Key + SHA-256`)، ومنع الدمج الصامت |
| **Batch 10 — Phased ERP Enrichment & `V1.1 / V1.2 / V2.0` Expansion** | تنفيذ تحسينات التجربة المستلهمة من دراستي `2.745` و`دفترة 2.4.5` (وفق مصفوفة [`MASTER_CROSSWALK_AND_FEATURE_INVENTORY.md`](../v2_migration/MASTER_CROSSWALK_AND_FEATURE_INVENTORY.md) §6 دون نسخ كود أو واجهات)، وتوسيع وحدات `V1.1/V1.2/V2.0` وتخطيط `SQLCipher` (`CON-14 / TD-07`). | أولويات المالك المعتمدة لكل وحدة + بوابة `READY FOR MODULE IMPLEMENTATION` | اختبارات عدم تراجع شاملة + حفظ `100%` من وحدات `MIZAN` القائمة |
| **Batch 11 — Cloud Infrastructure Activation & Production Readiness (`CON-06`)** | تفعيل `Google Cloud SQL for PostgreSQL` و`Cloud Run` و`Private Object Storage` وتشغيل ترحيلات `0001..N` على بيئة حية واختبارات الأجهزة الفعلية (`DEVICE VERIFIED`). | **محظور حالياً (`BLOCKED` بقرار `CON-06`)** — يتطلب موافقة صريحة ومستقلة على الفوترة والنشر | إثبات تطبيق الترحيلات على Cloud SQL حي، اختبارات `NOBYPASSRLS` الحية، واختبارات جهاز أندرويد فعلي |

---

## 4. بوابة القبول القياسية لكل دفعة مستقبلية
1. لا يُعتمد أي ادعاء اختبار أو بناء دون أمر حقيقي منّفذ على نفس الحالة وبصمات `SHA-256` قبل وبعد التنفيذ.
2. التمييز الدائم بين: `CODE PRESENT`، `STATIC FILE INSPECTED`، `PRIOR LOCAL ARTIFACT ON DISK`، `EXECUTOR REPORT`، `LOCAL VERIFIED`، `GITHUB CI VERIFIED`، `LIVE DB VERIFIED`، `DEVICE VERIFIED`، و`NOT VERIFIED`.
3. إقرار دائم بأن المنفذ يقدّم الأدلة فقط، بينما يظل الاعتماد النهائي بيد مالك المشروع والمراجعة الهندسية المستقلة.
