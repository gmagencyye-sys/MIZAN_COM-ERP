# MIZAN ERP — Master Execution Progress (`ADR-023`)

**آخر تحديث:** 2026-12-13 (المعالجة النهائية للموجة الأولى واستعادة السجل التاريخي الكامل — Wave 1 Final Remediation & Historical Restoration)  
**المعمارية النشطة:** `ADR-023` (Dual-Native Unified Architecture — مع احترام `CON-01..CON-15`، تجميد Room v8، وإبقاء `TD-06 = OPEN / UNDECIDED`)  
**حالة بوابة الموجة الأولى (Gate Status):** **`WAVE 1 = READY FOR OWNER SYNC / NOT YET INDEPENDENTLY CERTIFIED`**  
**المرحلة التنفيذية الثانية (`B → D → E → H → I → J`):** **لم تبدأ بعد** (موقوفة ببوابة صارمة بانتظار المزامنة والتحقق المستقل عبر GitHub Actions CI).

---

## سياسة التحديث والتوثيق (Append-Only Audit Trail)

- يُحظر حذف أو طمس السجل التاريخي للمراحل السابقة في هذا الملف.
- تُضاف كل جولة تصحيح أو تحقق بقسم مؤرّخ ومستقل، مع الفصل الصارم بين:
  1. `HISTORICAL EVIDENCE`
  2. `GITHUB CI VERIFIED EVIDENCE`
  3. `LOCAL REPORTED EVIDENCE`
  4. `CURRENT IMPLEMENTATION STATUS`
  5. `OWNER DECISIONS`
  6. `OPEN BLOCKERS`

---

## 1. HISTORICAL EVIDENCE (السجل التاريخي المستعاد بالكامل)

### 1.1 هوية المستودعات والفحص الجنائي للـ Commits
- **المستودعات المفصولة تماماً (لا دمج ولا استيراد ولا خلط):**
  - `gmagencyye-sys/MIZAN-ERP` (سُجّل تاريخياً في المسودة الأولى للموجة الأولى).
  - `gmagencyye-sys/MIZAN_COM-ERP` (المستودع الذي فُحصت عليه تشغيلات GitHub Actions `49164831518` و`49166680020`).
  - `gmagencyye-sys/mizan-accounting-pwa` (مستودع مستقل — معزول تماماً ومحظور استيراده أو دمجه).
- **حالة Git داخل حاوية Google AI Studio المحلية (`/app/applet`):**
  - لا يوجد مجلد `.git` داخل `/app/applet` (`ls: cannot access '.git': No such file or directory`).
  - نتيجة لذلك: **تعذّر التحقق المستقل محلياً (`NOT VERIFIED`)** من الفرع النشط أو `git remote` أو `git log` أو العلاقة التاريخية بين الـ Commit المرجعي المصرّح به (`0ea0f939eabfe2c9cb8e2b7db5974f7a895dbe04`) والـ Commit الذي ظهر داخل تشغيل GitHub Actions `49166680020` (`b8a594ea514ff44cadb5342986c68b1eac6e22ed`). لا يُفترض تطابقهما دون تحقق مستقل على GitHub.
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
   - إضافة اختبار حوكمة مغلق `/backend-core/test/rbac-audit-and-governance.test.ts` مع الإبقاء على `permissions.ts` دون تغيير تعسفي ورفع `CONF-06` لقرار المالك (انظر قرار المالك المعتمد في القسم `5.1` للتنفيذ في المرحلة الثانية `B`).

4. **المرحلة `C` — مدخل تشغيل Node.js الحقيقي المغلق لـ `backend-core` (`ADR-023`):**
   - فحص `hono` وإثبات خلوّه الكامل من أي ارتباط بـ Cloudflare Workers (`CONF-05` — اعتُمِد لاحقاً بقرار المالك في القسم `5.2`).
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
- **تأكيد الأثر في Run `49166680020` اللاحق:** نجح `:app:assembleDebug` على GitHub Actions (تأكيد عملي لنجاح معالجة القالب).

