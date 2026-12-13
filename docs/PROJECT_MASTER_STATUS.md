# MIZAN ERP — سجل حالة المشروع والأدلة الموحّد (`Project Master Status & Evidence Ledger`)

- **معرّف الوثيقة:** `MIZAN-MASTER-STATUS-v1.0`
- **تاريخ التحديث:** `2026-12-13`
- **مساحة العمل المحلية المتحقّق منها قرائياً:** `/app/applet` (`LOCAL VERIFIED` عبر `os.getcwd()`).
- **هوية المستودع البعيد:** مجلد `.git` **غير موجود محلياً** (`os.path.exists(".git") == False`)؛ لذا فإن ربط المساحة بمستودع `gmagencyye-sys/MIZAN-ERP` مُثبَت وفق الوثائق وتعليمات المالك فقط (**`REMOTE REPO IDENTITY = NOT VERIFIED LOCALLY`**)، مع إبقاء `gmagencyye-sys/mizan-accounting-pwa` مستبعداً بالكامل وفق `CON-15`.
- **المراجع الموحّدة المرتبطة:** [`MIZAN_MASTER_SPEC_V2_0_UNIFIED.md`](./unified_spec/MIZAN_MASTER_SPEC_V2_0_UNIFIED.md) | [`MIZAN_REFERENCE_AUTHORITY_REGISTER.md`](./governance/MIZAN_REFERENCE_AUTHORITY_REGISTER.md) | [`MIZAN_REFERENCE_CONFLICT_REGISTER.md`](./governance/MIZAN_REFERENCE_CONFLICT_REGISTER.md) | [`MIZAN_UNIFIED_EXECUTION_PLAN.md`](./governance/MIZAN_UNIFIED_EXECUTION_PLAN.md)

---

## 1. معجم تصنيفات الصدق الدليلي المشدّد (مُلزِم في كل التقارير)

| الوسم الرسمي | المعنى الدقيق وغير القابل للتوسيع |
|---|---|
| `CODE PRESENT` | شفرة مصدرية أو ملف SQL أو ملف اختبار موجود فعلياً على القرص — **لا يثبت وحده نجاح البناء أو الاختبار أو التشغيل الحي**. |
| `STATIC FILE INSPECTED` | ملف JSON / OpenAPI / SQL / Kotlin فُحص برمجياً أو نصياً في هذه الجولة دون تشغيل محرك قواعد بيانات أو بناء جديد. |
| `PRIOR LOCAL ARTIFACT ON DISK` | ناتج محفوظ مسبقاً على القرص (مثل ملفات `JUnit XML` بطابع `2026-12-13T18:10..18:11Z`) — **لا يعني إعادة تشغيل الاختبارات في هذه الجولة الوثائقية**. |
| `EXECUTOR REPORT` | نتيجة موثّقة في تقرير سابق أعدّه المنفذ (`BATCH1..5_BUILD_AND_TEST_EVIDENCE.md`) — **لا تُعامل وحدها كإثبات مستقل**. |
| `LOCAL VERIFIED (CURRENT ROUND)` | فحص مباشر نُفذ فعلياً داخل `/app/applet` في هذه الجولة (مثل جرد الـ `54` ملفاً، حساب `SHA-256`، تدقيق `permissions.ts`، فحص الروابط). |
| `GITHUB CI VERIFIED` | تحقق مستقل عبر GitHub Actions للمهام والفحوص التي نجحت فعلياً فقط (في التشغيل `49153275616`: مهمتا `PostgreSQL 17` و`PostgreSQL 16` فقط؛ ولا يشمل بيئة الإنتاج أو `Cloud SQL`). |
| `ANDROID BUILD BLOCKED` | توقّف بناء Android في تشغيل CI محدد قبل الوصول إلى الاختبارات بسبب قيد مانع (`BLOCKED`)؛ ولا يُعد `BUILD VERIFIED` ولا `TEST VERIFIED`. |
| `LIVE DB VERIFIED` | تطبيق فعلي للترحيلات والاختبارات على `Cloud SQL` / PostgreSQL إنتاجي خارجي — **حالياً `NOT VERIFIED` (`CON-06`)**، ويُفصل صراحةً عن حاويات PostgreSQL المؤقتة في GitHub Actions. |
| `DEVICE VERIFIED` | تحقق عملي على جهاز أندرويد فيزيائي (كاميرا، منتقي جهات اتصال، طباعة حرارية، أوفلاين) — **حالياً `DEVICE VERIFIED: NO` (`NOT VERIFIED`)**. |
| `OPEN` / `BLOCKED` | بند غير محسوم أو مؤجّل بقرار مالك (لا يجوز إغلاقه وثائقياً). |
| `HISTORICAL` / `PROHIBITED` | وثيقة تاريخية محفوظة للقراءة فقط / إجراء محظور دون موافقة صريحة مستقلة. |

