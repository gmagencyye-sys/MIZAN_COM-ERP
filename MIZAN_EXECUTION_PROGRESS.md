# MIZAN ERP — Master Execution Progress (`ADR-023`)

**آخر تحديث:** 2026-12-13  
**المستودع المستهدف:** `gmagencyye-sys/MIZAN-ERP` (الفرع المرجعي `main` — التعديلات محلية فقط، دون `git commit` أو `push` أو `deploy`)  
**المعمارية النشطة:** `ADR-023` (Dual-Native Unified Architecture: Android Kotlin/Compose/Room v8 + React/TS/Vite Web Online-Only + Unified Node.js/TS/REST/Zod/OpenAPI Backend + PostgreSQL/Drizzle + Firebase Auth + Server-Only Gemini)

---

## 1. ملخص حالة الموجات (Wave Status)

| الموجة | المراحل المشمولة | الحالة | التصنيف الإثباتي |
| :--- | :--- | :--- | :--- |
| **Wave 1 — التثبيت والإغلاق الحرج** | `F` → `A` → `B` → `C` → `G` | **مكتملة محلياً** (مع توثيق `CONF-06` كـ `BLOCKED`) | `BUILD VERIFIED` / `TEST VERIFIED` / `SECURITY VERIFIED` (محلياً) |
| **Wave 2 — التوسعة والتوحيد والويب** | `D` → `E` → `H` → `I` → `J` | **مؤجلة للجولة القادمة (لم تبدأ بعد)** | `NOT VERIFIED` |

---

## 2. تفاصيل تنفيذ Wave 1 (بالأدلة الفعلية)

### 2.1 خط الأساس وتشخيص خطأ الحاوية (Baseline & Container Root Cause)
- **سبب فشل بناء الحاوية المبدئي (`compile_applet` / GitHub Actions Run `49153275616`):**
  - فشل مهمة `:app:processDebugGoogleServices` لغياب ملف `google-services.json`، وتبع ذلك مرجع غير متوفر لـ `R.string.default_web_client_id` في `GoogleSignInHelper.kt` قبل إضافة عميل `oauth_client` (`client_type: 3`) اختباري غير إنتاجي، إضافة إلى اعتماد `app/build.gradle.kts` سابقاً على `${rootDir}/debug.keystore` غير المتتبع وإعادة استخدامه لتوقيع `release`.