---

### 1.4 المعالجة النهائية للموجة الأولى — Wave 1 Final Remediation (بعد تشغيل CI `49166680020`)

- **السبب الجذري المثبت لفشل `:app:testDebugUnitTest` في Run `49166680020`:**
  - فحص ذاكرة Gradle المحلية كشف أن `org.robolectric:nativeruntime-dist-compat:1.0.18` هو اعتماد متعدٍّ (`transitive dependency`) قياسي لحزمة `org.robolectric:robolectric:4.16.1` بحجم **`152 MB`** (`/opt/gradle/.gradle/caches/modules-2/files-2.1/org.robolectric/nativeruntime-dist-compat/1.0.18/.../nativeruntime-dist-compat-1.0.18.jar`) يُنزَّل عبر Gradle من `mavenCentral()` (`settings.gradle.kts`) عند حل `testDebugUnitTestRuntimeClasspath` فقط (وليس في `:app:assembleDebug`).
  - على عُقد GitHub Actions المشتركة، أدى تنزيل الاعتماديات المتوازي من Maven Central إلى خطأ عابر `Received status code 429 from server: Too Many Requests`.
  - إضافةً إلى ذلك، يقوم Robolectric وقت تشغيل الاختبارات بتنزيل `android-all-instrumented-16-robolectric-13921718-i7.jar` في `~/.m2/repository/org/robolectric` (وهو مسار لا تخزّنه `gradle/actions/setup-gradle@v4`).
- **المعالجة المنفّذة بدقة وفق السياسة الصارمة (دون أي تغيير على الإصدارات أو الاختبارات أو المستودعات):**
  - الملف المعدّل وحده تقنياً: `/.github/workflows/mizan-ci-postgres-and-android.yml` (وظيفة `android-room-v8-guard`):
    1. إضافة `actions/cache@v4` لتخزين `~/.m2/repository/org/robolectric` (بمفتاح مبني على `gradle/libs.versions.toml` و`app/build.gradle.kts`).
    2. فصل خطوة `:app:assembleDebug --console=plain` عن خطوة `:app:testDebugUnitTest --rerun-tasks --console=plain`.
    3. إضافة إعادة محاولة محدودة (`MAX_ATTEMPTS=3`، انتظار متدرّج `20s` ثم `45s`) مقيّدة حصراً بوجود خطأ `Received status code 429` / `HTTP 429` / `Too Many Requests` ومع استثناء صريح لعدم إعادة المحاولة عند أي فشل اختبارات حقيقي (`There were failing tests`) أو أي خطأ غير `429`، مع حفظ وطباعة السجل الكامل لكل محاولة عبر `set -o pipefail` و`tee`.
  - **لم يتم تعديل:** `gradle/libs.versions.toml`، `settings.gradle.kts`، `app/build.gradle.kts`، أي ملف اختبار، Room v8 (`8.json`)، `firestore.rules`، `backend-core/`، أو أي ملف من المرحلة الثانية (`B / D / E / H / I / J`).

---

## 2. GITHUB CI VERIFIED EVIDENCE (الأدلة المثبتة على GitHub Actions فقط)