---

## 2. لوحة الأرقام التقنية المستخرجة مباشرة من الملفات الفعلية ومسارات أدلتها

> **تنبيه منهجي:** جميع القيم التالية استُخرجت برمجياً ومباشرة من الملفات الخام في `/app/applet` خلال هذه الجولة، مع تصحيح الفروقات التي وُجدت في تقارير سابقة.

| المكون / المؤشر | القيمة المثبتة من القرص | مسار الدليل المباشر | التصنيف المشدّد (محلياً) | `GitHub CI` / البيئة الحية |
|---|---|---|---|---|
| **مخطط Android `Room v8`** | `version = 8`، **`63`** جدولاً، `identityHash = a1d6dc6388c58bf16c170de1c4e3c6c3` | `app/schemas/com.example.data.local.MizanDatabase/8.json` (`sha256: c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`) | `STATIC FILE INSPECTED` | `ROOM V8 FREEZE CHECK: VERIFIED FOR THIS CI STEP ONLY` (Run `49153275616`) / `ANDROID BUILD BLOCKED` |
| **مشغلات SQLite في Android** | **`15`** مشغلاً فريداً (`CREATE TRIGGER`) *(تصحيح لرقم `13` في وثائق قديمة)* | `app/src/main/java/com/example/data/local/MizanDatabase.kt` | `CODE PRESENT / STATIC SOURCE INSPECTION` | `NOT VERIFIED` (`ANDROID BUILD BLOCKED`) |
| **ملفات ترحيل SQL (`backend-core`)** | **`7`** ملفات أمامية (`0001..0007`) | `backend-core/src/db/migrations/0001..0007*.sql` | `CODE PRESENT / STATIC SQL FILE` *(لا يثبت التطبيق على قاعدة إنتاجية)* | `GITHUB CI VERIFIED — PostgreSQL 17 & 16 JOBS ONLY` (حاوية CI مؤقتة) / `CLOUD SQL PRODUCTION = NOT VERIFIED` |
| **جداول SQL و`FORCE RLS`** | **`32`** `CREATE TABLE` (`10+9+6+6+1`)، منها **`24`** جدولاً بـ `ENABLE + FORCE RLS` (`23` في `0005` + `1` `media_assets` في `0007`) + **`8`** جداول عامة/عضويات/أدوار، و**`0`** أعمدة `FLOAT/REAL/DOUBLE` | `backend-core/src/db/migrations/0001..0007*.sql` | `CODE PRESENT / STATIC SQL INSPECTION` | `GITHUB CI VERIFIED — PostgreSQL 17 & 16 JOBS ONLY` (حاوية CI مؤقتة) / `CLOUD SQL PRODUCTION = NOT VERIFIED` |
| **عقد `OpenAPI 3.1.0`** | **`15`** مساراً / **`15`** عملية | `backend-core/openapi/mizan-v2.openapi.json` (`sha256: 63bbad58528a6f607bf91b043546970b09e5fb6c8c0d3aa30fe11eda03a04a9c`) | `STATIC FILE INSPECTED` | `GITHUB CI VERIFIED — PostgreSQL 17 & 16 JOBS ONLY` |
| **مصفوفة الصلاحيات (`permissions.ts`)** | المعرّفة في `CORE_RESOURCE_ACTIONS`: **`184`** (`46` مورداً) ← المصدّرة `CANONICAL_PERMISSIONS_173` بعد `.slice(0, 173)`: **`173`** ← المفقودة بالقص: **`11`** ← الوسائط المنفصلة `MEDIA_PROFILE_PERMISSIONS`: **`3`** ← المجموع في `RECOGNIZED_PERMISSION_SET`: **`176`** | `backend-core/src/security/permissions.ts` + `backend-core/src/http/app.ts` + `backend-core/src/contracts/openapi-generator.ts` | **`CODE PRESENT / STATIC AUDIT DEFECT FOUND`** (`CONF-06 OPEN` — يسقط `11` صلاحية منها `ai.advisor.read` و`ai.scanner.extract`) | `NOT VERIFIED` (`CONF-06` ما زالت `OPEN`) |
| **اعتمادية `hono` في `backend-core`** | `"hono": "^4.7.6"` ضمن `dependencies` | `backend-core/package.json` | `CODE PRESENT` (`CONF-05 OPEN — COMPATIBILITY REVIEW NOTE`) | `NOT VERIFIED` |
| **تقارير `JUnit XML` لـ Android** | **`16`** ملف XML بإجمالي **`106`** اختباراً (`0` فشل / `0` خطأ / `0` تخطي)، طابعها الزمني `2026-12-13T18:10..18:11Z` | `app/build/test-results/testDebugUnitTest/TEST-*.xml` | **`PRIOR LOCAL ARTIFACT ON DISK (NOT RE-RUN IN THIS ROUND)`** | `ANDROID BUILD BLOCKED` (`BUILD VERIFIED: NO` / `ROBOLECTRIC TESTS VERIFIED: NO` / `DEVICE VERIFIED: NO`) |
| **ملفات اختبارات `backend-core`** | **`6`** ملفات في `test/` (`27` استدعاء `test()`) + **`1`** ملف في `test-pg/` (`7` استدعاءات `test()`) = **`34`** تعريف اختبار عبر **`7`** ملفات *(تصحيح لوصف `BATCH5`)* | `backend-core/test/*.test.ts` + `backend-core/test-pg/*.test.ts` | **`CODE PRESENT (NOT EXECUTED IN THIS ROUND)`**؛ نتائج `27/27` و`7/7` مسجّلة في `BATCH5` كـ **`EXECUTOR REPORT`** | `GITHUB CI VERIFIED — PostgreSQL 17 & 16 JOBS ONLY` (حاوية CI مؤقتة) / `CLOUD SQL PRODUCTION = NOT VERIFIED` |
| **المتجهات المحاسبية الذهبية** | **`22`** متجهاً محاسبياً، `targetArchitecture = ADR-023` | `docs/v2_migration/GOLDEN_ACCOUNTING_VECTORS_22.json` (`sha256: a974e51193ad1c2694933458b189cf594a084751e01bc871d7b9839a18cc22a4`) | `STATIC FILE INSPECTED` (`UNCHANGED`) | `NOT VERIFIED` |
| **قواعد `Firestore` واختباراتها** | `firestore.rules` (`25,936` بايت) + `firestore.test.js` (`24,621` بايت) | `firestore.rules` (`sha256: 6702d3ae...`) + `firestore.test.js` (`sha256: 555347c8...`) | `CODE PRESENT` (`CONF-02 / AUD-08 OPEN`) | `NOT VERIFIED` |
| **جرد الوثائق المحلية قبل التوحيد** | **`54`** ملفاً قائماً مسبقاً (`51` محمياً + `3` محدّثة)، منها **`7`** خطط AI Studio سابقة و**`8`** أزواج مكررة ثنائياً (`0` متعذرة القراءة) | [`MIZAN_REFERENCE_AUTHORITY_REGISTER.md`](./governance/MIZAN_REFERENCE_AUTHORITY_REGISTER.md) | **`LOCAL VERIFIED (CURRENT ROUND)`** | `NOT VERIFIED` |

