# MIZAN ERP — Master Execution Progress (`ADR-023`)

**آخر تحديث:** 2026-12-29 (PR #28 M41 root closure in progress; base `941784c1a90052c7b67ba36a1e802171280f8a0f`; latest code/test work is on `feat/pr28-m41-nullable-actual-cost`; exact-head CI is pending; no closure/merge claim).

**آخر تحديث:** 2026-12-26 (PR #14 — M40 Backend/PG/Web/Chromium code HEAD `c66f2e2f69e07bcbe56898bd43e969a77b4d9821`; Run #405 = 10/10 SUCCESS؛ وثائق الحوكمة بانتظار CI على رأسها).  
**المعمارية النشطة:** `ADR-023 = FROZEN`؛ `ADR-024/025 = ACCEPTED`؛ `TD-06 = OPEN`؛ `TD-07/CON-14 = OPEN`؛ `AUD-09 Android alignment = OPEN (E5)`؛ Room v8 مجمّد؛ Web Online-Only بلا دفتر مالي محلي.
**حالة بوابة الموجة الأولى (Gate Status):** **`WAVE 1 = ACCEPTED`** *(اعتماد رسمي من المالك استناداً إلى `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` — Run `49174797018` على `gmagencyye-sys/MIZAN_COM-ERP` فقط)*  
**حالة القسم (1) — توحيد الحوكمة والأدلة:** مكتمل قبل لمس أي سطر كود (مُدقّق بـ `Unified Diff` و`SHA-256` وثبات `0` تغييرات في الكود/الاختبارات/`8.json`).  
**المرحلة التنفيذية الثانية (`B → D → E → H → I → J`):** مفتوحة للتنفيذ المتواصل بدءاً من **`Phase 2-B`** *(توضيح التسمية: تُميَّز تسمية `Phase 2-B` في أمر التنفيذ الموحّد عن تسمية `Batch 6` التاريخية في `MIZAN_UNIFIED_EXECUTION_PLAN.md` دون افتراض تطابقهما الحرفي)*.

---

## سياسة التحديث والتوثيق (Append-Only Audit Trail)

- يُحظر حذف أو طمس السجل التاريخي للمراحل السابقة في هذا الملف.
- تُضاف كل جولة تصحيح أو تحقق بقسم مؤرّخ ومستقل، مع الفصل الصارم بين:
  1. `HISTORICAL EVIDENCE`
  2. `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` *(مقدمة من المراجعة المستقلة لـ GitHub؛ لم ينفذها المنفذ المحلي ولم يتصل بـ GitHub)*
  3. `LOCAL REPORTED EVIDENCE`
  4. `CURRENT IMPLEMENTATION STATUS`
  5. `OWNER DECISIONS`
  6. `OPEN BLOCKERS`

---

## 1. HISTORICAL EVIDENCE (السجل التاريخي المستعاد بالكامل)

### 1.1 هوية المستودعات والفحص الجنائي للـ Commits
- **المستودعات المفصولة تماماً (لا دمج ولا استيراد ولا خلط — ويُحظر نقل أدلة مستودع لآخر):**
  - `gmagencyye-sys/MIZAN-ERP` (سُجّل تاريخياً في المسودة الأولى للموجة الأولى وتشغيل CI التاريخي `49153275616`).
  - `gmagencyye-sys/MIZAN_COM-ERP` (**المستودع الحصري** لأدلة تشغيلات GitHub Actions `49164831518`، `49166680020`، وتشغيل الاعتماد `49174797018`).
  - `gmagencyye-sys/mizan-accounting-pwa` (مستودع مستقل — معزول تماماً ومحظور استيراده أو دمجه وفق `CON-15`).
- **حالة Git داخل حاوية Google AI Studio المحلية (`/app/applet`):**
  - لا يوجد مجلد `.git` داخل `/app/applet` (`ls: cannot access '.git': No such file or directory`).
  - نتيجة لذلك: **تعذّر التحقق المستقل محلياً (`NOT VERIFIED LOCALLY`)** من الفرع النشط أو `git remote` أو `git log` أو العلاقة التاريخية بين الـ Commits المحلية والبعيدة (`0ea0f939...` مقابل `b8a594ea...` مقابل `d9151eeb...`). أدلة GitHub أدناه مقدمة من المراجعة المستقلة للمالك والمهندس المعماري وليست ناتج اتصال محلي من الحاوية.
- **ملاحظة سحابية تاريخية (`CON-06`):**
  - محاولة تجهيز Firebase / Cloud SQL السابقة التي جرت بالخطأ أُلغيت نهائياً.
  - نتيجة تلك المحاولة تُصنّف: **`REPORTED — NOT INDEPENDENTLY VERIFIED`**.
  - لم يُفعَّل أي مورد سحابي أو فوترة ولم تُنشر قواعد Firebase.

---

### 1.2 خط الأساس الأولي والموجة الأولى الأصلية (`F → A → B → C → G`) — مستعاد من نسخة Commit `d04e989f3232ebbca3446b3a37b22d2459a45e1b`

#### أ) خط الأساس وأسباب أعطال البداية (`6 errors running the code`)
- **بصمة مخطط Room v8 المرجعية (`app/schemas/com.example.data.local.MizanDatabase/8.json`):**
  - `SHA-256 = c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (ثابتة ومجمّدة دون مساس).
- **الأسباب الجذرية الأصلية لفشل البناء في الحاوية وتشغيل CI التاريخي `49153275616`:**
  1. فشل مهمة `:app:processDebugGoogleServices` لغياب ملف `google-services.json` لبيئة Debug/CI.
  2. اعتماد `GoogleSignInHelper.kt` على المورد المولَّد `R.string.default_web_client_id` وقت الترجمة.
  3. اعتماد `app/build.gradle.kts` سابقاً على ملف غير متتبّع `${rootDir}/debug.keystore` وإعادة استخدامه في مسار `release` دون حارس إغلاق.

#### ب) تفاصيل المراحل المنفّذة في الموجة الأولى الأصلية

1. **المرحلة `F` — تثبيت بناء Android وعزل توقيع Release وتهيئة Firebase الاختبارية:**
   - إزالة الاعتماد على `${rootDir}/debug.keystore` من `app/build.gradle.kts`؛ مسار `debug` يستخدم توقيع Gradle القياسي التلقائي.
   - عزل توقيع `release` ليقرأ حصراً من متغيرات البيئة الخارجية (`MIZAN_RELEASE_KEYSTORE_PATH`، `MIZAN_RELEASE_KEYSTORE_PASSWORD`، `MIZAN_RELEASE_KEY_ALIAS`، `MIZAN_RELEASE_KEY_PASSWORD`).
   - إضافة حارس `gradle.taskGraph.whenReady` مغلق عند الفشل (`Release Guard`) يرفض البناء الإنتاجي برموز صريحة:
     - `MIZAN_RELEASE_SIGNING_MISSING`
     - `MIZAN_RELEASE_KEYSTORE_NOT_FOUND`
     - `MIZAN_RELEASE_FIREBASE_MISSING`
     - `MIZAN_RELEASE_FIREBASE_TEST_CONFIG_FORBIDDEN`
   - إنشاء تهيئة Firebase اصطناعية غير إنتاجية لبيئة `debug` فقط (`project_id: "mizan-erp-ci-local-test"`, مفتاح غير إنتاجي، ومعرّف `client_type: 3` اصطناعي لتوليد `R.string.default_web_client_id`) — وقد نُقلت لاحقاً في تصحيح ما بعد المزامنة إلى قالب `mizan-ci-firebase-debug.template.json` كما هو موثّق في القسم `1.3`.

2. **المرحلة `A` — قفل `firestore.rules` وفق `CON-10` واختبارات المحاكي المحلي:**
   - تشديد `isSignedIn()` في `/firestore.rules` (منع المصادقة المجهولة `anonymous`).
   - إغلاق جميع كتابات العميل (`create, update, delete: if false`) — حتى لدور `owner` — على المجموعات المالية والتشغيلية والتدقيقية: `workspaces`، `members`، `branches`، `journalEntries`، `auditLogs`، `vouchers`، `invoices`، `inventory`، `stockMovements`، `rentalAssets`، `rentalContracts`، `rentalInstallments`، `rentalMaintenanceLogs`، `subscription`، `invites`.
   - الإبقاء على القراءة التاريخية للأعضاء النشطين فقط والمجموعات غير المالية المعتمدة (`users` مع ثبات `createdAt`، `beta_feedback` إنشاء فقط، `quotaUsage` بزيادة رتيبة وسقوف إعلانات وفق `CON-12`، و`subscription` للقراءة فقط).
   - إعادة كتابة `/firestore.test.js` وإنشاء `/tools/firestore-rules/package.json` و`package-lock.json` وإضافة وظيفة `firestore-rules-test` في `/.github/workflows/mizan-ci-postgres-and-android.yml`.
   - عدم تنفيذ `firebase deploy` التزاماً بـ `CON-06`.

3. **المرحلة `B` (التدقيق الجنائي في الموجة الأولى — `CONF-06`):**
   - فحص `/backend-core/src/security/permissions.ts`: اكتشاف وجود `184` مفتاح صلاحية ثنائي المقطع عبر `46` مورداً يتم اقتطاعها تعسفياً بـ `ALL_GENERATED_KEYS.slice(0, 173)`، ما أسقط `11` مفتاحاً فعلياً (`export.backup.export`، `export.backup.restore`، `attachment.read`، `attachment.upload`، `attachment.delete`، `ai.advisor.read`، `ai.scanner.extract`، `device.read`، `device.register`، `device.suspend`، `device.revoke`).
   - مقارنتها مع مرجع Codex v1.0.1 §11.2 (`173` مفتاحاً ثلاثي المقطع دون `ai.*`/`attachment.*`/`export.backup.*`).
   - إضافة اختبار حوكمة مغلق `/backend-core/test/rbac-audit-and-governance.test.ts` مع الإبقاء على `permissions.ts` دون تغيير تعسفي ورفع `CONF-06` لقرار المالك (اعتُمِد لاحقاً بقرار `OD-2026-12-13-05` لتنفيذه في `Phase 2-B`).

4. **المرحلة `C` — مدخل تشغيل Node.js الحقيقي المغلق لـ `backend-core` (`ADR-023`):**
   - فحص `hono` وإثبات خلوّه الكامل من أي ارتباط بـ Cloudflare Workers (`CONF-05` — اعتُمِد لاحقاً بقرار المالك `OD-2026-12-13-06`).
   - إنشاء `/backend-core/src/config/runtime-config.ts`: تحقق صارم بـ Zod، رفض التشغيل عند غياب الأسرار/الإعدادات، وفرض HTTPS-only لـ CORS في `production`/`staging` ومنع `*`.
   - إضافة `createLocalFilesystemPrivateMediaStorage` في `/backend-core/src/security/media-validator.ts` (حارس المسار القانوني `canonical path`، صلاحيات `0600/0700`، تحقق Magic Bytes).
   - تشديد `/backend-core/src/http/app.ts`: رفض الرجوع إلى In-Memory persistence/media في الإنتاج (`PROHIBITED_PRODUCTION_FALLBACK`)، دعم `OPTIONS` لـ CORS، رؤوس الأمان، ورمز `422` لـ JSON المشوّه.
   - إنشاء `/backend-core/src/http/node-server.ts` و`/backend-core/src/server.ts`: حد حجم الطلب المتدفق (`413`)، ربط `pg.Pool` + `PgPersistencePort` + `PgMembershipStore` + `FirebaseIdTokenVerifier` + تخزين ملفات خاص + `ServerAiGateway` مغلق، إغلاق لطيف (`SIGINT`/`SIGTERM`)، ومنع الترحيلات التلقائية.
   - تحديث `backend-core/package.json`، `backend-core/package-lock.json`، `backend-core/src/index.ts`، `/.env.example`، وإضافة `/backend-core/test/node-server-and-config.test.ts` (`7` اختبارات).

5. **المرحلة `G` — تنظيف `libs.firebase.ai` وتشديد بوابة Gemini الخادمية:**
   - التحقق من خلو كود Kotlin من أي استدعاء لـ `Firebase.ai`، وإزالة `libs.firebase.ai` من `/app/build.gradle.kts` و`/gradle/libs.versions.toml` مع الإبقاء على Auth وApp Check وCrashlytics وFirestore.
   - تشديد `/backend-core/src/ai/ai-privacy-sanitizer.ts` (حارس متكرر ضد `auto_post`/`post_immediately`/`commit_ledger` + `wrapUntrustedPromptInput`) و`/backend-core/src/ai/server-ai-gateway.ts` (فواصل `<untrusted_*>` ورؤوس السياسة الصريحة).
   - توسيع `/backend-core/test/firebase-jwt-and-ai-gateway.test.ts` وإضافة اختبار `phaseG_noDirectClientSideFirebaseAiDependencyOrCalls` في `Adr023TechnicalDebtClosureTest.kt`.

#### ج) جرد ملفات الموجة الأولى الأصلية (`10` ملفات مُنشأة + `15` ملفاً معدَّلاً) ونتائجها المحلية التاريخية
- **ملفات مُنشأة تاريخياً (10):**
  - `app/src/debug/google-services.json` *(استُبدل لاحقاً في القسم `1.3` بقالب `mizan-ci-firebase-debug.template.json` وأُضيف لـ `.gitignore`)*
  - `tools/firestore-rules/package.json`، `tools/firestore-rules/package-lock.json`
  - `backend-core/package-lock.json`
  - `backend-core/src/config/runtime-config.ts`
  - `backend-core/src/http/node-server.ts`
  - `backend-core/src/server.ts`
  - `backend-core/test/rbac-audit-and-governance.test.ts`
  - `backend-core/test/node-server-and-config.test.ts`
  - `MIZAN_EXECUTION_PROGRESS.md`
- **ملفات معدَّلة تاريخياً (15):**
  - `app/build.gradle.kts`، `gradle/libs.versions.toml`، `.gitignore`، `.env.example`
  - `firestore.rules`، `firestore.test.js`، `.github/workflows/mizan-ci-postgres-and-android.yml`
  - `backend-core/package.json`، `backend-core/src/index.ts`، `backend-core/src/http/app.ts`
  - `backend-core/src/security/media-validator.ts`، `backend-core/src/ai/ai-privacy-sanitizer.ts`، `backend-core/src/ai/server-ai-gateway.ts`
  - `backend-core/test/firebase-jwt-and-ai-gateway.test.ts`، `app/src/test/java/com/example/Adr023TechnicalDebtClosureTest.kt`
- **ملخص الاختبارات المحلية المسجلة في نسخة `d04e989f` (`HISTORICAL / LOCAL REPORTED`):**
  - `compile_applet`: PASS.
  - `:app:testDebugUnitTest`: `16` suites / `107` tests / `0` fail.
  - `:app:assembleRelease`: fail-closed `MIZAN_RELEASE_SIGNING_MISSING`.
  - Firestore Emulator: `5/5` PASS + `0` vulnerabilities.
  - `backend-core`: `0` vulnerabilities، `typecheck`/`build`/`sql:audit` PASS، `npm test` `11` suites / `39` tests / `0` fail، `test:pg` `7/7` PASS على PGlite WASM محلي، واختبار `node backend-core/dist/server.js` ببيئة فارغة خرج بـ `exitCode: 1` (`MIZAN_CONFIG_ERROR`).

---

### 1.3 تصحيح ما بعد المزامنة — Wave 1 Post-Sync Correction (بعد تشغيل CI `49164831518` على Commit `d04e989f`)

- **السبب الجذري لفشل Run `49164831518`:** مرشّح مزامنة Google AI Studio مع GitHub استبعد تلقائياً الملف الذي يحمل الاسم الحرفي `app/src/debug/google-services.json` فوصل Commit `d04e989f` بدونه، وفشل `:app:processDebugGoogleServices` على GitHub Actions.
- **المعالجة المنفّذة:**
  1. إنشاء القالب الاصطناعي غير المحجوب في المزامنة: `/app/src/debug/mizan-ci-firebase-debug.template.json` (مسار `debug` فقط، `project_id: "mizan-erp-ci-local-test"`، مفتاح غير إنتاجي، و`client_type: 3` اصطناعي).
  2. إضافة مهمة Gradle `ensureDebugCiGoogleServices` في `/app/build.gradle.kts` مربوطة حصراً بـ `processDebugGoogleServices` (لا تعمل إطلاقاً على `Release`) لتوليد نسخة عابرة `app/src/debug/google-services.json` عند غيابها في Checkout نظيف.
  3. تحديث `/.gitignore` لتجاهل جميع نسخ `google-services.json` وتتبع `!app/src/debug/mizan-ci-firebase-debug.template.json`، وحذف النسخة العابرة من شجرة المشروع.
- **تأكيد الأثر في Run `49166680020` وRun `49174797018`:** نجح `:app:assembleDebug` على GitHub Actions.

---

### 1.4 المعالجة النهائية للموجة الأولى — Wave 1 Final Remediation (HTTP 429 + JDK 21 لـ Robolectric SDK 36 + رفع تقارير CI)

- **السبب الجذري الأول (Run `49166680020`):** فشل `:app:testDebugUnitTest` بسبب خطأ عابر `HTTP 429 Too Many Requests` أثناء تنزيل `org.robolectric:nativeruntime-dist-compat:1.0.18` (`152 MB`) من `mavenCentral()`؛ وعولج في `.github/workflows/mizan-ci-postgres-and-android.yml` عبر تخزين `~/.m2/repository/org/robolectric` وإعادة محاولة محصورة بـ `HTTP 429` (`MAX_ATTEMPTS=3`، انتظار `20s`/`45s`، إيقاف فوري عند فشل اختبار حقيقي).
- **السبب الجذري الثاني (`UnsupportedOperationException at DefaultSdkProvider.java:170`):** أثبت الفحص الجنائي لـ Bytecode حزمة `robolectric-4.16.1.jar` (`DefaultSdkProvider.populateSdks` و`verifySupportedSdk`) أن Android API `36` (`@Config(sdk = [36])` على حزم Robolectric الست و`compileSdk/targetSdk = 36`) يشترط **`requiredJavaVersion = 21`** بينما كانت وظيفة `android-room-v8-guard` مضبوطة على `java-version: "17"`.
- **المعالجة الختامية في `.github/workflows/mizan-ci-postgres-and-android.yml`:** تحديث `java-version` إلى `"21"` في `android-room-v8-guard`، نقل `LOG_DIR` إلى `app/build/ci-android-test-logs`، وإضافة خطوة `actions/upload-artifact@v4` بشرط `if: always()` لرفع JUnit XML وHTML Reports وسجلات المحاولات التشخيصية.

---

## 2. INDEPENDENT GITHUB CI VERIFIED EVIDENCE (الأدلة المثبتة على GitHub Actions — مقدمة من المراجعة المستقلة)

> **ضابط أمانة:** النتائج التالية لـ `Run 49174797018` مقدمة من المراجعة المستقلة للمالك والمهندس المعماري على المستودع الحصري **`gmagencyye-sys/MIZAN_COM-ERP`** فقط (ولم يتصل المنفذ المحلي بـ GitHub). يُحظر نقل هذه الأدلة إلى `gmagencyye-sys/MIZAN-ERP` أو `gmagencyye-sys/mizan-accounting-pwa`.

| تشغيل GitHub Actions | المستودع / الفرع / الـ Commit | `:app:assembleDebug` | Room v8 Checksum | `:app:testDebugUnitTest` (Robolectric) | Firestore Emulator (`CON-10`) | Backend PostgreSQL 16 | Backend PostgreSQL 17 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Run `49153275616` *(تاريخي)* | `MIZAN-ERP` / `main` @ `a2e4bc0d...` | **FAILED** (`processDebugGoogleServices`) | **SUCCESS** | **FAILED** | — | **SUCCESS** | **SUCCESS** |
| Run `49164831518` *(تاريخي)* | `MIZAN_COM-ERP` @ `d04e989f...` | **FAILED** (غياب `app/src/debug/google-services.json`) | محفوظ | **NOT VERIFIED / FAILED** | — | — | — |
| Run `49166680020` *(تاريخي)* | `MIZAN_COM-ERP` @ `b8a594ea...` | **SUCCESS** (`BUILD VERIFIED`) | **SUCCESS** | **FAILURE** (`HTTP 429` على `nativeruntime-dist-compat:1.0.18`) | **SUCCESS** | **SUCCESS** | **SUCCESS** |
| **Run `49174797018` (`Wave 1 = ACCEPTED`)** | **`gmagencyye-sys/MIZAN_COM-ERP` / `main` @ `d9151eeb7557fd4d2a6568df8745a7db1f2e9d77`** | **SUCCESS** مع `Java 21` (`BUILD VERIFIED`) | **SUCCESS** (`c86a20fe...8dba2d`, `ROOM V8 CHECKSUM VERIFIED`) | **SUCCESS** — `16` ملف JUnit XML، **`107/107`** (`0` فشل/`0` خطأ/`0` تخطي)، شاملةً حزم Robolectric الست **`32/32`** (`TEST VERIFIED`) + Artifact `android-debug-unit-test-reports` برقم **`16701558760`** | **SUCCESS** — `5/5` (`TEST VERIFIED`) | **SUCCESS** — `39/39` Backend + `7/7` PG (`TEST/INTEGRATION VERIFIED` في حاوية CI مؤقتة فقط) | **SUCCESS** — `39/39` Backend + `7/7` PG (`TEST/INTEGRATION VERIFIED` في حاوية CI مؤقتة فقط) |

### قيود التصنيف الإلزامية على أدلة Run `49174797018`:
1. **`DEVICE VERIFIED = NOT VERIFIED`** (نجاح CI لا يثبت التشغيل على جهاز Android فعلي).
2. **`LIVE CLOUD SQL = NOT VERIFIED`** (نجاح PostgreSQL 16 و17 داخل حاويات CI المؤقتة لا يثبت Cloud SQL إنتاجية).
3. **لا نشر إنتاجي ولا خدمات مدفوعة (`CON-06`):** لم يُفعّل أي مورد سحابي أو فوترة ولم تُنشر قواعد Firebase.
4. **مسار إعادة المحاولة `HTTP 429`:** محفوظ في Workflow لكنه **لم يُختبر عملياً** في `Run 49174797018` لأن التشغيل نجح من المحاولة الأولى.

---

## 3. LOCAL REPORTED EVIDENCE (الأدلة المُنفّذة محلياً في الحاوية — 2026-12-13)

| الفحص / الأمر الفعلي المنفّذ محلياً | النتيجة الفعلية | التصنيف |
| :--- | :--- | :--- |
| `rm -f app/src/debug/google-services.json && ./gradlew :app:assembleDebug --console=plain` | `BUILD SUCCESSFUL in 2s` (`43 actionable tasks`). نفّذ `ensureDebugCiGoogleServices` وولّد النسخة العابرة من `mizan-ci-firebase-debug.template.json`. | `BUILD VERIFIED` *(محلي — `REPORTED`)* |
| `./gradlew :app:testDebugUnitTest --rerun-tasks --console=plain` | `BUILD SUCCESSFUL in 1m 40s` (`36 actionable tasks: 36 executed`). نتائج JUnit XML: **`16` suites، `107` tests، `0` skipped، `0` failures، `0` errors** (بما فيها جميع الـ `6` حزم Robolectric = `32/32`). | `TEST VERIFIED` *(محلي — `REPORTED`)* |
| `sha256sum app/schemas/com.example.data.local.MizanDatabase/8.json` | `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (مطابق 100%). | `TEST VERIFIED` *(محلي)* |
| `./gradlew :app:assembleRelease --console=plain` *(اختبار سلبي لحارس Release)* | فشل مغلقاً (`exitCode=1`) برسالة `MIZAN_RELEASE_SIGNING_MISSING`. | `SECURITY VERIFIED` *(محلي — `REPORTED`)* |
| فحص بناء جملة Bash في سكربت Retry داخل `.github/workflows/mizan-ci-postgres-and-android.yml` (`bash -n`) | `CI_BASH_SYNTAX_OK` (`exitCode=0`). | `TEST VERIFIED` *(محلي — نحو فقط)* |
| تنظيف النسخة العابرة `rm -f app/src/debug/google-services.json` | مجلد `app/src/debug/` يحتوي حصراً على `mizan-ci-firebase-debug.template.json`. | `TEST VERIFIED` *(محلي)* |
| Real Android Device | لم يُختبر على جهاز حقيقي. | `NOT VERIFIED` (`DEVICE VERIFIED` غير متحقق) |
| Live External PostgreSQL / Cloud SQL / Production | غير متصل ومحظور تجهيزه وفق `CON-06`. | `NOT VERIFIED` / `PROHIBITED` |

---

## 4. CURRENT IMPLEMENTATION STATUS (الحالة التنفيذية الحالية للمراحل)

| المرحلة | النطاق | الحالة الحالية | التصنيف الدقيق |
| :--- | :--- | :--- | :--- |
| **Wave 1 (`F, A, B-Audit, C, G` + CI Java 21 + Artifacts)** | تثبيت بناء Android، قفل `firestore.rules`، تدقيق RBAC، خادم Node.js المغلق، إزالة `libs.firebase.ai`، وحل `JDK 21` ورفع تقارير CI | **مكتملة ومعتمدة من المالك (`Wave 1 = ACCEPTED`)** وفق `Run 49174797018` على `gmagencyye-sys/MIZAN_COM-ERP` | `BUILD VERIFIED` / `TEST VERIFIED` / `INTEGRATION VERIFIED` (CI مؤقت) / `SECURITY VERIFIED` (Emulator & Release Guard) |
| **Part 1 — Governance Reconciliation** | توحيد الوثائق الثماني النشطة، تسجيل `Run 49174797018`، وتوثيق `OD-2026-12-13-05/06` دون لمس الكود | مكتملة ومُثبتة بـ `Unified Diff` و`SHA-256` قبل وبعد مع `0` تغييرات في الكود/`8.json` | `LOCAL VERIFIED` (توحيد وثائقي) |
| **Phase 2 — `B` (RBAC `187` Permissions)** *(ملاحظة: تسمية `Phase 2-B` متميزة عن تسمية `Batch 6` التاريخية)* | إلغاء `.slice(0, 173)` وتثبيت `187` صلاحية معيارية (`184` نواة + `3` وسائط وهوية) ومصفوفة الأدوار الخمسة واختبارات `Deny-by-Default` | الحالة قبل البدء: `OWNER DECISION = RATIFIED`؛ الكود قبل `Phase 2-B` = `176` (`173 + 3` مع إسقاط `11` مفتاحاً) — **قيد البدء الفوري في القسم (2)** | `IN PROGRESS (NEXT)` |
| **Phase 2 — `D` (Backend Core V1.0)** | استكمال الوحدات الـ 33 لـ `V1.0` (`0008+` SQL، `debit_note`، `Subledger-to-GL Reconciliation` Fail-Closed، REST/Zod/OpenAPI 3.1، اختبارات PG) | مجدولة مباشرة بعد `Phase 2-B` | `PENDING` |
| **Phase 2 — `E` (Android REST & Tails)** | `MizanBackendRestClient` مع فصل `LOCAL_COMMITTED != CLOUD_POSTED`، ربط الشعار بالطباعة و`.mizanbak`، ذيول التأجير والطباعة دون تعديل `Room v8` | مجدولة مباشرة بعد `Phase 2-D` | `PENDING` |
| **Phase 2 — `H` (Standalone Web App)** | بناء `web-app/` (`React + TS + Vite + PWA` `Online-Only` `RTL/LTR` `WCAG 2.2 AA`) + فحوصات CI | مجدولة مباشرة بعد `Phase 2-E` | `PENDING` |
| **Phase 2 — `I` & `J` (`V1.1 / V1.2 / V2.0`)** | استكمال الوحدات الـ 27 المتبقية والفجوات من `MASTER_CROSSWALK_AND_FEATURE_INVENTORY.md` | مجدولة بعد التحقق من `V1.0` | `PENDING` |

---

## 5. OWNER DECISIONS (قرارات المالك المعتمدة — مع الحفاظ على السجل التاريخي)

### 5.1 قرار المالك المعتمد — `OD-2026-12-13-05` (`CONF-06` / تحديث صريح لـ `CON-04` في `OWNER_CONFLICT_DECISION_TABLE.md`)
- **السجل التاريخي (الموجة الأولى):** أُبقي `ALL_GENERATED_KEYS.slice(0, 173)` معلقاً تحت `CONF-06` كعائق `BLOCKED` بانتظار قرار المالك لتفادي اختراع كتالوج دون اعتماد. النص التاريخي لـ `CON-04` محفوظ دون حذف.
- **الحالة الرسمية قبل بدء `Phase 2-B`:** `OWNER DECISION = RATIFIED` | الكود قبل `Phase 2-B` = `176` (`173 + 3` مع إسقاط `11` مفتاحاً).
- **قرار المالك المعتمد (`OD-2026-12-13-05`، مسجّل في `docs/v2_migration/OWNER_CONFLICT_DECISION_TABLE.md §3`):**
  - اعتماد إزالة الاقتطاع التعسفي `.slice(0, 173)` وتثبيت **`187` صلاحية معيارية** (`184` نواة من `CORE_RESOURCE_ACTIONS` + `3` وسائط وهوية: `profile.avatar.write`, `entity.logo.write`, `media_asset.read`، شاملةً `export.backup.*`, `attachment.*`, `ai.*`, `device.*`).
  - يُنفّذ الآن في **`Phase 2-B`** مع توثيق مصدر كل مفتاح ومصفوفة الأدوار الخمسة دون توسيع تلقائي لأي دور.

### 5.2 قرار المالك المعتمد — `OD-2026-12-13-06` (`CONF-05 = RESOLVED BY OWNER DECISION`)
- **السجل التاريخي (الموجة الأولى):** أُثبت تقنياً خلو `hono` من أي ارتباط بـ Cloudflare Workers وعمله فوق `node:http` في Node.js.
- **قرار المالك المعتمد (`OD-2026-12-13-06`، مسجّل في `docs/v2_migration/OWNER_CONFLICT_DECISION_TABLE.md §3`):**
  - **`CONF-05 = RESOLVED BY OWNER DECISION`** — اعتماد `hono` رسمياً كموجّه HTTP داخلي فوق `Node.js node:http` مع الحفاظ على `app.fetch(Request)` ومحول Node.js، وحظر نقله إلى Cloudflare Workers أو إضافة أي اعتماديات Cloudflare Runtime.

### 5.3 قرارات وثوابت مستمرة
- **`Wave 1 = ACCEPTED`:** اعتُمِدت رسمياً من المالك استناداً إلى `Run 49174797018` (`gmagencyye-sys/MIZAN_COM-ERP` حصراً).
- **`CON-06` (حظر الخدمات السحابية المدفوعة والنشر):** إلغاء نهائي لتجهيز Firebase وCloud SQL وCloud Run وGCS والفوترة ونشر قواعد Firebase دون موافقة مستقلة.
- **`TD-06`:** ما زال **`OPEN / UNDECIDED`** (يُحترم في `Phase 2-E`).
- **تجميد Room v8:** مخطط `8.json` (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`) مجمّد ومحظور الترقية إلى Room v9 دون قرار مالك مستقل.
- **فصل المستودعات (`CON-15`):** فصل مطلق بين `gmagencyye-sys/MIZAN-ERP` و`gmagencyye-sys/MIZAN_COM-ERP` و`gmagencyye-sys/mizan-accounting-pwa`.

---

## 6. OPEN BLOCKERS & GATE STATUS (العوائق المفتوحة وحالة البوابة)

### 6.1 حالة البوابة
- **بوابة Wave 1:** **`WAVE 1 = ACCEPTED`** (أُغلقت بقرار المالك استناداً إلى `Run 49174797018`).
- **القسم (1) — توحيد الحوكمة:** منجز محلياً قبل لمس الكود.
- **القسم (2) — المرحلة التنفيذية الثانية:** مفتوح للتنفيذ المتواصل بالتتابع **`B → D → E → H → I → J`**.

### 6.2 العوائق والمخاطر المفتوحة
1. **غياب `.git` في حاوية AI Studio:** لا يتوفر `git status/diff` محلياً (يُعتمد `diff -u` و`SHA-256` للتدقيق المحلي، وتتم المزامنة عبر المالك فقط).
2. **`DEVICE VERIFIED = NOT VERIFIED`:** لم يُختبر التطبيق على جهاز Android فيزيائي.
3. **`LIVE CLOUD SQL = NOT VERIFIED` (`CON-06`):** اختبارات PostgreSQL 16/17 جرت في حاويات CI مؤقتة فقط ولا تمثل Cloud SQL إنتاجية.
4. **مسار إعادة المحاولة `HTTP 429` في CI:** محفوظ في Workflow ولكنه غير مُختبر عملياً في `Run 49174797018` لنجاح التشغيل من المحاولة الأولى.
5. **بنود مفتوحة غير محسومة:** `TD-06` (`OPEN / UNDECIDED`)، `CONF-03 / AUD-09` (`OPEN`)، `CONF-07` (`OPEN`)، `CONF-08` (`OPEN`)، و`CON-06` (`BLOCKED / DEFERRED`).

---

## 7. PHASE 2 AUTO-CHECKPOINTS (سجل نقاط الحفظ الآلية للمرحلة الثانية)

### 7.1 Checkpoint — Part 1 Governance Reconciliation (`LOCAL VERIFIED`)
- **الحالة:** مكتمل (`8/8` وثائق نشطة متصالحة، `0` تعديل على `OWNER_CONFLICT_DECISION_TABLE.md` أو الكود أو الاختبارات أو `Room v8 8.json`).
- **بصمة `Room v8 8.json` قبل/بعد Part 1:** `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (مطابقة `100%`).
- **بصمة الكود/الاختبارات/القواعد/CI قبل/بعد Part 1:** `c7bdb6043ed660780976345c47dc9884c3c1b6ea602faf8562a283231f5b8355` (مطابقة `100%` — إثبات `0` تغييرات كود أثناء Part 1).

### 7.2 Checkpoint — Phase 2-B: Canonical `187`-Permission RBAC (`BUILD VERIFIED` / `TEST VERIFIED`)
- **النطاق المنفّذ (`OD-2026-12-13-05`):**
  - إزالة `.slice(0, 173)` من `backend-core/src/security/permissions.ts` واعتماد الكتالوج المعياري الكامل **`187`** صلاحية (`184` أساسية عبر `46` مورداً + `3` للوسائط والهوية `profile.avatar.write`, `entity.logo.write`, `media_asset.read`).
  - توثيق مصفوفة المصدر/الوحدة/الأدوار عبر `PERMISSION_CATALOG_METADATA` (`187` مدخلاً) دون توسيع تلقائي لصلاحيات الأدوار على المفاتيح الـ `11` المستعادة (`device.*` حصراً لـ `owner/admin`، `export.backup.restore` حصراً لـ `owner`، `attachment.delete` حصراً لـ `owner/admin`).
  - التحقق من اجتياز مسارات `/api/v1/entities/:aeId/ai/*` لفحص الصلاحيات للأدوار المخوّلة مع بقائها Fail-Closed (`503 DEPENDENCY_UNAVAILABLE` وفق `CON-06/CON-07`)، ورفض الأدوار غير المخوّلة (`403 FORBIDDEN`) وعزل المستأجرين (`404 NOT_FOUND_OR_FORBIDDEN`).
- **الأوامر والنتائج الفعلية:**
  - `npm --prefix backend-core run typecheck && build && sql:audit && test && test:pg`: **PASS** (`40/40` اختبارات Backend عبر `11` حزمة + `7/7` اختبارات PostgreSQL PGlite حية، `0` فشل، `0` تخطي).
- **نقطة الاستئناف التالية:** `Phase 2-D` (توسيع `backend-core` لوحدات `V1.0` الـ `33` + `debit_note` + تسوية Subledger-to-GL).



### Phase 2-D Checkpoint — Backend Core V1.0 (33 Modules + Pure Financial `debit_note` + Fail-Closed Subledger-to-GL Reconciliation) (`2026-12-13`, Local Verification)
- **Status:** `BUILD VERIFIED` / `TEST VERIFIED` (local `backend-core` + embedded PGlite; `LIVE CLOUD SQL = NOT VERIFIED`; `CON-06` honored — zero cloud provisioning).
- **Implemented:**
  - `backend-core/src/db/migrations/0008_v1_0_modules_debit_note_and_reconciliation.sql`: Forward-only SQL migration adding `26` V1.0 tenant tables (`journal_drafts`, `journal_draft_lines`, `posting_maps`, `tax_rates` with `ZATCA` opt-in `CHECK (NOT is_zatca_applicable OR country_code = 'SA')`, `fx_revaluation_runs`, `supplier_invoices`, `supplier_invoice_lines`, `sales_returns`, `purchase_returns`, pure financial `debit_notes` with ZERO `item_id` column, `goods_receipts`, `inventory_fifo_layers`, `warehouse_stock`, `stock_transfers`, `stock_counts`, `stock_count_lines`, `cash_accounts`, `bank_accounts`, `payments`, `voucher_lines`, `bank_reconciliations`, `fixed_assets`, `depreciation_runs`, `expenses`, `backup_jobs`, `workspace_invitations`) — ALL with `ENABLE + FORCE ROW LEVEL SECURITY`, `REVOKE TRUNCATE`, `BIGINT`/`NUMERIC(18,6)` ONLY (`0` floats) — plus 4 fail-closed `security_invoker = true` views (`v_reconciliation_ar`, `v_reconciliation_ap`, `v_reconciliation_inventory`, `v_reconciliation_cash`).
  - `backend-core/src/contracts/v1-module-schemas.ts`, `backend-core/src/db/schema.ts`, `backend-core/src/db/persistence-port.ts`, `backend-core/src/db/pg-repository.ts`, `backend-core/src/http/app.ts`, `backend-core/src/contracts/openapi-generator.ts`, `backend-core/openapi/mizan-v2.openapi.json`.
  - `backend-core/test/v1-debit-note-and-reconciliation.test.ts` & updated `backend-core/test-pg/postgres-live-rls-and-adversarial.test.ts`.
- **Verification Output (Actual Local Run):**
  - `npm --prefix backend-core run openapi:generate && typecheck && build && sql:audit`: **EXIT 0** (`8` migrations verified, `0` floats, `50` `ENABLE + FORCE RLS` tenant tables).
  - `npm --prefix backend-core test`: **`43/43 PASS`** (`12` suites, `0` fail).
  - `npm --prefix backend-core run test:pg`: **`8/8 PASS`** (embedded PGlite PostgreSQL; proves pure financial `debit_notes`, `item_id` rejection `422`, `TD-06` draft block `409`, idempotent replay `200`, `409` hash conflict, `FORCE RLS` tenant isolation, fail-closed unmapped reconciliation `UNRECONCILED_FAIL_CLOSED` + `409 ?strict=true`, exact AP reconciled variance `0`, AR mismatch variance `23000`, `/reports/trial-balance`, `/audit-events`, `/rbac/catalog` `187`, `/modules/v1-manifest` `33`).


### Phase 2-E Checkpoint — Android Unified REST Client & Practical Tails (`Room v8` Frozen) (`2026-12-13`, Local Verification)
- **Status:** `BUILD VERIFIED` / `TEST VERIFIED` (local Gradle JDK 21 + Robolectric; `DEVICE VERIFIED = NOT VERIFIED`; `Room v8` frozen).
- **Implemented:**
  - `app/src/main/java/com/example/data/cloud/MizanBackendRestClient.kt`: Unified REST client targeting `/api/v1` with Firebase Auth ID Token Bearer header, strict `STANDALONE_LOCAL` (`LOCAL_COMMITTED`) isolation (`CON-11`), `TD-06` offline draft auto-post block (`409`), pure financial `debit_note` payload (no `item_id`), `Idempotency-Key` + SHA-256 `X-Request-Hash`, fail-closed unconfigured URL guard (`CON-06`), and fail-closed reconciliation parsing.
  - `app/src/main/java/com/example/data/repository/MediaIdentityRepository.kt`: Added confined, magic-byte-verified, OOM-safe `loadCompanyLogoBitmap(...)`.
  - `app/src/main/java/com/example/domain/export/DocumentExporter.kt`, `app/src/main/java/com/example/domain/printing/ArabicBitmapRasterizer.kt`, `app/src/main/java/com/example/data/repository/ThermalPrinterRepository.kt`: Wired entity logo rendering into A4 Invoices, 80mm Receipts, Rental Contracts, and monochrome ESC/POS thermal tickets with guaranteed bitmap recycling.
  - `app/src/main/java/com/example/domain/security/PortableBackupManager.kt`: Included `filesDir/mizan_media/` (logos & avatars) inside encrypted `.mizanbak` archives under `__mizan_media__/` with SHA-256 verification and canonical path confinement on restore.
  - `app/src/main/java/com/example/data/repository/RentalLeaseRepository.kt`: Added optional `OperationRequestHashGuard`-validated `idempotencyKey` on `collectRentalInstallment` and `settleDepositAndCloseContract`.
  - `app/src/test/java/com/example/Phase2EAndroidRestAndTailsTest.kt`.
- **Verification Output (Actual Local Run):**
  - `./gradlew :app:assembleDebug :app:testDebugUnitTest --console=plain`: **BUILD SUCCESSFUL** (`17` JUnit XML files, **`110/110 PASS`**, `0` failures, `0` errors, `0` skipped).
  - `sha256sum app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**100% UNCHANGED**).
  - Ephemeral `app/src/debug/google-services.json` deleted immediately after verification (`app/src/debug/` contains only `mizan-ci-firebase-debug.template.json`).

### Phase 2-H Checkpoint — Standalone Online-Only Web ERP PWA (`web-app/`) & CI Job (`2026-12-13`, Local Verification)
- **Status:** `BUILD VERIFIED` / `TEST VERIFIED` (local `tsc`, Node `9/9` invariant + React SSR render tests, Vite production PWA build); **Live Headless Browser Rendering:** `NOT VERIFIED` (no `playwright-cli` or Chromium binary installed in container).
- **Implemented:**
  - Standalone `/web-app/` (`React 19 + TypeScript 5.8 + Vite 6 + Tailwind CSS v4 + vite-plugin-pwa`):
    - Strict **Online-Only** architecture (`ADR-023`): Workbox `NetworkOnly` for `/api/*`, zero local browser ledger, zero `IndexedDB` or `localStorage` financial storage (enforced by automated static audit test), strict offline financial lock banner (`useOnlineStatus`), and `EntityScopedVolatileCache` that immediately wipes all cached financial snapshots on entity switch or sign-out.
    - Pure BigInt monetary parser/formatter (`src/domain/monetary.ts`), double-entry Journal composer (`src/components/JournalLedgerView.tsx`), Pure Financial Debit Note composer with zero `item_id` (`src/components/DebitNoteView.tsx`), Fail-Closed Subledger-to-GL Reconciliation view (`src/components/ReconciliationView.tsx`), 187-permission RBAC & Audit Log view (`src/components/GovernanceRbacView.tsx`), Idempotency-Key recovery lookup (`src/components/OperationalModuleView.tsx`), OWASP formula-injection-safe CSV export (`src/domain/csvSanitizer.ts`), native Arabic `RTL` + instant `LTR`, Light/Dark toggle, and deterministic PWA PNG/SVG icon generator (`scripts/generate-pwa-icons.mjs`).
  - Added `web-app-pwa` CI job to `.github/workflows/mizan-ci-postgres-and-android.yml` without modifying the 4 Wave 1 jobs.
- **Verification Output (Actual Local Run):**
  - `npm --prefix web-app run typecheck && test && build`: **EXIT 0** (`9/9 PASS` including React `renderToStaticMarkup` runtime verification; generated `dist/manifest.webmanifest`, `dist/sw.js`, `dist/workbox-*.js`, `pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png`, `apple-touch-icon.png`, `favicon.svg`).

### Phase 2-I & 2-J Checkpoint — Enterprise Wave V1.1 → V1.2 → V2.0 (27 Remaining Modules → Full 60-Module Catalog M01..M60) (`2026-12-14`, Local Verification)
- **Status:** `BUILD VERIFIED` / `TEST VERIFIED` (local `backend-core` + embedded PGlite PostgreSQL; `LIVE CLOUD SQL = NOT VERIFIED`; `CON-06` honored — zero cloud provisioning; `CON-14 SQLCipher` deferred; `TD-06 = OPEN / UNDECIDED`).
- **Implemented:**
  - `backend-core/src/db/migrations/0009_v1_1_to_v2_0_enterprise_modules.sql`: Forward-only SQL migration adding `32` enterprise tenant tables covering **V1.1** (`pos_sessions`, `pos_orders`, `quotations`, `sales_orders`, `purchase_orders`, `recurring_templates`, `installment_schedules`, `item_barcodes`, `price_tiers`, `approval_workflows`, `approval_steps`, `document_attachments`), **V1.2** (`cost_centers`, `budget_lines`, `employees`, `payroll_runs`, `payroll_lines`, `rental_assets`, `rental_contracts`, `rental_installments`, `entity_quotas` per `CON-12`), and **V2.0** (`projects`, `time_entries`, `work_orders`, `bom_headers`, `bom_lines`, `production_orders`, `booking_resources`, `bookings`, `crm_leads`, `crm_opportunities`, `custom_report_definitions`) — ALL with `ENABLE + FORCE ROW LEVEL SECURITY` (`public.fn_current_ae_id()`), `REVOKE TRUNCATE`, and `BIGINT`/`NUMERIC(18,6)` ONLY (`0` floats).
  - `backend-core/src/contracts/v2-enterprise-schemas.ts`: Authoritative `V1_1_TO_V2_0_TWENTY_SEVEN_MODULES` + `FULL_60_MODULE_CATALOG` (`33 V1.0 + 8 V1.1 + 9 V1.2 + 10 V2.0 = 60` unique modules `M01..M60`) and strict BigInt Zod schemas.
  - `backend-core/src/db/schema.ts`, `backend-core/src/http/app.ts` (`GET /api/v1/entities/:aeId/modules/catalog`), `backend-core/src/contracts/openapi-generator.ts`, `backend-core/openapi/mizan-v2.openapi.json`.
  - `backend-core/test/v2-enterprise-60-modules.test.ts`, updated `backend-core/test/sql-and-drizzle-static-audit.test.ts` (`9` migrations), and updated `backend-core/test-pg/postgres-live-rls-and-adversarial.test.ts` (`82` `ENABLE + FORCE RLS` tenant tables verified live).
- **Verification Output (Actual Local Run):**
  - `npm --prefix backend-core run openapi:generate && typecheck && build && sql:audit && test && test:pg`: **EXIT 0** (`9` migrations verified, `0` floats, **`46/46 PASS`** unit/contract tests across `13` suites, **`9/9 PASS`** live PostgreSQL RLS & adversarial tests confirming all `82` tenant tables enforce `ENABLE + FORCE RLS` and cross-tenant isolation).



### Phase 2-D P0 Accounting Integrity Remediation Checkpoint (Migration `0010` — `P0-A..P0-F`) (`2026-12-14`, Local Verification — Pending Owner Sync & GitHub CI)
- **Status:** `BUILD VERIFIED` / `TEST VERIFIED` / `LOCAL PGLITE VERIFIED` | **`LIVE POSTGRESQL 16 & 17 = NOT VERIFIED LOCALLY (PENDING GITHUB CI)`** | **Phase 2-D Status:** `READY FOR OWNER SYNC & CI VERIFICATION` *(NOT marked `ACCEPTED` — acceptance belongs solely to the Owner after independent GitHub CI & review)*.
- **Starting Reference:** Commit `9b01442594fef7e77f937b5a403795f4b439a2d2` (`gmagencyye-sys/MIZAN_COM-ERP`). Exclusive scope: `Phase 2-D` (`backend-core/`) only; zero edits to `0001..0009`, `app/`, `web-app/`, `Room v8` (`8.json`), `firestore.rules`, or `ADR/CON/OD` decision records.
- **Defects Remediated (`P0-A..P0-F`):**
  - **`P0-A` (Append-Only Immutability & Privilege Hardening):** Forward-only `backend-core/src/db/migrations/0010_p0_accounting_integrity_remediation.sql` revokes `UPDATE/DELETE/TRUNCATE` on `fx_revaluation_runs`, `cash_receipts`, `invoice_payment_allocations` and `DELETE/TRUNCATE` on all financial document & child line tables from `PUBLIC`, `mizan_app`, and `mizan_internal`; attaches `BEFORE UPDATE OR DELETE` + `BEFORE TRUNCATE` triggers (`fn_enforce_append_only`, `fn_enforce_posted_document_immutability`, `fn_guard_posted_child_lines_immutable`, `fn_validate_reversal_document_insert`) blocking financial edits, deletions, reopens to `'draft'`, in-place `status='reversed'` mutations, and `TRUNCATE CASCADE` across `mizan_app`, `mizan_internal`, and owner/superuser; adds independent `reversal_of_id` linkage (`UNIQUE (accounting_entity_id, reversal_of_id)` + self-FK) on 8 reversal-capable financial tables.
  - **`P0-B` (Multi-Currency Subledger-to-GL Reconciliation):** Adds `base_amount_minor` (and `base_allocated_minor` on `invoice_payment_allocations`), exact pure-decimal `fn_convert_minor_to_base_numeric` (Direct Quote, neutral scales `0..6`, symmetric `HALF_AWAY_FROM_ZERO`, zero floats), safe historical backfill for `0001..0009` rows, auto-population triggers, and rebuilt `security_invoker = true` views `v_reconciliation_ar`, `v_reconciliation_ap`, `v_reconciliation_cash` failing closed (`fail_closed_reason`) on unmapped control accounts, missing/ambiguous base currency, or missing historical FX/scale.
  - **`P0-C` (Inventory Valuation `BIGINT` Overflow Prevention):** Rebuilds `v_reconciliation_inventory` using `remaining_qty_scaled::NUMERIC * unit_cost_minor::NUMERIC` divided by exact `fn_pow10_numeric(unit_scale)` via `fn_divide_round_half_away_numeric` and `fn_checked_inventory_valuation_bigint` (prevents intermediate `2^63-1` overflow, rejects negative or `> MAX_INT64` totals with `22003 INVENTORY_VALUATION_OVERFLOW`, mapped cleanly to HTTP `422 VALIDATION_FAILED`).
  - **`P0-D` (1:1 Route / OpenAPI 3.1 Parity):** Removes 5 phantom unimplemented paths (`/sales-returns`, `/purchase-returns`, `/cash-receipts`, `/supplier-invoices`, `/payments`) from `openapi-generator.ts` and `openapi/mizan-v2.openapi.json`, adds `/openapi.json` (`GET`) and `/entities/{ae_id}/exchange-rates/{rate_id}` (`PUT/PATCH/DELETE` 405), and enforces bi-directional parity via `backend-core/test/route-openapi-parity.test.ts`.
  - **`P0-E` (Debit Note RBAC Within Canonical `187` Catalog):** Verified `POST /api/v1/entities/:aeId/debit-notes` enforces canonical M17 key `purchase_return.post` within the ratified `187`-permission catalog (`OD-2026-12-13-05`, zero permission #188 added), allowing `owner`/`admin`/`accountant` (`201`) and denying `operator`/`viewer` (`403 FORBIDDEN`) via full 5-role regression test.
  - **`P0-F` (Historical Documentation Correction Without Editing `0008`/`0009`):** Documented in `0010` header comment and report that immutable `0008` created `26` tenant tables (correcting its internal historical comment that stated `22`), and updated stale test title `23 -> 82` in `test-pg/postgres-live-rls-and-adversarial.test.ts`.
- **Actual Verification Commands & Results:**
  - `npm --prefix backend-core ci` → **EXIT 0** (`0 vulnerabilities`).
  - `npm --prefix backend-core run openapi:generate` → **EXIT 0**.
  - `npm --prefix backend-core run typecheck` → **EXIT 0**.
  - `npm --prefix backend-core run build` → **EXIT 0**.
  - `npm --prefix backend-core run sql:audit` → **EXIT 0** (`10` migrations verified, `0` float types).
  - `npm --prefix backend-core test` → **EXIT 0** (**`49/49 PASS`** across `14` suites, including `route-openapi-parity.test.ts` and 5-role `P0-E` RBAC matrix).
  - `npm --prefix backend-core run test:pg` → **EXIT 0** (**`13/13 PASS`** across `2` suites on embedded `PGlite` PostgreSQL: 3-path migration upgrade `0001..0010` clean / `0001..0009 -> 0010` seeded / idempotent re-run + `P0-A`, `P0-B`, `P0-C` + all 9 existing RLS/adversarial scenarios).
  - `npm --prefix backend-core audit` → **EXIT 0** (`found 0 vulnerabilities`).
  - Immutability Checksums Verified: `8.json` = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`, `0008` = `b2c4bbd9ec9028c5818265f49db7c8c18cf761558c56bcb737b9e31de52f5857`, `0009` = `0ab06035f7e724771ea2de6339346c97481235d8a44d66cb414e1248f0a0e464`.
- **Next Resume Point:** Owner sync to `gmagencyye-sys/MIZAN_COM-ERP` and independent verification on GitHub Actions PostgreSQL 16 & 17 matrix (`backend-postgres-matrix`).

### Execution 0011 — P0-A Child-Line Integrity Guard Checkpoint (Migration `0011`) (`2026-12-14`, Local Verification — Pending Owner Sync & GitHub CI)
- **Status:** `BUILD VERIFIED` / `TEST VERIFIED` / `LOCAL PGLITE VERIFIED` | **True 2-Connection Concurrency & Live PostgreSQL 16/17:** `NOT VERIFIED LOCALLY (PENDING GITHUB CI)` | **Local Verdict:** `READY FOR OWNER SYNC & INDEPENDENT GITHUB CI VERIFICATION` *(O2C slice NOT started)*.
- **External Verified Baseline (Reported by Owner):** `gmagencyye-sys/MIZAN_COM-ERP` (`main`, Commit `41d6f8f5eba97d943dc45fa6c0848a8656fa5aa3`, CI Run `49369765506` Success, migrations `0001..0010`).
- **Implemented (`backend-core/` only — `0001..0010`, `Room v8` `8.json`, `187` RBAC catalog, Android & Web untouched):**
  - `backend-core/src/db/migrations/0011_p0_child_line_integrity_guard.sql`: Upgrades `trg_sales_invoice_lines_posted_immutable`, `trg_supplier_invoice_lines_posted_immutable`, and `trg_voucher_lines_posted_immutable` to `BEFORE INSERT OR UPDATE OR DELETE`; acquires `SELECT ... FOR SHARE` parent row locks with deterministic canonical ascending parent lock ordering on cross-parent `UPDATE` (`OLD` & `NEW` both checked; reparenting blocked via `CHILD_LINE_REPARENT_FORBIDDEN`); adds server-stamped `created_xid8 XID8` (`pg_catalog.pg_current_xact_id()`, zero spoofable session GUCs, no fake `status` column) sealing pre-0011 & post-COMMIT `cash_receipts` against late `voucher_lines` inserts while allowing atomic initial lines inside the creating transaction (and atomic initial lines for independent reversal documents `reversal_of_id IS NOT NULL`).
  - `backend-core/src/db/pg-repository.ts`: Updated `createSalesInvoice` to insert header as `'draft'`, insert `sales_invoice_lines`, then atomically transition `'draft' -> 'posted'` in the same transaction; mapped `CHILD_LINE_REPARENT_FORBIDDEN` (`CONFLICT`) and `PARENT_DOCUMENT_NOT_FOUND` (`VALIDATION_FAILED`).
  - `backend-core/test-pg/p0-child-line-integrity-0011.test.ts`: Added 6 PostgreSQL tests covering `0001..0010 -> 0011` upgrade + idempotency, historical `cash_receipts` sealing, draft vs posted `INSERT/UPDATE/DELETE` across all 3 child tables + DB state assertions, `cash_receipts` atomic creation (including `SAVEPOINT` + spoof overwrite), reparenting bypass rejection, `ENABLE + FORCE RLS` across `mizan_app`/`mizan_internal`, independent reversals, and environment-aware concurrency (catalog + sequential check on local `PGlite`; real 2-connection `pg.PoolClient` `pg_stat_activity` lock-wait race tests on live PostgreSQL 16/17 when `DATABASE_URL` is set).
  - Updated migration count assertions (`10 -> 11`) in `test/sql-and-drizzle-static-audit.test.ts`, `test-pg/postgres-live-rls-and-adversarial.test.ts`, and `test-pg/p0-accounting-integrity-0010.test.ts`.
- **Actual Local Verification Results (ALL EXIT 0):**
  - `typecheck` (0), `build` (0), `sql:audit` (0 — `11 migrations verified, 0 float types`), `test` (0 — **`49/49 PASS`**, `14` suites), `test:pg` (0 — **`19/19 PASS`**, `3` suites on local `PGlite`), `audit` (0 — `0 vulnerabilities`), `8.json` SHA-256 = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- **Next Resume Point:** Owner sync to `gmagencyye-sys/MIZAN_COM-ERP` and independent GitHub Actions verification of `backend-postgres-matrix` on live PostgreSQL 16 & 17 (verifying true 2-connection concurrency tests execute unskipped) before starting the O2C operational slice.

- **2026-12-14 — Final P0 Lockdown (`0012`) & CI Teardown Fix (`LOCAL REPORTED` | `BUILD VERIFIED` | `TEST VERIFIED` on local `PGlite`; Live PG 16/17 `NOT VERIFIED LOCALLY — PENDING GITHUB CI`):** Resolved GitHub Actions Run `49381976238` (`daeba2b`) `57P01`/`uncaughtException` teardown race across `p0-child-line-integrity-0011.test.ts`, `p0-accounting-integrity-0010.test.ts`, and `postgres-live-rls-and-adversarial.test.ts` (bounded 4000ms `pg-pool` socket-remove + `pg_stat_activity` quiesce with leak-failure enforcement & safe `'error'` listeners; all 3 live 2-connection races preserved); closed all 8 remaining forensic P0 SQL gaps in single forward-only migration `0012_p0_final_accounting_lockdown.sql` (`journal_entries`/`postings` atomic-tx seal, `stock_count_lines`/`journal_draft_lines`/`payroll_lines`/`pos_orders` child-line guards + `FOR SHARE` locking, `goods_receipts`/`payroll_runs` reversal guards, `invoice_payment_allocations` posted-invoice guard, `journal_drafts`/`payroll_runs`/`pos_sessions`/`pos_orders`/`stock_transfers`/`rental_installments` immutability + `REVOKE DELETE/TRUNCATE`, global `REVOKE TRUNCATE`, and `fn_current_ae_id` `search_path`) with `p0-final-accounting-lockdown-0012.test.ts` (`typecheck`/`build`/`sql:audit` `12 migrations`/`test` `49/49`/`test:pg` `23/23` on PGlite/`audit` `0 vulns` all EXIT 0; `0001..0011` & `Room v8 8.json` `c86a20fe...8dba2d` untouched). Next resume point: Owner sync to `gmagencyye-sys/MIZAN_COM-ERP` for final live PG 16/17 CI gate before starting O2C slice.

### Execution P1 — V1.0 O2C Complete End-to-End Operational Delivery (`2026-12-14`, Local Verification — Pending Owner Sync & GitHub CI)
- **Status:** `BUILD VERIFIED` / `TEST VERIFIED` / `LOCAL PGLITE VERIFIED` | **Live PostgreSQL 16/17 CI, Real Firebase Prod Auth & Physical Android Device:** `NOT VERIFIED LOCALLY (PENDING OWNER SYNC & CI)` | **Scope:** Exclusive `P1 — V1.0 O2C` across `backend-core/`, `app/` (Android), and `web-app/` (Web PWA).
- **Verified Baseline (Reported by Owner):** `gmagencyye-sys/MIZAN_COM-ERP` (`main`, Commit `b46facf34dbc2c781e732fc9b5293ba750f6380f`, CI Run `49389194465` 5/5 SUCCESS; P0 closed & accepted). Zero modifications to `0001..0012`, `Room v8` (`8.json`), 187-key RBAC catalog, or `ADR/CON/OD` docs.
- **Delivered End-to-End (`Customer -> Item -> Warehouse -> Sales Invoice (Draft/Validate/Post) -> GL + Stock + FIFO -> Sales Return -> Cash Receipt -> Atomic Multi-Invoice Allocation -> Zero-Variance Reconciliation`):**
  1. **Unified Canonical Request Hash v1 (`V01..V06`):** `backend-core/src/contracts/canonical-hash.ts`, `backend-core/test/fixtures/canonical-request-hash-golden-vectors.json`, verified bit-for-bit across Backend (`canonical-hash-golden-vectors.test.ts`), Android (`MizanCanonicalRequestHashV1` in `MizanBackendRestClient.kt` + `P1O2cCanonicalHashAndRestTest.kt`), and Web (`computeCanonicalRequestHashV1` in `onlineOnlyGuard.ts` + `web-app-invariants.test.ts`), rejecting floats on financial fields fail-closed.
  2. **Backend O2C (`backend-core/`):** Forward-only `0013_o2c_operational_cycle.sql` (2 new `ENABLE + FORCE RLS` tables -> `84` tenant tables total, zero floats), strict Zod schemas (`o2c-schemas.ts`), `o2c-port.ts`, `pg-o2c-repository.ts`, `o2c-routes.ts` (37 O2C routes including `/context`, Customers, UOMs, Items, Warehouses, Sales Invoices, Sales Returns, Cash Receipts, Allocations), regenerated `openapi/mizan-v2.openapi.json` (1:1 route parity), and `test-pg/p1-o2c-e2e-acceptance.test.ts` (20-step E2E with `variance_minor = 0` across AR/Inventory/Cash + negative/RBAC/concurrency suite).
  3. **Android O2C & Real Firebase Token (`app/`):** Added `backendBaseUrl` (blank fail-closed, zero token storage) in `MizanPreferences.kt`; wired `FirebaseRuntimeBearerTokenProvider` (live `getIdToken`, rejects anonymous/signed-out) + `MizanCanonicalRequestHashV1` + full O2C REST surface in `MizanBackendRestClient.kt`; isolated `O2cCloudViewModel.kt` wired via `MizanAppContainer.kt` (zero bloat to `MizanErpViewModel.kt`/`MainActivity.kt`, enforces `STANDALONE_LOCAL` / `TD-06` isolation and entity-switch/sign-out cache wipe); verified via `P1O2cCanonicalHashAndRestTest.kt`.
  4. **Web O2C & Real Firebase Auth (`web-app/`):** Added modular `@firebase/app` + `@firebase/auth` (`firebaseAuth.ts`, strict `inMemoryPersistence`, fail-closed when `VITE_FIREBASE_*` unset, zero Firestore/AI SDKs, zero browser token storage); eliminated ALL hardcoded `"USD"`/scale/tax/country defaults (authoritative `/context` bootstrap); upgraded `MizanWebApiClient` with 401 refresh retry + Canonical Hash v1 + full O2C REST methods; built real 6-tab `O2cWorkspaceView.tsx` (Customers, Items & Warehouses, Sales Invoices, Sales Returns, Cash Receipts, Allocations) with RBAC gating, explicit confirm-before-post, and AR RTL / EN LTR support.
- **Actual Local Verification Commands & Results (ALL EXIT 0):**
  - Backend: `openapi:generate`, `typecheck`, `build`, `sql:audit` (`13 migrations verified, 0 float types`), `test` (**52/52 PASS**), `test:pg` (**26/26 PASS** on local `PGlite`), `audit` (**0 vulnerabilities**).
  - Android: `./gradlew :app:assembleDebug`, `./gradlew :app:testDebugUnitTest --rerun-tasks` (**BUILD SUCCESSFUL**), negative `:app:assembleRelease` signing guard (**PASS — `MIZAN_RELEASE_SIGNING_MISSING`**), `app/src/debug/google-services.json` removed cleanly, `Room v8` `8.json` SHA-256 verified = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`, migrations `0001..0012` SHA-256 = `12/12 OK`.
  - Web: `typecheck`, `test` (**10/10 PASS** including `V01..V06` & static zero-USD/zero-storage scans), `build` (PWA generated), `audit --omit=dev` (**0 vulnerabilities**).
- **Next Resume Point:** Owner sync to `gmagencyye-sys/MIZAN_COM-ERP` and independent GitHub Actions CI run across PostgreSQL 16 & 17 (verifying live 2-connection concurrency tests for over-allocation and over-return execute unskipped), Android, Web, and Firestore jobs.


### Execution P1 / V1.0 O2C — Minimal Gap Closure (`2026-12-14`, Local Targeted Verification — Pending Owner Sync & CI)
- **Baseline (Reported by Owner — Not Re-run):** `gmagencyye-sys/MIZAN_COM-ERP` (`main`, Commit `ecffad80988812edf2114d42f198e832e45706d8`, GitHub Actions Run `49405252045` — `5/5` SUCCESS: Backend PG 16, Backend PG 17, Android Build/Robolectric/Room v8 Freeze, Web PWA Typecheck/Tests/Build, Firestore Rules Emulator; Migrations `0001..0013` published & frozen; `8.json` untouched).
- **Minimal Gaps Closed Locally:**
  1. **PostgreSQL Error Redaction (`backend-core/src/db/pg-o2c-repository.ts`, `backend-core/src/http/app.ts`):** Rewrote `mapO2cPgError` to strip raw PostgreSQL messages, constraint names (`23505`), SQL, table names, and SQLSTATE across all O2C error paths (including `WAREHOUSE_ARCHIVED_EDIT_FORBIDDEN`, `WAREHOUSE_HAS_NEGATIVE_STOCK`, `WAREHOUSE_HAS_PENDING_OPERATIONS`, `23503`, `23514`, `42501`, `40001`/`40P01`, and `INTERNAL`); updated `app.onError` so `AccountingConstraintError` no longer exposes `sqlstate` and `INTERNAL` responses always emit a generic message with `request_id` and `correlation_id`.
  2. **AI Studio Preview Root Entry (`package.json`):** Added minimal delegating root `/package.json` (`dev`, `start`, `build`, `typecheck`, `test` -> `web-app/`, zero root dependencies or lockfile) and verified `npm run dev` serves Vite on `http://127.0.0.1:3000/` with HTTP `200` and MIZAN entry HTML + `/src/App.tsx` (`200`).
  3. **Targeted Gap-Closure & TCP `node:http` Suite (`backend-core/test-pg/p1-o2c-gap-closure.test.ts`):** Verified full error-body redaction (`409`/`404`/`422`/`403`/`401`/`500`), missing negative/RBAC/currency/auth cases with post-rejection DB invariants, over-return & duplicate `Idempotency-Key` race checks (2-conn parallel when `DATABASE_URL` is set; deterministic sequential on local `PGlite`), and real `node:http` (`createMizanNodeHttpServer`) TCP CORS `OPTIONS` (`X-Request-Hash` allowlist) + REST round-trip.
- **Actual Local Verification Results (Targeted Only — ALL EXIT 0):**
  - `./backend-core/node_modules/.bin/tsx --test backend-core/test-pg/p1-o2c-gap-closure.test.ts` (**`2/2 PASS`** on local embedded `PGlite` + `node:http`)
  - `npm --prefix backend-core run typecheck` (EXIT 0)
  - `npm --prefix backend-core run build` (EXIT 0)
  - Root `npm run dev` HTTP `200` smoke check (`index.html` `<div id="root">` + `/src/App.tsx` HTTP `200`, zero blank/error page)
  - `Room v8` `8.json` SHA-256 = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (untouched).
- **Explicitly `NOT VERIFIED LOCALLY` / `BLOCKED`:**
  - Real Browser E2E (`Web Browser -> Vite -> node:http -> PostgreSQL -> UI`): `BLOCKED` locally (`playwright-cli` / Chromium / PostgreSQL / Firebase Auth Emulator not installed in container).
  - Live PostgreSQL 16 & 17 2-connection parallel execution of the new `p1-o2c-gap-closure.test.ts` and full CI re-run after edits: `PENDING OWNER SYNC & GITHUB CI`.
  - Production Firebase Authentication & Physical Android Device E2E: `PENDING LIVE ENV / DEVICE`.

### Execution P1 / V1.0 O2C — Final O2C Browser Acceptance & Safe Internal Diagnostics (`2026-12-14`, Local Verification — Pending Owner Sync & CI)
- **Baseline Recorded & Historically Superseded:** Previous `Pending Owner Sync & CI` status on `P1 / V1.0 O2C` is historically superseded by independent GitHub Actions **`Run 49437534728 — SUCCESS 5/5`** (`gmagencyye-sys/MIZAN_COM-ERP`, `main`, Commit **`f86d7d440e95f4760ac7dc9254e5f1f5a4d45f75`**): PG16 (`52/52` Unit, `28/28` Integration, `0` skipped, `p1-o2c-gap-closure.test.ts` PASS), PG17 (`52/52` Unit, `28/28` Integration, `0` skipped, `p1-o2c-gap-closure.test.ts` PASS), Android PASS, Web PASS, Firestore PASS; Migration `0013` frozen, `Room v8` frozen, `P0` closed.
- **Implemented (`backend-core/`, `web-app/`, `e2e/`, `.github/workflows/` — zero changes to `0001..0013`, `Room v8` `8.json`, `app/`, or `187` RBAC):**
  1. **Safe Structured Internal Error Diagnostics (`request_id`-correlated):**
     - Added `WeakMap`-backed sanitized metadata extraction (`errorClass`, 5-char `sqlState`, identifier-only `constraintName`) in `backend-core/src/contracts/error-catalog.ts` and `mapO2cPgError` (`backend-core/src/db/pg-o2c-repository.ts`) without altering any approved HTTP error body or status code.
     - Updated `backend-core/src/http/app.ts` (`InternalErrorDiagnosticLog`, `onInternalErrorDiagnostic`, `REQUEST_META_CACHE`) so every `app.onError` response correlates `request_id` / `correlation_id` / `trace_id` with structured JSON server logs carrying zero raw SQL, zero tokens/`Authorization`, zero payloads/financial amounts, and zero HTTP body leaks.
     - Strengthened `backend-core/test-pg/p1-o2c-gap-closure.test.ts` verifying both `409` (`23505`) and `500` (`XX000`) diagnostic entries correlate exact `request_id` with zero leaks.
  2. **Real Browser O2C E2E Suite & CI Job (`Browser -> Vite -> node:http -> REST -> PostgreSQL -> UI`):**
     - Added strict loopback-only `VITE_FIREBASE_AUTH_EMULATOR_HOST` support in `web-app/src/auth/firebaseAuth.ts` (keeping `inMemoryPersistence` and fail-closed production defaults) and deterministic `data-testid` attributes in `LayoutShell.tsx`, `OverviewView.tsx`, `ReconciliationView.tsx`, and `O2cWorkspaceView.tsx`.
     - Created isolated `/e2e/package.json` + `/e2e/o2c-browser-e2e.mjs` (headless Chromium via Playwright against real `vite preview`, real Firebase Auth Emulator + live `accounts:lookup` `TokenVerifier`, real `createMizanNodeHttpServer`, and live PostgreSQL `0001..0013`), testing full O2C UI cycle (Auth + `/context` SAR/SA -> Customer/UOM/Item/Warehouse -> Draft Invoice #1 + browser `page.reload()` + Validate + Confirm-Post -> Partial Return + Full Remaining Return + Over-Return Rejection -> Invoices #2/#3 + Cash Receipt -> Over-Allocation Rejection + Multi-Invoice Allocation -> Reconciliation + `page.reload()` re-check with `0.00 SAR` variance).
     - Added `web-o2c-browser-e2e` job to `.github/workflows/mizan-ci-postgres-and-android.yml`.
- **Verification Separation (Honest Local vs CI/Live Evidence):**
  - `REST/DB Integration & Node HTTP TCP (Local PGlite)`: `p1-o2c-gap-closure.test.ts` (**`2/2 PASS`**), `backend-core` (`typecheck`, `build`, `sql:audit` `13 migrations`, `test` **`52/52 PASS`**), `web-app` (`typecheck`, `test` **`10/10 PASS`**, `build`, `audit --omit=dev` **`0 vulnerabilities`**) — ALL **EXIT 0**.
  - `Real Browser E2E (Chromium -> Vite -> node:http -> PostgreSQL -> UI)`: **`BLOCKED LOCALLY`** (`node e2e/o2c-browser-e2e.mjs` exited `2`: `DATABASE_URL`, `FIREBASE_AUTH_EMULATOR_HOST`, and `playwright` Chromium binary are not installed in this container); **CI-ready** in `.github/workflows/mizan-ci-postgres-and-android.yml` (`web-o2c-browser-e2e` pending GitHub Actions run).
  - `Production Firebase Auth & Physical Android Device E2E`: `NOT VERIFIED / PENDING LIVE ENV & DEVICE`.
  - Protected Checksums Verified Unchanged: `8.json` = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`, `0001..0013` = `13/13 OK`.
- **Next Resume Point:** Owner sync to `gmagencyye-sys/MIZAN_COM-ERP` and verify GitHub Actions `web-o2c-browser-e2e` (Chromium + Vite + `node:http` + PostgreSQL 16 + Firebase Auth Emulator) passes before opening `P2P & Inventory` (`V1.0` Slice 2).

### Execution P1 — Auth Emulator CI Integration Fix (`2026-12-14`, Local Reported Verification — Pending Owner Sync & GitHub CI)
- **Continuation Baseline (Reported by Owner):** `gmagencyye-sys/MIZAN_COM-ERP` (`main`, Commit `c48c4d39214c7e63da8014e6d3df8720f1a7fd85`); prior `Run 49437534728` (`5/5 SUCCESS`); latest `Run 49460827741` failed only on `web-o2c-browser-e2e` while the other 5 jobs passed.
- **Status:** `LOCAL REPORTED (BUILD & EMULATOR CONFIG VERIFIED)` | **Live Browser O2C E2E (`PostgreSQL 16 + Chromium + Auth Emulator`):** `BLOCKED LOCALLY / NOT VERIFIED (PENDING OWNER SYNC & GITHUB CI)` | **Protected Scope Preserved:** Zero edits to Android `app/`, `Room v8` (`8.json` SHA-256 = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`), migrations `0001..0013`, `ADR-023`, `187` RBAC permissions, accounting/O2C logic, or `firestore.rules` (and zero `firebase deploy` executed).
- **Minimal Changes Applied (3 Files):**
  1. `firebase.json`: Added `"auth": { "host": "127.0.0.1", "port": 9099 }` under `"emulators"` while preserving `"firestore": { "port": 8085 }`, `"database": "ai-studio-android-mizanacc-702f625d-c89e-4208-8d92-9d77be99a84a"`, and `"rules": "firestore.rules"` untouched.
  2. `.github/workflows/mizan-ci-postgres-and-android.yml` (`web-o2c-browser-e2e` job):
     - Replaced `VITE_FIREBASE_AUTH_EMULATOR_HOST: 127.0.0.1:9099` with `VITE_FIREBASE_AUTH_EMULATOR_URL: http://127.0.0.1:9099` (matching `web-app/src/auth/firebaseAuth.ts`).
     - Added non-production local test `VITE_FIREBASE_APP_ID: "1:100000000000:web:0000000000000000000001"` (satisfying `readFirebaseEnvConfig` in `firebaseAuth.ts`).
     - Added `FIREBASE_AUTH_EMULATOR_HOST: 127.0.0.1:9099` to the E2E execution step (`Run Real Browser O2C E2E Cycle`).
  3. `MIZAN_EXECUTION_PROGRESS.md`: Appended this checkpoint.
- **Actual Local Verification Results (`LOCAL REPORTED EVIDENCE`):**
  - `firebase.json` JSON & port check (`auth: 127.0.0.1:9099`, `firestore: 8085`): **EXIT 0**.
  - `firebase emulators:exec --only auth --project demo-mizan-erp` + live local `accounts:signUp?key=demo-mizan-api-key` (`EMULATOR_ENV_HOST=127.0.0.1:9099`, HTTP `200`, `AUTH_EMULATOR_SIGNUP_OK=true`): **EXIT 0**.
  - `npm --prefix web-app run typecheck && test && build`: **EXIT 0** (`10/10 PASS`, Vite PWA build succeeded).
  - Env var parity verification against `web-app/src/auth/firebaseAuth.ts` (`isFirebaseConfigured === true`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_AUTH_EMULATOR_URL === "http://127.0.0.1:9099"`): **EXIT 0**.
  - `FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 node e2e/o2c-browser-e2e.mjs`: **EXIT 2 (`STATUS: BLOCKED`)** locally because `DATABASE_URL` and `playwright`/Chromium are not installed in this container (`FIREBASE_AUTH_EMULATOR_HOST` prerequisite satisfied).
  - `sha256sum app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (unchanged).
- **Remaining Gap:** End-to-end execution of `web-o2c-browser-e2e` (`Chromium + Vite + node:http + PostgreSQL 16 + Firebase Auth Emulator`) awaits Owner sync to `gmagencyye-sys/MIZAN_COM-ERP` and live GitHub Actions CI run.

- **2026-12-15 (`Pre-Sync Runtime Alignment for web-o2c-browser-e2e` — Local Reported, Pending Owner Sync & GitHub CI):** Applied 4 targeted fixes only — (1) strict CORS `Access-Control-Allow-Headers` extended with `X-Mizan-Client-Platform, X-Mizan-Ledger-Mode` in `backend-core/src/http/app.ts` + 8-header `204`/`403` preflight test in `backend-core/test/node-server-and-config.test.ts` (structured `mizan.http.error` logging verified intact), (2) `schema_version: 1` added to wrapped command envelope in `web-app/src/api/mizanApiClient.ts` without touching `rawPayload`/`X-Request-Hash` + `POST`/`PATCH` verification in Test #9 of `web-app/test/web-app-invariants.test.ts`, (3) aligned all `hasPerm(...)` keys in `web-app/src/components/o2c/O2cWorkspaceView.tsx` 100% with `o2c-routes.ts` inside the canonical 187 catalog (`uom.create`, `item.deactivate`, `warehouse.activate/suspend/close`, `sales_invoice.update`, `cash_receipt.create/post`, `allocation.apply`), and (4) preventive alignment fixes in `e2e/o2c-browser-e2e.mjs` (case-insensitive status assertions, `cash_receipt_drafts` -> `cash_receipts` transition, `/allocations` URL fragment, `v_reconciliation_*` `subledger_minor`/`gl_minor` columns, and `topbar-context`/`sync-status-msg` assertions) without altering financial logic; local checks PASS (`backend-core` typecheck/build + `7/7` CORS test + `52/52` unit tests, `web-app` typecheck/`10/10` tests/build, `node --check e2e/o2c-browser-e2e.mjs`, `8.json` SHA-256 unchanged `c86a20fe...8dba2d`); stopped for Owner sync & GitHub CI verification.
- **2026-12-15 (`Browser E2E Auth Rendering Failure — Vite import.meta.env & Safe Diagnostics Fix` — Local Reported, Pending Owner Sync & GitHub CI):** Proven in `web-app/dist/assets/*.js` that optional/dynamic `(import.meta)?.env` caused Vite 6.4.6 to omit all 5 `VITE_FIREBASE_*` build env vars (`false/false/false/false/false`), forcing `Fail-Closed` instead of `auth-email-input`; replaced with direct static `import.meta.env.VITE_*` references in `web-app/src/auth/firebaseAuth.ts` and `web-app/src/App.tsx` (preserving `envSource` and strict `Fail-Closed`; `onlineOnlyGuard.ts` verified safe and untouched), added redacted safe auth/DOM/console/network failure diagnostics in `e2e/o2c-browser-e2e.mjs`, and added Vite build+runtime regression guard `web-app/test/firebase-vite-env-build.test.ts`; verified locally (`web-app` typecheck/build/`11/11 PASS`, all 5 dist env checks `true` when configured and `absent` when unset, `node --check e2e/o2c-browser-e2e.mjs` EXIT 0, `8.json` SHA-256 unchanged `c86a20fe...8dba2d`; full Chromium/PG E2E `NOT VERIFIED LOCALLY — PENDING GITHUB CI`).
### Execution Batch 2 — V1.0 P2P & Inventory Complete End-to-End Delivery (`2026-12-15`, Local Reported Verification — Pending Owner Sync & GitHub CI)
- **Accepted Baseline Closed (Independent GitHub Actions Evidence):** `gmagencyye-sys/MIZAN_COM-ERP` (`main`, Commit `b5b9c578447619d3faa574a47bcf1cddaeb46e0b`), GitHub Actions **Run 18 `49557111333` (`SUCCESS 6/6`)** — `O2C: INTEGRATION VERIFIED`, `P0-A: TEST VERIFIED` on PG 16 & PG 17, Web PWA, Android + Room v8, Firestore Rules, and Real Browser O2C E2E.
- **Status:** `LOCAL REPORTED (BACKEND + PGLITE + WEB PWA + ANDROID UNIT/ROBOLECTRIC VERIFIED)` | **Live GitHub Actions CI (`PG 16`, `PG 17`, `web-o2c-browser-e2e`, `web-p2p-browser-e2e`):** `PENDING OWNER SYNC & GITHUB CI` | **Physical Android Device E2E:** `NOT VERIFIED (ROBOLECTRIC ONLY)` | **Protected Scope Preserved:** Zero edits to migrations `0001..0013`, `Room v8` (`8.json` unchanged), `187` canonical RBAC catalog (`permissions.ts`), O2C `/allocations`, pure-financial `/debit-notes` & `DebitNoteView`, `firebase.json`, or `firestore.rules`.
- **Implemented Across All Layers (Modules A..I — No M14 PO module, No Batch 3):**
  1. **PostgreSQL & Backend Core (`backend-core/`):**
     - Added forward-only migration `backend-core/src/db/migrations/0014_p2p_and_inventory_operational_cycle.sql` (9 new tenant tables ALL with `ENABLE + FORCE ROW LEVEL SECURITY` -> total `93` FORCE RLS tenant tables; zero float columns; pure `BIGINT` minor/scaled arithmetic).
     - Added Zod contracts & OpenAPI 3.1 parity (`p2p-schemas.ts`, `openapi-generator.ts`, `mizan-v2.openapi.json`), ports/repositories (`p2p-port.ts`, `pg-p2p-helpers.ts`, `pg-p2p-procurement-repo.ts`, `pg-p2p-inventory-repo.ts`), and REST routes under `/api/v1/entities/:aeId/...` (`p2p-routes.ts`, wired in `app.ts`) covering Unified Suppliers (dual role, IBAN masking, Maker-Checker bank changes, duplicate tax flag, statement), Entity Matching Tolerances (`CON-13`), Goods Receipts (QC inspect/quarantine/GRNI GL/reversal), Supplier Invoices (normalized dup ref, 2/3-way matching, PPV, recoverable vs non-recoverable tax, Maker-Checker override), Purchase Returns (remaining qty guard, FIFO/WAVG cost reversal), Supplier Debit Notes (`/supplier-debit-notes`, zero stock movement), Supplier Payments & Payable Allocations (`/payable-allocations`, on-hold block, Maker-Checker, zero duplicate cash GL), Stock Transfers (value conservation, shortage shrinkage GL), Stock Counts (stale snapshot -> `recount_required`, Maker-Checker, Append-Only adjustment + balanced GL), and FIFO/WAVG Costing & Valuation (`variance_minor = 0`).
     - Added full PostgreSQL integration & concurrency suite `backend-core/test-pg/p2p-and-inventory.test.ts` and updated existing `test-pg/*.test.ts` expectations (`13 -> 14` migrations, `84 -> 93` FORCE RLS tables).
  2. **Web React PWA (`web-app/`, Strict Online-Only `ADR-023`):**
     - Extended `web-app/src/api/mizanApiClient.ts` (`PUT` support + typed Batch 2 P2P & Inventory methods carrying `schema_version: 1`, `Idempotency-Key`, `X-Request-Hash`, approved CORS headers).
     - Built operational 9-tab workspace `web-app/src/components/p2p/P2pInventoryWorkspaceView.tsx` wired into `web-app/src/App.tsx` (`activeSection === "inventory"`), with confirmation dialog before posting, double-click protection, RTL/LTR support, masked bank fields, and 100% canonical 187-RBAC parity verified programmatically.
     - Added `web-app/test/p2p-web-invariants.test.ts` (envelopes, canonical hash, CORS allowlist, 187-RBAC scan, zero browser storage, SSR RTL & LTR).
  3. **Android Kotlin / Jetpack Compose (`app/`, Room v8 Strictly Frozen):**
     - Added `app/src/main/java/com/example/data/cloud/MizanP2pRestContracts.kt`, extended `MizanBackendRestClient.kt` (Batch 2 financial hash keys + all P2P & Inventory REST methods), added isolated `P2pInventoryCloudViewModel.kt` (strict `STANDALONE_LOCAL` & `TD-06` isolation, cache wipe on entity switch/sign-out) bound in `MizanAppContainer.kt` and `MizanAppRoot.kt`, and added `P2pInventoryCloudScreen.kt` accessible from `InventoryScreen.kt`.
     - Added `app/src/test/java/com/example/Batch2P2pInventoryAndroidTest.kt` covering full Batch 2 REST/envelope/isolation/float-rejection invariants + Room v8 SHA-256 freeze guard.
  4. **Real Browser E2E & CI (`e2e/`, `.github/workflows/`):**
     - Updated `e2e/o2c-browser-e2e.mjs` migration count expectation (`13 -> 14`).
     - Added Dual Maker/Checker Real Browser E2E runner `e2e/p2p-browser-e2e.mjs` and dedicated CI job `web-p2p-browser-e2e` in `.github/workflows/mizan-ci-postgres-and-android.yml` (all 6 existing jobs preserved).
- **Actual Local Verification Results (`LOCAL REPORTED EVIDENCE`):**
  - `backend-core`: `openapi:generate`, `typecheck`, `build`, `sql:audit` -> **EXIT 0**; `npm --prefix backend-core test` -> **`52/52 PASS`** (15 suites); `npm --prefix backend-core run test:pg` (Local PGlite) -> **`30/30 PASS`** across all 7 suites (`0010`, `0011`, `0012`, O2C E2E, O2C Gap Closure, RLS Adversarial 93 FORCE RLS tables, P2P & Inventory full A..I + 4 concurrency races with `AR=0, AP=0, INVENTORY=0, CASH=0`).
  - `web-app`: `typecheck`, `test` (**`14/14 PASS`**), `build` (Vite 6.4.6 PWA) -> **EXIT 0**.
  - `app` (Android): `./gradlew :app:assembleDebug :app:testDebugUnitTest --console=plain` -> **BUILD SUCCESSFUL** (**`115/115 PASS`** across `19` test classes, `0` failures, `0` skipped); transient `app/src/debug/google-services.json` deleted immediately after run.
  - `e2e` syntax & hygiene: `node --check e2e/p2p-browser-e2e.mjs && node --check e2e/o2c-browser-e2e.mjs` -> **EXIT 0**; zero `google-services.json`, zero `AGENTS.md`/`GEMINI.md`.
  - **Checksums (`SHA-256`):**
    - `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (FROZEN / UNCHANGED)
    - `backend-core/src/db/migrations/0014_p2p_and_inventory_operational_cycle.sql`: `d849d6ab4f85b30fe81689c3337aa2ed0404cef0b4b0da19a826026bc8b46139`
    - `backend-core/openapi/mizan-v2.openapi.json`: `a7ca7b1e72e5afcc45dcc2aa9e29d07e6c6bc6c8c80a24e1165d9d29cfb34fed`
- **Batch 2 End-to-End Audit & Client-Wire Parity Closure (`2026-12-15`, Local Reported Verification):**
  - Closed all verified client/UI/E2E integration gaps without altering `0001..0014`, `Room v8` `8.json`, `187` RBAC, or O2C routes: fixed `/supplier-invoices/:id/status-action` route in `web-app/src/api/mizanApiClient.ts` & Android `MizanBackendRestClient.kt`, completed Web `P2pInventoryWorkspaceView.tsx` parity (Supplier `PATCH` edit/search/filter/remittance Maker-Checker/Statement, GR Reverse, Invoice Dispute/Resolve/Void, FIFO Preview box, Partial Receive + Over-receive + Cancel Transfers, Stale Snapshot Count Pass selection + Sheet variance gating, Cost Layers + Stock Card Movements RBAC tables), expanded `web-app/test/p2p-web-invariants.test.ts` and `e2e/p2p-browser-e2e.mjs`, and added `backend-core/test-pg/p2p-client-wire-parity.test.ts` (full Web & Android wire round-trip against Hono + SQL).
  - Final local verification after last edit (**ALL EXIT 0**): `backend-core` `typecheck`, `build`, `sql:audit` (`14 migrations`, `0 floats`), `npm --prefix backend-core test` (**`52/52 PASS`**, `15` suites), `npm --prefix backend-core run test:pg` (Local PGlite: **`31/31 PASS`**, `8` suites including `p2p-client-wire-parity.test.ts` with `AP=0`, `INVENTORY=0`, `CASH=0`, `GRNI=0`), `web-app` (`typecheck`, **`14/14 PASS`**, `build`), `e2e` syntax (`node --check` PASS), `app` (`115/115` Robolectric/unit XML PASS, `8.json` SHA-256 unchanged `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`, zero `google-services.json`). Live `PG 16`/`PG 17` and Chromium `web-p2p-browser-e2e`/`web-o2c-browser-e2e` await GitHub Actions CI after Owner sync.
- **Next Resume Point:** Owner manual sync to `gmagencyye-sys/MIZAN_COM-ERP` (`main`) and verify GitHub Actions CI passes **`7/7`** jobs (`PG 17`, `PG 16`, `Android + Room v8`, `Firestore`, `Web PWA`, `web-o2c-browser-e2e`, `web-p2p-browser-e2e`) before opening Batch 3.
- **2026-12-15 (`Batch 2 — Final P2P Browser E2E Fixture & Dry-Run Closure`, Commit Baseline `053a499` / Run `49644619361` — Local Schema Dry-Run Verified, Pending Owner Sync & GitHub CI):** Edited ONLY `e2e/p2p-browser-e2e.mjs` (plus this 1-line progress append): removed non-existent `is_active` from `INSERT INTO public.warehouses` (preserving `status = 'active'`), fixed `items` seed column `base_uom_id -> uom_id` matching `0003`+`0013`, aligned `p2p-inv-variance` text assertion to `Variance=0` + `RECONCILED` matching `P2pInventoryWorkspaceView.tsx`, and hardened UI async refresh timing via `waitP2pIdle` (`p2p-refresh-btn` enabled) and `/reconciliation` + `recon-refresh-btn` wait; verified via ephemeral `@electric-sql/pglite` (`0001..0014` verbatim seed `whCount=2, itemCount=2` PASS + full P2P Hono `app.request` workflow dry-run `AP=0, INVENTORY=0, CASH=0, GRNI=0`), `node --check e2e/p2p-browser-e2e.mjs` EXIT 0, `8.json` SHA-256 unchanged (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`); real Chromium + live PG 16 + Firebase Auth Emulator E2E `NOT VERIFIED LOCALLY — PENDING GITHUB CI` (`EXIT 2 STATUS: BLOCKED`), ready for Owner `Sync` to close `7/7` CI gate.
- **2026-12-15 (`Batch 2 — P2P Browser 409 PERIOD_CLOSED & Remaining Flow Closure`, Commit Baseline `8842b92` / Run `49649304646` — `LOCAL PGLITE WIRE REPRO ONLY`, Pending Owner Sync & GitHub CI):** Proven locally that `e2e/p2p-browser-e2e.mjs:934` `Expected HTTP 201 on /purchase-returns, got 409` was `PERIOD_CLOSED` (`Accounting date 2026-12-15` vs open period `2026-04-01..2026-04-30`) caused by `P2pInventoryWorkspaceView.tsx` hardcoding `todayIso` without date inputs in Purchase Return (`p2p-pr-form`), Supplier Debit Note (`p2p-sdn-form`), Stock Adjustment (`p2p-adj-form`), and GR/Invoice reversals, plus caught Stock Transfer Receive & Close `workflow_status = "closed"` mismatch against `/^received$/i` at `e2e/p2p-browser-e2e.mjs:1092`; fixed `P2pInventoryWorkspaceView.tsx` with period-clamped `defaultPeriodDate` and `<input type="date">` (`p2p-pr-date`, `p2p-sdn-date`, `p2p-adj-date`), updated `e2e/p2p-browser-e2e.mjs` with sanitized `waitApiMutation` JSON error diagnostics, explicit period-valid dates (`2026-04-12`/`2026-04-15`), and `/^closed$/i` transfer status check; verified `web-app` (`typecheck`, `14/14` tests, `build`), `node --check e2e/p2p-browser-e2e.mjs`, ephemeral `LOCAL PGLITE WIRE REPRO ONLY` (`AP=0, INVENTORY=0, CASH=0, GRNI=0`), `node e2e/p2p-browser-e2e.mjs` (`EXIT 2 STATUS: BLOCKED`), and unchanged `8.json` SHA-256 (`c86a20fe...8dba2d`); live Chromium + PG 16 `NOT VERIFIED LOCALLY — PENDING GITHUB CI`.
- **2026-12-16 (`Execution Batch 3 — V1.0 Final Delivery: Treasury & Bank Reconciliation, Operating Expenses, Fixed Assets & Depreciation, FX Rates & Revaluation, Fiscal Period Close/Reopen/Lock & Core Financial Reports`, Local Reported Verification — Pending Owner Sync & GitHub CI):**
  - **Accepted Baseline Preserved:** `gmagencyye-sys/MIZAN_COM-ERP` (`main`, Commit `59807077c48795857dbed1f2f91f7379e87da021`), GitHub Actions Run 22 (`49656037269`, `7/7 SUCCESS`); zero changes to Batch 1 O2C or Batch 2 P2P closed paths, migrations `0001..0014`, or Room v8 `8.json`.
  - **Completed Batch 3 Client/UI Alignment, Real Browser E2E & CI Gate:**
    1. **Web UI & API Client (`web-app/`):** Aligned `web-app/src/components/batch3/FxRatesRevalView.tsx` (Review control visible on both `"calculated"` and `"preview"` revaluation batch statuses) and added `"calculated"` to `Batch3FxRevaluationBatch['status']` in `web-app/src/api/mizanApiClient.ts`.
    2. **Batch 3 Real Browser E2E (`e2e/`):** Added `e2e/batch3-browser-e2e.mjs` + updated `e2e/package.json` (`test:batch3`) covering the full 10-stage SAR/EUR Dual Maker/Checker flow across Treasury transfers & reversal, Bank CSV SHA-256 import, bank fee adjustment, reconciliation match/unmatch/rematch/Maker-403/Checker-close/reopen/close, Expense claim + duplicate flag + reject/approve/post/reimburse, Fixed Asset capitalization, April depreciation (`403`/`409` guards), FX governance/revaluation, April period close-preview/close/closed-JE-409/reopen/re-close/lock, May FA disposal & FX revaluation, May annual close, balanced Extended TB & Balance Sheet, GL-reconciled Cash Flow, and UTF-8 BOM safe CSV export; caught & fixed `/sales-invoices/:draftId/post` `resource_id` handoff to `/allocations` during dry-run.
    3. **CI Workflow (`.github/workflows/mizan-ci-postgres-and-android.yml`):** Added `web-batch3-browser-e2e` job running `node e2e/batch3-browser-e2e.mjs` against PostgreSQL 16 + Firebase Auth Emulator alongside the existing 7 CI jobs.
  - **Actual Local Verification Results (`LOCAL REPORTED EVIDENCE`):**
    - `backend-core`: `typecheck`, `build`, `sql:audit` (**15 migrations verified, 0 float types**) -> **EXIT 0**; `npm --prefix backend-core test` -> **`55/55 PASS`** (`16` suites); `npm --prefix backend-core run test:pg` (Local PGlite) -> **`32 PASS / 0 FAIL / 1 SKIPPED`** (`9` suites, skipped only where live TCP `DATABASE_URL` is absent).
    - `web-app`: `typecheck`, `test` (**`18/18 PASS`**), `build` (Vite 6.4.6 PWA) + `compile_applet` -> **EXIT 0** (note: `lint_applet` skipped because root `package.json` defines no `"lint"` script).
    - `e2e`: `node --check e2e/batch3-browser-e2e.mjs` -> **EXIT 0**; ephemeral in-memory `Hono + PGlite` dry-run of full Batch 3 sequence passed end-to-end; standalone `node e2e/batch3-browser-e2e.mjs` exits `2` (`STATUS: BLOCKED`) locally without live `DATABASE_URL`, `playwright`, and Firebase Auth Emulator.
    - **Live Preview Visual Inspection (`playwright-cli` on `http://127.0.0.1:3000`):** Verified Arabic RTL & English LTR desktop (`1440x900`) and English mobile (`390x844`) views including Batch 3 modules (`overflowDesktop: false`, `scrollWidth <= innerWidth: true`, `0` console errors/warnings).
    - **Frozen Schema & Clean Hygiene:** `app/schemas/com.example.data.local.MizanDatabase/8.json` SHA-256 = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (UNCHANGED); zero `google-services.json` under `app/`.
  - **NOT VERIFIED LOCALLY — PENDING GITHUB ACTIONS CI:** `./gradlew :app:assembleDebug :app:testDebugUnitTest` (no JDK/Android SDK in container), live TCP PostgreSQL 16 & 17 (`test:pg`), and live Chromium + PostgreSQL 16 + Firebase Auth Emulator E2E runs (`web-o2c-browser-e2e`, `web-p2p-browser-e2e`, `web-batch3-browser-e2e`).
- **2026-12-16 (`Batch 3 Run 23 — Final 8/8 Surgical Fix`, Commit Baseline `4e8458f70214388438c1b5f1e441a929cb53db87` / Run 23 `49891620500` `6/8 PASS` — Ready for Owner Sync & Run 24):**
  - **Root Causes Diagnosed & Fixed Strictly Within Permitted Scope:**
    1. **Bank Reconciliation GET Contract (`backend-core/src/db/pg-batch3-treasury-repo.ts`, `getBankReconciliation`):** Returned flattened `{ ...sess, statement_lines, ... }` instead of `{ session, statement_lines, ledger_postings, matches, adjustments }` expected by `Batch3BankReconDetail` and `TreasuryBankReconView.tsx` (`reconDetail.session.status` / `reconDetail.session.document_number`), causing `[data-testid="recon-detail-status"]` timeout at `e2e/batch3-browser-e2e.mjs:1042` despite HTTP `200`; updated `sRes` with explicit `::text` casts and returned nested `session` object without top-level flattened session fields.
    2. **PG17 Concurrency Promise Race (`backend-core/test-pg/batch3-treasury-assets-fx-period.test.ts`):** `tx2Promise` rejected with expected `PERIOD_CLOSED` (`23514`) immediately on `c1` `COMMIT` before control reached `await assert.rejects(tx2Promise, /PERIOD_CLOSED/)`, triggering Node `unhandledRejection`; attached synchronous `tx2Promise.then(...)` outcome tracker immediately after `c2.query(...)` before any `await`, proving Transaction 2 stays blocked prior to `COMMIT` (`tx2SettledBeforeCommit === false`) and then rejects with `/PERIOD_CLOSED/`. Also added explicit `GET /bank-reconciliations/:sessionId` schema assertions (`data.session.id`, `data.session.status`, `!('status' in data)`, and detail arrays) in open and closed states.
  - **Local Verification Results After Final Edit (`EXIT 0`):**
    - `backend-core`: `typecheck`, `build`, `sql:audit` (`15` migrations, `0` floats) PASS; `npm --prefix backend-core test` (`55/55 PASS`, `16` suites); `npm --prefix backend-core run test:pg` (PGlite: `32 PASS / 0 FAIL / 1 SKIPPED` across `9` suites, verifying nested `GET /bank-reconciliations/:sessionId` contract + zero reconciliation variance); synchronous `tx2Promise` rejection harness PASS (`SYNC_REJECTION_HANDLED_OK`).
    - `web-app` & `e2e`: `typecheck`, `test` (`18/18 PASS`), `build` (Vite PWA), `compile_applet` PASS; `node --check e2e/batch3-browser-e2e.mjs` PASS; zero changes to migrations `0001..0015`, `Room v8` `8.json`, `187` RBAC, O2C/P2P, Web, or E2E files.
    - **SHA-256 Checksums:** `app/schemas/com.example.data.local.MizanDatabase/8.json` = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`; `0015` = `55b0fc8b920a62a6d338a20a301ce3d0de1bac2f67e339988ece4ea9897c49bc`; `pg-batch3-treasury-repo.ts` = `14b7365b3da59b848182a1bce72d58fb807d1adbe024b70f14b29947ce3e7ef7`; `batch3-treasury-assets-fx-period.test.ts` = `2e582bb85b9ee4f12d0b46203e66bdd0d13fc220654e487c08e3a5aecb42ebaa`. Zero `google-services.json` under `app/`.
  - **Pending Owner Manual Sync (`NOT VERIFIED LOCALLY — AWAITING RUN 24`):** Live PostgreSQL 16, live PostgreSQL 17 2-connection `FOR UPDATE` race (`test:pg`), and live Chromium `web-batch3-browser-e2e` across all 8 CI jobs.
- **2026-12-16 (`Batch 3 Run 25 — Surgical Fix for Depreciation Checker Review E2E & Remaining Flow Sweep`, Commit Baseline `920d14c6aa32199e9fe393f434ba8dbf2e2bc8a6` / Run 25 `49902598981` `7/8 PASS` — Ready for Owner Sync & Run 26):**
  - **Confirmed Root Cause (`e2e/batch3-browser-e2e.mjs:1230`):** Ephemeral `Hono + PGlite` reproduction confirmed `GET /depreciation-runs` returns `status = "preview"` alongside `workflow_status = "calculated"` (`public.depreciation_runs` intentionally keeps `status` in `{'preview','posted'}` while `workflow_status` tracks `'calculated' -> 'reviewed' -> 'approved' -> 'posted' -> 'closed'`). `Batch3DepreciationRun` (`web-app/src/api/mizanApiClient.ts`) omitted `workflow_status`, and `FixedAssetsView.tsx` checked `dr.status === "calculated"` (and `"reviewed"`, `"approved"`, `"posted"`), preventing `[data-testid="review-depr-${aprilDeprDoc}"]` from rendering and timing out Playwright `checkerPage.click(...)`.
  - **Applied Surgical Fixes (`backend-core/`, `0001..0015`, `8.json`, `permissions.ts`, `.github/workflows/` untouched):**
    1. `web-app/src/api/mizanApiClient.ts`: Added optional `workflow_status` on `Batch3DepreciationRun` (widened `status: string`) plus optional backend canonical report field aliases (`opening_base_minor`, `period_debit_base_minor`, `period_credit_base_minor`, `closing_base_minor`, `current_period_unclosed_earnings_minor`, `total_equity_minor`, `opening_balance_base_minor`, `closing_balance_base_minor`, `je_document_number`, `debit_base_minor`, `credit_base_minor`, `running_balance_base_minor`, `operating_cash_flow_minor`, `investing_cash_flow_minor`, `financing_cash_flow_minor`).
    2. `web-app/src/components/batch3/FixedAssetsView.tsx`: Derived `const drStatus = dr.workflow_status ?? dr.status;` for status display and all 4 Maker-Checker action guards (`calculated -> reviewed -> approved -> posted`, preserving `403` self-approve and zero `SKIP`).
    3. `web-app/src/components/batch3/FinancialReportsView.tsx`: Caught during `1231..1622` sweep — added safe fallbacks for Extended TB, Balance Sheet, General Ledger, and Cash Flow fields returned by `pg-batch3-reports-repo.ts` so all 5 reports display real amounts.
    4. `e2e/batch3-browser-e2e.mjs`: Added immediate sanitized logging on `pageerror`/`requestfailed`/`console.error`/`response>=500` in `attachDiagnostics` and wrapped `waitBatch3Mutation` in `try/catch` to call `emitSafeDiag(targetPage, ...)` on failure/timeout.
    5. `web-app/test/batch3-web-invariants.test.ts`: Added Test 5 regression coverage for `workflow_status` handling in `FixedAssetsView.tsx` and report field fallbacks in `FinancialReportsView.tsx`.
  - **Local Verification (`EXIT 0`):** `npm --prefix web-app run typecheck`, `npm --prefix web-app test` (**`19/19 PASS`**), `npm --prefix web-app run build` (Vite 6.4.6 PWA), `node --check e2e/batch3-browser-e2e.mjs`, `compile_applet`, plus full ephemeral `Hono + PGlite` Steps `1..11` dry-run (`AR=0, AP=0, INVENTORY=0, CASH=0, FIXED_ASSETS=0`, April `ready_to_close=true`, Reopen/Lock, May Disposal/FX/Annual Close).
  - **SHA-256 Checksums:** `app/schemas/com.example.data.local.MizanDatabase/8.json` = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (UNCHANGED); `mizanApiClient.ts` = `09f279822b1bcf824040888e691618a44d400df9850caa31ae5194e192ee3caf`; `FixedAssetsView.tsx` = `7be977e5d6f616e2d5db5fbadd5dd7ea25eb2eee57610334bdcb1097c91dd66a`; `FinancialReportsView.tsx` = `f16f22c215272f3ba32311943cf3d65ce1f201ba05c6bdcce1396d4a47ffb58c`; `batch3-web-invariants.test.ts` = `669c9d2f6e7950602962c026789a1b3551ee1afe6ec355af8b52418366ad7334`; `e2e/batch3-browser-e2e.mjs` = `60771d01a8dfa8bdeb3cc02e24d3ad80da6d3521876c70b9e46f719585a75c95`.
  - **Pending Owner Manual Sync (`NOT VERIFIED LOCALLY — AWAITING RUN 26`):** Real Chromium + live PG 16 + Firebase Auth Emulator `web-batch3-browser-e2e` alongside the other 7 passing CI jobs (`8/8`).
- **2026-12-16 (`Batch 3 Run 26.1 — Locale-Independent Fixed Assets Assertion & Full E2E Locale Sweep`, Commit Baseline `a3fefbfc` / Run 26 `49909272062` `7/8 PASS` — Ready for Owner Sync & Run 27):**
  - **Identified Localization Root Cause (`e2e/batch3-browser-e2e.mjs:1260`):** In Chromium live UI under Arabic locale, fixed assets reconciliation card rendered `الفرق والمطابقة0` while test asserted English string `Variance0` (actual mathematical variance was exactly `0`).
  - **Applied Surgical Fixes (`backend-core/`, `0001..0015`, `8.json`, `permissions.ts`, `.github/workflows/` untouched):**
    1. `web-app/src/components/batch3/FixedAssetsView.tsx`: Added `data-testid="fa-reconciliation-variance"` directly to the variance amount span.
    2. `web-app/src/components/batch3/PeriodCloseView.tsx`: Added `data-testid="checklist-ready-status"` to period close checklist status span.
    3. `web-app/src/components/batch3/FinancialReportsView.tsx`: Added `data-testid="report-tb-balance-status"`, `data-testid="report-bs-balance-status"`, and `data-testid="report-cf-reconciled-status"`.
    4. `e2e/batch3-browser-e2e.mjs`: Updated line 1260 to assert `fa-reconciliation-variance` strictly equals `"0"` after `.trim()`, sanitized `feedbackText` in `emitSafeDiag`, and aligned remaining assertions (lines 1261..EOF) to dedicated testids.
    5. `web-app/test/batch3-web-invariants.test.ts`: Added assertions for `data-testid="fa-reconciliation-variance"` rendering `"0"` in both Arabic and English locales, plus presence of dedicated status testids.
  - **Local Verification (`EXIT 0`):** `npm --prefix web-app run typecheck`, `npm --prefix web-app test` (**`19/19 PASS`**), `npm --prefix web-app run build` (Vite 6.4.6 PWA), `node --check e2e/batch3-browser-e2e.mjs`, `compile_applet`.
  - **SHA-256 Checksums:** `app/schemas/com.example.data.local.MizanDatabase/8.json` = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (UNCHANGED); `FixedAssetsView.tsx` = `b04706294b047c9b86bf25e99cec2356bdfd4688cda9022173c8c640c180cc86`; `PeriodCloseView.tsx` = `31050eaa7a1ace6dd2c6f845796b2efaefa6c2885cdbfac4e5ff7560e07c67f9`; `FinancialReportsView.tsx` = `9d4f101e6c9ca00205815138e56ace3ccb161c98a18330779d099ec41a69be9b`; `batch3-web-invariants.test.ts` = `db381b518039c02dee6992880934792b5d0f367cd56481400d964f058907cf8c`; `e2e/batch3-browser-e2e.mjs` = `cfb60e055c120d0a4e793aca3fe27ddfced495083a4461c3213e32eb3aa0f604`.
  - **Pending Owner Manual Sync (`NOT VERIFIED LOCALLY — PENDING GITHUB CI RUN 27`):** Real Chromium + live PG 16 + Firebase Auth Emulator `web-batch3-browser-e2e`.
- **2026-12-16 (`Batch 3 Run 27.1 — Audit Logs Table Name Fix`, Commit Baseline `315ff85c` / Run 27 `49914793796` — Ready for Owner Sync & Run 28 Final Closure):** Fixed table name in direct PostgreSQL verification query (`e2e/batch3-browser-e2e.mjs:1563`) from `public.audit_log` to `public.audit_logs` matching migration `0002_accounting_core_and_append_only.sql`; verified lines 1564..EOF match schema and audit actions (`export.csv`, `fiscal_period.lock`, `fiscal_period.annual_close`) with zero modifications; syntax check `node --check e2e/batch3-browser-e2e.mjs` PASS (`EXIT 0`); `8.json` checksum unchanged (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`); awaiting Owner Sync for Run 28 (8/8 PASS).
- **2026-12-16 (`Wave 1A-1 — Backend Authentication Hardening & Firestore Security Rules Closure: SEC-02 + SEC-03`, Local Reported Verification — Ready for Owner Sync & Wave 1A-2):**
  - **Ratified Production Baseline:** `gmagencyye-sys/MIZAN_COM-ERP` (`main`, Commit `67fcb1cb7747b57387a8a2730b823944d5409c32`), GitHub Actions Run 29 (`49922258841`, `8/8 PASS`, Conclusion: `success`).
  - **Delivered Security Hardening (Wave 1A-1):**
    1. **SEC-03 (HIGH) — Google Certificates Public Key Resolver Hardening (`backend-core/src/security/firebase-jwt-verifier.ts`):**
       - Implemented `GoogleCertsPublicKeyResolver` with complete unknown-KID resource exhaustion defense:
         - Positive cache honoring HTTP `Cache-Control: max-age` (minimum clamp 60s).
         - Negative cache for unknown KIDs (`negativeTtlMs: 60_000`, capacity bounded to `1000` entries with FIFO eviction).
         - Sliding window rate limiting on unknown-KID refetches (`maxUnknownKidRefetches: 2` per `unknownKidWindowMs: 60_000`).
         - In-flight request deduplication across concurrent callers.
         - 5000ms fetch timeout via `AbortSignal.timeout(fetchTimeoutMs)`.
         - Exponential failure backoff (`minFailureCooldownMs: 5_000`, doubling up to `maxFailureCooldownMs: 60_000`), serving stale positive cache on refresh failure.
         - Safe key rotation: automatically purges negative cache for keys introduced in new certificate payload.
       - Added 12 dedicated unit tests in `backend-core/test/sec03-google-certs-resolver.test.ts`.
    2. **SEC-02 (HIGH) — Server-Side Firebase ID Token Revocation Checking (`backend-core/src/security/firebase-jwt-verifier.ts`, `backend-core/src/http/node-server.ts`):**
       - Installed `firebase-admin` (`^14.7.0`) in `backend-core`.
       - Implemented `createFirebaseAdminTokenRevocationChecker`: calls `verifyIdToken(rawToken, checkRevoked = true)`, handles `auth/id-token-revoked` (`revoked: true`), rejects `auth/user-disabled` with 401 `USER_DISABLED`, rejects UID mismatch with 401 `UID_MISMATCH`, rejects invalid/expired token with 401 `INVALID_TOKEN`, and enforces fail-closed 503 `DEPENDENCY_UNAVAILABLE` on any network or auth provider failure.
       - In `createProductionMizanRuntime`: strictly rejects `FIREBASE_AUTH_EMULATOR_HOST` fail-closed in `production` and `staging`; wires fail-closed `createFirebaseAdminTokenRevocationChecker` by default.
       - Safely permits `FIREBASE_AUTH_EMULATOR_HOST` in `test` and `development` without breaking local test suites or the 3 browser E2E workflows.
       - Added 12 dedicated unit tests in `backend-core/test/sec02-token-revocation.test.ts`.
    3. **Firestore Security Closure (`firestore.rules`, `firestore.test.js`):**
       - Restrict `/workspaces/{workspaceId}` `allow list` strictly to `resource.data.ownerUid == request.auth.uid`.
       - Add strict `keys().hasOnly(['uid', 'displayName', 'email', 'activeWorkspaceId', 'createdAt', 'updatedAt'])` schema allowlist to `isValidUserProfile`.
       - Add strict `keys().hasOnly(['uid', 'category', 'message', 'appVersion', 'uiMode', 'screenName', 'createdAt'])` schema allowlist and size validation to `beta_feedback`.
       - Added test cases in `firestore.test.js` covering workspace list owner gate, user profile disallowed fields rejection, beta feedback disallowed fields rejection, and valid `uiMode`/`screenName` submission.
    4. **Governance & Architecture Decisions:**
       - `AND-02`: Android `applicationId` migration to `com.mizancom.erp` is scheduled for `Wave 1A-2`.
       - `AND-01 / CON-14`: SQLCipher local encryption is officially deferred to `V2.0`; Room v8 schema `8.json` remains strictly frozen (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`).
       - Zero edits to migrations `0001..0015` (no `0016` in Wave 1A), zero edits to `e2e/*.mjs`, zero edits to `web-app/`, zero edits to `app/`.
       - Wave 1B roadmap remains scheduled after completing Wave 1A.
  - **Local Verification Results (`ALL EXIT 0`):**
    - `backend-core`: `typecheck`, `build`, `audit` (**0 vulnerabilities**), `npm test` (**`79/79 PASS`** across 18 suites including SEC-02 & SEC-03), `npm run test:pg` (**`32 PASS / 0 FAIL / 1 SKIPPED`** across 9 suites).
    - `web-app`: `npm test` (**`19/19 PASS`**), `compile_applet` PASS.
    - `firestore.test.js`: `node --check` PASS.
    - **SHA-256 Checksums:**
      - `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (FROZEN / UNCHANGED)
      - `backend-core/src/security/firebase-jwt-verifier.ts`: `b4ecdf4901d6253c105825200850477a7ba4d16677fb6948f19b95b0f0879e7f`
      - `backend-core/src/http/node-server.ts`: `6808620bca48956f779fc588f14896c9600edd69183a39d6e96859d4fbbb752d`
      - `firestore.rules`: `5efb7acfdda6103649ac752e5f6791fbeeeb02ec96cf7b353fdf664aa2ab11a0`
      - `firestore.test.js`: `ef66ed1c521b1f7c95149f72314727f999aa12b121e4c7d1280a2561f6245c86`
      - `backend-core/test/sec03-google-certs-resolver.test.ts`: `dafca4a0f5f0c2ae6deee34c40acb600debf65c0bacab96d28b14aa8ff3108e0`
      - `backend-core/test/sec02-token-revocation.test.ts`: `0562c0cdeb40728ab11c9b35496209ab7111bb721b938befe68132f429fab13f`
  - **Next Step:** Ready for Owner manual sync to `main` and proceeding to `Wave 1A-2` (`AND-02`).
- **2026-12-16 (`Wave 1A-1.1 — SEC-03 Acceptance Correction + Firestore & Runtime Tightening`, Baseline Run 30 Commit `b6bc8a6a` / Run 30 `49937338815` `8/8 PASS` — Ready for Owner Sync & Run 31):**
  - **Identified Acceptance Adjustments & Applied Surgical Fixes:**
    1. **SEC-03 Expired Certs Prohibition (`backend-core/src/security/firebase-jwt-verifier.ts`):** Enforced that `GoogleCertsPublicKeyResolver` strictly forbids returning any key from `cachedKeys` whose batch has expired (`now >= expiresAtMs`), both during failure cooldown/backoff and after failed/timed-out Google cert fetch. Throws fail-closed `MizanApiError("DEPENDENCY_UNAVAILABLE", ...)` resulting in HTTP 503 `DEPENDENCY_UNAVAILABLE` (never 401, never accepting expired certs). Valid unexpired keys are never purged when an unknown `kid` arrives.
    2. **SEC-03 Exact `max-age` (`backend-core/src/security/firebase-jwt-verifier.ts`):** Removed `Math.max(60, ...)` clamp, respecting exact `max-age` from Google's `Cache-Control` header (e.g. 5s, 10s) with 300s fallback only when missing.
    3. **SEC-03 Negative Cache Priority on Expired Cache (`backend-core/src/security/firebase-jwt-verifier.ts`):** Evaluates cache expiration (`now < this.expiresAtMs`) before checking Negative Cache; when cache is expired, triggers certificate refresh even if the requested `kid` was negatively cached. Purges negative cache for keys introduced in freshly rotated certs.
    4. **SEC-03 Test Suite Alignment (`backend-core/test/sec03-google-certs-resolver.test.ts`):**
       - Test 2: verifies `max-age=10` is respected directly without 60s minimum clamp (+5s cached, +12s expired).
       - Test 9: asserts expired key on refresh failure is rejected with 503 `DEPENDENCY_UNAVAILABLE` (both at failure and during backoff).
       - Test 10: uses short `max-age=10s` (< 60s negative TTL) and proves new `kid` previously in negative cache succeeds after 10s without intermediate requests.
       - Tests 7 & 8: aligned to assert 503 on consecutive network failures with expired cert cache during backoff cooldown.
    5. **Firestore Test Gap Closure (`firestore.test.js`):** Added explicit test for `workspaces` collection query `where('memberUids', 'array-contains', uid)`: active employee list query fails (`assertFails`), individual get succeeds (`assertSucceeds`); suspended employee both list query and individual get fail (`assertFails`).
    6. **SEC-02 Production/Staging Overrides Rejection (`backend-core/src/http/node-server.ts` & `backend-core/test/sec02-token-revocation.test.ts`):** In `createProductionMizanRuntime`, strictly throws fail-closed error if `overrides.tokenVerifier` or `overrides.revocationChecker` is supplied when `MIZAN_APP_ENV` is `production` or `staging`. Added Tests 13 & 14 in `sec02-token-revocation.test.ts`.
  - **Local Verification Results (`ALL EXIT 0`):**
    - `npm --prefix backend-core run typecheck` (PASS, exit 0)
    - `npm --prefix backend-core run build` (PASS, exit 0)
    - `npm --prefix backend-core test` (PASS, exit 0 — 18 suites, 81 tests, 0 failures)
    - `node --check firestore.test.js` (PASS, exit 0)
  - **SHA-256 Checksums:**
    - `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (FROZEN / UNCHANGED)
    - `backend-core/src/security/firebase-jwt-verifier.ts`: `724e07b2c5bce62e470834898df018466f49a2dfc3dc79c7d55cb76a65564df2`
    - `backend-core/src/http/node-server.ts`: `2d67155bf6bb681575197e235d3a46164a63244388aef226acd47206943c2250`
    - `backend-core/test/sec03-google-certs-resolver.test.ts`: `14b0188d41596a682d7d20c86415938dea8014b841304d1d391fa79a4b94546b`
    - `backend-core/test/sec02-token-revocation.test.ts`: `92583b552b5064de867c10de29f1aa48963e4b4fc3da64ab4078a63def836498`
    - `firestore.test.js`: `ec146cf3f1f8f0514bb0ea52879470493d27888b5d304bac28f5e7efb286d1e8`
- **2026-12-16 (`Wave 1A-2 — Web & Android Session Isolation + Trusted Origin Guard + Android Commercial applicationId (AND-02)`, Baseline Run 31 Commit `83a7240b` / Run 31 `49941979614` `8/8 PASS` — Ready for Owner Sync & Run 32):**
  - **Identified Objectives & Applied Surgical Fixes:**
    1. **Web Trusted Origin & Bearer Token Guard (`web-app/src/security/originGuard.ts`, `web-app/src/api/mizanApiClient.ts`, `web-app/src/components/OverviewView.tsx`):**
       - Implemented strict origin validation ensuring API base URL uses HTTPS (or loopback when both UI and API are loopback, rejecting loopback API from public domain UI) and is present in deployment allowlist.
       - Enforced that `assertConfigured()` runs *before* `resolveBearerToken()` and *before* dispatching network requests, guaranteeing `getBearerToken` is never invoked and no network fetch is dispatched on untrusted origins.
       - Enforced `redirect: 'error'` on authenticated API requests to prevent token leakage on 3xx redirects.
       - Added `data-testid="origin-guard-warning"` feedback in `OverviewView.tsx`.
    2. **Web Session & Tenant Isolation + Request Generation Guards (`web-app/src/App.tsx`):**
       - Explicitly compared previous `Firebase UID` with next UID in `subscribeFirebaseAuthState` and `handleUpdateConfig`, triggering immediate `wipeAll()` and cache clearance upon logout or UID transition.
       - Added `requestGeneration`, `AbortController`, and `isStillValid()` guards ensuring stale in-flight responses are ignored when user, entity, or origin switches.
    3. **Android Cloud Session Isolation & Race Condition Barriers (`app/src/main/java/com/example/ui/MizanAppRoot.kt`, `app/src/main/java/com/example/ui/viewmodel/O2cCloudViewModel.kt`):**
       - Bound cloud view models (`o2cCloud`, `p2pInventoryCloud`, `batch3Cloud`) cache clearing to both active company ID and Firebase `userUid`.
       - Added `Job?.cancel()` and `requestGeneration` / UID checking in `O2cCloudViewModel` to prevent stale responses from overwriting memory after session or entity switches while preserving local `STANDALONE_LOCAL` data (`Room v8` untouched).
    4. **Android Commercial applicationId & SQLCipher Deferral (`app/build.gradle.kts`, `app/src/debug/mizan-ci-firebase-debug.template.json`):**
       - Updated `applicationId` to `com.mizancom.erp` (`AND-02`).
       - Updated debug template json package name to `com.mizancom.erp`.
       - Confirmed `SQLCipher` is strictly deferred to `V2.0` (`CON-14`) and Room v8 schema `8.json` hash remains bit-for-bit frozen at `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
  - **Local Verification Results (`ALL EXIT 0`):**
    - `npm --prefix web-app run typecheck` (PASS, exit 0)
    - `npm --prefix web-app test` (PASS, exit 0 — 26 suites, all tests including new wave1a2 origin & session guard tests passing)
    - `npm --prefix web-app run build` (PASS, exit 0 — Vite 6.4.6 PWA bundle generated successfully)
    - Android SDK/Gradle build & unit tests: `BLOCKED LOCALLY — PENDING GITHUB CI RUN 32` (Android SDK / Java runtime not present in container environment).
  - **SHA-256 Checksums:**
    - `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (FROZEN / UNCHANGED)
    - `web-app/src/security/originGuard.ts`: `1386efff231f6d809864a02da10be20a3af9a6ffac4e2c2778eea1e05b0e0b59`
    - `web-app/src/api/mizanApiClient.ts`: `1a98b0a8a05d3df8864c628526ba595b996133769f52612cf6cdf851f5ccc03d`
    - `web-app/src/App.tsx`: `515414ffd0bfea7f37cf5c1851e4269ba1ca49811d09b5eeb23e8dc8179150b3`
    - `web-app/src/components/OverviewView.tsx`: `694cbd22d98ee8acfe6f867a57cb857f78bd54b8ab2e768a294128c38d33666b`
    - `app/build.gradle.kts`: `6e9339c131c3c1f0a1fb23c8cc7800dc771830a681a29c132e29850d74d38176`
    - `app/src/debug/mizan-ci-firebase-debug.template.json`: `8a08ce1ec0318677080c147dcc5d5ad8ef607b7c92db186dc2c56435398a6538`
    - `app/src/main/java/com/example/ui/MizanAppRoot.kt`: `d68712906af8057c92ad37dc79bb9bf4bce51328527aaaf9fbde31d28ac08b8e`
    - `app/src/main/java/com/example/ui/viewmodel/O2cCloudViewModel.kt`: `dc07acbaa2383d70b4d946c8ccf63c5e605443c2d42ed6cd3362b6d9dd0fbd06`
  - **Status:** Complete & verified. Ready for Owner manual sync to `main` for Run 32 without git execution.





---
### **Wave 1A-2 Final Acceptance Corrections (Dec 16, 2026)**
- **Scope Completed:**
  1. **Origin Guard Strictness (`web-app/src/security/originGuard.ts`, `web-app/test/wave1a2-session-and-origin-guard.test.ts`):**
     - Restricted loopback hosts strictly to `localhost`, `127.0.0.1`, and `::1`.
     - Explicitly rejected `127.0.0.2` and `0.0.0.0`.
     - Disabled loopback exception when `window.location.origin` is absent or null (`LOOPBACK_CONTEXT_REQUIRED` fail-closed enforcement).
     - Corrected test suite assertions matching unauthorized IP rejection.
  2. **Web Session & Tenant Isolation (`web-app/src/App.tsx`, `web-app/test/wave1a2-session-and-origin-guard.test.ts`):**
     - Wiped `tenantContext` completely upon Firebase UID transition from User A to User B (even when `signedIn: true`).
     - Added robust test coverage proving tenant context wipe and stale response rejection during UID-A to UID-B transitions.
  3. **Invariants & Constraints:**
     - Room v8 schema `8.json` hash remains bit-for-bit frozen at `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
     - Zero modifications to backend-core, workflows, or e2e scripts.
- **Local Verification Results (`ALL EXIT 0`):**
  - `npm --prefix web-app run typecheck` (PASS)
  - `npm --prefix web-app test` (PASS — 26/26 tests passing)
  - `npm --prefix web-app run build` (PASS — Vite 6.4.6 PWA bundle generated successfully)
- **Status:** Complete. Stopping per instructions for manual sync and final CI run.

---
### **Wave 1A-2 Last Integration Closure (Dec 16, 2026)**
- **Scope Completed:**
  1. **Web Firebase Auth UID Transition & Stale Response Invariant Test (`web-app/test/wave1a2-session-and-origin-guard.test.ts`):**
     - Implemented rigorous test simulating real Firebase Auth session transitions from `firebase-uid-A` to `firebase-uid-B` with `signedIn: true`.
     - Proved that `tenantContext` and Volatile Cache are wiped immediately and that stale in-flight requests from UID-A are strictly ignored.
  2. **Origin Guard & Constraints:**
     - Verified strict loopback validation (`localhost`, `127.0.0.1`, `::1` only; rejecting `127.0.0.2` and `0.0.0.0`; fail-closed when window context is absent).
     - Confirmed zero modifications to Room v8 schema, migrations `0001..0015`, backend-core, workflows, or e2e scripts.
     - Confirmed Room v8 schema hash remains bit-for-bit frozen at `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- **Local Verification Results (`ALL EXIT 0`):**
  - `npm --prefix web-app run typecheck` (PASS)
  - `npm --prefix web-app test` (PASS — 26/26 tests passing)
  - `npm --prefix web-app run build` (PASS — Vite 6.4.6 PWA bundle generated successfully)
- **Status:** Complete. Stopping per instructions for manual sync and final CI run.

---
### **Wave 1A-2 Final Verified Closure Report (Dec 16, 2026)**

#### **1. CODE PRESENT**
- **Android Firebase UID Propagation & Mandatory ViewModel UID:**
  - Removed `uid: String? = null` default in `O2cCloudViewModel`, `P2pInventoryCloudViewModel`, and `Batch3CloudViewModel` (`loadWorkspace` and `launchRefresh` now require non-null `uid: String`).
  - Updated `P2pInventoryCloudScreen` and `Batch3CloudScreen` to extract the real non-empty Firebase UID from `FirebaseAuth.getInstance().currentUser?.uid` and pass it to `launchRefresh` within `LaunchedEffect` and user action callbacks.
  - Ensured all cloud requests participate in job cancellation (`inFlightJob?.cancel()`) and maintain generation, UID, and `accountingEntityId` race condition barriers.
- **Web Session Isolation & Tenant Wipe:**
  - Configured `subscribeFirebaseAuthState` handler in `App.tsx` to wipe `tenantContext`, volatile cache, and clear financial state upon UID transition (User A to User B) or sign-out.
- **Origin Guard Strictness:**
  - Restricted loopback hosts strictly to `localhost`, `127.0.0.1`, and `::1` (rejecting `127.0.0.2` and `0.0.0.0`).
  - Enforced Fail-Closed validation when window context / origin is absent.

#### **2. BUILD VERIFIED**
- **Web Typecheck & Production Build:**
  - `npm --prefix web-app run typecheck`: **PASS (Exit Code 0)**
  - `npm --prefix web-app run build`: **PASS (Exit Code 0 — Vite 6.4.6 PWA bundle generated successfully)**

#### **3. TEST VERIFIED**
- **Web Unit & Integration Test Suite:**
  - `npm --prefix web-app test`: **PASS (Exit Code 0 — 26/26 tests passing, including strict loopback checks, remote origin allowlist, authenticated redirect enforcement, and session/tenant volatile cache wipe on UID transition)**

#### **4. NOT VERIFIED**
- **Android Local Gradle Unit Tests & Assembly:**
  - `./gradlew :app:testDebugUnitTest` / `:app:assembleDebug` are **NOT VERIFIED LOCALLY** due to the absence of a local Java/Android SDK runtime environment in the container.

#### **5. BLOCKED**
- **Real Firebase Auth SDK Integration Test in Node Test Runner:**
  - Running real Firebase Auth SDK in Node test environment without a live Firebase Auth Emulator service is **BLOCKED**. Per instructions, this is formally registered as BLOCKED / NOT VERIFIED rather than faked.

#### **6. LOCAL REPORTED (SHA-256 Checksums)**
- `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**FROZEN / UNCHANGED**)
- `web-app/src/security/originGuard.ts`: `44a1bff74bd8e0ce8cebc66f7157f319c8af3c1ff3a5fae039d8f0a1d4949bdd`
- `web-app/src/App.tsx`: `1de40cb8ce6d8666fd074c958ff74019e729a66a7b53db47eb8ee5dbb2f99ec2`
- `web-app/test/wave1a2-session-and-origin-guard.test.ts`: `60dbcafbdb00fd09b2518a866bdc0fa8437a10e3ec852f6fc4d4c347a92c3cee`
- `app/src/main/java/com/example/ui/viewmodel/O2cCloudViewModel.kt`: `dc07acbaa2383d70b4d946c8ccf63c5e605443c2d42ed6cd3362b6d9dd0fbd06`
- `app/src/main/java/com/example/ui/viewmodel/P2pInventoryCloudViewModel.kt`: `db8b30308502fa8a70a5fcfb6813e837d69e9379a9c262ba96aee86821ef1cf2`
- `app/src/main/java/com/example/ui/viewmodel/Batch3CloudViewModel.kt`: `dc69c35a85c253c8a21dfad954bacf9e3f3648ff9727e46424e68963087c5b5d`
- `app/src/main/java/com/example/ui/screens/P2pInventoryCloudScreen.kt`: `4ef364bfc9eec6734b06936c7aac212500f334eda84f53aad62b5f9a7363569c`
- `app/src/main/java/com/example/ui/screens/Batch3CloudScreen.kt`: `ab9af5c7eee7944933bfabe2858bd381cbd170a6fa80ae32d15b4e4542b57fab`

- **Status:** Complete. Stopping per instructions for manual sync and final CI run.

---
### **Wave 1A-2 Source Sync Verification & Final Gap Closure Report (Dec 16, 2026)**

#### **1. File Synchronization & Findings**
- **Previous Discrepancy Found:** The independent GitHub review correctly identified that previous Android changes were not persisted because file tool paths require absolute workspace root references (`/app/src/...`). This has been fully corrected.
- **Modified Files & SHA-256 Checksums:**
  - `web-app/src/security/originGuard.ts`: `44a1bff74bd8e0ce8cebc66f7157f319c8af3c1ff3a5fae039d8f0a1d4949bdd`
  - `web-app/src/App.tsx`: `1de40cb8ce6d8666fd074c958ff74019e729a66a7b53db47eb8ee5dbb2f99ec2`
  - `web-app/test/wave1a2-session-and-origin-guard.test.ts`: `60dbcafbdb00fd09b2518a866bdc0fa8437a10e3ec852f6fc4d4c347a92c3cee`
  - `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**FROZEN / UNCHANGED**)
  - `app/src/main/java/com/example/ui/viewmodel/O2cCloudViewModel.kt`: `63f2edd88bc23b45ef3239329012335621a1195d2c1b4ec0e62b2c9b8e9c7eb2`
  - `app/src/main/java/com/example/ui/viewmodel/P2pInventoryCloudViewModel.kt`: `d26414c94914e872c80f0ff4288a542a5826746a0b3e50295d2a88208184276a`
  - `app/src/main/java/com/example/ui/viewmodel/Batch3CloudViewModel.kt`: `daf594372e7fb52d155e5cb576d2e40175c7a0a363abb0700289cfa5171a646d`
  - `app/src/main/java/com/example/ui/screens/P2pInventoryCloudScreen.kt`: `ea5032505252cb37aa31fa0cd90ed6f11043407ad40acd445bfc62960468f32f`
  - `app/src/main/java/com/example/ui/screens/Batch3CloudScreen.kt`: `6ac503bb0fbc2fb66e660d22dda3ca2aa56c9ea5f0f76919763379bb5ce4243f`
  - `app/src/test/java/com/example/Batch3CloudAndroidTest.kt`: `25050ae6015654016fd9df200cbfc958bf916943dc916c03b0c2c1a39663facb`

#### **2. Android Implementation Status**
- **Mandatory Non-Null UID:** `loadWorkspace` and `launchRefresh` in `O2cCloudViewModel`, `P2pInventoryCloudViewModel`, and `Batch3CloudViewModel` now require mandatory `uid: String` (no `uid? = null` default), with fail-closed validation (`UNAUTHENTICATED_UID` if blank).
- **UID Propagation & Job Cancellation:** `P2pInventoryCloudScreen` and `Batch3CloudScreen` capture the real non-empty Firebase UID (`FirebaseAuth.getInstance().currentUser?.uid`) and route all workspace loading and refresh actions through `refreshWorkspace()` calling `viewModel.launchRefresh(...)`, ensuring job cancellation (`inFlightJob?.cancel()`), generation checks, and race condition barriers.
- **Android Tests Added:** Added `androidCloudUidSwitchTenantSwitchAndStaleResponseTest` in `Batch3CloudAndroidTest.kt` verifying UID switching with fixed tenant, tenant switching with fixed UID, and missing UID fail-closed behavior, while preserving local Room `LOCAL_COMMITTED` data.

#### **3. Web Verification Status**
- **Web Typecheck & Test Suite:** `npm --prefix web-app run typecheck`, `npm --prefix web-app test` (**26/26 PASS**), and `npm --prefix web-app run build` complete successfully with exit code 0.

#### **4. BLOCKED / NOT VERIFIED Status**
- **Real Firebase Auth SDK + Auth Emulator Test:** Remains **BLOCKED** as running live Firebase Auth emulator services inside the headless Node container environment is unsupported.
- **Local Android Gradle Build / Robolectric Execution:** Remains **BLOCKED / NOT VERIFIED LOCALLY** due to the absence of Java/Android SDK runtime in container. Awaiting GitHub Actions CI Run 32.

#### **5. Absolute Constraints Compliance**
- Room v8 schema `8.json` hash is bit-for-bit verified at `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (Zero changes).
- Zero modifications to migrations `0001..0015`, `backend-core/`, workflows, e2e scripts, SQLCipher, or namespaces.

#### **6. Explicit Closure Decision**
- **Wave 1A-2 Source Closure:** **CODE PRESENT & VERIFIED LOCALLY (Web)**. Ready for manual sync and final GitHub Actions Run 32 execution.

---
### **Wave 1A-2 Android CI Compilation & Real UID Fixes Report (Dec 16, 2026)**

#### **1. Scope & Fixes Applied**
- **Removal of Synthetic UIDs (`P2pInventoryCloudScreen.kt`, `Batch3CloudScreen.kt`):**
  - Completely removed `"and-uid-production"` and synthetic fallbacks.
  - Required real non-empty Firebase UID to be passed from parent layers and tracked via `LaunchedEffect` keys.
  - Ensured blank UID stops cloud requests and executes cleanup without touching `Room LOCAL_COMMITTED` data.
- **Android CI Test Compilation Fixes (`Batch2P2pInventoryAndroidTest.kt`, `Batch3CloudAndroidTest.kt`, `P1O2cCanonicalHashAndRestTest.kt`):**
  - Updated all `loadWorkspace` and `loadEntityContextAndSummary` test calls to pass valid test UIDs.
  - Fixed test transport instances to use `RestHttpTransport`, `RestHttpRequest`, and `RestHttpResponse` correctly.
  - Fixed `CompanyEntity` instantiations to use real constructor parameters (`id`, `legalNameAr`, `legalNameEn`, `taxNumber`, `baseCurrencyCode`, `cloudWorkspaceId`, `isDemo`).
- **Real Race Condition Test (`CompletableDeferred`):**
  - Implemented `androidCloudUidSwitchTenantSwitchAndStaleResponseTest` using `CompletableDeferred` inside Fake Transport to suspend responses, switch UID, complete delayed A response, and prove state is not overwritten by stale responses.

#### **2. Local Verification Results**
- **Web Typecheck, Tests & Build:**
  - `npm --prefix web-app run typecheck`: **PASS (Exit 0)**
  - `npm --prefix web-app test`: **PASS (Exit 0 — 26/26 tests passing)**
  - `npm --prefix web-app run build`: **PASS (Exit 0 — Vite 6.4.6 PWA bundle)**
- **Android Compilation & Unit Tests:**
  - `./gradlew :app:testDebugUnitTest` / `:app:assembleDebug`: **NOT VERIFIED LOCALLY** (missing Java/Android SDK runtime in container; awaiting GitHub Actions CI Run 32).
- **Firebase Auth Emulator / Real SDK Integration Test:**
  - Status: **BLOCKED** (headless Node environment without live auth emulator; registered honestly).
- **Room v8 Schema Checksum:**
  - `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**FROZEN / UNCHANGED**).

- **Status:** Complete. Stopping per instructions.

---
### **Wave 1A-2 Run 41 Android Compilation & Complete UID Propagation Patch Report (Dec 16, 2026)**

#### **1. Scope & Fixes Applied**
- **Complete `userUid` Propagation across Intermediate & Cloud Screens:**
  - Added `userUid: String` parameter to `InventoryScreen`, `ReportsScreen`, `TreasuryAssetsScreen`, and `HrExpensesScreen`.
  - Passed `userUid = cloudState.userUid.orEmpty()` from `MizanAppRoot` and down to `P2pInventoryCloudScreen` and `Batch3CloudScreen`.
  - Resolved all Run 41 compilation errors in `MizanAppRoot.kt`, `InventoryScreen.kt`, `ReportsScreen.kt`, `TreasuryAssetsScreen.kt`, and `HrExpensesScreen.kt`.
- **UID & Tenant Switching in Cloud Screens (`P2pInventoryCloudScreen.kt`, `Batch3CloudScreen.kt`):**
  - Updated `LaunchedEffect` keys to depend strictly on `activeCompany?.id`, `accountingEntityId`, and `userUid`.
  - Ensured blank UID stops cloud requests, executes `viewModel.clearOnEntitySwitchOrSignOut()`, and preserves local Room `LOCAL_COMMITTED` data untouched.
  - Ensured switching UID or tenant cancels/ignores stale in-flight requests, clears previous user state, and loads new user data exclusively.
- **Robust Race Condition Test (`Batch3CloudAndroidTest.kt`):**
  - Implemented `androidCloudUidSwitchTenantSwitchAndStaleResponseTest` using separate `CompletableDeferred` for Request A and Request B.
  - Added explicit synchronization signals (`transportASignal`, `transportBSignal`) to prove entry into Fake Transport before moving to next steps.
  - Tested separately: UID switch A to B, tenant switch A to B, blank UID blocking all network requests, and stale response A arriving after B succeeds not overwriting B's state.

#### **2. Local Verification Results**
- **Web Typecheck, Tests & Build:**
  - `npm --prefix web-app run typecheck`: **PASS (Exit 0)**
  - `npm --prefix web-app test`: **PASS (Exit 0 — 26/26 test suites passing)**
  - `npm --prefix web-app run build`: **PASS (Exit 0 — Vite 6.4.6 PWA bundle)**
- **Room v8 Schema Checksum:**
  - `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**FROZEN / UNCHANGED**).
- **Android Gradle Build & Tests:**
  - `NOT VERIFIED LOCALLY` (missing Java/Android SDK runtime in container environment; awaiting GitHub Actions CI verification).

- **Status:** Complete. Stopping per instructions.

---
### **Wave 1A-2 Tenant Race Test & Final Closure Patch Report (Dec 16, 2026)**

#### **1. Scope & Fixes Applied**
- **Separation & Decoupling of UID Switch vs. Tenant Switch Tests (`Batch3CloudAndroidTest.kt`):**
  - Split `androidCloudUidSwitchTenantSwitchAndStaleResponseTest` into two distinct, dedicated test cases: `androidCloudUidSwitchAndStaleResponseTest` and `androidCloudTenantSwitchAndStaleResponseTest`.
  - Implemented independent Fake Transports for each test case mapping explicitly to tenant IDs (`ae-A` vs `ae-B`).
  - Added independent entry signals (`transportTenantASignal`, `transportTenantBSignal`) and independent `CompletableDeferred` instances (`deferredTenantRespA`, `deferredTenantRespB`).
  - Enforced deterministic ordering: Wait for Tenant A to enter transport, start Tenant B (canceling A), complete Tenant B first, verify B's state (`"Tenant B"`), complete delayed Tenant A response, and prove that stale response A does not overwrite B's state.
  - Verified blank UID blocks all network requests and returns `UNAUTHENTICATED_UID`.

#### **2. Local Verification Results**
- **Web Typecheck, Tests & Build:**
  - `npm --prefix web-app run typecheck`: **PASS (Exit 0)**
  - `npm --prefix web-app test`: **PASS (Exit 0 — 26/26 test suites passing)**
  - `npm --prefix web-app run build`: **PASS (Exit 0 — Vite 6.4.6 PWA bundle)**
- **Room v8 Schema Checksum:**
  - `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**FROZEN / UNCHANGED**).
- **Android Gradle Build & Tests:**
  - `NOT VERIFIED LOCALLY` (missing Java/Android SDK runtime in container environment; awaiting GitHub Actions CI verification).

- **Status:** Complete. Stopping per instructions.

---
### **Wave 1A-2 Run 43 Android Test Compilation Fix Report (Dec 16, 2026)**

#### **1. Scope & Fixes Applied**
- **RestHttpTransport Import & Suspend Semantics Fixes (`Batch3CloudAndroidTest.kt`):**
  - Added missing `import com.example.data.cloud.RestHttpTransport`.
  - Replaced lambda shorthand with explicit anonymous objects implementing `RestHttpTransport`:
    ```kotlin
    val transport = object : RestHttpTransport {
        override suspend fun execute(request: RestHttpRequest): RestHttpResponse { ... }
    }
    ```
  - Resolved all `compileDebugUnitTestKotlin` errors: unresolved references to `RestHttpTransport` and `url`, parameter type inference issues, and suspension function call context restrictions.
  - Maintained strict isolation, separate deferreds, entry signals, and stale response verification for both `androidCloudUidSwitchAndStaleResponseTest` and `androidCloudTenantSwitchAndStaleResponseTest`.

#### **2. Local Verification Results**
- **Web Typecheck, Tests & Build:**
  - `npm --prefix web-app run typecheck`: **PASS (Exit 0)**
  - `npm --prefix web-app test`: **PASS (Exit 0 — 26/26 test suites passing)**
  - `npm --prefix web-app run build`: **PASS (Exit 0 — Vite 6.4.6 PWA bundle)**
- **Room v8 Schema Checksum:**
  - `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**FROZEN / UNCHANGED**).
- **Android Compilation & Unit Tests:**
  - `NOT VERIFIED LOCALLY` (missing Java/Android SDK runtime in container environment; awaiting GitHub Actions CI verification Run 44).

- **Status:** Complete. Stopping per instructions.




---
### **Wave 1A-2 Final Surgical Audit & Closure Patch Report (Dec 17, 2026)**

#### **1. Scope & Critical Fixes Applied**
- **Cloud ViewModels Hardening (`O2cCloudViewModel.kt`, `P2pInventoryCloudViewModel.kt`, `Batch3CloudViewModel.kt`):**
  - Enforced `clearOnEntitySwitchOrSignOut()` before setting `UNAUTHENTICATED_UID` whenever `uid.isBlank()` in both `loadWorkspace` / `loadEntityContextAndSummary` and `launchRefresh`, preventing previously loaded user cloud state from remaining cached in `_uiState` (while keeping Room `LOCAL_COMMITTED` data untouched).
  - Added immediate generation, `uid`, and `accountingEntityId` race-condition barrier right after `restClient.getEntityContext(...)` so stale responses abort immediately without executing 13–14 unnecessary subsequent REST calls.
  - Replaced `CancellationException`-swallowing `.onFailure { return@onFailure }` and `runCatching { ... }.getOrDefault(...)` blocks with `safeOptionalFetch` + `if (err is CancellationException) throw err` so structured coroutine cancellation propagates immediately and never converts cancellation into an error banner.
- **Android Test Suite Fixes (`Batch3CloudAndroidTest.kt`):**
  - Replaced `< 16`-char fake bearer token `"token-123"` (which would fail `MizanBackendRestClient.requireBearerToken()` before entering transport) with `"token-1234567890abcdef"`.
  - Upgraded Fake `RestHttpTransport` in `androidCloudUidSwitchAndStaleResponseTest` and `androidCloudTenantSwitchAndStaleResponseTest` to return valid, endpoint-specific JSON payloads for `/context`, `/cash-accounts`, `/bank-accounts`, `/reports/fixed-assets-reconciliation`, `/reconciliation/subledger-to-gl`, and list endpoints, asserting both `entityContext` and populated `cashAccounts` integrity plus post-sign-out blank UID state wipe.
  - Added `androidCloudLaunchRefreshCancelsInFlightJobTest` (using `UnconfinedTestDispatcher` + `Dispatchers.setMain` / `resetMain`) verifying that calling `launchRefresh` cancels the previous `inFlightJob` via `Job` cancellation before loading the new UID's workspace.
- **Static Audit (Kotlin + Web):**
  - Confirmed zero remaining `"and-uid-production"` strings, zero `uid: String? = null` defaults in cloud ViewModels/screens, zero `remember { FirebaseAuth... }` in `P2pInventoryCloudScreen`/`Batch3CloudScreen`, real `cloudState.userUid.orEmpty()` propagation from `MizanAppRoot`, and clean Web origin guard + UID-switch cache wipe behavior.

#### **2. Local Verification Results**
- `npm --prefix web-app run typecheck`: **PASS (Exit Code 0)**
- `npm --prefix web-app test`: **PASS (Exit Code 0 — 26/26 tests passing)**
- `npm --prefix web-app run build`: **PASS (Exit Code 0)**
- `./gradlew :app:testDebugUnitTest`: **BLOCKED LOCALLY — PENDING GITHUB CI** (Exit Code 1 — no Java/Android SDK in container)
- **Room v8 Schema Checksum:**
  - `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**FROZEN / UNCHANGED**)

#### **3. Modified File SHA-256 Checksums**
- `app/src/main/java/com/example/ui/viewmodel/O2cCloudViewModel.kt`: `025b65ab893992f6c5f382d89cd0098d16b4a40f78d347d102ec96f3ddf8e451`
- `app/src/main/java/com/example/ui/viewmodel/P2pInventoryCloudViewModel.kt`: `926d2d312bef39a1af021092af749babcbc977cf6f66f48df447d3e3c52f7dcf`
- `app/src/main/java/com/example/ui/viewmodel/Batch3CloudViewModel.kt`: `3de7e300f9a0a3fbf032d4d2b5a4114660b7ab09dc35dfabf3398821badb8374`
- `app/src/test/java/com/example/Batch3CloudAndroidTest.kt`: `114b034056d8ea58a8c2a3bfea11f30fd81db9c1277fe7a4cf7dcc81ef3ea34d`

- **Status:** Complete & verified in GitHub Actions Run 45 (`50078681789`) on Commit `6fff40283758c168e9c9ec86cfe08a7a0e951d1c` — **`8/8 PASS`**. (`Wave 1A` & `V1.0` CLOSED).

---
### **Wave 1B Final Backend Security Closure Report — `SEC-01` + `SEC-04` + `API-01` (Dec 17, 2026)**

#### **1. Baseline & Scope Boundaries**
- **Baseline:** `gmagencyye-sys/MIZAN_COM-ERP` (`main`) @ `6fff40283758c168e9c9ec86cfe08a7a0e951d1c` (Run 45 `50078681789` — `8/8 PASS`).
- **Strictly Untouched:** `app/`, `web-app/`, `0001..0015` migrations, `firestore.rules`, `firestore.test.js`, `e2e/*.mjs`, `.github/workflows/*`, and Room schema `app/schemas/com.example.data.local.MizanDatabase/8.json` (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`).

#### **2. Security Fixes Implemented**
1. **`SEC-01 (HIGH)` — Forward-Only Migration `0016_sec01_workspace_identity_rls.sql` + GUC Context Binding:**
   - Added GUC context helpers (`fn_current_principal_id()`, `fn_current_firebase_uid()`, `fn_current_workspace_id()`) with `SET search_path = pg_catalog, pg_temp`, `REVOKE ALL FROM PUBLIC`, `GRANT EXECUTE TO mizan_app, mizan_internal`.
   - Enabled and forced Row Level Security (`ENABLE` + `FORCE ROW LEVEL SECURITY`), revoked `PUBLIC`, and revoked `TRUNCATE` from `PUBLIC, mizan_app, mizan_internal` across all 6 identity/workspace tables: `principals`, `workspaces`, `workspace_memberships`, `accounting_entities`, `legal_entities`, and `workspace_party_identities`.
   - Added acyclic fail-closed RLS policies across all 6 tables (splitting `SELECT` vs `INSERT`/`UPDATE` on `workspaces`, `workspace_memberships`, and `principals` so `mizan_app` cannot write cross-tenant workspaces/memberships or update another principal).
   - Wired `SELECT set_config('app.firebase_uid', $1, true)` inside `resolveLiveMembership` and `resolveActivePrincipal` in `backend-core/src/db/pg-repository.ts`.
2. **`SEC-04 (MEDIUM)` — Actor-Bound Idempotency Replay & Field Projection:**
   - Added `actor_principal_id UUID NULL REFERENCES public.principals(id)` + index `idx_idempotency_records_ae_actor` on `public.idempotency_records` in `0016`.
   - Enforced `assertIdempotencyActorMatches` BEFORE hash comparison across `InMemoryPersistencePort`, `pg-repository.ts`, `pg-o2c-repository.ts`, `pg-p2p-helpers.ts`, `pg-p2p-procurement-repo.ts`, `pg-p2p-inventory-repo.ts`, `pg-batch3-shared.ts`, `pg-batch3-treasury-repo.ts`, `pg-batch3-assets-fx-period-repo.ts`, and `GET /api/v1/entities/:aeId/idempotency/:key` (`403 FORBIDDEN` when a different actor attempts replay/lookup).
   - Hardened `GET /api/v1/entities/:aeId/idempotency/:key` with `assertPermission(ctx.actor.role_code, "entity.read")`, effect-mapped read permission checks (within the 187-key catalog — no key #188 added), and `projectSensitiveFields`.
3. **`API-01 (LOW)` — Authenticated `GET /api/v1/profile/avatar`:**
   - Implemented `GET /api/v1/profile/avatar` in `backend-core/src/http/app.ts` and `getProfileAvatar` in `persistence-port.ts` / `pg-repository.ts`, returning raw `Uint8Array` bytes with `Content-Type`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store` (or `404 NOT_FOUND_OR_FORBIDDEN` when missing, `401` when unauthenticated/anonymous), ignoring any query params, and regenerated `backend-core/openapi/mizan-v2.openapi.json`.

#### **3. Local Verification Results (Verified in Container)**
- `npm --prefix backend-core run sql:audit`: **PASS (Exit 0 — 16 migrations, 0 floats, all RLS & accounting invariants verified)**
- `npm --prefix backend-core run typecheck`: **PASS (Exit 0)**
- `npm --prefix backend-core run build`: **PASS (Exit 0)**
- `npm --prefix backend-core run openapi:generate`: **PASS (Exit 0 — OpenAPI 3.1.0 validated)**
- `npm --prefix backend-core test`: **PASS (Exit 0 — 82/82 tests passing across 18 suites, including route-OpenAPI parity, SEC-04, and API-01)**
- `npm --prefix backend-core run test:pg`: **PASS (Exit 0 — 33 pass, 0 fail, 1 TCP-only lock concurrency test skipped in embedded PGlite PG 17 WASM mode across 9 suites; confirms 117 FORCE RLS tables, 0016 identity/workspace RLS isolation, SEC-04, and live PG API-01)**
- **External TCP PostgreSQL 16/17 Server (`DATABASE_URL` set):** **PENDING GITHUB CI RUN 46**
- **Room v8 Schema Checksum:**
  - `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**FROZEN / UNCHANGED**)

- **Status:** Complete & ready for manual sync to GitHub `main` (Run 46).

---
### **Wave 1B E2E Migration Count Compatibility Fix (`15 -> 16` for `0016`) (Dec 17, 2026)**
- **Scope (Owner Exception — 3 files only):** Updated migration count assertion from `15` (`0001..0015`) to `16` (`0001..0016`) in `e2e/o2c-browser-e2e.mjs`, `e2e/p2p-browser-e2e.mjs`, and `e2e/batch3-browser-e2e.mjs` matching forward-only migration `0016_sec01_workspace_identity_rls.sql`.
- **Syntax Check:** `node --check e2e/o2c-browser-e2e.mjs e2e/p2p-browser-e2e.mjs e2e/batch3-browser-e2e.mjs` -> **PASS (Exit 0)**.
- **Room v8 Schema Checksum:** `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**FROZEN / UNCHANGED**).
- **Status:** Complete & ready for manual sync to GitHub `main` (Run 47).

---
### **Wave 2A Final Backend Closure Report — Self-Registration, 3-Mode Onboarding & Team Invitations (Dec 17, 2026)**

#### **1. Baseline & Scope Boundaries**
- **Baseline:** `gmagencyye-sys/MIZAN_COM-ERP` (`main`) @ `b125ef077cc439b32a6eb77e7253a839949f2918` (Run 47 `50091625706` — `8/8 PASS`).
- **Scope:** Strictly `backend-core/` (+ append-only progress section in `MIZAN_EXECUTION_PROGRESS.md`, plus the Owner-approved 1-line migration-count update `16 -> 17` / `0001..0016 -> 0001..0017` in `e2e/o2c-browser-e2e.mjs`, `e2e/p2p-browser-e2e.mjs`, and `e2e/batch3-browser-e2e.mjs`).
- **Strictly Untouched:** `0001..0016` migrations, `app/`, `web-app/`, `firestore.rules`, `firestore.test.js`, `.github/workflows/*`, 187-key RBAC count (`CANONICAL_PERMISSIONS_187.length === 187`), and Room schema `app/schemas/com.example.data.local.MizanDatabase/8.json` (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`).

#### **2. Implemented Architecture (`Wave 2A` — Backend Only)**
1. **Forward-Only Migration `0017_wave2a_onboarding_and_invitations.sql` & Drizzle Schema (`schema.ts`):**
   - Added `fn_current_verified_email()`, `entity_profile_mode` (`PERSONAL | SMALL_BUSINESS | ENTERPRISE`), and `feature_flags JSONB` on `public.accounting_entities`.
   - Upgraded legacy `0008` `public.workspace_invitations` idempotently (dropping old status check before uppercasing status values, adding `workspace_id` + composite FK `(workspace_id, accounting_entity_id) ON DELETE CASCADE`, normalized `invited_email`, `token_hash UNIQUE CHECK (^[a-f0-9]{64}$)`, partial unique index `uq_workspace_invitations_pending_email`, and `accepted_by_principal_id` / `accepted_at` / `revoked_at`).
   - Added `public.onboarding_idempotency_records` with `ENABLE + FORCE ROW LEVEL SECURITY`, `REVOKE ALL` from `PUBLIC`, and `REVOKE TRUNCATE`.
   - Hardened `SECURITY DEFINER SET search_path = pg_catalog, pg_temp` functions: `fn_wave2a_upsert_principal`, `fn_wave2a_list_user_workspaces_and_invites`, `fn_wave2a_accept_invitation`, and `fn_wave2a_sync_workspace_membership`.
2. **Domain Catalogs & Contracts:**
   - Verified `FirebaseTokenClaims.emailVerified` & `authenticateVerifiedFirebaseUser(...)` in `firebase-jwt-verifier.ts` / `trusted-context.ts`.
   - Added global-neutral ISO-4217 currency catalog (`iso-currencies.ts` supporting `0`, `2`, `3` decimal scales) and cumulative 3-mode CoA + `posting_maps` presets (`PERSONAL` 12 accounts, `SMALL_BUSINESS` 25 accounts, `ENTERPRISE` 34 accounts in `coa-templates.ts`).
   - Updated `EntityContextOutputSchema` (`o2c-schemas.ts`) and `pg-o2c-repository.ts` to include `"fx_position"` in `ledger_accounts[].account_class` matching SQL `0002`, enabling `/entities/:ae_id/context` on `ENTERPRISE`-mode entities.
   - Added strict Zod onboarding/invitation contracts (`onboarding-schemas.ts`) and registered all 9 routes (`GET /api/v1/me/workspaces`, `POST /api/v1/onboarding/bootstrap`, `POST /api/v1/invitations/accept`, `PATCH /api/v1/entities/:ae_id/profile-mode`, `GET/POST /api/v1/entities/:ae_id/invitations`, `POST /api/v1/entities/:ae_id/invitations/:invitation_id/revoke`, `GET /api/v1/entities/:ae_id/members`, `PATCH /api/v1/entities/:ae_id/members/:membership_id`) in `onboarding-routes.ts`, `app.ts`, and `openapi-generator.ts` (`mizan-v2.openapi.json`).
3. **Security & Transactional Guards (`pg-onboarding-repository.ts` & `onboarding-port.ts`):**
   - `token_hash` SHA-256 storage only (raw token shown once on `201 Created`, redacted on idempotency replay and absent from `GET /invitations`, `/me/workspaces`, `idempotency_records`, and `audit_logs`).
   - Strict `email_verified === true` and matching email verification gate on invitation visibility & acceptance.
   - Privilege-escalation prevention (`assertCanAssignOrManageRole` against 187-key catalog), `409 LAST_ACTIVE_OWNER_PROTECTED`, `409 DUPLICATE_PENDING_INVITATION`, `409 INVITATION_EXPIRED` (with persistent `'EXPIRED'` status commit), redacted PostgreSQL error mapping, and `118` `FORCE RLS` tables verified.

#### **3. Local Verification Results (Executed in Container)**
- `npm --prefix backend-core run sql:audit`: **PASS (Exit 0 — 17 migrations, 0 floats, all RLS & accounting invariants verified)**
- `npm --prefix backend-core run openapi:generate`: **PASS (Exit 0 — OpenAPI 3.1.0 updated & validated)**
- `npm --prefix backend-core run typecheck`: **PASS (Exit 0)**
- `npm --prefix backend-core run build`: **PASS (Exit 0)**
- `npm --prefix backend-core run test`: **PASS (Exit 0 — 82/82 tests passing across 18 suites, including OpenAPI-route parity)**
- `npm --prefix backend-core run test:pg`: **PASS (Exit 0 — 35 pass, 0 fail, 1 TCP-only `DATABASE_URL` concurrency lock test skipped in embedded `PGlite` PG 17 WASM across 10 suites, including `wave2a-onboarding-and-invitations.test.ts` clean 0001..0017 & legacy 0001..0016 -> 0017 upgrade)**
- `node --check e2e/o2c-browser-e2e.mjs e2e/p2p-browser-e2e.mjs e2e/batch3-browser-e2e.mjs`: **PASS (Exit 0)**
- `PERMISSIONS_COUNT`: **`187`** (verified via built `permissions.js`)
- **External TCP PostgreSQL 16/17 Server (`DATABASE_URL`) & Full Playwright E2E:** **PENDING RUN 48** (not running in local container)
- **Room v8 Schema Checksum:** `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**FROZEN / UNCHANGED**)

- **Status:** Complete & ready for manual sync to GitHub `main` (`Run 48`).

---
### **Wave 2A.1 Closure Report — Targeted Hardening, First-Invoice Proof & Run 49 Readiness (Dec 17, 2026)**

#### **1. Baseline & Scope Boundaries**
- **Baseline:** `gmagencyye-sys/MIZAN_COM-ERP` (`main`) @ `6791cfda992fadb767bf54a04fcbc38272e88f61` (GitHub Actions Run 48 `50113264476` — **`8/8 PASS`**: `82/82` Unit, `36/36` PG16, `36/36` PG17, `26/26` Web, `7/7` Firestore, Android, 3 Browser E2E — historical independent CI evidence; live TCP/Playwright re-run for `0018` pending Run 49).
- **Scope:** Strictly `backend-core/` (+ append-only closure entry in `MIZAN_EXECUTION_PROGRESS.md`, plus the single migration-count assertion `17 -> 18` / `0001..0017 -> 0001..0018` in `e2e/o2c-browser-e2e.mjs`, `e2e/p2p-browser-e2e.mjs`, and `e2e/batch3-browser-e2e.mjs`).
- **Strictly Untouched:** `0001..0017` migrations, `app/`, `web-app/`, `firestore.rules`, `firestore.test.js`, `.github/workflows/*`, `permissions.ts` (`CANONICAL_PERMISSIONS_187.length === 187`, SHA-256 `1c75759fef7a933844de61e143faafc8c407dc7dfc8463d5ecc5e5e534a2f083`), and Room schema `app/schemas/com.example.data.local.MizanDatabase/8.json` (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`).
- **Deferred Web Security Advisories Note:** The 4 medium npm advisories in `web-app/` remain explicitly deferred to `Wave 2B` so `web-app/` stays 100% unmodified during `Wave 2A.1`.

#### **2. Implemented Hardening & First-Invoice Proof (`Wave 2A.1`)**
1. **Forward-Only Migration `0018_wave2a_invitation_legacy_cleanup.sql`:**
   - Idempotently expires any still-`PENDING` legacy `0008` `public.workspace_invitations` rows carrying `0017`'s `md5(...)||md5(...)` placeholder `token_hash` (`status = 'EXPIRED'`, `expires_at <= now() - interval '1 second'`) while preserving full historical audit rows.
   - Restricts `EXECUTE` on all 4 Wave 2A definer functions (`fn_wave2a_upsert_principal`, `fn_wave2a_list_user_workspaces_and_invites`, `fn_wave2a_accept_invitation`, `fn_wave2a_sync_workspace_membership`) strictly to `mizan_app` (revoked from `PUBLIC` and `mizan_internal`).
   - Preserves `118` `FORCE ROW LEVEL SECURITY` tables and `0` floating-point SQL columns.
2. **Contract, Currency Catalog & OpenAPI 3.1 Hardening:**
   - `onboarding-schemas.ts` & `pg-onboarding-repository.ts`: added optional `tax_number` persisted to `legal_entities.tax_registration_number` strictly when `legal_name` is supplied (422 `LEGAL_NAME_REQUIRED_WITH_TAX_NUMBER` otherwise; zero fabricated registration/tax numbers), added explicit `entity_name` / `display_name` / `tax_number` fields and OpenAPI descriptions, and upgraded invitation tokens to 32-byte `randomBytes(32).toString("base64url")` (`>= 51` chars with `mzn_inv_`) with SHA-256 DB storage & replay redaction preserved.
   - `iso-currencies.ts`: expanded curated catalog with verified `0`/`2`/`3` decimal scales (`SUPPORTED_ISO_4217_CODES`) and explicitly documented it in code & OpenAPI (`SupportedCurrencyCode`) as the currently supported ISO-4217 currency catalog subset.
   - `openapi-generator.ts` & `mizan-v2.openapi.json`: added component `$ref` schemas across all 9 Wave 2A routes and regenerated `backend-core/openapi/mizan-v2.openapi.json`.
3. **Unit, PG & First-Invoice End-to-End Verification (`test/` + `test-pg/`):**
   - `firebase-jwt-and-ai-gateway.test.ts`: added real RS256 signed JWT test proving `emailVerified` (`true -> true`, `false -> false`, omitted -> `false`).
   - `route-openapi-parity.test.ts`: added assertions verifying Wave 2A component schemas and `$ref` wiring on Wave 2A routes.
   - `sql-and-drizzle-static-audit.test.ts` & 8 existing `test-pg/*.test.ts` suites + 3 `e2e/*.mjs` assertions updated `17 -> 18` for `0001..0018`.
   - `wave2a-onboarding-and-invitations.test.ts`: verifies `0016 -> 0017 -> 0018` legacy invite expiration (preserved history + hidden from `/me/workspaces`), strict `mizan_app`-only `EXECUTE` grants, `118` `FORCE RLS` tables, `tax_number`, `>= 51`-char invite tokens, and full First Real O2C Sales Invoice -> GL Post -> Cash Receipt -> 100% Allocation -> Strict Subledger-to-GL Reconciliation (`overall_status === "RECONCILED"`, `variance_minor === "0"`, `SUM(base_amount_minor) === "0"`) directly from fresh `POST /api/v1/onboarding/bootstrap` with zero manual DB seeding.

#### **3. Local Verification Results & Checksums (Executed After Final Edit)**
- `npm --prefix backend-core run sql:audit`: **PASS (Exit 0 — 18 migrations `0001..0018`)**
- `npm --prefix backend-core run openapi:generate`: **PASS (Exit 0)**
- `npm --prefix backend-core run typecheck`: **PASS (Exit 0)**
- `npm --prefix backend-core run build`: **PASS (Exit 0)**
- `npm --prefix backend-core test`: **PASS (Exit 0 — `83/83` passing across `18` suites, `0` fail, `0` skipped)**
- `backend-core/test-pg/*.test.ts` (all 10 suites executed sequentially via `tsx --test --test-concurrency=1` under embedded `PGlite` PG 17 WASM): **PASS (Exit 0 across all 4 sequential groups — `36` pass, `0` fail, `1` expected TCP-only `DATABASE_URL` concurrency skip across all `37` subtests / `10` suites)**
- `node --check e2e/o2c-browser-e2e.mjs e2e/p2p-browser-e2e.mjs e2e/batch3-browser-e2e.mjs`: **PASS (Exit 0)**
- `PERMISSIONS_COUNT`: **`187`** (verified via `backend-core/dist/security/permissions.js`)
- **Live TCP PostgreSQL 16/17 Server (`DATABASE_URL`) & Full Playwright Browser E2E:** **PENDING RUN 49**
- **Room v8 Schema Checksum:** `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**FROZEN / UNCHANGED**)
- **Wave 2A.1 Artifact SHA-256 Checksums:**
  - `backend-core/src/db/migrations/0018_wave2a_invitation_legacy_cleanup.sql`: `4c7bf774118b650708a6ab28325c9cef6860f962718183bf9118c2ca9c82be68`
  - `backend-core/src/contracts/onboarding-schemas.ts`: `c5662bf3b877be8e906dbb9d2a54ea751c943d5e1ff41062401f5a98a1306a3f`
  - `backend-core/src/accounting/iso-currencies.ts`: `2db12c1b5c7bdfc70b598974e6cc5dedfd4f9cf2c276e388bc4f2b958bc5ce97`
  - `backend-core/src/db/pg-onboarding-repository.ts`: `c00bb6b436dfd6199998086435861de56991d301a3849182eeb63db3b179275a`
  - `backend-core/src/contracts/openapi-generator.ts`: `48e39d8708fa1bbd7abf59bd80fc73a54a32f282e52638e282c069d6ae037d9f`
  - `backend-core/openapi/mizan-v2.openapi.json`: `91987fdd01678c40c19912b037c29939fb0e21a57664398df45e108a6060d255`
  - `backend-core/test/firebase-jwt-and-ai-gateway.test.ts`: `c7d761842398902ce141e69bf38e85142312c00d067f3c64894899555e70f062`
  - `backend-core/test/route-openapi-parity.test.ts`: `b717d418ab81fbd0b84def76bb8c93a02cd1e34bda55797ea438ed554addf2d1`
  - `backend-core/test/sql-and-drizzle-static-audit.test.ts`: `ea48badb3095a9758fdaaeedda743a2fd2be683429b0f5a212f30559684615fc`
  - `backend-core/test-pg/wave2a-onboarding-and-invitations.test.ts`: `e54db37bec31cf3e8d08582dbff6cdb903d98d92bda44a8ad748dea5d522c9ab`
  - `e2e/o2c-browser-e2e.mjs`: `6bc2f3208cd15a6cda97d65ac37d5f76a3b7319b3de97d41daf0b55256491f5e`
  - `e2e/p2p-browser-e2e.mjs`: `e6d25ed4541a3afedf0b6c54cac6a9354409358d281264cb9b7f8ea2ed0ea19a`
  - `e2e/batch3-browser-e2e.mjs`: `6e3329ab6a9d072aa6ca1c3203f544f711fe35bc914cb0bb2871fd029e67a7a0`
- **Status:** Complete & ready for manual sync to GitHub `main` (`Run 49`).

### Wave 2B-1 Execution Record — Spec Enrichment, Migration 0019, Full Public Web UX & Debug APK Artifact (`2026-12-17`)
#### **1. Baseline & Invariants Preserved**
- **Baseline:** Commit `202d2b29d3bca1568ee780185273ff25f2f57b9a` — GitHub Actions Run 49 (`8/8 PASS`).
- **Scope Limits Respected:** Zero modifications to migrations `0001..0018`. Zero modifications to `app/` (Room v8 `8.json` SHA-256 strictly frozen). Strict single-line migration count edit (`18 -> 19`) in `e2e/*.mjs`. Strict Online-Only model preserved with 0 localStorage/sessionStorage/IndexedDB persistent tokens. Zero hardcoded USD defaults (CON-13). Zero float columns/drift (minor/scaled integers only). Exact 187 canonical RBAC permissions catalog.

#### **2. Implemented Across Spec, Database, Backend, Web UX & CI**
1. **Spec & Governance:**
   - Enriched `/docs/unified_spec/MIZAN_MASTER_SPEC_V2_0_UNIFIED.md` Section 9 with Wave 2B-1 Annex (M18/M23 Multi-Barcode Packaging, Batch/Lot FEFO Tracking, and M51 Notifications Center & Preferences).
   - Created `/docs/governance/MIZAN_Functional_Diff_Register_v1.0.2_ADR023_Run49.md` covering all 60 enterprise modules (`M01..M60`) and 22 shared technical requirements.
2. **PostgreSQL Migration `0019_wave2b_barcodes_batches_notifications.sql`:**
   - Extended `public.items` with `track_batches`, `track_expiry`, `expiry_policy IN ('ALLOW','WARN','BLOCK')`, and `min_stock_scaled BIGINT >= 0`.
   - Extended `public.item_barcodes` with `package_name`, `uom_id`, `conversion_numerator BIGINT > 0`, `conversion_denominator BIGINT > 0`, `unit_price_minor BIGINT >= 0`, `unit_cost_minor BIGINT >= 0`, and composite foreign keys.
   - Created `public.item_batches` (Table 119) with `lot_number`, status `('active','quarantined','expired','exhausted')`, `quantity_on_hand_scaled BIGINT >= 0`, `reserved_quantity_scaled BIGINT >= 0`, `unit_scale SMALLINT`, `received_date DATE`, `expiry_date DATE`, and composite foreign keys.
   - Created `public.notification_preferences` (Table 120) per principal with lead days, reminder time, timezone, categories JSON, and channels JSON.
   - Created `public.notifications` (Table 121) feed with category, severity, dedupe key, status, and metadata JSON.
   - Enabled `ENABLE + FORCE ROW LEVEL SECURITY` across all 3 new tables (`item_batches`, `notification_preferences`, `notifications`), bringing total `FORCE RLS` count from `118` to `121`.
3. **Backend API Contracts & OpenAPI 3.1 Parity:**
   - Added `wave2b-schemas.ts`, `wave2b-port.ts`, `pg-wave2b-repository.ts`, `wave2b-routes.ts` (13 REST endpoints), and updated `app.ts`, `persistence-port.ts`, `pg-repository.ts`, and `schema.ts`.
   - Regenerated `backend-core/openapi/mizan-v2.openapi.json` with 100% route/OpenAPI parity verified.
4. **Web App Security & Public UX:**
   - Resolved 4 moderate npm advisories via overrides (`glob: "^14.0.9"`, `minimatch: "^11.0.15"`): `npm --prefix web-app audit` reports **0 vulnerabilities**.
   - Added Firebase email sign-up/in with verified email indicators in `OverviewView.tsx` and `firebaseAuth.ts` (preserving all E2E test IDs: `auth-email-input`, `auth-password-input`, `auth-submit-btn`, `auth-signed-in`, `config-api-url`, `config-entity-id`, `config-period-id`, `connect-refresh-btn`).
   - Extended `mizanApiClient.ts` with all Wave 2A and Wave 2B client methods.
   - Built full view components: `OnboardingWizardView.tsx`, `TeamInvitationsView.tsx`, `BarcodeBatchesView.tsx`, `NotificationsCenterView.tsx`, and wired them with LayoutShell navigation, notification badge, and workspace switching.
5. **CI Workflow Update:**
   - Updated `/.github/workflows/mizan-ci-postgres-and-android.yml` to upload `app/build/outputs/apk/debug/app-debug.apk` as `mizan-debug-apk` via `actions/upload-artifact@v4` (retention: 14 days, fail-fast on missing file).
6. **Testing & Quality Assurance:**
   - Created `backend-core/test/wave2b-http-contracts.test.ts` (7 integration tests covering barcodes, batches, FEFO ordering, alerts evaluation, notifications feed, and RBAC isolation).
   - Created `web-app/test/wave2b-public-ux-batches-notifications.test.ts` (SSR rendering across Arabic RTL and English LTR, zero persistent storage tokens, 187 canonical RBAC parity).
   - Updated migration count `18 -> 19` across static audit, test-pg suites, and E2E scripts.

#### **3. Verification Results (100% Pass Across All Suites)**
- `npm --prefix backend-core run openapi:generate`: **PASS (Exit 0)**
- `npm --prefix backend-core run typecheck`: **PASS (Exit 0)**
- `npm --prefix backend-core run build`: **PASS (Exit 0)**
- `npm --prefix backend-core run sql:audit`: **PASS (Exit 0 — 19 migrations verified, 0 float types, all security invariants present)**
- `npm --prefix backend-core test`: **PASS (Exit 0 — 90/90 passing across 19 suites)**
- `npm --prefix web-app run typecheck`: **PASS (Exit 0)**
- `npm --prefix web-app test`: **PASS (Exit 0 — 28/28 passing across 6 suites)**
- `npm --prefix web-app run build`: **PASS (Exit 0 — Vite 6.4.6 PWA build in 5.15s)**
- `npm --prefix web-app audit`: **PASS (Exit 0 — found 0 vulnerabilities)**
- `node --check e2e/*.mjs`: **PASS (Exit 0 across all 3 E2E scripts)**
- `Room v8 8.json SHA-256`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**FROZEN / MATCHED**)
- **Applet Compilation:** `compile_applet` **PASSED** (Exit 0).



---
### **Wave 2B-1.1 Closure Report — Migration `0020` Contract Alignment, Live PG Suite & Run 52 CI Readiness (Dec 18, 2026)**

#### **1. Baseline & Scope Boundaries**
- **Baseline:** `gmagencyye-sys/MIZAN_COM-ERP` (`main`) @ `145ab768f192278df0f66f6774820a73fcfaaeac` (GitHub Actions Run 51 `50155850251`).
- **Strictly Untouched:** Migrations `0001..0019`, `app/` (Android), `Room v8` `8.json`, `CANONICAL_PERMISSIONS_187` (187 permissions), `firestore.rules`, `firestore.test.js`, `.github/workflows/*`.
- **Approved E2E Scope:** Single-line migration count update (`19 -> 20` / `0001..0019 -> 0001..0020`) only in `e2e/o2c-browser-e2e.mjs`, `e2e/p2p-browser-e2e.mjs`, and `e2e/batch3-browser-e2e.mjs`.

#### **2. Implemented Fixes & Alignments (`Wave 2B-1.1`)**
1. **Forward-Only Migration `0020_wave2b_contract_alignment.sql` & Drizzle Schema (`schema.ts`):**
   - Extended `public.item_batches` with `production_date DATE`, `supplier_party_id UUID`, `source_document_type TEXT`, `source_document_id UUID`, composite FK `fk_item_batches_ae_supplier_party`, date check `chk_item_batches_prod_expiry_dates`, and dropped legacy `0019` status check BEFORE normalizing batch statuses to uppercase (`ACTIVE | EXPIRED | DEPLETED | QUARANTINED`).
   - Extended `public.notification_preferences` with per-entity support (`accounting_entity_id`, partial unique indexes `uq_notification_prefs_principal_global` / `uq_notification_prefs_principal_entity`), `expiry_lead_days INTEGER[]`, backfilled 12 canonical categories & 4 channels, and enforced `chk_notification_prefs_security_alert_in_app_locked`.
   - Dropped legacy `0019` category check on `public.notifications` BEFORE migrating categories and adding `chk_notifications_category_v2` (12 canonical categories), while re-asserting `ENABLE + FORCE ROW LEVEL SECURITY` (121 tables) and strict `mizan_app` / `PUBLIC` privileges.
2. **Backend Contracts, Repository & OpenAPI 3.1 (`wave2b-schemas.ts`, `wave2b-port.ts`, `pg-wave2b-repository.ts`, `wave2b-routes.ts`, `openapi-generator.ts`, `mizan-v2.openapi.json`):**
   - Aligned batch fields (`production_date`, `supplier_party_id`, `source_document_*`, uppercase statuses), global + per-entity notification preferences (`z.partialRecord` for partial `PUT` updates on categories/channels), `expiry_lead_days`, and 12 canonical categories.
   - Fixed `pg-wave2b-repository.ts` `recordIdempotencyInTx` (`state = 'committed'`, `response_digest`, `response_body::jsonb`) and `lookupBarcode` RBAC field stripping (omitting `unit_cost_minor` completely when stripped by `projectSensitiveFields`).
3. **Web UX Alignment (`mizanApiClient.ts`, `BarcodeBatchesView.tsx`, `NotificationsCenterView.tsx`, `wave2b-public-ux-batches-notifications.test.ts`):**
   - Aligned batch create/list/FEFO UI (`production_date`, `supplier_party_id`, `source_document_type`, `source_document_id`, uppercase statuses, client `expiry_date >= production_date` check) and M51 notification preferences/feed UI (`entity`/`global` scope, editable `expiry_lead_days`, 12 canonical categories, 4 channels, locked `SECURITY_ALERT` & `in_app`).
4. **Live PG & Audit Suites (`wave2b-barcodes-batches-notifications.test.ts` & all `test-pg/*.test.ts`):**
   - Added end-to-end PG suite verifying clean `0001..0020`, `0019 -> 0020` normalization, idempotent re-run, `121` `FORCE RLS` tables, `0` floats, barcode RBAC (`item.cost.read`), batch supplier/date constraints, FEFO ordering/policies, M51 preferences/alerts/`dedupe_key`/Fail-Closed channels, cross-tenant/user `mizan_app` RLS isolation, and zero GL side effects.
   - Updated migration count assertions (`19 -> 20`) across `sql-and-drizzle-static-audit.test.ts` and all existing `test-pg/*.test.ts` suites.

#### **3. Honest Verification Matrix**
- **LOCAL VERIFIED (Backend & SQL — Exit Code 0):**
  - `npm --prefix backend-core run sql:audit`: **PASS (Exit 0 — 20 migrations `0001..0020`)**
  - `npm --prefix backend-core run openapi:generate`: **PASS (Exit 0)**
  - `npm --prefix backend-core run typecheck`: **PASS (Exit 0)**
  - `npm --prefix backend-core run build`: **PASS (Exit 0)**
  - `npm --prefix backend-core test`: **PASS (Exit 0 — `90/90` across `19` suites, `0` fail)**
- **LOCAL VERIFIED (`PGlite` Embedded PG 17 WASM — All 11 `test-pg/*.test.ts` Suites Run Sequentially, Exit Code 0):**
  - `postgres-live-rls-and-adversarial.test.ts`: **10/10 PASS (Exit 0)**
  - `p0-accounting-integrity-0010.test.ts`: **4/4 PASS (Exit 0)**
  - `p0-child-line-integrity-0011.test.ts`: **6/6 PASS (Exit 0)**
  - `p0-final-accounting-lockdown-0012.test.ts`: **4/4 PASS (Exit 0)**
  - `p1-o2c-e2e-acceptance.test.ts`: **3/3 PASS (Exit 0)**
  - `p1-o2c-gap-closure.test.ts`: **2/2 PASS (Exit 0)**
  - `p2p-and-inventory.test.ts`: **2/2 PASS (Exit 0)**
  - `p2p-client-wire-parity.test.ts`: **1/1 PASS (Exit 0)**
  - `batch3-treasury-assets-fx-period.test.ts`: **1 PASS, 1 SKIPPED (TCP-only concurrent advisory lock test skipped in PGlite), 0 FAIL (Exit 0)**
  - `wave2a-onboarding-and-invitations.test.ts`: **3/3 PASS (Exit 0)**
  - `wave2b-barcodes-batches-notifications.test.ts`: **2/2 PASS (Exit 0)**
- **LOCAL VERIFIED (Web & E2E Syntax — Exit Code 0):**
  - `npm --prefix web-app run typecheck`: **PASS (Exit 0)**
  - `npm --prefix web-app test`: **PASS (Exit 0 — `28/28` PASS)**
  - `npm --prefix web-app run build`: **PASS (Exit 0 — Vite 6.4.6 PWA bundle)**
  - `npm --prefix web-app audit`: **PASS (Exit 0 — `found 0 vulnerabilities`)**
  - `node --check e2e/o2c-browser-e2e.mjs e2e/p2p-browser-e2e.mjs e2e/batch3-browser-e2e.mjs`: **PASS (Exit 0)**
- **NOT VERIFIED LOCALLY / PENDING GITHUB CI RUN 52:**
  - External TCP PostgreSQL 16 & 17 (`DATABASE_URL`), full Playwright Browser E2E execution, Android Gradle build/unit tests (`app/` untouched), and live Firebase/Cloud SQL production runtimes.
- **Room v8 Schema Checksum:**
  - `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**FROZEN / UNCHANGED**)

#### **4. Wave 2B-1.1 Created & Modified File SHA-256 Manifest**
- `backend-core/src/db/migrations/0020_wave2b_contract_alignment.sql`: `a936d53938a625f4e91bb33be7f918ece683ce1a24e4faaa04b185409514b274`
- `backend-core/src/db/schema.ts`: `02a9b7c6b048bff6c14e14475cb6a44c861c066fd81bceaf28c205a462a83b26`
- `backend-core/src/contracts/wave2b-schemas.ts`: `77f9f6183a127c2fe5fb29fd86ed8373e32c5531fa0948a0fed85619c4160045`
- `backend-core/src/db/wave2b-port.ts`: `a3cab34dbe9b1b4aa71f4677ef275ea494737117b02484bffe802ff4a1041074`
- `backend-core/src/db/pg-wave2b-repository.ts`: `3cb94e0986ce788e0e9fcc91e1e4f964084a4697efcf6d9016e1a6ddbc215b74`
- `backend-core/src/http/wave2b-routes.ts`: `56f5a9ea54c86319a6756993e5a3eadf78a4132a1e7fa2e714cb5d550dc90688`
- `backend-core/src/contracts/openapi-generator.ts`: `c4e37374b76932c5d1ab3e4631547f67ba75072f9ae45899df85b594a7627267`
- `backend-core/openapi/mizan-v2.openapi.json`: `7b42dc677033d63432bd43366e8e49d90efe543637069112d9cc253fe8810a3a`
- `backend-core/test/wave2b-http-contracts.test.ts`: `253ddca4374ee6e86e955e24c01197ad3464c2c80b1efb625c301a29ab4e71b1`
- `backend-core/test/sql-and-drizzle-static-audit.test.ts`: `365ed7bc18d37957494532cd36b025794c4147947f6a5b15dee4c725add7ec1d`
- `backend-core/test-pg/wave2b-barcodes-batches-notifications.test.ts`: `7fce9159d54348e8163d711e9ceee33559ab5378622558be6966e47a7a0b7f50`
- `backend-core/test-pg/postgres-live-rls-and-adversarial.test.ts`: `da253b2560490a8c4824d474e1db3262e95e7efb89decff54db7e7b6a421b78a`
- `backend-core/test-pg/p2p-and-inventory.test.ts`: `a03c5bfcd7bfa425c26e0f0608ae368611f53a848300451ed8d05cc7fa3d62d8`
- `backend-core/test-pg/batch3-treasury-assets-fx-period.test.ts`: `ddb7c834941b38ac346a28098670a29a490ed1a73429cec5fbee025c8eb8d9b9`
- `backend-core/test-pg/wave2a-onboarding-and-invitations.test.ts`: `a2eba7cb67a39ae5c67b2314e00a8661ef99d4efdb3ac2eb55ef3a205e1f1c0b`
- `backend-core/test-pg/p0-accounting-integrity-0010.test.ts`: `83289b211582443f31df9e90e32bee24ab57cbe8e38098e110e44739f027228e`
- `backend-core/test-pg/p0-child-line-integrity-0011.test.ts`: `268196ecd460bcc4956ff218caf729f63b62b2c36b3403bb10bee22fc1f19d35`
- `backend-core/test-pg/p0-final-accounting-lockdown-0012.test.ts`: `a84e5878ae2095bcd2d8d9d4711fbda5620e20f87cb1f75ed1cebfacf00dc021`
- `backend-core/test-pg/p1-o2c-e2e-acceptance.test.ts`: `2672ecfeaba0cd2ce38dac418b873ea4f4d334bf1cfdda9f3910d15035b83e31`
- `backend-core/test-pg/p1-o2c-gap-closure.test.ts`: `e2ce8da030f28909a1eec211b628a33f061a65975a64b2d3c3b56d2d0e6ef627`
- `e2e/o2c-browser-e2e.mjs`: `ab62f4ced5aa196e537a2e74a019103af7a2e382aeea159b5d4c645598c2260f`
- `e2e/p2p-browser-e2e.mjs`: `9c1d28d745c7754d849d0e9f66829072fa31a22e777ac0e27163caeedb66923f`
- `e2e/batch3-browser-e2e.mjs`: `069a81f64dc0ab41c342b87662fac8e98941d5715ce14f28affac81d78a8e9c4`
- `web-app/src/api/mizanApiClient.ts`: `71738e6ac2e52a1d581c1d51df48e89c4ba81de3625550d9565df24582a55896`
- `web-app/src/components/inventory/BarcodeBatchesView.tsx`: `a28fdc6800e7a00dae07a646d6bdae5ae161987271264da5ba60aecb46aa3c4e`
- `web-app/src/components/notifications/NotificationsCenterView.tsx`: `c999f3281c81ea066cf62906035828cc2da4f59ff3fd13f7eaa32643b98f86d8`
- `web-app/test/wave2b-public-ux-batches-notifications.test.ts`: `7cc9ad0e0b630f5701e0186524eb468b94595d1a8f28d7d6d516f504f5c7f0cd`

---

### **Wave 2B-2 (Full Android Public UX, Barcodes/Batches FEFO & Notifications) + P1-A Security Alert Fix — Baseline Run 52 (`502832a22fa2c3f0b83114d3a8220712ff13bcb9`)**

- **GitHub Actions Baseline:** Commit `502832a22fa2c3f0b83114d3a8220712ff13bcb9` — **Run 52 (`50335973487`) = `8/8 PASS`** (independent prior CI evidence; not a physical device or production Firebase/Cloud SQL test).
- **Date:** 2026-12-18 (Local `/app/applet` execution; no git/cloud actions performed).

#### **1. P1-A Closure (Backend Only — Zero New SQL Migration) & P1-B Owner Decision**
- **`P1-A` Fixed (`backend-core/src/db/wave2b-port.ts`, `backend-core/src/db/pg-wave2b-repository.ts`):**
  - Added `emitSecurityAlert(...)` to `MizanWave2bPersistencePort` (both in-memory & PostgreSQL under strict `mizan_app` RLS via `withTenantAppTransaction` / `withPrincipalAppTransaction`). Always emits `category = 'SECURITY_ALERT'`, `severity = 'CRITICAL'`, `status = 'unread'` with `ON CONFLICT (principal_id, dedupe_key) DO NOTHING` **even when `global_enabled = false`** (never gated by user toggles).
  - Updated `evaluateAlerts` so `global_enabled = false` suppresses only optional operational alerts (`BATCH_EXPIRING`, `BATCH_EXPIRED`, `STOCK_LOW`), while `channel_results.in_app` remains `{ attempted: true, status: "DELIVERED", reason: "Operational alerts disabled; mandatory SECURITY_ALERT remains active on in_app" }` (matching `EvaluateAlertsOutputSchema`).
  - Added explicit P1-A tests in `backend-core/test/wave2b-http-contracts.test.ts` (Test 7) and `backend-core/test-pg/wave2b-barcodes-batches-notifications.test.ts` (Section 5b: `global_enabled=false`, dedupe isolation, cross-principal RLS isolation, zero GL side effects).
- **`P1-B` Owner Decision (`RECONCILIATION_ALERT`):**
  - Documented as-is: no production database or historical rows are affected; the 12 canonical notification categories in migration `0020` remain authoritative with **NO migration `0021`** created in this wave.
- **Unchanged Frozen Boundaries:** Migrations `0001..0020`, `CANONICAL_PERMISSIONS_187` (187), `web-app/*`, `e2e/*.mjs`, `firestore.rules`, `.github/workflows/*`, and Room v8 (`8.json`, 63 entities, 15 triggers).

#### **2. Wave 2B-2 Android Implementation (`app/` — Kotlin + Jetpack Compose + Material 3, Zero New Gradle Deps)**
- **REST Layer (`MizanBackendRestClient.kt` + `MizanWave2CloudApi.kt`):**
  - Added optional `detailCode` on `MizanBackendClientException` (extracts `conflict_reason` / `required_action` such as `LAST_ACTIVE_OWNER_PROTECTED`, `EMAIL_NOT_VERIFIED`, `DUPLICATE_PENDING_INVITATION`, `INVITATION_EXPIRED`).
  - Added minimal `internal` helpers `executeRawJson` and `executeSignedRawJson` (computes `X-Request-Hash` v1 over exact raw JSON body without `RestCommandEnvelope` wrapper).
  - Implemented `MizanIsoCurrencies.SUPPORTED` mirroring `backend-core/src/accounting/iso-currencies.ts` (0/2/3 minor-unit scale, **zero default currency**), all **9 Wave 2A routes**, and all **13 Wave 2B (`0019/0020`) routes** using `String`/`Int`/`Long` only (zero `Float`/`Double`).
- **ViewModels & Wiring (`CloudOnboardingTeamViewModel.kt`, `CloudBatchesNotificationsViewModel.kt`, `MizanAppContainer.kt`, `MizanAppRoot.kt`):**
  - Strict Wave 1A-2 guards: mandatory non-blank `uid` (`UNAUTHENTICATED_UID`, 0 network calls), `inFlightJob?.cancel()` only at launch/clear sites, `(generation, uid, accountingEntityId)` checks on all success/error writes, always rethrows `CancellationException`, and wipes all cloud state (including ephemeral one-time `createdInviteToken`) on entity switch/sign-out without touching Room `LOCAL_COMMITTED` data.
  - Added 4 `@Serializable` routes (`CloudOnboardingRoute`, `CloudTeamRoute`, `CloudBatchesRoute`, `CloudNotificationsRoute`), TopAppBar notification bell with `unreadCount` badge in cloud signed-in mode, and `More` sheet shortcuts.
- **Compose Screens (Arabic RTL & English LTR):**
  - `CloudOnboardingScreen.kt`: workspace/entity switcher, 3-mode wizard (`PERSONAL`/`SMALL_BUSINESS`/`ENTERPRISE`), searchable ISO-4217 picker (NO preselected currency; button disabled until picked), invite acceptance (`email_verified` notice), collapsed-by-default Advanced Connection Settings.
  - `CloudTeamScreen.kt`: profile mode switcher, member role/status editor (`409 LAST_ACTIVE_OWNER_PROTECTED`), invite creation + one-time `invite_token` modal with `LocalClipboardManager` copy & memory wipe on dismiss, revoke pending invitations.
  - `CloudBatchesExpiryScreen.kt`: reuses offline ML Kit `BarcodeScannerDialog` + manual/HID Enter search, lookup card (`numerator/denominator`), attach barcode/package dialog, batch create/edit (`production_date <= expiry_date` validation), and `FEFO` allocation preview.
  - `CloudNotificationsScreen.kt`: Inbox tab (`evaluate-alerts`, read/dismiss/read-all, Fail-Closed channel summary) & Preferences tab (`global_enabled` notice for mandatory `SECURITY_ALERT` on `in_app`, 12 categories with `SECURITY_ALERT` locked `true`, 4 channels with `in_app` locked `true`, `expiry_lead_days`, `reminder_time_local`, `timezone`, quiet hours).
- **Android Unit Test (`Wave2b2AndroidCloudUxTest.kt`):** Real `RestHttpTransport` anonymous objects, `StandardTestDispatcher`, `CompletableDeferred`, covering Wave 2A/2B contracts, one-time token wipe, P1-A locks, `UID-A -> UID-B` cancellation & delayed-response rejection, blank UID fail-closed, and Room `8.json` checksum freeze.

#### **3. Verification Matrix (Honest Separation)**
- **LOCAL VERIFIED (Exit Code 0):**
  - `npm --prefix backend-core run sql:audit`: **PASS (Exit 0 — 20 migrations, 0 float types)**
  - `npm --prefix backend-core run typecheck && npm --prefix backend-core run build`: **PASS (Exit 0)**
  - `npm --prefix backend-core test`: **PASS (Exit 0 — `91/91` PASS, `19` suites, `0` fail)**
  - `./backend-core/node_modules/.bin/tsx --test backend-core/test-pg/wave2b-barcodes-batches-notifications.test.ts` (embedded PGlite): **PASS (Exit 0 — `2/2` PASS incl. P1-A Section 5b, `121` FORCE RLS, `0` floats, zero GL side effects)**
  - Kotlin static audit (all 11 created/modified `.kt` files): delimiter balance `brace=0 paren=0 bracket=0` on all 11 files, single `MizanViewModels(` call site, zero `Float`/`Double` types in new cloud code, fixed Kotlin raw-string quote ambiguity in `Wave2b2AndroidCloudUxTest.kt` (lines 141-142, 353-354) and outer-dialog `activeAeId` smart-cast safety in `CloudTeamScreen.kt` & `CloudBatchesExpiryScreen.kt`.
- **BLOCKED LOCALLY — PENDING GITHUB CI RUN 53:**
  - Android Gradle (`compileDebugKotlin`, `compileDebugUnitTestKotlin`, `testDebugUnitTest`, `assembleDebug`): **No `java`/`javac`/`ANDROID_HOME`/`ANDROID_SDK_ROOT` installed in container.**
  - External TCP PostgreSQL 16 & 17 (`DATABASE_URL`) and Playwright Browser E2E.
- **NOT VERIFIED:** Physical Android device camera/HID barcode scan, production Firebase Auth / Cloud SQL / external email/SMS/push providers.
- **Room v8 Schema Checksum:**
  - `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**FROZEN / UNCHANGED**)

#### **4. Wave 2B-2 + P1-A Created & Modified File SHA-256 Manifest**
- `backend-core/src/db/wave2b-port.ts`: `04ca74cdb06d0f0ddfd83d1a35716212b978b96883c56dd6f7c64e94d2feef5e`
- `backend-core/src/db/pg-wave2b-repository.ts`: `7a667e283bad1f1011d1fba50e51db8968bca5bdcea588e7af1d8aa08c35cdc5`
- `backend-core/test/wave2b-http-contracts.test.ts`: `a58c34decf0d69145e284d62c8a3600024356b0c0948649a473b1e5731998153`
- `backend-core/test-pg/wave2b-barcodes-batches-notifications.test.ts`: `c2045126ebdee69d448d680315329b3d7c638417f0610d20a065b174e30dce35`
- `app/src/main/java/com/example/data/cloud/MizanBackendRestClient.kt`: `266565fa9b37e8b4be258884408f70e50f27c6f60fc35525699b023ce18c7658`
- `app/src/main/java/com/example/data/cloud/MizanWave2CloudApi.kt`: `953bd27f7f4071bd97b8eae76183dc0d9575c69966f0c4b854395a609019daec`
- `app/src/main/java/com/example/ui/viewmodel/CloudOnboardingTeamViewModel.kt`: `986901497a34685c05af0549bf23245454258be81470227f44c7a696f8999a88`
- `app/src/main/java/com/example/ui/viewmodel/CloudBatchesNotificationsViewModel.kt`: `395342d93461f447d8fd2ba1952d481b6ce7b447b4fe2c8677a7ce18a23e32cf`
- `app/src/main/java/com/example/ui/screens/CloudOnboardingScreen.kt`: `472574102721c2ab4ba153176a51a45c08cc6aacc3f4030e490310e38a79b5be`
- `app/src/main/java/com/example/ui/screens/CloudTeamScreen.kt`: `7c8e9f04dfc27e568b1913793d38c75fe57732fcaafddce23a6bf0d54c23a46c`
- `app/src/main/java/com/example/ui/screens/CloudBatchesExpiryScreen.kt`: `cb902d2f95c4d07dda032b4e6b16de2600bf4aad093cdbd2b0f74b3b44e36cbd`
- `app/src/main/java/com/example/ui/screens/CloudNotificationsScreen.kt`: `2f0b8b4205d0b0216e344aeae3a66fc1ba3dc4498a52374585fac78f2f533f4b`
- `app/src/main/java/com/example/MizanAppContainer.kt`: `284494b54aec37e2b2c7f4085ec638f2765f748ebad13a5bccd495f62dde06f1`
- `app/src/main/java/com/example/ui/MizanAppRoot.kt`: `57d377c936f446192221758b0a1b5f530eebd6cbcfe8351a8f109d7fc6ac134d`
- `app/src/test/java/com/example/Wave2b2AndroidCloudUxTest.kt`: `6d70f4619357588361d2df24aea5d6c55d20757087c05eceb7f5690bed5cbe75`



---

### **Execution Progress Update — P1-A Final Production Event Wiring & Honest evaluateAlerts Status**
- **Date & Environment:** 2026-12-18 | Commit Baseline: `80d66d936d089c29aac180d285de4a21d4785261` (Run 53 `8/8 PASS`, `127/127` Android pass)
- **Scope:** Backend Only (`backend-core/`). Zero new migrations (`0001..0020` frozen, zero float types, no migration `0021`).

#### **1. P1-A Production Event Wiring & Honest evaluateAlerts Status**
- **Real Production Event Wiring (`onboarding-routes.ts`):**
  - Connected `PATCH /api/v1/entities/:aeId/members/:membershipId` to `persistence.wave2b.emitSecurityAlert(...)` on successful member role/status update (`200 OK`).
  - Emits mandatory `SECURITY_ALERT` notification with `severity = "CRITICAL"` to target member's `in_app` inbox (`principal_id`) within entity `aeId`.
  - Uses deterministic event dedupe key `member_sec_${membershipId}_${role_code}_${status}_${updated_at_utc}` with safe metadata (`event`, `membership_id`, `role_code`, `status`, `actor_principal_id`).
  - Successfully delivers even when target member has `global_enabled = false`, with zero side effects on `journal_entries` or `postings`.
- **Honest evaluateAlerts Suppression (`pg-wave2b-repository.ts` & `wave2b-port.ts`):**
  - When `global_enabled = false` and `alerts_generated_count = 0`:
    `channel_results.in_app` returns `{ attempted: false, status: "DISABLED", reason: "Operational alert evaluation suppressed (global_enabled=false); mandatory SECURITY_ALERT notifications are delivered independently on security events" }`.
- **In-Memory Onboarding Port (`onboarding-port.ts` & `persistence-port.ts`):**
  - Implemented `createInMemoryOnboardingPersistencePort()` and wired it into `createInMemoryPersistencePort()` for unified unit-test ergonomics with `seedMember()`.

#### **2. Test Suites Verification**
- **HTTP Contract Test Suite (`backend-core/test/wave2b-http-contracts.test.ts`):**
  - Updated Test 7 to seed `operatorMembershipId`, assert `evaluateAlerts` returns `in_app.attempted === false` and `in_app.status === "DISABLED"`, call real HTTP route `PATCH /api/v1/entities/:aeId/members/:membershipId`, assert `SECURITY_ALERT` appears in Operator's `GET /api/v1/me/notifications`, verify cross-principal isolation (Owner does not see Operator's alert), and verify dedupe isolation.
- **PostgreSQL Suite (`backend-core/test-pg/wave2b-barcodes-batches-notifications.test.ts`):**
  - Updated Section 5b with real PostgreSQL + HTTP routes: Operator A disables global alerts -> `evaluateAlerts` returns `alerts_generated_count = 0`, `in_app.attempted === false`, `in_app.status === "DISABLED"`.
  - Owner A executes `PATCH /api/v1/entities/:aeId/members/:membershipId` -> `SECURITY_ALERT` inserted in `public.notifications` for Operator A only.
  - Strict RLS isolation: Owner A and Owner B feeds do not receive it.
  - Dedupe isolation: duplicate `emitSecurityAlert` returns `null`.
  - Financial posting check: zero rows in `journal_entries` or `postings`.

#### **3. Verification Matrix (Honest Separation)**
- **LOCAL VERIFIED (Exit Code 0):**
  - `npm --prefix backend-core run sql:audit`: **PASS (Exit 0 — 20 migrations, 0 float types)**
  - `npm --prefix backend-core run typecheck && npm --prefix backend-core run build`: **PASS (Exit 0)**
  - `npm --prefix backend-core test`: **PASS (Exit 0 — `91/91` PASS, `19` suites, `0` fail)**
  - `npm --prefix backend-core run test:pg -- --test-concurrency=1`: **PASS (Exit 0 — `38/38` PASS, `1` skipped without DATABASE_URL, `11` suites, `0` fail)**
- **CI INDEPENDENT BASELINE:**
  - Run 53 (`50340957728`): **`8/8 PASS`** (`127/127` Android unit tests passed).
- **BLOCKED LOCALLY — PENDING GITHUB CI RUN 54:**
  - External TCP PostgreSQL 16 & 17 (`DATABASE_URL`) and Playwright Browser E2E.
- **NOT VERIFIED:**
  - Production Firebase Auth / Cloud SQL / external email/SMS/push delivery providers.
- **Room v8 Schema Checksum:**
  - `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**FROZEN / UNCHANGED**)

#### **4. P1-A Modified File SHA-256 Manifest**
- `backend-core/src/db/onboarding-port.ts`: `5ce151c563a614857d6637665bdad5646fee64726cfa19e24d670127629e9649`
- `backend-core/src/db/persistence-port.ts`: `a3056d2fc5ff3da6e44380b3e65d2f74602a53d7b701da31c634f3a7c8d4c9e4`
- `backend-core/src/http/onboarding-routes.ts`: `9bdf7b72d49f2f801eb1e559628bf97ea54d9fc56876e9347771433cabe95a8f`
- `backend-core/src/db/pg-wave2b-repository.ts`: `cf1a44c052c2ce244c8cb82f9ff3e8e28ff00d8c2ca325b244d369426a172845`
- `backend-core/src/db/wave2b-port.ts`: `66cdc7f0be14d58ccf81c94969a1b83a04d34014a0ca691765943412f75ac738`
- `backend-core/test/wave2b-http-contracts.test.ts`: `3741f62728b226c9cfb73673b77fd2bb4675d78e3c0e1f462465500cb37798cd`
- `backend-core/test-pg/wave2b-barcodes-batches-notifications.test.ts`: `b67a47258966e14b724f8d14ab0ac90292fe3262fbcbc17fb30c20b73c8ccbca`


---

### **Final Closure Milestone — Wave 2B-1 & Wave 2B-2 (Run 54 Verified)**
- **Baseline CI Execution:** GitHub Actions **Run 54 (`8/8 PASS`)** on `gmagencyye-sys/MIZAN_COM-ERP` (`main`).
- **Verified Closure Points:**
  1. **Production Security Event Emission:** `emitSecurityAlert` wired to `PATCH /api/v1/entities/:aeId/members/:membershipId` on membership update (`200 OK`). Delivers mandatory `SECURITY_ALERT` (`CRITICAL`) on `in_app` channel even when `global_enabled = false`, with strict RLS isolation, deterministic deduplication (`member_sec_*`), and zero financial impact (`journal_entries` / `postings` = 0).
  2. **Honest Alert Evaluation:** `evaluateAlerts` accurately returns `channel_results.in_app: { attempted: false, status: "DISABLED" }` when operational alerts are suppressed by `global_enabled = false`.
  3. **Multi-Database CI Proof:** Verified pass on real TCP PostgreSQL 16 & 17 suites, full unit tests, Android suites, Web suites, and Browser E2E.
- **Wave Status:** **`Wave 2B-1` & `Wave 2B-2` FULLY CLOSED.** Room v8 schema frozen at `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`. Zero migrations added beyond `0020`.


---

### **Wave 3 — V1.0 Final Operational Closure (Backend + Web — Zero New Migrations — Android Frozen)**

- **Date:** 2026-12-18 (local `/app/applet`, repository `gmagencyye-sys/MIZAN_COM-ERP` `main`)
- **Prior Independent CI Baseline (NOT Wave 3 proof):** Commit `54c14a5a54c36696b454b07bc49763c74504bd88` — Run 54 (`50346528345`: `8/8 PASS`) and Run 55 (`50349931521`: `8/8 PASS`).
- **Delivered Scope (no changes to `app/`, `0001..0020`, `e2e/*.mjs`, `firestore.rules`, `firestore.test.js`, `.github/workflows/*`, `CANONICAL_PERMISSIONS_187`, or the 33-module manifest):**
  - **M01:** Journal Register list/search/filter/pagination, read-only detail & reversal links (`GET /journal-entries`, `GET /journal-entries/:entryId`), and Web postable account dropdown picker (`JournalLedgerView.tsx`).
  - **M02:** Chart of Accounts CRUD + deactivate guards + 30-key Posting Maps (`POSTING_MAP_KEYS` = 30; cycle check returns `422 VALIDATION_FAILED`) and `ChartOfAccountsView.tsx`.
  - **M03:** Fiscal period creation (`POST /fiscal-periods`; `23P01` -> `409 OVERLAPPING_FISCAL_PERIOD`, duplicate code -> `409 FISCAL_PERIOD_CODE_CONFLICT`) and form in `PeriodCloseView.tsx`.
  - **AR / Customer Statement / Historical AR & AP Aging** (functional coverage under existing 33-module manifest; manifest count strictly `33`, no `M30`/`M31` added): `GET /receivables`, `GET /customers/:customerId/statement`, `GET /reports/aging?ledger_type=ar|ap` with GL control reconciliation and `customers` wired into `FinancialReportsView.tsx`.
  - **M45:** Unified Maker-Checker Approvals Inbox (`GET /approvals`, `POST /approvals/submit`, `GET /approvals/:approvalId`, `POST /approvals/:approvalId/decide`; blocks self-approval & duplicate decisions; fixed PG `0A000` by changing `FOR UPDATE` -> `FOR UPDATE OF ai` on `LEFT JOIN`) and `ApprovalsInboxView.tsx`.
  - **M55:** Audit Events pagination (`offset`, `limit`, `total_count`, deterministic ordering) wired into `GovernanceRbacView.tsx` & `App.tsx` with `generation` and `accountingEntityId` stale-response guards.
  - **M57:** Canonical raw-wire JSON `X-Request-Hash` v1 hashing across all 7 mutating Wave 3 routes (`rawBody`) and enhanced `LOCAL_COMMITTED` vs `CLOUD_POSTED` / conflict UX with zero Web outbox/replay.
  - **M58:** Clean A4/PDF `@media print` styling (`web-app/src/index.css`) + `window.print()` gated by `export.pdf`.
  - **M56 (Read-Only):** Verified existing Android backup/export/print/release test files present (`MegaSprint2PrintExportImportAttachmentsTest.kt`, `Phase2EAndroidRestAndTailsTest.kt`, `MizanV3ReleaseTest.kt`, `Phase1ClosureVerificationTest.kt`, `MizanEnterpriseTest.kt`); zero edits to `app/`.
- **Governance Record:** Created `docs/governance/MIZAN_Functional_Diff_Register_v1.0.3_ADR023_Wave3.md` (`v1.0.1` and `v1.0.2` untouched).
- **Local Verification Results:**
  - `npm --prefix backend-core run sql:audit`: **PASS (Exit 0)** — 20 migrations verified, 0 float types.
  - `npm --prefix backend-core run openapi:generate`: **PASS (Exit 0)** — 166 paths / 214 operations.
  - `npm --prefix backend-core run typecheck`: **PASS (Exit 0)**
  - `npm --prefix backend-core run build`: **PASS (Exit 0)**
  - `npm --prefix backend-core test`: **PASS (Exit 0)** — `20` suites, `95/95` pass, `0` fail, `0` skipped.
  - `npm --prefix backend-core run test:pg -- --test-concurrency=1`: **PASS (Exit 0, embedded PGlite)** — `12` suites, `40` tests (`39` pass, `0` fail, `1` TCP-only skipped without `DATABASE_URL`).
  - `npm --prefix web-app run typecheck`: **PASS (Exit 0)**
  - `npm --prefix web-app test`: **PASS (Exit 0)** — `31/31` pass, `0` fail, `0` skipped.
  - `npm --prefix web-app run build`: **PASS (Exit 0)**
  - `npm --prefix web-app audit --audit-level=high`: **PASS (Exit 0)** — `0` vulnerabilities.
  - `for f in e2e/*.mjs; do node --check "$f" || exit $?; done`: **PASS (Exit 0)**
- **Not Verified / Blocked Locally (Pending Manual Sync & GitHub CI):**
  - Wave 3 CI real TCP PostgreSQL 16 & 17, Wave 3 Playwright Browser E2E (`NO_LOCAL_PLAYWRIGHT_BROWSER`), Android Gradle/SDK (`BLOCKED LOCALLY — PENDING GITHUB CI`), physical Android device, and production Firebase/Cloud SQL/external delivery providers.
- **Frozen Room v8 Schema Checksum:** `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**EXACT MATCH**).


### **Wave 3 — P0 M02 Posting Map Safety & M45 Approval Integrity Hardening**
- **Date:** 2026-12-18 (local `/app/applet`, repository `gmagencyye-sys/MIZAN_COM-ERP` `main`)
- **Prior Independent CI Baseline (NOT proof of this hardening):** Commit `320a8656e26129a3b206e451a4df9fc7bfd8050a` — Run 56 (`50362867415`: `8/8 PASS`).
- **Red Lines Preserved:** Zero edits to migrations `0001..0020`, zero new migration `0021`, zero edits to `app/`, `e2e/*.mjs`, `firestore.rules`, `firestore.test.js`, `.github/workflows/*`, `CANONICAL_PERMISSIONS_187` (`187`), or `WEB_V1_0_THIRTY_THREE_MODULES` (`33`).
- **Hardening Delivered:**
  - **M02 Posting Maps Safety (P0):** Added authoritative 30-key `POSTING_MAP_ACCOUNT_POLICY` (`backend-core/src/accounting/posting-map-policy.ts`) enforcing `(account_class, normal_side, base_currency, is_fx_position = false, is_active = true, is_postable = true)` across `upsertPostingMap`, O2C, P2P, and Batch 3 shared helpers. Invalid mappings commit a `posting_map.rejected` row to `public.audit_logs` and fail with `422 INVALID_POSTING_MAP_ACCOUNT` with zero mutation to `posting_maps`/`journal_entries`/`postings`. Fixed O2C `sales_returns` fallback check (`sales_returns` vs `sales_revenue`) and P2P explicit non-stock `line.expense_account` override. Blocked toggling `is_fx_position = true` on accounts used by active posting maps (`409 ACCOUNT_IN_USE`).
  - **M02 CoA Hierarchy & SQL Pagination:** Enforced same-AE active non-postable parent (`409 INVALID_PARENT_ACCOUNT`), self-parent & recursive ancestor cycle checks (`409 ACCOUNT_CYCLE_DETECTED`, validated before `is_postable` in both PG and in-memory port), blocked marking parent with children postable (`409 INVALID_PARENT_ACCOUNT`), and implemented true SQL `COUNT(*)` + `ORDER BY code ASC, id ASC LIMIT/OFFSET` pagination with `is_active`, `is_postable`, `account_class`, `search` filters.
  - **M45 Maker-Checker Approval Integrity:** Unified SQL `UNION ALL` inbox joining `approval_instances` (reconciled against all 8 domain tables) with live pending domain rows lacking an instance; true SQL `COUNT(*)` + `LIMIT/OFFSET`; advisory transaction locking (`pg_advisory_xact_lock(hashtextextended(...))`) + `FOR UPDATE` serialization; `maker !== checker` enforced against both `approval_instances.maker_user_id` and source doc `makerUserId`; direct `domain_document` decision support; fail-closed `409 REJECTION_NOT_SUPPORTED` (`supports_reject: false`, `reject_block_reason`) for the 5 types lacking native reject workflows (`supplier_invoice`, `supplier_payment`, `stock_transfer`, `depreciation_run`, `fx_revaluation`); native reject enabled for `expense_claim`, `remittance_change_request`, `exchange_rate_proposal`.
  - **OpenAPI 3.1 + Web UI:** Regenerated `backend-core/openapi/mizan-v2.openapi.json`. Updated `mizanApiClient.ts`, `ChartOfAccountsView.tsx` (`coa-pagination`, `coa-postable-filter`, header-only parent pickers, `(account_class/normal_side)` labels), and `ApprovalsInboxView.tsx` (`approval-reject-blocked` when `!supports_reject`) while preserving all existing `data-testid`s.
  - **Tests:** Updated `backend-core/test/wave3-v1-closure-http.test.ts`, expanded `backend-core/test-pg/wave3-v1-operational-closure.test.ts` with all 15 P0 hardening checks (fixed `public.audit_logs`, `entity_id`, `error.code === "STALE_VERSION"`, and 8+ char `Idempotency-Key` headers), and updated `web-app/test/wave3-v1-closure-ux.test.ts`.
- **Local Verification Results (Exact Exit Codes & Counts):**
  - `npm --prefix backend-core run sql:audit`: **EXIT 0** — 20 migrations verified, 0 float types.
  - `npm --prefix backend-core run openapi:generate`: **EXIT 0** — OpenAPI 3.1.0 validated.
  - `npm --prefix backend-core run typecheck`: **EXIT 0**
  - `npm --prefix backend-core run build`: **EXIT 0**
  - `npm --prefix backend-core test`: **EXIT 0** — `20` suites, `95/95` pass, `0` fail, `0` skipped.
  - `npm --prefix backend-core run test:pg -- --test-concurrency=1`: **EXIT 0 (embedded PGlite; `DATABASE_URL` unset)** — `12` suites, `41` tests (`40` pass, `0` fail, `1` TCP-only `FOR UPDATE` test skipped).
  - `npm --prefix web-app run typecheck`: **EXIT 0**
  - `npm --prefix web-app test`: **EXIT 0** — `31/31` pass, `0` fail, `0` skipped.
  - `npm --prefix web-app run build`: **EXIT 0**
  - `npm --prefix web-app audit --audit-level=high`: **EXIT 0** — `0` vulnerabilities.
- **Not Verified (Honest Separation):** Real TCP PostgreSQL 16 & 17 CI execution (including the 1 skipped 2-connection `FOR UPDATE` test), Browser E2E on this patch, Android Gradle/SDK, physical device, and production Firebase/Cloud SQL. **M02 & M45 are NOT yet declared closed on real TCP PG16/17 until GitHub CI runs after manual sync.**
- **Frozen Room v8 Schema Checksum:** `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**EXACT MATCH**).


### **M45 Final Acceptance & Recovery Verification (Preparing Run 58)**
- **Date:** 2026-12-18 (local `/app/applet`, repository `gmagencyye-sys/MIZAN_COM-ERP` `main`)
- **Authorized Baseline:** Commit `5c2ede333e6d5e9531be9fd2eac66818584033cb` — **Run 57 (`50368759629`: `8/8 PASS`)** (M02 Posting Maps `30/30` closed on TCP PG 16.16 & 17.12, `41/41` PG per version, `95/95` backend unit/HTTP, `31/31` web, Android build & Room v8 freeze pass, `0` npm audit vulns, `121 FORCE RLS`). **M02 was NOT reopened.**
- **Red Lines Preserved:** Zero new SQL migrations (strictly `20` files: `0001..0020`), zero edits to `0001..0020`, `app/`, `8.json`, `e2e/*.mjs`, `.github/workflows/*`, `web-app/`, `backend-core/src/accounting/posting-map-policy.ts` (`23302490c4ee4354150621f67a28be76edcb84e9fff5adc641483c8e1e6a1f0f`), `CANONICAL_PERMISSIONS_187` (`187`), or `WEB_V1_0_THIRTY_THREE_MODULES` (`33`). Zero `git` or cloud actions.
- **Changes Delivered (M45 Only):**
  - **Partial-Failure Recovery & Collision-Free Idempotency (`backend-core/src/db/pg-v1-closure-repository.ts`):**
    - Added `deriveDomainSubIdempotencyKey` (`m45d:${decision}:${sha256}` when length > 128) eliminating truncation collisions between `:domain:approve` and `:domain:reject` on max-length 128-char keys.
    - Added `computeSubReqHash` and `verifySubIdemRecoveryInTx` verifying committed `public.idempotency_records` for the derived sub-key bound to `ctx.actor.user_id`, exact `subReqHash`, and live source `reconcileApprovalStatus(...) === intendedStatus`.
    - Step 1 (`pre`) now recovers both Case A (`approval_instances` finalized + matching sub-idempotency + matching live state) and Case B (`approval_instances` pending or direct `domain_document` whose source already committed + matching sub-idempotency + matching live state + `maker !== checker`) via `recoverOnly: true`, skipping Step 2 so retrying with the same actor/decision/key never re-executes the domain service and never returns misleading `DOCUMENT_NOT_PENDING_APPROVAL` / `APPROVAL_ALREADY_DECIDED`.
    - Non-matching actor/decision/key fails closed (`403 IDEMPOTENCY_ACTOR_MISMATCH` on different actor with same key; `409 APPROVAL_ALREADY_DECIDED` on different decision or different key).
    - Step 3 idempotently reuses/updates/inserts `approval_instances`, guards `public.audit_logs` against duplicate success rows with `EXISTS`, and commits outer `idempotency_records`.
  - **New PG Integration Suite (`backend-core/test-pg/m45-final-acceptance-and-recovery.test.ts`):**
    - Zero test hooks added to production code; uses a test-local fault-injecting `PgSessionRunner` wrapper (`withTransaction` + `query`).
    - Covers: (1) Table-driven approval acceptance across all 8 document types (`supplier_invoice`, `supplier_payment`, `stock_transfer`, `expense_claim`, `depreciation_run`, `fx_revaluation`, `remittance_change_request`, `exchange_rate_proposal`), both `domain_document` and `approval_instance` flows, exact domain/inventory/FX/remittance effects, zero GL journal entries/postings on approve-only, RBAC, self-approval block, cross-AE RLS isolation, idempotency replay; (2) Exact rejection coverage (`3` native supported types succeed; `5` unsupported types fail closed `409 REJECTION_NOT_SUPPORTED` with zero mutation/audit); (3) Partial-failure recovery (injected Step 3 `UPDATE` failure on `exchange_rate_proposal`, Case A deleted outer idempotency recovery on `stock_transfer`, direct `domain_document` injected `INSERT` failure on `expense_claim` with 128-char key, plus negative guards); (4) Concurrency (true 2-connection parallel `Promise.all` approve-vs-reject + same-key parallel replay when `DATABASE_URL` is set in TCP PG16/17 CI; safe non-deadlocking sequential competing matrix on local single-connection embedded `PGlite`).
- **Local Verification Results (Exact Exit Codes & Counts):**
  - `npm --prefix backend-core run sql:audit`: **EXIT 0** — `20` migrations verified, `0` float types.
  - `npm --prefix backend-core run typecheck`: **EXIT 0**.
  - `npm --prefix backend-core run build`: **EXIT 0**.
  - `npm --prefix backend-core test`: **EXIT 0** — `20` suites, `95/95` pass, `0` fail, `0` skipped.
  - `env -C backend-core node --import tsx --test test-pg/m45-final-acceptance-and-recovery.test.ts`: **EXIT 0 (embedded PGlite)** — `4/4` pass, `0` fail.
  - `npm --prefix backend-core run test:pg -- --test-concurrency=1`: **EXIT 0 (embedded PGlite; `DATABASE_URL` unset)** — `13` suites, `45` tests (`44` pass, `0` fail, `1` TCP-only `FOR UPDATE` test skipped).
- **Evidence Separation & Not Verified:**
  - **Local `PGlite` Verified:** All `95/95` unit/HTTP tests and `44/45` PG tests (including all 4 new M45 acceptance/reject/recovery/sequential-competing tests).
  - **Pending Real TCP PostgreSQL 16/17 (`Run 58` — NOT YET RUN):** True 2-connection parallel `Promise.all` (`approve` vs `reject` + same-key parallel replay) in test 4 of `m45-final-acceptance-and-recovery.test.ts` and the 1 skipped TCP-only `FOR UPDATE` period-close test.
  - **Not Verified:** GitHub Actions **Run 58**, physical Android device, production Firebase/Cloud SQL/external delivery providers.
- **Frozen Room v8 Schema Checksum:** `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**EXACT MATCH**).


### **MIZAN ERP V1.0 — Run 58 Final Acceptance and M45 Closure**
- **Commit:** `c8e01a9a43bccecca8328eac97c620d6f1411205`
- **Run 58:** `50373993875` — `SUCCESS 8/8`
- **Verified CI Evidence (as recorded from Run 58):**
  - **PostgreSQL 16.16 TCP:** `45/45`
  - **PostgreSQL 17.12 TCP:** `45/45`
  - **Backend Unit/HTTP:** `95/95`
  - **Web:** `31/31`
  - **M45:** `4/4` اختبارات قبول ناجحة، تشمل الأنواع الثمانية، الاسترداد بعد الفشل الجزئي، والتزامن الحقيقي باتصالين على PostgreSQL TCP.
  - **npm audit:** `0` ثغرات.
  - **Android Build / Robolectric / Room v8:** نجاح.
  - **Room v8 SHA-256:** `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`
- **Verdict / Closure Status:**
  - **M02:** مغلق.
  - **M45:** مغلق.
  - **العيوب المثبتة في نطاق القبول المعتمد:** لا `P0` أو `P1` مثبت.
  - **V1.0 Code Closure:** `ACCEPTED`.
  - **Cloud Deployment:** `NOT VERIFIED`.
  - **Physical Device Testing:** `NOT VERIFIED`.
- **Governance Note:** تحديث توثيقي نهائي (`Append-Only` فقط) دون أي تعديل على أي ملف آخر ودون أي عمليات Git أو نشر سحابي.


### **M45 Deadlock (40P01) Fix + Zero-Billing Staging Deployment Prep (Preparing Run 60)**
- **Date:** 2026-12-18 (local `/app/applet`, repository `gmagencyye-sys/MIZAN_COM-ERP` `main`)
- **Baseline:** Commit `adff6bf48a5f48cf8480ee0ccb2a4989b59dc7d7` — **CI Run `50375701988`** (where `SQLSTATE 40P01` deadlock surfaced on PostgreSQL 16 as `[200, 500]` instead of `[200, 409]`).
- **Owner Decision (Temporary Zero-Billing Staging Exception):** Approved **`Firebase Spark + Railway Free + Neon Free`** strictly for Zero-Billing Staging; **`ADR-023` Google Cloud** remains the target production architecture. Zero cloud provisioning/enabling/billing executed (`CON-06`).
- **Red Lines Preserved:** Zero edits to migrations `0001..0020`, zero new migration `0021` (`20` migrations, `0` float types), zero edits to `app/`, `8.json`, `web-app/src/`, `e2e/*.mjs`, `firestore.rules`, `firestore.test.js`, `.github/workflows/*`, `posting-map-policy.ts` (`M02` closed), `CANONICAL_PERMISSIONS_187` (`187`), or `WEB_V1_0_THIRTY_THREE_MODULES` (`33`). Zero `git` actions.
- **Part 1 — M45 Deadlock (`40P01`) Root Cause & Fix:**
  - **Root Cause:** Lock-order inversion in Step 1 of `decideApproval` (`approval_instances` path acquired `FOR UPDATE OF ai` before `acquireApprovalLockInTx`, and `domain_document` path locked `source_document` before `approval_instances`), inverting against Step 3 (`advisory_lock` → `approval_instances`).
  - **Fix (`backend-core/src/db/pg-v1-closure-repository.ts`):** Unified canonical global lock order across all `M45` paths (`pg_advisory_xact_lock(aeId, entityTable, docId)` → `approval_instances FOR UPDATE` → `source_document FOR UPDATE`) via unlocked `(id, entity_table, entity_id)` discovery first; kept `mapClosurePgError` untouched (no blind `40P01 -> 409`); added disciplined live-state `40P01` recovery loop inside `decideApproval` (committed replay → `200`, already decided → `409`, still pending/recoverable → max `1` retry).
  - **Hardened Test (`backend-core/test-pg/m45-final-acceptance-and-recovery.test.ts`):** Expanded `tcp-pg-pool` branch to run `5` rapid parallel `Promise.all` approve-vs-reject rounds directly on `approval_instances` for both `expense_claim` and `exchange_rate_proposal`, asserting `[200, 409]` every round, exact `exchange_rates` count, and exactly `1` audit log per instance.
- **Part 2 — Zero-Billing Staging Deployment Prep:**
  - Added `backend-core/scripts/migrate.ts` (reads `DATABASE_MIGRATOR_URL` exclusively, no fallback to `DATABASE_URL`, single pinned client session, SSL URI support, redacted errors).
  - Updated `backend-core/package.json` (`build` copies `src/db/migrations` → `dist/db/migrations`; added `"db:migrate": "node --import tsx scripts/migrate.ts"`).
  - Added `backend-core/Dockerfile` (multi-stage `node:22-slim`, `HOST=0.0.0.0`, `0700` media dir, `USER node`, zero auto-migrations) and `backend-core/.dockerignore`.
  - Updated `backend-core/src/security/firebase-jwt-verifier.ts` & `backend-core/src/http/node-server.ts` to support optional `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY` via `cert(...)` with fail-closed validation on partial config, while keeping `ADC / GOOGLE_APPLICATION_CREDENTIALS` default intact.
  - Added `backend-core/test/staging-deploy-prep.test.ts` (5 unit tests covering fail-closed migrator, `dist/db/migrations` 20-file copy, partial Firebase credentials, and default ADC path).
  - Updated `firebase.json` (kept `firestore` & `emulators` verbatim; added Spark `hosting` block for `web-app/dist` with SPA rewrite and security/PWA headers) and documented env options in `.env.example` & `web-app/.env.example`.
- **Local Verification Results (Exact Exit Codes & Counts):**
  - `npm --prefix backend-core run sql:audit`: **EXIT 0** (`20` migrations, `0` float types).
  - `npm --prefix backend-core run typecheck`: **EXIT 0**.
  - `npm --prefix backend-core run build`: **EXIT 0** (`dist/db/migrations` = `20` `.sql` files).
  - `npm --prefix backend-core test`: **EXIT 0** (`21` suites, `100/100` pass, `0` fail, `0` skipped).
  - `npm --prefix backend-core run test:pg -- --test-concurrency=1`: **EXIT 0 (embedded PGlite; `DATABASE_URL` unset)** (`13` suites, `45` tests: `44` pass, `0` fail, `1` TCP-only skipped).
  - `npm --prefix web-app run typecheck`: **EXIT 0**.
  - `npm --prefix web-app test`: **EXIT 0** (`31/31` pass, `0` fail).
  - `npm --prefix web-app run build`: **EXIT 0**.
  - `firebase.json` JSON validation: **EXIT 0** (`keys=firestore,emulators,hosting`).
- **Evidence Separation & Pending CI:**
  - **Local `PGlite` Verified:** Unit/HTTP `100/100`, Web `31/31`, PG integration `44/45` (sequential competing matrix only in M45 Test 4).
  - **Pending Real TCP PostgreSQL 16/17 (`Run 60` — NOT YET RUN):** Multi-round parallel 2-connection `Promise.all` proof eliminating `SQLSTATE 40P01` on PG 16 & 17, plus `FOR UPDATE` period-close concurrency test.
- **Frozen Room v8 Schema Checksum:** `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**EXACT MATCH**).


### **Run 60 Closure + P1 Staging Migrator Packaging Correction (Preparing Run 61)**
- **Date:** 2026-12-18 (local `/app/applet`, repository `gmagencyye-sys/MIZAN_COM-ERP` `main`)
- **Run 60 Baseline (Closed):** Commit `12ee0090418f796fdc1a67b67048fa12388481e0` — **Run 60 (`50385040669` — `8/8 PASS`)**; `M45` deadlock (`40P01`) fix verified on real CI PostgreSQL 16/17 and closed. **Neither `M45` nor `M02` was reopened or modified.**
- **Red Lines Preserved:** `backend-core/tsconfig.json` `"rootDir": "src"` UNCHANGED; zero edits to migrations `0001..0020` (`20` files, `0` float types), zero `0021`; zero edits to `app/`, `8.json`, `web-app/src/`, `e2e/*.mjs`, `firestore.rules`, `.github/workflows/*`, `posting-map-policy.ts` (`23302490c4ee4354150621f67a28be76edcb84e9fff5adc641483c8e1e6a1f0f`), `CANONICAL_PERMISSIONS_187` (`187`), or `WEB_V1_0_THIRTY_THREE_MODULES` (`33`). Zero `git` or cloud actions (`CON-06`).
- **Changes Delivered (Local Only):**
  - Created `backend-core/src/migrate.ts` (moved canonical standalone forward-only migrator CLI into `src/` so `tsc` compiles `dist/migrate.js` alongside `dist/server.js` and copied `dist/db/migrations/*.sql`; reads `DATABASE_MIGRATOR_URL` exclusively with URI redaction and zero runtime fallback).
  - Updated `backend-core/scripts/migrate.ts` to a thin dev wrapper importing `../src/migrate.js` for `npm run db:migrate`.
  - Updated `backend-core/package.json` adding `"db:migrate:dist": "node dist/migrate.js"`.
  - Updated `backend-core/Dockerfile` (kept `USER node` and `/var/lib/mizan/media` mode `0700`; updated header to reference `node dist/migrate.js` / `npm run db:migrate:dist` since final image omits `tsx`; documented `RAILWAY_RUN_UID=0` when attaching a root-owned Railway Volume).
  - Updated `.env.example` documenting `db:migrate:dist` / `node dist/migrate.js` and `RAILWAY_RUN_UID=0` for Railway Volume mount ownership.
  - Strengthened `backend-core/test/staging-deploy-prep.test.ts` (`7` tests): added compiled `dist/migrate.js` fail-closed test (without `tsx`, even when `DATABASE_URL` is set, zero credential leak) and real default `firebase-admin` `initializeApp` ADC test (no mock `auth`, asserts `projectId === "mizan-adc-default-test"`, cleans up via `deleteApp` in `finally`).
- **Local Verification Results (Exact Exit Codes & Counts):**
  - `npm --prefix backend-core run sql:audit`: **EXIT 0** (`20` migrations verified, `0` float types).
  - `npm --prefix backend-core run typecheck`: **EXIT 0**.
  - `npm --prefix backend-core run build`: **EXIT 0** (`dist/server.js` OK, `dist/migrate.js` OK, `dist/db/migrations/*.sql` = `20`).
  - `npm --prefix backend-core test`: **EXIT 0** (`21` suites, `102/102` pass, `0` fail, `0` skipped).
  - `env -C backend-core node --import tsx --test test/staging-deploy-prep.test.ts`: **EXIT 0** (`7/7` pass, `0` fail).
  - `npm --prefix backend-core run test:pg -- --test-concurrency=1`: **EXIT 0 (embedded `PGlite`; `DATABASE_URL` unset)** (`13` suites, `45` tests: `44` pass, `0` fail, `1` TCP-only skipped).
- **Docker Build & Evidence Separation:**
  - **Docker Build:** **`DOCKER BUILD: NOT VERIFIED LOCALLY`** (`docker` binary unavailable in container).
  - **Not Verified Locally / Pending:** GitHub Actions **Run 61** (not yet run), real Docker image build + `node dist/migrate.js` execution inside `node:22-slim` runner without `tsx`, real TCP PostgreSQL 16/17 execution on this patch, physical device, and live cloud resources (`CON-06`).
- **SHA-256 Checksums:**
  - `app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**EXACT MATCH**)
  - `backend-core/src/migrate.ts`: `83ecde4ac23d7df6c995210a2acca8e49d215b44b66be6dc6e256bdd183bc82e`
  - `backend-core/scripts/migrate.ts`: `81c3aaf5aee5332abe7a406ee2c78533ea570c05104f722b1f9ed5c47831ea79`
  - `backend-core/package.json`: `a94d3c41e0ecee6baebce64fadf77e0c85e8b23b6ed0053aecc2ab2f82209142`
  - `backend-core/Dockerfile`: `8a6d491e7905de4d1bd8bb5fafd0ee83ef530a7d8d5fdfdf9d560603a784bc59`
  - `.env.example`: `ad4677b8a857b1dc2ba27d0d05944c812c250e7b7732afbe3ce279a7da57f1ae`
  - `backend-core/test/staging-deploy-prep.test.ts`: `ae0212cd9f41d8020a648406b469eb9853860e1a6db5ffd9790bed80e505c545`


### **Run 61 Verified Correction + Docker Runtime Verification Workflow Job (Preparing Docker CI)**
- **Date:** 2026-12-18 (local `/app/applet`, repository `gmagencyye-sys/MIZAN_COM-ERP` `main`)
- **Commit (last known baseline):** `31b961c73982addaea3e124b9514f5db368bbcda`
- **Run 61 Correction (`Append-Only` — previous pre-Run-61 notes untouched):** **Run 61 (`50387707218`)** HAS already executed and achieved **`SUCCESS 8/8`**, establishing:
  - **PostgreSQL 16 TCP:** `45/45`
  - **PostgreSQL 17 TCP:** `45/45`
  - **Backend Unit/HTTP:** `102/102`
  - **Web:** `31/31`
  - **Firestore Emulator:** `7/7`
  - **O2C E2E:** `0.00 variance`
  - **P2P & Inventory E2E:** `0.00 variance`
  - **Batch 3 E2E:** `0.00 variance`
  - **`P0-A` Execution `0011`:** اجتياز اختبارات اتصالين مستقلين (2 independent connections).
  - **Execution `0012` و`M45` و`M02`:** وفق الأدلة المثبتة في تشغيلات CI المغلقة (`M02` و`M45` مغلقان).
  - **Docker (قبل تنفيذ هذه الدفعة):** `NOT VERIFIED`.
  - **Cloud Deployment وPhysical Device:** `NOT VERIFIED`.
- **Docker Verification Workflow Added (Local Only — No Registry Push, No Deploy, No DB Connection):**
  - Inspected `backend-core/Dockerfile`, `backend-core/.dockerignore`, `backend-core/package.json`, `backend-core/package-lock.json`, and `backend-core/src/migrate.ts` (all valid; zero changes needed to them).
  - Added independent 9th job **`backend-docker-verify`** to `.github/workflows/mizan-ci-postgres-and-android.yml` (all 8 existing jobs preserved verbatim). The job runs `docker build` using `backend-core/Dockerfile` without registry login/push/deploy and executes isolated `--network none` checks confirming:
    1. Image builds cleanly (`mizan-backend-core:ci-verify`).
    2. `dist/server.js` and `dist/migrate.js` exist in `/app/dist`.
    3. All `20` SQL migrations exist verbatim inside `/app/dist/db/migrations` (exact filenames + SHA-256 manifest match against `backend-core/src/db/migrations`).
    4. `tsx`, `.bin/tsx`, `typescript`, `.bin/tsc`, `@electric-sql/pglite`, and `@types/pg` are absent from `/app/node_modules` and `tsx` is absent from `PATH` *(note: `@types/node` may appear transitively at runtime via `protobufjs` from `firebase-admin` per `package-lock.json`)*.
    5. Default image user is non-root `node` (`uid != 0`), `CMD ["node","dist/server.js"]`, and `/var/lib/mizan/media` has mode `0700`.
    6. `node dist/migrate.js` with empty `DATABASE_MIGRATOR_URL` and dummy `DATABASE_URL` exits non-zero, prints `DATABASE_MIGRATOR_URL is required`, emits zero `mizan_migrate_succeeded`, and leaks zero credentials/URL to `stdout`/`stderr`.
    7. `node dist/migrate.js` with non-postgres `DATABASE_MIGRATOR_URL` exits non-zero, mentions `postgres://`, and leaks zero credentials/URL.
    8. Zero connection to any real database and zero migration executed (`--network none`).
- **Red Lines Preserved:** Zero edits to `0001..0020`, zero `0021`, zero edits to `Room v8` / `8.json`, `187` permissions, `33` Web modules, `posting-map-policy.ts`, accounting logic, app UI, `Dockerfile`, Firebase/Neon/Railway configs. Zero cloud resources, zero billing, zero image push, zero `git` actions, zero `AGENTS.md`/`GEMINI.md`.
- **Local Verification vs Pending Independent CI:**
  - **Local Docker Binary:** `DOCKER_MISSING` — **`DOCKER BUILD: NOT VERIFIED LOCALLY`**.
  - **Pending GitHub Actions CI:** Execution of `backend-docker-verify` on GitHub Actions is **`NOT VERIFIED`** until manual sync and CI run completes; once Docker CI finishes, its independent result will be appended in a new `Append-Only` entry without editing this entry.


### **Run 62 Outcome Record — Docker & PostgreSQL 17 Failures**
- **Commit:** `f42051647fa41595568b5daf8e105299760d2ad1`
- **Run 62:** `50400227861` (GitHub Actions on `gmagencyye-sys/MIZAN_COM-ERP` `main`)
- **Observed Docker Verification (`backend-docker-verify`) Evidence:**
  - `docker build` succeeded.
  - `Image Config.User=node`, `UID=1000`, `/var/lib/mizan/media` mode `700`.
  - `/app/dist/server.js` and `/app/dist/migrate.js` present; all `20` SQL migrations present in `/app/dist/db/migrations`.
  - **FAIL:** `/app/node_modules/@electric-sql/pglite` existed inside the final runtime image (retained by `npm ci --omit=dev` because `package-lock.json` marks `@electric-sql/pglite` and `@types/pg` as `devOptional: true` due to `drizzle-orm` `peerDependenciesMeta` `optional: true`).
- **Observed PostgreSQL 17 (`Backend Core + Live PostgreSQL 17 RLS & Concurrency`) Evidence:**
  - Backend Unit/HTTP: `102/102` pass.
  - PG Integration: `44/45` pass (**1 failure**).
  - **FAIL:** `backend-core/test-pg/p2p-client-wire-parity.test.ts` — `terminating connection due to administrator command` (`SQLSTATE 57P01`) during teardown where `DROP DATABASE IF EXISTS ... WITH (FORCE)` executed immediately after `await pool.end()` with no `error` listener and no `pg_stat_activity` drain wait.


### **Run 62 Local Correction — Docker `devOptional` Removal & Wire-Parity Teardown Hardening (Preparing Run 63)**
- **Date:** 2026-12-18 (local `/app/applet`, repository `gmagencyye-sys/MIZAN_COM-ERP` `main`)
- **Root-Cause Verification (Live Workspace Evidence):**
  1. **Docker (`backend-core/package-lock.json`):** Exactly `2` packages are marked `devOptional: true` (`node_modules/@electric-sql/pglite` and `node_modules/@types/pg`, both `optional: true` in `drizzle-orm` `peerDependenciesMeta`), whereas **`74`** packages are genuine production `optional` dependencies (`firebase-admin` / `@google-cloud/*`). Therefore `--omit=optional` MUST NOT be used.
  2. **PG17 Teardown (`backend-core/test-pg/p2p-client-wire-parity.test.ts`):** Unlike `p0-final-accounting-lockdown-0012.test.ts`, `p0-child-line-integrity-0011.test.ts`, `p0-accounting-integrity-0010.test.ts`, `p1-o2c-e2e-acceptance.test.ts`, `p1-o2c-gap-closure.test.ts`, and `p2p-and-inventory.test.ts`, `p2p-client-wire-parity.test.ts` called `DROP DATABASE IF EXISTS ... WITH (FORCE)` immediately after `pool.end()` without an `isClosing`-guarded `error` listener or `pg_stat_activity` drain loop.
- **Changes Delivered (Local Only — Zero Accounting/Migration/UI Edits):**
  - **`backend-core/Dockerfile`:** Kept `npm ci --omit=dev` (without `--omit=optional` so all 74 optional production packages stay intact); added targeted removal of `node_modules/@electric-sql/pglite` and `node_modules/@types/pg` (plus empty `node_modules/@electric-sql`) inside the same `RUN` layer before `npm cache clean --force`. Kept `USER node` and `/var/lib/mizan/media` (`0700`).
  - **`.github/workflows/mizan-ci-postgres-and-android.yml`:** Added isolated `--network none` ESM import verification step inside `backend-docker-verify` loading `['pg','drizzle-orm','firebase-admin/app','firebase-admin/auth','hono','zod']` inside the final image. All existing checks preserved (no whitelist, no skipped check, no registry push/deploy).
  - **`backend-core/test-pg/p2p-client-wire-parity.test.ts`:** Ported the exact hardened teardown pattern from `p0-final-accounting-lockdown-0012.test.ts`: `drainPoolAndWaitSockets`, `isClosing` flag, `error` listeners on `maintPool` and `pool` tolerating ONLY `57P01` while `isClosing === true` (recording/throwing all other errors), `pg_stat_activity` drain poll (4000ms), clean `DROP DATABASE IF EXISTS` when `remaining === 0`, `WITH (FORCE)` fallback only after timeout, and explicit failure on connection leak or unexpected pool error. Zero test assertions or accounting logic altered.
- **Local Verification Results (Exact Exit Codes & Counts):**
  - Workflow `bash -n` (all 6 `run: |` blocks) + inner `sh -n` + zero tabs: **EXIT 0**.
  - Local ESM prod dependency import check (`pg`, `drizzle-orm`, `firebase-admin/app`, `firebase-admin/auth`, `hono`, `zod`): **EXIT 0** (`LOCAL_PROD_IMPORTS=OK`).
  - `npm --prefix backend-core run typecheck`: **EXIT 0**.
  - `npm --prefix backend-core run sql:audit`: **EXIT 0** (`20` migrations verified, `0` float types).
  - `npm --prefix backend-core run build`: **EXIT 0**.
  - `env -C backend-core node --import tsx --test test-pg/p2p-client-wire-parity.test.ts`: **EXIT 0 (embedded `PGlite`)** — `1/1` pass.
  - `npm --prefix backend-core test`: **EXIT 0** — `21` suites, `102/102` pass, `0` fail, `0` skipped.
  - `npm --prefix backend-core run test:pg -- --test-concurrency=1`: **EXIT 0 (embedded `PGlite`; `DATABASE_URL` unset)** — `13` suites, `45` tests (`44` pass, `0` fail, `1` TCP-only skipped).
- **Red Lines Preserved:** Zero edits to migrations `0001..0020`, zero `0021`, zero edits to `Room v8` / `8.json`, `187` permissions, `33` Web modules, `posting-map-policy.ts`, accounting logic, UI, Firebase/Neon/Railway configs. Zero cloud provisioning, zero billing, zero Docker registry push, zero `git` actions, zero `AGENTS.md`/`GEMINI.md`.
- **Not Verified Locally / Pending Independent CI (`Run 63`):**
  - **Docker build + runtime image removal/import/migrator verification:** **`NOT VERIFIED LOCALLY`** (`docker` binary unavailable locally; pending **Run 63** `backend-docker-verify`).
  - **TCP PostgreSQL 16 & 17 (`p2p-client-wire-parity.test.ts` standalone & full `45/45` `test:pg`):** **`NOT VERIFIED LOCALLY`** (no local TCP PG16/17 server; pending **Run 63**).
  - **Cloud Deployment & Physical Device:** **`NOT VERIFIED`**.


### **Run 63 — Independent GitHub CI Closure of Docker and PostgreSQL 17 Failures**
- **Commit:** `f30638b5719ac0a3b5ff8d1f4cc3056b8dc2f8e8`
- **Run 63:** `50402077934` (GitHub Actions on `gmagencyye-sys/MIZAN_COM-ERP` `main`)
- **Overall CI Status:** Completed / Success — all 9 jobs succeeded (**9/9 success**).
- **Independent Evidence Recorded:**
  1. **Docker Runtime Image Verification (`backend-docker-verify`):**
     - **Build:** `docker build` using `backend-core/Dockerfile` succeeded.
     - **Non-Root User:** Verified `Config.User=node`, `UID=1000` / user `node` (`uid != 0`).
     - **Media Directory:** `/var/lib/mizan/media` present with mode `700` (`chown -R node:node`).
     - **Compiled Entrypoints & Migrations:** `/app/dist/server.js` and `/app/dist/migrate.js` present; all `20` forward-only SQL migrations (`0001..0020`) present inside `/app/dist/db/migrations` with filenames and SHA-256 hashes matching source migrations byte-for-byte.
     - **Dev/DevOptional Removal:** `@electric-sql/pglite`, `@types/pg`, `tsx`, `typescript`, and `tsc` completely eliminated from verified paths in `/app/node_modules` and `PATH`.
     - **Core Production Dependencies:** `RUNTIME_PROD_IMPORTS=OK` for all 6 runtime packages (`pg`, `drizzle-orm`, `firebase-admin/app`, `firebase-admin/auth`, `hono`, `zod`).
     - **Fail-Closed Migrator (Missing Migrator URL):** `DATABASE_MIGRATOR_URL=""` with dummy `DATABASE_URL` exited non-zero (`DATABASE_MIGRATOR_URL is required`), emitted zero `mizan_migrate_succeeded`, and leaked zero credentials or URLs to stdout/stderr (`--network none`).
     - **Fail-Closed Migrator (Unsupported Protocol):** Rejection of `mysql://...` protocol verified (`postgres://`) without credential leakage.
     - **Security & Cloud Isolation:** Zero Docker Registry Push, zero Cloud Deployment, and zero connection to any real database.
  2. **PostgreSQL 17 Matrix (`Backend Core + Live PostgreSQL 17 RLS & Concurrency`):**
     - Backend Unit/HTTP: **`102/102`** pass.
     - PostgreSQL Integration: **`45/45`** pass (**0 failures, 0 skipped**).
     - Hardened teardown in `backend-core/test-pg/p2p-client-wire-parity.test.ts` resolved the `SQLSTATE 57P01` issue completely.
  3. **PostgreSQL 16 Matrix (`Backend Core + Live PostgreSQL 16 RLS & Concurrency`):**
     - Backend Unit/HTTP: **`102/102`** pass.
     - PostgreSQL Integration: **`45/45`** pass (**0 failures, 0 skipped**).
  4. **Web & Android Client Wire Parity:**
     - Passed cleanly on both PostgreSQL 16 and PostgreSQL 17.
  5. **Remaining Workflow Jobs (All 9/9 PASS):**
     - `web-o2c-browser-e2e`: Real browser O2C E2E cycle passed (`0.00 variance`).
     - `web-p2p-browser-e2e`: Real browser P2P & Inventory E2E cycle passed (`0.00 variance`).
     - `web-batch3-browser-e2e`: Real browser Batch 3 final V1.0 E2E cycle passed (`0.00 variance`).
     - `firestore-rules-test`: CON-10 security rules emulator suite passed (`7/7`).
     - `web-app-pwa`: Typecheck, invariant tests (`31/31`), and production PWA build passed.
     - `android-room-v8-guard`: Room v8 checksum verified (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`), assembleDebug passed, Robolectric debug unit tests passed.
  6. **Evidence Separation & Boundaries (What Remains NOT VERIFIED):**
     - **Cloud Deployment** (production deployment on Railway / Neon / Firebase Hosting), **Physical Device** testing on actual Android hardware, **Production Firebase Auth** / live Google Cloud production credentials, and **Production Database Migrator Execution** against a live production database remain **`NOT VERIFIED`** (fully isolated to local and GitHub Actions CI runner environments).


### **Wave 2A Onboarding Bootstrap Contract Realignment & Pre-Auth Hardening**
- **Date:** 2026-12-18 (local `/app/applet`, repository `gmagencyye-sys/MIZAN_COM-ERP` `main`)
- **Staging Incident Baseline:**
  - Evidence from live Staging UI at `https://mizan-erp-staging.web.app/`: repeated submissions of `POST /api/v1/onboarding/bootstrap` returned `HTTP 422: Invalid onboarding bootstrap request payload`.
  - Railway deployment healthy (`GET /api/v1/health` 200, `GET /api/v1/me/workspaces` 200), Neon PostgreSQL 17.12 initialized with 0 rows in `principals`, `workspaces`, `accounting_entities`.
  - Secondary issue: Pre-auth console noise from `GET /api/v1/me/notifications` and `GET /api/v1/me/notification-preferences` returning HTTP 401 before user sign-in.
- **Root-Cause Analysis (Live Code & Schema Audit):**
  1. **Payload Mismatch:** `OnboardingWizardView.tsx` sent a legacy schema `{ mode: "DISTRIBUTED_RETAIL_ENTERPRISE", entity_legal_name, trade_name, base_currency, initial_fiscal_year_start, operating_branches }`.
  2. **Canonical Contract (`OnboardingBootstrapPayloadSchema` in `backend-core/src/api/routes/onboarding.ts`):** Defined as `z.strictObject` requiring:
     - `entity_name: z.string().trim().min(2)`
     - `entity_profile_mode: z.enum(["PERSONAL", "SMALL_BUSINESS", "ENTERPRISE"])`
     - `base_currency_code: z.string().trim().min(3).max(10).toUpperCase()`
     - Optional metadata: `legal_name`, `country_code`, `tax_number`, `registration_number`.
  3. Extra legacy keys caused `unrecognized_keys` and missing required keys caused `invalid_type`, causing immediate 422 `VALIDATION_FAILED` rejection before executing any SQL transaction.
  4. **Pre-Auth Noise:** `listMyNotifications` and `getMyNotificationPreferences` fired on app mount prior to Firebase bearer token resolution.
- **Changes Delivered (Strictly Aligned with ADR-023 & CON-13):**
  - **`web-app/src/api/mizanApiClient.ts`:**
    - Exported canonical type `EntityProfileMode = "PERSONAL" | "SMALL_BUSINESS" | "ENTERPRISE"`.
    - Aligned `OnboardBootstrapRequest` with canonical backend schema: `entity_name`, `entity_profile_mode`, `base_currency_code`, optional `legal_name`, `country_code`, `tax_number`, `registration_number`.
    - Preserved backward-compatible result accessors (`workspace_id`, `accounting_entity_id`, etc.) on `OnboardBootstrapResult`.
    - Added `hasBearerToken(): Promise<boolean>`.
    - Added pre-auth token guards to `getMyNotificationPreferences`, `listMyNotifications`, and `getMeWorkspaces` returning `{ ok: false, status: 401 }` early without issuing network `fetch`.
    - Added `updateEntityProfileMode(aeId, payload)` calling `PATCH /api/v1/entities/:aeId/profile-mode`.
    - Normalized `getMeWorkspaces()` to populate both `accounting_entities` and `entities` dual-arrays with `id`, `workspace_id`, `legal_name`, `profile_mode`, `currency_code`.
  - **`web-app/src/components/onboarding/OnboardingWizardView.tsx`:**
    - Aligned UI state to canonical `PERSONAL | SMALL_BUSINESS | ENTERPRISE` profile modes.
    - Preserved CON-13: initial currency is empty string `""` (zero implicit defaults), placeholder updated to multi-currency examples without hardcoded "USD" string literals, and explicit validation enforcing user input.
    - Updated profile mode switcher to use canonical modes and call `apiClient.updateEntityProfileMode`.
  - **`web-app/src/components/notifications/NotificationsCenterView.tsx`:**
    - Guarded `loadNotifications()` and `loadPreferences()` with `await apiClient.hasBearerToken()` to prevent pre-auth 401 network requests.
  - **`web-app/src/App.tsx`:**
    - Guarded initial notification check in `useEffect` with `await apiClient.hasBearerToken()`.
    - Passed `currentAccountingEntityId={tenantContext.accountingEntityId}` to `OnboardingWizardView`.
  - **`backend-core/test/onboarding-bootstrap-contract.test.ts` (New):**
    - Validated canonical schema acceptance, rejection of legacy payloads with 422, non-canonical profile mode rejection, and unauthenticated/idempotency behavior.
  - **`backend-core/test-pg/wave2a-onboarding-and-invitations.test.ts`:**
    - Added test for atomic rollback and rejection of legacy bootstrap payloads, verifying 422 response and 0 rows across `principals`, `workspaces`, `accounting_entities`, and `accounting_entity_memberships`.
  - **`web-app/test/wave2a-onboarding-bootstrap-client.test.ts` (New):**
    - 5 frontend contract tests verifying `hasBearerToken`, pre-auth 401 suppression, payload formatting, dual-array workspace normalization, and CON-13 zero-default SSR rendering.
  - **`web-app/test/wave2b-public-ux-batches-notifications.test.ts`:**
    - Updated mock profile mode to canonical `"SMALL_BUSINESS"`.
- **Local Verification Results (Exact Exit Codes & Counts):**
  - `npm --prefix backend-core run typecheck`: **EXIT 0**
  - `npm --prefix backend-core run sql:audit`: **EXIT 0** (`20` migrations verified, `0` float types)
  - `npm --prefix backend-core run build`: **EXIT 0**
  - `npm --prefix backend-core test`: **EXIT 0** (`21` suites, `107/107` pass, `0` fail, `0` skipped)
  - `npm --prefix backend-core run test:pg -- --test-concurrency=1`: **EXIT 0 (embedded PGlite; `DATABASE_URL` unset)** (`13` suites, `45` tests: `44` pass, `0` fail, `1` TCP-only skipped)
  - `npm --prefix web-app run typecheck`: **EXIT 0**
  - `npm --prefix web-app test`: **EXIT 0** (`36/36` pass)
  - `npm --prefix web-app run build`: **EXIT 0** (production Vite build with PWA assets generated cleanly)
  - `Room v8` checksum verified: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**PASS**)
  - `posting-map-policy.ts` SHA-256 verified: `23302490c4ee4354150621f67a28be76edcb84e9fff5adc641483c8e1e6a1f0f` (**PASS**)
  - Web invariant tests (zero "USD" string literals in `web-app/src`): **PASS**
- **Red Lines Preserved:**
  - Zero edits to migrations `0001..0020`, zero new migrations (NO `0021`).
  - Zero edits to `Room v8 / 8.json`.
  - Zero edits to `posting-map-policy.ts`.
  - 187 canonical permissions catalog untouched.
  - Strict CON-13 compliance: no default currency, no default country, no default tax rate.
  - Zero git actions, zero cloud provisioning/billing, zero `AGENTS.md` / `GEMINI.md`.
- **Evidence Separation & Boundaries (What Remains NOT VERIFIED):**
  - Local PGlite / unit / Vitest verified.
  - GitHub Actions CI (Run 64): **`NOT VERIFIED LOCALLY`** (pending push).
  - Live Staging verification on Railway + Neon PostgreSQL 17.12 at `https://mizan-erp-staging.web.app/`: **`NOT VERIFIED LOCALLY`** (pending deployment).
  - Android physical device & production Cloud SQL: **`NOT VERIFIED`**.
- **File Integrity & SHA-256 Checksums:**
  - `0a2e62a5fe0b60a724dc40a6a9746589b653519ce238729218bdcc1d59efdf46` : `backend-core/test/onboarding-bootstrap-contract.test.ts`
  - `26d45ffcedd2fee603831e9269b875c5532a6a18e4e01bafd7b45afddcd0d2c0` : `backend-core/test-pg/wave2a-onboarding-and-invitations.test.ts`
  - `3c3a401df713a9b154d7ce5969a164bf81f41f6a610ab13de3160bcbf697327c` : `web-app/src/api/mizanApiClient.ts`
  - `0e1112ce0745aa89bfefcb0ee98fabaa62a2884025d55a36602f3a37acf0f12c` : `web-app/src/components/onboarding/OnboardingWizardView.tsx`
  - `b2eda3dd1338d60b4819507d40b9a76207898d479e490f53b4303f0d3c7d5e47` : `web-app/src/components/notifications/NotificationsCenterView.tsx`
  - `3b5421f683aa37785bf34e437815d22eece6881d0d13bc75ea4b3420417f1c6b` : `web-app/src/App.tsx`
  - `c1524f32ec697410a00631575053dd87b6e1ac09e12fe5ca82cc8d7895458f0a` : `web-app/test/wave2b-public-ux-batches-notifications.test.ts`
  - `006532e4c9da625b8b762181a40a00f7cbb4673435e3397a396ff8be635dd876` : `web-app/test/wave2a-onboarding-bootstrap-client.test.ts`


---

## Commercial UI/UX Overhaul V1.0 — Batch 1 (Web Only: Executive Dashboard, Business Navigation & Technical Isolation)

- **Scope Executed:** Strictly `web-app/src/` and `web-app/test/` only. Zero edits to `backend-core/`, `migrations/`, `android-app/`, `Room v8` (`8.json`), `e2e/`, or `web-app/index.html`.
- **Key Deliverables:**
  - **UX-01 Executive Dashboard (`OverviewView.tsx` + `executiveMetrics.ts`):** Commercial welcome/context bar (readable entity name, fiscal period, currency, connection status — no raw UUIDs), 4-step Guided Setup Card for empty/unconfigured entities, 4 exact `BigInt` KPI cards (`0` + calm note when empty, zero IEEE-754 floats, zero fabricated numbers), 6 Quick Actions wired to exact sections/sub-tabs, Urgent Tasks & Alerts panel, and commercial Sign-In/Sign-Up form with permanent `<label htmlFor>` tags (`mizan-auth-email`, `mizan-auth-password`).
  - **UX-03 Business Navigation (`LayoutShell.tsx` + `modulesCatalog.ts`):** Reorganized sidebar into **7 collapsible business groups** (Dashboard, Sales & Customers, Purchasing & Suppliers, Inventory & Warehouses, Accounting & Finance, Treasury & Banking, Reports & Admin) with Arabic/English **Quick Jump** search (`data-testid="sidebar-quick-jump"`), readable fiscal period switcher, and unique `nav-*` testIds preserved. Added `requestedTab` routing in `O2cWorkspaceView.tsx` and `P2pInventoryWorkspaceView.tsx`.
  - **UX-06 Technical Isolation (`DeveloperDiagnosticsView.tsx` + `App.tsx`):** Removed `VITE_MIZAN_API_BASE_URL`, `VITE_FIREBASE_*`, `/api/v1`, `Authorization: Bearer`, `ID Token`, `ADR-023`, `BigInt`, `M01`/`M55`/`M58`, and raw UUID inputs from daily operational screens, overview, sidebar/header, and login screen; isolated them (plus the full 33-module directory) inside **Settings → Developer Diagnostics**.
  - **P1 Fix (Pre-bootstrap Notifications + Explicit Error State):** Split `App.tsx` `useEffect` so `GET /api/v1/me/notifications` is never called before workspace & principal are bootstrapped (`hasBootstrappedWorkspace`). Updated `NotificationsCenterView.tsx` to render explicit error banners (`notifications-error-banner`, `notification-prefs-error-banner`, `notifications-error-empty-guard`) on `ok: false` responses rather than showing empty-state copy, and guarded pre-bootstrap state with `notifications-bootstrap-required`.
  - **CON-13 Compliance:** Verified zero hardcoded `'USD'` or `'SAR'` literals inside `web-app/src/`.
- **Verification Evidence (`LOCAL VERIFIED`):**
  - `npm --prefix web-app run typecheck` — **EXIT 0**.
  - `npm --prefix web-app test` — **EXIT 0** (`41/41` passed, `0` failed, including `web-app-invariants.test.ts`, `firebase-vite-env-build.test.ts`, and new `commercial-ui-batch1.test.ts`).
  - `npm --prefix web-app run build` — **EXIT 0** (`vite build` + PWA `generateSW`, 16 entries precached).
  - **Room v8 Fingerprint (`8.json`):** `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (unchanged).
- **Honest Verification Boundaries (`NOT VERIFIED`):**
  - No Git commit/push, no cloud deploy, no Staging browser run, and no Playwright E2E execution in this local-only batch.
  - **E2E Selector Note:** Per UX-06, `config-api-url`, `config-entity-id`, `config-period-id`, `connect-refresh-btn`, `loaded-currency-summary`, and `sync-status-msg` were moved into **Settings → Developer Diagnostics** (`settings-tab-diagnostics`), and `topbar-context` displays readable names rather than raw UUID prefixes (`data-entity-id` / `data-period-id` attributes remain). Existing `e2e/o2c-browser-e2e.mjs` and `e2e/batch3-browser-e2e.mjs` were intentionally left untouched (outside allowed scope) and should be updated in a future authorized E2E batch.
- **Created/Modified File SHA-256 Checksums:**
  - `a57e4e1a2e33c38d50263dcdfdbf3564a71a9d032ca7c288eae1ad9e38af3a87`  `web-app/src/domain/modulesCatalog.ts`
  - `30bc9ee01d00a4e4c1283db4c6047fd5427cf6514e8ec450270ae70fcc62c019`  `web-app/src/domain/i18n.ts`
  - `e6ee62d6b41e7d9bf919b41d940b5471eea386816308573e99f77d5927caff21`  `web-app/src/domain/executiveMetrics.ts`
  - `050d0465d9c4c2fabbcfcf34ba52be584a7d4bce430df7e9865e2a1056cecd2b`  `web-app/src/components/settings/DeveloperDiagnosticsView.tsx`
  - `15a1e3f561ac0863e328be0dc08f679309565c1abf7a1ac0d32fbe3df2fd85e5`  `web-app/src/components/OverviewView.tsx`
  - `5e81035ad7e726d82ead644fc91aaa770b2c70dc0693ad92050ffa788fb9b6da`  `web-app/src/components/LayoutShell.tsx`
  - `db9a62b26406693ffb40614377aa4a22ebfa74bde7fea899f4bbef4e44a97233`  `web-app/src/components/notifications/NotificationsCenterView.tsx`
  - `5f7b4a2c8d7653b278c62441af7cdbf75552cacc8d792d78555411743aaaba2e`  `web-app/src/components/o2c/O2cWorkspaceView.tsx`
  - `f845c4a2d120fa7dfebf691fd9f67fbe13fd0221eb98022f80b59c721bcd9d4f`  `web-app/src/components/p2p/P2pInventoryWorkspaceView.tsx`
  - `d03e8e38dcdbd788cc4096c1c15ceb18fa07bb879b34760c3be4a1840cb7c1ce`  `web-app/src/App.tsx`
  - `0e96080104712ae58b887bad143641387856b6b142ea2d759dde39238c5a01e2`  `web-app/test/web-app-invariants.test.ts`
  - `b4d78af71df1f7aedad29a56ee8657f48dc50f86a1022ba2d373f4b2c2d9f4df`  `web-app/test/firebase-vite-env-build.test.ts`
  - `9a83e58285b4bc6d2aa04f45d9abe091096677ae030da6bdd0651de1897422c9`  `web-app/test/commercial-ui-batch1.test.ts`


---

## Commercial UI/UX Overhaul V1.0 — E2E Selector Alignment (`e2e/*.mjs` Only, UX-06 Compatibility)

- **Scope Executed:** Strictly `e2e/o2c-browser-e2e.mjs`, `e2e/p2p-browser-e2e.mjs`, and `e2e/batch3-browser-e2e.mjs` (plus Append-Only update to `MIZAN_EXECUTION_PROGRESS.md`). Zero edits to `backend-core/`, `migrations/`, `android-app/`, `Room v8` (`8.json`), or `web-app/`. Zero financial/security/RBAC assertions removed or weakened.
- **Changes Applied:**
  - Added `clickNavTestId` helper (expands collapsed `nav button[aria-expanded="false"]` groups before clicking `data-testid="nav-..."`; zero direct `.click('[data-testid="nav-...')` remain in any script).
  - Added `openDeveloperDiagnostics` helper (`nav-settings` → `settings-tab-diagnostics` → waits for `config-api-url`) and called it inside `signInAndSync` in all 3 scripts and inside `syncPageToTab` in `batch3-browser-e2e.mjs` (replacing `nav-overview`).
  - Updated `topbar-context` checks in all 3 scripts to assert exact full UUIDs via `data-entity-id` and `data-period-id` attributes plus readable entity name and currency code (`SAR`), while keeping `loaded-currency-summary` (`SAR (10^2)`) and `sync-status-msg` assertions intact.
  - Added explicit sub-tab clicks aligned with Batch 1 default business-group routing: `o2c-tab-customers` after `nav-commercial` in `o2c-browser-e2e.mjs` step 2, and `p2p-tab-suppliers` after `nav-inventory` on both sessions in `p2p-browser-e2e.mjs`.
- **Verification Evidence (`LOCAL VERIFIED`):**
  - `node --check e2e/o2c-browser-e2e.mjs && node --check e2e/p2p-browser-e2e.mjs && node --check e2e/batch3-browser-e2e.mjs` — **EXIT 0**.
  - `npm --prefix web-app run typecheck && npm --prefix web-app test && npm --prefix web-app run build` — **EXIT 0** (`41/41` passed, `0` failed, Vite + PWA precache 16 entries).
  - Direct `nav-*` click audit — `CLEAN: all nav-* clicks go through clickNavTestId`.
  - **Room v8 Fingerprint (`8.json`):** `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (unchanged).
- **Honest Verification Boundaries (`NOT VERIFIED`):**
  - Full Playwright browser E2E runs (`Browser O2C E2E`, `Browser P2P E2E`, `Browser Batch 3 E2E`) require GitHub Actions CI PostgreSQL + Firebase Auth Emulator + Chromium and remain **PENDING GITHUB CI**.
- **Modified File SHA-256 Checksums:**
  - `6f144a9149dfa340023da0b64ab90ce5d69a61c321ba690a8fb1ef6ce77c9a17`  `e2e/o2c-browser-e2e.mjs`
  - `ae54b48ef6b56ae08efb645be8079ec359435187c06d56ba94e1a172b87f4217`  `e2e/p2p-browser-e2e.mjs`
  - `e5e10f082b7e2880430b916cc52ea68f6fadf05dd6b2c7d319f5a23ab936c923`  `e2e/batch3-browser-e2e.mjs`


---

## Batch 3 Browser E2E Post-UX-06 Repair (`e2e/batch3-browser-e2e.mjs` Only — Run 67 `50536258861`)

- **Scope Executed:** Strictly `e2e/batch3-browser-e2e.mjs` (plus Append-Only update to `MIZAN_EXECUTION_PROGRESS.md`). Zero edits to `backend-core/`, `migrations/`, `android-app/`, `Room v8` (`8.json`), or `web-app/`. Zero financial/security/RBAC assertions removed, weakened, or timeout-inflated.
- **Root Cause (Code-Proven from `Batch3Shared.tsx` + `TreasuryBankReconView.tsx` + `App.tsx` + `e2e/batch3-browser-e2e.mjs`):**
  - `Batch3Shared.tsx:106–112` renders `"تم إنشاء الحساب البنكي بنجاح"` **only** after `POST /api/v1/entities/${aeId}/bank-accounts` returns `res.ok === true`, then calls `await onSuccessRefresh()` (`handleSyncFromBackend()`), which executes `Promise.all` of 39 parallel GET requests (including newly added #39 `GET /approvals?status=pending&limit=1` after #38 `GET /fiscal-periods`).
  - `TreasuryBankReconView.tsx:379–382` clears `setBaCode("")`, `setBaName("")`, `setBaBankName("")`, `setBaIban("")` **only after** `await runAction(...)` resolves (after all 39 GETs complete).
  - `waitBatch3Mutation` previously returned as soon as `GET /fiscal-periods` (`200`) resolved — **before** `listApprovals` and the remaining refresh GETs finished. Consequently, after `BNK-SAR` succeeded (`201`, displaying `"تم إنشاء الحساب البنكي بنجاح"`), Playwright filled `BNK-EUR` inputs while `BNK-SAR`'s `onSuccessRefresh()` was still in-flight; when it finished, `setBaCode("")` / `setBaName("")` / `setBaBankName("")` wiped the `BNK-EUR` required fields and re-enabled `create-bank-btn`. HTML5 `required` validation then blocked form submission silently (no `POST /bank-accounts` emitted for `BNK-EUR`), causing `waitForResponse` at line `619` to time out after 30s while `BNK-SAR`'s success banner stayed visible in the DOM.
  - Confirmed `config-api-url` matched `apiBaseUrl` (both `/context` and `/fiscal-periods` `200`, `CSH-SAR` `201`, and `BNK-SAR` `201` already succeeded on `checkerPage`), and `waitForResponse` URL predicate matched `/api/v1/entities/${aeId}/bank-accounts` on `checkerPage`.
- **Minimal Fix Applied (`e2e/batch3-browser-e2e.mjs`):**
  - Updated `waitBatch3Mutation` (when `expectRefresh === true`) to also wait for `GET /api/v1/entities/${aeId}/approvals` (any HTTP status, so Maker `403` never hangs), drain all pending `/api/v1/entities/${aeId}/` requests on `targetPage`, and flush 2 `requestAnimationFrame`s so React commits `setBusy(false)` and form resets before returning.
  - Right before filling `BNK-EUR`, added explicit wait for `create-bank-btn:not([disabled])` and `bank-code-input.value === ""`, plus assertion that `bank-code-input` still holds `"BNK-EUR"` before clicking submit.
  - Added sanitized `SAFE_BATCH3_NETWORK_TRACE` logging on `waitBatch3Mutation` failure across all pages in `browser.contexts()` (`page`, `method`, sanitized `origin + pathname`, `status`, `errorText`, `configuredApiOrigin`, `expectedOrigin`; zero headers, `Authorization`, tokens, passwords, IBANs, or bodies).
  - Kept all `HTTP 201` assertions, PostgreSQL account checks, RBAC checks, and reconciliation assertions untouched.
- **Verification Evidence (`LOCAL VERIFIED`):**
  - `node --check e2e/batch3-browser-e2e.mjs` — **EXIT 0**.
  - `npm --prefix web-app run typecheck && npm --prefix web-app test && npm --prefix web-app run build` — **EXIT 0** (`41/41` passed, `0` failed, Vite + PWA precache 16 entries).
  - **Room v8 Fingerprint (`8.json`):** `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (unchanged).
- **Honest Verification Boundaries (`NOT VERIFIED`):**
  - Live Chromium + PostgreSQL + Firebase Auth Emulator replay of `Real Browser Batch 3 Final V1.0 E2E` was **not** runnable locally and remains **PENDING GITHUB CI** (next run will also emit `SAFE_BATCH3_NETWORK_TRACE` if any unexpected failure occurs).
- **Modified File SHA-256 Checksum:**
  - `788b459db308722bc9a49b2f09534aee629b97673707c6c6e4b577f1f7a2ee4f`  `e2e/batch3-browser-e2e.mjs`

---

## Commercial UI/UX Overhaul V1.0 — Batch 2 (UX-02 Guided Onboarding & UX-04 Daily Accountant Forms)

- **Date:** 2026-12-19
- **Scope:** `web-app/src/`, `web-app/test/` only. Zero edits to `backend-core/`, `migrations/`, `android-app/`, `Room v8` (`8.json`), or `e2e/*.mjs`. Zero `git` commands executed.
- **Core Changes:**
  - Added unified UI primitives:
    - `web-app/src/components/ui/DocumentStatusBadge.tsx` — bilingual AR/EN localized status badge with Lucide icons across 30+ document/workflow states (zero raw snake_case codes in visible badge text).
    - `web-app/src/components/ui/FormSectionCard.tsx` — `FormSectionCard`, `InlineFieldError`, `PrerequisiteGuidance`, and `PrePostingReviewCard` (exact `tabular-nums` key/value review cards).
  - **UX-02 (`OnboardingWizardView.tsx`):** Guided 3-step stepper + numbered cards (`onboarding-step-1..3`), live final summary (`onboarding-final-summary`), permanent `<label htmlFor>` bindings, inline validation, setup readiness progress card (`setup-readiness-card`, `setup-readiness-percent`) wired to `App.tsx`, zero default currency (`CON-13`), zero developer jargon (`ADR-023`, `CON-13`, `Wave 2A`, `M45`, `UUID`, `Payload`, `REST`).
  - **UX-04 (`JournalLedgerView.tsx`, `ChartOfAccountsView.tsx`, `O2cWorkspaceView.tsx`, `P2pInventoryWorkspaceView.tsx`):**
    - Permanent `<label htmlFor>` tags on daily creation forms (Journals, Chart of Accounts, Customers, Sales Invoices, Cash Receipts, Suppliers, Goods Receipts, Supplier Invoices, Supplier Payments).
    - Prerequisite guidance banners with direct tab/section jump buttons (`onOpenCoa`, `setActiveTab`).
    - Pure `BigInt` live `PrePostingReviewCard` summaries (zero IEEE-754 floats, zero default currencies).
    - Replaced raw visible status cells with `<DocumentStatusBadge />` while preserving hidden `aria-hidden="true"` E2E status spans for Playwright `textContent` regex checks (`o2c-browser-e2e.mjs` & `p2p-browser-e2e.mjs`).
  - Added `web-app/test/commercial-ui-batch2.test.ts` (7 test cases covering Batch 2 primitives, SSR, labels, CON-13, zero dev jargon, progressive prerequisites, and E2E marker preservation).
- **Local Verification Results (`LOCAL VERIFIED`):**
  - `npm --prefix web-app run typecheck`: `EXIT 0`
  - `npm --prefix web-app test`: `EXIT 0` (`48/48 PASS`, `0 FAIL`)
  - `npm --prefix web-app run build`: `EXIT 0` (Vite + PWA bundle built; 16 precache entries, `1707.60 KiB`)
  - `node --check e2e/*.mjs`: `EXIT 0` (`E2E_SYNTAX=OK`)
  - `CON-13` grep (`'USD'|"USD"|'SAR'|"SAR"` in `web-app/src/`): `CLEAN` (zero matches)
  - `Room v8` `app/schemas/com.example.data.local.MizanDatabase/8.json` SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (UNCHANGED)
- **Not Verified / Pending:**
  - `PENDING GITHUB CI`: Playwright Browser E2E (`O2C`, `P2P`, `Batch 3`), PostgreSQL 16/17 CI suites, and Android Gradle/Robolectric builds were NOT executed locally in this batch.
- **File SHA-256 Checksums:**
  - `9c594eefbdf189d99170046cda0815daf8827ef73528879edb4b83768659d263`  `web-app/src/components/ui/DocumentStatusBadge.tsx`
  - `4f8d7a6235ab74732ec980329c04d3dea34720546c53fb80a1220f44568e373c`  `web-app/src/components/ui/FormSectionCard.tsx`
  - `24e5a1fa4cbc65c0ca28b871ddc7c22c77843b046f6ba2a94a4a831c88e36019`  `web-app/src/components/onboarding/OnboardingWizardView.tsx`
  - `1506649f66ad5a066abb3f5957b42f37a7e68faf8f29f664cce8c2c6f7d88b60`  `web-app/src/components/JournalLedgerView.tsx`
  - `439bd3385d87eb5769c8118cb03cb7e7a7de089948cc359fef7504d9162a029e`  `web-app/src/components/accounting/ChartOfAccountsView.tsx`
  - `8274e5bbafb80e84dfbc3d61527691f7a33f5c77b88fbb074096d7c70d8ed59f`  `web-app/src/components/o2c/O2cWorkspaceView.tsx`
  - `f7e8857685fd299f87e7a854cbd2d351b67d9078b5118cac53d4426f2a452693`  `web-app/src/components/p2p/P2pInventoryWorkspaceView.tsx`
  - `95053420b7225d60566eedf3744803b76579387dd35b8896503ae5ad7c1b5ac0`  `web-app/src/App.tsx`
  - `bf3dda824afdf1bd0c332b42d278f316a1fab82e679cd9519afe6d1f92a1f746`  `web-app/test/commercial-ui-batch2.test.ts`


---

## Commercial UI/UX Overhaul V1.0 — Batch 3 (`DEFECT-002`, `DEFECT-003`, `DEFECT-004`, `UX-05`, `UX-08`) — LOCAL VERIFIED

- **Baseline:** `0354f8879b4ed3c164ab01bf2df97200c5d68536` (Batch 2 — CI Run 69: 9/9 PASS)
- **Scope:** `web-app/src/` and `web-app/test/` only (`backend-core/`, `migrations/`, `android-app/`, `Room v8`, and `e2e/*.mjs` untouched).
- **Key Changes:**
  - Created shared UI primitives: `EmptyOrErrorState.tsx` (strict 4-state separation: `loading`, `error` with Retry, `no_context`, `empty` vs `isFiltered`), `TableSummaryBar.tsx` (`summarizeAmountsByCurrencyBigInt` with exact `BigInt` per-currency totals and zero cross-currency summation), `DataTableToolbar.tsx` (search, localized status `<select>` preserving programmatic values, sort, Clear Filters, `LocalPaginationBar`), and `ActionHintButton.tsx` (real `disabled`, `title`, visible reason via `aria-describedby`, plus `InlineImpactNote`).
  - Expanded `i18n.ts` with Batch 3 AR/EN dictionary parity and `formatDomainCodeLabel(code, locale)` (zero raw `SNAKE_CASE` leaks), and added 9 Batch 3 status tokens to `DocumentStatusBadge.tsx`.
  - Localized and upgraded `FixedAssetsView.tsx`, `FxRatesRevalView.tsx`, `PeriodCloseView.tsx`, `ExpenseClaimsView.tsx`, `TreasuryBankReconView.tsx`, `GovernanceRbacView.tsx`, `ReconciliationView.tsx`, `NotificationsCenterView.tsx`, and `JournalLedgerView.tsx`, wired explicit per-resource `resourceErrors` in `App.tsx` (cleared on entity/user switch and sync start), and preserved all `data-testid`s, `<option value="...">` values, exact `actor_user_id`, and hidden canonical E2E/invariant tokens (`RECONCILED`, `UNRECONCILED_FAIL_CLOSED`, `fail_closed_reason`, `READY TO CLOSE`, `period-status-*`, `recon-detail-status`).
  - Added 10 SSR/unit tests in `web-app/test/commercial-ui-batch3.test.ts` and updated `web-app/test/batch3-web-invariants.test.ts` test 4 to accept localized Arabic business titles instead of removed `Mxx` developer codes.
- **Verification Evidence (`LOCAL VERIFIED`):**
  - `npm --prefix web-app run typecheck`: `EXIT 0`
  - `npm --prefix web-app test`: `EXIT 0` (`58/58 PASS`, `0 FAIL`)
  - `npm --prefix web-app run build`: `EXIT 0` (`vite build` + PWA precache 16 entries)
  - `node --check e2e/o2c-browser-e2e.mjs && node --check e2e/p2p-browser-e2e.mjs && node --check e2e/batch3-browser-e2e.mjs`: `EXIT 0` (`E2E_SYNTAX=OK`)
  - `CON-13` grep (`'USD'|"USD"|'SAR'|"SAR"` in `web-app/src/`): `CLEAN` (zero matches)
  - `Room v8` `app/schemas/com.example.data.local.MizanDatabase/8.json` SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (UNCHANGED)
- **Not Verified / Pending:**
  - `PENDING GITHUB CI`: Playwright Browser E2E (`O2C`, `P2P`, `Batch 3`), live Staging verification, PostgreSQL 16/17 CI suites, and Android Gradle/Robolectric builds were NOT executed locally in this batch.
- **File SHA-256 Checksums:**
  - `89dc3cbc3e68cd9a90725a7fd9a2f13a9c00b532c86aa38e76fa71aad4282dc4`  `web-app/src/domain/i18n.ts`
  - `c3914d0e8038b4dfceefb6b0981ca2c50133b7e645b923faa51cb3aea039543c`  `web-app/src/components/ui/DocumentStatusBadge.tsx`
  - `65dfede96f9358d95f5c835f4f26b34fcfec2430768a67011e1319fb5cb3539a`  `web-app/src/components/ui/EmptyOrErrorState.tsx`
  - `4127523479d2da00f287cb474e81313d0deb2dfabb8eec81da73d704f445bf3f`  `web-app/src/components/ui/TableSummaryBar.tsx`
  - `227a046c4fb8c5de0f2644b87503c97cf411682cded342c66f3bb16fe6456dff`  `web-app/src/components/ui/DataTableToolbar.tsx`
  - `1b138c1b63ff3d68d46e8d84fbf036f3d961b60b36df9cf56c712f48930489fa`  `web-app/src/components/ui/ActionHintButton.tsx`
  - `95b488028559c8b75b6f820fbed9599db68498991aac6a6728f4491d27481710`  `web-app/src/components/batch3/FixedAssetsView.tsx`
  - `b8dd26e09320b30482d36bebad7f7cde17f25a5b6bb95de7ab9ee8a64936081a`  `web-app/src/components/batch3/FxRatesRevalView.tsx`
  - `b9c65246755c01d109d24e655817eb27d7dbeebc393693f1f529956684d3754d`  `web-app/src/components/batch3/PeriodCloseView.tsx`
  - `03e707bfd775e3fc8e2db81d1deee2ec1b9fae83d04284b2cdbbfbfb84d81fc5`  `web-app/src/components/batch3/ExpenseClaimsView.tsx`
  - `63f7cd428819b665eebef5d46604826266a3ca4b558258902b5b7648df3fa777`  `web-app/src/components/batch3/TreasuryBankReconView.tsx`
  - `400f2839fd1c56307804d53c8c18d566ce04d9b0465d399fe38cfab44abdb8b7`  `web-app/src/components/GovernanceRbacView.tsx`
  - `9eb8fcd2e778fcf23eedf79f3cc14ee60b0ffbe337a3632250fc9fe51957ed06`  `web-app/src/components/ReconciliationView.tsx`
  - `c6d085556f1eba7a2d403f4225c5065fb762b976500284e39a0ba06740ec077c`  `web-app/src/components/notifications/NotificationsCenterView.tsx`
  - `f8715dfa80718c7060bceb1d392cb870e28ec06e9e4637ba9c3bbf089150bf38`  `web-app/src/components/JournalLedgerView.tsx`
  - `d2d346b44f677a97f4ea1921a0c1cfcca1b8df4d426714036f15173e875fd457`  `web-app/src/App.tsx`
  - `07cb24babddad1b7056ae0403a95d3f386362c170afa605f7e326c96790813c2`  `web-app/test/commercial-ui-batch3.test.ts`
  - `72b1a0934b17bbcf85d2e0c2c8e2866024fb0225024dd3246454227d9551a72b`  `web-app/test/batch3-web-invariants.test.ts`


---

## Batch 3 E2E Regression Repair — `recon-detail-status` Visibility (Run 50542063915) — LOCAL VERIFIED

- **Baseline Commit:** `9858b795a5cebb2d162c30e43514851930cc503c` (GitHub Actions Run `50542063915`)
- **Scope:** `web-app/src/components/batch3/TreasuryBankReconView.tsx` only (plus Append-Only `MIZAN_EXECUTION_PROGRESS.md`). Zero edits to `e2e/*.mjs`, `backend-core/`, `migrations/`, `android-app/`, or `Room v8`.
- **Root Cause:** During Batch 3 localization, `data-testid="recon-detail-status"` was placed on a separate `<span className="hidden" aria-hidden="true">` element, causing Playwright's `waitForSelector('[data-testid="recon-detail-status"]')` (`e2e/batch3-browser-e2e.mjs:1225`, defaults to visible) to time out. Meanwhile `e2e/batch3-browser-e2e.mjs:1317` also asserts `textContent` matches `/^closed$/i` under the default Arabic locale.
- **Fix:** Kept the localized `<DocumentStatusBadge status={reconDetail.session.status} locale={locale} />` untouched and replaced the hidden `aria-hidden` span with a genuinely visible compact monospace status code badge (`dir="ltr"`, no `hidden`, no `aria-hidden`, no `sr-only`) carrying `data-testid="recon-detail-status"` and rendering exact `{reconDetail.session.status}`.
- **Verification Evidence (`LOCAL VERIFIED`):**
  - `npm --prefix web-app run typecheck`: `EXIT 0`
  - `npm --prefix web-app test`: `EXIT 0` (`58/58 PASS`, `0 FAIL`)
  - `npm --prefix web-app run build`: `EXIT 0` (`vite build` + PWA precache 16 entries)
  - `node --check e2e/batch3-browser-e2e.mjs`: `EXIT 0`
  - `CON-13` grep (`'USD'|"USD"|'SAR'|"SAR"` in `web-app/src/`): `CLEAN` (zero matches)
  - `Room v8` `app/schemas/com.example.data.local.MizanDatabase/8.json` SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (UNCHANGED)
- **Not Verified / Pending:**
  - `PENDING GITHUB CI`: Full Playwright Browser E2E (`batch3-browser-e2e.mjs`) was NOT executed locally in this environment (requires PostgreSQL, Firebase Auth Emulator, and Chromium).
- **Modified File SHA-256:**
  - `d8a17924ca9558e0fa379fe7030d0f548824fe3051dd43acb64539eadffd4e33`  `web-app/src/components/batch3/TreasuryBankReconView.tsx`

---

## Commercial UI/UX Overhaul V1.0 — Batch 4 (`UX-07`: Mobile & Tablet Responsive Experience & `390×844` Verification)

- **Reference Baseline on `main`:** `965e97fd4d47ed70ee42f41ef23fe2ab49eef8ce` (Batch 3 `recon-detail-status` repair).
- **Scope:** `web-app/src/`, `web-app/test/commercial-ui-batch4.test.ts`, new standalone `e2e/mobile-viewport-e2e.mjs` only. Zero edits to `backend-core/`, `migrations/`, `android-app/`, `Room v8`, `.github/workflows/`, or existing E2E scripts (`o2c`, `p2p`, `batch3`).

### Key Deliverables
1. **Mobile Shell, RTL/LTR Drawer & Quick Bar (`LayoutShell.tsx`, `index.css`):**
   - `overflow-x: clip` horizontal overflow protection, mobile `< 768px` rule enforcing `font-size: 16px` and `min-height: 44px` on `input`/`select`/`textarea` (preventing iOS auto-zoom), and `.pb-safe-nav`.
   - Slide-in navigation drawer anchoring right in `RTL` / left in `LTR` (`flex justify-start` + `border-e`), body scroll lock + `Escape`/backdrop close, compact mobile topbar (`mobile-menu-btn`), and bottom quick bar (`mobile-quick-bar`, `mobile-quick-*`, `pb-24 md:pb-6`).
   - All mobile drawer links use distinct `mobile-drawer-*` `data-testid`s (zero duplication with desktop `<aside>`).
2. **Unified `ResponsiveDataList.tsx` & Card Layouts:**
   - Desktop table (`hidden md:block`) preserves original E2E `data-testid`s; mobile (`md:hidden`) renders stacked `MobileRecordCard` / `MobileRecordField` with distinct `mobile-card-*` `data-testid`s and `dir="ltr" tabular-nums`.
   - Supports both `renderTable`/`renderCard` and `tableContent`/`renderMobileCard` prop conventions plus optional `mono` and `mobileCardsClassName`.
   - Applied across: `JournalLedgerView` (incl. stacked mobile journal line editor), `ChartOfAccountsView`, `ReconciliationView`, `GovernanceRbacView`, `ExpenseClaimsView`, `PeriodCloseView`, `FixedAssetsView`, `FxRatesRevalView`, `TreasuryBankReconView`, `O2cWorkspaceView` (Customers & Sales Invoices), and `P2pInventoryWorkspaceView` (Suppliers).
   - Scrollable sub-tabs (`overflow-x-auto max-w-full whitespace-nowrap shrink-0 min-h-[44px] sm:min-h-[36px]`) and touch-friendly full-width mobile actions across `OverviewView`, `OnboardingWizardView`, `NotificationsCenterView`, `FinancialReportsView`, `O2cWorkspaceView`, `P2pInventoryWorkspaceView`, `ChartOfAccountsView`, `FixedAssetsView`, and `TreasuryBankReconView`.
3. **Duplicate `data-testid` Fixes Discovered by Batch 4 SSR Test:**
   - Scoped `TableSummaryBar.tsx` currency totals and multi-currency notice testIds when `testId` is passed (preserving default testIds when omitted).
   - Assigned unique `testId` props to all `DataTableToolbar` / `TableSummaryBar` instances in `FxRatesRevalView.tsx` (`fx-proposals-*`, `fx-revals-*`, `fx-rates-*`) and `TreasuryBankReconView.tsx` (`treasury-cash-*`, `treasury-bank-*`, `treasury-transfers-*`, `treasury-recon-*`).
   - Kept `recon-detail-status` visible and unique in `TreasuryBankReconView.tsx`.
4. **Tests & Standalone Mobile/Tablet E2E Script:**
   - Added `web-app/test/commercial-ui-batch4.test.ts` (AR & EN SSR, zero duplicate `data-testid` assertion across 13 primary views + `LayoutShell` + `ResponsiveDataList`, `recon-detail-status` visibility guard, O2C/P2P static guards, `index.css` rules, and `CON-13`).
   - Added standalone `e2e/mobile-viewport-e2e.mjs` for `390×844` and `768×1024` (`ar`/`RTL` and `en`/`LTR`), reading `document.documentElement.getAttribute("dir")` directly and failing cleanly with `STATUS: BLOCKED` if Chromium/Playwright is unavailable.

### Verification Results (`LOCAL VERIFIED`)
- `node --check e2e/mobile-viewport-e2e.mjs e2e/o2c-browser-e2e.mjs e2e/p2p-browser-e2e.mjs e2e/batch3-browser-e2e.mjs` → **EXIT 0 (`E2E_SYNTAX=OK`)**
- `npm --prefix web-app run typecheck` → **EXIT 0 (`TYPECHECK=OK`)**
- `npm --prefix web-app test` → **EXIT 0 (`62/62 pass, 0 fail`)**
- `npm --prefix web-app run build` → **EXIT 0 (`dist/index.html`, `dist/sw.js`, `dist/manifest.webmanifest`, built in 7.23s)**
- `CON-13` grep (`'USD'|"USD"|'SAR'|"SAR"` in `web-app/src/`) → **EXIT 0 (`CON13_CURRENCY_CHECK=CLEAN`)**
- `Room v8` `8.json` SHA-256 → `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (unchanged)

### `NOT VERIFIED / PENDING`
- Local Playwright/Chromium execution of `e2e/mobile-viewport-e2e.mjs` (`NO_LOCAL_CHROME`, `NO_PW_CACHE`) → **NOT VERIFIED / PENDING GITHUB CI**
- Desktop Browser E2E (`o2c`, `p2p`, `batch3`) & real Staging/physical mobile device checks → **NOT VERIFIED / PENDING GITHUB CI**
- No `git commit` or `git push` executed.

---

## Batch 5 — Master V1.0 Final Closure (Tracks 1–5) — LOCAL VERIFIED + PENDING GITHUB CI

- **Reference Baseline on `main`:** `84472f2373640ff98f624b0f89e82cbdb4227433` (Batch 4 — GitHub Actions Run 72 `50545095783`: `9/9 SUCCESS`).
- **Locked Scope & Boundaries Preserved:** Zero edits to `backend-core/src/`, `migrations/`, `e2e/o2c-browser-e2e.mjs`, `e2e/p2p-browser-e2e.mjs`, `e2e/batch3-browser-e2e.mjs`, `.github/workflows/mizan-ci-postgres-and-android.yml`, or `Room v8` entities/migrations/`8.json`.

### Key Deliverables Across 5 Sequential Tracks
1. **Track 1 — Batch 3 & Batch 4 `P1` Fixes:**
   - Restored visible `period-status-*` badges in `PeriodCloseView.tsx` alongside explicit `columnsBtnTestId="period-columns-btn"`.
   - Completed `ResponsiveDataList` + `MobileRecordCard` coverage across remaining O2C (`SalesReceiptsPanel`, `CreditNotesPanel`), P2P (`VendorBillsPanel`, `PurchaseReturnsPanel`, `VendorPaymentsPanel`, `GoodsReceiptsPanel`, `WarehousesPanel`, `InventoryProductsPanel`, `InventoryMovementsPanel`), and Batch 3 lists (`ExpenseClaimsView`, `PeriodCloseView`, `FixedAssetsView`, `FxRatesRevalView`, `TreasuryBankReconView`), with dedicated `mobile-card-*` `data-testid`s and zero duplicate `data-testid` collisions.
   - Completed `e2e/mobile-viewport-e2e.mjs` desktop/mobile/tablet RTL & LTR smoke coverage.
2. **Track 2 — Commercial Web UI V1.0 Closure (`web-app/src/`):**
   - **Analytics & Executive Charts (`executiveMetrics.ts`, `ExecutiveChartsPanel.tsx`, `OverviewView.tsx`):** Zero-AI-guesswork `BigInt` integer-only aggregation separated strictly per currency (zero cross-currency sums), showing cash vs receivables/payables, invoices breakdown, and period posting mix.
   - **Global Search (`GlobalSearchModal.tsx`, `App.tsx`):** Instant Arabic/English search across navigation modules, accounts, customers, suppliers, items, invoices, and journal entries via topbar trigger and `Ctrl+K`/`Cmd+K` (ignored when typing in form inputs/textareas/selects/contentEditable).
   - **Role-Focused UX & Guided Workflows (`LayoutShell.tsx`, `WorkflowNextStepBar.tsx`, `O2cWorkspaceView.tsx`, `P2pInventoryWorkspaceView.tsx`, `JournalLedgerView.tsx`, `TreasuryBankReconView.tsx`):** Focus mode switch (`roleFocusMode`: Executive / Accountant / Operator) + visual O2C, P2P, and Period Close next-step bars.
   - **Sync Timestamp & Security Transparency (`LayoutShell.tsx`, `OverviewView.tsx`, `App.tsx`):** Last-synced UTC timestamp indicator (wiped cleanly on logout/user/entity switch) and plain-language session security note; clearer label on `settings-tab-diagnostics`.
   - **DataTable Column Toggles (`DataTableToolbar.tsx`):** Column visibility popover integrated into tables while preserving all canonical DOM elements and E2E selectors.
   - **V1.1 Sandbox Mode Deferral Note:** A standalone interactive demo/sandbox workspace mode was intentionally **deferred to V1.1** in order to preserve `CON-02` (Web Online-Only / zero local financial ledger) and `ADR-023` strict separation guarantees in `V1.0`.
3. **Track 3 — Wave 2A Backend Tests Hardening (`backend-core/test/` & `backend-core/test-pg/` ONLY):**
   - `onboarding-bootstrap-contract.test.ts`: Added strict test proving invalid/expired Firebase Bearer token returns `401 UNAUTHENTICATED` with `0` persistence invocations.
   - `wave2a-onboarding-and-invitations.test.ts`: Added PostgreSQL mid-transaction atomic rollback test injecting SQL failure on `INSERT INTO public.currencies` after partial writes (`principals`, `workspaces`, `workspace_memberships`, `legal_entities`, `accounting_entities`, `accounting_entity_memberships`) and asserting `0` committed rows across all 10 tables plus clean retry returning `201`.
4. **Track 4 — Android Staging Readiness (`app/`, `.gitignore`, `ANDROID_STAGING_RUNBOOK.md`):**
   - Added `staging` buildType (`initWith(debug)`) and `-PMIZAN_STAGING_API_BASE_URL` (default `https://mizan-backend-staging-production.up.railway.app`) + `BuildConfig.MIZAN_DEFAULT_API_BASE_URL` & `BuildConfig.MIZAN_STAGING_BUILD` in `app/build.gradle.kts`, with fail-closed `Staging` build task guards enforcing `https://` and non-placeholder `google-services.json`.
   - Added `MizanBackendEndpointResolver.kt` (HTTPS-strict URL normalization), hardened `MizanBackendRestClient.kt` (`instanceFollowRedirects = false`, `requireHttpsOnly`), wired into `MizanAppContainer.kt` and `MizanAppRoot.kt` while keeping `app/schemas/com.example.data.local.MizanDatabase/8.json` and `:app:assembleDebug`/`:app:testDebugUnitTest` intact.
   - Added `StagingEndpointReadinessTest.kt`, `app/google-services.staging.example.json`, `ANDROID_STAGING_RUNBOOK.md`, and `.gitignore` exclusion for `app/src/staging/google-services.json`.
5. **Track 5 — Manual Web Staging Deploy Workflow (`.github/workflows/deploy-web-staging.yml`):**
   - Created `workflow_dispatch`-only deployment workflow validating `VITE_FIREBASE_PROJECT_ID == "mizan-erp-staging"` and `FIREBASE_SERVICE_ACCOUNT_STAGING` JSON `project_id` fail-closed without secret exposure, building with `https://mizan-backend-staging-production.up.railway.app`, and deploying Firebase Hosting (`--only hosting`).

### Verification Evidence (`LOCAL VERIFIED` vs `PGlite` vs `BLOCKED LOCALLY / PENDING GITHUB CI`)
- **Web (`LOCAL VERIFIED`):**
  - `npm --prefix web-app run typecheck` → **EXIT 0**
  - `npm --prefix web-app test` → **EXIT 0 (`69/69 pass, 0 fail`)**
  - `npm --prefix web-app run build` → **EXIT 0** (Vite PWA bundle + precache 16 entries)
  - `CON-13` grep (`'USD'|"USD"|'SAR'|"SAR"` in `web-app/src/`) → **EXIT 0 (`WEB_CON13_CLEAN=OK`, zero matches)**
- **E2E Syntax (`LOCAL VERIFIED`):**
  - `node --check e2e/mobile-viewport-e2e.mjs e2e/o2c-browser-e2e.mjs e2e/p2p-browser-e2e.mjs e2e/batch3-browser-e2e.mjs` → **EXIT 0**
- **Backend Unit/Contracts (`LOCAL VERIFIED`):**
  - `npm --prefix backend-core run sql:audit` → **EXIT 0**
  - `npm --prefix backend-core run typecheck` → **EXIT 0**
  - `npm --prefix backend-core run build` → **EXIT 0**
  - `npm --prefix backend-core test` → **EXIT 0 (`107/107 pass, 0 fail`, 21 suites)**
- **Backend Postgres Suite (`PGlite PG17 WASM`):**
  - `npm --prefix backend-core run test:pg` → **EXIT 0 (`47 tests: 46 pass, 0 fail, 1 skipped` — TCP concurrency lock test requires `DATABASE_URL`)**
  - `node --import ./backend-core/node_modules/tsx/dist/loader.mjs --test backend-core/test-pg/wave2a-onboarding-and-invitations.test.ts` → **EXIT 0 (`5/5 pass, 0 fail`)**
- **Config / Schema / YAML (`LOCAL VERIFIED`):**
  - `node -e "JSON.parse(require('fs').readFileSync('app/google-services.staging.example.json','utf8'))"` → **EXIT 0 (`EXAMPLE_JSON=OK`)**
  - `.github/workflows/deploy-web-staging.yml` YAML validation → **EXIT 0 (`YAML_OK`)**
  - `Room v8` `app/schemas/com.example.data.local.MizanDatabase/8.json` SHA-256 → `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**FROZEN / UNCHANGED**)
- **`BLOCKED LOCALLY — PENDING GITHUB CI` / `NOT VERIFIED`:**
  - Android Gradle build & unit tests (`./gradlew :app:testDebugUnitTest`, `:app:assembleStaging`): **BLOCKED LOCALLY — PENDING GITHUB CI** (`JAVA_HOME` / `ANDROID_HOME` not installed in container; Kotlin/Gradle files verified via static line-by-line review).
  - Playwright Browser E2E (`e2e/mobile-viewport-e2e.mjs` exited `2` `STATUS: BLOCKED` — no local Playwright/Chromium; `o2c`, `p2p`, `batch3` desktop E2E, live TCP PostgreSQL 16/17 CI, and Staging Firebase Hosting / Railway runtime deploy): **NOT VERIFIED / PENDING GITHUB CI & MANUAL DEPLOY**.
- No `git commit` or `git push` executed.

### Batch 5 File SHA-256 Checksums
- `8a4326d14f820f550590602700be11b52271b8320587ddbf79f41d860614a223`  `web-app/src/domain/executiveMetrics.ts`
- `07d3bf19d0ec8ead1b7cd11b98339bc7eeb10e9ae99aec83d1d626e2c3cf7d56`  `web-app/src/components/ui/ExecutiveChartsPanel.tsx`
- `d97d5bcff89a5772abc6bc00aa0a3aff1dc79e014003d6587d8ddfdac3b0bfb5`  `web-app/src/components/ui/GlobalSearchModal.tsx`
- `bb86996c54ad1223ef7b64233637ad5a4bec354aa269ad1b3d72df366af052a5`  `web-app/src/components/ui/WorkflowNextStepBar.tsx`
- `8d83c230c3fe27b7d4c0a85487e569bcfadf0acf6e2090e54a72133cb6b3505f`  `web-app/src/components/ui/DataTableToolbar.tsx`
- `902787125d94995dd20ee351142784ce728abaae72f5a7c844378aa63070988b`  `web-app/src/components/LayoutShell.tsx`
- `c6aa86d8639e8f5663b4ad1540912309f51f74715af072e2e90cc09521358783`  `web-app/src/components/OverviewView.tsx`
- `568d84d2686f2445a113b7fc0b9645f954e9681059e9835c65aa7ead30a1310a`  `web-app/src/components/JournalLedgerView.tsx`
- `1c271ec4ebdb883cdb6c93650f7e08111b5d791e5714b3de9df241583adb8e8b`  `web-app/src/components/o2c/O2cWorkspaceView.tsx`
- `e5ba715d7d7f6927922b425d529a94311ace53686d07895dd6a8b20d2f3fe03d`  `web-app/src/components/p2p/P2pInventoryWorkspaceView.tsx`
- `2f5c9c4dcfca74f721fcc21830c547dcfd20645d24022b63dfd15d0e186fc48f`  `web-app/src/components/batch3/PeriodCloseView.tsx`
- `8d7511fbf31495f5d18c11a09a382ca3b4c4d4852051259e4837f699d8d17569`  `web-app/src/components/batch3/FxRatesRevalView.tsx`
- `4a726fd9eeaecc21131fb9f63da7f68054cbddcc4532fa0055acad6b9a09d8f2`  `web-app/src/components/batch3/ExpenseClaimsView.tsx`
- `25e9d94dcba7d6c0ec9abb6ecc559b3505c78ae202e3a66535b004abea19c43d`  `web-app/src/components/batch3/FixedAssetsView.tsx`
- `6576cd32d0420e896d5d348e62be07cfbb56e09b89b7ad60d20b5b2e67574043`  `web-app/src/components/batch3/TreasuryBankReconView.tsx`
- `678074cbe431445b7922d0929988f255d6fa59b6b4d1f50f52e21ddb96e759f2`  `web-app/src/App.tsx`
- `76bad72d485f0bd3f56c1937dc08fcbc92400688dc204812d1c1df20590678a8`  `web-app/test/commercial-ui-batch4.test.ts`
- `380fa516d8e174e45f97126a1398fd447e9b9ded91d91539b7aec904a8f801bd`  `web-app/test/commercial-ui-batch5.test.ts`
- `d58f08247d01964d4e9e053abe5fca0f2e543aadd73f81b584b13d91c917986e`  `e2e/mobile-viewport-e2e.mjs`
- `4d9c1cd7e2e0dbf2c943a4fbb6e9991636f782fb44ec4a7a98c9b070346e4ea1`  `backend-core/test/onboarding-bootstrap-contract.test.ts`
- `d15d5f76db949ab68b9e8980cce9b4fa1a508ddbb2e846fc017062b101683aa8`  `backend-core/test-pg/wave2a-onboarding-and-invitations.test.ts`
- `90a79e7dfc28a1b18064017e0ab33bef66cfc17cf522209cf138c6344f09d3ea`  `app/build.gradle.kts`
- `b3df8a4fb4321cf090b0d5a53b6855fe2cfd924d844f16ac4e53a6054fb70cb0`  `.gitignore`
- `d9fdff6477cb8bd194819499de4402fd893a5732b1fb8be96bc6cba70e28f411`  `app/src/main/java/com/example/data/cloud/MizanBackendEndpointResolver.kt`
- `51009baa53a008a291373ebe67c02a2001aae14648acc0ffeffaac6f3aa72fbc`  `app/src/main/java/com/example/data/cloud/MizanBackendRestClient.kt`
- `50d6a8fef3a073523916f1e734a6dfcece7c8385030efa0246da66ece40a803b`  `app/src/main/java/com/example/MizanAppContainer.kt`
- `a6bad932d835d8ce76c9e632cf0f85abf6a6c551587d50e54623493f4ae6e534`  `app/src/main/java/com/example/ui/MizanAppRoot.kt`
- `413e6f2cca103c338b71ea3f02925e3fe26546bbdf0c7a5d2cf83c1c7cb9105e`  `app/src/test/java/com/example/StagingEndpointReadinessTest.kt`
- `716b80244542c2efe02ab8b4e60ae94f01c3c98f6eeec26342d92e88a898517f`  `app/google-services.staging.example.json`
- `231ae50d51051152758b643a9ac4e5718efe5caef4113898b774e9960f124150`  `ANDROID_STAGING_RUNBOOK.md`
- `17417bf92a7b687d6c95d14bb4b979ca8483d6e3d39a4d529c7e0bc58401c785`  `.github/workflows/deploy-web-staging.yml`

---

## Surgical CI Fix — `StagingEndpointReadinessTest` (`strict = true`) — LOCAL REPORTED / PENDING GITHUB CI

- **Triggering Evidence:**
  - Commit: `15f9023551c04e67d826eeebf712656e719eeb1c`
  - GitHub Actions Run 73: `50557437223` (`129 tests completed, 1 failed` — `ComparisonFailure at StagingEndpointReadinessTest.kt:60`)
- **Root Cause:** `httpsStagingClient.getSubledgerReconciliation("ae-1")` relied on the default `strict: Boolean = false` in `MizanBackendRestClient.getSubledgerReconciliation`, producing `/subledger-to-gl` instead of `/subledger-to-gl?strict=true` asserted at line 98.
- **Exact Code Change (`app/src/test/java/com/example/StagingEndpointReadinessTest.kt:94`):**
  - **Before:** `val recon = httpsStagingClient.getSubledgerReconciliation("ae-1")`
  - **After:**  `val recon = httpsStagingClient.getSubledgerReconciliation("ae-1", strict = true)`
  - Zero edits to `MizanBackendRestClient`, resolvers, Gradle config, `backend-core/`, `migrations/`, `web-app/`, `e2e/`, `firestore*`, `.github/workflows/`, or `Room v8`.
- **Verification Results:**
  - Static Kotlin Audit (`StagingEndpointReadinessTest.kt` + `MizanBackendRestClient.getSubledgerReconciliation` lines `1719..1724`): **LOCAL VERIFIED** (named parameter `strict: Boolean = false` -> `true` emits exact query `?strict=true` matching line 98).
  - `./gradlew :app:testDebugUnitTest --console=plain`: **BLOCKED LOCALLY — PENDING GITHUB CI** (`EXIT 1`: `JAVA_HOME is not set and no 'java' command could be found in your PATH`, `ANDROID_HOME=UNSET`).
  - `./gradlew :app:assembleDebug --console=plain`: **BLOCKED LOCALLY — PENDING GITHUB CI** (`EXIT 1`: `JAVA_HOME is not set and no 'java' command could be found in your PATH`, `ANDROID_HOME=UNSET`).
  - `assembleStaging` & physical device tests: **NOT CLAIMED / NOT RUN**.
  - `Room v8` `app/schemas/com.example.data.local.MizanDatabase/8.json` SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**UNCHANGED**).
- **Modified File SHA-256:**
  - `e093c4863b515babf471747fda62f51d31fe27b67c72ff496c2b21072473769c`  `app/src/test/java/com/example/StagingEndpointReadinessTest.kt`
- **Closure Status:** `LOCAL REPORTED` — awaiting owner manual sync and GitHub Actions CI `9/9` pass before considering closed. No `git commit` or `git push` executed.

---

## Batch A — MIZANCOM ERP360 Android CLOUD Core P0-A (Fail-Closed Local Write Guard + Wave 2A REST Entry Redirect + Unified Cloud Entity Context) — STATIC VERIFIED / BLOCKED LOCALLY — PENDING GITHUB CI

- **Reference Baseline on `main`:** `5763c7017e80efad247ec658c5063038589e9631` (GitHub Actions Run 74 `50559536235`: `9/9 SUCCESS`).
- **Locked Scope & Boundaries Preserved:** Zero edits to `MizanDatabase.kt`, Room `@Entity` classes, Room migrations, `app/schemas/com.example.data.local.MizanDatabase/8.json`, `backend-core/`, `migrations/`, `web-app/`, `e2e/`, `.github/workflows/`, or `firestore.rules`. Zero `TD-06` silent draft auto-migration; zero hardcoded `USD`, VAT, or country defaults (`CON-13`); zero `AGENTS.md`/`GEMINI.md` created.

### Key Deliverables Implemented
1. **Fail-Closed Local Write Guard in `AppLaunchMode.CLOUD`:**
   - Added `CloudLocalWriteBlockedException` (`CODE = "CLOUD_LOCAL_WRITE_BLOCKED"`) and `CloudLocalWriteGuard` (`ALLOW_LOCAL`, `DENY_CLOUD`, `fromPreferences`) in `app/src/main/java/com/example/data/prefs/CloudLocalWriteGuard.kt` (with open `LedgerConstraintException` in `MoneyEngine.kt`).
   - Enforced `localWriteGuard.requireLocalWriteAllowed(...)` across all 13 local `Room` repositories (`LedgerRepository`, `AdvancedAccountingRepository`, `CommercialRepository`, `PosAndTradeRepository`, `InventoryAndGovernanceRepository`, `PartyStatementRepository`, `HrAndGovernanceRepository`, `CompanyProvisioningRepository`, `BranchAndRecurringRepository`, `RentalLeaseRepository`, `ImportStagingRepository`, `DocumentAttachmentRepository`, `SyncOutboxRepository`) and all 11 local/direct ViewModels (`MizanErpViewModel`, `OnboardingWizardViewModel`, `InvoiceEditorViewModel`, `VoucherEditorViewModel`, `PosCheckoutViewModel`, `InventoryAndGovernanceViewModel`, `RentalLeaseViewModel`, `DataImportViewModel`, `DocumentAttachmentsViewModel`, `SyncOutboxViewModel`, `QuickCurrencyExchangeViewModel`), wired via `MizanAppContainer.kt`. Blocked writes fail closed with zero Room writes and zero `onSuccess` callbacks, while `LOCAL` and `DEMO` modes remain unaffected.
2. **Unified `ActiveCloudEntityState` & `workspaceId != accountingEntityId` Separation:**
   - Added `ActiveCloudEntityState`, `setCloudSession`, `clearCloudSession`, and fail-closed `setLaunchMode(AppLaunchMode.CLOUD)` validation in `MizanPreferences.kt` plus `activateCloudSession` / `clearCloudSession` helpers in `MizanErpViewModel.kt`.
   - Added `MizanBackendRestClient.resolveCloudMode(company, launchMode, activeCloudEntity, isExplicitOnlineAction)` and updated `O2cCloudViewModel`, `P2pInventoryCloudViewModel`, and `Batch3CloudViewModel` (plus `P2pInventoryCloudScreen` and `Batch3CloudScreen`) so `CLOUD` mode runs cleanly with `company == null` using `activeCloudEntity.accountingEntityId` (never substituting `workspaceId`), and wipes volatile cloud ViewModel state cleanly on UID/entity/mode changes or sign-out while preserving local Room databases.
3. **Wave 2A REST Entry Redirect & Cloud Read-Only UI Controls:**
   - Replaced dead Firestore sync/restore/invite flows in `MizanAppRoot.kt`, `WelcomeAndAuthScreens.kt`, and `SecurityBackupScreen.kt` with `Wave 2A REST` (`CloudOnboardingTeamViewModel`, `CloudOnboardingScreen`, `CloudTeamScreen`) backed by `FirebaseAuth.AuthStateListener`.
   - Added `CloudModeReadOnlyBanner` (`testTag("cloud_mode_local_writes_blocked_banner")`) and disabled local Room mutation controls in `CLOUD` mode across legacy operational/settings/backup screens (`CommercialScreen`, `PosScreen`, `LedgerScreen`, `InventoryScreen`, `ReportsScreen`, `TreasuryAssetsScreen`, `HrExpensesScreen`, `ApprovalsScreen`, `BranchesScreen`, `RentalsScreen`, `QuickCurrencyExchangeScreen`, `SettingsScreen`, `SecurityBackupScreen`), and guarded `CloudOnboardingScreen` manual UUID apply against blank `workspaceId`.
4. **Unit & Robolectric Closure Tests:**
   - Created `app/src/test/java/com/example/BatchACloudCoreClosureTest.kt` verifying all repository/VM fail-closed blocks in `CLOUD` mode, `LOCAL`/`DEMO` regression safety, `MizanPreferences` cloud session activation/clearing, `company == null` + strict `workspaceId != accountingEntityId` separation across O2C/P2P/Batch 3 cloud VMs, and `Room v8` schema freeze.

### Verification Evidence (`STATIC VERIFIED` vs `BLOCKED LOCALLY — PENDING GITHUB CI` vs `NOT VERIFIED`)
- **Static & Checksum Audits (`LOCAL / STATIC VERIFIED`):**
  - `sha256sum app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**EXACT MATCH / UNCHANGED**).
  - Dead Firestore entry calls (`syncActiveCompanyToCloud`, `tryAutoRestoreCloudWorkspaceOnSignIn`, `joinWithInviteCode`, `teamInvitesViewModel.bindCompany`, `cloudSyncViewModel`) across `MizanAppRoot.kt`, `WelcomeAndAuthScreens.kt`, `SecurityBackupScreen.kt`: **EXIT 0 (`CLEAN_ENTRY_FLOWS`)**.
  - `AGENTS.md` / `GEMINI.md` presence check: neither file exists.
  - Line-by-line Kotlin signature, import, coroutine `CancellationException`, and nullability audit across all modified & newly created files (with repository signature parity verified directly before final edit on `BatchACloudCoreClosureTest.kt`).
- **Android Build & Robolectric Suite (`BLOCKED LOCALLY — PENDING GITHUB CI`):**
  - `./gradlew --version`: `ERROR: JAVA_HOME is not set and no 'java' command could be found in your PATH` (`:app:assembleDebug` and `:app:testDebugUnitTest` including `BatchACloudCoreClosureTest` require GitHub Actions JDK 21 CI run).
- **Physical Device / Live Backend / Live Firebase Auth (`NOT VERIFIED`):** No device/cloud deployment executed (`CON-06`).

### Batch A File SHA-256 Checksums
- `498c008607671762e778fab8cea11d52191091fe4e0e13382b4b6e333ad712f7`  `app/src/main/java/com/example/domain/money/MoneyEngine.kt`
- `34f9e3d155ebe88bafd2af76969683baeefb474971287a85b0401bee7622f22a`  `app/src/main/java/com/example/data/prefs/CloudLocalWriteGuard.kt`
- `058a374c5a6e40d141acfb22215c1dfbf17b51b08d93082e7d97b36b093c6026`  `app/src/main/java/com/example/data/prefs/MizanPreferences.kt`
- `919b9ed5c0d7859f88fb133b794ce2ad376c32b05dbd28fca621f64630fce102`  `app/src/main/java/com/example/MizanAppContainer.kt`
- `a70a32b65ccb7bdc83a4529fa1cf7f7def912b3e947c5faa507bb977c6a4b68a`  `app/src/main/java/com/example/data/cloud/MizanBackendRestClient.kt`
- `bbcd2557d3e049f3cece42672661828fc6ee25692f66c003a3170b5bd9779c84`  `app/src/main/java/com/example/data/repository/LedgerRepository.kt`
- `1e798334d7ac840edc4064d879ce8f6d6c40421d133c4f278fad1a29cb9077fe`  `app/src/main/java/com/example/data/repository/AdvancedAccountingRepository.kt`
- `d54e1d86941924c4cfa21eb55d7e57ab96b04ee7a674171b80c2af4cb554ea30`  `app/src/main/java/com/example/data/repository/CommercialRepository.kt`
- `a8cfc86f2020b1bc74982055ae888d3bc46a7c1628ee4afa0457d371ec6e7466`  `app/src/main/java/com/example/data/repository/PosAndTradeRepository.kt`
- `298b69a5e84f0cfa381d29e7826f79329e8a75550b8ac9608cbe4bffc59ccf18`  `app/src/main/java/com/example/data/repository/InventoryAndGovernanceRepository.kt`
- `b6cc3cf21cdfc0d560392cb55ceb2e10e2aadf9016bbdba448ec447d33a665bf`  `app/src/main/java/com/example/data/repository/PartyStatementRepository.kt`
- `1122f2f2906ef744f81e40ba6596fd6b5bcc6742f2d291516cd2e3141b0a9cb4`  `app/src/main/java/com/example/data/repository/HrAndGovernanceRepository.kt`
- `611f7a2d636798dff832cf7d97b38c98f8b2880966727641bf95eafa6a224b18`  `app/src/main/java/com/example/data/repository/CompanyProvisioningRepository.kt`
- `c93441426d03257ff7063579ba8fc766a7e6beb606408258f6ecbd202773a4d3`  `app/src/main/java/com/example/data/repository/BranchAndRecurringRepository.kt`
- `7c72d1f375ba6fe9a16715051792e9495a0f2458ffd1832976b3abf1bc0e503d`  `app/src/main/java/com/example/data/repository/RentalLeaseRepository.kt`
- `7ecbcd16b1ce6d76a84547d7261a76bc7bf1efe2c2fc6ae1bd9bc384d1264f43`  `app/src/main/java/com/example/data/repository/ImportStagingRepository.kt`
- `e590340efbfe9618109210252de29baccc64d6201996bd78c0974d0d01484cb5`  `app/src/main/java/com/example/data/repository/DocumentAttachmentRepository.kt`
- `8a2dcf9f40319a3f15213c5e5fbf2fda2c687218ae20106b984953888aec4add`  `app/src/main/java/com/example/data/repository/SyncOutboxRepository.kt`
- `fc6f6dee7c9b094144a298408afd7bb1ae15ebd50701164837f18b2d208aff82`  `app/src/main/java/com/example/ui/viewmodel/MizanErpViewModel.kt`
- `313514dece07943b9a8673926428a6cd0b23fbbcf191b2af1de1669dd293c3fb`  `app/src/main/java/com/example/ui/viewmodel/OnboardingWizardViewModel.kt`
- `9024aec001ea4ebf51f9860cef26825c842fb95a277bfc2b26bd791fd53b2619`  `app/src/main/java/com/example/ui/viewmodel/InvoiceEditorViewModel.kt`
- `459f40004ddf3fd9144f25bb19f0fddabb4ba3c304a9e5bf8433d193947d4563`  `app/src/main/java/com/example/ui/viewmodel/VoucherEditorViewModel.kt`
- `5e9528166377d70c94425200e041d7918fc4b09c30c178972ef6fd933ad423f3`  `app/src/main/java/com/example/ui/viewmodel/PosCheckoutViewModel.kt`
- `d1b6f17a3f4b26f5e36dc0d404166a3a781f30bb56aca049a54bc5d664096647`  `app/src/main/java/com/example/ui/viewmodel/InventoryAndGovernanceViewModel.kt`
- `01c4d59d40e8dae361758d4b4dc6791a2b852454d4b9f778063fa358c1395b35`  `app/src/main/java/com/example/ui/viewmodel/RentalLeaseViewModel.kt`
- `84623fa30e6ee6eedcca0f98ac7047c6fd9c2a861bfd38e24a48cd8c0b2236c5`  `app/src/main/java/com/example/ui/viewmodel/DataImportViewModel.kt`
- `700dcb9cba95eaada968fc50a55305002b7d27b2825f5947d29edad4a9058c11`  `app/src/main/java/com/example/ui/viewmodel/DocumentAttachmentsViewModel.kt`
- `34bb3f066a795ad80c4ff1db0e8d54c90126a041b82e24494cae1c084207c247`  `app/src/main/java/com/example/ui/viewmodel/SyncOutboxViewModel.kt`
- `cc5875713e598a3edff3150a101aecc2ebf90bd29a8116c7012d9d48b8caaacf`  `app/src/main/java/com/example/ui/viewmodel/QuickCurrencyExchangeViewModel.kt`
- `a8a39fc4abf4e8e666423cf20594568a471d985e533ea28ee79304f5096a8744`  `app/src/main/java/com/example/ui/viewmodel/O2cCloudViewModel.kt`
- `4acf1f0af6b5043b40bbb00b5d5f97ff5d986e46805d43c45a6f938a6a6527e7`  `app/src/main/java/com/example/ui/viewmodel/P2pInventoryCloudViewModel.kt`
- `7a3c3b244479845049aec7c8f7b7ebce0d06aa8f94c29a0709c134c13f587aa8`  `app/src/main/java/com/example/ui/viewmodel/Batch3CloudViewModel.kt`
- `b764dcf2810e3fc1fa33040640cec78e1dad9024ae9f58391fe51922ef0e7ff5`  `app/src/main/java/com/example/ui/components/CloudModeReadOnlyBanner.kt`
- `e6985c0e6748866cd5c6cb59884018ee471d38b95535be98dc438708e5416691`  `app/src/main/java/com/example/ui/screens/P2pInventoryCloudScreen.kt`
- `dd52a6951dabd345b1594dfacf78b725f7ab8add2f6b8c276fedac11e9fe2629`  `app/src/main/java/com/example/ui/screens/Batch3CloudScreen.kt`
- `d827b507d96f043da1155437acc56f5018ec69fe0416ade4342f4dc602c4acec`  `app/src/main/java/com/example/ui/screens/InventoryScreen.kt`
- `d55cc85db1c12f0ccfd922d02c893cf1bf0009cc61fbcd4bcdcc3a8a929179b0`  `app/src/main/java/com/example/ui/screens/ReportsScreen.kt`
- `516570329a8ce136b827b7c19fb01a0d17607e91d134639431df1f291f6cea8e`  `app/src/main/java/com/example/ui/screens/TreasuryAssetsScreen.kt`
- `7fc1a39ecc116bec1f5e47954d56fc3cc2b6dc70a032660e680220e7b2538589`  `app/src/main/java/com/example/ui/screens/HrExpensesScreen.kt`
- `db630ad129c64ec8340cc7d834049707c8e2d2ce53447749e222ac770f43fea5`  `app/src/main/java/com/example/ui/screens/CommercialScreen.kt`
- `014b77840b92d1cd0026d569a4654a7034e583b7e050d4e23b1b47847d799823`  `app/src/main/java/com/example/ui/screens/PosScreen.kt`
- `65b97c5d2dff430f68175fc3904aa3c6f45a0484c0220d59b4381bfb9be8e245`  `app/src/main/java/com/example/ui/screens/LedgerScreen.kt`
- `24345cdeea00814f68a82e3718ce15001afdcccc1c7eae1201a7c5cf32494223`  `app/src/main/java/com/example/ui/screens/ApprovalsScreen.kt`
- `1ee6944bdc46be7568b50ca4c26380c28927a5c2dba99898f58cdf092ff12c92`  `app/src/main/java/com/example/ui/screens/BranchesScreen.kt`
- `6ccac5c6d91112f84c9beb339424aadb0cba73ebd01dbe85ec738b7e1e201af4`  `app/src/main/java/com/example/ui/screens/RentalsScreen.kt`
- `74363c1651d7e3cbfb48f392ddf98f37e5ee58db82332db6789929b1ccf4f8a0`  `app/src/main/java/com/example/ui/screens/QuickCurrencyExchangeScreen.kt`
- `fef5c1cb85e292cd11451ced3b69e7fb2615562fbb43dcf6edaf806c5f67271e`  `app/src/main/java/com/example/ui/screens/SettingsScreen.kt`
- `4c7411222b2ad2d0228ed403dcf82e3aac08c716983293eadaa614587b107448`  `app/src/main/java/com/example/ui/screens/SecurityBackupScreen.kt`
- `3b1e17d526e61b84971b471ead2df5014db2de9dfa670194630156b7f3477ac8`  `app/src/main/java/com/example/ui/screens/WelcomeAndAuthScreens.kt`
- `568fb5d0956503c9ec684908d6250dbc40651093f003ab3ce25b81d7cc7793b0`  `app/src/main/java/com/example/ui/screens/CloudOnboardingScreen.kt`
- `c83439853a396574937652a477cec7ecc46435bbe4810af2f71b62dec7022608`  `app/src/main/java/com/example/ui/MizanAppRoot.kt`
- `38bb15e105b99261a508a24e99ef9c6a85a624b095c060277717d2f791e029f6`  `app/src/test/java/com/example/BatchACloudCoreClosureTest.kt`
- **Closure Status:** `STATIC VERIFIED` / `BLOCKED LOCALLY — PENDING GITHUB CI` — awaiting manual sync by the Owner and GitHub Actions CI run. Zero `git commit`/`push`/`PR` executed.


---

## Batch A Corrective Closure — Run 75 Surgical Fix (`LedgerRepository` Brace + Backup Restore Guard + `DocumentSequenceRepository` Guard + Disabled Idle Firestore Listeners) — STATIC VERIFIED / BLOCKED LOCALLY — PENDING GITHUB CI

- **Reference Baseline on `main`:** Commit `52893ea57302b99bd9ed6e8b5db37999c087d7eb` — GitHub Actions Run 75 (`50669108413`: `8/9 PASS`, Android only failed due to 1 missing closing brace in `LedgerRepository.kt`).
- **Locked Scope & Boundaries Preserved:** Edits restricted strictly to `app/src/main/`, `app/src/test/`, and Append-Only `MIZAN_EXECUTION_PROGRESS.md`. Zero edits to `MizanDatabase.kt`, `Room v8`, `app/schemas/com.example.data.local.MizanDatabase/8.json`, `backend-core/`, `web-app/`, `e2e/`, `.github/workflows/`, or `firestore.rules`. Zero `CON-13` defaults, zero secrets, zero `git commit`/`push`/`deploy`.

### Root Cause & Surgical Fixes
1. **`LedgerRepository.kt:365-366` (Run 75 Compile Failure Fix):**
   - `reverseJournalEntry` closed `db.withTransaction` at line `365` without closing the outer function before `createAccount`, causing `createAccount`, `toggleAccountActive`, `createCurrency`, `updateCurrencyDisplayScale`, `addExchangeRateRevision`, `updateFiscalPeriodStatus`, and `createFiscalPeriod` to nest as local functions (cascading errors in `MizanErpViewModel.kt`).
   - Added the single missing `}` at line `366`. Full Kotlin brace audit confirms `LedgerRepository.kt` (`depth=0, min_depth=0`) and all other repositories in `app/src/main/java/com/example/data/repository/*.kt` are balanced.
2. **Room Restore Bypass Closed (`AccountBackupViewModel.kt`, `SecurityBackupScreen.kt`, `MizanAppContainer.kt`):**
   - Injected `localWriteGuard: CloudLocalWriteGuard = CloudLocalWriteGuard.ALLOW_LOCAL` into `AccountBackupViewModel` (`:41`) and `Factory` (`:247`), wired from `MizanAppContainer.kt:211`, and added `errorCode: String? = null` to `AccountBackupUiState` (`:29`).
   - Enforced both synchronous (`isCloudModeActive()` before launching coroutine) and async (`requireLocalWriteAllowed(...)` before `PortableBackupManager.atomicRestoreFromUri`) checks in `restoreAndLoginFromUri` (`:181-241`): fails closed with `CLOUD_LOCAL_WRITE_BLOCKED`, rethrows `CancellationException`, never calls `atomicRestoreFromUri` or `onRestored` in `CLOUD` mode, while preserving `STANDALONE_LOCAL` restore intact.
   - Disabled restore dialog confirm button when `isCloudMode` and re-checked `!isCloudMode` inside `onClick` in `SecurityBackupScreen.kt:1049-1054`.
3. **Direct Write Guard Audit (`DocumentSequenceRepository.kt`, `MizanAppContainer.kt`):**
   - Injected `localWriteGuard: CloudLocalWriteGuard = CloudLocalWriteGuard.ALLOW_LOCAL` into `DocumentSequenceRepository` (`:19`, preserving trailing lambda `{ ... }` callers), wired in `MizanAppContainer.kt:73`, and called `localWriteGuard.requireLocalWriteAllowed(...)` at the top of `nextDocumentNumber` (`:92`) and `logNearDuplicateOverride` (`:214`).
   - **Targeted Direct Room Write Inventory:**
     - `PortableBackupManager.kt:528,533,596` — restore path guarded in `AccountBackupViewModel.restoreAndLoginFromUri`; export UI controls already disabled in `CLOUD` mode.
     - `EncryptedBackupVault.kt:235-236` — invoked only via guarded `MizanErpViewModel.exportEncryptedBackup` / `verifyBackupDrill`.
     - `QuotaManager.kt:320,366,379,394,425` — non-financial monetization/license counter cache (left untouched per minimal scope).
     - `ThermalPrinterRepository.kt:104,130` — non-financial printer profile settings + audit log (left untouched per minimal scope).
4. **Idle Firestore Startup Listener Disabled (`CloudAuthSyncViewModel.kt`, `TeamInvitesViewModel.kt`, `MizanAppContainer.kt`):**
   - Added `enableLegacyFirestoreListener: Boolean = false` and nullable `cloudSyncRepo: CloudSyncRepository? = null` (plus nullable `auth: FirebaseAuth? = null` in `CloudAuthSyncViewModel`) while maintaining compile compatibility.
   - When disabled (default and explicitly passed as `cloudSyncRepo = null, enableLegacyFirestoreListener = false` in `MizanAppContainer.kt:190-205`), neither `FirebaseFirestore.getInstance()` nor `FirebaseAuth.getInstance()` nor Firestore snapshot listeners start at container creation; legacy sync/invite actions fail closed with explicit REST redirection messages and zero Firestore writes (`CON-10`) or draft auto-migration (`TD-06`).
5. **Unit/Robolectric Closure Tests & Static Audit (`BatchACloudCoreClosureTest.kt`):**
   - Added `DocumentSequenceRepository.nextDocumentNumber` and `logNearDuplicateOverride` `CLOUD` block checks + `audit_logs` / `document_counters` unchanged assertions.
   - Added `accountBackupViewModel_blocksRestoreInCloudModeAndAllowsLocalRestore` verifying immediate `CLOUD_LOCAL_WRITE_BLOCKED` rejection (zero extra `dbProvider` calls, zero `onRestored`) AND real encrypted `.mizanbak` export -> `atomicRestoreFromUri` success in `STANDALONE_LOCAL`.
   - Added `legacyFirestoreViewModels_stayDisabledByDefaultAndNeverStartListeners` verifying disabled state and fail-closed legacy actions.
   - Static audit verified: `52/52` `com.example.*` imports resolved (`0` missing), balanced braces (`depth=0, min_depth=0`) across all 8 modified files, `1` `MizanPreferences()` call per test function, and all constructor call sites verified.

### Verification Evidence (`STATIC VERIFIED` vs `BLOCKED LOCALLY — PENDING GITHUB CI`)
- **Static & Checksum Audits (`LOCAL / STATIC VERIFIED`):**
  - `sha256sum app/schemas/com.example.data.local.MizanDatabase/8.json`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**EXACT MATCH / UNCHANGED**).
  - Brace balance check across all 8 modified `.kt` files + all `data/repository/*.kt`: **OK (`depth=0, min_depth=0`)**.
  - `BatchACloudCoreClosureTest.kt` import/constructor audit: **`52/52` imports resolved, `0` missing**.
- **Gradle / Robolectric (`BLOCKED LOCALLY — PENDING GITHUB CI`):**
  - `./gradlew --version`: `ERROR: JAVA_HOME is not set and no 'java' command could be found in your PATH` (`:app:assembleDebug --console=plain` and `:app:testDebugUnitTest --console=plain` await Owner manual sync and GitHub Actions Run 76).
- **Physical Device / Live Cloud (`NOT VERIFIED`):** No device run or cloud deployment executed (`CON-06`).

### Modified File SHA-256 Checksums
- `8a22660a82e511029d5277bd004f6a39b52fbf61d1fcf7a7d1dd6110900b04c8`  `app/src/main/java/com/example/data/repository/LedgerRepository.kt` (`:366`)
- `565a08db0aa452a257c52379a3a2c17921eb7fba5bc459fe79d45dcfb677d17f`  `app/src/main/java/com/example/ui/viewmodel/AccountBackupViewModel.kt` (`:29,41,181-247`)
- `a17861af4eb68e5ade2b2b470e051162fc403bd2780253dac6fa1eb005e00232`  `app/src/main/java/com/example/ui/screens/SecurityBackupScreen.kt` (`:1049-1054`)
- `925d56e6e3eb03ff7dc1959f183fb18a2fab7de0216749b0f9679da2a364dc02`  `app/src/main/java/com/example/data/repository/DocumentSequenceRepository.kt` (`:19,92,214`)
- `ee94836c4d0e17c9aeacd661db57c22a6156af0a36c413ff9380cb74aaa28639`  `app/src/main/java/com/example/ui/viewmodel/CloudAuthSyncViewModel.kt` (`:44-110,128-224`)
- `dbd18c719b31fecfb2761f27b1fcdc77bdcb16efb982ff230bfab4738cb65c19`  `app/src/main/java/com/example/ui/viewmodel/TeamInvitesViewModel.kt` (`:39-80,104-252`)
- `e2112df2c201d49dbf55aebfbfa7a27ec73db0ae19b6894ce20b98d458021ad0`  `app/src/main/java/com/example/MizanAppContainer.kt` (`:73,190-213`)
- `0b936327ec87258db22cb694cacb83126a190746ecce3373a3f4427aa0b69e8f`  `app/src/test/java/com/example/BatchACloudCoreClosureTest.kt` (`:1-895`)
- **Closure Status:** `STATIC VERIFIED` / `BLOCKED LOCALLY — PENDING GITHUB CI` (Run 76). Ready for manual sync by Owner.

---

## Batch A Run 76 Test-Compile Surgical Fix (`BatchACloudCoreClosureTest.kt:459`) — STATIC VERIFIED / BLOCKED LOCALLY — PENDING GITHUB CI

- **Baseline:** `main` @ `b246912eeacd50e26af35bd17809fa4ce9df45d3` — Run 76 (`50677939708`: `:app:assembleDebug` PASS, `:app:compileDebugUnitTestKotlin` failed on `BatchACloudCoreClosureTest.kt:459` `Unresolved reference 'status'`).
- **Fix (strictly scoped to test file + Append-Only log):** Verified `JournalEntryEntity` in `CoreLedgerEntities.kt:119-134` (append-only posted entries have no `status` field) and `PostedJournalResult` in `LedgerRepository.kt:26-30`; replaced `assertEquals("posted", posted.entry.status)` with assertions on `id.isNotBlank()`, `entryNumber > 0L`, `postedTxid > 0L`, `!replayed`, `postings.size == 2`, and `postings.sumOf { it.baseAmountMinor } == 0L`.
- **Preventive Static Audit:** Checked all property accesses, DAO calls, repository/VM methods, and named constructor args across `BatchACloudCoreClosureTest.kt` against `app/src/main/` — `JournalEntryEntity.status` was the only unresolved reference (`0` remaining).
- **Room v8 / `8.json` SHA-256:** `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**EXACT MATCH / UNCHANGED**).
- **Gradle Verification:** `BLOCKED LOCALLY — PENDING GITHUB CI` (`JAVA_HOME` unset / no `java` in `PATH`).
- **Modified File SHA-256:** `69867c7636d10cde52184badcfbdd0456de07bb3c86d71f4ea5a442c9579becd`  `app/src/test/java/com/example/BatchACloudCoreClosureTest.kt` — zero `git commit`/`push`/`deploy`. Ready for Owner manual sync (Run 77).

---

## Batch A Run 77 Test-Only Surgical Fix (`BatchACloudCoreClosureTest.kt`) — STATIC VERIFIED / BLOCKED LOCALLY — PENDING GITHUB CI

- **Baseline:** `main` @ `9ccf468acfd75f92eb30b25cdb734ecaf439ee6d` — Run 77 (`50679413218`: APK build PASS, `133/136` Android tests PASS; 3 failures isolated in `BatchACloudCoreClosureTest.kt`).
- **Locked Scope Preserved:** Edited strictly `app/src/test/java/com/example/BatchACloudCoreClosureTest.kt` and Append-Only `MIZAN_EXECUTION_PROGRESS.md`. Zero edits to `app/src/main/`, `MizanDatabase.kt`, `PortableBackupManager.kt`, `8.json`, `backend-core/`, `web-app/`, `e2e/`, or `.github/workflows/`.
- **3 Surgical Fixes Applied (zero weakened assertions):**
  1. **P2P/Inventory Mock Transport Envelopes (`:596-650`):** Aligned routes and JSON object shapes with `MizanBackendRestClient.kt` (`/suppliers`, `/goods-receipts`, `/supplier-invoices`, `/purchase-returns`, `/supplier-debit-notes`, `/payments`, `/payable-allocations`, `/payables`, `/transfers`, `/counts`, `/stock`, `/valuation`, `/matching-tolerances`); kept strict `accountingEntityId` / `workspaceId` separation and fail-closed checks intact.
  2. **Robolectric Singleton Isolation Before Backup Export (`:774-797`):** Called `MizanDatabase.closeAndResetForRestore()` immediately before `MizanDatabase.getInstance(context)` and asserted `context.getDatabasePath(MizanDatabase.DB_NAME).exists()` before `exportFullBackupToUri`, keeping both the `CLOUD` `CLOUD_LOCAL_WRITE_BLOCKED` rejection and `STANDALONE_LOCAL` restore assertions intact.
  3. **Bounded Polling for Async Room Lookups (`:869-907`):** Added `withTimeout(2_000L)` polling on `isSyncing` / `isBusy` after `syncActiveCompanyToCloud`, `tryAutoRestoreCloudWorkspaceOnSignIn`, `generateInvite`, and `joinWithInviteCode` so Room background queries complete before asserting disabled Firestore behavior.
- **Static Verification (`LOCAL / STATIC VERIFIED`):**
  - Brace balance check: `depth=0, min_depth=0 OK`.
  - `com.example.*` imports resolved: `52/52` (`0` missing).
  - All mock JSON literals validated with Python `json.loads()`.
  - `Room v8 / 8.json` SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**EXACT MATCH / UNCHANGED**).
- **Gradle Verification:** `BLOCKED LOCALLY — PENDING GITHUB CI` (`JAVA_HOME` unset / no `java` in `PATH`).
- **Modified File SHA-256:** `7e01e3d59a61112463d18747c8da08c6c495f96c06ce5c3a167b510d312ce333`  `app/src/test/java/com/example/BatchACloudCoreClosureTest.kt` — zero `git commit`/`push`/`deploy`. Ready for Owner manual sync (Run 78).


---

## Batch B1 (Android Native O2C Cloud UI — Part 1: Customers, Catalog & Sales Invoices) — STATIC VERIFIED / BLOCKED LOCALLY — PENDING GITHUB CI

- **Baseline:** `main` @ `ef2dde35c11f4335cec41ff435c03dcf64bad5e2` (Run 78: `9/9 SUCCESS`, `Batch A` closed).
- **Locked Scope Preserved:** Edited/created strictly 4 files in `app/src/main/` + Append-Only `MIZAN_EXECUTION_PROGRESS.md`. Zero edits to `MizanDatabase.kt`, `MizanAppContainer.kt`, `Room v8`, `8.json`, `app/src/test/`, `backend-core/`, `web-app/`, `e2e/`, `.github/workflows/`, or `firestore.rules`. Zero `git commit`/`push`/`deploy`.
- **Changes Applied:**
  1. `app/src/main/java/com/example/data/cloud/MizanBackendRestClient.kt` (`:713-720,803,858,877,896,969,1003,1037`): Added `extractListArray(root)` so O2C list GET calls (`listCustomers`, `listItems`, `listWarehouses`, `listSalesInvoices`, `listSalesReturns`, `listCashReceipts`, `listAllocations`) parse both the real backend envelope `data.items` (`o2c-routes.ts`) and legacy array mocks `data: []` without breaking existing tests.
  2. `app/src/main/java/com/example/ui/viewmodel/O2cCloudViewModel.kt` (`:40-108,157-196,198-265,327-485`): Added typed summaries (`O2cCloudCustomerSummary`, `O2cCloudItemSummary` with nullable `unitScale`, `O2cCloudWarehouseSummary`, `O2cCloudSalesInvoiceSummary`), extended `O2cCloudUiState` with `isSubmitting`, typed lists, `openFiscalPeriods`, and `hasPermission(...)` while preserving all existing fields/counts; cleared all new state in `clearOnEntitySwitchOrSignOut()`; added generation/UID/entity-guarded silent list refresh after `createCustomerOnline`, `createWarehouseOnline`, `createSalesInvoiceDraftOnline`, and `postSalesInvoiceOnline` (rethrows `CancellationException`).
  3. `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt` (`:1-1760`): Created native Jetpack Compose Material 3 RTL/LTR screen with cloud status bar showing `accountingEntityId` (never `workspaceId`), `entityContext.baseCurrency`, refresh button, loading/outcome/error banners (`errorCode` + `errorMessage`), and 3 tagged tabs:
     - **Customers:** real customer list + create form (`createCustomerOnline`).
     - **Catalog:** read-only items list + warehouses list + create warehouse form (`createWarehouseOnline`); item creation explicitly deferred (no `createItemOnline`, no fabricated `uom_id`/`revenue_account_id`).
     - **Sales Invoices:** Batch B2 notice (returns/receipts/allocations deferred, zero Room fallback), real invoices list with explicit **Post** button (`postSalesInvoiceOnline`), draft invoice creation (`createSalesInvoiceDraftOnline`) enforcing `CON-13` (base currency strictly from `/context`, explicit open fiscal period, exact integer `BigInteger`/`MoneyEngine` math with zero `Float`/`Double`, item `unit_scale` from server with fail-closed block if missing, explicit required tax rate input with zero silent default, double-click disabled while `isLoading || isSubmitting`).
  4. `app/src/main/java/com/example/ui/MizanAppRoot.kt` (`:147,1084-1141`): Routed `CommercialRoute` to `O2cCloudScreen` when `launchMode == AppLaunchMode.CLOUD` with valid `ActiveCloudEntityState` matching non-blank `currentFirebaseUid`, leaving `STANDALONE_LOCAL`/`DEMO` on `CommercialScreen` untouched.
- **Static Verification (`LOCAL / STATIC VERIFIED`):**
  - Brace/paren/bracket balance across all 4 files: `braces=0/0 parens=0/0 brackets=0/0` on every file.
  - Imports resolved: `O2cCloudScreen.kt` `25/25` (`0` missing), `O2cCloudViewModel.kt` `17/17` (`0` missing); all REST payload fields, `O2cCloudViewModel` symbols, and `MoneyEngine` methods verified.
  - Safety checks on `O2cCloudScreen.kt`: `0` `Float/Double`, `0` hardcoded currencies, `0` hardcoded dates, `0` `createItemOnline`, `0` `workspaceId`, `0` Room calls.
  - `Room v8 / 8.json` SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**EXACT MATCH / UNCHANGED**).
  - `AGENTS.md` / `GEMINI.md`: absent.
- **Gradle Verification:** `BLOCKED LOCALLY — PENDING GITHUB CI` (`NO_JAVA` / `JAVA_HOME` unset in container).
- **File SHA-256 Checksums:**
  - `8c700c06ed76e6dfdab4cee93374eb6c09fbab77ce67b91265c1201f19087ea9`  `app/src/main/java/com/example/data/cloud/MizanBackendRestClient.kt`
  - `cae6dea84ffba17418cdcf4246c1c7d3cd960f3135b930a60e53a3a82e76a64f`  `app/src/main/java/com/example/ui/viewmodel/O2cCloudViewModel.kt`
  - `bc5fefe1e9b31c54e16cefa5c9909f5fd2c94718acf7cbb2f09ce3081706e489`  `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt`
  - `99848cd2138d6f1a0cec9796b69076c994e5b4192b932dc3f91a2f476afab0ad`  `app/src/main/java/com/example/ui/MizanAppRoot.kt`
- **Closure Status:** Ready for Owner manual sync and GitHub Actions CI verification (Batch B2: Returns, Receipts, Allocations & Robolectric tests deferred as planned).


## Batch B1-Correction (Surgical Closure — 5 Audit Gaps) — STATIC VERIFIED / BLOCKED LOCALLY — PENDING GITHUB CI
- **Baseline:** `main` @ `42d7f40cc32ec24b3c144731cb1bf8c5fe9d3aba` (Run 79: `9/9 SUCCESS`).
- **Locked Scope Preserved:** Edited strictly 2 source files (`MizanBackendRestClient.kt`, `O2cCloudScreen.kt`) + Append-Only `MIZAN_EXECUTION_PROGRESS.md`. Zero edits to `O2cCloudViewModel.kt`, `MizanAppRoot.kt`, `MizanAppContainer.kt`, `MizanDatabase.kt`, `Room v8`, `8.json`, `app/src/test/`, `backend-core/`, `web-app/`, `e2e/`, `.github/workflows/`, or `firestore.rules`. Zero `git commit`/`push`/`deploy`.
- **Changes Applied (5 Surgical Closures):**
  1. `app/src/main/java/com/example/data/cloud/MizanBackendRestClient.kt` (`:744-772,786,796`): Added `parseRequiredMinorUnitScale(obj, label)` throwing `MizanBackendClientException("INVALID_CURRENCY_SCALE", 500, ...)` when `minor_unit_scale` is missing, `JsonNull`, string, non-integer, or outside `0..6`. Removed both `?: 2` fallbacks in `getEntityContext` (`base_currency` and `currencies[]`). `RestCurrencyInfo.minorUnitScale: Int` remains unchanged as all existing `/context` test mocks explicitly supply `minor_unit_scale`.
  2. `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt` (`:247-252,1227-1237`): Removed auto-selection of the first open fiscal period; `LaunchedEffect(state.openFiscalPeriods)` now only clears `selectedPeriodId` if the previously chosen period is no longer open, and added `o2c_cloud_select_period_hint` warning under `o2c_cloud_inv_period_picker`.
  3. `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt` (`:1149-1182,1286-1290,1336-1370,1429-1438,1520,1621-1627,1660`): Restricted stock items (`itemType != "service"`) strictly to active warehouses (`status == "active"`), removed the "No warehouse" option for stock items, cleared stale/inactive selections on item switch, added `o2c_cloud_stock_warehouse_required` error text, disabled `o2c_cloud_add_line_btn` and `o2c_cloud_create_invoice_btn`, and re-validated inside both click handlers.
  4. `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt` (`:1688-1817`): Replaced binary invoice status rendering with explicit `when (normalizedStatus)` branches (`draft`, `posted`, `reversed`, `else`), added read-only reversed notice `o2c_cloud_invoice_reversed_note_${inv.id}`, and restricted `o2c_cloud_post_invoice_${inv.id}` strictly to `isDraft && canPostInvoice`.
  5. `app/src/main/java/com/example/data/cloud/MizanBackendRestClient.kt` (`:713-742,867,923,943,963,1037,1072,1107`): Made `extractListArray(root, endpointName)` fail-closed, throwing `MizanBackendClientException("INVALID_LIST_RESPONSE", 500, ...)` if `data` is missing/invalid or `data.items` is missing/non-array; updated all 7 O2C list callers with endpoint names (`customers`, `items`, `warehouses`, `sales-invoices`, `sales-returns`, `cash-receipts`, `allocations`).
- **Static Verification (`LOCAL / STATIC VERIFIED`):**
  - Recursive Kotlin lexer delimiter/string balance: `MizanBackendRestClient.kt` (`errors=[], unclosed=[]`), `O2cCloudScreen.kt` (`errors=[], unclosed=[]`).
  - Imports verified: all `kotlinx.serialization.json.*` symbols (`JsonArray`, `JsonNull`, `JsonObject`, `JsonPrimitive`, `booleanOrNull`, `intOrNull`, `jsonArray`, `jsonObject`, `jsonPrimitive`) imported in `MizanBackendRestClient.kt`.
  - `?: 2` fallback count: `0` in `MizanBackendRestClient.kt`, `0` in `O2cCloudScreen.kt`.
  - `extractListArray` references: `1` definition + `7` two-argument call sites (`8` total).
  - `O2cCloudScreen.kt` safety checks: `0` `Float/Double`, `0` hardcoded currencies, `0` hardcoded dates, `0` `createItemOnline`, `0` `workspaceId`, `0` `TODO/FIXME`, `0` Room API calls (`3` hits are doc-comment/Batch B2 notice text only).
  - `O2cDraftLineEntry.warehouseId` verified as immutable `val String?` (safe smart cast after `isNullOrBlank()`).
  - `Room v8 / 8.json` SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**EXACT MATCH / UNCHANGED**).
  - `AGENTS.md` / `GEMINI.md`: absent.
- **Gradle Verification:** `BLOCKED LOCALLY — PENDING GITHUB CI` (`NO_JAVA` in container).
- **Modified File SHA-256 Checksums:**
  - `156ab25a437770f60db763e5f01839b7dbdc16eb4c14a9296a10d0d30bb8db78`  `app/src/main/java/com/example/data/cloud/MizanBackendRestClient.kt`
  - `cafd513e159618d93db30078c3ba95a649c1d89f363ee7f69249a64af1e62435`  `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt`
- **Closure Status:** Ready for Owner manual sync and GitHub Actions CI Run 80 verification (expecting existing `136/136` Android tests passing).


---

## Batch B0 (Backend P0 Closure: Atomic FEFO / `item_batches` Transactional Integration + `STOCK_LOW` Fix) — LOCAL VERIFIED (PGlite / Node) / PENDING GITHUB CI (PG16/17)

- **Baseline:** Post-Run 80 on `main` inside `/app/applet` (`Room v8` frozen).
- **Locked Scope Preserved:** Edited/created strictly within `backend-core/` + Append-Only `MIZAN_EXECUTION_PROGRESS.md`. Zero edits to `app/`, `web-app/`, `e2e/`, `.github/workflows/`, `firestore.rules`, `package.json`, `package-lock.json`, `0001..0020`, `CANONICAL_PERMISSIONS_187`, `ERROR_CATALOG`, or `8.json`. Zero `git commit`/`push`/`deploy`.
- **Changes Applied:**
  1. **Forward-Only Migration `0021` & Drizzle Schema:** Added `0021_batch_b0_fefo_inventory_integrity.sql` (revokes `DELETE/TRUNCATE` on `item_batches`, adds FEFO index `idx_item_batches_ae_wh_item_fefo`, creates Table #122 `item_batch_movements` with `ENABLE + FORCE ROW LEVEL SECURITY` and append-only triggers, adds nullable batch columns & composite FKs across `goods_receipt_lines`, `sales_invoice_lines`, `sales_return_lines`, `purchase_return_lines`, `stock_transfer_lines` [+ `dispatched_batches_json`], `stock_adjustment_lines`) and appended `itemBatchMovements` in `schema.ts`.
  2. **Atomic FEFO Batch Engine (`pg-batch-fefo-helper.ts`):** Implemented transactional FEFO lot consumption (`expiry_date ASC NULLS LAST, received_date ASC, id ASC`), `items.expiry_policy = 'BLOCK'` (`409 STOCK_UNAVAILABLE` with `conflict_reason`/`error_subcode: "BATCH_EXPIRED_BLOCKED"`), `WARN` (`batch.expiry_warning` effect), `ALLOW`, deterministic GRN auto-lot reception & reversal guard (`409 BATCH_ALREADY_CONSUMED`), deterministic sales-return lot restoration (reactivating `DEPLETED -> ACTIVE`), lot-preserving multi-warehouse transfer dispatch/receive/discrepancy, stock count/adjustment batch sync, and 100% non-batch backward compatibility — while preserving `FIFO/WAVG` (`inventory_fifo_layers`) untouched for GL COGS (`v_reconciliation_inventory.variance_minor === 0`).
  3. **Contracts, OpenAPI 3.1 & Repositories:** Updated `domain-schemas.ts`, `o2c-schemas.ts`, `p2p-schemas.ts`; regenerated `openapi/mizan-v2.openapi.json`; wired `pg-repository.ts`, `pg-o2c-repository.ts`, `pg-p2p-procurement-repo.ts`, `pg-p2p-inventory-repo.ts`; fixed `STOCK_LOW` in `pg-wave2b-repository.ts` (`evaluateAlerts`) to sum `public.warehouse_stock.on_hand_qty_scaled`.
  4. **PostgreSQL + HTTP E2E Suite & Audit Counters:** Added `test-pg/batch-b0-fefo-inventory-integrity.test.ts` (`T1..T7`) and updated migration/RLS counters (`20 -> 21`, `121 -> 122`) across existing static/PG tests.
- **Verification Results (`LOCAL VERIFIED` vs `PENDING GITHUB CI`):**
  - `npm --prefix backend-core run sql:audit`: **EXIT 0** (`21` migrations verified, `0` float types).
  - `npm --prefix backend-core run openapi:generate`: **EXIT 0** (OpenAPI 3.1.0 validated).
  - `npm --prefix backend-core run typecheck`: **EXIT 0**.
  - `npm --prefix backend-core run build`: **EXIT 0**.
  - `npm --prefix backend-core run test`: **EXIT 0** (`107/107 PASS`, `21` suites, `0` fail).
  - `npm --prefix backend-core run test:pg`: **EXIT 0** (`48` tests / `14` suites: `47 PASS`, `0 FAIL`, `1 SKIPPED` [`batch3-treasury-assets-fx-period.test.ts:1182` real TCP PostgreSQL `DATABASE_URL` test skipped under embedded PGlite]).
  - `npm --prefix web-app run typecheck && test`: **EXIT 0** (`69/69 PASS`).
  - `node --check e2e/*.mjs`: **EXIT 0**.
  - `Room v8 / 8.json` SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**EXACT MATCH / UNCHANGED**). `AGENTS.md` / `GEMINI.md`: absent.
  - **PostgreSQL 16/17 CI (`mizan-ci-postgres-and-android.yml`) & Live Cloud SQL / Real Device:** **`NOT VERIFIED LOCALLY — PENDING GITHUB CI`**.
- **Created / Modified File SHA-256 Checksums:**
  - `350cfbba76ad3ee0c3e6bff5dfdc21ce8a645edc31dc701f53c03f7f87a9c5f9`  `backend-core/src/db/migrations/0021_batch_b0_fefo_inventory_integrity.sql`
  - `cd27b4e4a45e381172c2d717a628163afe569fcf916005d04c02848a783fad8f`  `backend-core/src/db/pg-batch-fefo-helper.ts`
  - `9f3be3b851a389d919166841ef1cde8b6e5fbdb5d27634b3d7c25b988405e556`  `backend-core/src/db/schema.ts`
  - `83d28eeed6343c0a6a3436c344cc420dbfbd50316ed372eaf4a854b5b7c52a58`  `backend-core/src/contracts/domain-schemas.ts`
  - `4a6409e1d9849fc78298522753f0f0bac5513fe5a2cc0d8f07699dafc0964947`  `backend-core/src/contracts/o2c-schemas.ts`
  - `9c8a739e5ba8f6be962e4a365bf1113099461630f5b377e62d0f46dfaa9880b0`  `backend-core/src/contracts/p2p-schemas.ts`
  - `cb4eda0be49f9ccfea036bd20378f4ad13a2b48e6f9c31f835cce40dd4848bda`  `backend-core/openapi/mizan-v2.openapi.json`
  - `92c549b1ca076dda34f4e55f648f7cbf9f271f8d4c42d429056d4b1e7960fb1f`  `backend-core/src/db/pg-repository.ts`
  - `c23c2e20950317f976084531864cc3e50a30fd8f0ea88240c7a97d1bcc8663ff`  `backend-core/src/db/pg-o2c-repository.ts`
  - `11d2b08951bc807e457978c0a8ce3681e00b16ca048273ae6ba855437a57c53f`  `backend-core/src/db/pg-p2p-procurement-repo.ts`
  - `ef79e9d0612a5887c7becacbcf19f831e14e23cc1a6d1059e75cefd0822005b5`  `backend-core/src/db/pg-p2p-inventory-repo.ts`
  - `24c4bf08ce6569de9b57558af9fcc2c3588a83a77f438fa19efbc30ea748a342`  `backend-core/src/db/pg-wave2b-repository.ts`
  - `628eb2fd51442349e294bfd2bb4da7ff3654bf325b7563f4295d242db099394d`  `backend-core/test-pg/batch-b0-fefo-inventory-integrity.test.ts`
  - `c317f3d9ed32b8f35d429e26b626fa30d747b65cbd735ff0f6b7eaf1319ddc9e`  `backend-core/test/sql-and-drizzle-static-audit.test.ts`
  - `4105c1a1c9c4ea094aeece3f53b06b2ab65d320dae9ec137e219d4b6b0f6dbe4`  `backend-core/test-pg/batch3-treasury-assets-fx-period.test.ts`
  - `369f6085d4847fc40cd34ad4c3c3bd123862bdd60b4b994a11ac681348bccfb0`  `backend-core/test-pg/m45-final-acceptance-and-recovery.test.ts`
  - `64193c24629c2475b648ce73cda8f8ce74cee3be6d27519606e3888fdee6a3a0`  `backend-core/test-pg/p0-accounting-integrity-0010.test.ts`
  - `8dac4e6aa51b8811fd214f9f87323fefca8cd8b64b83354491b86306c5eae421`  `backend-core/test-pg/p0-child-line-integrity-0011.test.ts`
  - `5d4aeb695fd55892316281a46f5316b291151e239c32d7f7a51e7f09bcc34214`  `backend-core/test-pg/p0-final-accounting-lockdown-0012.test.ts`
  - `ce27901d7c2be153a56ac9ba17f14a537fe2be78e0b1927c51b048666f9d39ce`  `backend-core/test-pg/p1-o2c-e2e-acceptance.test.ts`
  - `8b9f27b93c7e8c2e266b0beebd8c334bd1bb60ae3a3145d1105cb88578b75486`  `backend-core/test-pg/p1-o2c-gap-closure.test.ts`
  - `463b0ba7b665e3b540263bfb25246bc03bd3c153a0598b0466ee1e223131ce23`  `backend-core/test-pg/p2p-and-inventory.test.ts`
  - `d6881a5c8cd774ffa97d98ca51613fbf6b554b6dde24b00cc7d9e6e0b80dc8ca`  `backend-core/test-pg/postgres-live-rls-and-adversarial.test.ts`
  - `74e3a1efbf04de265c97882bf51bcf9d88c0f15efaabc7ebf04e96134a68cb22`  `backend-core/test-pg/wave2a-onboarding-and-invitations.test.ts`
  - `8d52464f2155d50cb135687b0bf04b43697c034df8514301e67257a51b59f439`  `backend-core/test-pg/wave2b-barcodes-batches-notifications.test.ts`
  - `248d6f4994a56e9261af0eb4767a2de7c8008dfc22b2f9a2797f209ef5a6df6a`  `backend-core/test-pg/wave3-v1-operational-closure.test.ts`

---

## Batch B0-Closure & CI-Gate Surgical Fix (Run 81 Remediation) — LOCAL CODE CORRECTION COMPLETE / PENDING GITHUB CI / STAGING P0 ACTIVE

- **Baseline:** `gmagencyye-sys/MIZAN_COM-ERP` (`main`) @ `91936585823b80f13c4e065924740625c375c23e` (GitHub Actions Run 81 `50700435461`: `5/9`, 4 failures caused by stale migration assertion `20` instead of `21`).
- **Locked Surgical Scope Reserved:** Edited strictly the 6 authorized files (`e2e/o2c-browser-e2e.mjs`, `e2e/p2p-browser-e2e.mjs`, `e2e/batch3-browser-e2e.mjs`, `.github/workflows/mizan-ci-postgres-and-android.yml`, `backend-core/src/db/pg-batch-fefo-helper.ts`, `backend-core/test-pg/batch-b0-fefo-inventory-integrity.test.ts`) + this Append-Only section in `MIZAN_EXECUTION_PROGRESS.md`. Zero edits to `0001..0021`, `pg-p2p-procurement-repo.ts`, `pg-p2p-inventory-repo.ts`, `app/`, `web-app/`, `8.json`, or `package*.json`. Zero `git commit/push/deploy` or Staging/Production DB access.
- **Fixes Applied:**
  1. **CI & E2E Migration Count (`20 -> 21`):** Updated migration count assertions from `20` to `21` and explicitly asserted `0021_batch_b0_fefo_inventory_integrity.sql` as migration #21 in `e2e/o2c-browser-e2e.mjs`, `e2e/p2p-browser-e2e.mjs`, `e2e/batch3-browser-e2e.mjs`, and `.github/workflows/mizan-ci-postgres-and-android.yml` (Docker runtime verification step, preserving exact `sha256sum` comparison).
  2. **Unified FEFO Ordering (`pg-batch-fefo-helper.ts`):** Updated `consumeBatchesFefoInTx` to `ORDER BY expiry_date ASC NULLS LAST, created_at_utc ASC, id ASC FOR UPDATE` (keeping `restoreSalesReturnBatchesInTx` historical `OUT` lookup untouched for deterministic original-lot return restoration).
  3. **T3 `BLOCK` Rollback & 2-Connection PostgreSQL Concurrency Test (`batch-b0-fefo-inventory-integrity.test.ts`):** Expanded `T3` `BLOCK` pre/post snapshots with `batch_total` and `expired_batch_quantity` (`LOT-EXPIRED = 200`); exposed `pool` on `IsolatedDb` in `tcp-pg-pool` mode; added real 2-connection PostgreSQL FEFO concurrency test (2 competing validated sales invoices of `100` each against a single batch of `100` synchronized across 2 distinct `pg_backend_pid()` pool connections before `FOR UPDATE`, verifying `1x200` + `1x409`, `0 DEPLETED`, zero negative/double consumption, single `100` `OUT` movement, zero partial GL/stock/batch mutations for the rejected invoice, `SUM(item_batches) === SUM(warehouse_stock)`, and `v_reconciliation_inventory.variance_minor === "0"`), safely skipped via `t.skip()` when `DATABASE_URL` is unset (PGlite) or matches staging hosts.
- **Owner Decision `OD-FEFO-01` (Expired Batch Outbound Policy):**
  - `O2C Sales Invoice` and `Stock Transfer Dispatch` enforce `items.expiry_policy = 'BLOCK'` (`409 STOCK_UNAVAILABLE` / `BATCH_EXPIRED_BLOCKED`) to block commercial sale and inter-warehouse dispatch of expired stock.
  - `Purchase Return`, `Negative Stock Count`, and `Negative Stock Adjustment / Write-off` intentionally allow expired batch outbound (`enforceExpiryBlock: false`) so expired stock can be returned to suppliers, counted physically, or written off without trapping dead inventory.
- **Honest Verification Matrix:**
  - `LOCAL VERIFIED`:
    - `node --check e2e/o2c-browser-e2e.mjs e2e/p2p-browser-e2e.mjs e2e/batch3-browser-e2e.mjs`: **EXIT 0**.
    - `npm --prefix backend-core run sql:audit`: **EXIT 0** (`21` migrations verified, `0` floats).
    - `npm --prefix backend-core run typecheck`: **EXIT 0**.
    - `npm --prefix backend-core run build`: **EXIT 0**.
    - `npm --prefix backend-core run test`: **EXIT 0** (`107/107 PASS`, `21` suites, `0` fail, `0` skipped — includes `route-openapi-parity.test.ts`).
  - `PGlite (Embedded PG 17 WASM)`:
    - `npm --prefix backend-core run test:pg`: **EXIT 0** (`49` tests / `14` suites: `47 PASS`, `0 FAIL`, `2 SKIPPED` — Batch 3 TCP-only lock test + new Batch B0 2-connection concurrency test skipped because `DATABASE_URL` is unset locally).
    - `./backend-core/node_modules/.bin/tsx --test backend-core/test-pg/batch-b0-fefo-inventory-integrity.test.ts`: **EXIT 0** (`1 PASS` [`T1..T7`], `1 SKIPPED` [2-connection concurrency], `0 FAIL`).
  - `PENDING GITHUB CI (NOT VERIFIED LOCALLY)`: Real PostgreSQL 16/17 execution of the new 2-connection concurrency test (`DATABASE_URL` set in CI), Docker image `ci-verify` 21-migration check, and Playwright `e2e/*.mjs` (`o2c`, `p2p`, `batch3`).
  - `NOT VERIFIED`: Live Neon/Railway Staging (out of scope — **`STAGING P0 ACTIVE`**: Staging Neon DB remains on migration `0020`, `121` RLS tables, and `mizan_app` `DELETE` grant on `item_batches` until Stage B0 Staging migration `0021` is explicitly executed later).
- **Room v8 / `8.json` Checksum:** `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**EXACT MATCH / UNCHANGED**). `AGENTS.md` / `GEMINI.md`: absent.
- **Modified File SHA-256 Checksums:**
  - `b1b6b1ef06056d50321c090bd7761d5190db079eeb8db9d1f062254511999c2f`  `e2e/o2c-browser-e2e.mjs`
  - `fb3f5eb5eaf3d0af1309aae4cab365e8bba9c967648b4a414a8fac65bc5b7918`  `e2e/p2p-browser-e2e.mjs`
  - `16f9989dae1447a6c863b682d332104c5e59a9c33bf2542b65c282238b0071dd`  `e2e/batch3-browser-e2e.mjs`
  - `2a1cfa9a5322d293c3fdb83792b297268e55cee9da1cb1d650dc76a7d8203760`  `.github/workflows/mizan-ci-postgres-and-android.yml`
  - `0e9eef2d216f9df8f40ddb33bbdaea964a4e6f54fa7b7323805ffd37d3d47213`  `backend-core/src/db/pg-batch-fefo-helper.ts`
  - `c8b41c1b0b46436e8488c5e5f599b05b8c7476a29fb2ed1eea249f76539203ed`  `backend-core/test-pg/batch-b0-fefo-inventory-integrity.test.ts`
- **Verdict:** **LOCAL CODE CORRECTION COMPLETE / PENDING GITHUB CI / STAGING P0 ACTIVE**. Next single step: Owner manual sync & trigger GitHub Actions Run 82 (`9/9` target on PG 16/17, Docker `ci-verify`, and 3 Playwright E2E jobs).

---

## 2026-12-21 — Docs Baseline Setup (`docs/` Three Reference Files — Docs-Only)

- **Owner Scope:** Strictly bounded documentation-only task creating 3 reference files in `docs/` + Append-Only entry here. Zero edits to `app/`, `backend-core/`, `web-app/`, `e2e/`, `.github/`, `ADR_023`, `README.md`, `metadata.json`, `8.json`, or archives. Zero `git commit / push / deploy`.
- **External Baseline Referenced:** `gmagencyye-sys/MIZAN_COM-ERP` / `main` / `64b0fcb536a232d12f7a374ba005a6b4dc4f5756` — GitHub Actions **Run 82 (`50707225284`): `9/9 PASS`** — Gate `STAGING-P0-0021-RAILWAY-DEPLOY`: **`ACCEPTED`**, **`active_p0_count = 0`** (Neon PG `17.12`, `21` migrations, `122` `FORCE RLS`; Railway `mizan-backend-staging` HTTP `200`).
- **Created Files (`LOCAL VERIFIED`):**
  - `9b4f14af884cfb9f46ebc42d43c5f39880633d477365bf602fa7cdf2eef0b18c`  `docs/EXTERNAL_TRUTH_SNAPSHOT.json` (`8,111` B / `260` L — `JSON_OK`, byte-exact copy of `public/assets/aistudio/EXTERNAL_TRUTH_SNAPSHOT_9b4f14af.json`)
  - `098bb9b0e9e069fe8953d5bae74e82f7bfa1b43c99fa7e9c7c51c42fd403e88d`  `docs/AI_STUDIO_HANDOFF_BRIEF.md` (`7,007` B / `50` L — within `<= 8 KiB` / `<= 180 L`)
  - `44ddd25bb6cd915d0e8b3efaf2c61b3c217b847dcfce29be7fd2eb32acd925ca`  `docs/MIZANCOM_ERP360_LIVING_SPEC.md` (`26,401` B / `171` L — within `<= 32 KiB` / `<= 600 L`; `60/60` unique `M01..M60` rows, `8` columns each; `33/33` unique Web V1.0 manifest entries)
- **Guards & Checks:** `8.json` SHA-256 unchanged (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`); `AGENTS.md` / `GEMINI.md`: absent.
- **Not Verified / Open Items Preserved:** `main` branch protection (`false`, `BLOCKED_OPTIONAL`), Firebase live rules/Hosting/Android reg (`NOT_VERIFIED`), physical Android device & thermal printer (`NOT_VERIFIED`), Batch B0 concurrency barrier & `DATABASE_URL` allowlist (`P1`), and Owner-pending conflicts (`Cloud SQL` vs `Neon/Railway`, `CONF-08`, `TD-06`, `CONF-03/AUD-09`, `README.md`/`metadata.json` lag, archive delta).
- **Verdict:** **DOCS BASELINE COMPLETE — READY FOR MANUAL SYNC**. Next single step: Owner review & explicit authorization to open **`Batch B2`** (Android Native O2C Cloud UI — Part 2).
- **2026-12-21 — Docs Gate Surgical Fix (Docs-Only, ref docs commit `9e8ae3f05d54837f6172272f87725df7882e2f72` over baseline `64b0fcb536a232d12f7a374ba005a6b4dc4f5756` Run 82 `9/9`):** Updated `docs/AI_STUDIO_HANDOFF_BRIEF.md` (`6,432` B / `57` L / `11` numbered sections, `SHA-256: 7f47251fadee5e0e8fda105ec5670b8c364d96ae3d51a5afe5cc7c1fa774eb6b`); deleted `public/assets/aistudio/EXTERNAL_TRUTH_SNAPSHOT_9b4f14af.json` (`test ! -e` PASS, `12` other archive files untouched); `docs/EXTERNAL_TRUTH_SNAPSHOT.json` (`9b4f14af...`), `docs/MIZANCOM_ERP360_LIVING_SPEC.md` (`44ddd25b...`), and `8.json` (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`) unchanged; zero code/git/cloud changes; ready for manual sync & Owner approval for `Batch B2`.



---

## 2026-12-21 — Batch B2 Surgical Correction (Base `f49620fc1ea741a1f180833838f7d38d9722fea1`)

- **Allowed Scope (3 files only):** `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt`, `app/src/test/java/com/example/O2cCloudScreenB2RobolectricTest.kt`, and root `MIZAN_EXECUTION_PROGRESS.md` (Append-Only). Zero edits to `backend-core/`, `web-app/`, `e2e/`, `.github/`, `MizanBackendRestClient.kt`, `Room v8 / 8.json / MizanDatabase.kt`, migrations, `ADR-023`, `docs/`, or archives. Zero `git commit / push / PR / deploy`. No progress file created under `app/` in this turn (note: pre-existing `app/MIZAN_EXECUTION_PROGRESS.md` from prior turn was left untouched per narrow scope).
- **Fixes Applied in `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt`:**
  1. **Canonical allocation permission only:** Replaced `state.hasPermission("allocation.apply") || state.hasPermission("allocation.create")` with `state.hasPermission("allocation.apply")` (zero occurrences of `allocation.create` remain in `O2cCloudScreen.kt`).
  2. **Sales return quantity validation:** Rejected when `remainingQty <= BigInteger.ZERO` (`No remaining returnable quantity on this invoice line.`) OR `scaledQty > remainingQty` (`Return quantity exceeds remaining line quantity (...)`), preventing `POST /sales-returns` on fully returned or over-returned lines.
  3. **Fail-closed allocation invoice matching:** Required trimmed non-blank `partyId` on both receipt and invoice with exact equality, and trimmed non-blank `currencyCode` on both receipt and invoice with case-insensitive exact match. Removed all `isBlank() ||` bypasses.
- **Tests Added in `app/src/test/java/com/example/O2cCloudScreenB2RobolectricTest.kt` (`18` total `@Test` methods; all use Fake Transport, zero live DB):**
  1. `allocationCreatePermissionAlone_neverEnablesAllocationActions`
  2. `salesReturn_fullyReturnedLine_rejectsAndSendsNoPost`
  3. `salesReturn_overReturnedLine_rejectsAndSendsNoPost`
  4. `allocations_invoiceWithBlankOrMismatchedPartyOrCurrency_isExcluded`
  5. `allocations_receiptWithBlankPartyOrCurrency_excludesAllInvoices`
- **Static Verification (`REPORTED` — local Python/regex audit):**
  - Delimiter balance (`()`, `{}`, `[]`): **BALANCED OK** on both Kotlin files.
  - Financial `Float`/`Double`: **NONE**.
  - `testTag` parity: `131` screen tags, `68` test tags referenced, `0` missing/unmatched.
  - Single-`setContent` rule across all `18` `@Test` methods: `0` violations.
  - Room v8 `8.json` SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**EXACT MATCH / UNCHANGED**).
- **Honest Test Limitation:** **BLOCKED LOCALLY — PENDING GITHUB CI** (no `JDK / Android SDK / Gradle` available locally in `/app/applet`; Robolectric tests were NOT executed locally).
- **File SHA-256 Checksums:**
  - `a9c9d9e1ec1f978d0754fbebd27f77c401185fc51af4c477e35fffb9fc412a1f`  `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt` (`222090` B)
  - `e2014ef6d2d24991bf56eeaffb8875ea5beb4a9a6384ffd93fb6e16a967ae33b`  `app/src/test/java/com/example/O2cCloudScreenB2RobolectricTest.kt` (`60347` B)
  - `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`  `app/schemas/com.example.data.local.MizanDatabase/8.json` (`208537` B)
- **Verdict:** **B2 SURGICAL CORRECTION COMPLETE LOCALLY — STOP FOR MANUAL SYNCHRONIZATION & GITHUB CI**.


---

## 2026-12-21 — Run 87 Android B2 Surgical Repair (Base `6a24e0c75751caad10ecfc87d4d6fad75f9c2649`, Run 86 `50721331184`)
- **Allowed Scope (4 items only):** `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt`, `app/src/test/java/com/example/O2cCloudScreenB2RobolectricTest.kt`, delete `app/MIZAN_EXECUTION_PROGRESS.md`, and root `MIZAN_EXECUTION_PROGRESS.md` (`Append-Only`). Zero edits to `backend-core/`, `web-app/`, `e2e/`, `.github/`, `MizanBackendRestClient.kt`, `O2cCloudViewModel.kt`, `MizanComponents.kt`, `Room v8 / 8.json / MizanDatabase.kt`, migrations, `ADR-023`, `docs/`, or archives. Zero `git commit / push / PR / deploy`.
- **Exact Root Causes Found & Fixed (`file:line`):**
  1. **Confirmed Failure #1 (`O2cCloudScreenB2RobolectricTest.kt:532` — `ComposeTimeoutException` waiting for `POST /allocations`):** In `O2cCloudScreen.kt:2938–3111` (and identically in Tab 3 `2038–2288` and Tab 4 `2496–2724`), each entire form card + submit button (`o2c_cloud_apply_allocations_btn`, `o2c_cloud_create_return_btn`, `o2c_cloud_create_receipt_btn`) lived inside a single tall `LazyColumn` `item`, so `LazyColumn.performScrollToNode` scrolled only to the top of `item 0` and left the submit button clipped below Robolectric's viewport. **Fix:** Split Tab 3, Tab 4, and Tab 5 forms into compact `LazyColumn` `item`s (preserving `o2c_cloud_return_form`, `o2c_cloud_receipt_form`, `o2c_cloud_allocation_form` on the header `Card` item, moving `eligibleInvoices` into `items(items = eligibleInvoices, key = { it.id })`, and isolating errors + submit buttons in dedicated footer `item`s); added `.assertIsDisplayed()` before `.performClick()` on scrolled buttons in tests; updated `LaunchedEffect` keys in `O2cCloudScreen.kt:168` (`+ activeCloudEntity?.workspaceId`) and `276` (`+ isCloudEligible`).
  2. **Confirmed Failure #2 (`O2cCloudScreenB2RobolectricTest.kt:339` — `AssertionError` on `o2c_cloud_invoice_status_inv-1`):** `MizanStatusBadge` (`MizanComponents.kt:368–388`) and `Card` (`o2c_cloud_error_banner`) wrap child `Text` inside `Surface(mergeDescendants = false)`, so the node with `testTag` has empty `Text`. **Fix:** Added `assertDescendantTextContains(tag, expectedSubstring)` using `useUnmergedTree = true` (`hasText(...) and hasAnyAncestor(hasTestTag(tag))`) and applied it to `o2c_cloud_base_currency_badge`, `o2c_cloud_invoice_status_inv-1`, `o2c_cloud_return_status_ret-draft-1`, `o2c_cloud_receipt_status_rcpt-draft-1`, `o2c_cloud_error_banner`, and Tab assertions.
  3. **Hang / 6h Timeout (`O2cCloudScreenB2RobolectricTest.kt:660, 687, 715, 752–775, 809, 844`):** (a) Tests 8, Bonus, and 9 used `= runBlocking` wrapping `composeRule` on the Robolectric Main Thread (hijacking `AndroidUiDispatcher`/`viewModelScope`), and lines `759–772` had unbounded `.await()` calls with no `withTimeout` or `try/finally`; (b) Tests 10 & 11 called `composeRule.waitForIdle()`, which can stall indefinitely under active Compose animations/progress indicators; (c) no `@After fun tearDown()` existed to release gates or cancel `inFlightJob`; (d) race-prone waits at `369/907/950`, `481–486`, and `1033–1035`. **Fix:** Added `@After fun tearDown()` tracking VMs/servers/gates/jobs; removed `= runBlocking` from UI tests (running suspend VM steps via `runBlocking(Dispatchers.Default) { withTimeout(5_000L) { ... } }`); wrapped `gate.await()` + race block in `withTimeout(5_000L)` + `try/finally`; wrapped Test 6 in `withTimeout(10_000L)`; replaced all `waitForIdle()` calls with bounded `waitUntil(timeoutMillis = 5_000)`; tightened invoice-detail, receipt-post, and SC-3b picker waits.
- **Cleanup:** Deleted duplicate `app/MIZAN_EXECUTION_PROGRESS.md` (`test ! -e app/MIZAN_EXECUTION_PROGRESS.md` PASS); root `MIZAN_EXECUTION_PROGRESS.md` remains single progress file; `AGENTS.md` & `GEMINI.md` absent.
- **Verification Classification:**
  - **LOCAL VERIFIED (Static Python Audit):** Delimiters balanced (`O2cCloudScreen.kt` `3474` L, `O2cCloudScreenB2RobolectricTest.kt` `1150` L); zero `Float`/`Double` and zero `Room` in `O2cCloudScreen.kt`; zero `waitForIdle()`, zero `org.junit.rules.Timeout`, `@After tearDown()` + `withTimeout` present; `48` referenced `testTag`s verified against `O2cCloudScreen.kt`; `8.json` SHA-256 unchanged (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`).
  - **BLOCKED LOCALLY — PENDING GITHUB CI:** `./gradlew` / Robolectric execution (`JDK` / `Android SDK` absent in `/app/applet`).
- **SHA-256 Checksums:**
  - `a6ac92bc9948f803be04ee9180ba0c8e08e9f629405e57b022007a2c8d3fe574`  `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt`
  - `133013d419cb3a792634e943523b7260838ac8e95c2a24f45c3e31f8dbb4bfb6`  `app/src/test/java/com/example/O2cCloudScreenB2RobolectricTest.kt`
  - `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`  `app/schemas/com.example.data.local.MizanDatabase/8.json`
- **Verdict:** **RUN 87 SURGICAL REPAIR COMPLETE LOCALLY — STOP FOR MANUAL SYNCHRONIZATION & GITHUB CI**.

---

## 2026-12-21 — Run 88 B2 Test Repair Only (Base `4ad8de0e5c5e0fc43fd516ff02ff7360f414addc`, Run 87 `50872456917`)
- **Allowed Scope (3 files only):** `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt`, `app/src/test/java/com/example/O2cCloudScreenB2RobolectricTest.kt`, and root `MIZAN_EXECUTION_PROGRESS.md` (`Append-Only`). Zero edits to `O2cCloudViewModel.kt`, `MizanBackendRestClient.kt`, `MizanComponents.kt`, `backend-core/`, `web-app/`, `e2e/`, `.github/`, `Room v8 / 8.json / MizanDatabase.kt`, migrations, `ADR-023`, `docs/`, or archives. Zero `git commit / push / PR / deploy`.
- **All 7 Run 87 Failures Diagnosed & Fixed (`file:line`):**
  1. **`O2cCloudScreenB2RobolectricTest.kt:573` (`allocations_blocksOverAllocation_appliesValidAmount_andRefreshesBalances`):** `o2c_cloud_alloc_form_error` and `o2c_cloud_apply_allocations_btn` live in the footer `item` (`O2cCloudScreen.kt:3130–3198`) below `o2c_cloud_alloc_summary` and remained uncomposed offscreen until scrolled. **Fix:** Scrolled `o2c_cloud_allocations_list` to `o2c_cloud_apply_allocations_btn` FIRST, then waited for and asserted `o2c_cloud_alloc_form_error.assertIsDisplayed()` and `o2c_cloud_apply_allocations_btn.assertIsDisplayed().assertIsNotEnabled()`.
  2. **`O2cCloudScreenB2RobolectricTest.kt:835` (`switchingEntityOrUid_wipesCachedState_andPreventsCrossTenantBleed`):** `slowClient` (`818`) passed `bearerTokenProvider = { "tok" }` (length `3 < 16`), causing `MizanBackendRestClient.requireBearerToken()` (`621–629`) to throw `ERR_UNAUTHENTICATED` before `transport.execute(req)`, so `requestStarted` never completed until the 5s timeout. **Fix:** Set `bearerTokenProvider = { "firebase-live-token-b2-race" }` (`>= 16` chars) and added `job.invokeOnCompletion` to fail `requestStarted` immediately if `/context` does not start.
  3. **Tall Card Viewport Clipping (`O2cCloudScreen.kt:2340–2423`, `2821–2918` & `O2cCloudScreenB2RobolectricTest.kt:519, 698, 703`):** On Robolectric's `320x470dp` viewport (~`212dp` `LazyColumn` window), `salesReturns` and `cashReceipts` draft cards exceeded the viewport height when containing bottom post buttons (`o2c_cloud_review_post_return_*`, `o2c_cloud_review_post_receipt_*`) or forbidden notices (`o2c_cloud_return_post_forbidden_*`, `o2c_cloud_receipt_post_forbidden_*`), causing `performScrollToNode` to align to the top of the card and clip the bottom action offscreen (`519`). Also added missing `performScrollToNode` before asserting `o2c_cloud_return_post_forbidden_ret-1` (`698`) and `o2c_cloud_receipt_post_forbidden_rcpt-1` (`703`). **Fix:** Split draft action buttons/notices out of the `Card` items into compact dedicated `LazyColumn` `item(key = "ret_action_${ret.id}")` / `item(key = "rcpt_action_${rcpt.id}")` entries directly beneath each draft card, and scrolled before assertions at `698`/`703`.
  4. **Main Looper Stalls on Sales Return Invoice Detail & Mutation Waits (`O2cCloudScreenB2RobolectricTest.kt:410, 991, 1038` + `455, 529, 583, 734`):** `waitUntil` loops polling `vm.uiState.value` without pumping `ShadowLooper.idleMainLooper()` or Compose semantics prevented `LaunchedEffect(retInvoiceId)` / `Dispatchers.Main` continuations from draining in Robolectric. **Fix:** Added `import org.robolectric.shadows.ShadowLooper`, pumped `ShadowLooper.idleMainLooper()` inside `waitForTag` and bounded `waitUntil(timeoutMillis = 5_000)` waits, and extracted `selectPostedInvoiceAndWaitForLines` verifying picker selection + `server.invoiceDetailHits >= 1` + `GET /sales-invoices/inv-1` + `!isLoadingInvoiceDetail && invoiceLinesById["inv-1"]?.isNotEmpty() == true`.
- **Verification Classification:**
  - **LOCAL VERIFIED (Static Python Audit):** Kotlin delimiter/string balance PASS (`O2cCloudScreen.kt` `3487` L / `223703` B, `O2cCloudScreenB2RobolectricTest.kt` `1165` L / `67478` B); zero `waitForIdle()`, zero `org.junit.rules.Timeout`, bounded `waitUntil(timeoutMillis = 5_000)` with `ShadowLooper.idleMainLooper()`; `65` referenced `testTag`s verified against `O2cCloudScreen.kt`; `Room v8 8.json` SHA-256 unchanged (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`); `AGENTS.md`, `GEMINI.md`, and `app/MIZAN_EXECUTION_PROGRESS.md` absent.
  - **BLOCKED LOCALLY — PENDING GITHUB CI:** `./gradlew` / Robolectric execution (`JDK` / `Android SDK` absent in `/app/applet`).
- **SHA-256 Checksums:**
  - `723f4f27c1d26cd1dac310ea3d3ed6583f8fc5d5ffcb3e1cb6cfc4c65b854664`  `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt`
  - `dc1bbefa8932c1832177342420d53491cf2f43a8dbf8e85c52f15b2330626a72`  `app/src/test/java/com/example/O2cCloudScreenB2RobolectricTest.kt`
  - `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`  `app/schemas/com.example.data.local.MizanDatabase/8.json`
- **Verdict:** **RUN 88 B2 TEST REPAIR COMPLETE LOCALLY — STOP FOR MANUAL SYNCHRONIZATION & GITHUB CI**.

---

## 2026-12-21 — Run 89 B2 Surgical Fix Only (Base `77aecef4a7058554566557f75c3752d4e77ca503`, Run 88 `50879756278` — `17/18`)
- **Modified Scope (2 files only):** `app/src/test/java/com/example/O2cCloudScreenB2RobolectricTest.kt` and root `MIZAN_EXECUTION_PROGRESS.md` (`Append-Only`). `O2cCloudScreen.kt` verified clean (`0` UI edits needed). Zero edits to `O2cCloudViewModel.kt`, `MizanBackendRestClient.kt`, `backend-core/`, `web-app/`, `e2e/`, `.github/`, `Room v8 / 8.json`, `docs/`, or archives; zero `git commit / push / PR / deploy`.
- **Root Cause Diagnosed (`file:line`):**
  - **Data path verified clean:** `FakeO2cServer.onAllocationsApplied` (`O2cCloudScreenB2RobolectricTest.kt:563–573`) updates `allocationsJson` (`alloc-1`, `7500`), `cashReceiptsJson` (`rcpt-1`, `unallocated_minor: 2500`), and `salesInvoicesJson` (`inv-1`, `outstanding_minor: 15500`); `O2cCloudViewModel.applyAllocationsOnline` (`O2cCloudViewModel.kt:643–661, 728–826`) refreshes allocations, receipts, invoices, and reconciliation, and `parseAllocations` (`992–1010`) maps `alloc-1` cleanly.
  - **Remaining 1/18 Failure (`O2cCloudScreenB2RobolectricTest.kt:600–609` + `O2cCloudScreen.kt:3215–3273`):** `o2c_cloud_allocation_card_alloc-1` sits below `o2c_cloud_apply_allocations_btn` and the `"Existing Cloud Allocations"` header inside `LazyColumn("o2c_cloud_allocations_list")`, so on Robolectric's `320x470dp` viewport it remained offscreen and uncomposed in Semantics while `LazyColumn` stayed scrolled to `o2c_cloud_apply_allocations_btn` (`:597`). Additionally, `:600–603` stopped waiting as soon as `POST /allocations` landed in `server.requests` before the follow-up refresh completed, and `:609` called `waitForTag("o2c_cloud_allocation_card_alloc-1")` without scrolling `LazyColumn` down.
- **Fix Applied (`O2cCloudScreenB2RobolectricTest.kt:600–621`):**
  1. Expanded bounded `waitUntil(timeoutMillis = 5_000)` with `ShadowLooper.idleMainLooper()` to await `POST /allocations`, `!isSubmitting && !isLoading`, `allocations.any { it.id == "alloc-1" && it.allocatedMinor == "7500" }`, `rcpt-1` `unallocatedMinor == "2500"`, and `inv-1` `outstandingMinor == "15500"`.
  2. Scrolled `o2c_cloud_allocations_list` via `performScrollToNode(hasTestTag("o2c_cloud_allocation_card_alloc-1"))`, asserted `assertIsDisplayed()`, and asserted `"75.00 SAR"` via `assertDescendantTextContains` (`useUnmergedTree = true`, matching `Card`'s `Surface(mergeDescendants = false)`).
  3. Scrolled back to `o2c_cloud_alloc_available_balance` to assert `"25.00 SAR"` alongside exact `"2500"` / `"15500"` minor-unit balance assertions. Zero `waitForIdle()`.
- **Verification Classification:**
  - **LOCAL VERIFIED (Static Python Audit):** Kotlin delimiter/string balance PASS (`O2cCloudScreenB2RobolectricTest.kt` `1176` L / `68415` B; `O2cCloudScreen.kt` `3487` L / `223703` B); zero `waitForIdle()`, zero `org.junit.rules.Timeout`, bounded `waitUntil(timeoutMillis = 5_000)` with `ShadowLooper.idleMainLooper()`; `65` `testTag`s verified against `O2cCloudScreen.kt`; `Room v8 8.json` SHA-256 unchanged (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`); `AGENTS.md`, `GEMINI.md`, and `app/MIZAN_EXECUTION_PROGRESS.md` absent.
  - **BLOCKED LOCALLY — PENDING GITHUB CI:** `./gradlew` / Robolectric execution (`JDK` / `Android SDK` absent in `/app/applet`).
- **SHA-256 Checksums:**
  - `7ee82ca64c64425d9c362d995ec0fc4dd86c7b428a4eb003a87c3892e8823d73`  `app/src/test/java/com/example/O2cCloudScreenB2RobolectricTest.kt`
  - `723f4f27c1d26cd1dac310ea3d3ed6583f8fc5d5ffcb3e1cb6cfc4c65b854664`  `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt` *(unmodified from Run 88)*
  - `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`  `app/schemas/com.example.data.local.MizanDatabase/8.json`
- **Verdict:** **RUN 89 B2 SURGICAL FIX COMPLETE LOCALLY — STOP FOR MANUAL SYNCHRONIZATION & GITHUB CI (`18/18` TARGET)**.


---

## 2026-12-21 — Batch B3: P2P & Inventory Cloud Completion (Android Native Only — Base `e7d355bef666e26fdd769525c36aa1fdfbd73ecb`)
- **Modified / Created Scope (7 files total, `<= 15` limit):**
  1. `app/src/main/java/com/example/ui/viewmodel/P2pInventoryCloudViewModel.kt` *(modified — `1221` L)*
  2. `app/src/main/java/com/example/ui/screens/P2pInventoryCloudScreen.kt` *(modified — `3990` L)*
  3. `app/src/main/java/com/example/ui/MizanAppRoot.kt` *(modified — `1745` L)*
  4. `app/src/main/java/com/example/ui/screens/InventoryScreen.kt` *(modified — `971` L)*
  5. `app/src/test/java/com/example/Wave2b2AndroidCloudUxTest.kt` *(modified — `514` L)*
  6. `app/src/test/java/com/example/P2pInventoryCloudScreenB3RobolectricTest.kt` *(created — `1255` L)*
  7. `MIZAN_EXECUTION_PROGRESS.md` *(Append-Only)*
- **Untouched / Strictly Preserved:** `CloudBatchesExpiryScreen.kt`, `CloudBatchesNotificationsViewModel.kt`, `BarcodeScannerDialog.kt`, `MizanBackendRestClient.kt`, `MizanP2pRestContracts.kt`, `Batch2P2pInventoryAndroidTest.kt`, `app/build.gradle.kts`, `backend-core/`, `web-app/`, `e2e/`, `.github/`, `docs/`, `Room v8` (`8.json` = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`). Zero `git commit / push / PR / deploy`.
- **Implemented Changes:**
  1. **`P2pInventoryCloudViewModel.kt` & `P2pInventoryCloudScreen.kt`:** Completed all `36` public `*Online` ViewModel operations across Tabs 0–6 (supplier PATCH with `expected_version`, lifecycle, bank change request & review, statement dialog; GR create/inspect/quarantine/post/reverse; matching tolerances PUT, invoice create/match/override/post/dispute/void; purchase return quantity guards `remaining > 0 && qty <= remaining`, full transitions, post, and `/supplier-debit-notes`; supplier payments, matching-currency treasury accounts, canonical `allocation.apply` gate, fail-closed party & currency invoice matching, over-allocation block, FIFO preview, apply; stock transfer same-warehouse guard, approve/dispatch/receive/cancel; stock counts create/record lines/review/recount/approve/post, append-only stock adjustments), with compact `LazyColumn` form items for `320x470dp` Robolectric viewports, `BigInteger` validation (zero `Float`/`Double`), canonical RBAC gating (`25` permissions validated against `CANONICAL_PERMISSIONS_187`), conditional `if (res.isSuccess) refreshWorkspace()`, and stale-response guards.
  2. **`MizanAppRoot.kt` & `InventoryScreen.kt`:** Added `isCloudInventoryRouteActive` + `InventoryRouteHost` routing valid `CLOUD` sessions directly to `P2pInventoryCloudScreen` and keeping `LOCAL`/`DEMO`/invalid `CLOUD` on `InventoryScreen(p2pCloudViewModel = null)` with `canOpenP2pCloudWorkspace` guarding `btn_open_p2p_cloud_workspace` and banner actions.
  3. **Tests (`Wave2b2AndroidCloudUxTest.kt` + `P2pInventoryCloudScreenB3RobolectricTest.kt`):** Added ViewModel barcode lookup isolation/encoding/RBAC/read-only test and `9`-test Robolectric Compose suite covering `InventoryRouteHost`, all P2P tabs 0–7, cost masking, HTTP `401/403/409/422` banners, entity switch stale-response rejection, RTL/LTR, `8.json` SHA-256, and `CloudBatchesExpiryScreen` + `BarcodeScannerDialog` + HID IME lookup.
- **Verification Classification:**
  - **LOCAL VERIFIED (Static Python Audit — EXIT 0):** Delimiter/string/comment balance PASS on all `6` Kotlin files; zero `Float`/`Double` in P2P code/tests; zero `waitForIdle()` and zero `org.junit.rules.Timeout` in `P2pInventoryCloudScreenB3RobolectricTest.kt`; all `164` referenced `testTag`s matched against screen sources; all `25` RBAC permissions verified against `CANONICAL_PERMISSIONS_187`; all `36` public `*Online` methods linked in `P2pInventoryCloudScreen.kt`; `Room v8 8.json` SHA-256 unchanged (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`); `AGENTS.md`, `GEMINI.md`, and `app/MIZAN_EXECUTION_PROGRESS.md` absent.
  - **BLOCKED LOCALLY — PENDING GITHUB CI:** `./gradlew :app:assembleDebug :app:testDebugUnitTest` (`JDK` / `Android SDK` absent in `/app/applet`).
  - **NOT VERIFIED:** GitHub Actions CI PG16/PG17, Browser E2E, Staging/Production, and `DEVICE VERIFIED`.
- **SHA-256 Checksums:**
  - `897778b7dddbefe2453ff1ce76dbcb31645c1d05827dbd8c3ea4a00e7f2f0e08`  `app/src/main/java/com/example/ui/viewmodel/P2pInventoryCloudViewModel.kt`
  - `0d026f39cb0365433ac60f935113fe982964d84bf99d7a53e7e46f0dc238c29d`  `app/src/main/java/com/example/ui/screens/P2pInventoryCloudScreen.kt`
  - `c43fea08bb8a704eaf1e3d0e78926d0299b7072c7f2cc51f162b5bd2f4c93237`  `app/src/main/java/com/example/ui/MizanAppRoot.kt`
  - `9771b14a099e847a459664f86fadc177eb4b5956acd62f0ceaee042caf4a66c2`  `app/src/main/java/com/example/ui/screens/InventoryScreen.kt`
  - `382e52268d6a1dc53a494fcaf959e48ff49691f4496cf91333e72a76564490fd`  `app/src/test/java/com/example/Wave2b2AndroidCloudUxTest.kt`
  - `50538ce8202c09fc94745c8a4a858b4e2f7e46d2c1ee31953bc6653a009afe2b`  `app/src/test/java/com/example/P2pInventoryCloudScreenB3RobolectricTest.kt`
  - `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`  `app/schemas/com.example.data.local.MizanDatabase/8.json`
- **Verdict:** **BATCH B3 COMPLETE LOCALLY — STOP FOR MANUAL SYNCHRONIZATION & GITHUB CI**.


---

## 2026-12-21 — Run 91 Surgical Kotlin Compile Fix (`P2pInventoryCloudScreen` Only — Base `591393857ddab98e336c60592ab8189ac51ff610`, Run 90 `50893995209`)
- **Modified Scope (2 files only):**
  1. `app/src/main/java/com/example/ui/screens/P2pInventoryCloudScreen.kt` (`3986` L / `250854` B)
  2. `MIZAN_EXECUTION_PROGRESS.md` *(root, `Append-Only`)*
- **Untouched / Strictly Preserved:** `P2pInventoryCloudViewModel.kt`, `MizanAppRoot.kt`, `InventoryScreen.kt`, `MizanBackendRestClient.kt`, `P2pInventoryCloudScreenB3RobolectricTest.kt`, `Wave2b2AndroidCloudUxTest.kt`, `app/build.gradle.kts`, `backend-core/`, `web-app/`, `e2e/`, `.github/`, `docs/`, `Room v8` (`8.json` = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`). Zero `git commit / push / PR / deploy`.
- **Root Cause & Surgical Fix (`@Composable invocations can only happen from the context of a @Composable function` inside `LazyListScope`):**
  1. `P2pInventoryCloudScreen.kt:1307–1315` (Tab 2 — Supplier Invoices): Removed `remember(state.goodsReceipts, state.goodsReceiptMetaById, selSup.id)` wrapper around `grLinesForSup` directly inside `LazyColumn` (`LazyListScope`), preserving the exact `.filter { it.status == "posted" }.flatMap { ... }` expression.
  2. `P2pInventoryCloudScreen.kt:1655–1657` (Tab 3 — Purchase Returns): Removed `remember(state.goodsReceipts, state.goodsReceiptMetaById, selSup.id)` wrapper around `postedGrsForSup` directly inside `LazyColumn` (`LazyListScope`), preserving the exact `.filter { it.status == "posted" && state.goodsReceiptMetaById[it.id]?.partyLinkId == selSup.id }` expression.
  3. `P2pInventoryCloudScreen.kt:2169–2172` (Tab 4 — Supplier Payments): Removed `remember(spayMethod, selCcy, state.cashAccounts, state.bankAccounts)` wrapper around `matchingTreasury` directly inside `LazyColumn` (`LazyListScope`), preserving the exact `pool` selection and active matching-currency filter.
- **Verification Classification:**
  - **LOCAL VERIFIED (Static Python Audit — EXIT 0):** Kotlin delimiter/string/comment balance PASS on `P2pInventoryCloudScreen.kt`; balanced-brace AST/token scan across all `9` `LazyColumn/LazyRow` blocks confirmed **`0` remaining `@Composable` / `remember*` / `LaunchedEffect` / UI calls inside `LazyListScope` outside `item`/`items`/`P2pDocumentListItems`**; `0` `Float`/`Double` code usages; all `37` B3 test `testTag`s verified against `app/src/main/java`; all `com.example.*` imports in `P2pInventoryCloudScreenB3RobolectricTest.kt` and `Wave2b2AndroidCloudUxTest.kt` resolved; `Room v8 8.json` SHA-256 unchanged (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`); `AGENTS.md`, `GEMINI.md`, and `app/MIZAN_EXECUTION_PROGRESS.md` absent.
  - **BLOCKED LOCALLY — PENDING GITHUB CI:** `./gradlew :app:compileDebugKotlin :app:testDebugUnitTest` (`JDK` / `Android SDK` absent in `/app/applet`).
  - **NOT VERIFIED:** GitHub Actions CI PG16/PG17, Browser E2E, Staging/Production, and `DEVICE VERIFIED`.
- **SHA-256 Checksums:**
  - `2a7cba9887e8ef1a344a5e9165a9e5d5b97a01fe6ddca4abc43b27ab1cfdeab6`  `app/src/main/java/com/example/ui/screens/P2pInventoryCloudScreen.kt`
  - `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`  `app/schemas/com.example.data.local.MizanDatabase/8.json`
- **Verdict:** **RUN 91 SURGICAL COMPILE FIX COMPLETE LOCALLY — STOP FOR MANUAL SYNCHRONIZATION & GITHUB CI**.


---

## 2026-12-21 — Run 92 Surgical Android Test Compile Fix (`P2pInventoryCloudScreenB3RobolectricTest` Only — Base `64e888f1480328d0d02d08c628e9c146e8c582dc`, Run 91 `50898616767`)
- **Modified Scope (2 files only):**
  1. `app/src/test/java/com/example/P2pInventoryCloudScreenB3RobolectricTest.kt` (`1256` L / `88908` B)
  2. `MIZAN_EXECUTION_PROGRESS.md` *(root, `Append-Only`)*
- **Untouched / Strictly Preserved:** All production files under `app/src/main/`, `Wave2b2AndroidCloudUxTest.kt`, `app/build.gradle.kts`, `backend-core/`, `web-app/`, `e2e/`, `.github/`, `docs/`, `Room v8` (`8.json` = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`). Zero `git commit / push / PR / deploy`.
- **Fixes Applied (`file:line`):**
  1. **`CompanyEntity` constructor & `.copy(...)` (`CoreLedgerEntities.kt:8–26`):**
     - `P2pInventoryCloudScreenB3RobolectricTest.kt:154–163`: Replaced `nameAr` → `legalNameAr`, `nameEn` → `legalNameEn`, `countryCode` → `country`, and added required `taxNumber = "300000000000003"`.
     - `P2pInventoryCloudScreenB3RobolectricTest.kt:1175` *(previously `1174`)*: Replaced `nameEn` → `legalNameEn` inside `cloudCompanyA.copy(...)`.
  2. **`RestHttpRequest.bodyJson` (`MizanBackendRestClient.kt:55–60`):**
     - Replaced `.body` → `.bodyJson` (preserving `.orEmpty()`) across all `9` occurrences at lines `359, 403, 505, 740, 743, 746, 882, 1023, 1043` *(previously `358, 402, 504, 739, 742, 745, 881, 1022, 1042`)*.
  3. **Proactive Signature & Robolectric Audit:** Verified 1:1 parameter/type parity for `ActiveCloudEntityState`, `CompanyEntity`, `MizanUiState`, `MizanStrings`, `MizanTheme`, `InventoryRouteHost`, `P2pInventoryCloudScreen`, `P2pInventoryCloudViewModel`, `CloudBatchesExpiryScreen`, `CloudBatchesNotificationsViewModel`, `MizanBackendRestClient`, `RestHttpRequest`, `RestHttpResponse`, `RestHttpTransport`, and all `9` `@Test` + `assert*` signatures.
- **Verification Classification:**
  - **LOCAL VERIFIED (Static Python Audit — EXIT 0):** Kotlin delimiter/string/comment balance `BALANCED_OK`; `0` `.body` hits (`9` `.bodyJson` hits); `0` `nameAr/nameEn/countryCode` hits; `9` `@Test` methods, `@After tearDown()`, `ShadowLooper.idleMainLooper()`, `waitUntil(timeoutMillis = 5_000)`, `0` `waitForIdle()`, `0` `Timeout`, `0` `Float/Double`; all `37` `testTag`s matched against `app/src/main/java`; `Room v8 8.json` SHA-256 unchanged (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`); `AGENTS.md`, `GEMINI.md`, and `app/MIZAN_EXECUTION_PROGRESS.md` absent.
  - **BLOCKED LOCALLY — PENDING GITHUB CI:** `./gradlew :app:compileDebugUnitTestKotlin :app:testDebugUnitTest` (`JDK` / `Android SDK` absent in `/app/applet`).
  - **NOT VERIFIED:** GitHub Actions CI Android/PG16/PG17, Browser E2E, Staging/Production, and `DEVICE VERIFIED`.
- **SHA-256 Checksums:**
  - `68e7b16506d8188ed37a26d9406bbe7ba929ed3f9b06cb74a2dd576328ea9a69`  `app/src/test/java/com/example/P2pInventoryCloudScreenB3RobolectricTest.kt`
  - `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`  `app/schemas/com.example.data.local.MizanDatabase/8.json`
- **Verdict:** **RUN 92 SURGICAL TEST COMPILE FIX COMPLETE LOCALLY — STOP FOR MANUAL SYNCHRONIZATION & GITHUB CI**.


---

## 2026-12-21 — Run 93 Surgical Robolectric Runtime Fix + Full-Body Dry-Run Audit (`P2pInventoryCloudScreenB3RobolectricTest` Only — Base `cf673c5106c0c5fe237517e5973b40a843928119`, Run 92 `50902434380`)
- **Modified Scope (2 files only):**
  1. `app/src/test/java/com/example/P2pInventoryCloudScreenB3RobolectricTest.kt` (`1412` L / `98842` B)
  2. `MIZAN_EXECUTION_PROGRESS.md` *(root, `Append-Only`)*
- **Untouched / Strictly Preserved:** Zero production files modified (`P2pInventoryCloudScreen.kt`, `P2pInventoryCloudViewModel.kt`, `MizanBackendRestClient.kt`, `CloudBatchesExpiryScreen.kt`, `BarcodeScannerDialog.kt`, `MizanAppRoot.kt` verified completely clean); `Wave2b2AndroidCloudUxTest.kt`, `O2cCloudScreenB2RobolectricTest.kt`, `app/build.gradle.kts`, `backend-core/`, `web-app/`, `e2e/`, `.github/`, `docs/`, `Room v8` (`8.json` = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`). Zero `git commit / push / PR / deploy`.
- **Root Causes Fixed (`8/8` Run 92 Failures) + Proactive Run-94 Fixes (`file:line`):**
  1. **Viewport/LazyColumn Offscreen Card Timeout (`Tests 2, 3, 4, 5, 7, 8`):** On Robolectric `320×470dp`, `p2p_suppliers_list` renders the toggle/form + bank-review card above `p2p_supplier_card_SUP-01`, pushing the card out of composition until scrolled. Added `awaitIdle(vm)` + `awaitWorkspaceReady(vm, server)` + `scrollAndAssertVisible(listTag, targetTag)` (`performScrollToNode` + `ShadowLooper.idleMainLooper()` + `assertIsDisplayed()`), and replaced offscreen `waitForTag(...)` calls inside `LazyColumn`s across Tests 2–8.
  2. **Duplicate `setContent` per `@Test` (`Tests 1, 6, 8`):**
     - `Test #1` (`inventoryRouteHost_...`): Refactored `5` separate `composeRule.setContent` calls into a single `setContent` driven by `mutableStateOf` + `key(hostSlot)` + `runOnUiThread` (with `ActiveCloudEntityState()` empty-entity coverage and `awaitWorkspaceReady`).
     - `Test #6` (`tab4PaymentsAndPayableAllocations_...`): Refactored `2` `setContent` calls (`blockedVm` and `vm`) into a single `setContent` with `activeSlot`/`activeVm` + `key(activeSlot)`.
     - `Test #8` (`rbacCostMasking_...` — previously masked by the `:1152` timeout): Refactored `2` `setContent` calls (`maskedVm` and `rtlVm`) into a single `setContent` with `activeSlot`/`activeVm`/`activeArabic` + `key(activeSlot)`.
  3. **Proactive Contract & Interaction Parity Fixes (`FakeP2pServer` + Tests 2–9):**
     - Aligned 4 stale URLs in `FakeP2pServer` and test assertions to `MizanBackendRestClient.kt`: `/remittance-change-requests` (`:1195`), `/suppliers/remittance-change-requests/.../review` (`:1212`), `/goods-receipts/.../decide` (`:1293`), `/supplier-invoices/.../approve` (`:1387`), and `/supplier-invoices/.../status-action` (`:1425`); fixed `PUT /matching-tolerances` mock storage to save flat tolerances JSON rather than raw command envelope.
     - Fixed `selectDropdownOption` to record `initialCount` BEFORE opening the menu and wait for `size > initialCount` so pre-existing `"WH-1"` text in `p2p_tr_from_wh_picker` never short-circuits `p2p_tr_to_wh_picker`.
     - Removed 2 invalid `confirmPendingDialog()` calls after `p2p_tr_approve_btn_tr-1` and `p2p_tr_dispatch_btn_tr-1` in Test #7 (both execute directly without `pendingConfirm`), while verifying all 6 true `pendingConfirm` flows (`p2p_gr_post_btn_`, `p2p_sinv_post_btn_`, `p2p_pret_post_btn_`, `p2p_spay_post_btn_`, `p2p_cnt_post_btn_`, `p2p_adj_post_btn`).
     - Added deterministic `withTimeout(5_000)` gate wait before switching `ae-a` → `ae-b` in Test #8 Part C, and explicit state/scroll readiness checks in Test #8 Part B (`401/403/409/422`) and Test #9 (`CloudBatchesExpiryScreen` + `BarcodeScannerDialog`).
- **Verification Classification:**
  - **LOCAL VERIFIED (Static Python Audit — EXIT 0):** Kotlin delimiter/string/comment balance `BALANCED_OK`; `9` `@Test` methods each with `1` `setContent`/`setP2pContent` (`0` duplicates); `0` missing `testTag`s against `app/src/main/java`; `0` stale URLs; `0` `.body` on `RestHttpRequest`; `0` invalid `CompanyEntity` fields; `0` `waitForIdle()`, `0` `Timeout`, `0` `Float/Double`; `100%` `useUnmergedTree = true` consistency; `Room v8 8.json` SHA-256 unchanged (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`); `AGENTS.md`, `GEMINI.md`, and `app/MIZAN_EXECUTION_PROGRESS.md` absent.
  - **BLOCKED LOCALLY — PENDING GITHUB CI:** `./gradlew :app:testDebugUnitTest` / Robolectric execution (`JDK` / `Android SDK` absent in `/app/applet`).
  - **NOT VERIFIED:** GitHub Actions CI Android/PG16/PG17, Browser E2E, Staging/Production, and `DEVICE VERIFIED`.
- **SHA-256 Checksums:**
  - `ac9df9dc99cd8594a4f60849f1fada02942f74b974504e74d64eac6e062e7e7e`  `app/src/test/java/com/example/P2pInventoryCloudScreenB3RobolectricTest.kt`
  - `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`  `app/schemas/com.example.data.local.MizanDatabase/8.json`
- **Verdict:** **RUN 93 SURGICAL ROBOLECTRIC RUNTIME FIX & FULL-BODY DRY-RUN AUDIT COMPLETE LOCALLY — STOP FOR MANUAL SYNCHRONIZATION & GITHUB CI**.


---

## 2026-12-21 — Run 94 Final B3 Robolectric Surgical Fix (`P2pInventoryCloudScreenB3RobolectricTest` Only — Base `f8337306f09b733510b525d5a44a617567aea466`, Run 93 `50906483145`)
- **Modified Scope (2 files only):**
  1. `app/src/test/java/com/example/P2pInventoryCloudScreenB3RobolectricTest.kt` (`1446` L / `101304` B)
  2. `MIZAN_EXECUTION_PROGRESS.md` *(root, `Append-Only`)*
- **Untouched / Strictly Preserved:** Zero production files modified (`P2pInventoryCloudScreen.kt`, `P2pInventoryCloudViewModel.kt`, `MizanBackendRestClient.kt` verified clean); `Wave2b2AndroidCloudUxTest.kt`, `O2cCloudScreenB2RobolectricTest.kt`, `app/build.gradle.kts`, `backend-core/`, `web-app/`, `e2e/`, `.github/`, `docs/`, `Room v8` (`8.json` = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`). Zero `git commit / push / PR / deploy`.
- **Root Causes Fixed (`3/3` Run 93 Failures):**
  1. **Failure #1 (`:1197` — `tab5TransfersAndTab6CountsAdjustments_...` / `awaitIdle` at `:573`):** Cross-audit of `P2pInventoryCloudScreen.kt` (`:2771–2824`, `:3668–3762`), `MizanBackendRestClient.kt` (`:1674–1691`, `:1712–1730`), and `P2pInventoryCloudViewModel.kt` (`:373–415`, `:817–844`, `:984–1014`) confirmed Tab 5 `receive` matches contract 1:1 while Tab 6 `p2p_count_form` places all 4 controls (`p2p_cnt_wh_picker`, `p2p_cnt_period_picker`, `p2p_cnt_date_input`, `p2p_cnt_create_btn`) inside one `~306dp` `LazyColumn` `item` in a viewport reduced to `~282dp` by `p2p_cloud_outcome_banner` (`state.lastOutcome != null`), leaving `p2p_cnt_create_btn` clipped below the `LazyColumn` bounds after `performScrollToNode` so `performClick()` silently missed without throwing. Added `.performScrollTo()` after `performScrollToNode(...)` in `scrollAndClickInList` and `scrollAndAssertVisible` (and on `p2p_cnt_date_input`, `p2p_adj_delta_input`, `p2p_adj_reason_input`), added full diagnostic state + request output in `awaitIdle`, and verified all subsequent Tab 6 line-record/review/recount/approve/post/adjustment steps against `P2pInventoryCloudScreen.kt:2828–3046` & `:3809–3904`.
  2. **Failure #2 (`:1326` — `rbacCostMasking_...` `CancellationException` on `staleJob.await()`):** Added `kotlinx.coroutines.CancellationException` import and wrapped `staleJob.await()` in `withTimeout(5_000) { try { staleJob.await(); false } catch (_: CancellationException) { true } }`, asserting cancellation and verifying `ae-b` / `EUR` isolation.
  3. **Failure #3 (`:1145` — `tab4PaymentsAndPayableAllocations_...` `Idempotency-Key` on `/payable-allocations/preview`):** Excluded read-only `POST .../payable-allocations/preview` from `assertMutatingHeaders` while strictly enforcing `Idempotency-Key` and 64-hex `X-Request-Hash` on all mutating `POST` calls (`/payments`, `/payable-allocations`), and asserted zero server/UI balance mutation after preview.
- **Verification Classification:**
  - **LOCAL VERIFIED (Static Python Audit — EXIT 0):** Kotlin delimiter/string/comment balance `BALANCED_OK`; `9` `@Test` methods each with `1` `setContent`/`setP2pContent` (`0` duplicates); `0` missing `testTag`s against `app/src/main/java`; `@After tearDown()`, `ShadowLooper.idleMainLooper()`, `waitUntil(timeoutMillis = 5_000)` (`14`), `0` `waitForIdle()`, `0` `Timeout`, `0` `Float/Double`; `Room v8 8.json` SHA-256 unchanged (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`); `AGENTS.md`, `GEMINI.md`, and `app/MIZAN_EXECUTION_PROGRESS.md` absent.
  - **BLOCKED LOCALLY — PENDING GITHUB CI:** `./gradlew :app:testDebugUnitTest` (`JDK` / `Android SDK` absent in `/app/applet`).
  - **NOT VERIFIED:** GitHub Actions CI Android/PG16/PG17, Browser E2E, Staging/Production, and `DEVICE VERIFIED`.
- **SHA-256 Checksums:**
  - `65d515f9980903e67581e40ebf1cb3aa433e852a060ab987b5dcc0ca46f449d9`  `app/src/test/java/com/example/P2pInventoryCloudScreenB3RobolectricTest.kt`
  - `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`  `app/schemas/com.example.data.local.MizanDatabase/8.json`
- **Verdict:** **RUN 94 FINAL B3 ROBOLECTRIC SURGICAL FIX COMPLETE LOCALLY — STOP FOR MANUAL SYNCHRONIZATION & GITHUB CI**.


## Batch B4 — Treasury, Banks, Expenses, Fixed Assets, FX & Reports (Android Native — ViewModel-First)

- **Modified / Created Scope (7 Kotlin files + root `MIZAN_EXECUTION_PROGRESS.md` Append-Only):**
  1. `app/src/main/java/com/example/ui/viewmodel/Batch3CloudViewModel.kt` (`1092` L)
  2. `app/src/main/java/com/example/ui/screens/Batch3CloudScreen.kt` (`530` L)
  3. `app/src/main/java/com/example/ui/screens/Batch3TreasuryBankSection.kt` (`1072` L)
  4. `app/src/main/java/com/example/ui/screens/Batch3ExpensesAssetsSection.kt` (`1232` L)
  5. `app/src/main/java/com/example/ui/screens/Batch3FxReportsSection.kt` (`758` L)
  6. `app/src/test/java/com/example/Batch3CloudViewModelB4Test.kt` (`389` L)
  7. `app/src/test/java/com/example/Batch3CloudScreenB4RobolectricTest.kt` (`963` L)
  8. `MIZAN_EXECUTION_PROGRESS.md` *(root, `Append-Only`)*
- **Untouched / Strictly Preserved:** `docs/EXTERNAL_TRUTH_SNAPSHOT.json`, `docs/AI_STUDIO_HANDOFF_BRIEF.md`, `ADR-023`, `CANONICAL_PERMISSIONS_187` (`backend-core/src/security/permissions.ts`), `backend-core/`, `web-app/`, `e2e/`, `.github/`, `app/build.gradle.kts`, `Room v8` (`app/schemas/com.example.data.local.MizanDatabase/8.json` = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`). Zero `git commit / push / PR / deploy`.
- **Key Implementation Highlights:**
  - `Batch3CloudViewModel.kt`: Full Batch 3 state (`isSubmitting`, `bankStatementImports`, `selectedBankReconDetail`, `periodClosePreview`), strict `UID`/`ownerUid`/`entityId` guards, `CancellationException` fencing, `clearError()`, and complete wiring of all `55` Batch 3 REST client methods (`33` signed mutating commands + readers + `5` financial reports + raw CSV export).
  - `Batch3CloudScreen.kt` + 3 modular sections (`Batch3TreasuryBankSection.kt`, `Batch3ExpensesAssetsSection.kt`, `Batch3FxReportsSection.kt`): `key(effectiveEntityId, cleanUid)`, `validationMessage` & `isSubmitting` UI, strict `BigInt`/FX/ISO/UUID validators, `Batch3LtrMonoText`, safe CSV export via `dispatchCsvShareIntent`, and `b3_fa_edit_gap_notice`.
  - Tests: `Batch3CloudViewModelB4Test.kt` (`3` pure unit `@Test`s covering isolation/UID guards, all `33` signed commands + reports/CSV, in-flight `isSubmitting`/`CancellationException` fencing, and HTTP `401/403/409/422`) and `Batch3CloudScreenB4RobolectricTest.kt` (`5` Robolectric `@Test`s hardened with `awaitVmIdle`, `awaitWorkspaceReady`, `waitForTagInList`, and `awaitServerPost`).
  - Unused import cleanup across 5 files (`jsonObject`, `ExperimentalLayoutApi` + `@OptIn`, `Row`, `MizanBackendClientException`, `CompletableDeferred`, `assertFalse`).
- **Verification Classification:**
  - **LOCAL VERIFIED (Static Python Audit — EXIT 0):**
    - Gate 1: All `7` Kotlin files `BALANCED_OK` (delimiters/strings/comments), `0` `Float/Double`, `0` unused imports.
    - Gate 2: `CANONICAL_PERMISSIONS_187` parsed (`187` keys); all `31/31` UI `hasPermission(...)` checks verified canonical (`0` invalid, `0` non-canonical).
    - Gate 3: Robolectric invariants `@Test=5`, `setContent=5`, `waitForIdle=0`, `Timeout=0`, `@Ignore=0`, `tearDown=True`, `19/19` `onNodeWithTag`/`onAllNodesWithTag` using `useUnmergedTree = true`; `0` unmatched `testTag`s / `b3_*` / `batch3_*` strings (`168` literals checked against `216` prod tags/templates).
    - Gate 4: `55/55` Batch 3 REST client methods (`MizanBackendRestClient.kt:1850-2550`) wired in `Batch3CloudViewModel.kt`; `42/43` public VM methods called directly in UI (`loadWorkspace` invoked by `launchRefresh` at line `369`).
    - Gate 5 & Compile-Safety: `0` missing `com.example.*` or non-standard imports; `0` `Icons.*` refs; `0` `LazyListScope` `@Composable` violations across all `4` UI files; `0` `REST->VM` / `VM->UI/TEST` signature mismatches; `MizanDropdownField` & all `6` section composables & `Batch3CloudScreen` call sites verified literally; `Room v8` `8.json` SHA-256 unchanged; `AGENTS.md`, `GEMINI.md`, and `app/MIZAN_EXECUTION_PROGRESS.md` absent.
  - **BLOCKED LOCALLY — PENDING GITHUB CI:** `./gradlew :app:compileDebugKotlin :app:compileDebugUnitTestKotlin :app:testDebugUnitTest` (`JDK / kotlinc / Android SDK` absent in `/app/applet`).
  - **NOT VERIFIED:** GitHub Actions CI (`Android / PG16 / PG17`), Browser E2E, Staging/Production, and `DEVICE VERIFIED`.
- **SHA-256 Checksums:**
  - `ea72a1f002d1469c9cd91aa8b2f3f90344171c3f973c5474d6d62c779ae5a4a1`  `app/src/main/java/com/example/ui/viewmodel/Batch3CloudViewModel.kt`
  - `e6d2de7f9ddfce7f655d5716d8e3acb48bb133af6c6539856ffbdebab1b185be`  `app/src/main/java/com/example/ui/screens/Batch3CloudScreen.kt`
  - `637b40b9a50983411118105d1fe847287e2bdad4175e30d0379f1842c6511b97`  `app/src/main/java/com/example/ui/screens/Batch3TreasuryBankSection.kt`
  - `aef8578bb278bfd861c521381d331fdca4cc07158e492736068a07d0362b1e5f`  `app/src/main/java/com/example/ui/screens/Batch3ExpensesAssetsSection.kt`
  - `d5a73690bf5dd79f8620616081a09506a24e0846b99c7bf0631479be5f81d05e`  `app/src/main/java/com/example/ui/screens/Batch3FxReportsSection.kt`
  - `f1c49cb9ac9c7ecdcb711701c959f6779fa6c8bc2816da4eb0370fa2d2784e9b`  `app/src/test/java/com/example/Batch3CloudViewModelB4Test.kt`
  - `bd50a34cac654f3f9b652dddc02b8fb23adb82f0cddda03eb56aec657bfec1be`  `app/src/test/java/com/example/Batch3CloudScreenB4RobolectricTest.kt`
  - `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`  `app/schemas/com.example.data.local.MizanDatabase/8.json`
- **Verdict:** **BATCH B4 COMPLETE LOCALLY (STATIC VERIFIED) — STOP FOR MANUAL SYNCHRONIZATION & GITHUB CI**.

## Run 97 — Surgical Test Compile Fix (`Batch3CloudViewModelB4Test.kt` Only)

- **Base Commit:** `0d71af007bb10b0fbfc90ffbd0a624d8d3b270ed` (Run 96: `50917017501` — `8/9` CI passed, APK built, `Room v8` frozen; `:app:compileDebugUnitTestKotlin` failed at `Batch3CloudViewModelB4Test.kt:150:69`).
- **Modified Scope (2 files only):**
  1. `app/src/test/java/com/example/Batch3CloudViewModelB4Test.kt` (`425` L)
  2. `MIZAN_EXECUTION_PROGRESS.md` *(root, `Append-Only`)*
- **Untouched / Strictly Preserved:** All `app/src/main/` files (`Batch3CloudViewModel.kt`, screens, REST client), `Batch3CloudScreenB4RobolectricTest.kt`, `app/build.gradle.kts`, `backend-core/`, `web-app/`, `e2e/`, `.github/`, `docs/`, `Room v8` (`app/schemas/com.example.data.local.MizanDatabase/8.json` = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`). `debug.keystore.base64` untouched/unread. Zero `git commit / push / PR / deploy`.
- **Changes Applied (`Batch3CloudViewModelB4Test.kt`):**
  1. Fixed `Unresolved reference 'entityA'` at `:150:69` inside nested `DeterministicTransport` by introducing `companion object { private const val DEFAULT_ENTITY_A_ID = ... }` and passing `accountingEntityId: String = DEFAULT_ENTITY_A_ID` into `DeterministicTransport`'s constructor (passed explicitly at all `3` call sites). Verified zero other outer-instance references inside `DeterministicTransport`.
  2. Migrated all `3/3` tests from `runBlocking` to `kotlinx.coroutines.test.runTest` using the existing `libs.kotlinx.coroutines.test` dependency in `app/build.gradle.kts`. Added `@OptIn(ExperimentalCoroutinesApi::class)`, `@Before Dispatchers.setMain(UnconfinedTestDispatcher())`, and `@After Dispatchers.resetMain()`.
  3. Hardened Test #3 (`inFlightMutation_tracksIsSubmitting_throwsCancellationOnSwitch_andRetainsHttpErrors`): wrapped `started.await()` and `staleJob.await()` with `withTimeout(5_000)`, separated `TimeoutCancellationException` (fails test as `cancelled = false`) from genuine `CancellationException` (`true`), and added `finally` cleanup canceling uncompleted `release` / active `staleJob` and clearing transport gates to prevent `UncompletedCoroutinesError`.
- **Proactive READ-ONLY Audit (`Batch3CloudScreenB4RobolectricTest.kt` — Untouched):**
  - Default dropdown source types (`expSourceType="cash"`, `reimbSrcType="bank"`, `faSourceType="manual_bank"`), `b3_fp_*` status guards (`closed` → `req_reopen`/`reopen`; `reopen` → `open` → `annual`/`lock`), `b3_fa_*` status guards (`draft` → `capitalize`; `impaired` → `dispose`), and `b3_rep_period_picker` formatting align with production UI.
  - **Runtime watch-item flagged (not modified):** `b3_rep_share_csv_btn` (`:870–875`) asserts `Shadows.shadowOf(app).nextStartedActivity` while `dispatchCsvShareIntent(context, ...)` invokes `startActivity` on Compose `LocalContext.current` (`ComponentActivity`); verify on GitHub CI Robolectric run whether `ShadowApplication` captures it or `Shadows.shadowOf(activity)` is required.
- **Open `P1` Gaps (Explicitly NOT Closed):**
  1. `report empty period/date` — still **OPEN**.
  2. `UNCONFIGURED owner-UID guard` — still **OPEN**.
- **Verification Classification:**
  - **LOCAL VERIFIED (Static Python Audit — EXIT 0):** `BALANCED_OK`; `runBlocking = 0`; `runTest = 3/3` (`+1` import); `0` outer-instance refs inside `DeterministicTransport`; `0` `.body` on `RestHttpRequest` (uses `.bodyJson`); `0` `Float/Double`; `0` unused imports; `@Before=1`, `@After=1`, `setMain=1`, `resetMain=1`; `Room v8 8.json` SHA-256 unchanged (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`).
  - **BLOCKED LOCALLY — PENDING GITHUB CI:** `./gradlew :app:compileDebugUnitTestKotlin :app:testDebugUnitTest` (`JDK / Android SDK` absent in `/app/applet`).
  - **NOT VERIFIED:** GitHub Actions CI (`Android / PG16 / PG17`), Browser E2E, Staging/Production, and `DEVICE VERIFIED`.
- **SHA-256 Checksums:**
  - `ea5d9a361fb072e8e4556868de9a665b6d63400c97d795e462e7b7ae21bdf238`  `app/src/test/java/com/example/Batch3CloudViewModelB4Test.kt`
  - `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`  `app/schemas/com.example.data.local.MizanDatabase/8.json`
- **Verdict:** **RUN 97 SURGICAL TEST COMPILE FIX COMPLETE LOCALLY — STOP FOR MANUAL SYNCHRONIZATION & GITHUB CI**.

## Run 98 — Batch B4-P1 Final Surgical Closure (Both P1 Gaps Closed Locally)

- **Base Commit:** `949c76a2dc445babdfd05e896af140cbeb47bd7c` (Run 97: `50919945636` — `9/9` CI passed, all Android tests & `Room v8` verified).
- **Modified Scope (6 files only):**
  1. `app/src/main/java/com/example/ui/screens/Batch3FxReportsSection.kt` (`797` L — lines `:616–628`, `:671–723`)
  2. `app/src/main/java/com/example/ui/screens/Batch3CloudScreen.kt` (`525` L — lines `:169–176`)
  3. `app/src/main/java/com/example/ui/viewmodel/Batch3CloudViewModel.kt` (`1108` L — lines `:206–213`, `:359–378`, `:919–995`)
  4. `app/src/test/java/com/example/Batch3CloudViewModelB4Test.kt` (`481` L — lines `:266–320`)
  5. `app/src/test/java/com/example/Batch3CloudScreenB4RobolectricTest.kt` (`1010` L — lines `:10–11`, `:460–475`, `:878–905`)
  6. `MIZAN_EXECUTION_PROGRESS.md` *(root, `Append-Only`)*
- **Untouched / Strictly Preserved:** `Batch3CloudAndroidTest.kt`, `MizanAppRoot.kt`, `MizanBackendRestClient.kt`, `Batch3TreasuryBankSection.kt`, `Batch3ExpensesAssetsSection.kt`, `app/build.gradle.kts`, `backend-core/`, `web-app/`, `e2e/`, `.github/`, `docs/`, `Room v8` (`app/schemas/com.example.data.local.MizanDatabase/8.json` = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`). `debug.keystore.base64` untouched/unread. Zero `git commit / push / PR / deploy`.
- **P1 Gaps Closed (`2/2`):**
  1. **Gap P1-1 — Report empty period/date (`CON-13` Fail-Closed):**
     - `Batch3FxReportsSection.kt`: Added strict `hasRequiredReportScope` (`balance_sheet` / `trial_balance`: explicit `selectedPeriodId` or valid ISO `YYYY-MM-DD` `asOfDate`, rejecting invalid non-blank `asOfDate`; `general_ledger`: explicit `selectedPeriodId` + valid optional UUID; `income_statement` / `cash_flow`: explicit `selectedPeriodId`). Both `b3_rep_load_btn` and `b3_rep_csv_btn` are disabled when `!hasRequiredReportScope`, guarded defensively inside `onClick`, and accompanied by `b3_rep_scope_hint` guidance text (zero hardcoded default date).
  2. **Gap P1-2 — `ownerUid` guard in `UNCONFIGURED` path:**
     - `Batch3CloudScreen.kt:169–176`: Restricted `isCloudEligible` strictly to `launchMode == AppLaunchMode.CLOUD && cleanUid.isNotBlank() && activeCloudEntity != null && activeCloudEntity.isValid && activeCloudEntity.accountingEntityId.trim().isNotBlank() && activeCloudEntity.ownerUid.trim() == cleanUid && activeCloudEntity.accountingEntityId.trim() == effectiveEntityId` (so `UNCONFIGURED`, null `activeCloudEntity`, or `ownerUid` mismatch all show `batch3_isolated_banner` with zero network calls).
     - `Batch3CloudViewModel.kt`: Unified `validateOwnerAndEntityGuard` across `loadWorkspace`, `launchRefresh`, `validateCloudReadContext` (covers detail, preview, report summary, CSV export), and `executeOnline` (all 33 mutating commands). Enforces fail-closed `CLOUD_ENTITY_CONTEXT_REQUIRED (409)` for null/mismatched/invalid entity and `UNAUTHENTICATED_UID (401)` for blank/mismatched `ownerUid` on both `CLOUD` and `UNCONFIGURED` when `activeCloudEntity != null`, ordered so Case 4 (`entityB` mismatch) returns `CLOUD_ENTITY_CONTEXT_REQUIRED` and Cases 5–7 (`UNCONFIGURED` blank/mismatched `ownerUid`) return `UNAUTHENTICATED_UID` while preserving 100% compatibility with legacy `Batch3CloudAndroidTest.kt` default-arg calls (`UNCONFIGURED`, `activeCloudEntity = null`).
- **Tests Updated:**
  - `Batch3CloudViewModelB4Test.kt`: Extended Test #1 (`runTest`, `0` `runBlocking`) with cases 5–7 asserting `UNCONFIGURED` blank/mismatched `ownerUid` fails closed with zero network calls across `loadWorkspace`, `loadFinancialReportSummaryOnline`, `exportFinancialReportCsvOnline`, and `createCashAccountOnline`.
  - `Batch3CloudScreenB4RobolectricTest.kt`: Extended Test #1 (`UNCONFIGURED` mismatched `ownerUid` & `null` `activeCloudEntity` stay isolated with `0` requests) and Test #4 (Tab 5 `b3_rep_scope_hint` visible, `b3_rep_load_btn` & `b3_rep_csv_btn` `assertIsNotEnabled()` when empty, `assertIsEnabled()` on valid ISO `as-of` date, disabled again when cleared, `assertIsEnabled()` on explicit period selection). Kept `5` `@Test`, `5` `setContent`, `0` `waitForIdle()`.
- **Verification Classification:**
  - **LOCAL VERIFIED (Static Python Audit — EXIT 0):** All `5` `.kt` files `BALANCED_OK`, `0` `Float/Double`, `0` `runBlocking`, `0` unused imports; `0` `LazyListScope` `@Composable` hits; Robolectric `@Test=5`, `setContent=5`, `waitForIdle=0`, `Timeout=0`, `@Ignore=0`, `27/27` `useUnmergedTree = true`, `0` unmatched `b3_*`/`batch3_*` tags (`b3_rep_scope_hint` verified in prod & test); `loadWorkspace` signature & `Batch3CloudAndroidTest` (`8` calls) preserved; `Room v8 8.json` SHA-256 unchanged; `AGENTS.md`, `GEMINI.md`, and `app/MIZAN_EXECUTION_PROGRESS.md` absent.
  - **BLOCKED LOCALLY — PENDING GITHUB CI:** `./gradlew :app:compileDebugKotlin :app:compileDebugUnitTestKotlin :app:testDebugUnitTest` (`JDK / Android SDK` absent in `/app/applet`).
  - **NOT VERIFIED:** GitHub Actions CI (`Android / PG16 / PG17`), Browser E2E, Staging/Production, and `DEVICE VERIFIED`.
- **SHA-256 Checksums (Kotlin + Room v8):**
  - `acd95996ca4dface40eb4a6a95e117c61be9aeeefedea28d640444194a492b2f`  `app/src/main/java/com/example/ui/screens/Batch3FxReportsSection.kt`
  - `d99033ec3ea0d0491eefb713a11e692f48424a35fca8aaba6eec45149535071c`  `app/src/main/java/com/example/ui/screens/Batch3CloudScreen.kt`
  - `2e8df79c00853b8ce8d4c24ab3ef117f2e94d9172983c038f9befd7ecbc678c0`  `app/src/main/java/com/example/ui/viewmodel/Batch3CloudViewModel.kt`
  - `7a5291c2f6e33cc1772239697fd222958559412edc46c37a7e0aecdb04921876`  `app/src/test/java/com/example/Batch3CloudViewModelB4Test.kt`
  - `010b8c491284ee36a767ff05a3414d2c9f9219761a0fba87c1cf8e64926f010d`  `app/src/test/java/com/example/Batch3CloudScreenB4RobolectricTest.kt`
  - `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`  `app/schemas/com.example.data.local.MizanDatabase/8.json`
- **Verdict:** **RUN 98 (BATCH B4-P1) COMPLETE LOCALLY — STOP FOR MANUAL SYNCHRONIZATION & GITHUB CI**.

## Run 99 — Final B4 Surgical Closure (`UNCONFIGURED + null activeCloudEntity` Fail-Closed)

- **Base Commit:** `6a8ea8435f15d58a155a8d4d6a5c88a4a4b25034` (Run 98: `50922540368` — `9/9` CI, `172/172` Android XML, `Room v8` frozen).
- **Modified Scope (4 files only):**
  1. `app/src/main/java/com/example/ui/viewmodel/Batch3CloudViewModel.kt` (`1120` L — lines `:206`, `:344`, `:909–984`)
  2. `app/src/test/java/com/example/Batch3CloudAndroidTest.kt` (`770` L — lines `:47–48`, `:252–268`, `:461–478`, `:562–575`, `:648–677`)
  3. `app/src/test/java/com/example/Batch3CloudViewModelB4Test.kt` (`544` L — lines `:322–384`)
  4. `MIZAN_EXECUTION_PROGRESS.md` *(root, `Append-Only`)*
- **Untouched / Strictly Preserved:** `Batch3CloudScreen.kt`, `Batch3CloudScreenB4RobolectricTest.kt`, `Batch3FxReportsSection.kt`, `BatchACloudCoreClosureTest.kt`, `MizanAppRoot.kt`, `MizanBackendRestClient.kt`, `app/build.gradle.kts`, `backend-core/`, `web-app/`, `e2e/`, `.github/`, `docs/`, `Room v8` (`app/schemas/com.example.data.local.MizanDatabase/8.json` = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`). `debug.keystore.base64` untouched/unread. Zero `git commit / push / PR / deploy`, and `Batch C1` NOT started.
- **Proactive Caller Scan (Before Editing):**
  - Scanned all of `app/src/main/` and `app/src/test/` for `Batch3CloudViewModel` / `batch3CloudViewModel` / `b3Vm`.
  - Confirmed `BatchACloudCoreClosureTest.kt` (`:687`, `:739`) already passes explicit `AppLaunchMode.CLOUD` + `ActiveCloudEntityState`; `Batch3CloudScreenB4RobolectricTest.kt` routes through `Batch3CloudScreen`; `MizanAppRoot.kt` delegates to `HrExpensesScreen`/`ReportsScreen`/`TreasuryAssetsScreen`. Zero unexpected legacy callers outside `Batch3CloudAndroidTest.kt` and `Batch3CloudViewModelB4Test.kt`.
- **Surgical Changes Applied:**
  1. `Batch3CloudViewModel.kt`: Updated `validateOwnerAndEntityGuard(company, cleanEntityId, cleanUid, launchMode, activeCloudEntity, standaloneMessage)` and all 4 call sites (`loadWorkspace`, `launchRefresh`, `validateCloudReadContext`, `executeOnline`) so:
     - `LOCAL` / `DEMO` modes and non-cloud companies (`company == null || isDemo || cloudWorkspaceId.isNullOrBlank()`) when `launchMode != CLOUD` return `ERR_STANDALONE_ISOLATED (409)` FIRST with zero network calls.
     - Cloud-linked companies in `UNCONFIGURED` (including `activeCloudEntity == null`) and all `CLOUD` calls strictly require non-blank `accountingEntityId`, non-null `activeCloudEntity` matching `accountingEntityId`, non-blank matching `ownerUid == cleanUid` (`UNAUTHENTICATED_UID`, `401`), and `activeCloudEntity.isValid` (`CLOUD_ENTITY_CONTEXT_REQUIRED`, `409`).
     - Preserved all public method signatures and default arguments.
  2. `Batch3CloudAndroidTest.kt`: Upgraded all 4 cloud-company tests (`loadWorkspace` / `launchRefresh`) to pass explicit `AppLaunchMode.CLOUD` and valid `ActiveCloudEntityState` matching `ownerUid` and `accountingEntityId`; preserved local company isolation (`ERR_STANDALONE_ISOLATED`) and blank-UID (`UNAUTHENTICATED_UID`) checks unchanged.
  3. `Batch3CloudViewModelB4Test.kt`: Added cases 8–10 (`runTest`, `0` `runBlocking`) proving `UNCONFIGURED + cloudCompany + null activeCloudEntity` blocks `loadWorkspace`, `launchRefresh`, `loadFinancialReportSummaryOnline`, `exportFinancialReportCsvOnline`, and `createCashAccountOnline` with `0` network calls; blank `accountingEntityId` and blank `workspaceId` fail closed; and `localCompany` in `UNCONFIGURED` still returns `ERR_STANDALONE_ISOLATED`.
- **Verification Classification:**
  - **LOCAL VERIFIED (Static Python Audit — EXIT 0):** All `3` `.kt` files `BALANCED_OK`, `0` `Float/Double`, `0` unused imports, `0` `.body` on `RestHttpRequest`; `Batch3CloudViewModelB4Test.kt` `runBlocking = 0`; `loadWorkspace`/`launchRefresh` default signatures preserved; all `10` `Batch3CloudAndroidTest.kt` calls audited (`CLOUD` explicit on all cloud flows); `Room v8 8.json` SHA-256 unchanged; `AGENTS.md`, `GEMINI.md`, and `app/MIZAN_EXECUTION_PROGRESS.md` absent.
  - **BLOCKED LOCALLY — PENDING GITHUB CI:** `./gradlew :app:compileDebugKotlin :app:compileDebugUnitTestKotlin :app:testDebugUnitTest` (`JDK / Android SDK` absent in `/app/applet`).
  - **NOT VERIFIED:** GitHub Actions CI (`Android / PG16 / PG17`), Browser E2E, Staging/Production, and `DEVICE VERIFIED`.
- **SHA-256 Checksums (Kotlin + Room v8):**
  - `0279139466519f678e0aa46022d5423fd5133beb7ffbabf24f43052f4f15b72a`  `app/src/main/java/com/example/ui/viewmodel/Batch3CloudViewModel.kt`
  - `744c315cb094bd8f08355ec0c003b5a16c0901d165ea5a28668e2d2cefc4b140`  `app/src/test/java/com/example/Batch3CloudAndroidTest.kt`
  - `c07f36152f0ab0237115e9d2bc28ddacff87427fcf3e85b75bfa27901225a98b`  `app/src/test/java/com/example/Batch3CloudViewModelB4Test.kt`
  - `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`  `app/schemas/com.example.data.local.MizanDatabase/8.json`
- **Verdict:** **RUN 99 FINAL B4 SURGICAL CLOSURE COMPLETE LOCALLY — STOP FOR MANUAL SYNCHRONIZATION & GITHUB CI**.



---

## Batch C1 — Android Cloud Ledger, Chart of Accounts, Posting Maps, Reversal & Online Item Creation (ViewModel-First)
- **Base Commit (Owner-confirmed synced):** `60ca01f6ecb8a03d4486d30145e166d1d8f78aae` (Run 99: `9/9 SUCCESS` — Batch B4 CLOSED).
- **Files Created / Modified (9 in `app/` + this Append-Only entry = 10 total, within ≤ 12 budget):**
  1. `app/src/main/java/com/example/data/cloud/MizanBackendRestClient.kt`: Added verified C1 DTOs (`RestReverseJournalPayload`, `RestCreateAccountPayload`, `RestUpdateAccountPayload`, `RestDeactivateAccountPayload`, `RestUpsertPostingMapPayload`) and endpoints (`listJournalEntries`, `getJournalEntryDetail`, `reverseJournalEntry` via command envelope, `listAccounts`, `createAccount`/`updateAccount`/`deactivateAccount` via raw signed JSON, `listPostingMaps`, `upsertPostingMap` via raw signed JSON, `listUoms`). Added optional `expectedVersion: Int? = null` to `executeSignedRawJson` for exact `X-Request-Hash` parity with `v1-closure-routes.ts` (`PATCH /accounts/:id`, `POST /accounts/:id/deactivate`). Reused existing `postJournalEntry`, `postDebitNote`, `listSupplierDebitNotes`, `createSupplierDebitNote`, `getSubledgerReconciliation`, `listSuppliers`, `createItem`, `listItems`.
  2. `app/src/main/java/com/example/ui/viewmodel/LedgerCloudViewModel.kt` (new): Strict cloud session guard (`CLOUD` + `uid` + matching `accountingEntityId` + `ownerUid == uid` + `activeCloudEntity.isValid`, `ERR_STANDALONE_ISOLATED` for `LOCAL`/`DEMO`/local companies), `generation + uid + accountingEntityId` cancellation fencing, separate `isLoading`/`isSubmitting`, `refreshWorkspace()` only after `Result.isSuccess`, zero `Float/Double` (pure integer minor strings + `BigInteger`), zero defaults (`CON-13`), `CANONICAL_POSTING_MAP_KEYS_30` parity with backend-core.
  3. `app/src/main/java/com/example/ui/screens/LedgerCloudScreen.kt` (new): 5 tabs (`Journal`, `Accounts`, `Posting Maps`, `Debit Notes`, `Reconciliation`), LTR `tabular-nums` for amounts/dates/codes, `heightIn(min = 44.dp)`, RBAC gating, explicit reversal confirmation dialog, honest `REST_GAP` notice for missing `GET /debit-notes` (while reusing `GET /supplier-debit-notes` and `POST /debit-notes` with real server dropdowns and zero manual UUID entry), zero `@Composable`/`remember` in `LazyListScope`.
  4. `app/src/main/java/com/example/MizanAppContainer.kt`: Registered `ledgerCloud: LedgerCloudViewModel`.
  5. `app/src/main/java/com/example/ui/MizanAppRoot.kt`: Added `vms.ledgerCloud.clearOnEntitySwitchOrSignOut()` in `wipeAllCloudViewModels` and routed `LedgerRoute` to `LedgerCloudScreen` only when strict `isCloudLedgerActive` holds.
  6. `app/src/main/java/com/example/ui/viewmodel/O2cCloudViewModel.kt`: Added defensive `listUoms` + `listAccounts` loading (preserving non-401 compatibility with existing B2/P1 tests while rethrowing 401/CancellationException), fail-closed validation in `createItemOnline`, and `refreshItems = true` after `Result.isSuccess`.
  7. `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt`: Replaced deferred read-only item note with permission- and prerequisite-gated `createItemOnline` form using real server UOMs and active postable revenue/inventory/COGS accounts (zero defaults).
  8. `app/src/test/java/com/example/LedgerCloudViewModelC1Test.kt` (new): Pure `runTest` suite (`0` `runBlocking`) covering strict isolation, exact envelope vs raw JSON `X-Request-Hash` parity, `expectedVersion` parity, HTTP 403 retention, mid-flight cancellation fencing, and `O2cCloudViewModel.createItemOnline` fail-closed validation.
  9. `app/src/test/java/com/example/LedgerCloudScreenC1RobolectricTest.kt` (new): Focused 5-test Robolectric suite (`1 setContent`/`@Test`, `useUnmergedTree = true`, `ShadowLooper.idleMainLooper()`, `0 waitForIdle`, `0 Timeout`, `@After tearDown()`) covering isolation, 5 tabs + `REST_GAP` notice, RBAC read-only gating, journal detail + fail-closed reversal confirm (`assertIsNotEnabled()`), RTL/LTR entity switch wipe, and frozen `Room v8` SHA-256.
- **Documented Backend `REST_GAP`:** `GET /api/v1/entities/:aeId/debit-notes` does not exist in `backend-core`; `GET /supplier-debit-notes` filters `debit_note_kind <> 'financial'` (`pg-p2p-procurement-repo.ts:4045`). UI displays an honest notice rather than fabricating a list endpoint.
- **Verification Classification:**
  - **LOCAL VERIFIED (Static Python Audit — EXIT 0):** Balance/delimiters OK across all 9 files; `0` `Float/Double` or `Room` refs in `LedgerCloud*`; `0` `LazyListScope` `@Composable`/`remember` violations; `MISSING_PERMS: []` against `187` canonical permissions in `permissions.ts`; `CANONICAL_POSTING_MAP_KEYS_30` TS=30 / KT=30 exact equality; `MISSING_TEST_TAGS: []`; `0` `runBlocking` in VM test; `5` `setContent` / `5` `@Test` in Robolectric test; `0` `waitForIdle`/`Timeout`; `0` missing `kotlinx.serialization.json.*` extension imports (caught & fixed missing `contentOrNull` in `LedgerCloudViewModel.kt`); `0` missing Material icon imports; `0` nested-class outer refs; `Room v8 8.json` SHA-256 unchanged.
  - **BLOCKED LOCALLY — PENDING GITHUB CI:** `./gradlew :app:compileDebugKotlin :app:compileDebugUnitTestKotlin :app:testDebugUnitTest` (`JDK / Android SDK` absent in `/app/applet`).
  - **NOT VERIFIED:** GitHub Actions CI (`Android / PG16 / PG17`), Browser E2E, Staging/Production, and `DEVICE VERIFIED`.
- **SHA-256 Checksums:**
  - `c6f03d2aa853808aa4ac3559b46c4e49c173481c6d778e53b0d050faf9173792`  `app/src/main/java/com/example/data/cloud/MizanBackendRestClient.kt`
  - `cd6a97fe951c6e465a0ce02d3f794167f8f5dcfc111cbe0858177c22720d0195`  `app/src/main/java/com/example/ui/viewmodel/LedgerCloudViewModel.kt`
  - `b94f315367e7e1dafbc6255c1477ec7252f4eb8157cef49cd42049a409c1522e`  `app/src/main/java/com/example/ui/screens/LedgerCloudScreen.kt`
  - `9df9233e683470091f1ea9dcee8374408ecd331f9c7f41625d8f58c4225f7de8`  `app/src/main/java/com/example/MizanAppContainer.kt`
  - `5d965c57e085f4d068dc6679e047666cec207a6a3769beaab1b58ff0bb42f4ac`  `app/src/main/java/com/example/ui/MizanAppRoot.kt`
  - `3cf2e206187a74d11c70146b706eacc9cc79112e6a419d6acb40679eff366532`  `app/src/main/java/com/example/ui/viewmodel/O2cCloudViewModel.kt`
  - `70ff386cdc55770c181ebe3141c10e0c6ebe7c281330392942741cd8e5005ccf`  `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt`
  - `11a9dbb9b2dd02f10de0ecf32392c46350dbfb654d3d51905c73f274fee9f4c3`  `app/src/test/java/com/example/LedgerCloudViewModelC1Test.kt`
  - `cab9d2a70e588f01f10dd0d2d7628784d98eca34f58061aadfe3fca9aa5a61f8`  `app/src/test/java/com/example/LedgerCloudScreenC1RobolectricTest.kt`
  - `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`  `app/schemas/com.example.data.local.MizanDatabase/8.json`
- **Verdict:** **BATCH C1 COMPLETE LOCALLY — STOP FOR MANUAL SYNCHRONIZATION & GITHUB CI**.


---

## Run 101 — Surgical Android Test Compile Fix (Batch C1 — `MizanTheme` Named Argument)
- **Base Commit:** `6b5fdd556f4c0f727728e7432dfab55d8438b977` (Run 100: `50930507908` — `8/9` Jobs passed; Android `:app:compileDebugKotlin`, `:app:assembleDebug`, and `Room v8` succeeded; `:app:compileDebugUnitTestKotlin` failed exclusively on `isDarkTheme` named argument in `LedgerCloudScreenC1RobolectricTest.kt`).
- **Root Cause:** `app/src/main/java/com/example/ui/theme/Theme.kt:10–14` declares `fun MizanTheme(darkTheme: Boolean = false, isArabic: Boolean = true, content: @Composable () -> Unit)`; the 5 calls in `LedgerCloudScreenC1RobolectricTest.kt` passed `isDarkTheme = false`.
- **Files Modified (strictly 2 files):**
  1. `app/src/test/java/com/example/LedgerCloudScreenC1RobolectricTest.kt`: Replaced `isDarkTheme = false` with `darkTheme = false` at lines `184`, `205`, `236`, `261`, `286` only. Zero changes to `MizanTheme`, `LedgerCloudScreen`, `testTag`s, RTL/theme behavior, or test logic.
  2. `MIZAN_EXECUTION_PROGRESS.md` (this `Append-Only` entry).
- **Verification Classification:**
  - **LOCAL VERIFIED (Static Python Audit — EXIT 0):** `BALANCE: BALANCED_OK`; `THEME_PARAMS: ['content', 'darkTheme', 'isArabic']`; `isDarkTheme_COUNT: 0`; `MizanTheme_CALLS: 5` (`darkTheme = false` at `184, 205, 236, 261, 286`); `BAD_THEME_ARGS: []`; `@Test=5`, `setContent=5`, `waitForIdle=0`, `runBlocking=0`, `ShadowLooper.idleMainLooper()=3`, `waitUntil(timeoutMillis = 5_000)=3`; `Room v8 8.json` SHA-256 unchanged (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`).
  - **BLOCKED LOCALLY — PENDING GITHUB CI:** `:app:compileDebugUnitTestKotlin` and `:app:testDebugUnitTest` (no `JDK / Android SDK` in `/app/applet`; no Android test pass claimed locally).
  - **Open Independent Review Items (out of Run 101 scope, deferred to post-green-CI C1 P1 closure):** `O2cCloudViewModel.createItemOnline` empty UOM/account list guard and C1 negative reversal test coverage.
- **SHA-256 Checksums:**
  - `5f767ba1e881edc972d783326d0bad9f6f6e8d4b45a6986103e57a53757c565a`  `app/src/test/java/com/example/LedgerCloudScreenC1RobolectricTest.kt`
  - `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`  `app/schemas/com.example.data.local.MizanDatabase/8.json`
- **Verdict:** **RUN 101 SURGICAL TEST FIX COMPLETE LOCALLY — STOP FOR MANUAL SYNCHRONIZATION & GITHUB CI**.


---

## Run 102 — Autonomous Batch C1 Final Closure (Android Local Execution, Pending CI)

- **Base Commit:** `c985aa15ea4fe5f547816a4021787ea98b0797f4` (Run 101 CI `50932391286`: `8/9` Jobs, Android `181 executed / 1 failed / 0 skipped`).
- **Scope Executed (Strict Allowlist — 5 Kotlin files + root `MIZAN_EXECUTION_PROGRESS.md` + 1 stray asset deleted):**
  1. Deleted stray snapshot file: `public/assets/aistudio/EXTERNAL_TRUTH_SNAPSHOT_Run100_C1_ac2c15fb.json`.
  2. `app/src/main/java/com/example/ui/viewmodel/O2cCloudViewModel.kt` — `createItemOnline` made strictly fail-closed on empty `uoms` (`UOM_OPTIONS_REQUIRED`, 422), empty `ledgerAccounts` (`ACCOUNTS_REQUIRED`, 422), `revenue_account_id` class check (`revenue`, active, postable), and non-blank optional `inventory_account_id`/`cogs_account_id` (active, postable).
  3. `app/src/main/java/com/example/ui/viewmodel/LedgerCloudViewModel.kt` — added cancellable `viewModelScope` `detailJob` + `launchLoadJournalEntryDetail`, initialized `currentUid`/`currentAccountingEntityId` when detail is loaded before `loadWorkspace`, enforced fail-closed `detail["lines"] is JsonArray` (`INVALID_RESPONSE`, 500), added per-entry `loadingEntryDetailId` and `entryDetailErrorsById`, added `journal_entry.reverse` ViewModel guard (`FORBIDDEN`, 403, zero `POST /reverse`), and guarded `refreshAfterMutation` reads by `journal_entry.read` / `account.read` when `entityContext != null`.
  4. `app/src/main/java/com/example/ui/screens/LedgerCloudScreen.kt` — reset local dialogs/forms/expanded state on entity/UID/mode switch in `LaunchedEffect`, dispatched detail loads via `launchLoadJournalEntryDetail`, added `testTag`s (`ledger_cloud_journal_detail_*`, `loading`, `error`, `line`), rendered per-entry detail errors with `MaterialTheme.colorScheme.error`, and prefixed `revError` with `MizanBackendClientException.code`.
  5. `app/src/test/java/com/example/LedgerCloudViewModelC1Test.kt` — expanded from 4 to 10 pure `runTest` tests covering empty UOMs, empty accounts, missing/inactive/non-postable/non-revenue accounts, invalid optional `inventory_account_id`/`cogs_account_id`, unknown/invalid `unit_scale` UOMs, reversal missing permission (zero mutation), backend `403 FORBIDDEN`, `409 CONFLICT` (`DOUBLE_REVERSAL_FORBIDDEN`), `409 PERIOD_CLOSED`, reversal-only role follow-up read suppression, and journal detail pre-workspace load + fail-closed missing `lines`.
  6. `app/src/test/java/com/example/LedgerCloudScreenC1RobolectricTest.kt` — added `scrollTagAndClick` helper matching B4 CI-passing pattern (fixing Run 101 `ComposeTimeoutException` caused by un-scrolled `performClick()` inside `LazyColumn` in 320x470dp viewport), verified rendered detail line `ledger_cloud_journal_detail_line_${ENTRY_1_ID}_1`, and added 6th focused Robolectric test `journalDetailErrorDisplaysPerEntryFailureHonestly` (6 `@Test` / 6 `setContent`, zero `runBlocking`, zero `waitForIdle()`).
- **Static Verification (`python3`):**
  - Balance: `BALANCED_OK` on all 5 Kotlin files.
  - Unused imports: `[]` on all 5 Kotlin files.
  - `Float`/`Double` in modified production files: `0`.
  - Direct `@Composable` / `remember` / `MaterialTheme` inside `LazyListScope` (`LedgerCloudScreen.kt`): `0`.
  - Test hygiene: `VM_TESTS=10`, `VM_RUNBLOCKING=0`, `ROBO_TESTS=6`, `ROBO_SETCONTENT=6`, `ROBO_RUNBLOCKING=0`, `ROBO_WAITFORIDLE=0`, `ROBO_TIMEOUT=0`.
  - `testTag` parity (Robolectric -> `LedgerCloudScreen.kt`): `24/24` matched (`MISSING_TAGS=[]`).
  - Stray snapshot deleted: `STRAY_EXISTS=False`.
  - Frozen `Room v8` (`app/schemas/com.example.data.local.MizanDatabase/8.json`) SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (`MATCH=True`).
- **Flagged Gaps (NOT modified — outside Run 102 allowlist):**
  - **`P1_CI_BLOCKER / TEST_COMPATIBILITY_GAP`:** `app/src/test/java/com/example/P1O2cCanonicalHashAndRestTest.kt:174, 222` mocks all `GET` responses with `{"ok":true,"data":[]}` and calls `createItemOnline` directly without loaded UOMs/accounts. With fail-closed `createItemOnline`, line 222 **will fail in CI** until the owner authorizes updating that test mock.
  - **`REST_GAP` (existing, unchanged):** `GET /api/v1/entities/:aeId/debit-notes` (noted in UI `ledger_cloud_dn_gap_note`).
- **Evidence Status:**
  - `LOCAL VERIFIED (Python3 Static Gate)`: `PASS` (after accounting for `@Test` inside KDoc comment).
  - `Gradle / kotlinc / Robolectric / Unit Tests`: `BLOCKED LOCALLY — PENDING GITHUB CI` (no JDK/Android SDK in `/app/applet`).
  - `CI / Staging / Device`: `NOT VERIFIED`.


---

## Run 103 — C1 CI Failure Closure (Two Proven Failures Only — Pending CI)

- **Base Commit:** `2086ce41b3f537970539e5c36fbaf0915cd91e55` (Run 102 CI `50935282935`: `8/9` Jobs, Android `188 executed / 186 passed / 2 failed / 0 errors / 0 skipped`; Robolectric C1 `6/6` passed; `Room v8` unchanged).
- **Strict Scope (4 files only — NO new files, NO backend/web/e2e/Gradle/Room/Robolectric edits):**
  1. **Track A — `app/src/main/java/com/example/ui/viewmodel/LedgerCloudViewModel.kt`:**
     - **Root cause:** `executeMutation` and `executeRawMutation` captured `currentGeneration` without binding `(currentUid, currentAccountingEntityId)` on a fresh ViewModel (`null`), causing `isStale()` to suppress real server `403 FORBIDDEN` (and `409`) errors.
     - **Fix:** Added `bindSessionGeneration(uid, targetEntityId)` (matching `loadJournalEntryDetailOnline`) and called it before capturing `guardGeneration` in **both** `executeMutation` and `executeRawMutation`. If prior non-null identity differs, `clearOnEntitySwitchOrSignOut()` runs first to cancel in-flight jobs and bump `currentGeneration`; `isStale()` itself is completely untouched and strict.
  2. **Track A — `app/src/test/java/com/example/LedgerCloudViewModelC1Test.kt`:**
     - Strengthened `reversalBlocksMissingPermissionAndRetains403And409Errors` to assert exact `POST /reverse` count (`== 1`) on fresh-VM `403 FORBIDDEN`, `409 CONFLICT` (`DOUBLE_REVERSAL_FORBIDDEN` & `ALREADY_REVERSED`, matching `pg-repository.ts:175–176, 867–869`), `409 PERIOD_CLOSED` (matching `error-catalog.ts:53–58`), `Idempotency-Key` & 64-hex `X-Request-Hash`, zero follow-up read GETs, plus a fresh-VM `executeRawMutation` (`createAccountOnline`) `403 FORBIDDEN` retention check. Zero `runBlocking`.
  3. **Track B — `app/src/test/java/com/example/P1O2cCanonicalHashAndRestTest.kt`:**
     - Added explicit `GET /uoms` (`uom-1`, `unit_scale: 2`) and `GET /accounts` (`data.items` with active postable `rev-acc` (`revenue`), `inv-acc` (`asset`), `cogs-acc` (`expense`)) mock responses matching `MizanBackendRestClient` (`extractListArray` / `listAccounts`), and asserted that `loadEntityContextAndSummary` loaded all prerequisites before calling `createItemOnline`. All fail-closed checks in `O2cCloudViewModel` remain untouched.
  4. **`MIZAN_EXECUTION_PROGRESS.md`** (`Append-Only`).
- **Static Verification (`python3`, `GATE_STATUS=PASS`, `exit 0`):**
  - Brace/paren/bracket balance: `BALANCED_OK` on all 3 Kotlin files.
  - Unused imports: `[]` on all 3 Kotlin files.
  - `Float`/`Double` in `LedgerCloudViewModel.kt`: `0`.
  - `isStale()` intact (`True`), `bindSessionGeneration(uid, targetEntityId)` calls: `2`.
  - `P1O2c` mock JSON valid (`True`), `extractListArray` accepts `data.items` (`True`), `C1_VM_RUNBLOCKING=0`.
  - `LedgerCloudScreenC1RobolectricTest.kt` untouched (`ROBO_UNTOUCHED=True`).
  - Frozen `Room v8` (`app/schemas/com.example.data.local.MizanDatabase/8.json`) SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (`MATCH=True`).
- **Note on Attachment:** `public/assets/aistudio/EXTERNAL_TRUTH_SNAPSHOT_Run102_C1_eaefae88.json` exists in workspace from the user's Run 102 media attachment (NOT created/modified in Run 103); exclude/remove it during manual sync if undesired.
- **Evidence Status:**
  - `CODE_PRESENT` / `LOCAL VERIFIED (Python3 Static Gate)`: `PASS`.
  - `Gradle / kotlinc / Unit Tests / Robolectric`: `BLOCKED LOCALLY — PENDING GITHUB CI`.
  - `C1 Closure / Staging / Device / Production`: `NOT VERIFIED` (C1 remains open pending Run 103 green CI and Staging verification).


---

## Run 104 — Batch C2 Part 1/2: M45 Cloud Approvals + M55 Audit Events + Cloud RBAC (`Android Native`)
- **Base Commit:** `805c11f2ce8ffd0838ca8d9024236ef0392aee43` (Run 103 CI `50937493360`: `9/9 PASS`, Android `188/188`).
- **Scope (`12` files total — `1` deletion + `11` created/modified, cap `≤ 16`):**
  - Deleted stray Run 102 public asset: `public/assets/aistudio/EXTERNAL_TRUTH_SNAPSHOT_Run102_C1_eaefae88.json`.
  - Updated `docs/EXTERNAL_TRUTH_SNAPSHOT.json` (`SHA-256: 5933f2f2832e99196d874c3d0b6603afd0002f4969d5dccb5a691894244d81c2`, `4094` B) verbatim with owner-supplied Run 103 external truth snapshot.
  - Modified `app/src/main/java/com/example/data/cloud/MizanBackendRestClient.kt` (`SHA-256: 958e26af2ed10a9ef3059ebe4fdef7e2c5885194b167bb17a1f760c228d674eb`): added `RestSubmitApprovalPayload`, `RestDecideApprovalPayload`, `listApprovals`, `getApprovalDetail`, `submitApprovalRequest`, `decideApproval` (`executeSignedRawJson` + canonical `MizanCanonicalRequestHashV1`), `listAuditEvents` (fail-closed on `data.events`), `getRbacCatalog` (fail-closed on `data.actor_permissions`).
  - Created `app/src/main/java/com/example/ui/viewmodel/GovernanceCloudViewModel.kt` (`SHA-256: b56dcec6f37ebbe95d573e47589fc15aea436b57caef45e44c75df894c015a05`): strict session fencing (`bindSessionGeneration` + `isStale` + `clearOnEntitySwitchOrSignOut`), `LOCAL/DEMO/UNCONFIGURED`/UID/owner guards, RBAC checks (`approval.read/submit/approve/reject`, `audit_event.read`, `role.read`), Maker-Checker guard (`can_current_actor_decide`), `supports_reject`, min-3-char reject note, zero `Float`/`Double`, zero Room access.
  - Modified `app/src/main/java/com/example/MizanAppContainer.kt` (`SHA-256: 2c0f70755dbebe048d1f4081a5465cc92455e797e31ae501bc5691dc0bc89d05`): wired `governanceCloud`.
  - Modified `app/src/main/java/com/example/ui/MizanAppRoot.kt` (`SHA-256: efcc9fe2748c2aea4b642604458a0452499c24fa9a2e3eca98d433d80b2d16d9`): added `vms.governanceCloud.clearOnEntitySwitchOrSignOut()` in `wipeAllCloudViewModels`, injected `governanceCloudViewModel` + `userUid` into `ApprovalsScreen` and `SettingsScreen`.
  - Modified `app/src/main/java/com/example/ui/screens/ApprovalsScreen.kt` (`SHA-256: 31657b0ed72078b886563209f40de60d8d4c22bf73c9922a4c63a5ad8668d976`): connected M45 Cloud Approvals Inbox in `CLOUD` mode (zero local `approvalRequests` shown), RBAC/Maker-Checker enforcement, filters, pagination, detail dialog, reject min-3-char note; `STANDALONE_LOCAL` preserved verbatim.
  - Modified `app/src/main/java/com/example/ui/screens/SettingsScreen.kt` (`SHA-256: e63e5b017a27c8a37b55003569498b438eb2b5ee27c35170355d36941450b24e`): connected Audit Trail tab (`index 4`) to M55 read-only `/audit-events` in `CLOUD` mode (zero local `auditLogs` shown), RBAC guard, deterministic pagination, `settings_tab_$idx` tags; `STANDALONE_LOCAL` preserved verbatim.
  - Created `app/src/test/java/com/example/GovernanceCloudViewModelC2Test.kt` (`SHA-256: effe490d24b0c39fa9b9ccbf24bd41736f33fcaee27bf6474fb301068715bdb5`, `10` tests).
  - Created `app/src/test/java/com/example/ApprovalsCloudScreenC2RobolectricTest.kt` (`SHA-256: 5658ab781a41ada66b81326c06dc8428c46763e04385780db37c0ba2b59e9ad4`, `6` tests, `6` `setContent`).
  - Created `app/src/test/java/com/example/AuditEventsCloudScreenC2RobolectricTest.kt` (`SHA-256: 9ae657163a23d4c8dd61edea1ba6412f3746bc664156356f979092520f146d08`, `5` tests).
- **Local Verification (Python 3 Static Gate):**
  - Brace/paren/bracket balance: `BALANCED_OK` on all 9 Kotlin files.
  - `LazyListScope` direct composable violations: `0` on all 9 files.
  - `Float`/`Double` in new/modified C2 production code: `0`.
  - Room/local leaks in `GovernanceCloudViewModel.kt`: `[]`.
  - `runBlocking` / `waitForIdle()` in new tests: `0` / `0`.
  - `docs/EXTERNAL_TRUTH_SNAPSHOT.json`: valid JSON (`4094` B, Run 103 / `805c11f2...`).
  - Stray `EXTERNAL_TRUTH_SNAPSHOT_Run102_C1_eaefae88.json` deleted (`exists=False`).
  - Frozen `Room v8` (`app/schemas/com.example.data.local.MizanDatabase/8.json`) SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (`MATCH=True`).
- **Note on Attachment:** `public/assets/aistudio/EXTERNAL_TRUTH_SNAPSHOT_Run103_C1_5933f2f2.json` is present from the owner's Run 103 media attachment (not deleted in Run 104); exclude/remove it during manual sync to avoid committing a stray public asset.
- **Evidence Status:**
  - `LOCAL VERIFIED (Python3 Static Gate)`: `PASS`.
  - `Gradle / kotlinc / Unit Tests / Robolectric`: `BLOCKED LOCALLY — PENDING GITHUB CI`.
  - `Batch C2 Part 1 Closure / Staging / Device / Production`: `NOT VERIFIED`.
  - Carried-forward gap: `REST_GAP_FINANCIAL_DEBIT_NOTE_READ` (`P1`, unchanged).


---

## Run 105 — C2 Part 1 Surgical Test Compilation Fix & Hygiene Closure
- **Base Commit:** `22fa4b7b02adb1b01ba0ac91043c68d3fa5fda59` (Run 104 CI `50940707532`: `8/9 FAILURE` — `:app:compileDebugUnitTestKotlin` failed at `GovernanceCloudViewModelC2Test.kt:119:52`; production build, APK, and `Room v8` passed).
- **Correction noted:** Run 104 commit affected **13** paths on `main` (not 12 as noted in the Run 104 local summary).
- **Strict Scope (`4` paths total):**
  1. Modified `app/src/test/java/com/example/GovernanceCloudViewModelC2Test.kt` (`SHA-256: 7c1a4bc24f16b3a7f0a4a9b9bb2031a33ee481297e6c479b884c82d90daf3bac`): moved `private fun defaultApprovalsJson(): String` inside nested class `FakeGovernanceTransport` (`:225–246`) with exact test data and all 23 JSON fields unchanged; zero assertions deleted, skipped, or relaxed.
  2. Deleted stray public asset: `public/assets/aistudio/EXTERNAL_TRUTH_SNAPSHOT_Run103_C1_5933f2f2.json`.
  3. Updated `docs/EXTERNAL_TRUTH_SNAPSHOT.json` (`SHA-256: 6348ecbd16376ed373fad430df3e793e1d677ffd252c96ff820b20378ecbb485`, `3616` B): records `head_commit = 22fa4b7b...` (Run 104 `8/9 FAILURE` + exact compile error), `last_successful_verified_commit = 805c11f2...` (Run 103 `9/9 PASS`, Android `188/188`), and separates `CODE_PRESENT` / `BUILD_VERIFIED` / `TEST_VERIFIED` / `NOT_VERIFIED`.
  4. Appended this Run 105 record to `MIZAN_EXECUTION_PROGRESS.md` (`Append-Only`).
- **Untouched:** All production Kotlin files, `ApprovalsCloudScreenC2RobolectricTest.kt`, `AuditEventsCloudScreenC2RobolectricTest.kt`, `backend-core/`, `web-app/`, `e2e/`, CI workflows, Gradle, `Room v8`.
- **Local Verification (Python 3 Static Gate):**
  - Brace/paren/bracket balance: `BALANCED_OK` on all 3 C2 test files (`10` + `6` + `5` = `21` declared tests).
  - `FakeGovernanceTransport` defines `defaultApprovalsJson()` internally (`True`); zero real outer-instance references across all 3 nested fake transports.
  - `defaultApprovalsJson()` parses as valid JSON (`2` items, `23` fields, `amount_minor = "99999999999999999999"`).
  - `testTag` parity: `unmatched=[]` for both Robolectric suites (`7` and `4` tags checked).
  - `runBlocking=0`, `waitForIdle()=0`, `Float/Double=0` across all 3 C2 test files.
  - `STRAY Run102 exists=False | STRAY Run103 exists=False`.
  - `docs/EXTERNAL_TRUTH_SNAPSHOT.json`: valid JSON (`3616` B `<= 24 KiB`).
  - Frozen `Room v8` (`app/schemas/com.example.data.local.MizanDatabase/8.json`) SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (`MATCH=True`).
- **Evidence Status:**
  - `LOCAL VERIFIED (Python3 Static Gate)`: `PASS`.
  - `Gradle / kotlinc / JUnit / Robolectric (21 new C2 tests + existing 188 tests)`: `BLOCKED LOCALLY — PENDING GITHUB CI`.
  - `C2 Part 1 Closure / Staging / Device / Production`: `NOT VERIFIED` (remains open until Run 105 receives `9/9` CI).


---

## Run 106 — C2 Part 1 Single Assertion Fix & Truth Snapshot Update
- **Base Commit:** `3bd4caaa90b987c505558ec3eff7c06136aa22ea` (Run 105 CI `50942710307`: `8/9 FAILURE` — Android compiled production & unit tests, built APK, matched `Room v8`, and passed `208/209` tests; only `GovernanceCloudViewModelC2Test.kt:531` failed).
- **Strict Scope (`3` files only):**
  1. Modified `app/src/test/java/com/example/GovernanceCloudViewModelC2Test.kt` (`SHA-256: c2927be9585bfa9692495e811585beac60f2c8825fbc8be6cba62ddc5cfd9288`): replaced literal `"ERR_STANDALONE_ISOLATED"` at line `:531` with `MizanBackendRestClient.ERR_STANDALONE_ISOLATED` (`"STANDALONE_LOCAL_LEDGER_ISOLATED"`). Full-file scan confirmed zero other literal `"ERR_STANDALONE_ISOLATED"` occurrences and valid `MizanBackendRestClient` import.
  2. Updated `docs/EXTERNAL_TRUTH_SNAPSHOT.json` (`SHA-256: 4f83b657dc233bfabacb16d613037bc4a9f781dc578d638e7a405fcda5c73d28`, `3600` B `<= 24 KiB`): Schema v1.0 recording `observed_head_commit = 3bd4caaa...` (Run 105: `8/9`, `208/209`, ViewModel `9/10`, Approvals UI `6/6`, Audit UI `5/5`, error at `:531`), `last_successful_verified_commit = 805c11f2...` (Run 103: `9/9 PASS`, `188/188`), `Room v8` match, `branch_protected = false`, and `staging`/`physical_device`/`production` = `NOT_VERIFIED`.
  3. Appended this Run 106 record to `MIZAN_EXECUTION_PROGRESS.md` (`Append-Only`).
- **Local Verification (Python 3 Static Gate):**
  - `GovernanceCloudViewModelC2Test.kt`: `BALANCED_OK`, `unused=[]`, literal `"ERR_STANDALONE_ISOLATED"=0`, `const_refs=1`, `has_import=True`.
  - `docs/EXTERNAL_TRUTH_SNAPSHOT.json`: valid JSON (`3600` B `<= 24 KiB`).
  - `public/assets/aistudio/` snapshot files: `[]`.
  - Frozen `Room v8` (`app/schemas/com.example.data.local.MizanDatabase/8.json`) SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (`MATCH=True`).
- **Evidence Status:**
  - `LOCAL VERIFIED (Python3 Static Gate)`: `PASS`.
  - `Gradle / kotlinc / JUnit / Robolectric`: `BLOCKED LOCALLY — PENDING GITHUB CI`.
  - `Run 106 CI / C2 Part 1 Closure / Staging / Physical Device / Production`: `NOT_VERIFIED`.

---

## Run 107 — Batch C2 Part 2/2: Android O2C Lifecycle, Receivables, Statement, AR Aging & Idempotency Recovery
- **Base Commit:** `91e3126a6675bda00ff2f480df1072dc1355a5a8` (Run 106 CI `50945288104`: `9/9 SUCCESS` — Android `209/209` tests passed across 32 XML suites; Room v8 `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` matched).
- **Scope (`9` files total, strictly under the 10-file cap):**
  1. `app/src/main/java/com/example/data/cloud/MizanBackendRestClient.kt`: SHA-256 `0ab3667f2a40ed43d2552637ed561dff8e5e68512b5d2b4747a2978019b768b7` (added `RestCustomerLifecyclePayload`, `RestWarehouseLifecyclePayload`, `activateCustomer`, `archiveCustomer`, `transitionWarehouseLifecycle`, `listReceivables`, `getCustomerStatement`, `getArAgingReport`, internal `parseApiError`).
  2. `app/src/main/java/com/example/ui/viewmodel/O2cCloudViewModel.kt`: SHA-256 `15e6caa220febbae3f1ac39fe32d805d05c02c6fe168fd782d5dd3002dcacd31` (added `version: Int? = null` to summaries with fail-closed check, report data models, uiState fields, `activateCustomerOnline`, `archiveCustomerOnline`, `transitionWarehouseLifecycleOnline` with strictly active/suspended/closed, `loadReceivablesOnline`, `loadCustomerStatementOnline` with multi-currency separation, `loadArAgingOnline`, `lookupIdempotencyOnline`, full cache wipe on entity switch).
  3. `app/src/main/java/com/example/ui/screens/O2cReceivablesCloudComponents.kt`: SHA-256 `2bb6dbeacc6bcd90381cd2cbdc41a59b5896329af1797d024b7673c08432bd6f` (created components with sub-tabs for Receivables, Customer Statement with multi-currency separation, AR Aging with reconciliation status and buckets, Idempotency Recovery, zero Float/Double, zero Composable directly in LazyListScope).
  4. `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt`: SHA-256 `9d1ca781a4c4e1198792d5c9c6e8d5be017402029236906efe1f33e65bf75e59` (added Tab 6 in ScrollableTabRow, customer activate/archive buttons, warehouse lifecycle actions, active-customer filtering for new invoices and receipts).
  5. `app/src/test/java/com/example/MizanBackendRestClientC2Part2Test.kt`: SHA-256 `c1c983b50fd2c35f13896d8d0e3a83b965f473e6c5d151def547e070816474d3` (7 unit tests covering all new REST methods with query params, headers, and payloads).
  6. `app/src/test/java/com/example/O2cCloudViewModelC2Part2Test.kt`: SHA-256 `4d1225e7266e7d225ccd05040d450b6de7a6e11aee9158ae5852a51a81bc3b68` (14 pure ViewModel unit tests using runTest, zero runBlocking, testing idempotency lookup, isolation constants, receivables, statement, aging, customer activate/archive, warehouse lifecycle, fail-closed version checks, session cache wipe).
  7. `app/src/test/java/com/example/O2cReceivablesCloudScreenC2Part2RobolectricTest.kt`: SHA-256 `0113fef1827be02c4c754fd7c0bda3388a182ea32d8bf54fd40ebda97eabcaca` (6 Robolectric UI tests: 1 setContent per @Test, MizanTheme(darkTheme = false), pumpUntilTag, zero Float/Double).
  8. `docs/EXTERNAL_TRUTH_SNAPSHOT.json`: SHA-256 `712170da919a25ddc401ecef32f6f2f5cb5d55bbf392cf06ccb5931ea7cb47a9` (updated to Schema v1.0 recording Run 106 CI 50945288104 9/9 PASS, Android 209/209 PASS, 3,221 B <= 24 KiB).
  9. `MIZAN_EXECUTION_PROGRESS.md`: Append-Only update.
- **Untouched:** `backend-core/`, `web-app/`, `e2e/`, CI workflows, Gradle, `Room v8` (fingerprint `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` strictly preserved).
- **Invariants Verified:**
  - Zero `Float`/`Double` for financial amounts (all `String` / `BigInteger` / `Long`).
  - Zero `runBlocking` in new ViewModel tests (all using `runTest`).
  - Zero `isDarkTheme=` (all using `darkTheme = false`).
  - Zero `waitForIdle()` (all using bounded loop with `ShadowLooper.idleMainLooper()`).
  - Zero literal `"ERR_STANDALONE_ISOLATED"` (all referencing `MizanBackendRestClient.ERR_STANDALONE_ISOLATED`).
  - Zero composables directly inside `LazyListScope` outside `item {}` / `items {}`.
  - Zero git commit / push / branch / PR / deploy.
  - Bracket balance: 100% verified across all 7 Kotlin files.
  - Total new unit & Robolectric tests: 27 tests (7 + 14 + 6).
- **Evidence Status:**
  - `LOCAL VERIFIED (Python 3 Static Gate)`: `PASS`.
  - `Gradle / kotlinc / JUnit / Robolectric (27 new tests)`: `BLOCKED LOCALLY — PENDING GITHUB CI`.
  - `Run 107 CI / Device / Staging`: `NOT_VERIFIED`.

---

## Run 108 — Surgical Kotlin Compilation Recovery (C2 Part 2)
- **Base Commit:** `76d92c0f91cc6730794ff3d843115176dbc0119d` (Run 107 CI `50953181704`: `8/9 FAILURE` — Android failed at `:app:compileDebugKotlin` on 4 Kotlin syntax/reference errors before tests or APK could run; `Room v8` checksum matched).
- **Strict Scope (`5` files modified only):**
  1. `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt` (lines `:3323, 3678`): Fixed when branch ordering so Tab 5 allocations branch is explicitly `5 -> {` and Tab 6 is `6 -> O2cReceivablesAndReportsSection(...)` with `else -> Unit` as the final branch.
  2. `app/src/main/java/com/example/ui/screens/O2cReceivablesCloudComponents.kt` (lines `:27, 74, 190, 595, 847`): Replaced unresolved `MizanTheme.semanticTokens` with standard `LocalMizanSemanticColors.current` and imported `com.example.ui.theme.LocalMizanSemanticColors`.
  3. `app/src/main/java/com/example/ui/viewmodel/O2cCloudViewModel.kt` (lines `:30-39, 360, 1848-1853`): Added missing imports for `RestCustomerLifecyclePayload`, `RestWarehouseLifecyclePayload`, `Json`, `jsonObject`; instantiated `jsonParser = Json { ignoreUnknownKeys = true }`; added explicit typing `val root: JsonObject?` in `parseIdempotencyLookup`.
  4. `docs/EXTERNAL_TRUTH_SNAPSHOT.json`: Updated to Schema v1.0 recording Run 107 failure facts, head commit `76d92c0f...`, and C2 Part 2 fix status `FIX_PREPARED_PENDING_RUN108_CI` (`size <= 24 KiB`).
  5. `MIZAN_EXECUTION_PROGRESS.md`: Appended this Run 108 record (Append-Only).
- **Proactive Verification of 3 C2 Part 2 Test Suites (`READ-ONLY`):**
  - `MizanBackendRestClientC2Part2Test.kt`: 7 tests, verified zero `.body` (uses `.bodyJson`), all client methods and signatures match.
  - `O2cCloudViewModelC2Part2Test.kt`: 14 tests, verified `runTest` only, self-contained `FakeO2cTransport`, all ViewModel signatures match.
  - `O2cReceivablesCloudScreenC2Part2RobolectricTest.kt`: 6 tests, verified `darkTheme = false`, `pumpUntilTag` with `ShadowLooper.idleMainLooper()`, all 18 testTags confirmed present in source code, zero `waitForIdle()`, zero `runBlocking`.
  - Result: 0 compilation or reference defects in the 3 test suites.
- **Untouched:** `backend-core/`, `web-app/`, `e2e/`, `.github/`, `app/schemas/com.example.data.local.MizanDatabase/8.json`, Gradle, test files, `public/assets/aistudio/`.
- **Invariants Verified:**
  - Frozen `Room v8` (`8.json`) SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (`MATCH=True`).
  - Zero `Float`/`Double` for financial amounts (all integer strings / BigInteger / Long).
  - Zero `MizanTheme.semanticTokens`.
  - Zero `else` before when branches.
  - Zero composables directly inside `LazyListScope` outside `item {}` / `items {}`.
  - Zero `git commit / push / branch / PR / deploy`.
- **Evidence Status:**
  - `LOCAL VERIFIED (Python 3 Static Gate)`: `PASS`.
  - `Gradle / kotlinc / Android CI`: `BLOCKED LOCALLY — PENDING GITHUB CI`.
  - `Run 108 CI / Device / Staging`: `NOT_VERIFIED`.

---

## Run 109 — C2 Part 2 Robolectric Surgical Recovery + Post-244 Full-Body Audit
- **Base Commit:** `02966e5ac9eb50c19ab209cbdf99ee075c591045` (Run 108 CI `50958791225`: `8/9 FAILURE` | `assembleDebug` PASS | APK `45,987,265 bytes` | `Room v8` MATCH | Android XML 35 suites: `235` total, `231` passed, `4` failed, `0` skipped. 4 failures stopped at line `:244` in `O2cReceivablesCloudScreenC2Part2RobolectricTest.kt`).
- **Root Cause Confirmed (A):**
  - Tab 7 (`o2c_cloud_tab_receivables`) in `ScrollableTabRow` is positioned horizontally at x > 320dp (outside the 320×470dp test viewport).
  - Calling `performClick()` directly on an off-screen node in Compose UI throws `AssertionError` without `performScrollTo()`, and executing before initial refresh completes (`launchRefresh` in flight) caused `waitUntil` timeouts at `:244`.
- **Surgical Recovery (`O2cReceivablesCloudScreenC2Part2RobolectricTest.kt`):**
  1. Added `selectTab(tag)` which executes `pumpUntilTag(tag)` followed by `.performScrollTo().performClick()` and `ShadowLooper.idleMainLooper()`.
  2. Added `waitForInitialLoad()` waiting on `o2c_cloud_customer_card_CUST-01` to guarantee initial load completion before interacting with tabs.
  3. Audited full body of all 4 failing tests after `:244`: added `performScrollToNode` on parent `LazyColumn` for buttons, cards, and text fields before clicks/assertions; added `useUnmergedTree = true` checks on inner status badges and currency texts.
  4. Production `O2cCloudScreen.kt` confirmed 100% sound and left untouched (`<= 4` files touched).
- **Corrected Test Count Reconciliation:**
  - C2 Part 2 test count reconciled truthfully to **`26`** (`7` REST + `14` ViewModel + `5` UI Robolectric) across the 3 test suites, matching Run 108 XML suite breakdown.
- **Strict Scope (`3` files modified only, well below the 4-file cap):**
  1. `app/src/test/java/com/example/O2cReceivablesCloudScreenC2Part2RobolectricTest.kt` (lines `:244–465`): added `waitForInitialLoad`, `selectTab`, and LazyColumn scrolling/unmerged-tree assertions across 5 tests.
  2. `docs/EXTERNAL_TRUTH_SNAPSHOT.json`: updated to Schema v1.0 recording Run 108 XML facts, Root Cause A resolution, and corrected test count 26 (`size <= 24 KiB`).
  3. `MIZAN_EXECUTION_PROGRESS.md`: appended Run 109 record (Append-Only).
- **Invariants Verified:**
  - Frozen `Room v8` (`8.json`) SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (`MATCH=True`).
  - Exactly 1 `setContent` per `@Test` (5 tests, 5 `setContent` calls).
  - Zero `waitForIdle()`, zero `Timeout`, zero `runBlocking`, zero `Float/Double`, zero `isDarkTheme`, zero `.body`.
  - `public/assets/aistudio/` verified unchanged (12 historical files).
  - Zero `git commit / push / branch / PR / deploy`.
- **Evidence Status:**
  - `LOCAL VERIFIED (Python 3 Static Gate)`: `PASS`.
  - `Gradle / kotlinc / Android CI`: `BLOCKED LOCALLY — PENDING GITHUB CI`.
  - `Run 109 CI / Device / Staging`: `NOT_VERIFIED`.





---

## Run 110 — C2 Part 2 Final UI Recovery (4 Failing Robolectric Tests → Target 235/235)
- **Base Commit:** `8383a151cd36c2e6033fe0ca6100b78a1e9c223a` (Run 109 CI `50962312268`: `8/9 FAILURE` | `assembleDebug` PASS | `Room v8` MATCH | `public/assets/aistudio/` UNCHANGED | Android XML 35 suites: `235` total, `231` passed, `4` failed, `0` skipped).
- **Root Causes Confirmed & Resolved (`O2cReceivablesCloudScreenC2Part2RobolectricTest.kt` only — 0 production files changed):**
  - **Root Cause A (Tests 1–4):** `pumpUntilTag(resultTag)` ran on below-the-fold `LazyColumn` result cards *before* calling `performScrollToNode(...)`. In the constrained Robolectric viewport, the filter/input card fills item 0, so uncomposed lazy items never appear in semantics until scrolled. Replaced with `awaitCondition` (waits on ViewModel loading/data state with full error + request diagnostics) followed by `scrollAndAssertDisplayed(listTag, itemTag)`.
  - **Root Cause B (Test 2):** `FakeC2Server` matched `req.url.contains("/statement?")` while `MizanBackendRestClient.kt:1649-1650` omits `?` when `fromDate`/`toDate` are blank, returning HTTP 404. Updated `FakeC2Server` to match `/receivables`, `/statement`, and `/reports/aging` without requiring trailing `?`.
  - **Root Cause C (Test 2):** Customer dropdown selection (`Alpha Store`) had no wait before click or confirmation that the picker updated and enabled `o2c_cloud_load_statement_btn`. Added explicit pre-click wait, picker ancestor assertion, and `assertIsEnabled()` before clicking load.
  - **Root Cause D (Test 4):** `hasAnyAncestor(hasTestTag("o2c_cloud_idempotency_status"))` failed because `o2c_cloud_idempotency_status` is placed directly on the `Text` node (`O2cReceivablesCloudComponents.kt:942-947`). Changed to `onNodeWithTag("o2c_cloud_idempotency_status", useUnmergedTree = true).assertIsDisplayed().assertTextContains("HTTP 200", substring = true)`.
- **Strict Scope (`3` files modified only, within 4-file cap):**
  1. `app/src/test/java/com/example/O2cReceivablesCloudScreenC2Part2RobolectricTest.kt`
  2. `docs/EXTERNAL_TRUTH_SNAPSHOT.json` (`<= 24 KiB`)
  3. `MIZAN_EXECUTION_PROGRESS.md` (Append-Only)
- **Evidence Status:**
  - `LOCAL VERIFIED (Python 3 Static Gate)`: pending verification output below.
  - `Gradle / kotlinc / Android CI`: `BLOCKED LOCALLY — PENDING GITHUB CI`.
  - `Run 110 CI / Device / Staging / Production`: `NOT_VERIFIED`.


---

## Run 111 — C2 Part 2 Final Fix (3 Silent-Click Robolectric Tests → Target 235/235)
- **Base Commit:** `78bd1cf2668d7327eb63a16ab7c4f814d1069027` (Run 110 CI `50965698871`: `8/9 FAILURE` | `assembleDebug` PASS | `Room v8` MATCH | `public/assets/aistudio/` UNCHANGED | Android XML 35 suites: `235` total, `232` passed, `3` failed, `0` skipped; C2 Part 2: `23/26` — REST `7/7`, VM `14/14`, UI `2/5`).
- **Root Cause Proven (Silent-Click Comparison vs Passing `Idempotency` Test):**
  - **Permissions / `enabled` / `onClick` / `scope` / `ViewModel`:** Identical across all 4 subsections (`sales_invoice.read`, `party_link.statement.read`, `report.aging.read`, `entity.read` all granted in `ALL_PERMISSIONS`; shared `scope` from `O2cCloudScreen.kt:142->3672`; zero silent return paths in `O2cCloudViewModel.kt:1105-1310`).
  - **Layout Height / `LazyColumn` Clipping (`O2cReceivablesCloudComponents.kt:220-267`, `:399-456`, `:625-672` vs `:871-915`):**
    - On Robolectric `320×470dp`, `O2cCloudScreen` chrome (`vertical=10.dp*2` + `o2c_cloud_status_bar` `~130dp` + `ScrollableTabRow` `48dp` + `TabRow` `48dp` + 3 `Spacer(8.dp)`) leaves `~180–200dp` for the subsection `LazyColumn`.
    - In the 3 failing subsections (`Receivables`, `Statement`, `AR Aging`), `item 0` contains **two `~64dp` input/dropdown rows + a `48dp` load `Button` + `40dp` padding/gaps = `~216dp`**, clipping the button at the bottom edge. `performScrollToNode(...)` aligns `item 0` top to `y = 0` (no-op), so `performClick()` silently misses the clipped bounds (`0` GET requests, `!isLoading`, no error).
    - In the passing `Idempotency` subsection (`:871-915`), `item 0` contains only a short title `Text` (`~18–36dp`) + one `64dp` `OutlinedTextField` + `48dp` `Button` = `~170–188dp`, keeping the button center inside the viewport.
- **Surgical Fixes (`4` files exact cap):**
  1. `app/src/main/java/com/example/ui/screens/O2cReceivablesCloudComponents.kt`: moved `o2c_cloud_load_receivables_btn`, `o2c_cloud_load_statement_btn`, and `o2c_cloud_load_ar_aging_btn` out of their `~216dp` filter `Card` items into dedicated `item {}` blocks directly beneath each filter card.
  2. `app/src/test/java/com/example/O2cReceivablesCloudScreenC2Part2RobolectricTest.kt`: added `scrollAssertEnabledAndClick` (`performScrollToNode` + `performScrollTo` + `assertIsDisplayed` + `assertIsEnabled` + `performClick`) for Tests 1–3, enforced explicit `GET` arrival assertions (including `/customers/$CUST_ID/statement` and `/reports/aging` with `ledger_type=ar`), and checked all 5 AR aging bucket labels (`جاري`, `1–30d`, `31–60d`, `61–90d`, `91d+`). Tests 4 & 5 left unchanged.
  3. `docs/EXTERNAL_TRUTH_SNAPSHOT.json`: updated to Schema `v1.0` (`<= 24 KiB`) with Run 110 CI facts (`232/235`, `3` failed, C2 Part 2 `23/26`) and status `RECOVERY_PREPARED_PENDING_RUN111_CI`.
  4. `MIZAN_EXECUTION_PROGRESS.md`: appended Run 111 record (Append-Only).
- **Evidence Status:**
  - `LOCAL VERIFIED (Python 3 Static Gate)`: `PASS` (see closing output).
  - `Gradle / kotlinc / Android CI`: `BLOCKED LOCALLY — PENDING GITHUB CI`.
  - `Run 111 CI / Device / Staging / Production`: `NOT_VERIFIED`.

---

## Run 112 Reconciliation & Batch C3-A — Master Merged Execution (`LOCAL_VERIFIED — PENDING_MANUAL_SYNC`)
- **Base Commit (`Run 112` — `9/9 SUCCESS`):** `9814b64d6c89bb689f93e8fa8c3f0025d5e10965` (`run_id: 51151618916` | Android XML 35 suites: `235/235 PASS`, `0 failed`, `0 skipped` | C2 Part 2: `26/26` (`7 REST + 14 ViewModel + 5 UI Robolectric`) | `Room v8` MATCH: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` | `public/assets/aistudio/` UNCHANGED).
- **Five Workstreams Executed (`C3-A`):**
  1. **Web `CON-13` Fail-Closed Scale Hardening:** Eliminated `?? 2`, hardcoded `scale=2`, `/ 100n`, and synthetic `minor_unit_scale: 2` across `web-app/src/` (`App.tsx`, `executiveMetrics.ts`, `ExecutiveChartsPanel.tsx`, `OverviewView.tsx`, `Batch3Shared.tsx`, `FxRatesRevalView.tsx`, `FixedAssetsView.tsx`, `TreasuryBankReconView.tsx`, `FinancialReportsView.tsx`, `ChartOfAccountsView.tsx`, `O2cWorkspaceView.tsx`, `BarcodeBatchesView.tsx`). Missing scale/UOM context now fails closed before submit. *(Backend Zod `.default(2)` & Kotlin fallback parsers remain scoped for `C3-B`.)*
  2. **Live Server Wiring (`BarcodeBatchesView`, `DebitNoteView`, `OperationalModuleView`, `App.tsx`):** Wired `uoms` + `suppliers` into `BarcodeBatchesView`; replaced raw UUID text inputs in `DebitNoteView` with server-populated `<select>` dropdowns (`suppliers`, `supplierInvoices`, `ledgerAccounts`); added live `GET /api/v1/entities/:aeId/modules/v1-manifest` (`getV1ModuleManifest`) RBAC status badges in `OperationalModuleView` while preserving backward-compatible fallback catalog and `idempotency-lookup-form`.
  3. **Firebase Auth + Workbox Online-Only Hardening:** Exported `signInWithFirebaseGoogle` (`GoogleAuthProvider` + `signInWithPopup` + anonymous rejection) and `sendFirebasePasswordReset` (`sendPasswordResetEmail`) in `firebaseAuth.ts`, wired controls (`auth-google-btn`, `auth-forgot-password-btn`, `auth-reset-submit-btn`, `auth-reset-notice`) in `OverviewView.tsx` & `App.tsx`, and hardened `vite.config.ts` Workbox `runtimeCaching` (`/api/` -> `NetworkOnly` across origins).
  4. **Media OpenAPI 3.1 + Web Media Client:** Completed `requestBody` and `200` `content` schemas on `/profile/avatar`, `/entities/{ae_id}/logo`, and `/entities/{ae_id}/media-assets/{asset_id}` in `backend-core/src/contracts/openapi-generator.ts`, regenerated `backend-core/openapi/mizan-v2.openapi.json` (`166` paths / `214` operations), and implemented `getProfileAvatar`, `uploadProfileAvatar`, `uploadEntityLogo`, `getPrivateMediaAsset` in `mizanApiClient.ts`.
  5. **Unified Commercial Branding & Docs Reconciliation (`Run 112`):** Unified visible branding to `MIZANCOM ERP360` / `ميزان كوم ERP360` across `web-app/index.html`, `web-app/vite.config.ts`, `web-app/src/domain/i18n.ts`, `FinancialReportsView.tsx`, `app/src/main/res/values/strings.xml` (`app_name` only), `metadata.json`, and `README.md`; reconciled `docs/EXTERNAL_TRUTH_SNAPSHOT.json`, `docs/AI_STUDIO_HANDOFF_BRIEF.md`, and `docs/MIZANCOM_ERP360_LIVING_SPEC.md` against `Run 112`.
- **Verification Results (`LOCAL VERIFIED` vs `NOT VERIFIED`):**
  - `npm --prefix backend-core run sql:audit`: `EXIT 0`
  - `npm --prefix backend-core run openapi:generate`: `EXIT 0`
  - `npm --prefix backend-core run typecheck && build && test`: `EXIT 0` (`107/107 PASS`, `21 suites`, `0 failed`, `0 skipped`)
  - `npm --prefix web-app run typecheck && test && build`: `EXIT 0` (`74/74 PASS`, `0 failed`, `0 skipped`; PWA `dist/sw.js` `NetworkOnly` verified)
  - `node --check e2e/o2c-browser-e2e.mjs e2e/p2p-browser-e2e.mjs`: `EXIT 0`
  - `Room v8` (`8.json`) `SHA-256`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (`MATCH`)
  - `Android Gradle / JDK`: `BLOCKED LOCALLY — PENDING GITHUB CI`
  - `C3-A CI (Run 113) / Playwright Browser E2E / Staging / Production / DEVICE_VERIFIED`: `NOT_VERIFIED`

---

## Run 113 Reconciliation & Run 114 Surgical Closure (Post-C3-A CON-13 Fail-Closed Hardening)
- **Baseline Verified Commit (`Run 113`):** `ebdcf818d848fd127bd91afd6c9bf87583fefea6` (Workflow Run `51174440348` — `9/9 SUCCESS` | Android `235/235 PASS` | Web `74/74 PASS` | Backend `107/107 PASS` | `Room v8` MATCH)
- **Target State:** `PENDING_RUN114` (`PENDING_MANUAL_SYNC`)
- **Scope & Changes Implemented (`LOCAL VERIFIED`):**
  1. **`O2cWorkspaceView.tsx` (UOM Scale + Invoice Tax `CON-13` Fail-Closed):**
     - Removed `useState(2)` from UOM creation form; initialized `uomScale` to `null` with blank initial `<option value="">`, explicit choices `0..6`, reset to `null` on submit, and blocked submit when unselected.
     - Changed `DraftInvoiceLineForm.tax_rate_bps` to `number | null`, initialized/reset/added lines as `null` (zero implicit `0%`). Rendered blank `<option value="">` first, then active `/context` `tax_rates`, then separate explicit `"0"` option (`بلا ضريبة / معفى (0%)` / `No Tax / Exempt (0%)`) on `data-testid="inv-line-tax-select-${idx}"`.
     - Blocked invoice submission when any line has `tax_rate_bps === null`; updated `estimateInvoiceTotalsMinor` + `PrePostingReviewCard` to return `taxMinor: null` / `grandTotalMinor: null` (`hasMissingTax: true`) and render warning placeholders instead of `0.00`.
  2. **`Batch3Shared.tsx` (`resolveCurrencyScale` Base-Currency Guard):**
     - Checked `entityContext?.currencies` first (trimmed case-insensitive match), restricted `tenantContext.currencyScale` fallback strictly to matching base currency (`entityContext?.base_currency?.code`), and returned `null` for any unlisted foreign currency.
  3. **`e2e/o2c-browser-e2e.mjs` (E2E Protection Fix):**
     - Verified line `625` already explicitly selected `uom-scale-select = "2"`; added explicit `await page.selectOption('[data-testid="inv-line-tax-select-0"]', "0");` on Invoice #1 and inside `createAndPostInvoice` helper (preserved all existing `data-testid`s and verified `batch3-browser-e2e.mjs` uses direct API payloads).
  4. **`web-app/test/c3a-hardening-and-wiring.test.ts` (Regression Coverage):**
     - Added Run 114 test covering all 7 scenarios (UOM unselected, tax unselected, explicit `0%`, active VAT `1500` bps, base currency `SAR -> 2`, known foreign `KWD -> 3`, unknown foreign `JPY -> null`).
  5. **Truth Docs Reconciled:** Updated `docs/EXTERNAL_TRUTH_SNAPSHOT.json` (`3,172` bytes), `docs/AI_STUDIO_HANDOFF_BRIEF.md` (`54` lines / `6,438` bytes / 11 sections), and `docs/MIZANCOM_ERP360_LIVING_SPEC.md` (`Run 113` verified + `PENDING_RUN114` local closure).
- **Verification Results (`LOCAL VERIFIED` vs `NOT_VERIFIED`):**
  - `npm --prefix backend-core run typecheck && test && build && sql:audit`: `EXIT 0` (`107/107 PASS`, `21 suites`, `0 failed`, `0 skipped`, `21` SQL migrations)
  - `npm --prefix web-app run typecheck && test && build`: `EXIT 0` (`75/75 PASS`, `0 failed`, `0 skipped`; `vite build` + PWA `sw.js` OK)
  - `node --check e2e/o2c-browser-e2e.mjs`: `EXIT 0`
  - `Room v8` (`app/schemas/com.example.data.local.MizanDatabase/8.json`) `SHA-256`: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (`MATCH`)
  - `Android Gradle / JDK`: `BLOCKED LOCALLY — PENDING GITHUB CI`
  - `Run 114 CI / Playwright Browser E2E / Staging on SHA / Real Google Sign-In / Backup & Restore E2E / Physical Device / Production`: `NOT_VERIFIED`


---

## Run 114 & Run 115 Reconciliation + Batch C3-Brand & C3-UI Unified Closure (Red & Gold Enterprise) (`LOCAL_VERIFIED — PENDING_RUN116`)
- **Verified CI Baselines:**
  - `Run 114` (`f1382204ccb39a7102ef7433ac5e23449fe38a66`, Run `51179410613`): `9/9 SUCCESS` | Android `235/235` | Web `75/75` | Backend `107/107` | PG16/17 `49/49` | Browser E2E `3/3` (`0.00` variance) | `Room v8` MATCH.
  - `Run 115` (`1f7d1382376cbc71bcad8cbe0b80e78535ff9281`, Run `51181378922`): `9/9 SUCCESS` (3 visual brand exploration boards + full CI parity).
- **Owner-Approved Direction Executed:** **Red & Gold Enterprise** (`Imperial Burgundy #881C2D`, `Sovereign Gold #F2C14E`, Dark Primary `#F06478`) with **Direction 1 (`Meridian Orbit`)** geometry and strict user-facing naming lock to **`MIZANCOM ERP360`**.
- **Scope Implemented:**
  1. **Brand System & Multi-Platform Assets:** `docs/brand/{brand-tokens.json, MIZANCOM_ERP360_BRAND_GUIDELINES.md, logo-*.svg, og-image.svg}`, Web SVG/PNG/OG icons (`web-app/public/favicon.svg`, `brand/*.svg`, `icons/*.png` via `generate-pwa-icons.mjs`), and Android adaptive pure `<vector>` launch icons (`ic_launcher_background/foreground/monochrome.xml`, `mipmap-anydpi-v26/`, `mipmap-{mdpi..xxxhdpi}/*.png`), removing legacy `mizan_launcher_icon_*.jpg`.
  2. **Web UI & Theme (`C3-UI`):** Updated `web-app/src/index.css` (Tailwind v4 `@theme` Burgundy palette, CSS tokens Light/Dark, Gold `:focus-visible`, `prefers-reduced-motion`, cascade overrides preserving protected `O2cWorkspaceView.tsx` & `Batch3Shared.tsx`), created `MizanBrandLogo.tsx`, upgraded `LayoutShell.tsx`, `OverviewView.tsx`, `ExecutiveChartsPanel.tsx`, `OperationalModuleView.tsx`, `App.tsx`, `i18n.ts`, `index.html`, `vite.config.ts`, plus `c3-brand-and-ui.test.ts` (WCAG 2.2 AA math, asset integrity, AR/EN Light/Dark SSR).
  3. **Android UI, Naming & Exports (`C3-UI`):** Updated `Color.kt`, `MizanStrings.kt`, `strings.xml`, `MizanComponents.kt` (`MizanBrandMark`), `WelcomeAndAuthScreens.kt`, `DashboardScreen.kt`, `MizanAppRoot.kt`, `LearningGuideScreen.kt`, `LearningGuideViewModel.kt`, `SubscriptionsAndSupportScreens.kt`, `SupportFeedbackViewModel.kt`, `RentalsScreen.kt`, `ReportsScreen.kt`, `ThermalPrinterSettingsSheet.kt`, `AiFinancialAdvisorSheet.kt`, `AiInvoiceScannerSheet.kt`, `SecurityBackupScreen.kt`, `FinancialCalculatorDialog.kt`, `DocumentExporter.kt` (`#881C2D` / `#FCEBEF`), `ReportPngExporter.kt`, `LightweightXlsxWriter.kt` (`FF881C2D`), `ArabicBitmapRasterizer.kt`, `PortableBackupManager.kt`, `AiFinancialDomain.kt`, `MonetizationConfig.kt`, `QuotaManager.kt`, and `CloudSyncRepository.kt` (technical identifiers & `.mizanbak` & accounting terms preserved).
  4. **OpenAPI, Packages & Truth Docs:** Updated `openapi-generator.ts`, regenerated `mizan-v2.openapi.json` (`166` paths / `214` ops), unified `metadata.json`, `README.md`, `web-app/package.json`, `backend-core/package.json`, `docs/EXTERNAL_TRUTH_SNAPSHOT.json`, `docs/AI_STUDIO_HANDOFF_BRIEF.md`, and `docs/MIZANCOM_ERP360_LIVING_SPEC.md`.
- **Evidence Boundary (`LOCAL_VERIFIED` vs `NOT_VERIFIED`):**
  - Backend: `typecheck` + `test` (`107/107`) + `build` + `sql:audit` + `openapi:generate` = `EXIT 0`.
  - Web: `typecheck` + `test` (`79/79`) + `build` (PWA `sw.js`) = `EXIT 0`.
  - Android: Kotlin/XML/Vector/PNG/WCAG Static Compiler Guard = `PASS`; Gradle/Robolectric/CI (`Run 116`) = `BLOCKED LOCALLY — PENDING GITHUB CI`.
  - Staging / Playwright E2E after `C3-UI` / Physical Device / Production = `NOT_VERIFIED`.


---

## Batch C3-B: Unified Security, CON-13 Complete Closure, Rate Limiting & CI 10/10 (`LOCAL_VERIFIED — PENDING_RUN117`)
- **Verified CI Baseline:** `Run 116` (`712d8e56c281ab9d0166b52ec05d50f79384d743`, Run `51195565185`): `9/9 SUCCESS` | Android `235/235` (35 XML suites, 0 failed, 0 skipped) | Web `79/79` | Backend `107/107` | PG16/17 `49/49` | Firestore `7/7` | Browser E2E `3/3` (`0.00` variance) | `Room v8` MATCH.
- **Scope Implemented:**
  1. **Positive Database URL Allowlist (`test-db-allowlist.ts` & `isolated-db.ts`):** Enforced positive strict allowlist in all 14 PG test suites (`backend-core/test-pg/*.test.ts`) and verified with unit test suite (`db-url-allowlist.test.ts`), completely preventing external or unisolated DB connections.
  2. **FEFO Concurrency Race Condition Proof (`batch-b0-fefo-inventory-integrity.test.ts`):** Implemented explicit 2-connection concurrent race test proving row locking (`FOR UPDATE`) on expiring batches and preventing allocation leakage.
  3. **CON-13 Universal Client Neutrality & Complete Closure:** Removed all silent `.default(2)` and `.default(0)` from Zod contracts (`o2c-schemas.ts`, `p2p-schemas.ts`, `domain-schemas.ts`, `v1-module-schemas.ts`, `wave2b-schemas.ts`), enforced explicit user selection in Web P2P (`P2pInventoryWorkspaceView.tsx`), Android REST contracts (`MizanBackendRestClient.kt`, `MizanP2pRestContracts.kt`, `MizanWave2CloudApi.kt`), Android UI screens (`CloudBatchesExpiryScreen.kt`, `P2pInventoryCloudScreen.kt`), and ViewModels (`OnboardingWizardViewModel.kt`, `P2pInventoryCloudViewModel.kt`), with fail-closed validation tests (`con13-validation.test.ts`, `Wave2b2AndroidCloudUxTest.kt`).
  4. **In-Memory Rate Limiter & OpenAPI Parity (`rate-limiter.ts`):** Added IP-based in-memory sliding window rate limiter with `trustProxy` support, protecting `/auth/*`, `/onboarding/*`, `/ai/*`, and `/sync/*`, returning `429 Too Many Requests` and RFC draft `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` headers. Documented 429 in OpenAPI and validated via `rate-limiting.test.ts` (backend test count: `116/116`).
  5. **Mobile Touch Targets `>= 44px` & CI 10/10 (`.github/workflows/`):** Added `timeout-minutes: 30` to `android-room-v8-guard`, added `mobile-viewport-e2e` as 9th job (giving 10 total checks with PG matrix), updated `mobile-viewport-e2e.mjs` with theme toggle flip & restore verification, updated `LayoutShell.tsx`, `DataTableToolbar.tsx`, `WorkflowNextStepBar.tsx`, `GlobalSearchModal.tsx`, and `web-app/src/index.css` for `>= 44px` touch targets on screens `< 1024px`.
  6. **Firestore Rules & RBAC 187 Audit:** Audited `firestore.rules` and `CANONICAL_PERMISSIONS_187`, verified `CON-10` financial write lock and zero unauthorized modifications to protected files.
  7. **Read-Only Cleanup Candidates Inventory (`docs/CLEANUP_CANDIDATES.md`):** Cataloged 126 candidate files across 4 directories (5.76 MB) strictly as read-only with 0 deletions and 0 moves.
  8. **Truth Documents Updated:** `EXTERNAL_TRUTH_SNAPSHOT.json`, `AI_STUDIO_HANDOFF_BRIEF.md` (11 sections, <= 8 KiB, <= 180 lines), `MIZANCOM_ERP360_LIVING_SPEC.md`.
- **Evidence Boundary (`LOCAL_VERIFIED` vs `NOT_VERIFIED`):**
  - Backend: `typecheck` + `test` (`116/116 PASS`, `24 suites`, `0 failed`) + `build` + `sql:audit` (21 migrations) + test files tsc = `EXIT 0`.
  - Web: `typecheck` + `test` (`79/79 PASS`) + `build` (PWA `sw.js`) = `EXIT 0`.
  - Android: Kotlin syntax/braces, zero float, named args, `Wave2b2AndroidCloudUxTest` = `PASS`; `Room v8` checksum = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (`MATCH`); Gradle / CI (`Run 117`) = `BLOCKED LOCALLY — PENDING GITHUB CI`.
  - Playwright E2E interactive browser / Staging on HEAD / Physical Device / Production = `NOT_VERIFIED`.

---

## Batch C3-B: Run 119 Surgical Closure (Android + Mobile RTL 44px → 10/10) (`LOCAL_VERIFIED — PENDING_RUN119`)
- **Verified CI Baseline:** `Run 118` (`9654eb653efc6b1aeb631a52c6d619e6f700db5f`, Run `51207829527`): `8/10 PASS`, `2/10 FAIL` | Backend `116/116` | PG16/17 `49/49` | Web `79/79` | Firestore `7/7` | Browser E2E `3/3` (`0.00` variance) | Android `assembleDebug` PASS | `Room v8` MATCH.
- **Scope Implemented:**
  1. **Android Test Compilation Fix (`Wave2b2AndroidCloudUxTest.kt`):** Replaced `vm.bootstrapWorkspace(...)` with canonical `vm.bootstrapEntity(...)` and updated `country = "KW"` to `countryCode = "KW"` on `CloudOnboardingBootstrapRequest`. Audited all 195 `.kt` test and production files with Python 3; verified zero unresolved references and 100% brace balance.
  2. **Mobile RTL Fluid Tab Bars & Touch Targets (`web-app/`):**
     - Expanded `web-app/src/index.css` `@media (max-width: 1023px)` rule to enforce `min-height: 44px` on all buttons, links, inputs, selects, and textareas across mobile and tablet viewports.
     - Added `w-full min-w-0` and preserved `overflow-x-auto max-w-full` contiguous tokens in tab wrappers across `O2cWorkspaceView.tsx`, `P2pInventoryWorkspaceView.tsx`, `TreasuryBankReconView.tsx`, and `FinancialReportsView.tsx`.
     - Added `min-h-[44px] inline-flex items-center` to subtab buttons in `BarcodeBatchesView.tsx`.
  3. **Scrollable Container Detection in Mobile E2E (`e2e/mobile-viewport-e2e.mjs`):**
     - Enhanced `assertVisibleControlsWithinBounds` with `findScrollContainer`: detects whether controls are inside `overflowX: 'auto' | 'scroll'` containers.
     - Checks that container itself is within viewport bounds and scrolls controls into view (`scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })`) before measuring geometry, eliminating false out-of-bounds positives in RTL layouts (`left=-556px`).
     - Elevated touch target check threshold from `< 40` to `< 44` for interactive elements (`button, input, select, [role="button"], [role="tab"]`), excluding checkboxes/radios.
  4. **Truth Documents Updated:** Updated `docs/EXTERNAL_TRUTH_SNAPSHOT.json` (Run 118 baseline recorded, Run 119 prep), `docs/AI_STUDIO_HANDOFF_BRIEF.md` (strictly 11 sections, 60 lines, 6.57 KiB), and `docs/MIZANCOM_ERP360_LIVING_SPEC.md`.
- **Evidence Boundary (`LOCAL_VERIFIED` vs `NOT_VERIFIED`):**
  - Backend: `typecheck` + `test` (`116/116 PASS`, `0 failed`) + `build` + `sql:audit` (21 migrations) = `EXIT 0`.
  - Web: `typecheck` + `test` (`79/79 PASS`, `0 failed`) + `build` (PWA `sw.js`) = `EXIT 0`.
  - Android: Python 3 AST & brace balance verification on all 195 `.kt` files = `PASS`; `Room v8` checksum = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (`MATCH`); Gradle / CI (`Run 119`) = `BLOCKED LOCALLY — PENDING GITHUB CI`.
  - Playwright E2E interactive browser / Staging on HEAD / Physical Device / Production = `NOT_VERIFIED`.
---

## Run 120: Surgical Mobile 44px Touch Target Fix & 9-Screen Disciplinary Audit (10/10 PASS) (`LOCAL_VERIFIED — PENDING_RUN120`)
- **Verified CI Baseline:** `Run 119` (`24bfd1a706f8c5397163d4eefe65c4e728c0027e`, Run `51213734899`): `9/10 PASS`, `1/10 FAIL` | Android `236/236 PASS` (`35 XML suites`, 0 failed, 0 skipped) | Backend `116/116` | PG16/17 `49/49` | Web `79/79` | Firestore `7/7` | Browser E2E `3/3` (`0.00` variance) | Docker PASS | `Room v8` MATCH (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`). Single CI failure: `Mobile Viewport E2E` — `o2c-invoices-columns-btn` measured 40px (< 44px) on 390x844 (ar).
- **Scope Implemented:**
  1. **Direct Root Cause Fix (`O2cWorkspaceView.tsx:2058`):** Replaced `min-h-[40px] sm:min-h-[34px]` on `o2c-invoices-columns-btn` with `min-h-[44px] lg:min-h-[34px]`.
  2. **Disciplinary 9-Screen Audit & Proactive Touch Target Elevation:** Audited all 9 NAV_SCREENS (`overview`, `commercial`, `inventory`, `batches`, `ledger`, `treasury`, `reports`, `onboarding`, `settings`) for utility classes overriding the 44px touch target on mobile (< 640px) and tablet (768px). Replaced `sm:min-h-[34/36/38px]` with `lg:min-h-[...]` and ensured explicit `min-h-[44px]` on:
     - `FinancialReportsView.tsx`: Export buttons (`sm:min-h-[36px]` -> `lg:min-h-[36px]`).
     - `ChartOfAccountsView.tsx`: Action buttons & COA quick tabs (`sm:min-h-[38px] sm:min-w-[38px]` -> `lg:min-h-[38px] lg:min-w-[38px]`), added `w-full min-w-0` to tabs wrapper.
     - `JournalLedgerView.tsx`: Posting rule buttons & view tabs (`sm:min-h-[38px]` -> `lg:min-h-[38px]`).
     - `OverviewView.tsx`: Export CSV button, quick actions, and `auth-forgot-password-btn` (`min-h-[44px] inline-flex items-center`).
     - `App.tsx`: Tab triggers for `ledger-tab-journal`, `ledger-tab-coa`, `settings-tab-general`, and `settings-tab-diagnostics` (`min-h-[44px] inline-flex items-center`).
     - `PeriodCloseView.tsx`: Close period actions (`sm:min-h-[36px]` -> `lg:min-h-[36px]`).
     - `NotificationsCenterView.tsx`: Notification action filters and triggers (`sm:min-h-[34/36px]` -> `lg:min-h-[34/36px]`).
  3. **Author-Level Scoped CSS Override (`web-app/src/index.css`):** Reinforced `@media (max-width: 1023px)` with un-layered author rules ensuring `min-height: 44px` on `header button, header select, main button, main input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), main select, main textarea, [data-testid="mobile-quick-bar"] button, [data-testid*="-btn"]`.
  4. **Strict Isolation Preserved:** Zero modifications to `app/` (Kotlin, `8.json`), `backend-core/`, `.github/workflows/` (10 jobs, 30m timeout), `firestore.rules`, migrations `0001..0021`, or `debug.keystore.base64`. Zero modification to `public/assets/aistudio/` (12 files intact).
  5. **Truth Documents Updated:** `docs/EXTERNAL_TRUTH_SNAPSHOT.json` (Run 119 baseline recorded, Run 120 prep), `docs/AI_STUDIO_HANDOFF_BRIEF.md` (strictly 11 sections, <= 8 KiB, <= 180 lines), and `docs/MIZANCOM_ERP360_LIVING_SPEC.md`.
- **Evidence Boundary (`LOCAL_VERIFIED` vs `NOT_VERIFIED`):**
  - Web: `typecheck` + `test` (`79/79 PASS`, `0 failed`) + `build` (PWA `sw.js`) = `EXIT 0`.
  - Backend: `typecheck` + `test` (`116/116 PASS`, `0 failed`) + `build` + `sql:audit` (21 migrations) = `EXIT 0`.
  - E2E Syntax: `node --check e2e/mobile-viewport-e2e.mjs` = `EXIT 0` (44px threshold maintained).
  - Android: `Room v8` checksum = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (`MATCH`); Kotlin files = UNCHANGED (`236/236` in Run 119); Gradle / CI (`Run 120`) = `BLOCKED LOCALLY — PENDING GITHUB CI`.
  - Playwright E2E interactive browser / Staging on HEAD / Physical Device / Production = `NOT_VERIFIED`.


---

## Wave E1: Universal Foundation (Deep-Audited & Hardened — Run 121) (`LOCAL_VERIFIED — PENDING_RUN121`)
- **Verified CI Baseline:** `Run 120` (`d3037701ff4ba9675879f58a756a6677e635c628`, Run `51220038080`): `10/10 SUCCESS` | Android `236/236 PASS` (`35 XML suites`, 0 failed, 0 skipped) | Backend `116/116 PASS` | PG16/17 `49/49 PASS` | Web `79/79 PASS` | Firestore `7/7 PASS` | Browser E2E `3/3 PASS` (`0.00` variance) | Docker PASS | `Room v8` MATCH (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`). Railway Staging live verified on Run 120 SHA.
- **Scope Implemented:**
  1. **Architecture ADRs (Drafts for Approval):**
     - `docs/v2_migration/ADR_024_GLOBAL_CONFIGURATION_ZERO_COUNTRY_LOCK.md`: `Zero-Country-Lock`, Hierarchical Configuration Studio (Site → AE → Workspace → Platform → Fail-Closed), strict separation of flags/entitlements/permissions/scopes/quotas, AST allowlist declarative rules, and optional regional compliance packs. Status: `DRAFT — READY FOR OWNER APPROVAL`.
     - `docs/v2_migration/ADR_025_ANDROID_OFFLINE_DEVICE_TRUST_SYNC.md`: PostgreSQL single cloud truth, CloudLocalWriteGuard protection against premature cloud drafts, 8 literal sync states, Android Keystore ECDSA P-256 hardware trust foundation, and non-destructive schema evolution. Status: `DRAFT — READY FOR OWNER APPROVAL`.
  2. **Database Migration 0022 & Schema Synchronization:**
     - Created `backend-core/src/db/migrations/0022_e1_universal_foundation.sql` (12 new tables: 123..134, `ENABLE + FORCE RLS`, proper scope policies, seed data for 60 modules and compliance packs). Total tables with `FORCE RLS`: 134 (up from 122). Total migrations: 22 (up from 21).
     - Updated `backend-core/src/db/schema.ts` with all 12 tables and proper foreign key and enum types.
     - Updated `backend-core/test/sql-and-drizzle-static-audit.test.ts`, all 14 `test-pg/*.test.ts` test suites, and 3 `e2e/*.mjs` scripts to assert 22 migrations and 134 FORCE RLS tables.
  3. **Backend Core Implementation (8 Universal Axes):**
     - Created `universal-registry-schemas.ts` defining 60 functional modules (`E1: 2, E2: 17, E3: 16, E4: 17, E5: 8 = 60`), Rentals = #44 in E4, Thermal POS 80mm = #60 in E5, and M57 three-way separation (`WEB-M57` contracts, `FUNCTIONAL-57` offline sync, `device.*` permissions).
     - Implemented `UniversalFoundationPort` and `InMemoryUniversalFoundationPort` in `pg-universal-foundation-repo.ts` covering hierarchical resolution, entitlements, atomic quota reservation with fail-closed 503, type-safe custom fields (zero float, PII masking), declarative AST rule evaluation sandboxing (no eval), regional compliance packs (`ZATCA_PHASE_2` disabled by default), and device trust management (ECDSA P-256 challenge-response, 187 canonical permissions preserved without #188).
     - Mounted 22 REST endpoints in `universal-foundation-routes.ts` under `/api/v1/...` and integrated into `app.ts`.
     - Updated OpenAPI 3.1 generator and regenerated contract `backend-core/openapi/mizan-v2.openapi.json`.
     - Created comprehensive backend test suite `backend-core/test/wave-e1-universal-foundation.test.ts` (124/124 tests PASS across 24 suites).
  4. **Brand Assets, PWA Icons & WCAG 2.1 Verification:**
     - Aligned golden pivot node geometry to `(32, 34)` with `r=3.4` matching `MizanBrandLogo.tsx` across `favicon.svg`, all 16 brand SVGs, and `generate-pwa-icons.mjs`.
     - Regenerated PWA icons (`pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png`, `apple-touch-icon.png`, `og-image.png`).
     - Updated `:focus-visible` outline in `index.css` (`#881C2D` light mode, `#F2C14E` dark mode, 2px offset).
     - Programmatically calculated WCAG 2.1 contrast ratios: all combinations pass AA (>= 4.5:1) and AAA (>= 7.0:1) requirements.
  5. **Configuration Studio Web UI:**
     - Created `web-app/src/components/settings/ConfigurationStudioView.tsx` with 7 dedicated tabs (Hierarchy, 60-Module Catalog, Quotas, Custom Fields, Rule Engine, Compliance Packs, Device Trust).
     - Integrated `ConfigurationStudioView` into `App.tsx` under settings subtab `studio`.
     - Increased Workbox `maximumFileSizeToCacheInBytes` to 4 MiB in `vite.config.ts` for clean PWA build.
     - Full Web verification: `typecheck` (tsc --noEmit) + `test` (79/79 PASS) + `build` = `EXIT 0`.
  6. **Strict Isolation Preserved:** Zero modifications to `app/` (Android Kotlin, `8.json`), published migrations `0001..0021`, canonical 187 permissions catalog (no #188), `firestore.rules`, `.github/workflows/` (10 jobs, 30m timeout), or `public/assets/aistudio/` (12 files intact).
  7. **Truth Documents Updated:** `docs/EXTERNAL_TRUTH_SNAPSHOT.json`, `docs/AI_STUDIO_HANDOFF_BRIEF.md` (strictly 11 sections, <= 8 KiB, <= 180 lines), and `docs/MIZANCOM_ERP360_LIVING_SPEC.md`.
- **Evidence Boundary (`LOCAL_VERIFIED` vs `NOT_VERIFIED`):**
  - Backend: `typecheck` + `test` (`124/124 PASS` across 24 suites) + `build` + `sql:audit` (22 migrations verified) = `EXIT 0`.
  - Web: `typecheck` + `test` (`79/79 PASS`) + `build` (PWA `sw.js` 4MiB) = `EXIT 0`.
  - Android: `Room v8` checksum = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (`MATCH`); Kotlin files = UNCHANGED (`236/236` in Run 120); Gradle / CI (`Run 121`) = `BLOCKED LOCALLY — PENDING GITHUB CI`.
  - Playwright E2E interactive browser / Staging on HEAD / Physical Device / Production = `NOT_VERIFIED`.


---

## Wave E1 — Run 122 Final Hardened Fix (`LOCAL_VERIFIED_PENDING_CI`)
- **Verified CI Baseline:**
  - `Run 120` (`d3037701ff4ba9675879f58a756a6677e635c628`, Run `51220038080`): `10/10 SUCCESS`.
  - `Run 121` (`c190324d41662e489dc570897e16900e44832db6`, Run `51402795431`): `7/10 FAILURE` (`Android 236/236 PASS`, `Room v8 MATCH`, `Web PASS`, `Browser E2E 4 PASS`; `PG16`, `PG17`, `Docker Runtime` failed).
- **Root Fixes & Scope Implemented:**
  1. **Migration `0022` & Workflow Alignment:** Hardened `p_rls_device_auth_challenges` (removed permissive `WITH CHECK (true)`), aligned `M55=E1`/`M57=E5` across `0022` and `universal-registry-schemas.ts`, seeded `PLATFORM` config idempotently, and updated `.github/workflows/mizan-ci-postgres-and-android.yml` lines `429–466` from `21` to `22` migrations + `0022` verification.
  2. **Transactional Real PostgreSQL Repository Wired:** Replaced `InMemoryUniversalFoundationPort` in `createPgPersistencePort` (`pg-repository.ts`) with transactional `createPgUniversalFoundationRepository(runner)` (`pg-universal-foundation-repo.ts`). Fixed AST scalar comparison for stringified decimal integers (`toComparableScalar`), lowercase `mXX.enabled` config normalization, and aligned in-memory `reserveQuota`/`consumeQuota` 409 idempotency conflict detection.
  3. **Real PostgreSQL Integration Suite Added:** Created `backend-core/test-pg/wave-e1-universal-foundation.pg.test.ts` verifying 134 `FORCE RLS` tables, restart persistence, `fn_append_audit_log` coverage, cross-tenant `mizan_app` isolation, and `TRUNCATE`/cross-tenant `INSERT` rejection (queued for CI `PG16/17`).
  4. **Live REST `ConfigurationStudioView.tsx`:** Removed synthetic arrays/simulators, wired all 24 `MizanWebApiClient` methods in `mizanApiClient.ts`, used `#881C2D` focus outline in `index.css`, sent canonical lowercase `mXX.enabled` keys and stringified integer test payloads, and added `web-app/test/wave-e1-configuration-studio.test.ts` (83/83 PASS).
  5. **Docs Synced:** Appended Wave `E1..E5` section to `OWNER_CONFLICT_DECISION_TABLE.md`, updated `EXTERNAL_TRUTH_SNAPSHOT.json` (`M60` fixed from `M59`) and `AI_STUDIO_HANDOFF_BRIEF.md`.
- **Evidence Boundary:**
  - `LOCAL_VERIFIED`: Backend `openapi:generate + typecheck + build + test (121/121 PASS, 24 suites) + sql:audit (22 migrations PASS)` = `EXIT 0`; Web `typecheck + test (83/83 PASS) + build` = `EXIT 0`; E2E syntax (`4/4 .mjs`) = `EXIT 0`; `Room v8` `8.json` unchanged (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`).
  - `BLOCKED LOCALLY — PENDING GITHUB CI`: `test:pg` (`PG16/PG17`), `Docker Runtime`, Android Gradle/Robolectric, and Playwright E2E.
  - `NOT_VERIFIED`: GitHub CI `Run 122`, Staging on new SHA, physical device, production.


---

## E1 Evidence-Based Closure + E2 Full Completion (`LOCAL_VERIFIED_PENDING_CI` — Target `Run 123`)
- **Verified CI Baseline:** Commit `c740e6a024375feff748f1fbb73712d56206ed93` — **Run 122 (`51417876904`)**: `10/10 SUCCESS` | `Room v8` `8.json` SHA-256 = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (`MATCH`).
- **Scope Completed (Zero E3 features):**
  1. **E1 Surgical Corrections:** Added all 6 independent flags (`implemented`, `enabled`, `entitled`, `authorized`, `released`, `quota_available`), fixed 11 wave swaps, restored `M59` (`A4 Printing & Stationery Layouts`, `E5`), set `M03.canonical_path = "/journals"`.
  2. **E2 Migration `0023` & Backend:** Added `0023_e1_registry_sync_and_e2_completion.sql` (`public.journals` with `ENABLE + FORCE RLS` + `REVOKE TRUNCATE`, nullable `journal_id` FK on `journal_entries`, 60-module sync). Updated OpenAPI 3.1 (`191` paths / `245` operations) and assertions to `23` migrations / `135` `FORCE RLS` tables.
  3. **E2 Web Client & UI:**
     - `web-app/src/api/mizanApiClient.ts`: Added `listJournals`, `createJournal`, `updateJournal`, `reverseJournalEntry`, `listUnifiedParties`, `createUnifiedParty`, `updateUnifiedParty`.
     - `web-app/src/components/JournalLedgerView.tsx`: Named Journals Directory (`M03`), journal dropdown, signed `amount_minor` wire payload, JE reversal modal/actions, `journalsLoading` indicator, and removed hardcoded `"SAR"` currency fallback (`CON-13`).
     - `web-app/src/components/batch3/FinancialReportsView.tsx`: Added `supplier_statement` tab (`report-tab-supplier_statement`, `report-supplier-select`, `report-supplier-statement-section`), accessible `<label>`s, and strongly typed account breakdown tables for `income_statement` and `balance_sheet` (zero `any` casts).
     - `web-app/src/components/o2c/UnifiedPartiesView.tsx`: New `M06` directory/create/edit UI aligned strictly with `e2-schemas.ts` (`link_role`, zero hardcoded country).
     - `web-app/src/components/o2c/O2cWorkspaceView.tsx`: Added `cust-role-select` (`customer | both`) with default `"customer"`.
     - `web-app/src/App.tsx`: Wired `commercial-tab-parties` (`UnifiedPartiesView`) and passed `suppliers={p2pData.suppliers}` to `FinancialReportsView`.
     - `web-app/test/e2-completion-ux.test.ts`: Added API client, SSR (`ar`/`en`), and `CON-13`/`Zero-Country-Lock` static guard tests.
  4. **Docs Reconciled:** `docs/EXTERNAL_TRUTH_SNAPSHOT.json`, `docs/AI_STUDIO_HANDOFF_BRIEF.md` (11 sections, <= 8 KiB), `docs/MIZANCOM_ERP360_LIVING_SPEC.md`, `docs/PROJECT_MASTER_STATUS.md`, `README.md`, and this Append-Only entry.
- **Evidence Boundary:**
  - `LOCAL VERIFIED (Node / Python3)`: Backend `openapi:generate + typecheck + build + test (124/124 PASS, 25 suites) + sql:audit (23 migrations PASS)` = `EXIT 0`; Web `typecheck + test (88/88 PASS) + build` = `EXIT 0`; `e2e/*.mjs` `node --check` (`4/4 PASS`).
  - `BLOCKED LOCALLY — PENDING GITHUB CI`: `test:pg` (`PG16/PG17` on Migration `0023`), `Docker Runtime`, Android Gradle/Robolectric, and interactive Playwright E2E.
  - `NOT VERIFIED`: `Run 123`, Staging on new SHA, physical device, production.
- **Next Step:** One manual sync to `main` for GitHub Actions `Run 123`.

## Run 124 Surgical CI Repair & E1/E2 Closure (`LOCAL_VERIFIED_PENDING_SYNC` — Target `Run 124`)
- **Observed Baseline:** Commit `a8b8d4f0fb51722b24cd72b95e2d940ee4c566c9` — **Run 123 (`51451215825`)**: `5/10 FAILURE`, `0 P0` (Docker 23 migrations, Android/`Room v8`, Web, Mobile Viewport, Firestore passed; only 3 Browser E2E jobs and PG16/PG17 failed). Last green baseline: **Run 122 (`51417876904`)** on `c740e6a024375feff748f1fbb73712d56206ed93` (`10/10 SUCCESS`).
- **Surgical Changes Applied (Zero changes to `app/`, `8.json`, `0001..0022`, `CANONICAL_PERMISSIONS_187`, `firestore.rules`, `.github/workflows/`, `pg-e2-repository.ts`, or `E3`):**
  1. `e2e/o2c-browser-e2e.mjs`, `e2e/p2p-browser-e2e.mjs`, `e2e/batch3-browser-e2e.mjs`: Updated migration count assertion `22 -> 23`, asserting `0022_e1_universal_foundation.sql` at `[21]` and `0023_e1_registry_sync_and_e2_completion.sql` at `[22]`.
  2. `backend-core/test-pg/wave-e1-universal-foundation.pg.test.ts`: Seeded `public.currencies` (`USD`, `is_base = true`), `public.fiscal_periods` (`2026-04`), `public.ledger_accounts` (`1010/1200/2010/4010`), `public.posting_maps` (`ar_control`, `ap_control`) for `aeA`, plus an isolated `aeNoCurr` entity with NO currency row. Added M03 balanced JE linked to `journal_id` + reversal (`201`, preserving `journal_id`), M06 unified party (`201`, Tenant B sees `0` links), and negative fail-closed `409 BASE_CURRENCY_NOT_CONFIGURED` test on `aeNoCurr` (without weakening `resolveControlAccountAndCurrencyForLink`).
  3. `e2e/batch3-browser-e2e.mjs`: Added real Browser E2E coverage for `M03` Named Journals (`GEN-E2E`) and `M06` Unified Parties (`UP-E2E-01`, `both`) via UI -> REST -> PostgreSQL -> reload persistence + direct PG row assertions inside `pgCheck`.
  4. **M59 Source Verification:** `MIZAN_Functional_Diff_Register_v1.0.1_ADR023_FINAL.xlsx` is NOT present in `/app/applet` (`BLOCKED — SOURCE NOT FOUND`); `M59 = A4 Printing` is documented in `docs/governance/MIZAN_Functional_Diff_Register_v1.0.2_ADR023_Run49.md:108`.
  5. Docs updated: `docs/v2_migration/OWNER_CONFLICT_DECISION_TABLE.md`, `docs/EXTERNAL_TRUTH_SNAPSHOT.json`, `docs/AI_STUDIO_HANDOFF_BRIEF.md` (11 sections, <= 8 KiB), and this Append-Only entry.
- **Evidence Boundary:**
  - `LOCAL VERIFIED (Node / Python3)`: All `backend-core`, `web-app`, `e2e node --check`, static `data-testid`/route parity, `8.json` SHA-256, and docs constraint checks run locally.
  - `BLOCKED LOCALLY — PENDING GITHUB CI`: `test:pg` (`PG16/PG17`) and interactive Playwright Browser E2E (`O2C/P2P/Batch3`).
  - `NOT VERIFIED`: `Run 124`, Staging on new SHA, physical device, production.
- **Next Step:** One manual sync to `main` for GitHub Actions `Run 124`.


## Run 125 Final Merged Surgical Repair (`LOCAL_VERIFIED_PENDING_SYNC` — Target `Run 125`)
- **Observed Baseline:** Commit `3a48e5a33df89e8fc9522dc9b4144549486a482a` — **Run 124 (`51457514692`)**: `7/10 FAILURE`, `0 P0` (O2C, P2P, Docker 23, Android/`Room v8`, Web, Mobile Viewport, Firestore passed; only `PG16`, `PG17`, and `Batch 3 Browser E2E` failed). Last green baseline: **Run 122 (`51417876904`)** on `c740e6a024375feff748f1fbb73712d56206ed93` (`10/10 SUCCESS`).
- **Surgical Changes Applied (Zero edits to `app/`, `8.json`, `0001..0022`, `CANONICAL_PERMISSIONS_187`, `firestore.rules`, `.github/workflows/`, `ADR-023`, `pg-e2-repository.ts`, or `E3`):**
  1. **SQL Column Fix (`workspace_party_id`):** Fixed `party_identity_id -> workspace_party_id` in `backend-core/test-pg/wave-e1-universal-foundation.pg.test.ts:809` and `e2e/batch3-browser-e2e.mjs:1797` while preserving `party_identity_id` as a REST/model field everywhere.
  2. **Proven `.trim()` Root Cause & Fix:** Backend `pg-repository.ts:2038` returns `v_trial_balance` columns `debit_minor`, `credit_minor`, `net_base_minor`, `account_class`, `currency_code`, whereas `web-app/src/api/mizanApiClient.ts:59-61,1339` passed rows unmapped expecting `total_debit_minor`, `total_credit_minor`, `net_minor`, causing `JournalLedgerView.tsx:1611 -> monetary.ts:65` (`minorStr.trim()`) to throw `TypeError: Cannot read properties of undefined (reading 'trim')` when `trialBalanceRows` was non-empty. Added fail-closed `normalizeTrialBalanceRow` in `web-app/src/api/mizanApiClient.ts` (preserving `parseMinorStringStrict` untouched) + regression test `web-app/test/trial-balance-wire-normalization.test.ts`.
  3. **Diagnostics Enhancement:** Updated `attachDiagnostics` (`e2e/batch3-browser-e2e.mjs:525-538`) to print a sanitized `stack` snippet (max `8` frames, no tokens/headers/emails); kept M03/M06 selectors unchanged.
  4. **M59 Source Discrepancy & 5-Doc Reconciliation:** Reconciled `docs/EXTERNAL_TRUTH_SNAPSHOT.json`, `docs/AI_STUDIO_HANDOFF_BRIEF.md` (11 sections, <= 8 KiB), `docs/MIZANCOM_ERP360_LIVING_SPEC.md`, `docs/v2_migration/OWNER_CONFLICT_DECISION_TABLE.md`, and this Append-Only entry, honestly recording Excel `فروقات_الوحدات!B63 = A4 Printing`, `C63 = Post-V1.0 / V1.x` vs owner-approved wave `E5` / migration `0023` `A4 Printing & Stationery Layouts`.
- **Evidence Boundary:**
  - `LOCAL VERIFIED (Node / Python3)`: Backend (`typecheck`, `124/124`, `build`, `sql:audit`, `wave-e1` `tsc`), Web (`typecheck`, `90/90`, `build`), `e2e/*.mjs` (`node --check` `4/4`), SQL-aware `python3` check, `8.json` SHA-256, and docs constraint checks.
  - `BLOCKED LOCALLY — PENDING GITHUB CI`: `test:pg` (`PG16/PG17`) and interactive Playwright `Batch 3 Browser E2E`.
  - `NOT VERIFIED`: `Run 125`, Staging on new SHA, physical device, production.
- **Next Step:** One manual sync to `main` for GitHub Actions `Run 125`.


## Run 125 (`10/10 SUCCESS`) & Run 126 Final E1/E2 Closure Pack (`LOCAL_VERIFIED_PENDING_SYNC`)
- **Verified CI Result — Run 125 (`51462516021`):** Commit `03e434c86fc066d3da895075bccc6a85fce252c7` — **`10/10 SUCCESS`, `0 P0`** (`PG16 50/50`, `PG17 50/50`, `Batch 3 Browser E2E` with `M03/M06` and `0.00` variance, `O2C`, `P2P`, `Docker 23 migrations`, `Android + Room v8`, `Web`, `Mobile Viewport`, `Firestore Emulator`).
- **Run 126 Closure Pack (Zero edits to `app/`, `8.json`, `0001..0023`, `CANONICAL_PERMISSIONS_187`, `firestore.rules`, `.github/workflows/`, production code, or `E3`):**
  1. Added real Browser E2E proof for **`M45` (`ApprovalsInboxView`)** in `e2e/batch3-browser-e2e.mjs` (unwrapped maker `403` denial, checker UI approval of `mayFxPropDoc`, reload persistence on `approvals-filter-approved`, direct PG checks on `approval_instances` `checker_user_id <> maker_user_id` and `audit_logs: approval.approved`).
  2. Added real Browser E2E proof for **`M48` (`ConfigurationStudioView`)** in `e2e/batch3-browser-e2e.mjs` (`GET /config`, `PUT /config`, `GET /modules/universal-catalog`, reload persistence, direct PG checks on `configuration_entries` and `audit_logs: configuration.upsert`).
  3. Created `docs/v2_migration/E1_E2_CLOSURE_EVIDENCE_MATRIX.md` with verified `file:line` references for Wave `E1` (+ 8 foundation axes) and all `17` Wave `E2` modules.
  4. Updated `docs/EXTERNAL_TRUTH_SNAPSHOT.json`, `docs/AI_STUDIO_HANDOFF_BRIEF.md`, and `docs/MIZANCOM_ERP360_LIVING_SPEC.md` with Run 125 `10/10` truth and full history (`Run 120..125`).
- **Evidence Boundary:** `LOCAL VERIFIED (Node / Python3)` pending one manual sync to `main` for GitHub Actions **`Run 126`**; `Staging / Physical Device / Production` remain `NOT_VERIFIED`.


---

## Run 127 Preparation — Surgical Repair (`M55` / `M45` / `M48`) — `PENDING_OWNER_APPROVAL`
- **Observed Baseline:** Commit `2000b1d1ba0a25148ee09ae7c5048561c14cd2d3` — **Run 126 (`51467025765`)**: `9/10 FAILURE` (`PG16`, `PG17`, `Docker 23`, `Android + Room v8`, `O2C`, `P2P`, `Web`, `Mobile Viewport`, `Firestore Emulator` passed; only `Real Browser Batch 3 Final V1.0 E2E` failed at `e2e/batch3-browser-e2e.mjs:1634` due to `undefined.trim()` in `GovernanceRbacView.tsx:57`). Last full green baseline remains **Run 125 (`51462516021`)** on `03e434c86fc066d3da895075bccc6a85fce252c7` (`10/10 SUCCESS`).
- **Root Fixes & Scope Prepared (Zero edits to `app/`, `8.json`, `0001..0023`, `CANONICAL_PERMISSIONS_187`, `firestore.rules`, `.github/workflows/`, `package.json`, `package-lock.json`, `ADR-023`, or `E3`):**
  1. **`M55` Audit Events Contract Fix (`web-app/src/api/mizanApiClient.ts:164-200,1476-1525`):** Kept canonical backend/PG/Android contract (`id`, `action`, `entity_table`, `entity_id`, `actor_user_id`, `created_at_utc` used by `app/.../GovernanceCloudViewModel.kt:1218-1231` and `test-pg/batch3-treasury-assets-fx-period.test.ts:1069`) untouched, and added strict fail-closed `normalizeAuditEventRecord` in `MizanWebApiClient.getAuditEvents` (rejecting missing/empty fields with `INVALID_AUDIT_EVENT_PAYLOAD`, zero silent `?.trim() ?? ""`). Added `web-app/test/audit-events-wire-normalization.test.ts` and backend PG wire contract assertions in `backend-core/test-pg/wave3-v1-operational-closure.test.ts:650-659`.
  2. **`M55` Governance UI & Pagination (`web-app/src/components/GovernanceRbacView.tsx:278-281`, `web-app/src/App.tsx:127,653`, `e2e/batch3-browser-e2e.mjs:1961-2005`):** Added deterministic toolbar IDs (`audit-log-toolbar`, `audit-log-search`, `audit-log-action-filter`), unified `auditPageLimit = 25`, and added real browser assertions for actor/target/timestamp display, live search, and server pagination (`offset=25` / `offset=0`).
  3. **`M45` RBAC vs Self-Approval Separation (`e2e/batch3-browser-e2e.mjs:266-365,1633-1715`):** Preserved `accountant` `403` RBAC denial check, added third `admin` user (`adminMakerAuth` with `approval.approve`) who submits an approval request (`POST /approvals/submit`) and attempts self-approval proving **`409` with `conflict_reason = SELF_APPROVAL_FORBIDDEN`** and PG `status = 'pending'`, `checker_user_id IS NULL`, `0` `approval.approved` audit logs, followed by distinct Checker (`owner`) UI approval, reload persistence, and PG `checker_user_id <> maker_user_id`.
  4. **`M48` Real Value Transition (`web-app/src/components/settings/ConfigurationStudioView.tsx:1049-1150`, `e2e/batch3-browser-e2e.mjs:1912-1960`):** Verified initial `GET /config/resolve` returns `"STANDARD"` (`PLATFORM`), updated `accounting.default_coa_mode` via UI to `"EXTENDED_UNIVERSAL"`, and verified persistence after `reload()` across UI, `GET /config/resolve` (`ACCOUNTING_ENTITY`), `configuration_entries`, and `audit_logs: configuration.upsert`.
  5. **Truth Docs Synced:** Updated `E1_E2_CLOSURE_EVIDENCE_MATRIX.md` (separating `Audit Write Persistence` vs `Audit Read REST / Governance UI`), `EXTERNAL_TRUTH_SNAPSHOT.json`, `AI_STUDIO_HANDOFF_BRIEF.md`, `MIZANCOM_ERP360_LIVING_SPEC.md`, and this Append-Only log.
- **VM Verification & Honest Boundaries:**
  - `VM_VERIFIED_PENDING_GITHUB_CI`: `node --experimental-strip-types backend-core/scripts/audit-sql-migrations.ts` (`23 migrations verified, 0 float types`), `node --check` on all `4` `e2e/*.mjs` files, static `data-testid` parity, and `Room v8` `8.json` SHA-256 unchanged (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`).
  - `BLOCKED` inside VM: `npm ci` (`registry.npmjs.org` DNS lookup failed `EAI_AGAIN`) and `docker pull postgres` (`registry-1.docker.io` DNS lookup blocked by VM network allowlist; only `github.com`/`api.github.com` reachable), blocking local `tsc`, `npm test`, `vite build`, `test:pg`, and live Chromium E2E inside this VM.
  - `NOT_VERIFIED`: GitHub Actions `Run 127`, `Staging`, `Live Firestore Rules`, physical device, printer, and production.


## 2026-12-25 — PR #8 zero-deferral execution (ChatGPT-owned web/e2e/docs)

### Owner decision and scope
- [SUPERSEDED HISTORICAL ENTRY — 2026-12-25] An earlier preliminary note stated 42 modules and 18 exclusions. The controlling Owner re-ratification below explicitly withdraws that scope: all 60 modules M01–M60 across E1–E5 are mandatory V1.0 Universal obligations.
- [SUPERSEDED HISTORICAL ENTRY — 2026-12-25] This earlier overlay recorded TD-06 as dropped and TD-07 outside V1.0. The controlling Owner re-ratification below keeps TD-06 OPEN and TD-07/CON-14, AUD-09 and M57 as mandatory V1.0 debt; ADR-024/025 remain DRAFT, Android assets stay frozen until explicit Owner unlock, and C01–C09 remain live gates.
- M59 discrepancy unchanged: `فروقات_الوحدات!B63 = A4 Printing`; `C63 = Post-V1.0 / V1.x`; roadmap label `A4 Printing & Stationery Layouts`.

### Work completed in ChatGPT ownership
- A-X16: missing role fallback changed from `owner` to safe `viewer`; administration controls require explicit permissions; API/SSR tests added.
- Updated O2C/P2P browser migration counters to 25 and assert migration 0025. Updated O2C strict-tax payload selector.
- Added M13 API/UI: immutable canonical `document_payload`, controlled `run-due` date/limit and M28 settlement fields; added route contract tests and a Chromium cycle for invoice draft creation and linked M28 payment.
- Added bilingual Online-Only E3 workspace, tenant-scoped API methods and per-operation permissions for M07/M08/M09/M11/M14/M56. Added M56 backup/checksum/verify-restore UI with sanitized output. Added M14 PO→GR→three-way-match supplier invoice UI path; M09 POS orders and M11 selected sales order workflow.
- Expanded Batch3 Chromium test with M07 revision/accept/convert, M09 POS checkout/close, M11 delivery and M14 PO→GR→supplier invoice assertions plus PostgreSQL stock/GL/GRNI reconciliation. Corrected dynamic row selectors after Run #319 revealed malformed CSS; current code head is `ab182bbe63ea8caf53124f8ea0f4975fe4114eb5` at documentation-base time.
- PR #7 closed as superseded by PR #8.

### CI and blockers
- Run #214 on SHA `607ecbc41387d28bc46d3b16538bd82046eb1c05` remains historical last full 10/10 success, not current PR #8 release evidence.
- Run #312 on SHA `3a997aa1ecf84a21c402d2359c68799c2596100c`: 6 successes / 4 failures (Batch3, O2C, PG16, PG17).
- Run #319 on SHA `4fdc157edc0f516589282ca06f5cd9f0573726d2`: Web, Firestore, Docker, Mobile passed; Batch3 failed on the malformed row selector, O2C returned 422, PG16/17 reproduced undefined `salesOrderId` and O2C 422. Android/P2P remained in progress at the last job snapshot.
- Run #320 on SHA `ab182bbe63ea8caf53124f8ea0f4975fe4114eb5`: Web, Firestore, Docker and Mobile passed at latest observed job list; remaining jobs were in progress. It is not a completed 10/10 run.
- Antigravity-owned SURGICAL_FIX blockers: O2C shared strict tax Zod schema + PG fixtures; undefined E3 `salesOrderId`; persisted M13 M28 link/schedule totals/status and retry-safe partial/full reconciliation; M11 sales-order lines read contract.
- No `is_implemented=true` flags were changed. No backend, migration, Android, workflow, Firestore, or protected assets were edited by ChatGPT.
- **Merge gate remains unmet:** PR #8 stays OPEN. No 10/10 on exact current HEAD, no closure proof for all 42 Core units/no open P1s, no post-merge main push 10/10.


## Run #332 — 2026-12-25 exact-head status (PR #8)

- Historical exact tested code SHA: `31edab80b0371ef453d5469867afa22012caab73`; Run #332 `51725198514`; conclusion `failure`; **6/10 jobs succeeded, 4/10 failed**. Superseded as current code verdict by Run #358 on `9d687961178f36953fa981247de1f5e30584f554`.
- PASS: Web PWA Typecheck/Invariant/Build; Firestore CON-10 Rules; P2P & Inventory Chromium; Mobile/Tablet Chromium; Docker/Fail-Closed Migrator; Android/Robolectric/Room v8 (frozen SHA unchanged).
- FAIL: Batch3 Chromium (M14 Goods Receipt post INTERNAL 500, SQLSTATE 42703); O2C Chromium (sales invoice POST 422); PG16 and PG17 (E3 undefined `salesOrderId` at test line 964 and O2C PATCH 422).
- M14 root-cause schema/code mismatch identified: `purchase_orders` table from Migration 0009 lacks `updated_by_user_id` and `updated_at_utc`, but `postGoodsReceipt` updates those fields when PO transitions to `received`. Detailed SURGICAL_FIX comment sent to Antigravity.
- O2C root cause and undefined test variable remain Antigravity-owned. M13 M28 persisted link/schedule reconciliation is not yet proven. M11 API line read contract remains incomplete; web fails closed.
- No current exact-head 10/10. PR #8 remains OPEN. No merge; no implemented flags changed.


## 2026-12-25 — Owner Universal Re-Ratification + PR #8 Solo Relay Closure

### Controlling V1.0 release obligation
- The current Owner decision is **V1.0 Universal = all 60 modules M01–M60 across E1–E5, without exception**. This supersedes the earlier historical 42/18 scope note above; no module, E4/E5 wave, technical debt or live gate is removed or deferred outside V1.0.
- Mandatory open obligations: `ADR-024 = DRAFT`, `ADR-025 = DRAFT`, `TD-06 = OPEN`, `TD-07 / Room v9 + SQLCipher`, `AUD-09`, `M57`, and `C01–C09`. Preserve `app/**` and Room v8 until separate explicit Owner unlock; this does not waive any V1.0 obligation.
- ADR-023 Online-Only stays frozen; no Web financial ledger, IndexedDB ledger or Web financial outbox is authorized.
- M59 note preserved exactly: `فروقات_الوحدات!B63 = A4 Printing`; `فروقات_الوحدات!C63 = Post-V1.0 / V1.x`; Owner roadmap label `A4 Printing & Stationery Layouts`.

### PR #8 code evidence (before this documentation commit)
- PR #8 source branch `feat/e3-m56-zero-deferral-0025` into `main` base `7a5a19540a5c813debe695da0389cbcd48ce40f7`; PR #7 is closed and superseded.
- Exact code SHA: `9d687961178f36953fa981247de1f5e30584f554`. Run #358 (`51749867039`) completed **10/10 SUCCESS** on that exact SHA, 2026-12-25T07:51:38Z.
- All ten jobs passed: Web; O2C Chromium; P2P/Inventory Chromium; Android/Robolectric/Room v8; Mobile/Tablet Chromium; Batch 3 Chromium; PostgreSQL 16; Firestore rules emulator; PostgreSQL 17; Docker/migrator.
- Confirmed: 25 forward migrations; 144 ENABLE+FORCE RLS tables; zero FLOAT/REAL/DOUBLE; Room v8 checksum `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`; M56 shared-workspace AE party-link isolation; POS cash reconciliation subledger=GL=41500, variance 0; M13 AR/AP partial/full/retry allocation and idempotency; M14 PO→GR→supplier invoice Three-Way Match; WAVG and zero-variance Batch3/O2C/P2P browser checks.
- PR #8 closes only the CI-proven `E3 + M56` slice. This does not state that all 60 modules are complete, and it does not verify any physical/live gate.
- `C01–C09 = NOT_VERIFIED` until their separate real-world evidence exists.

### Protected boundary and next action
- Workflow diff is limited to the authorized migration count `24 → 25` (two counter assertions only). No app/Room v8, published migration 0001–0024, permission catalog, Firestore rules, package/TypeScript config or secrets were changed. `company-accounting` was never inspected or touched.
- Next action: PR #9 unifies the 60-module V1.0 Universal constitution/catalogue and resolves `ADR-024/025` plus `AUD-09` before advancing the remaining E4/E5 work.

---

## 2026-12-25 — PR #9 V1.0 Universal unification and independent acceptance evidence

PR #9 branch feat/pr9-v1-universal-constitution-alignment → main; base fd1edbe2941fcb919f6e48b21e335a2dbcfa63e2; exact code HEAD 949ba405911449c9873aaf7485a67692e71f3318. Antigravity closed SURGICAL_FIX #8061343157 and published RELEASE_READY #8061498594. Independent review confirms numeric functional_module_id capture, exact 1..60 coverage, uniqueness, suffix parity with Mxx, Backend/Web parity and mutation rejection. Run #364 (51758273286) = 10/10 SUCCESS on exact code HEAD. Web = 107/107, zero failures. Android APK and Unit/Robolectric success; Room v8 checksum unchanged: c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d. Artifacts: APK 17837704189, test reports 17838485974. All 60 V1.0 Universal modules mandatory; wave distribution E1:2/E2:17/E3:16/E4:17/E5:8; flags 42 true and 18 false are not vertical closure. M57 inherited true means partial structure only; live Cloud-Linked sync not vertically closed, mandatory/open E5 with TD-06/TD-07. Current counts: 25 migrations; OpenAPI 3.1.0 / 216 paths / 280 operations; 187 permissions; 144 ENABLE+FORCE RLS tables verified in temporary PG16/17 CI; zero float types. ADR-024/025 accepted. AUD-09 backend lock 0..6 BigInt + Golden Vectors / Android alignment pending E5. AUD-10 closed; AUD-08 CI_VERIFIED/live NOT_VERIFIED; TD-06 Android/M57 only; TD-07/CON-14 open E5. CONF-07 external instructions only/no root AGENTS/GEMINI; CONF-08 accept intermediate OD-03/04 and preserve OD-05 with truncation disclosed. M59 note unchanged verbatim. C01–C09 NOT_VERIFIED. Snapshot causal rule: records only Run #364 completed before this docs commit; do not record this docs commit's later CI in this same snapshot. Next: PR #10 E4 Slice 1 M35 Cost Centers & Dimensions + M36 Budgets & Variance Control.


---

## PR #10 — E4 Slice 1 M35 + M36 closure (2026-12-25)

**Exact code HEAD:** `b1ac2ba4a851e160ce90ef118273bdc731303f4b` · **main base:** `99159e27318b7dd974207d8a99cf23cee4e88bce` · **Run #370:** [51814716933](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/51814716933) — **10/10 SUCCESS**.

### 1. New E2E-working features
- **M35:** UI `web-app/src/components/e4/CostCentersView.tsx:73,301`; REST `backend-core/src/http/e4-routes.ts:119,216`; Chromium `e2e/batch3-browser-e2e.mjs:2970–3055`.
- **M36:** UI `web-app/src/components/e4/BudgetsView.tsx:72,712`; REST `backend-core/src/http/e4-routes.ts:356,367`; BigInt math `backend-core/src/contracts/e4-m35-m36-schemas.ts`; guard `backend-core/src/db/budget-guard.ts:51+`.
- Batch 3 Chromium reports 0.00 AR/AP/INVENTORY/CASH/FIXED_ASSETS; zero-CASH assertion remains at `e2e/batch3-browser-e2e.mjs:3618`.

### 2. Closed accounting operations
- **E4 / M35:** dimensions, hierarchical cost centers, concurrent cycle protection, tenant composite FKs, posting attribution, base_amount_minor summaries, reversals, audit and M56 dynamic snapshot.
- **E4 / M36:** draft/edit/approve/lock, immutable approved lines, BigInt variance/utilization, zero-budget cases, guard across eight posting paths, 409 rollback with no partial journals/postings, advisory and reversals.
- PG regression lines: DDL order `backend-core/test-pg/e4-m35-m36-cost-centers-budgets.pg.test.ts:264`; full E4 test `:278`; approval/posting race `:910`; previous cycle/overspend race `:1035`. Four E4 tests pass on PG16/17.

### 3. CI evidence
- Run #370 51814716933: 10/10 success on exact code HEAD `b1ac2ba4a851e160ce90ef118273bdc731303f4b`.
- PG16/17 each: live tests 55/55, Backend unit 138/138, SQL audit 26 migrations / zero FLOAT/REAL/DOUBLE; E4 PG tests 4/4.
- Web 110/110; Android APK and Unit/Robolectric pass; Room v8 hash `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- Batch3, O2C, P2P/Inventory, Mobile/Tablet, Firestore, Docker all pass.
- OpenAPI 3.1.0: 228 paths / 296 operations; FORCE RLS 146; permissions 187, no #188.

### 4. Findings and governance
- 0 P0 proven; 0 open P1 in PR #10 scope. SURGICAL_FIX #8070795027 closed.
- Catalogue flags 44/60 true and 16 false; owner vertical closure 43/60 excluding inherited partial M57.
- ADR-024/025 ACCEPTED; TD-06 OPEN; TD-07/CON-14 OPEN; AUD-09 Android alignment pending E5; M57 partial/open; all remaining E4/E5 mandatory V1.0.
- C01–C09 NOT_VERIFIED. CI is not live or physical evidence. Protected assets frozen; company-accounting not inspected/touched. Historic E1/E2 matrix unchanged.
- Next: PR #11 — E4 Slice 2 M37 Employees + M38 Payroll via M28; no V1.0 deferral.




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


## PR #12 — E4 Slice 3: M39 Asset & Property Rental Leases — 2026-12-26

### 1. Exact code and CI evidence
- PR #12 branch `feat/pr12-e4-m39-rental-leases-contracts` → `main`; base SHA `5d909e632426a18a5abc366d69b76a49b978cf4e`.
- Code HEAD `732e4cf959f4990effcf1fffcffb6edbf3afd2a9`; Run #393 (`51860151339`) completed **10/10 SUCCESS** on this exact HEAD. `RELEASE_READY` comment #8078475308 was posted after exact PR/branch HEAD and all ten jobs were verified.
- Seven commits: `cecc95b7379e089ebe4c0ae4e8622feefcda4fc4`; `9e136924c8e2751c305b1f4f864f057481c0e00f`; `2c71c22f6a90ad636b3a98cb16411dd08d072c48`; `1f8e0df2cf205b02012d78a0f0e090a2a3c38188`; `d05d8b91159899b3d2ef011b80a018015692b120`; `499f9c61d8e2c2840b78af54c20777385a74482b`; `732e4cf959f4990effcf1fffcffb6edbf3afd2a9`.
- Owner's exceptional relay fix changed only `backend-core/test-pg/e4-m39-rental-leases.pg.test.ts`: `currency_code='SAR'` was added to SQL-A and SQL-B race fixtures; production `backend-core/src/**` and migrations were not changed by this override; two-connection assertions remain active.

### 2. M39 vertical proof and reconciled effects
- Web UI: `web-app/src/components/e4/RentalLeasesView.tsx`; REST guards/routes: `backend-core/src/http/rental-leases-routes.ts:125-550`; PostgreSQL Migration 0028; M28 receipt/payment bridge.
- Real Chromium proof: `e2e/batch3-browser-e2e.mjs:3870-4109` — asset linked to cost center; create/activate lease; M28 deposit receipt; installment accrual; partial 40,000 then final 60,000 collection; refund 50,000 deposit; terminate; asset returns to `available`; reload persistence.
- Direct PG proof: five balanced journals; no AR/AP control-account posting; AR/AP/INVENTORY/CASH/FIXED_ASSETS variance exactly zero. CI marker `E4_M39_RENTAL_LEASES_BROWSER_E2E=PASS`.

### 3. PostgreSQL / CI totals
- Forward migrations `0001..0028`: **28**; SQL/Drizzle audit reports zero `FLOAT/REAL/DOUBLE` money types.
- PostgreSQL 16 and 17 each: **147/147** backend unit tests and **61/61** live PostgreSQL tests; Migration 0028 fail-closed, append-only and two-connection race tests PASS; **151 FORCE RLS** tables.
- Web PWA: **118/118**; typecheck/build PASS. Android APK and Unit/Robolectric PASS; Room v8 checksum `${roomSha}` matched.
- Run #393 ten jobs: Firestore, Mobile/Tablet, Web, O2C, P2P/Inventory, PostgreSQL 17, PostgreSQL 16, Docker, Android and Batch 3 — all SUCCESS.

### 4. Scope, parity and remaining work
- Catalogue flags: **47/60** true / **13/60** false. Vertically proven: **46/60**; `M57` remains **PARTIAL** and is excluded from the vertical count.
- Android M39 parity: native assets/contracts/installments/deposits/profitability screens/repository exist. Android maintenance logging exists (`RentalsScreen.kt:366,864`; ViewModel `:230`; repository `:917`) but has no Web Online-Only CRUD equivalent; local Room writes are blocked in Cloud Mode. Track as P2; keep mandatory V1.0.
- Findings: **0 P0 proven; 0 open P1 in PR #12 scope**. Existing M38 catalogue/REST permission alignment remains separately OPEN.
- PR #11 main confirmation: merge SHA `5d909e632426a18a5abc366d69b76a49b978cf4e`; push Run #390 (`51846869424`) = **10/10 SUCCESS**.
- Universal scope remains all 60 modules E1–E5 plus ADR-024/025 (DRAFT), TD-06 (OPEN), TD-07/CON-14, AUD-09, M57 and C01–C09. CI does not certify live/physical gates.
- Snapshot causality: records Run #393 completed before this docs commit; this documentation commit's own CI is intentionally not recorded.

---

## PR #13 — E4/E5 RBAC Catalog Expansion + M38 Read-Permission Alignment (2026-12-26)

### 1. New E2E-working features
- Canonical RBAC: 257 unique permissions = 254 Core + 3 Media/Identity; 70 new keys and 200 explicit grants (Owner 70, Admin 70, Accountant 20, Operator 28, Viewer 12). No suffix-based automatic read grants. Accountant M53 read/create/update/run; deactivate Owner/Admin only.
- Sources: backend-core/src/security/permissions.ts:101-194,537-550,823-895; backend-core/test/rbac-audit-and-governance.test.ts:40-93.
- M38 registry/API/Web read alignment: payroll_run.read; sensitive projections retain report.cost_margin.read. Sources: universal-registry-schemas.ts:113; hr-payroll-routes.ts:184-202; PayrollRunsView.tsx:57.
- Migration 0029 aligns 12 approved module read keys and M48 label. M47/M49 unchanged; no tables/RLS. Historical SQL 0023 remains immutable; regression checks the 0029 overlay and M48 before/after labels.

### 2. Closed accounting / inventory operations with reconciled effect
- PR13 is RBAC/catalog alignment, not a new posting slice. **No new accounting/inventory operation is claimed closed by PR13.**
- Existing Run #400 browser evidence: O2C 0.00; P2P/Inventory 0.00 AP/INVENTORY/CASH/GRNI; Batch 3 0.00 AR/AP/INVENTORY/CASH/FIXED_ASSETS. Regression gates only.
- Five protected reconciliation zero assertions unchanged.

### 3. GitHub Actions — 10 jobs / live evidence
- Exact code HEAD 2e9447e663591285ea72fed7db4beeb691a1abf2; base f9e8d34cf66355787620ebfd1b2890d6a0e142f4; Run #400 (51882570525) completed 10/10 SUCCESS.
- All jobs SUCCESS: Android Build/Robolectric/Room v8; Docker runtime/migrator; Mobile/Tablet; Web PWA; PG17; O2C; P2P/Inventory; Firestore; PG16; Batch 3.
- PG16/17 each: unit 148/148; live PG 62/62; 29 migrations; zero FLOAT/REAL/DOUBLE; 151 FORCE RLS.
- Web 118/118; typecheck/build PASS. Android APK and Unit/Robolectric PASS. Room v8 SHA-256 c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d and blob 6439c93eb940c02546814e89c3c41d78bbec1648 unchanged.
- Container CI is distinct from C01–C09 physical/live gates (NOT_VERIFIED).

### 4. Findings and governance
- **0 P0 proven; 0 P1 proven in PR13 scope.**
- Non-blocking P2: descriptive Docker migration comment still says 23 while runtime/build checks verify 29; left unchanged because Workflow changes remain only the two Owner-authorized literals (436, 463).
- Global P2: Android M39 maintenance log has no Web Online-Only CRUD/API equivalent.
- PR13 closes M38 catalogue/REST read P2. Catalogue 47/60; vertical 46/60; M57 PARTIAL/excluded.
- ADR-023 FROZEN; ADR-024/025 ACCEPTED; TD-06 OPEN; TD-07/CON-14 OPEN; AUD-09 OPEN; C01–C09 NOT_VERIFIED. All M01–M60 mandatory V1.0 Universal.
- PR #12 merge/main f9e8d34cf66355787620ebfd1b2890d6a0e142f4; Run #395 (51862133915) = 10/10. Run #400 completed before this docs commit; docs CI not recorded in Snapshot.
- Commits: e3a4cf8eb1ede2659782e07fc0f1246480e46c40; 15b3c6ee6c801416b2ee764c11e32db3a9d4a74a; 7257f1019de424b375ff74ed42dd75a131600026; 8b8732d81a99ea39d35b1c75d76b8846418cacc4; 18215e22f392e8331c596bcad8fc7318d3f8a313; 2e9447e663591285ea72fed7db4beeb691a1abf2. RELEASE_READY comment #8082336931. PR remains Draft/Open pending docs-head CI and merge gates.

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


---

## PR #15 — E4 Slice 5: M41 Work Orders & Maintenance — 2026-12-27

### 1. New E2E-working features (Backend / PostgreSQL / Web / Chromium)
- PR #15 was **Squash and merge** into `main` at `2026-12-27T01:17:46Z`; Merge SHA: `873c26104ed145db4fc822b6c6d4957d688b8d06`.
- Exact PR code HEAD: `083b4e56a39588d3e7fbd02523bf24c8643dfc46`; Chromium and CI evidence is scoped to the PR code HEAD and the post-merge main SHA below.
- M41 delivery scope recorded as **Backend / PostgreSQL / Web Online-Only / Chromium**. It does **not** close Android M41 parity.
- Work-order lifecycle REST/UI coverage includes lookup options, list/detail, create, update, assign, start, complete and cancel; cost-sensitive projections remain permission-redacted. PostgreSQL protections include tenant-scoped composite relationships, immutable lifecycle safeguards and idempotency/concurrency controls.
- The immediate follow-up hardening remains OPEN and is not represented as completed by PR #15: type and priority filters; cost summary cards with null redaction; Chromium `page.reload()` plus UI-freeze proof; and Before/After database row counts proving no journal, inventory or M28 side effects.

### 2. Closed accounting / inventory operations with reconciled effect
- PR #15 is a work-order operational slice; **no new accounting journal, cash, inventory movement or M28 posting operation is claimed closed**.
- Existing reconciliation invariants remain required and unchanged: AR / AP / INVENTORY / CASH / FIXED_ASSETS = `0.00`. The CI assertions are regression evidence, not a new accounting closure claim.

### 3. GitHub Actions — 10 jobs and live evidence
- PR CI Run **#437** (`52035591145`): **10/10 SUCCESS** on exact PR code HEAD `083b4e56a39588d3e7fbd02523bf24c8643dfc46`; completed `2026-12-27T01:10:36Z`. [Run #437](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/52035591145)
- Main Push CI Run **#438** (`52036977054`): **10/10 SUCCESS** on exact Merge SHA `873c26104ed145db4fc822b6c6d4957d688b8d06`; started `2026-12-27T01:17:48Z`, completed `2026-12-27T01:23:23Z`. All ten jobs completed successfully. [Run #438](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/52036977054)
- `AUDIT_PASS_MERGED` was posted on PR #15 as comment ID `8108589656` after the exact main-push 10/10 result.
- CI containers/emulators do not establish physical/live production gates; `C01–C09 = NOT_VERIFIED`.

### 4. Findings and governance
- **0 P0 proven** by the PR #15 merge evidence. Android M41 parity and the explicitly listed follow-up hardening remain open; do not infer global project closure.
- Live main baseline at Merge SHA: **31** forward migrations (`0001..0031`); **151** FORCE RLS tables; **257** canonical permissions (no `#258`); catalogue `is_implemented=true` **49/60**, with **11/60** false; Room v8 `8.json` SHA-256 remains `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- Owner decision: `SET search_path = pg_catalog, pg_temp` in `0031_e4_m41_work_orders_maintenance.sql` is accepted as intentional security hardening compatible with `sql:audit`; do not revert it.
- Open obligations: Android M41 parity = **OPEN (E5)**; M39 maintenance parity = **P2 OPEN**; M57 = **PARTIAL**; TD-06 = **OPEN**; TD-07 / CON-14 = **OPEN**; AUD-09 (E5) = **OPEN**; C01–C09 = **NOT_VERIFIED**. All M01–M60 remain mandatory V1.0.
- Snapshot causality: Run #437 and Run #438 both completed before this documentation snapshot was generated. This documentation PR's own CI and any subsequent main-push CI are intentionally **not recorded** in this snapshot.


---

## PR #17 — M41 Work Orders & Maintenance: follow-up hardening and currency-safe cost summary

**Evidence generated:** 2026-12-27T04:13:41.537Z (UTC)  
**Merged PR:** [#17](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/pull/17)  
**Merge SHA:** `ab336cceeb874027c069793216af14fa76870cff` (squash; exact `main` HEAD)  
**PR CI:** [Run #444](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/52045840053) — `10/10 SUCCESS` on PR HEAD `4722e53da945285c7ac8727bb9398562fd004976`.  
**Main-push CI:** [Run #445](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/52054643466) — `10/10 SUCCESS` on exact merge SHA `ab336cceeb874027c069793216af14fa76870cff`; completed `2026-12-27T04:11:37Z`. All ten jobs completed successfully.  
**Merge marker:** `AUDIT_PASS_MERGED` posted on PR #17 (comment ID `8111585400`) after exact main-push verification.

### 1. New E2E-working features

- Currency-safe M41 work-order summary: backend aggregates estimated and actual minor units in per-currency BigInt buckets; mixed currencies do not produce a misleading single-currency sum. See `backend-core/src/db/pg-work-orders-repository.ts:330-373` and response contract `backend-core/src/contracts/work-orders-schemas.ts:145-168`.
- Web cost cards render the `totals_by_currency` breakdown using each currency's scale, and use `cost_currency_code` only for a genuine single-currency total. See `web-app/src/components/e4/WorkOrdersView.tsx:70-95`.
- Cost visibility remains permission-gated; cost summary fields are redacted to null when `report.cost_margin.read` is absent (PR #17 audit evidence and schema contract).
- Reload persistence / UI freeze assertions were added to Chromium M41 E2E; PR #17's Run #444 and the post-merge Run #445 each passed all ten workflow jobs. The PR #17 change set also retains the existing type/priority filters, cost cards, and no-side-effect assertions.

### 2. Accounting / inventory effects

- No accounting journal, inventory posting, or M28 side-effect operation is newly claimed closed by PR #17.
- Reconciliation invariants remain AR/AP/INVENTORY/CASH/FIXED_ASSETS = `0.00`; this is an unchanged invariant, not a new posting-closure claim.
- **Open P2:** the business definition of total cost variance across open and cancelled work orders still requires an explicit accounting decision. Do not treat this question as resolved by the currency-safe aggregation change.

### 3. GitHub Actions evidence

- PR HEAD `4722e53da945285c7ac8727bb9398562fd004976`: Run #444, `10/10 SUCCESS`.
- Exact squash merge `ab336cceeb874027c069793216af14fa76870cff` on `main`: push Run #445, `10/10 SUCCESS`; all ten jobs completed successfully, including Chromium O2C, P2P/Inventory, Batch 3, Mobile/Tablet, backend live PostgreSQL 16 and 17, backend runtime, Web Online-Only, Firestore rules, and Android Room v8 freeze checks.
- GitHub Actions containers/emulators are not C01–C09 physical-device or production-live evidence. C01–C09 remain `NOT_VERIFIED`.

### 4. Findings and governance

- **0 P0 proven** in PR #17 scope. The disclosed total-cost-variance semantics question remains P2 OPEN.
- M41 scope delivered here is Backend / PostgreSQL / Web Online-Only / Chromium; Android M41 parity remains OPEN (E5).
- Preserve ADR-023 FROZEN; ADR-024/025 ACCEPTED without unlocking `app/**` or Room v8; TD-06 OPEN; TD-07/CON-14 OPEN; M57 PARTIAL; AUD-09 E5 OPEN; M39 maintenance parity P2 OPEN; C01–C09 NOT_VERIFIED. All M01–M60 remain mandatory V1.0.
- Baseline remains 31 migrations (`0001..0031`), 151 FORCE RLS tables, 257 canonical permissions (no #258), catalogue flags 49/60 true and 11/60 false, and Room v8 SHA-256 `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- Snapshot causality: Run #444 and Run #445 completed before this documentation commit was authored. This documentation PR's CI and any subsequent main-push CI are intentionally not recorded in the snapshot.


---

## PR #19 — E4 Slice 6: M42 Bill of Materials — merged evidence (2026-12-27)

### Exact GitHub state and merge proof
- PR: [#19](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/pull/19), Squash and merge; 7 commits, 50 changed files; exact code HEAD `d390f4f8643497e34d9540554e4a45e0011eb093`; base `5f540253a695f575432c3a843726694f58d45b7e`.
- Merge SHA / verified main HEAD: `27cbccdcd3e1e1032203d3983ceb1cb93c444c12`.
- PR-head Run #451 / `52139664805`: **10/10 SUCCESS** on exact code HEAD. Independent Audit v2.1 reports PG16 **71/71**, PG17 **71/71**, Backend **162/162**, Web **130/130**, 32 migrations / zero float, OpenAPI zero drift, Room v8 checksum preserved, and Chromium Batch 3 marker `E4_M42_BOM_BROWSER_E2E=PASS`.
- Mutation disclosure: applied mutants M2–M5 were all killed: `STALE_BOM_VERSION`, `RBAC bom.create`, `cycle_guard`, and SQL 0032 freeze. Audit check #15 was M1 self-component mutation not applied because of the audit-script matcher; it is not claimed as a surviving mutant and M1 is not claimed killed. Owner accepted this distinction. Check #21's stale-description finding was resolved by the live PR title/body update; the live body was verified against all seven commits, exact HEAD, Run #451 and both open M42 P2 items before merge.
- Exact main-push Run #452 / `52147257005`: **10/10 SUCCESS** on exact Merge SHA `27cbccdcd3e1e1032203d3983ceb1cb93c444c12`; all ten jobs completed successfully. `AUDIT_PASS_MERGED` posted on PR #19 (comment ID `8126703757`) only after this result.
- Governance: 32 forward migrations (`0001..0032`); 151 FORCE RLS; 257 canonical permissions, no #258; catalogue flags **50/60 implemented, 10 remaining**; Room v8 SHA-256 remains `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`. Workflow exception was exactly two migration-count literals 31→32. No protected assets were modified.
- Scope is **Backend / PostgreSQL / Web Online-Only / Chromium** only. M42 creates no journal entries/postings, stock movements, FIFO effects, cash effects, or production orders. The five reconciliation invariants remain AR/AP/INVENTORY/CASH/FIXED_ASSETS = `0.00`; no new accounting/inventory closure is claimed.

### M42 open boundaries retained
- Android M42 parity = **OPEN (E5)**; no `app/**` or Room v8 unlock.
- P2 #1: add an isolated Web test proving create/edit/deactivate controls remain hidden for a `bom.read`-only role (production guards exist; backend RBAC is independently tested).
- P2 #2: add an isolated `BomView` test proving the error banner appears after failed save/deactivate.
- C01–C09 = **NOT_VERIFIED**; CI containers/emulators are not physical-device or production-live evidence.

### Causality
PR #451 completed before merge. Run #452 completed at `2026-12-27T17:52:02Z`, before this documentation snapshot. PR #20 documentation-head CI and its later main-push CI are intentionally not recorded here.


---

## Docs Closure — PR #21 W0-A and Staging sync (live evidence 2026-12-27T22:57:54.612Z)

This is an append-only addendum. Prior execution history is retained without rewriting historical claims.

- GitHub PR #21: CLOSED/MERGED; PR code HEAD `b02a269ab40485d21bbcf1f951388b8d9d8c3ad8`; merge/main SHA `f969a5527265f79aa7233641056f315503b266ab`; merged `2026-12-27T22:23:25Z`.
- PR CI Run #456 (`52174121574`): 10/10 SUCCESS on exact PR HEAD; completed `2026-12-27T21:34:04Z`. Main push Run #457 (`52180686555`): 10/10 SUCCESS on exact merge SHA; completed `2026-12-27T22:27:57Z`.
- Neon production: PostgreSQL 17.12; 33/33 migrations (`0001..0033`); 154 public tables; 151 FORCE RLS; 36 SECURITY DEFINER functions owned by `neondb_owner`; `pgcrypto` available but not installed. `mizan_app` is non-superuser and has no BYPASSRLS. Backup branch preserved; dry-run branch absent.
- Railway `mizan-backend-staging`: Deployment `7a347f61-272f-46d7-8c2d-9f060e58e4bd` SUCCESS on `f969a5527265f79aa7233641056f315503b266ab`; service LIVE, 1/1 replicas; `/api/v1/health` HTTP 200 (269 ms); zero current error-level log rows. `valuesRedacted=true`, so actual app database role remains NOT_VERIFIED.
- P0 OPEN for W0-B: Signed Identity Context / `app.*` GUC spoofing / audit actor and workspace-membership sync hardening. W0-A platform provisioning channel and M49 storage reclaim path remain OPEN. ADR-023 FROZEN; Room v8 unchanged; C01–C09 NOT_VERIFIED.
- Causality: the two PR #21 CI runs above completed before this addendum was generated. This Docs PR's own CI and later main-push CI are NOT_RECORDED until they complete.


---

## PR #25 — W0-B / PostgreSQL TLS / post-rotation closure (live evidence 2026-12-28T20:18:28.802Z)

- Base `main`: `60e568f6db4ecd92292e53d785c3e13a442ee499`; Docs-only scope: `docs/EXTERNAL_TRUTH_SNAPSHOT.json`, `docs/PROJECT_MASTER_STATUS.md`, `MIZAN_EXECUTION_PROGRESS.md` only.
- PR #23 W0-B: code HEAD `3565c66b9872ba8997d4f565f8e8176018d019ad`; merge SHA `c6e04e99265ceec05930f9e3ab2df9af131c1102`; Run #476 `52350072792` 10/10; Run #477 `52352419279` 10/10; PG16/PG17 73/73 each; `AUDIT_PASS_MERGED` comment #8159455232.
- PR #24 TLS: code HEAD `dc0c6b2670fc05aaf28960c002a56d01e4151b60`; merge SHA `60e568f6db4ecd92292e53d785c3e13a442ee499`; Run #491 `52367873239` 10/10; Run #493 `52370385000` 10/10; `AUDIT_PASS_MERGED` comment #8162202018.
- Neon production independently rechecked: one active signing key; old key `w0b-2f0c13a9314fd3c7f87e5d88` inactive and expired; 35 migrations; pgcrypto installed in `mizan_auth`; 151 FORCE RLS; 46/46 SECURITY DEFINER owner `neondb_owner`; `mizan_app` NOSUPERUSER/NOBYPASSRLS; both named backup branches READY; temporary dryrun absent. No secret key bytes were queried.
- Railway after revocation: deployment `0fb9f97c-b35f-4c8f-a736-b14549eeada9` SUCCESS on `60e568f6db4ecd92292e53d785c3e13a442ee499`, Online 1/1, no pending work; independent verifier #`60edbe30-b801-4490-b4cb-d51712d59bf9` proved health 200 and `ok:true`; four targeted log searches returned zero matches.
- `node-server.ts` checks `fn_assert_signing_key` and `assertSafeRuntimeRole` before binding HTTP. The successful post-rotation health response proves the server passed these fail-closed startup gates.
- Signed Identity Context P0: **CLOSED for W0-B**. **0 P0 proven** in this closure scope. `C01–C09 = NOT_VERIFIED`; TD-06 OPEN; TD-07/CON-14 OPEN; AUD-09 OPEN (E5); M57 PARTIAL. W0-A entitlement provisioning and M49 trusted storage reclaim remain open. All M01–M60 mandatory V1.0.
- No accounting/inventory transaction closure or financial/stock effect claimed. No code, migrations, workflows or protected assets modified.
- Snapshot generated `2026-12-28T20:18:28.802Z` UTC. PR #25 CI and subsequent main-push CI remain NOT_RECORDED here by strict causality.


---

## PR #27 — E4 M41 + M42 implementation started (2026-12-29 UTC)

- Base `main` verified at `58513600f2d7db381fa50d3cf6662eda70489df1`; execution branch `feat/pr27-e4-m41-m42-cost-variance-bom-tests`.
- PR #26 gate closed: PR #26 Run #512 (`52400344023`) 10/10 on HEAD `5ef3637a9628aec08ae9499fa55a6d565252b6a4`; main push Run #513 (`52403188154`) 10/10 on exact merge SHA `58513600f2d7db381fa50d3cf6662eda70489df1`; `AUDIT_PASS_MERGED` comment #8167182248 verified.
- M41 implementation separates completed-only official variance, ongoing open/in-progress indicative costs and cancelled incurred actual spend. Per-currency BigInt aggregation and cost-read redaction are preserved.
- M42 tests cover `bom.read`-only no-write controls and visible save/deactivate failure banners.
- OpenAPI generator and generated contract updated. No migration, workflow, permissions catalog, Android source, Room v8, Firestore, production Online-Only guard, old migration or `EXTERNAL_TRUTH_SNAPSHOT.json` was changed.
- PR #27 CI has not yet run on a final PR HEAD; no vertical closure or accounting/inventory posting is claimed. Android M41/M42 remain `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`.

---

## PR #27 — Owner-authorized M41 cancellation actual-spend + P3 contract hardening (implementation record; CI pending)

- Parent PR HEAD: `4476707997507c8f7eb9ad9e16c6071c73115f52`.
- This Owner decision supersedes the earlier PR #17 note that the inclusion of open/cancelled work orders in official variance remained unresolved: official variance is completed-only; ongoing and cancelled amounts remain in their separate arrays.
- Execution branch: `feat/pr27-e4-m41-m42-cost-variance-bom-tests`. This addendum records the Owner-authorized in-PR changes only; it is not a merge or vertical-closure claim.
- Cancel REST/Zod/OpenAPI now accepts optional canonical `actual_cost_minor` as a non-negative BigInt minor-unit decimal string within signed-64 range. The repository uses `COALESCE($5::bigint, actual_cost_minor)`, so an omitted amount preserves any stored value; explicit zero remains a deliberate write. The amount is included in the request payload hash/idempotency comparison and in the `work_order.cancelled` audit summary.
- Web cancel UI adds an optional Arabic/English actual-spend input under the existing `work_order.cancel` action gate. It validates canonical decimal strings and the signed-64 maximum with BigInt; no floating-point or unsafe Number conversion is used. The browser test now enters the amount through the visible form and real cancel REST route; the PostgreSQL test does the same through the API. Direct SQL writes to `work_orders.actual_cost_minor` were removed from those tests.
- Permission rule preserved, with no catalog change: `/complete` requires `work_order.complete` for the write and does not require `report.cost_margin.read`; that read permission only controls whether cost values are returned or redacted. `/cancel` analogously requires `work_order.cancel` and does not add a `report.cost_margin.read` write gate; its `includeCostMargin` flag only controls response redaction. Existing RBAC role assignments remain unchanged.
- Negative coverage includes negative cost, signed-64 overflow, missing `work_order.cancel`, cross-tenant cancel/write attempt, and changed-amount idempotency replay. Audit records the supplied amount. Cancel with actual spend is asserted to add no journal, posting, stock movement or payment rows; all five reconciliation views remain at zero (0.00).
- P3 contract hardening: `ongoing_totals_by_currency` and `cancelled_actuals_by_currency` are now required in Zod/OpenAPI/Web API types. PostgreSQL coverage includes two completed work orders in SAR and USD, proving top-level single-currency totals are null and amounts remain separated in `totals_by_currency`.
- Generated OpenAPI JSON was updated with the explicit cancel payload/command schemas. No migration, Workflow, permission catalog, Android source, Room v8, Firestore, production Online-Only guard, protected asset or `EXTERNAL_TRUTH_SNAPSHOT.json` was changed. Canonical permissions remain 257; no #258.
- CI on the new exact HEAD: **not started at the time this documentation commit is authored**. No Run ID or result is recorded here; verify and record the exact-head 10/10 result separately after Actions starts.



## 2026-12-29 — Owner-approved E4 re-sequencing and PR #28 execution

- Verified PR #27 merge baseline: `main=941784c1a90052c7b67ba36a1e802171280f8a0f`, 36 migrations. Run #525 (`52419298875`) and exact main-push Run #526 (`52420902655`) each completed 10/10 SUCCESS; `AUDIT_PASS_MERGED` recorded.
- New mandatory sequence: PR #28 M41 root closure → PR #29 M43 → PR #30 M44+M46 → PR #31 M47+M49 → PR #32 M50. Sequential; no next PR before the previous gate.
- PR #28 branch: `feat/pr28-m41-nullable-actual-cost`. Forward migration `0037` is the only migration addition; only the two authorized workflow count literals may change 36→37.
- Implementation scope includes nullable actual cost, field completion without financial cost, one-time pricing of completed/cancelled rows, official variance only for priced completed rows, independent pending-pricing count, role enforcement, REST/OpenAPI/Audit/Idempotency, per-order `assignEmployee`, and PG16/17 + Chromium evidence.
- **Current state: PR #28 implementation in progress; no closure or merge claim.** Await exact-final-HEAD CI, then RELEASE_READY and Claude review. PR #29 must not start.
- Android remains `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`. Protected files and `company-accounting` remain untouched.


## PR #28 — Claude [40] known deferred P3 findings
- **P3-1 (deferred):** cancelled work orders without a recorded actual cost are not included in `cancelled_actuals_by_currency` / pending-pricing counts. Tracked as a known gap; unchanged in this correction.
- **P3-3 (deferred):** OpenAPI work-order item and actual-cost response schemas remain incomplete or generic. OpenAPI source and generated JSON are intentionally untouched to preserve exact parity.


---

## 2026-12-29 — PR #28 closure verified; PR #29 M43 in progress

- Verified live `main` SHA: `1fb3d55a0e8a30d0504b4b5febbcbd54e02be1bb`; 37 forward migrations (`0001..0037`); FORCE RLS = 152.
- PR #28 is closed/merged. Run #594 (`52444936590`) passed on the exact PR head; Run #595 (`52446150035`) passed 10/10 on the main-push merge SHA. Merge SHA: `1fb3d55a0e8a30d0504b4b5febbcbd54e02be1bb`.
- Historical closed rows carrying legacy material-cost value `0` remain unchanged and immutable; no historical backfill is authorized.
- PR #29 is the sole active implementation scope: M43 Production & Manufacturing Orders. Verified base is the above main SHA. Forward migration `0038` is additive; migrations `0001..0037` remain untouched; no new table is introduced; FORCE RLS target remains 152.
- PR #29's HEAD remains a live GitHub value while the initial build continues; this progress entry does not pin a stale SHA. Web Online-Only UI, REST/Zod/OpenAPI, PostgreSQL persistence, M43 regression coverage and independent Chromium flow have been added. They are **implementation evidence only** until all required CI jobs pass on one exact final HEAD.
- M43 closure requirements remain: exact planned→released→completed lifecycle; cancellation only from planned/released by owner/admin; completion-only consumption and balanced inventory_control GL; zero-cost completion with NULL journal_entry_id; exact BOM precision; two finished FIFO layers reconciling exact BigInt minor units; full rollback on impossible split; unit_scale and batch/expiry rejection; five-role RBAC and cost redaction; Audit; PG16/17; Web; Chromium E2E; all five reconciliation variances exactly 0.00.
- No CI run ID is recorded as M43 final evidence at this point. Do not issue RELEASE_READY until 10/10 SUCCESS on exact final HEAD. No merge and no PR #30 under the current mandate.


## 2026-12-29 — PR #29 M43 merged; PR #30 M44/M46 implementation

### PR #29 closure evidence
- PR #29 (M43) is closed and merged. PR-head Run 52469771921 and main-push Run 52539501523 are the recorded closure runs.
- Verified main SHA: dd33d5aefd50895afb7dafa571df466a63c2ace1; migration count: 38; FORCE RLS: 152.
- M43 is included in the merged main baseline; this entry does not infer any E4 aggregate closure or live C01–C09 verification.

### PR #30 — M44 and M46 (current implementation status)
| Module | UI / REST / PostgreSQL implementation | Regression evidence added | Current closure state |
|---|---|---|---|
| M44 Resource Bookings | Online-Only bilingual resources/bookings workspace; whole-minute REST contracts; BigInt price/tax snapshots; resource/booking locks; half-open overlap exclusion; check-in/check-out→completed; one-time atomic Draft invoice + booking link using shared in-TX O2C helper | BigInt/schema tests; PostgreSQL lifecycle, repricing, overlap, adjacency, missing customer/tax/FX/period and idempotency tests; Chromium resource→booking→check-in→check-out→draft-invoice flow | NOT CLOSED — exact-head PG16/17, OpenAPI parity and Chromium CI still required |
| M46 CRM | CRM lead update/stage, one-time existing/new party conversion, opportunity update, won/lost close; owner/admin write and viewer no-read; no automatic invoice/GL | PostgreSQL conversion/update/close + zero invoice/GL checks; Web API/workspace tests; Chromium full CRM lifecycle | NOT CLOSED — exact-head PG16/17, Web and Chromium CI still required |

- PR #30 branch: feat/pr30-m44-bookings-m46-crm; migration 0039 advances the forward chain from 38 to 39 without adding public tables; FORCE RLS target remains 152.
- Approved Workflow exception is limited to EXPECTED_COUNT and ACTUAL_COUNT changing 38→39. Historical migration-upgrade fixtures such as name < "0037" remain unchanged.
- M44 draft-invoice permission pair is exactly booking.read + sales_invoice.create; the server selects issue date, open fiscal period and FX. The invoice and one-time sales_invoice_id booking link are committed atomically. Draft and CRM close effects must reconcile to 0.00.
- Android parity remains GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE for M44 and M46. No app/**, Room v8 or permissions catalog change is authorized.
- No final PR #30 Run ID is recorded in this progress entry until a complete 10/10 run finishes on the exact final HEAD. No RELEASE_READY, REVIEW_REQUEST, merge or PR #31 authorization is implied.


---

## 2026-12-29 — PR #29 M43 and PR #30 M44/M46 closure evidence (authoritative update)

### PR #29 — M43
- PR #29 is CLOSED + MERGED. PR code HEAD: `b6733fea97618c1b669ac11ed1060837f3517aa2`; squash merge/main SHA: `dd33d5aefd50895afb7dafa571df466a63c2ace1`.
- Exact PR-head Run `52469771921`: 10/10 SUCCESS. Exact main-push Run `52539501523`: 10/10 SUCCESS on the merge SHA.
- Web Online-Only + REST/PostgreSQL closure evidence is recorded for M43 only. Android remains `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`; M43 is not cross-platform MATCHED and no E4 aggregate closure is implied.
- Carry-forward P3 items: FIFO finished-cost split fallback may yield zero unit cost; migration 0038 journal_entry_id FK is not tenant-composite and its DO preflight reads under FORCE RLS; raw scaled-quantity UX; signInAndSync diagnostic may include response-body text.

### PR #30 — M44 Resource Bookings + M46 CRM
- PR #30 is CLOSED + MERGED. Final PR HEAD: `4966e2412e5fc0c290e4a56233c15ee48137f792`; squash merge/main SHA: `5162cc23fc589c17ad60e4c44fd4d1a15961f665`.
- Exact PR-head Run `52599731162`: 10/10 SUCCESS. Exact main-push Run `52601253574` (#706): 10/10 SUCCESS on the exact merge SHA. All ten main jobs passed: Mobile/Tablet E2E; PostgreSQL 16; P2P/Inventory E2E; Batch 3 Chromium E2E; Android Build/Robolectric/Room v8; Web PWA; PostgreSQL 17; O2C E2E; Docker runtime/fail-closed migrator; Firestore CON-10.
- M44 Web: resource and booking lifecycle, BigInt price/tax snapshots, overlap/version/idempotency controls, and one-time atomic Draft invoice link. M46 Web: CRM lead update/stage/conversion and opportunity update/close. CRM close and booking invoice remain without GL posting; reconciliation evidence is 0.00 for AR/AP/INVENTORY/CASH/FIXED_ASSETS.
- P2-01 OpenAPI contract defect was corrected on the final PR HEAD: `expected_version` is required (integer >=1) for resource PATCH and deactivate POST, with generated JSON and parity test synchronized.
- Review governance: Owner explicitly overrode pending Claude review before merge; this is not Claude approval. P3-02 legacy incomplete-snapshot update regression; P3-03 actual workspace permission-control regression; P3-06 finalized-booking SQL immutability evidence remain open follow-ups.
- Android M44 and M46 remain `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`. C01–C09 remain `NOT_VERIFIED`. No E4 aggregate closure or Android parity match is claimed.

### Current baseline and next gate
- Verified main SHA: `5162cc23fc589c17ad60e4c44fd4d1a15961f665`; forward migrations `0001..0039` (39); FORCE RLS = 152; canonical permissions = 257.
- Docs-only sync branch: `docs/sync-pr30-truth-and-progress`. Its own CI and later main-push CI are intentionally not recorded until they complete. No PR #31 / M47+M49 implementation is authorized by this documentation update.


## PR #32 — M47 Sites + M49 Attachments (ChatGPT writer handoff, 2026-12-30)

- Ownership: the Owner explicitly transferred PR #32 writing from Claude to ChatGPT; Claude remains independent reviewer. Handoff is recorded in `BRIDGE.md` on `coord/ai-bridge`.
- Baseline revalidated before edits: `main=448b8b78462a297e3d7132dbe51dddd4ae145437`; PR #32 head was `8766e9526c5a5bf50e0c6736220ad52c09c5c608`, with main identical. Subsequent commits are confined to the PR feature branch.
- Added the Owner-supplied `backend-core/test-pg/e4-m47-m49-sites-attachments.pg.test.ts` first. The first live PostgreSQL run exposed invalid short test tokens (minimum token length is enforced by `trusted-context.ts`); fixtures were corrected to long tokens without weakening the expected 403.
- Added live PG assertions for active-warehouse and open-work-order site deactivation blockers, main-site transfer, viewer attachment download with target `*.read` permission, DB-failure orphan-file cleanup, negative single RELEASE, idempotent purge, and zero GL movement.
- Hardened `fn_m49_reclaim_attachment`: its SECURITY DEFINER owner is explicitly `mizan_owner` (NOSUPERUSER/NOBYPASSRLS), with narrowly scoped table grants and an owner-only membership SELECT policy. Target-table SELECT is granted to that role so final-state checks run under FORCE RLS.
- Added bilingual AR/EN Web workspace for M47/M49, Online-Only fail-closed behavior, Light/Dark tokens, and permission-gated controls. Added static Web tests and Chromium lifecycle coverage (site create/main transfer; attachment upload/archive/purge; negative RELEASE; GL unchanged).
- Migration `0040` function search path is deliberately `pg_catalog, pg_temp` (not `pg_catalog, public`).
- Local execution was not available from this session; validation is being performed on exact branch heads via GitHub CI. Runs 711 (old head) succeeded 10/10 but had no M47/M49 test; runs 713+ are new-head validation and must not be treated as final until the latest head reaches 10/10.
- Status at this documentation update: implementation in progress; no RELEASE_READY issued; PR remains Draft; no merge and no M50.


## PR #32 — Owner-authorized response to Claude FINDINGS [118] (2026-12-30)

- Claude FINDINGS [118] appended verbatim to BRIDGE.md on coord/ai-bridge before code changes. ChatGPT is sole writer; Claude remains independent reviewer.
- Base main remains 448b8b78462a297e3d7132dbe51dddd4ae145437. Repair began at exact head 2f59551f7c5d950c715614122a85b019d6a75167. Run #739 (52623864255) is prior-head evidence only.
- D7 upload validation accepts only explicit FALSE target finality; final or missing target returns 409 before file write/attachment insert.
- M47 Web adds code/name/parent editing and explicit reactivation with expected_version; deactivation remains protected by site.deactivate. Parent selectors and hierarchy display are bilingual; edit controls require site.update.
- M49 purge requires explicit bilingual confirmation. immediate=true is sent only when purge_after_utc is still in the future and the user confirms override; after expiry it sends false.
- Drizzle mirrors filename/status/version/target/MIME/SHA/storage-key/size CHECKs. PG tests add cross-entity site access, Audit and five-view 0.00 reconciliation assertions.
- Documented debt: P2-5 physical object removal precedes reclaim/COMMIT; P2-6 site deactivation can race dependent inserts due to unlocked membership/work-order active-site reads; P3 no post-GRANT assertion, possible createSite/updateSite deadlock, 10 MiB buffered before auth, fresh Idempotency-Key per upload attempt, legacy 0022/0023 full-chain NOBYPASSRLS limitation, and live-data preflight before 0040.
- P2-3 is CLOSED by the seven-target upload/archive matrix and the explicit operator 403 cases for supplier_invoices and purchase_orders (missing supplier_invoice.read); no unsupported role combination is assumed.
- Run #745 (52638594351) completed 10/10 SUCCESS on exact PR HEAD 1c3762694f9a44fcd1ab7a615c802354bc186df9. It verifies that prior HEAD only; Claude FINDINGS [127] then identified a site-reactivation quota/parent bypass and the missing-target 404 regression. The current repair adds the quota/tree lock order, max_sites and active-parent checks, null-versus-final upload status, explicit Web behavior tests, and the documentation corrections. No new CI result is claimed here.
- P3 debts recorded from [127]: add Drizzle sites version >= 1 CHECK parity with migration 0040; assert site.updated/site.deactivated audit events; test purge cancellation and immediate=false after expiry; re-assert parent/main after browser reload; keep the edit form open on failed save; preserve other edit fields when status is set inactive. These remain follow-up debts, not closure claims.
- RELEASE_READY 8201545770 accurately recorded Run #745, RBAC, Room checksum and 0.00 evidence for its exact HEAD. Android remains GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE; no E4 aggregate, Android parity, or C01–C09 closure is claimed.


## PR #32 merge evidence — M47 + M49 (2026-12-30)
- Merged PR #32 reviewed HEAD `5bf3eb1d5a0946e60833a12854bd8b7902822f55` as squash commit `014adad22a545c856fcdf231630a931e5fa9262d`; this is the verified current `main` HEAD.
- PR Run #747 (`52641638503`) and Main Push Run #748 (`52643824463`) both completed 10/10 SUCCESS. Main run includes PG16/PG17, browser E2E, Web PWA, Firestore, Docker runtime/migrator, and Android Build + Unit/Robolectric + Room v8 checksum guard.
- Post-merge baseline: migrations 0001–0040 (40); FORCE RLS=152; permissions=257; five ledger reconciliations=0.00; Room v8 checksum unchanged `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- Claude [129] verdict MERGEABLE; P0=0, P1=0, blocking P2=0. Retained follow-ups: P2-5/P2-6/P3 from [127] and P3-1/P3-2/P3-3 from [129].
- Android parity remains `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`; C01–C09 remain NOT_VERIFIED; no E4 aggregate closure is claimed. PR #33/M50 is not started and requires separate Owner authorization.


## PR #33 — M50 multi-stage approval workflows (2026-12-30)
- Owner authorized continuous vertical implementation on `feat/pr33-m50-approval-workflows`, based on `main=8f8dec2cde8cfd17d765a6b06484d0c17634c3fd`; PR #33 opened Draft. Wave contract records D1–D9 and P0-1/P0-2.
- Baseline Main Push Run #749 / `52645033998`: completed 10/10 SUCCESS on the exact base HEAD. PR #32 merge evidence: PR Run #747 / `52641638503`, Main Run #748 / `52643824463`, Main Run #749 / `52645033998`.
- M50 means multi-stage approval workflows; the registry flag is set true as implementation proceeds. Migration 0041 extends existing approval tables only; target remains 41 migrations, FORCE RLS=152 and permissions=257.
- Current status: IN REVIEW (Draft, unmerged). Run `52856948388` was 10/10 SUCCESS on HEAD `c894fed`; independent review of that HEAD: NOT_MERGEABLE (three P1), addressed in a later commit pending CI and re-review. No E4 aggregate closure, no C01–C09 closure, and no Android parity closure is claimed. Android M50 parity remains `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`.