| تشغيل GitHub Actions | الـ Commit المبلَّغ/المرصود | `:app:assembleDebug` | Room v8 Checksum | `:app:testDebugUnitTest` (Robolectric) | Firestore Emulator (`CON-10`) | Backend PostgreSQL 16 | Backend PostgreSQL 17 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Run `49153275616` *(تاريخي)* | قبل Wave 1 | **FAILED** (`processDebugGoogleServices`) | — | **FAILED** | — | — | — |
| Run `49164831518` *(تاريخي)* | `d04e989f3232ebbca3446b3a37b22d2459a45e1b` | **FAILED** (غياب `app/src/debug/google-services.json` بعد المزامنة) | محفوظ | **NOT VERIFIED / FAILED** | — | — | — |
| **Run `49166680020`** (`https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/49166680020`) | ظهر `b8a594ea514ff44cadb5342986c68b1eac6e22ed` *(علاقته مع `0ea0f939...` غير قابلة للتحقق محلياً لغياب `.git`)* | **SUCCESS** (`BUILD VERIFIED`) | **SUCCESS** (`TEST VERIFIED`) | **FAILURE** — HTTP `429 Too Many Requests` أثناء تنزيل `org.robolectric:nativeruntime-dist-compat:1.0.18` (`NOT VERIFIED`) | **SUCCESS** (`SECURITY/TEST VERIFIED`) | **SUCCESS** (`INTEGRATION VERIFIED`) | **SUCCESS** (`INTEGRATION VERIFIED`) |
| **التشغيل القادم بعد مزامنة هذه الدفعة** | بانتظار المزامنة | `NOT VERIFIED` بعد | `NOT VERIFIED` بعد | `NOT VERIFIED` بعد | `NOT VERIFIED` بعد | `NOT VERIFIED` بعد | `NOT VERIFIED` بعد |

> **تنبيه تدقيقي صارم:** نجاح `:app:assembleDebug` وحارس Room v8 في Run `49166680020` **لا يُعدّ** نجاحاً لاختبارات Robolectric. لا تُعتمد بوابة Wave 1 إلا بعد نجاح تشغيل GitHub Actions جديد على الـ Commit المتزامن لجميع الوظائف بما فيها `:app:testDebugUnitTest`.

---

## 3. LOCAL REPORTED EVIDENCE (الأدلة المُنفّذة محلياً في الحاوية — 2026-12-13)

| الفحص / الأمر الفعلي المنفّذ محلياً | النتيجة الفعلية | التصنيف |
| :--- | :--- | :--- |
| `rm -f app/src/debug/google-services.json && ./gradlew :app:assembleDebug --console=plain` | `BUILD SUCCESSFUL in 2s` (`43 actionable tasks`). نفّذ `ensureDebugCiGoogleServices` وولّد النسخة العابرة من `mizan-ci-firebase-debug.template.json`. | `BUILD VERIFIED` *(محلي — `REPORTED`)* |
| `./gradlew :app:testDebugUnitTest --rerun-tasks --console=plain` | `BUILD SUCCESSFUL in 1m 40s` (`36 actionable tasks: 36 executed`). نتائج JUnit XML: **`16` suites، `107` tests، `0` skipped، `0` failures، `0` errors** (بما فيها جميع الـ `6` حزم Robolectric = `32/32` اختباراً: `Adr023TechnicalDebtClosureTest` `7/7`، `Aud04ExchangeRatesAppendOnlyTest` `3/3`، `Batch2SecurityAndAccountingHardeningTest` `7/7`، `Batch5DeviceIntegrationAndMediaTest` `3/3`، `Phase1Batch1WarehouseRoomIntegrationTest` `8/8`، `Phase1Batch1WarehouseUiRobolectricTest` `4/4`). | `TEST VERIFIED` *(محلي — `REPORTED`)* |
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
| **Wave 1 — `F`** | إصلاح بناء Android، قالب Debug Firebase المعزول، عزل Release Guard | مكتمل محلياً؛ `:app:assembleDebug` نجح في CI `49166680020`؛ إعادة التحقق من `:app:testDebugUnitTest` بانتظار CI جديد | `BUILD VERIFIED` (CI+محلي) / `TEST VERIFIED` (محلي) / `NOT VERIFIED` (CI لـ Robolectric بعد) |
| **Wave 1 — `A`** | قفل `firestore.rules` (`CON-10`) واختبارات المحاكي | نجح محلياً (`5/5`) ونجح على GitHub Actions في Run `49166680020` | `SECURITY VERIFIED` / `TEST VERIFIED` (CI+محلي) |
| **Wave 1 — `B` (Audit)** | تدقيق `.slice(0, 173)` وإغلاق الاختبارات دون تعديل تعسفي | التدقيق مكتمل؛ قرار المالك (`187` صلاحية) مُعتمد ومؤجّل تنفيذه إلى **المرحلة الثانية (`B`)** بعد اجتياز البوابة | `CODE PRESENT` / `TEST VERIFIED` (تدقيق الموجة 1) — تنفيذ `187` صلاحية **مؤجل للمرحلة 2** |
| **Wave 1 — `C`** | مدخل تشغيل Node.js الحقيقي المغلق لـ `backend-core` | نجح محلياً وعلى GitHub Actions PostgreSQL 16 & 17 في Run `49166680020` | `BUILD VERIFIED` / `TEST VERIFIED` / `INTEGRATION VERIFIED` (CI PG 16 & 17) |
| **Wave 1 — `G`** | إزالة `libs.firebase.ai` وتشديد `ServerAiGateway` | مكتمل ومختبر محلياً وفي `backend-core` CI؛ اختبار Kotlin Robolectric بانتظار CI جديد | `CODE PRESENT` / `TEST VERIFIED` (محلي) / `SECURITY VERIFIED` (محلي+Backend CI) |
| **Wave 1 CI HTTP 429 Fix** | تخزين `~/.m2/repository/org/robolectric` + Retry محصور بـ HTTP 429 | مُنفَّذ في `.github/workflows/mizan-ci-postgres-and-android.yml` وبانتظار التشغيل على GitHub Actions | `CODE PRESENT` / `NOT VERIFIED` (على GitHub Actions بعد) |
| **Phase 2 (`B → D → E → H → I → J`)** | كتالوج 187 صلاحية، استكمال Backend V1.0، تكامل Android REST، بناء `web-app/`، V1.1/V1.2/V2.0 | **لم تبدأ** — محجوزة خلف بوابة الاعتماد المستقل للموجة الأولى | `BLOCKED` (بوابة اعتماد Wave 1 CI) |