---

## 3. ملخص حالة المسارات والوحدات الكبرى

| المسار / القدرة | الحالة الحالية الدقيقة | الدليل / المرجع | الفجوة المتبقية |
|---|---|---|---|
| **تطبيق Android (`Kotlin/Compose + Room v8`)** | `CODE PRESENT` + `PRIOR LOCAL ARTIFACT ON DISK` (`16` XML / `106` اختباراً) + CI Run `49153275616`: **`ANDROID BUILD BLOCKED`** (`ROOM V8 FREEZE CHECK: VERIFIED FOR THIS CI STEP ONLY`) | `app/` + `BATCH1..5_BUILD_AND_TEST_EVIDENCE.md` + CI Run `49153275616` | توقّف بناء Android في CI عند `:app:processDebugGoogleServices` لغياب `app/google-services.json` (`BUILD VERIFIED: NO` / `ROBOLECTRIC TESTS VERIFIED: NO`)؛ `DEVICE VERIFIED: NO`؛ إغلاق `AUD-08/09/10` |
| **النواة الخلفية (`backend-core`)** | `CODE PRESENT` (`7` ترحيلات، `32` جدولاً، `15` مسار OpenAPI، `34` تعريف اختبار) + CI Run `49153275616`: **`GITHUB CI VERIFIED — PostgreSQL 17 & 16 JOBS ONLY`** (بيئة CI مؤقتة فقط) | `backend-core/` + CI Run `49153275616` | إصلاح `CONF-06 (PERM-SLICE)`، مراجعة `CONF-05 (HONO-COMPAT)`، وتكامل/تطبيق فعلي على `Cloud SQL` الإنتاجية (`CON-06` — `NOT VERIFIED`) |
| **منصة الويب المستقلة (`React + TS + Vite + PWA`)** | `DESIGN / NOT IMPLEMENTED IN MIZAN-ERP` | [`WEB_FULLSTACK_BOOTSTRAP_HANDOFF.md`](./v2_migration/WEB_FULLSTACK_BOOTSTRAP_HANDOFF.md) + [`MIZAN_UNIFIED_EXECUTION_PLAN.md`](./governance/MIZAN_UNIFIED_EXECUTION_PLAN.md) (`Batch 8`) | لم يُنشأ مشروع الويب داخل `/app/applet` بعد؛ مجدول بعد إغلاق `Batch 6` |
| **مزامنة Android `Cloud-Linked`** | `PARTIAL / FAIL-CLOSED` (`TD-02` مغلق محلياً؛ لا عميل REST سحابي بعد) | `SyncOutboxRepository.kt` + `CON-11` | ينتظر قرار إغلاق `TD-06` (`Batch 9`) |
| **المنظومة الوثائقية الموحدة** | **`LOCAL VERIFIED (CURRENT ROUND)`** (`8/8` مخرجات وثائقية، `0` تعديل كود/تاريخ) | `docs/governance/*`, `MIZAN_MASTER_SPEC_V2_0_UNIFIED.md`, `MASTER_CROSSWALK_AND_FEATURE_INVENTORY.md`, `README.md` | تنتظر المراجعة المستقلة من المالك بعد المزامنة |

