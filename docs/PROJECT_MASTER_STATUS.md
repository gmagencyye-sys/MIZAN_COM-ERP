# MIZAN ERP — سجل حالة المشروع والأدلة الموحّد (`Project Master Status & Evidence Ledger`)

- **معرّف الوثيقة:** `MIZAN-MASTER-STATUS-v1.0`
- **تاريخ التحديث:** `2026-12-26` (PR #14 M40 — Run #405 10/10 SUCCESS على Code HEAD؛ وثائق الحوكمة تنتظر تشغيل رأسها الخاص)
- **مساحة العمل المحلية المتحقّق منها قرائياً:** `/app/applet` (`LOCAL VERIFIED` عبر `os.getcwd()`).
- **هوية المستودع البعيد:** مجلد `.git` **غير موجود محلياً** (`os.path.exists(".git") == False`)؛ لذا فإن ربط المساحة بمستودع `gmagencyye-sys/MIZAN-ERP` مُثبَت وفق الوثائق وتعليمات المالك فقط (**`REMOTE REPO IDENTITY = NOT VERIFIED LOCALLY`**)، مع إبقاء `gmagencyye-sys/mizan-accounting-pwa` مستبعداً بالكامل وفق `CON-15`.
- **المراجع الموحّدة المرتبطة:** [`MIZAN_MASTER_SPEC_V2_0_UNIFIED.md`](./unified_spec/MIZAN_MASTER_SPEC_V2_0_UNIFIED.md) | [`MIZAN_REFERENCE_AUTHORITY_REGISTER.md`](./governance/MIZAN_REFERENCE_AUTHORITY_REGISTER.md) | [`MIZAN_REFERENCE_CONFLICT_REGISTER.md`](./governance/MIZAN_REFERENCE_CONFLICT_REGISTER.md) | [`MIZAN_UNIFIED_EXECUTION_PLAN.md`](./governance/MIZAN_UNIFIED_EXECUTION_PLAN.md)

---


## Current verified repository state — PR #15 / 2026-12-27 (authoritative addendum)

> This live GitHub state supersedes the older PR #14 "current" status block below. Historical sections and prior wave evidence are retained, not rewritten as if they had been contemporaneous with this update.

- PR #14 M40 is merged; main subsequently advanced through PR #15. PR #15 M41 was Squash and merged at `2026-12-27T01:17:46Z`, Merge SHA `873c26104ed145db4fc822b6c6d4957d688b8d06`. PR #14 historical merge SHA: `8e1f73938209c418a666c78e3a6f8588d92e1bcc`.
- PR #15 exact code HEAD `083b4e56a39588d3e7fbd02523bf24c8643dfc46`; Run #437 (`52035591145`) = 10/10 SUCCESS. Main Push Run #438 (`52036977054`) = 10/10 SUCCESS on exact Merge SHA; `01:17:48Z–01:23:23Z`. `AUDIT_PASS_MERGED` comment #8108589656.
- Main baseline: **31 migrations** (`0001..0031`), **151 FORCE RLS** tables, **257 canonical permissions** (zero `#258`), **49/60** `is_implemented=true` (**11/60** false). Room v8 SHA-256 remains `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- M41 delivery evidence covers **Backend / PostgreSQL / Web Online-Only / Chromium** only. Immediate follow-up hardening remains open: type/priority filters, cost summary cards with null redaction, reload/UI-freeze Chromium proof, and Before/After counts for journal/inventory/M28 side effects. No accounting/inventory posting closure is claimed by M41; five reconciliation invariants remain 0.00.
- Owner decision: Migration 0031 trigger uses `SET search_path = pg_catalog, pg_temp` as intentional security hardening compatible with `sql:audit`. Preserve this decision.
- Open: Android M41 parity **OPEN (E5)**; M39 maintenance parity **P2 OPEN**; M57 **PARTIAL**; TD-06 **OPEN**; TD-07/CON-14 **OPEN**; AUD-09 (E5) **OPEN**; C01–C09 **NOT_VERIFIED**. All 60 modules remain mandatory V1.0. CI does not prove physical or production gates.

---

## Historical verified repository state — PR #12 / 2026-12-26 (superseded by PR #14)

- PR #11 merged into `main` at `5d909e632426a18a5abc366d69b76a49b978cf4e`; confirming push Run #390 (`51846869424`) completed 10/10 SUCCESS on that exact SHA.
- PR #12 M39 code HEAD `732e4cf959f4990effcf1fffcffb6edbf3afd2a9`; Run #393 (`51860151339`) completed 10/10 SUCCESS on exact code HEAD. `RELEASE_READY` comment #8078475308 posted.
- Current totals: **28 forward migrations** (`0001..0028`); **151 ENABLE + FORCE RLS**; **187** canonical permissions (no #188); **251 OpenAPI 3.1.0 paths / 327 operations**; zero FLOAT/REAL/DOUBLE money types.
- Run #393: PG16/PG17 each **147/147 backend unit + 61/61 live PG**; Web **118/118**, typecheck/build PASS; Android APK + Unit/Robolectric PASS; Batch 3 Chromium M39/M28 PASS.
- M39 browser proof: `e2e/batch3-browser-e2e.mjs:3870-4109`; asset/lease/deposit/installment/refund/termination and reload persistence; five balanced journals; AR/AP/INVENTORY/CASH/FIXED_ASSETS variance `0.00`.
- Catalogue **47/60** flags true; vertical closure **46/60**, with **M57 PARTIAL** excluded. All M01–M60 across E1–E5 remain mandatory V1.0.
- Room v8 remains frozen; SHA-256 `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`; Git blob `6439c93eb940c02546814e89c3c41d78bbec1648` unchanged.
- Findings in PR #12 scope: **0 P0 / 0 open P1**. P2: Android Room maintenance logging has no Web Online-Only CRUD equivalent; mandatory V1.0. Existing M38 registry/REST permission alignment remains separately OPEN.
- Governance defaults: `ADR-024 = DRAFT`; `ADR-025 = DRAFT`; `TD-06 = OPEN`; TD-07/CON-14, AUD-09, M57 and C01–C09 remain mandatory/open or NOT_VERIFIED. CI does not prove live Cloud SQL, production, physical Android or printer gates.
- Six documentation files are updated in one commit after Run #393; snapshot `docs_commit_ci` remains `NOT_RECORDED` by causality rule.

---

## 1. معجم تصنيفات الصدق الدليلي المشدّد (مُلزِم في كل التقارير)

| الوسم الرسمي | المعنى الدقيق وغير القابل للتوسيع |
|---|---|
| `CODE PRESENT` | شفرة مصدرية أو ملف SQL أو ملف اختبار موجود فعلياً على القرص — **لا يثبت وحده نجاح البناء أو الاختبار أو التشغيل الحي**. |
| `STATIC FILE INSPECTED` | ملف JSON / OpenAPI / SQL / Kotlin فُحص برمجياً أو نصياً في هذه الجولة دون تشغيل محرك قواعد بيانات أو بناء جديد. |
| `PRIOR LOCAL ARTIFACT ON DISK` | ناتج محفوظ مسبقاً على القرص (مثل ملفات `JUnit XML` بطابع `2026-12-13T18:10..18:11Z`) — **لا يعني إعادة تشغيل الاختبارات في هذه الجولة الوثائقية**. |
| `EXECUTOR REPORT` | نتيجة موثّقة في تقرير سابق أعدّه المنفذ (`BATCH1..5_BUILD_AND_TEST_EVIDENCE.md`) — **لا تُعامل وحدها كإثبات مستقل**. |
| `LOCAL VERIFIED (CURRENT ROUND)` | فحص مباشر نُفذ فعلياً داخل `/app/applet` في هذه الجولة (مثل جرد الـ `54` ملفاً، حساب `SHA-256`، تدقيق `permissions.ts`، فحص الروابط). |
| `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` | أدلة تحقق مستقل قدّمها المالك والمهندس المعماري بعد فحص مباشر لسجل GitHub Actions (لا يدّعي المنفذ الوصول لـ GitHub بنفسه)، وتُحصر حصرياً بالمستودع والـ Commit والتشغيل المذكورين فقط، ولا تشمل `Cloud SQL` الإنتاجية أو الأجهزة الحقيقية. |
| `GITHUB CI VERIFIED` | تحقق مستقل عبر GitHub Actions للمهام والفحوص التي نجحت فعلياً فقط (تاريخياً في التشغيل `49153275616` على `MIZAN-ERP`: مهمتا `PostgreSQL 17/16` فقط؛ وفي بوابة `Wave 1 = ACCEPTED` بالتشغيل `49174797018` على `MIZAN_COM-ERP`: المهام الأربع بالكامل في بيئة CI المؤقتة فقط). |
| `ANDROID BUILD BLOCKED` | توقّف بناء Android في تشغيل CI محدد قبل الوصول إلى الاختبارات بسبب قيد مانع (`BLOCKED`)؛ ينطبق تاريخياً على التشغيل `49153275616`، وقد أُغلق عملياً في التشغيل `49174797018` على `MIZAN_COM-ERP`. |
| `LIVE DB VERIFIED` | تطبيق فعلي للترحيلات والاختبارات على `Cloud SQL` / PostgreSQL إنتاجي خارجي — **حالياً `NOT VERIFIED` (`CON-06`)**، ويُفصل صراحةً عن حاويات PostgreSQL المؤقتة في GitHub Actions. |
| `DEVICE VERIFIED` | تحقق عملي على جهاز أندرويد فيزيائي (كاميرا، منتقي جهات اتصال، طباعة حرارية، أوفلاين) — **حالياً `DEVICE VERIFIED: NO` (`NOT VERIFIED`)**. |
| `OPEN` / `BLOCKED` | بند غير محسوم أو مؤجّل بقرار مالك (لا يجوز إغلاقه وثائقياً). |
| `HISTORICAL` / `PROHIBITED` | وثيقة تاريخية محفوظة للقراءة فقط / إجراء محظور دون موافقة صريحة مستقلة. |

---

## 2. لوحة الأرقام التقنية المستخرجة مباشرة من الملفات الفعلية ومسارات أدلتها

> **تنبيه منهجي:** جميع القيم التالية استُخرجت برمجياً ومباشرة من الملفات الخام في `/app/applet` خلال هذه الجولة، مع تصحيح الفروقات التي وُجدت في تقارير سابقة.

| المكون / المؤشر | القيمة المثبتة من القرص | مسار الدليل المباشر | التصنيف المشدّد (محلياً) | `GitHub CI` / البيئة الحية |
|---|---|---|---|---|
| **مخطط Android `Room v8`** | `version = 8`، **`63`** جدولاً، `identityHash = a1d6dc6388c58bf16c170de1c4e3c6c3` | `app/schemas/com.example.data.local.MizanDatabase/8.json` (`sha256: c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`) | `STATIC FILE INSPECTED` (`FROZEN`) | `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` (Run `49174797018` على `MIZAN_COM-ERP`: Checksum مطابق + `BUILD VERIFIED` + `107/107`) |
| **مشغلات SQLite في Android** | **`15`** مشغلاً فريداً (`CREATE TRIGGER`) *(تصحيح لرقم `13` في وثائق قديمة)* | `app/src/main/java/com/example/data/local/MizanDatabase.kt` | `CODE PRESENT / STATIC SOURCE INSPECTION` | `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` (ضمن `107/107` في Run `49174797018` على `MIZAN_COM-ERP`) |
| **ملفات ترحيل SQL (`backend-core`)** | **25** ترحيلاً أمامياً (`0001..0025`) *(قبل `Phase 2-D`)* | `backend-core/src/db/migrations/0001..0025*.sql` | `CODE PRESENT / STATIC SQL FILE` *(لا يثبت التطبيق على قاعدة إنتاجية)* | `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` (حاويات CI مؤقتة PG16/PG17 في Run `49174797018` على `MIZAN_COM-ERP`) / `LIVE CLOUD SQL = NOT VERIFIED` |
| **جداول SQL و`FORCE RLS`** | **`144`** جدولاً بـ `ENABLE + FORCE RLS` في PG16/17 CI (ليس إجمالي CREATE TABLE)، منها **144** جدولاً بـ `ENABLE + FORCE RLS` وفق PG16/17 في Run #364 (عدد الجداول المحمية المثبتة في CI، وليس إجمالي CREATE TABLE)، و**`0`** أعمدة `FLOAT/REAL/DOUBLE` | `backend-core/src/db/migrations/0001..0007*.sql` | `CODE PRESENT / STATIC SQL INSPECTION` | `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` (PG16/PG17 مؤقتة في Run `49174797018`) / `LIVE CLOUD SQL = NOT VERIFIED` |
| **عقد `OpenAPI 3.1.0`** | **`15`** مساراً / **`15`** عملية *(قبل `Phase 2-D`)* | `backend-core/openapi/mizan-v2.openapi.json` | `STATIC FILE INSPECTED` | `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` (Run `49174797018` على `MIZAN_COM-ERP`) |
| **مصفوفة الصلاحيات (`permissions.ts`)** | **الحالة الفعلية قبل `Phase 2-B`:** **`184`** معرّفة ← **`173`** بعد `.slice(0, 173)` (**`11` مسقطة**) + **`3`** وسائط = **`176`** معترف بها. **الهدف المعتمد (`OD-2026-12-13-05`):** **`187`** معيارية (`184 + 3`) تُنفّذ في **`Phase 2-B`** *(التسمية التاريخية `Batch 6`)* | `backend-core/src/security/permissions.ts` + `backend-core/src/http/app.ts` + `backend-core/src/contracts/openapi-generator.ts` | **`CONF-06 = OWNER DECISION RATIFIED`** (`OD-2026-12-13-05`؛ الكود قبل `Phase 2-B` ما زال `176`) | بانتظار تنفيذ والتحقق من `Phase 2-B` |
| **اعتمادية `hono` في `backend-core`** | `"hono": "^4.7.6"` ضمن `dependencies` فوق Node.js (`node:http`) حصراً دون Cloudflare Workers | `backend-core/package.json` | **`CONF-05 = RESOLVED BY OWNER DECISION`** (`OD-2026-12-13-06`) | `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` (PG16/PG17 في Run `49174797018`) |
| **اختبارات Android (`JUnit XML` + `Robolectric`)** | **`16`** ملف XML بإجمالي **`107/107`** اختباراً (`0` فشل / `0` خطأ / `0` تخطي)، منها حزم Robolectric الست (**`32/32`**) | `app/src/test/` + Artifact `android-debug-unit-test-reports` (`ID: 16701558760`) | `CODE PRESENT` | **`INDEPENDENT GITHUB CI VERIFIED EVIDENCE`** (`Run 49174797018` على `MIZAN_COM-ERP` مع `Java 21`: `BUILD VERIFIED` + `TEST VERIFIED`؛ **`DEVICE VERIFIED: NO`**) |
| **اختبارات `backend-core` وPostgreSQL** | **`39/39`** اختبار Backend + **`7/7`** اختبار PG حي (PG16 وPG17) | `backend-core/test/*.test.ts` + `backend-core/test-pg/*.test.ts` | `CODE PRESENT` | **`INDEPENDENT GITHUB CI VERIFIED EVIDENCE`** (`Run 49174797018` على `MIZAN_COM-ERP` في حاويات CI مؤقتة فقط؛ `LIVE CLOUD SQL = NOT VERIFIED`) |
| **المتجهات المحاسبية الذهبية** | **`22`** متجهاً محاسبياً، `targetArchitecture = ADR-023` | `docs/v2_migration/GOLDEN_ACCOUNTING_VECTORS_22.json` (`sha256: a974e51193ad1c2694933458b189cf594a084751e01bc871d7b9839a18cc22a4`) | `STATIC FILE INSPECTED` (`UNCHANGED`) | `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` (ضمن `39/39` Backend في Run `49174797018`) |
| **قواعد `Firestore` واختباراتها** | قفل شامل للمسارات المالية في `firestore.rules` + اختبارات محاكي `firestore.test.js` (`5/5`) | `firestore.rules` + `firestore.test.js` | **`CONF-02 / AUD-08 = CLOSED`** (`Wave 1`) | **`INDEPENDENT GITHUB CI VERIFIED EVIDENCE`** (`Run 49174797018` على `MIZAN_COM-ERP`: `5/5` Emulator `TEST VERIFIED`؛ **لا نشر حي وفق `CON-06`**) |
| **جرد الوثائق المحلية والتوحيد** | **`54`** ملفاً أساسياً + توحيد الحوكمة لبوابة `Wave 1 = ACCEPTED` وقراري `OD-2026-12-13-05/06` | [`MIZAN_REFERENCE_AUTHORITY_REGISTER.md`](./governance/MIZAN_REFERENCE_AUTHORITY_REGISTER.md) | **`LOCAL VERIFIED (CURRENT ROUND)`** | — |

---

## 3. ملخص حالة المسارات والوحدات الكبرى

| المسار / القدرة | الحالة الحالية الدقيقة | الدليل / المرجع | الفجوة المتبقية |
|---|---|---|---|
| **بوابة `Wave 1` (التحصين والأدلة)** | **`WAVE 1 = ACCEPTED`** (`Run 49174797018` على `gmagencyye-sys/MIZAN_COM-ERP`: `4/4` مهام ناجحة) | `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` (القسم أدناه) | `DEVICE VERIFIED = NOT VERIFIED`؛ `LIVE CLOUD SQL = NOT VERIFIED` (`CON-06`)؛ مسار Retry `HTTP 429` غير مختبر تشغيلياً |
| **تطبيق Android (`Kotlin/Compose + Room v8`)** | `BUILD VERIFIED` + `TEST VERIFIED` (`107/107` منها `32/32` Robolectric في CI `Run 49174797018` على `MIZAN_COM-ERP`) + `Room v8` مجمّد | `app/` + Artifact `16701558760` + `AUD-10 CLOSED` | `DEVICE VERIFIED = NOT VERIFIED`؛ إكمال تكامل REST وذيول `Phase 2-E` مع بقاء `Room v8` مجمّداً؛ `AUD-09` و`TD-06` |
| **النواة الخلفية (`backend-core`)** | `BUILD VERIFIED` + `TEST/INTEGRATION VERIFIED` في حاويات CI PG16/PG17 المؤقتة (`39/39 + 7/7` في `Run 49174797018`) | `backend-core/` + `CONF-05 RESOLVED` + `CONF-06 RATIFIED` | تنفيذ `Phase 2-B` (`187` صلاحية) ثم `Phase 2-D` (وحدات `V1.0` الـ `33` + `debit_note` + تسوية Subledger-to-GL)؛ `LIVE CLOUD SQL = NOT VERIFIED` (`CON-06`) |
| **منصة الويب المستقلة (`React + TS + Vite + PWA`)** | `PENDING — SCHEDULED IN PHASE 2-H` *(التسمية التاريخية `Batch 8`)* | [`WEB_FULLSTACK_BOOTSTRAP_HANDOFF.md`](./v2_migration/WEB_FULLSTACK_BOOTSTRAP_HANDOFF.md) + [`MIZAN_UNIFIED_EXECUTION_PLAN.md`](./governance/MIZAN_UNIFIED_EXECUTION_PLAN.md) | تُنشأ وتُختبر ضمن `Phase 2-H` في المسار المتواصل بعد `B → D → E` |
| **مزامنة Android `Cloud-Linked`** | `PARTIAL / FAIL-CLOSED` (`TD-02` مغلق محلياً؛ تكامل REST مجدول في `Phase 2-E`) | `SyncOutboxRepository.kt` + `CON-11` | `TD-06 = OPEN / UNDECIDED` (صفر ترحيل تلقائي لمسودات أوفلاين) |
| **المنظومة الوثائقية الموحدة** | **`LOCAL VERIFIED (PART 1 GOVERNANCE RECONCILIATION)`** (`8` وثائق نشطة متصالحة، `0` تعديل كود/تاريخ) | `docs/governance/*`, `MIZAN_MASTER_SPEC_V2_0_UNIFIED.md`, `ADR_023`, `PROJECT_MASTER_STATUS.md`, `MASTER_CROSSWALK_AND_FEATURE_INVENTORY.md`, `MIZAN_EXECUTION_PROGRESS.md` | مراجعة المالك النهائية بعد تسليم المرحلة الثانية |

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

## GitHub Actions — `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` (`Wave 1 Gate ACCEPTED` — Run `49174797018` / `gmagencyye-sys/MIZAN_COM-ERP`)

> **ضابط أمانة صارم:** هذه النتائج قدّمها المالك والمهندس المعماري بعد مراجعة مستقلة مباشرة لـ GitHub. المنفذ البرمجي **لم** يتصل بـ GitHub ولم يشغّل GitHub Actions بنفسه. وتُحصر هذه الأدلة **حصرياً** بمستودع `gmagencyye-sys/MIZAN_COM-ERP` ولا يجوز نقلها إلى `gmagencyye-sys/MIZAN-ERP` أو `gmagencyye-sys/mizan-accounting-pwa`.

- **المستودع الحصري (`Exclusive Repository`):** `gmagencyye-sys/MIZAN_COM-ERP`
- **الفرع (`Branch`):** `main`
- **الـ Commit المختبَر (`head_sha`):** `d9151eeb7557fd4d2a6568df8745a7db1f2e9d77`
- **معرّف التشغيل (`GitHub Actions Run ID`):** `49174797018`
- **النتيجة الإجمالية (`Overall Conclusion`):** **`completed / success`** (**الوظائف الأربع نجحت بالكامل — بوابة `Wave 1 = ACCEPTED`**)

| الوظيفة (`Job`) | النتيجة | الأدلة المثبتة من المراجعة المستقلة | التصنيف المشدّد |
|---|---|---|---|
| **1. Android Build + Robolectric + Room v8** | **`SUCCESS`** | `:app:assembleDebug` ناجح مع `Java 21`؛ `16` ملف JUnit XML = **`107/107`** اختبارات ناجحة (`0` إخفاق، `0` خطأ، `0` تخطي)، منها حزم Robolectric الست (**`32/32`**)؛ Artifact `android-debug-unit-test-reports` ID **`16701558760`**؛ بصمة `Room v8` (`app/schemas/com.example.data.local.MizanDatabase/8.json`) = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` | `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` (`BUILD VERIFIED` + `TEST VERIFIED` في CI؛ **`DEVICE VERIFIED = NOT VERIFIED`**) |
| **2. Backend PostgreSQL 16** | **`SUCCESS`** | **`39/39`** اختبار Backend + **`7/7`** اختبار PG حي في حاوية CI مؤقتة | `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` (`TEST/INTEGRATION VERIFIED` في حاوية CI المؤقتة فقط؛ **`LIVE CLOUD SQL = NOT VERIFIED`**) |
| **3. Backend PostgreSQL 17** | **`SUCCESS`** | **`39/39`** اختبار Backend + **`7/7`** اختبار PG حي في حاوية CI مؤقتة | `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` (`TEST/INTEGRATION VERIFIED` في حاوية CI المؤقتة فقط؛ **`LIVE CLOUD SQL = NOT VERIFIED`**) |
| **4. Firestore Rules Emulator** | **`SUCCESS`** | **`5/5`** اختبارات قفل `firestore.rules` (إغلاق `CONF-02 / AUD-08`) | `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` (`TEST VERIFIED`؛ **لا نشر إنتاجي وفق `CON-06`**) |

### مؤهلات الصدق غير القابلة للإسقاط (التشغيل `49174797018`)
1. **`DEVICE VERIFIED = NOT VERIFIED`:** لم يُجرَ اختبار على جهاز Android فيزيائي أو طابعة حرارية `80mm` أو كاميرا/منتقي جهات اتصال حية.
2. **`LIVE CLOUD SQL = NOT VERIFIED` (`CON-06`):** نجاح PG 16/17 جرى داخل حاويات GitHub Actions المؤقتة فقط، ولا يوجد تفعيل أو نشر أو فوترة على `Cloud SQL / Cloud Run / Firebase Production`.
3. **مسار إعادة المحاولة `HTTP 429`:** محفوظ بالكامل في `.github/workflows/mizan-ci-postgres-and-android.yml` لكنه **غير مختبر تشغيلياً** لأن التشغيل `49174797018` نجح من المحاولة الأولى (`Attempt 1`).
4. **استقلال المستودعات:** يبقى التشغيل التاريخي `49153275616` أعلاه خاصاً بـ `gmagencyye-sys/MIZAN-ERP`، بينما يختص التشغيل `49174797018` حصرياً بـ `gmagencyye-sys/MIZAN_COM-ERP`.

---

## 4. ما لم يُتحقق منه بصدق (`NOT VERIFIED` — قائمة صريحة)

1. **الأجهزة الحقيقية (`DEVICE VERIFIED: NO`):** لا يوجد جهاز أندرويد فعلي أو محاكي تفاعلي لاختبار الكاميرا أو منتقي جهات الاتصال أو الطباعة الحرارية `80mm` أو سيناريوهات انقطاع الشبكة الحية.
2. **قاعدة بيانات `Cloud SQL` الإنتاجية والنشر الخارجي (`Cloud SQL / Cloud Run / GCS`):** محظور حالياً بموجب `CON-06`؛ ونجاح اختبارات PostgreSQL 16 و17 داخل حاويات GitHub Actions المؤقتة (في Run `49153275616` وRun `49174797018`) **لا يثبت** نشر الترحيلات أو اتصالاً أو تكاملاً إنتاجياً مع `Cloud SQL`.
3. **مسار إعادة المحاولة `HTTP 429` في CI Android:** الكود محفوظ في الـ Workflow لكنه غير مختبر تشغيلياً في Run `49174797018` لنجاح المحاولة الأولى.
4. **بيئة `Git` المحلية داخل `/app/applet` (`NO .git`):** التحقق من الفروقات المحلية يعتمد على نسخ الأساس والـ `diff -u` والبصمات (`SHA-256`) وليس `git status/diff`.
5. **التفاصيل الفرعية المبتورة لـ `OD-2026-12-13-03` و`OD-2026-12-13-04`:** مصنفة `NOT VERIFIED` حتى يثبّت المالك نصها الكامل (`CONF-08`).
6. **البنود المفتوحة (`TD-06`, `CONF-03 / AUD-09`, `TD-07 / CON-14`):** تبقى مفتوحة وموثقة دون إغلاق ضمني.

---

## 5. إقرار عدم الاعتماد الذاتي
هذا السجل أعدّه المنفذ البرمجي بناءً على الأدلة المحلية المقروءة داخل `/app/applet` فقط، **ولا يُعد اعتماداً نهائياً**؛ ويظل الاعتماد والقرار النهائي لمالك المشروع والمراجعة الهندسية المستقلة.


---

## ملحق حالة محلي — إغلاق `E1` وإكمال `E2` (`LOCAL_VERIFIED_PENDING_CI` — استهداف `Run 123`)
- **خط الأساس المعتمد (`GitHub CI`):** Commit `c740e6a024375feff748f1fbb73712d56206ed93` — `Run 122` (`51417876904`): `10/10 SUCCESS`.
- **الأرقام الذهبية المحلية المحدّثة:** `23` ترحيلاً (`0001..0023`) | `135` جدول `FORCE RLS` | `187` صلاحية قياسية (لا صلاحية #188) | `191` مسار / `245` عملية OpenAPI 3.1 | `Room v8` `8.json` ثابت (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`).
- **نتائج الفحص المحلي (`EXIT 0`):** Backend `124/124` (25 suites) + `sql:audit` (`23` migrations PASS); Web `88/88` + `typecheck` + `build`; `e2e/*.mjs` (`4/4 node --check`).
- **[سجل تاريخي مرجعي غير حاكم — الحالة السابقة لـ PR #9]** كانت ADR-024/025 بحالة DRAFT وRoom v9 + SQLCipher بحالة PROPOSED. الحالة الحالية: ADR-024/025 ACCEPTED — OWNER APPROVED FOR V1.0 UNIVERSAL; AUD-09 backend locked 0..6 BigInt / Android alignment pending E5; AUD-10=CLOSED; AUD-08=CI_VERIFIED / LIVE_NOT_VERIFIED; TD-06=OPEN Android/M57 only; TD-07/CON-14=OPEN E5.

---

## PR #9 — Historical Owner-approved state (superseded by PR #10)

Code HEAD 949ba405911449c9873aaf7485a67692e71f3318; Run #364 (51758273286) completed 10/10 SUCCESS, 0 failed, 0 P0 proven. Web test suite 107/107 including numeric functional_module_id parity and tampered-ID rejection; Android APK and Unit/Robolectric succeeded; Room v8 checksum matched. V1.0 Universal = all 60 modules, E1:2 / E2:17 / E3:16 / E4:17 / E5:8; registry flags 42 true / 18 false do not imply vertical closure. Backend: 25 migrations; OpenAPI 3.1.0 (216 paths / 280 operations); 187 permissions; 144 ENABLE+FORCE RLS tables verified in temporary PG16/17 CI; zero FLOAT/REAL/DOUBLE. ADR-024/025 accepted. AUD-09 backend canonical lock / Android alignment pending E5; AUD-10=CLOSED; AUD-08=CI_VERIFIED / LIVE_NOT_VERIFIED; TD-06=OPEN Android/M57 only; TD-07/CON-14=OPEN E5. M57 true inherited flag means partial structure only; live Cloud-Linked sync remains not vertically closed. CONF-07 external instructions only; CONF-08 preserve accepted intermediate record/OD-05 with truncation disclosed. M59 exact note preserved. app/** and Room v8 frozen to E5 unlock. C01–C09 remain NOT_VERIFIED.


---

## PR #10 — E4 Slice 1 M35 + M36 closure (2026-12-25)

**Exact code HEAD:** `b1ac2ba4a851e160ce90ef118273bdc731303f4b` · **main base:** `99159e27318b7dd974207d8a99cf23cee4e88bce` · **Run #370:** [51814716933](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/51814716933) — **10/10 SUCCESS**.

### 1. New E2E-working features
- **M35:** UI `web-app/src/components/e4/CostCentersView.tsx:73,301`; REST `backend-core/src/http/e4-routes.ts:119,216`; Chromium flow `e2e/batch3-browser-e2e.mjs:2970–3055`.
- **M36:** UI `web-app/src/components/e4/BudgetsView.tsx:72,712`; REST `backend-core/src/http/e4-routes.ts:356,367`; BigInt math in `backend-core/src/contracts/e4-m35-m36-schemas.ts`; shared guard in `backend-core/src/db/budget-guard.ts:51+`.
- Batch 3 Chromium reports 0.00 AR/AP/INVENTORY/CASH/FIXED_ASSETS; CASH-zero assertion remains `e2e/batch3-browser-e2e.mjs:3618`.

### 2. Closed accounting operations
- **E4 / M35:** dimensions, hierarchical cost centers, concurrent cycle prevention, composite tenant FKs, posting attribution, base_amount_minor summaries, reversals, audit and M56 dynamic snapshot.
- **E4 / M36:** draft/edit/approve/lock, approved-line immutability, BigInt variance/utilization, zero-budget cases, universal guard on eight posting paths, 409 rollback without partial journals/postings, advisory and reversal behavior.
- PG regression lines: DDL order `backend-core/test-pg/e4-m35-m36-cost-centers-budgets.pg.test.ts:264`; full E4 proof `:278`; approval/posting race `:910`; existing cycle/overspend race `:1035`. Four E4-specific tests pass on both PG16 and PG17.

### 3. GitHub Actions and CI evidence
- Run #370 `51814716933`: 10/10 on exact code HEAD `b1ac2ba4a851e160ce90ef118273bdc731303f4b`.
- PG16/17 each: 55/55 live tests; Backend unit 138/138; SQL audit 26 migrations / 0 FLOAT/REAL/DOUBLE; E4 tests 4/4.
- Web PWA 110/110; Android APK and Unit/Robolectric pass; Room v8 hash `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- Batch 3, O2C, P2P/Inventory, Mobile/Tablet, Firestore emulator and Docker pass.
- OpenAPI 3.1.0: 228 paths / 296 operations; FORCE RLS 146; permissions 187, no #188.

### 4. Findings and governance
- 0 P0 proven; 0 open P1 in PR #10 scope. SURGICAL_FIX #8070795027 is closed.
- Catalogue flags 44/60 true and 16 false; owner vertical count 43/60 excluding inherited partial M57.
- ADR-024/025 ACCEPTED; TD-06 OPEN; TD-07/CON-14 OPEN; AUD-09 Android alignment pending E5; M57 partial/open; remaining E4/E5 obligations remain mandatory V1.0.
- C01–C09 = NOT_VERIFIED. CI is not live or physical evidence.
- Protected assets frozen; company-accounting was not inspected or touched. Historic E1/E2 matrix unchanged.
- Next planned slice: PR #11 — E4 Slice 2, M37 Employees + M38 Payroll via M28; no V1.0 deferral.


## PR #11 — Current E4 Slice 2 status (2026-12-25)



---

## PR #11 — E4 Slice 2: M37 Employees + M38 Payroll / M28 Disbursement (2026-12-25)

### Exact code and CI evidence
- PR #11: `feat/pr11-e4-m37-m38-hr-employees-payroll` → `main`; base `00d7d74365658f8a97a88e4b5d4e719c83fc83d6`; exact tested code HEAD `6827fb4ebbc5aeb296b2891ffe89819c8cfaa76b`.
- Run #388 ([388 — 51843424882](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/51843424882)) completed **10/10 SUCCESS** on that exact HEAD; all 10 jobs passed, zero failures.
- PR #11 remains **OPEN + DRAFT** until the post-documentation HEAD receives its own 10/10 run.
- This section records the code-head run only. The documentation commit's CI starts after that commit and is not evidence for this snapshot.

### M37 — Employees & HR Directory
- UI: `web-app/src/components/e4/EmployeesView.tsx:39-45,85-104,134-186`.
- REST: `backend-core/src/http/hr-payroll-routes.ts:116-181`; read uses `entity.members.read`, mutations use `entity.members.manage`.
- PostgreSQL: additive employee validation, currency and cost-center constraints in Migration 0027.
- Chromium proved create → REST 201 → PostgreSQL values/cost-center link → browser reload persistence (`e2e/batch3-browser-e2e.mjs:3085-3154`).

### M38 — Payroll Runs & Disbursement via M28
- UI: `web-app/src/components/e4/PayrollRunsView.tsx:303-355`.
- REST: `backend-core/src/http/hr-payroll-routes.ts:184-305`; read: `journal_entry.read` + `report.cost_margin.read`; draft create/update: `journal_draft.create/update`; approval: `approval.approve`; posting: `journal_entry.post`; cancellation: `journal_draft.delete` or `approval.reject`; disbursement: `payment.post`.
- Migration: `backend-core/src/db/migrations/0027_e4_m37_m38_hr_employees_and_payroll.sql` (forward-only, additive).
- Chromium/PG proof: gross 210000, deductions 10000, net 200000; active employee-period claim; distinct Maker/Checker; approved and posted accrual with balanced journal; partial cash payment 80000 followed by final 120000; two posted payments/disbursement records; allocation total 200000; no over-allocation; final reload rehydrates posted + paid; audit actions recorded.
- Direct PG assertions require AR/AP/INVENTORY/CASH/FIXED_ASSETS variance = `"0"`; Batch 3 completed successfully and log reports `0.00` variance across all five.

### RBAC disclosure — M38 catalogue/REST alignment remains OPEN
- Universal catalogue: `required_read_permission = expense_claim.read` at `backend-core/src/contracts/universal-registry-schemas.ts:113`.
- Actual REST GET list/detail: `journal_entry.read` **and** `report.cost_margin.read` at `hr-payroll-routes.ts:185-200`.
- Compensation-field projection additionally requires `sales_invoice.margin.read`, `item.cost.read`, and `report.cost_margin.read` (`backend-core/src/security/permissions.ts:304-307`).
- This is an explicit open catalogue-to-REST RBAC alignment item; REST enforcement remains authoritative. No permission #188 was introduced.

### Run #388 technical totals
- Forward migrations: **27** (`0001..0027`); SQL/Drizzle audit: **0 FLOAT/REAL/DOUBLE**.
- PostgreSQL 16 and 17 each: **143/143** backend unit tests, **58/58** live PostgreSQL tests, **149 FORCE RLS** tables.
- Web PWA: **116/116** tests; TypeScript and production build PASS.
- OpenAPI 3.1.0: **237 paths / 309 operations**.
- Canonical RBAC: **187 permissions**; no #188.
- Android APK + Unit/Robolectric PASS on first attempt. Room v8 Freeze Check passed with SHA-256 `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- Room v8 Git blob SHA is `6439c93eb940c02546814e89c3c41d78bbec1648` on both PR HEAD and base `main`; the blob is identical across both refs.

### 60-module scope versus vertical closure
- Catalogue flags: **46/60** `is_implemented=true`; **14/60 false**: `M39,M40,M41,M42,M43,M44,M46,M47,M49,M50,M53,M54,M59,M60`.
- Vertically proven: **45/60**, excluding inherited partial **M57**. Catalogue flags are not vertical closure.
- All 60 modules M01–M60 across E1–E5 remain mandatory V1.0 Universal obligations. PR #11 does not declare V1.0 complete.
- All 14 false modules above remain mandatory V1.0 delivery; M57 stays PARTIAL/open.

### Governance and remaining gates
- `ADR-024 = ACCEPTED`; `ADR-025 = ACCEPTED`.
- `TD-06 = OPEN`; `TD-07 / CON-14 = OPEN`; `AUD-09 Android alignment = OPEN`; `M57 = PARTIAL`.
- `C01–C09 = NOT_VERIFIED`; CI evidence does not substitute for physical/live verification.
- `M59` discrepancy remains verbatim: `فروقات_الوحدات!B63 = A4 Printing`; `فروقات_الوحدات!C63 = Post-V1.0 / V1.x`; Owner roadmap label = `A4 Printing & Stationery Layouts`.
- `company-accounting` remains NOT_INSPECTED / NOT_TOUCHED. The historical `E1_E2_CLOSURE_EVIDENCE_MATRIX.md` is unchanged.
- Next planned slice after PR #11 governance completion: **PR #12 — E4 Slice 3, M39 Asset & Property Rental Leases**.

---

## PR #13 — RBAC 257 Catalog and M38 Alignment (2026-12-26)

Code HEAD 2e9447e663591285ea72fed7db4beeb691a1abf2; Run #400 (51882570525) = 10/10 SUCCESS. Canonical RBAC 257 = 254 Core + 3 Media/Identity; 70 new permission keys; 200 explicit grants (Owner 70, Admin 70, Accountant 20, Operator 28, Viewer 12). Migration 0029 makes 29 forward migrations and updates twelve module read mappings plus M48 label; M47/M49 unchanged, no new tables/RLS, migrations 0001..0028 immutable. M38 registry/REST/Web read gate now aligns on payroll_run.read; report.cost_margin.read remains for sensitive projections. M38 P2 CLOSED.

Run #400: PG16/PG17 each 148/148 unit and 62/62 live PG; 151 FORCE RLS; zero FLOAT/REAL/DOUBLE; Web 118/118; Android APK/Robolectric and Room v8 check PASS; O2C/P2P/Batch3 Chromium, Firestore, Docker and Mobile/Tablet PASS. No new financial/inventory posting slice is claimed; existing reconciliations remain 0.00 and five protected zero assertions are unchanged.

Findings: 0 P0 / 0 P1 in PR13. P2: descriptive Docker migration comment says 23 while runtime verifies 29; prior M39 Android maintenance/Web Online-Only parity remains open. Catalogue 47/60; vertical 46/60; M57 PARTIAL. ADR-023 FROZEN; ADR-024/025 ACCEPTED; TD-06, TD-07/CON-14, AUD-09 OPEN; C01–C09 NOT_VERIFIED. All M01–M60 mandatory V1.0 Universal.

---

## PR #14 — E4 Slice 4: M40 Projects & Time Tracking (2026-12-26)

### 1. New E2E-working features
- Web UI: `web-app/src/components/e4/ProjectsTimeView.tsx:411,480,756,778` — project lifecycle, assignable-employee picker, time-entry forms, BigInt summary and cost redaction.
- Typed Web API: `web-app/src/api/mizanApiClient.ts:4980-5121`.
- REST/OpenAPI: `backend-core/src/http/projects-time-routes.ts:145-454`; includes `GET /projects/assignable-employees`, projects, statuses, time entries and Maker/Checker actions.
- PostgreSQL repository: `backend-core/src/db/pg-projects-time-repository.ts:224-326,347-415,611-692,725-838,982-1224`; tenant-scoped transactions, audit, idempotency, row locks and BigInt calculations.
- Migration: `backend-core/src/db/migrations/0030_e4_m40_projects_and_time_tracking.sql:1-303`; fail-closed legacy checks, AE-composite FKs, pinned trigger search_path and approved-row immutability.
- Tests: `backend-core/test-pg/e4-m40-projects-time.pg.test.ts:221-785`; `web-app/test/e4-m40-web.test.ts:12-47`; Chromium `e2e/batch3-browser-e2e.mjs:4109-4220`.
- Registry M40 is implemented in both catalogs: `backend-core/src/contracts/universal-registry-schemas.ts:115`; `web-app/src/domain/modulesCatalog.ts:145`. M40 dependencies are M35 and M37. Catalog flags are now 48/60 true and 12/60 false.

### 2. Closed accounting / inventory operations with reconciled effect
- M40 adds project and time-management records only; it creates no automatic journal entries, cash postings, inventory movements or accounting transactions.
- M40 tests assert the five reconciliation views remain exactly zero. Batch 3 browser/PG logs confirm 0.00 variance for AR/AP/INVENTORY/CASH/FIXED_ASSETS. No new accounting or inventory posting slice is claimed closed by PR #14.

### 3. GitHub Actions 10 jobs and independent container evidence
- Exact code HEAD: `c66f2e2f69e07bcbe56898bd43e969a77b4d9821`; PR #14 Run #405 (`51974318613`) = **10/10 SUCCESS**, completed `2026-12-26T16:23:54Z`.
- PG16 and PG17 each: 151/151 backend unit tests; 65/65 live PostgreSQL tests; true TCP two-connection concurrency with independent PIDs; 30 migrations; 151 FORCE RLS; zero FLOAT/REAL/DOUBLE.
- M40 PG proofs: CRUD; AUD-09 BigInt; Maker/Checker and 403 self-approval denial; approved-row SQL UPDATE/DELETE freeze; five-role RBAC; cost redaction; AE A/B isolation; M56 snapshot inclusion and AE isolation; 0.00 reconciliations.
- Web: 121/121 tests, typecheck and production build PASS. Chromium marker: `E4_M40_PROJECTS_TIME_BROWSER_E2E=PASS` (45 minutes × 10,000 minor units = 7,500; Maker/Checker; reload and PostgreSQL persistence). O2C, P2P/Inventory, Batch3, Mobile/Tablet, Firestore, Docker and Android/Robolectric also PASS.
- Room v8 checksum verified unchanged: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- These are GitHub Actions container/emulator tests, not C01–C09 physical/production verification; all C01–C09 remain NOT_VERIFIED.

### 4. Findings and governance
- **0 P0 proven; 0 open P1 in PR #14 scope.**
- P2: Migration 0030 enforces AE-composite FKs in PostgreSQL, while Drizzle does not declare every corresponding composite relationship. Runtime PostgreSQL constraints were exercised and passed; retain this SQL/Drizzle representation gap as disclosed.
- P2: M39 Android maintenance-log functionality still lacks a Web Online-Only CRUD/API counterpart.
- Android M40 parity remains **OPEN (E5)**. PR #14 closes M40 only on Backend/PG/Web/Chromium; no Android source or Room v8 unlock is implied.
- ADR-023 FROZEN; ADR-024/025 ACCEPTED; TD-06, TD-07/CON-14 and Android AUD-09 remain OPEN; M57 PARTIAL; C01–C09 NOT_VERIFIED. All M01–M60 remain mandatory V1.0 Universal.
- M59 discrepancy preserved verbatim: `فروقات_الوحدات!B63 = A4 Printing`; `فروقات_الوحدات!C63 = Post-V1.0 / V1.x`; Owner label `A4 Printing & Stationery Layouts`.


## M41 — PR #17 follow-up hardening and currency-safe cost summary

- PR #17 merged by squash at `ab336cceeb874027c069793216af14fa76870cff`; exact `main` push Run #445 completed `10/10 SUCCESS` on that SHA. PR-head Run #444 also completed `10/10 SUCCESS`.
- Backend groups work-order estimated/actual minor-unit totals by `currency_code` using BigInt; it never adds minor units from different currencies. The response exposes `cost_currency_code` for a single-currency result and `totals_by_currency` for the breakdown. Source: `backend-core/src/db/pg-work-orders-repository.ts:330-373`; contract: `backend-core/src/contracts/work-orders-schemas.ts:145-168`.
- Web cost cards display each currency bucket with its own currency scale: `web-app/src/components/e4/WorkOrdersView.tsx:70-95`. Cost data remains permission-redacted without `report.cost_margin.read`.
- Chromium reload/freeze assertions and the previously added type/priority filters and cost cards are included in the merged M41 follow-up. See PR #17 and Run #444 / Run #445 evidence.
- **P2 OPEN:** accounting semantics for total cost variance when open and cancelled work orders are included remain pending an explicit Owner/accounting decision. Currency-safe grouping does not resolve this policy question.
- No accounting journal or inventory posting closure is claimed. AR/AP/INVENTORY/CASH/FIXED_ASSETS remain `0.00` reconciliation invariants.
- Android M41 parity remains OPEN (E5); C01–C09 remain NOT_VERIFIED. PR #17's GitHub CI is not physical-device or production-live proof.


---

## PR #19 — M42 Bill of Materials: E4 Slice 6 vertical closure (2026-12-27)

**Merge:** [PR #19](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/pull/19), Squash SHA `27cbccdcd3e1e1032203d3983ceb1cb93c444c12`.  
**PR code HEAD:** `d390f4f8643497e34d9540554e4a45e0011eb093`; 7 commits; 50 files.  
**PR CI:** [Run #451](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/52139664805) — 10/10 SUCCESS on exact code HEAD.  
**Main-push CI:** [Run #452](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/52147257005) — 10/10 SUCCESS on exact Merge SHA; all ten jobs completed successfully. `AUDIT_PASS_MERGED` comment ID `8126703757`.

### M42 delivered vertical scope
- Web Online-Only BOM UI: `web-app/src/components/e4/BomView.tsx`; typed API client and catalog sync.
- Backend REST/Hono + Zod/BigInt contracts/OpenAPI; PostgreSQL persistence and concurrency/freeze controls.
- Forward-only Migration `0032_e4_m42_bom_hardening.sql`; pinned trigger `search_path = pg_catalog, pg_temp`; tenant-safe integrity and immutability checks.
- Chromium Batch 3 verifies BOM create/update/deactivate/reload freeze, active M18 item lookup, audit trail, and zero accounting/inventory/production effects.
- Quantities are BIGINT decimal strings; no money/cost fields are introduced by M42.

### Governance and quantitative baseline
- **32** forward migrations (`0001..0032`); **151** FORCE RLS tables; **257** canonical permissions; permission #258 absent.
- Catalogue flags: **50/60 implemented**, **10/60 remaining**. This is a catalogue count, not a blanket assertion that every remaining module is vertically closed or that inherited M57 is complete.
- Room v8 SHA-256 remains `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`; no Android source/schema unlock.
- Migration-count workflow exception is limited to two literals 31→32. No protected assets were modified.

### Accounting / inventory boundary
M42 is structural BOM master data only. It does not create journals, postings, inventory movements, FIFO valuation/consumption, cash transactions or production orders. No new accounting/inventory closure is claimed. Existing AR/AP/INVENTORY/CASH/FIXED_ASSETS reconciliation invariants remain `0.00`.

### Open obligations — not closed by PR #19
- Android M42 parity: **OPEN (E5)**.
- M42 P2: (1) isolated Web test for hiding create/edit/deactivate controls for `bom.read`-only; (2) isolated `BomView` error-banner test for failed save/deactivate.
- M41 P2: accounting decision still required for total cost-variance semantics including open and cancelled work orders; Android M41 parity OPEN (E5).
- M39: P2 OPEN — Android maintenance-log/expense parity still lacks a Web Online-Only CRUD/API counterpart.
- M57 = PARTIAL; TD-06 = OPEN; TD-07 / CON-14 = OPEN; AUD-09 (E5) = OPEN; C01–C09 = NOT_VERIFIED.
- ADR-023 FROZEN; ADR-024/025 ACCEPTED. No acceptance here unlocks `app/**` or Room v8 before explicit E5 Owner unlock.
- All M01–M60 remain mandatory V1.0 Universal scope; no deferral or omission.

### Independent audit qualification
Audit v2.1: PG16 71/71, PG17 71/71, Backend 162/162, Web 130/130, SQL audit 32 migrations / zero float, OpenAPI zero drift, Chromium marker PASS. Four applied mutants M2–M5 were killed. M1 check #15 was not applied due to audit-script matching and is not claimed as a killed mutant. This limitation is disclosed, not silently promoted to a pass.

### CI causality
Run #451 and main-push Run #452 both completed before this documentation commit. PR #20's own CI and its later main-push CI are not recorded in the external snapshot.


---

## PR #21 (W0-A) and Staging synchronization — live evidence addendum (2026-12-27T22:57:54.612Z)

> Append-only record. Historical entries above are retained unchanged. This addendum was assembled from live GitHub, Neon and Railway connector reads at the timestamp above.

### GitHub — PR #21 closure
- PR [#21](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/pull/21) is **CLOSED / MERGED** (Squash); code HEAD `b02a269ab40485d21bbcf1f951388b8d9d8c3ad8`; merge SHA and then-current `main` HEAD: `f969a5527265f79aa7233641056f315503b266ab`; merged at `2026-12-27T22:23:25Z`.
- PR HEAD CI [Run #456](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/52174121574): **10/10 SUCCESS**, exact PR HEAD; all ten jobs completed by `2026-12-27T21:34:04Z`.
- Post-merge `main` push CI [Run #457](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/52180686555): **10/10 SUCCESS** on exact merge SHA; started `2026-12-27T22:23:28Z`, all ten jobs completed by `2026-12-27T22:27:57Z`.
- `main` contains **33** forward migration files (`0001..0033`). Room v8 `app/schemas/com.example.data.local.MizanDatabase/8.json` remains SHA-256 `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`, Git blob `6439c93eb940c02546814e89c3c41d78bbec1648`; PR #21 changed-file listing contains no Room v8 schema file.

### Neon — live Staging database
- Project `mizan-erp-staging`, branch `production` (`br-holy-butterfly-bhr1b4pv`), PostgreSQL `17.12`.
- `public.schema_migrations`: **33 rows / 33 distinct filenames**, latest `0033_w0a_platform_owned_controls.sql`; **33 valid SHA-256 / 0 invalid**. Migration files `0022..0033` matched main source hashes **12/12**.
- Public tables: **154**; RLS enabled: **151**; FORCE RLS: **151**. SECURITY DEFINER functions: **36**, owner `neondb_owner`.
- `mizan_app`: login role, `rolsuper=false`, `rolbypassrls=false`. `pgcrypto`: available in PostgreSQL, **not installed**.
- Backup branch `backup-pre-sync-0021-20261228` (`br-aged-bird-bhwnwyua`) exists. Temporary dry-run branch `br-restless-queen-bhvnwjpk` is absent.

### Railway — live Staging service
- Project `MIZAN ERP Staging`, environment `production`, service `mizan-backend-staging`: live/online, **1/1** replicas.
- Deployment `7a347f61-272f-46d7-8c2d-9f060e58e4bd`: **SUCCESS**, commit `f969a5527265f79aa7233641056f315503b266ab`.
- Railway verifier `e636763b-a6ca-4f81-9014-9f27696a6827`: `GET /api/v1/health` **HTTP 200**, 269 ms. Current query of service `level=error` logs returned **0 rows**.
- Railway variable values are redacted (`valuesRedacted=true`). Therefore the actual PostgreSQL login identity used by the application is **NOT_VERIFIED**. Neon confirms that role `mizan_app` exists and does not have BYPASSRLS; this does not prove Railway is using it.

### Governance and remaining blockers
- **P0 OPEN — deferred to W0-B:** Signed Identity Context. `mizan_app` can spoof `app.*` GUC context; `fn_append_audit_log` actor verification and `fn_wave2a_sync_workspace_membership` hardening remain required.
- W0-A operational dependency remains OPEN: no dedicated platform administration/provisioning channel for entitlements and quotas.
- M49 dependency remains OPEN: trusted `used_storage_bytes` reclaim/recovery path.
- `ADR-023 = FROZEN`; `C01–C09 = NOT_VERIFIED`; Room v8 remains frozen and unchanged. GitHub Actions containers do not prove C01–C09.
- No claim is made that W0-B is implemented, nor that Railway's database role identity has been established.

### Causality
- Snapshot generated at `2026-12-27T22:57:54.612Z`, after PR #21 Run #456 and main-push Run #457 completed. This Docs Closure PR's CI and any subsequent main-push CI are intentionally not recorded here.


---

## Docs Closure PR #25 — W0-B Signed Identity Context + PostgreSQL TLS + key rotation (live verification 2026-12-28T20:18:28.802Z)

This append-only addendum supersedes earlier W0-B/P0 and staging identity statements above. Historical evidence is retained as historical, not rewritten.

### 1. Merged implementation and CI proof
- PR #23 (W0-B) is CLOSED/MERGED. Exact PR code HEAD: `3565c66b9872ba8997d4f565f8e8176018d019ad`; squash Merge SHA: `c6e04e99265ceec05930f9e3ab2df9af131c1102`.
- PR-head Run #476 (`52350072792`) completed **10/10 SUCCESS** on that exact PR HEAD. Main-push Run #477 (`52352419279`) completed **10/10 SUCCESS** on the exact merge SHA. PR #23 `AUDIT_PASS_MERGED` comment: [#8159455232](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/pull/23#issuecomment-8159455232).
- W0-B PostgreSQL coverage recorded in the final audit: PG16 **73/73 PASS**, PG17 **73/73 PASS**, including signed-envelope verification, role/RLS and SECURITY DEFINER ownership assertions. Migrations `0034` and `0035` are present in the merged code. `fn_verify_envelope` verifies the signed transaction context; tests cover invalid/expired/mismatched contexts and authorization boundaries.
- PR #24 (PostgreSQL TLS root hardening) is CLOSED/MERGED. Exact PR HEAD: `dc0c6b2670fc05aaf28960c002a56d01e4151b60`; squash Merge SHA: `60e568f6db4ecd92292e53d785c3e13a442ee499`.
- PR-head Run #491 (`52367873239`) completed **10/10 SUCCESS** on exact PR HEAD. Main-push Run #493 (`52370385000`) completed **10/10 SUCCESS** on exact merge SHA. PR #24 `AUDIT_PASS_MERGED` comment: [#8162202018](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/pull/24#issuecomment-8162202018).

### 2. Live Neon production state after key revocation
- Direct read-only query on branch `production` (`br-holy-butterfly-bhr1b4pv`), without selecting or printing `signing_keys.key`: active signing keys **1**; old kid `w0b-2f0c13a9314fd3c7f87e5d88` active rows **0** and `not_after <= now()` rows **1**.
- The Owner reported the atomic five-condition revocation and `CLEANUP_DONE`; this audit independently confirms the resulting DB state, not the internal atomic transaction history.
- Live catalog counts: `public.schema_migrations` **35**; `pgcrypto` installed in `mizan_auth`; **151** FORCE RLS tables; **46/46** SECURITY DEFINER functions owned by `neondb_owner`; `mizan_app` is `NOSUPERUSER + NOBYPASSRLS`.
- Backup branches `backup-pre-w0b-0033-20261228` and `backup-pre-sync-0021-20261228` remain `READY`; `dryrun-w0b-0035-20261228` is absent.

### 3. Post-revocation Railway Staging proof
- `mizan-backend-staging` deployment `0fb9f97c-b35f-4c8f-a736-b14549eeada9` is `SUCCESS` on exact main SHA `60e568f6db4ecd92292e53d785c3e13a442ee499`; service Online **1/1**, no pending work.
- Independent Railway HTTP verifier [`60edbe30-b801-4490-b4cb-d51712d59bf9`](https://railway.com) is **VERIFIED**: `GET /api/v1/health` → HTTP **200**, body `ok:true`, 334 ms.
- Runtime log queries from deployment start through the recorded check window returned: `level=error` **0**; `pg-connection-string` warning marker **0**; `UNSAFE_DATABASE_ROLE` **0**; `DB_CONTEXT_SIGNING_KEY_MISMATCH` **0**.
- The merged `node-server.ts` executes `mizan_auth.fn_assert_signing_key` and `assertSafeRuntimeRole` before `server.listen`. Successful health on this post-rotation deployment is evidence that both startup gates passed. Neon independently confirms the runtime role attributes; the source's recursive runtime-role assertion guards privileged memberships.

### 4. Defect and governance disposition
- **Signed Identity Context P0: CLOSED for W0-B** by the merged migrations `0034/0035`, signed envelope verifier, PG16/PG17 RLS/security CI, exact merge/main-push 10/10, live Neon role/key state, and successful post-rotation Staging startup/health.
- **0 P0 proven** in this W0-B/TLS closure scope. This is not a claim that all project P0/P1/P2 or all V1.0 obligations are closed.
- `C01–C09 = NOT_VERIFIED` explicitly remains. `TD-06 = OPEN`; `TD-07/CON-14 = OPEN`; `AUD-09 = OPEN (E5)`; `M57 = PARTIAL`. W0-A platform entitlement provisioning and M49 trusted storage reclaim remain OPEN. All M01–M60 remain mandatory V1.0.
- No accounting or inventory operation was newly executed or closed by these security changes; no journal, stock, cash, AR/AP or reconciliation effect is claimed. Existing five reconciliation invariants are not reinterpreted as new business closure evidence.
- ADR-023 remains FROZEN; ADR-024/025 accepted do not unlock `app/**` or Room v8. No application code, migrations, workflows or protected assets are changed by this Docs-only PR.

### 5. Causality
- Snapshot timestamp: `2026-12-28T20:18:28.802Z` UTC, after all evidence above was retrieved.
- PR #23 Runs #476/#477 and PR #24 Runs #491/#493 completed before this snapshot.
- PR #25's own CI and its future main-push CI are intentionally **NOT_RECORDED** in this commit; append them only after they complete.
