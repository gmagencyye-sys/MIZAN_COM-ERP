# MIZAN ERP — Master Execution Progress (`ADR-023`)

**آخر تحديث:** 2026-12-13 (بعد تصحيح ما بعد المزامنة — Wave 1 Post-Sync Correction)  
**المعمارية النشطة:** `ADR-023` (Dual-Native Unified Architecture — دون أي تعديل على `CON-01..CON-15` أو `TD-06` أو Room v8)

---

## 1. هوية مساحة العمل والمستودع (Repository & Sync Identity)

- **المستودع الذي سبق فحصه من قِبل المالك:** `gmagencyye-sys/MIZAN_COM-ERP`
- **Commit السابق المفحوص:** `d04e989f3232ebbca3446b3a37b22d2459a45e1b`
- **GitHub Actions Run السابق:** `49164831518`
- **حالة Git داخل حاوية Google AI Studio المحلية:** لا يوجد مجلد `.git` داخل `/app/applet` (`fatal: not a git repository`)، وبالتالي تعذّر التحقق المستقل محلياً من `git status` أو `git remote` أو الفرع؛ ولم يُنفَّذ أي `commit` أو `push` أو `merge` أو نقل بين مستودعات (`gmagencyye-sys/MIZAN-ERP`، `gmagencyye-sys/MIZAN_COM-ERP`، `gmagencyye-sys/mizan-accounting-pwa` مفصولة تماماً).
- **حالة الخدمات السحابية (إلغاء نهائي وفق `CON-06`):**
  - طلبات تجهيز Firebase وCloud SQL السابقة **مُلغاة نهائياً**.
  - نتيجة المحاولة الفاشلة السابقة تُصنّف: **`REPORTED — NOT INDEPENDENTLY VERIFIED`**.
  - **Firebase Cloud Provisioning:** غير مفعّل (`NOT ENABLED`).
  - **Cloud SQL / Cloud Run / GCS / Billing / Firebase Rules Deploy:** غير مفعّلة (`NOT ENABLED` / `PROHIBITED` دون موافقة مستقلة).

---

## 2. فصل الأدلة: GitHub CI Verified Evidence مقابل Local Reported Evidence