---

## GitHub Actions — Independent CI Evidence

- **المستودع (`Repository`):** `gmagencyye-sys/MIZAN-ERP`
- **الفرع (`Branch`):** `main`
- **الـ Commit المختبَر (`head_sha`):** `a2e4bc0d1781670efc19f99f262b80c8c86a2ae3`
- **معرّف التشغيل (`GitHub Actions Run ID`):** `49153275616`
- **سير العمل (`Workflow`):** `MIZAN ERP — Batch 4 PostgreSQL (17 & 16) RLS + Android Room v8 Guard CI`
- **التاريخ والوقت الفعليان للتشغيل على GitHub (`UTC` — مُتحقق منهما مباشرة عبر GitHub Actions API):**
  - بداية التشغيل (`created_at` / `run_started_at`): `2026-12-13T19:27:08Z`
  - اكتمال التشغيل (`updated_at`): `2026-12-13T19:28:12Z`
- **رابط التشغيل:** `https://github.com/gmagencyye-sys/MIZAN-ERP/actions/runs/49153275616`
- **نتيجة سير العمل الإجمالية (`Overall Workflow Conclusion`):** **`FAILURE`** (بسبب فشل مهمة Android عند خطوة البناء، رغم نجاح مهمتي PostgreSQL 17 وPostgreSQL 16 بصورة مستقلة).