---

## 5. OWNER DECISIONS (قرارات المالك المعتمدة — مع الحفاظ على السجل التاريخي)

### 5.1 قرار المالك المعتمد — `OD-2026-12-13-05` (`CONF-06` / تحديث صريح لـ `CON-04` في `OWNER_CONFLICT_DECISION_TABLE.md`)
- **السجل التاريخي (الموجة الأولى):** أُبقي `ALL_GENERATED_KEYS.slice(0, 173)` معلقاً تحت `CONF-06` كعائق `BLOCKED` بانتظار قرار المالك لتفادي اختراع كتالوج دون اعتماد.
- **قرار المالك المعتمد (توجيه البوابة الرئيسي — القسم `6.1`، مسجّل مؤرخاً في `docs/v2_migration/OWNER_CONFLICT_DECISION_TABLE.md §3` مع حفظ النص التاريخي لـ `CON-04`):**
  - اعتماد إزالة الاقتطاع التعسفي `.slice(0, 173)`.
  - اعتماد الكتالوج المعياري الصريح من **`187` صلاحية** (`184` صلاحية نواة موجودة + `3` صلاحيات وسائط وهوية من `OD-2026-12-13-04` هي `profile.avatar.write` و`entity.logo.write` و`media_asset.read`، شاملةً `export.backup.*`، `attachment.*`، `ai.*`، `device.*`).
  - **موعد التنفيذ:** يُنفَّذ حصراً في بداية **المرحلة الثانية (`Phase 2 — B`)** بعد اجتياز بوابة Wave 1، مع استخراج وتوثيق مصدر كل مفتاح وتدقيق مصفوفة الأدوار الخمسة ضد `CON-04` دون اختلاق مفاتيح أو توسيع تلقائي للأدوار — **لم يُمس `permissions.ts` في هذه الجولة**.