| المسار / الفحص | GitHub CI Verified Evidence (Run `49164831518` / Commit `d04e989f`) | Local Reported Evidence (الحاوية المحلية بعد تصحيح Wave 1) |
| :--- | :--- | :--- |
| **Android `:app:assembleDebug`** | **FAILED** — فشل في Run `49164831518` لعدم وجود `app/src/debug/google-services.json` في Commit المنشور | **BUILD VERIFIED (محلياً فقط)** — نجح بعد محاكاة Checkout نظيف بدون `app/src/debug/google-services.json` عبر `ensureDebugCiGoogleServices` (`53/53 tasks`, 2m 55s) |
| **Android `:app:testDebugUnitTest` + Robolectric** | **NOT VERIFIED / FAILED** في Run `49164831518` (لم يكتمل البناء السابق) | **TEST VERIFIED (محلياً فقط)** — `16 suites, 107 tests, 0 failures, 0 errors, 0 skipped` |
| **Android Release Guard (`:app:assembleRelease`)** | `NOT VERIFIED` في CI | **SECURITY VERIFIED (محلياً فقط)** — فشل مغلقاً بـ `MIZAN_RELEASE_SIGNING_MISSING` |
| **Room v8 `8.json` Freeze Checksum** | محفوظ (`c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`) | **TEST VERIFIED (محلياً)** — `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (تطابق تام؛ Room v8 لم يُمس) |
| **Firestore Rules Emulator Suite (`CON-10`)** | بانتظار تحقق Run جديد على GitHub | **TEST VERIFIED (محلياً — Wave 1 السابقة)** — `5/5 tests passed` على Emulator محلي (لم يُعدَّل في جولة التصحيح) |
| **`backend-core` (typecheck/build/sql:audit/unit/PGlite)** | بانتظار تحقق Run جديد على GitHub | **BUILD/TEST VERIFIED (محلياً — Wave 1 السابقة)** — `39/39 unit + 7/7 PGlite` (لم يُعدَّل في جولة التصحيح) |
| **Live External PostgreSQL / Cloud SQL** | `NOT VERIFIED` محلياً | `NOT VERIFIED` |
| **Real Android Device (`DEVICE VERIFIED`)** | `NOT VERIFIED` | `NOT VERIFIED` |

---

## 3. تصحيح ما بعد المزامنة — Wave 1 Post-Sync Correction (مكتمل محلياً وبانتظار بوابة الاعتماد)

### 3.1 السبب الجذري المثبت لفشل Run `49164831518`
- بالرغم من وجود `app/src/debug/google-services.json` محلياً سابقاً واستثنائه في `.gitignore` (`!app/src/debug/google-services.json`)، لم يصل الملف إلى Commit المنشور `d04e989f3232ebbca3446b3a37b22d2459a45e1b` لأن مرشح مزامنة Google AI Studio مع GitHub يستبعد تلقائياً الملفات التي تحمل الاسم الحرفي `google-services.json` لحماية الأسرار.

### 3.2 المعالجة المنفّذة (ضمن نطاق 3.1 فقط دون مساس بالملفات المحمية)
1. إنشاء قالب اصطناعي غير إنتاجي ومعزول لمسار `debug` فقط باسم غير محجوب في المزامنة:
   - `/app/src/debug/mizan-ci-firebase-debug.template.json`
   - يحتوي فقط على `project_id: "mizan-erp-ci-local-test"` ومفتاح اختباري غير إنتاجي `ci-local-test-only-not-for-production` ومعرف عميل `client_type: 3` اصطناعي لتوليد `R.string.default_web_client_id` وقت الترجمة فقط (لا أسرار إنتاجية ولا إعدادات في `src/main` ولا تعديل لـ `firebase_applet_config.xml`).
2. تحديث `/app/build.gradle.kts`:
   - إضافة مهمة `ensureDebugCiGoogleServices` مرتبطة حصراً بـ `processDebugGoogleServices` (لا تعمل إطلاقاً على `Release`)؛ تنشئ نسخة عابرة `app/src/debug/google-services.json` من القالب فقط إذا غاب كل من `app/src/debug/google-services.json` و`app/google-services.json` على بيئة نظيفة مثل GitHub Actions.
   - الإبقاء على حارس `Release Guard` المغلق كما هو دون تعديل.
3. تحديث `/.gitignore`:
   - تجاهل جميع نسخ `google-services.json` بما فيها النسخة العابرة `app/src/debug/google-services.json` مع تتبع `!app/src/debug/mizan-ci-firebase-debug.template.json`.
4. حذف النسخة العابرة `app/src/debug/google-services.json` بعد التحقق الفعلي من إعادة توليدها تلقائياً أثناء بناء Checkout نظيف.

### 3.3 تأكيد عدم المساس بالملفات والقرارات المحمية (Section 3.4)
- **لم يتم تعديل:** Room v8 (`8.json`)، `firestore.rules`، `firestore.test.js`، `backend-core/`، SQL migrations، RBAC / `permissions.ts` (`CONF-06` ما زال `BLOCKED`)، `GoogleSignInHelper.kt`، `firebase_applet_config.xml`، `ADR-023`، `CON-01..CON-15`، `TD-06`، أو أي ملفات من المراحل `D / E / H / I / J`.

---

## 4. حالة البوابة ونقطة الاستئناف الدقيقة (Exact Resume Point)

- **الحالة الحالية:** متوقف عند نهاية **المرحلة التنفيذية الأولى (Wave 1 Post-Sync Correction)** بانتظار المزامنة والمراجعة المستقلة واجتياز GitHub Actions CI (`android-room-v8-guard` + `backend-postgres-matrix` + `firestore-rules-test`).
- **نقطة الاستئناف بعد اعتماد بوابة Wave 1 (المرحلة التنفيذية الثانية فقط):**
  1. **المرحلة `B` (RBAC):** إنشاء القائمة المعيارية الصريحة وتوثيق أصل كل مفتاح ومراجعتها مع `CON-04` (أو إبقاء الحماية الحالية مع توثيق العائق إن تعارضت).
  2. **المرحلة `D` (Backend Core V1.0):** استكمال وحدات V1.0 وعقود REST/Zod/OpenAPI 3.1 وDrizzle/PostgreSQL/RLS والاختبارات.
  3. **المرحلة `E` (Android REST Integration):** طبقة REST الموحدة مع احترام `TD-06` وRoom v8 والشعار والطباعة و`.mizanbak`.
  4. **المرحلة `H` (Web Application):** بناء `web-app/` (React + TypeScript + Vite + PWA + Online-Only + RTL/LTR + WCAG 2.2 AA).
  5. **المراحل `I` و`J`:** استكمال V1.1 / V1.2 / V2.0 وحوكمة الفجوات من `MASTER_CROSSWALK_AND_FEATURE_INVENTORY.md`.