### أ. ملخص نتائج المهام الثلاث في التشغيل `49153275616`

| المهمة (`Job`) | النتيجة (`Conclusion`) | النافذة الزمنية (`UTC`) | التفاصيل والخطوات المثبتة في سجل GitHub Actions | التصنيف الدقيق |
|---|---|---|---|---|
| **A. `Android Build, Robolectric Suite & Room v8 Freeze Check`** | **`FAILURE`** | `19:27:10Z` → `19:28:12Z` | • نجحت خطوة `Verify Room v8 8.json Freeze Checksum` (تحققت من بصمة `app/schemas/com.example.data.local.MizanDatabase/8.json` قبل فشل البناء).<br>• فشلت خطوة `Assemble Debug & Run All Unit/Robolectric Tests` بسبب `Execution failed for task ':app:processDebugGoogleServices'.` و`File google-services.json is missing.` (غياب `app/google-services.json`)، فتوقف التنفيذ قبل الوصول إلى اختبارات الوحدة وRobolectric. | • `ANDROID BUILD BLOCKED`<br>• `BUILD VERIFIED: NO`<br>• `ROBOLECTRIC TESTS VERIFIED: NO`<br>• `DEVICE VERIFIED: NO`<br>• `ROOM V8 FREEZE CHECK: VERIFIED FOR THIS CI STEP ONLY` |
| **B. `Backend Core + Live PostgreSQL 17 RLS & Concurrency`** | **`SUCCESS`** | `19:27:10Z` → `19:27:54Z` | نجحت كافة خطوات المهمة على حاوية PostgreSQL 17 المؤقتة في GitHub Actions:<br>• `Install backend-core dependencies` + `Security dependency audit (0 vulnerabilities)`<br>• `Typecheck, Build, OpenAPI & Static SQL Audit` (`Typecheck`, `Build`, `OpenAPI`, `Static SQL Audit`)<br>• `Run Unit, Contract, Golden-22, JWT & AI Gateway Tests` (`Backend Tests`)<br>• `Run Live Multi-Connection PostgreSQL 17 RLS & Adversarial Tests` (`Live Multi-Connection PostgreSQL Tests`, `RLS Tests`, `Adversarial Tests`) | **`GITHUB CI VERIFIED — PostgreSQL 17 JOB ONLY`** |
| **C. `Backend Core + Live PostgreSQL 16 RLS & Concurrency`** | **`SUCCESS`** | `19:27:11Z` → `19:27:54Z` | نجحت كافة الخطوات والفحوص المقابلة على حاوية PostgreSQL 16 المؤقتة في GitHub Actions:<br>• `Install backend-core dependencies` + `Security dependency audit (0 vulnerabilities)`<br>• `Typecheck, Build, OpenAPI & Static SQL Audit`<br>• `Run Unit, Contract, Golden-22, JWT & AI Gateway Tests`<br>• `Run Live Multi-Connection PostgreSQL 16 RLS & Adversarial Tests` | **`GITHUB CI VERIFIED — PostgreSQL 16 JOB ONLY`** |
| **D. النتيجة الإجمالية (`Overall Workflow`)** | **`FAILURE`** | `19:27:08Z` → `19:28:12Z` | نجاح مستقل لمهمتي `PostgreSQL 17` و`PostgreSQL 16`، مع فشل إجمالي للـ Workflow بسبب `ANDROID BUILD BLOCKED`. | **`FAILURE` / `BLOCKED` (Android)** |