### 5.2 قرار المالك المعتمد — `OD-2026-12-13-06` (`CONF-05` — موجّه HTTP الداخلي لـ `backend-core` في `OWNER_CONFLICT_DECISION_TABLE.md`)
- **السجل التاريخي (الموجة الأولى):** أُثبت تقنياً خلو `hono` من أي ارتباط بـ Cloudflare Workers وعمله فوق `node:http` في Node.js.
- **قرار المالك المعتمد (توجيه البوابة الرئيسي — القسم `6.2`، مسجّل مؤرخاً في `docs/v2_migration/OWNER_CONFLICT_DECISION_TABLE.md §3`):**
  - اعتماد `hono` رسمياً موجّهاً داخلياً لـ HTTP فوق `node:http` في Node.js مع الحفاظ على `app.fetch(Request)` ومحول Node.js، وعدم استبدال `hono`، وضمان انعدام أي ارتباط بـ Cloudflare Workers أو اعتماديات Cloudflare Runtime.

### 5.3 قرارات وثوابت مستمرة
- **`CON-06` (إلغاء الخدمات السحابية):** إلغاء نهائي لتجهيز Firebase وCloud SQL وCloud Run وGCS والفوترة ونشر قواعد Firebase. لا تُعاد المحاولة مطلقاً دون قرار مستقل.
- **`TD-06`:** ما زال **`OPEN / UNDECIDED`** (يُحترم في المرحلة الثانية `E`).
- **تجميد Room v8:** مخطط `8.json` (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`) مجمّد ومحظور الترقية إلى Room v9 دون قرار مالك مستقل.
- **فصل المستودعات:** منع الخلط أو الدمج بين `MIZAN-ERP` و`MIZAN_COM-ERP` و`mizan-accounting-pwa`.

---

## 6. OPEN BLOCKERS & GATE STATUS (العوائق المفتوحة وحالة البوابة)

### 6.1 حالة البوابة
- **الحالة الرسمية:** **`WAVE 1 = READY FOR OWNER SYNC / NOT YET INDEPENDENTLY CERTIFIED`**
- لا يجوز الانتقال إلى المرحلة الثانية (`B → D → E → H → I → J`) قبل:
  1. قيام المالك بمزامنة التعديلات الحالية إلى مستودع GitHub (`gmagencyye-sys/MIZAN_COM-ERP`).
  2. نجاح تشغيل GitHub Actions جديد على الـ Commit المتزامن بالكامل في جميع الوظائف:
     - `backend-postgres-matrix` (PostgreSQL `16` و`17`)
     - `firestore-rules-test` (`CON-10`)
     - `android-room-v8-guard` (`Room v8 Checksum` + `:app:assembleDebug` + `:app:testDebugUnitTest` شاملةً Robolectric دون فشل `429`)
  3. مراجعة واعتماد المالك لبوابة Wave 1 بشكل مستقل.

### 6.2 العوائق والمخاطر المفتوحة
1. **عدم توفر `.git` في حاوية AI Studio:** تعذّر التحقق المحلي من العلاقة بين `0ea0f939eabfe2c9cb8e2b7db5974f7a895dbe04` و`b8a594ea514ff44cadb5342986c68b1eac6e22ed` (`NOT VERIFIED` محلياً — يتحقق منه المالك على GitHub).
2. **التحقق السحابي لتصحيح HTTP 429 في CI:** سكربت إعادة المحاولة وتخزين `~/.m2/repository/org/robolectric` مُدقَّق نحوياً محلياً فقط، ويتطلب تشغيلاً فعلياً على GitHub Actions (`NOT VERIFIED` على CI حتى المزامنة).
3. **جهاز Android فعلي (`DEVICE VERIFIED`):** غير متحقق بعد.
4. **تنفيذ المرحلة الثانية (`B → D → E → H → I → J`):** مؤجّل بانتظار اجتياز بوابة Wave 1 (يبدأ بـ `B` لتنفيذ كتالوج `187` صلاحية المعتمد، يليه `D` ثم `E` ثم `H` ثم `I` ثم `J`).