- **حارس تجميد Room v8 (`app/schemas/com.example.data.local.MizanDatabase/8.json`):**
  - البصمة الفعلية قبل وبعد Wave 1:
    `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (تطابق تام — لم يُمس Room v8 أو يُنشأ v9).

### 2.2 المرحلة `F` — إصلاح بناء Android وفصل التوقيع والتهيئة الاختبارية
- **ما تم تنفيذه:**
  - إنشاء `/app/src/debug/google-services.json` اصطناعي معزول لمسار `debug` فقط (`project_id: "mizan-erp-ci-local-test"`, `package_name: "com.aistudio.mizanerp.qvrkzm"`, مفتاح غير إنتاجي `ci-local-test-only-not-for-production`, وعميل OAuth اختباري `client_type: 3` لتوليد `default_web_client_id` في البناء الاختباري دون أي أسرار إنتاجية).
  - تعديل `/app/build.gradle.kts`:
    - إزالة `debugConfig` المعتمد على `${rootDir}/debug.keystore` والاعتماد على توقيع Gradle الافتراضي لـ `debug`.
    - فصل توقيع `release` بالكامل ليقرأ حصراً من متغيرات البيئة الخارجية (`MIZAN_RELEASE_KEYSTORE_PATH`, `MIZAN_RELEASE_KEYSTORE_PASSWORD`, `MIZAN_RELEASE_KEY_ALIAS`, `MIZAN_RELEASE_KEY_PASSWORD`).
    - إضافة حارس `gradle.taskGraph.whenReady` يفشل مغلقاً (`MIZAN_RELEASE_SIGNING_MISSING` / `MIZAN_RELEASE_FIREBASE_CONFIG_MISSING`) إذا طُلب بناء Release دون متغيرات التوقيع أو ملف `google-services.json` الإنتاجي، أو إذا احتوى تكوين Release على المشروع الاختباري.
  - تحديث `/.gitignore` لمنع تتبع `app/google-services.json` و`app/src/release/google-services.json` مع إبقاء `app/src/debug/google-services.json` متاحاً لـ CI، وتجاهل `tools/firestore-rules/node_modules/`.
- **الحالة:** `BUILD VERIFIED` + `TEST VERIFIED` + `SECURITY VERIFIED` (محلياً) — `DEVICE VERIFIED`: `NOT VERIFIED`.

### 2.3 المرحلة `A` — قفل `firestore.rules` وفق `CON-10` واختبارات Emulator وCI
- **ما تم تنفيذه:**
  - تحديث `/firestore.rules`:
    - تشديد `isSignedIn()` لرفض المصادقة المجهولة (`sign_in_provider != 'anonymous'`).
    - منع جميع الكتابات المباشرة من العميل (`allow create, update, delete: if false;`) حتى لمالك المنشأة (`owner`) على: `workspaces`, `members`, `branches`, `journalEntries`, `auditLogs`, `vouchers`, `invoices`, `inventory`, `stockMovements`, `rentalAssets`, `rentalContracts`, `rentalInstallments`, `rentalMaintenanceLogs`, `subscription`, `invites`.
    - الإبقاء على القراءة التاريخية فقط للأعضاء النشطين (`isActiveWorkspaceMember`) مع منع الأعضاء الموقوفين والغرباء، وحصر قراءة `invites` التاريخية بمالكها.
    - الحفاظ على العمليات غير المالية المعتمدة: `/users/{uid}` (مع عدم قابلية تعديل `createdAt` ومنع الحذف)، `/beta_feedback/{id}` (إنشاء فقط للمصادق)، `/workspaces/{wsId}/quotaUsage/{periodKey}` (تزايد رتيب وفق `CON-12` مع سقف لمكافآت الإعلانات ومنع الحذف)، وقراءة `subscription` فقط.
  - إعادة كتابة `/firestore.test.js` وتهيئة `/tools/firestore-rules/package.json` لتشغيل الاختبارات بشكل قابل للتكرار محلياً وفي CI.
  - إضافة وظيفة `firestore-rules-test` في `/.github/workflows/mizan-ci-postgres-and-android.yml`.
  - **لم يتم تنفيذ `firebase deploy`** (محظور دون موافقة صريحة).
- **الحالة:** `TEST VERIFIED` + `SECURITY VERIFIED` (على Local Firestore Emulator) — النشر السحابي: `NOT VERIFIED` / `PROHIBITED` دون إذن المالك.

### 2.4 المرحلة `B` — تدقيق عيب `.slice(0, 173)` في الصلاحيات (`CONF-06`)
- **التحقيق الجنائي (Forensic Audit):**
  - `backend-core/src/security/permissions.ts` يولّد **184** مفتاحاً ثنائي المقطع عبر 46 مورداً، ثم يقصها بـ `ALL_GENERATED_KEYS.slice(0, 173)`، ما يسقط المفاتيح الـ 11 الأخيرة:
    `export.backup.export`, `export.backup.restore`, `attachment.read`, `attachment.upload`, `attachment.delete`, `ai.advisor.read`, `ai.scanner.extract`, `device.read`, `device.register`, `device.suspend`, `device.revoke`.
  - القائمة الوحيدة المكونة من 173 مفتاحاً في المستودع موجودة في المرجع التاريخي `MIZAN_Codex_Sourcebook_Full` (§11.2)، وهي قائمة ثلاثية المقاطع (`accounting.journal.post` إلخ) ولا تحتوي على مفاتيح `ai.*` أو `attachment.*` أو `export.backup.*`.
  - لا توجد وثيقة معيارية نشطة تحدد أي 11 مفتاحاً يُحذف من قائمة الـ 184 الحالية، كما أن توسيع `CON-04` إلى 184 مفتاحاً يتطلب قرار مالك.
- **الإجراء المنضبط:**
  - لم يتم التخمين أو تعديل قائمة الصلاحيات أحادياً؛ تم الإبقاء على السلوك المغلق Fail-Closed (`403 FORBIDDEN`) لمنع أي تجاوز صلاحيات.
  - تمت إضافة حزمة اختبارات تدقيق الصلاحيات `/backend-core/test/rbac-audit-and-governance.test.ts` (تغطي الأدوار الخمسة، Deny-by-Default، إخفاء حقول التكلفة والهامش والرواتب، وتأكيد Fail-Closed على مسارات AI أثناء تعليق `CONF-06`).
- **الحالة:** `BLOCKED` (بانتظار قرار المالك على `CONF-06`) — الاختبارات التدقيقية: `TEST VERIFIED`.

### 2.5 المرحلة `C` — مدخل تشغيل Node.js الحقيقي المغلق لـ `backend-core`
- **ما تم تنفيذه:**
  - مراجعة `CONF-05`: `backend-core` يعتمد على `hono` دون أي اعتماديات Cloudflare Workers؛ تم ربط `app.fetch(Request)` مباشرة بمحول `node:http` قياسي على Node.js 22 دون تغيير الإطار من تلقاء نفسنا.
  - إنشاء `/backend-core/src/config/runtime-config.ts`: تحقق Zod صارم يفشل مغلقاً عند غياب `DATABASE_URL` (PostgreSQL فقط) أو `FIREBASE_PROJECT_ID` أو `PRIVATE_MEDIA_STORAGE_DIR` أو `ALLOWED_CORS_ORIGINS` (يمنع `*` ويلزم `https://` في production/staging).
  - توسيع `/backend-core/src/security/media-validator.ts` بإضافة `createLocalFilesystemPrivateMediaStorage` (حماية Canonical Path ضد Path Traversal، صلاحيات `0600/0700`، تحقق Magic Bytes عند الكتابة والقراءة — دون روابط عامة حتى اعتماد GCS وفق `CON-06`).
  - تشديد `/backend-core/src/http/app.ts`: منع صريح (`PROHIBITED_PRODUCTION_FALLBACK`) لأي رجوع إلى In-Memory persistence أو mediaStorage في وضع الإنتاج، رفض CORS wildcard، معالجة `OPTIONS` preflight، رؤوس أمنية (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Cache-Control: no-store`)، ومعالجة JSON غير الصالح بـ `422 VALIDATION_FAILED`.
  - إنشاء `/backend-core/src/http/node-server.ts` و`/backend-core/src/server.ts`: خادم Node.js حقيقي بحد حجم جسم طلب متدفق (`413`)، حقن صريح لـ `pg.Pool` + `PgPersistencePort` + `PgMembershipStore` + `FirebaseIdTokenVerifier` + `LocalFilesystemPrivateMediaStorage` + `ServerAiGateway(enabled: false)`، وإغلاق رشيق (`SIGINT`/`SIGTERM`)، دون تشغيل أي Migrations تلقائياً.
  - تحديث `/backend-core/package.json` (`start`, `start:dev`) و`/backend-core/src/index.ts` و`/.env.example`.
  - إنشاء `/backend-core/test/node-server-and-config.test.ts` (7 اختبارات تغطي التشغيل الحقيقي على منفذ TCP، CORS preflight، حد `413`، JSON معطوب `422`، منع Path Traversal، ومنع fallback في الإنتاج).
- **الحالة:** `BUILD VERIFIED` + `TEST VERIFIED` + `SECURITY VERIFIED` (محلياً + PGlite) — Cloud SQL/Cloud Run: `NOT VERIFIED`.

### 2.6 المرحلة `G` — حوكمة Gemini وإزالة `libs.firebase.ai`
- **ما تم تنفيذه:**
  - تأكيد خلو جميع ملفات Kotlin في `app/` من أي استيراد أو استدعاء لـ `com.google.firebase.ai` / `Firebase.ai`.
  - إزالة `implementation(libs.firebase.ai)` من `/app/build.gradle.kts` و`firebase-ai` من `/gradle/libs.versions.toml` مع الإبقاء على Firebase Auth وApp Check وCrashlytics وFirestore.
  - تقوية `/backend-core/src/security/ai-privacy-sanitizer.ts` و`/backend-core/src/security/server-ai-gateway.ts` ضد حقن الأوامر (عزل مدخلات المستخدم داخل وسوم `<untrusted_*>` وتجريد الوسوم المزيفة وأحرف التحكم) والفحص التكراري العميق لمنع `auto_post` / `post_immediately` / `commit_ledger` في المدخلات والمخرجات.
  - توسيع `/backend-core/test/firebase-jwt-and-ai-gateway.test.ts` وإضافة اختبار `phaseG_noDirectClientSideFirebaseAiDependencyOrCalls` في `/app/src/test/java/com/example/Adr023TechnicalDebtClosureTest.kt` للتحقق من غياب `com.google.firebase.ai.FirebaseAI` من Classpath.
- **الحالة:** `BUILD VERIFIED` + `TEST VERIFIED` + `SECURITY VERIFIED`.

---

## 3. نتائج الأوامر والاختبارات الفعلية (Executed Evidence)

| الأمر المنفذ | النتيجة | التفاصيل |
| :--- | :--- | :--- |
| `sha256sum app/schemas/com.example.data.local.MizanDatabase/8.json` | **PASS** | `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` |
| `compile_applet` (Gradle Debug APK build) | **PASS** | `Build succeeded - the applet is compiled` |
| `./gradlew :app:testDebugUnitTest -Pksp.incremental=false --console=plain` | **PASS** | **16 suite، 107 test، 0 failures، 0 errors، 0 skipped** |
| `./gradlew :app:assembleRelease --console=plain` (Negative Guard Test) | **PASS (Fail-Closed)** | فشل مغلقاً بـ `MIZAN_RELEASE_SIGNING_MISSING` |
| `firebase emulators:exec --only firestore --project demo-no-project "npm --prefix tools/firestore-rules test"` | **PASS** | **5/5 tests passed, 0 failed** |
| `npm --prefix tools/firestore-rules audit` | **PASS** | **0 vulnerabilities** |
| `npm --prefix backend-core audit` | **PASS** | **0 vulnerabilities** |
| `npm --prefix backend-core run typecheck` | **PASS** | 0 errors |
| `npm --prefix backend-core run build` | **PASS** | `dist/server.js` compiled |
| `npm --prefix backend-core run sql:audit` | **PASS** | 0 FLOAT/REAL/DOUBLE, 3 NOBYPASSRLS roles, FORCE RLS |
| `npm --prefix backend-core test` | **PASS** | **11 suites، 39 tests، 0 failed** |
| `npm --prefix backend-core run test:pg` | **PASS** | **7/7 tests passed** (embedded PostgreSQL PGlite WASM) |

---

## 4. سجل الملفات المتغيرة في Wave 1

- **ملفات جديدة:**
  - `/app/src/debug/google-services.json`
  - `/tools/firestore-rules/package.json`
  - `/backend-core/src/config/runtime-config.ts`
  - `/backend-core/src/http/node-server.ts`
  - `/backend-core/src/server.ts`
  - `/backend-core/test/rbac-audit-and-governance.test.ts`
  - `/backend-core/test/node-server-and-config.test.ts`
  - `/backend-core/package-lock.json` (توليد `npm install` لدعم `npm ci` في GitHub Actions)
  - `/tools/firestore-rules/package-lock.json`
  - `/MIZAN_EXECUTION_PROGRESS.md`
- **ملفات معدّلة:**
  - `/app/build.gradle.kts`
  - `/gradle/libs.versions.toml`
  - `/.gitignore`
  - `/.env.example`
  - `/firestore.rules`
  - `/firestore.test.js`
  - `/.github/workflows/mizan-ci-postgres-and-android.yml`
  - `/backend-core/package.json`
  - `/backend-core/src/index.ts`
  - `/backend-core/src/http/app.ts`
  - `/backend-core/src/security/media-validator.ts`
  - `/backend-core/src/security/ai-privacy-sanitizer.ts`
  - `/backend-core/src/security/server-ai-gateway.ts`
  - `/backend-core/test/firebase-jwt-and-ai-gateway.test.ts`
  - `/app/src/test/java/com/example/Adr023TechnicalDebtClosureTest.kt`

---

## 5. قرارات المالك المطلوبة (Consolidated Owner Decisions)

1. **`CONF-06` (`BLOCKED` — أولوية حرجة):** حسم عيب 184 مقابل 173 في `backend-core/src/security/permissions.ts`:
   - *الخيار الموصى به:* اعتماد الـ 184 مفتاحاً الحالية رسمياً (+ 3 مفاتيح `OD-2026-12-13-04` = 187 مفتاحاً) وتحديث `CON-04` تبعاً لذلك، حتى تصبح مسارات AI والمرفقات والنسخ الاحتياطي والأجهزة قابلة للتفعيل دون حذف أي وحدة.
   - *بديل 2:* تزويدنا بقائمة الـ 173 مفتاحاً المعيارية ثنائية المقطع المعتمدة لـ `ADR-023`.
   - *بديل 3:* العودة لصيغة الثلاث مقاطع في Codex v1.0.1 مع إضافة مفاتيح AI والمرفقات كملحق رسمي.
2. **`CONF-05`:** اعتماد الإبقاء على `hono` كـ Router داخلي فوق `node:http` في Node.js (`ADR-023` بدون أي اعتمادية Cloudflare) — *موصى به* لتجنب إعادة كتابة غير مبررة.
3. **`TD-06`:** قرار المالك النهائي حول مسار مزامنة Android (Local Draft vs Cloud-Linked Sync Policy).
4. **`AUD-09`:** هل يتيح `MIZAN ERP` مزامنة السجل التجاري عبر `backend-core` للمستخدمين المرتبطين بالسحابة، وتحديد سياسة الانتقال من البيانات التاريخية في Firestore.
5. **`CON-06`:** الموافقة المنفصلة مستقبلاً على تجهيز Cloud SQL / Cloud Run / GCS / Gemini المدفوعة ونشر `firestore.rules` على الإنتاج.

---

## 6. نقطة الانطلاق للموجة الثانية (Wave 2 — Next Turn)

1. **المرحلة `D`:** توسيع العقود و`backend-core` لتغطية وحدات `V1.0` الكاملة (33 وحدة) مع محاكاة/تنفيذ Drizzle + PostgreSQL RLS + OpenAPI 3.1 + التقارير المالية والضريبية والتصديرات الآمنة.
2. **المرحلة `E`:** ربط Android بمسار REST الموحد عبر `backend-core` مع احترام `TD-06` وتجميد Room v8.
3. **المرحلة `H`:** بناء تطبيق الويب `web/` (React + TypeScript + Vite + PWA Online-Only + العربية RTL والإنجليزية LTR) متصل فعلياً بـ `backend-core` دون أي بيانات وهمية أو منطق محاسبي في المتصفح.
4. **المرحلة `I` و`J`:** حوكمة الوثائق (حل التعارضات غير المعلقة) والتحقق النهائي الشامل.