### ب. ضوابط التمييز وحدود الدليل (عدم التوسيع)
1. **التمييز الصارم بين CI المؤقت وبيئة الإنتاج (`Cloud SQL`):** نجاح مهمتي `PostgreSQL 17` و`PostgreSQL 16` يثبت نجاح الاختبارات داخل **حاويات PostgreSQL المؤقتة في بيئة GitHub Actions فقط**، و**لا يثبت** نشر الترحيلات أو اتصالاً إنتاجياً أو تكاملاً إنتاجياً مع `Google Cloud SQL for PostgreSQL` (`CON-06` — لا يزال **`NOT VERIFIED`**)، ولا يثبت جميع وظائف النظام أو يغلق أي فجوة برمجية/أمنية/محاسبية قائمة (`TD-06`, `AUD-08`, `AUD-09`, `AUD-10`, `CONF-05..09`).
2. **عدم ادعاء نجاح Android أو الأجهزة:** لا يجوز استخدام `BUILD VERIFIED` أو `TEST VERIFIED` لبناء Android أو اختبارات Robolectric في هذا التشغيل، كما يبقى **`DEVICE VERIFIED: NO`** (`NOT VERIFIED`).

---

## 4. ما لم يُتحقق منه بصدق (`NOT VERIFIED` — قائمة صريحة)

1. **مهمة Android في `GitHub Actions CI` (التشغيل `49153275616`) والنتيجة الإجمالية للـ Workflow:** رغم تحقق مهمتي `PostgreSQL 17` و`PostgreSQL 16` (`GITHUB CI VERIFIED` لبيئة CI المؤقتة فقط) ونجاح خطوة `Room v8 Freeze Checksum`، فإن بناء Android فشل وتوقف عند `:app:processDebugGoogleServices` لغياب `app/google-services.json` (**`ANDROID BUILD BLOCKED`**، **`BUILD VERIFIED: NO`**، **`ROBOLECTRIC TESTS VERIFIED: NO`**، والنتيجة الإجمالية للـ Workflow هي **`FAILURE`**). كما أن بيئة `Git` المحلية غير متاحة داخل `/app/applet` (`NO .git`).
2. **الأجهزة الحقيقية (`DEVICE VERIFIED: NO`):** لا يوجد جهاز أندرويد فعلي أو محاكي تفاعلي لاختبار الكاميرا أو منتقي جهات الاتصال أو الطباعة الحرارية `80mm` أو سيناريوهات انقطاع الشبكة الحية.
3. **قاعدة بيانات `Cloud SQL` الإنتاجية والنشر الخارجي (`Cloud SQL / Cloud Run / GCS`):** محظور حالياً بموجب `CON-06`؛ ونجاح اختبارات PostgreSQL 16 و17 داخل حاويات GitHub Actions المؤقتة **لا يثبت** نشر الترحيلات أو اتصالاً أو تكاملاً إنتاجياً مع `Cloud SQL`.
4. **إعادة تشغيل اختبارات Gradle و`backend-core` محلياً داخل هذه الجولات التوثيقية:** لم تُعد الجولات التوثيقية تشغيل البناء أو الاختبارات التنفيذية محلياً؛ بل حافظت على الكود والإعدادات دون أي تعديل.
5. **التفاصيل الفرعية المبتورة لـ `OD-2026-12-13-03` و`OD-2026-12-13-04`:** مصنفة `NOT VERIFIED` حتى يثبّت المالك نصها الكامل (`CONF-08`).

---

## 5. إقرار عدم الاعتماد الذاتي
هذا السجل أعدّه المنفذ البرمجي بناءً على الأدلة المحلية المقروءة داخل `/app/applet` فقط، **ولا يُعد اعتماداً نهائياً**؛ ويظل الاعتماد والقرار النهائي لمالك المشروع والمراجعة الهندسية المستقلة.
