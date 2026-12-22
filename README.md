# ميزان كوم ERP360 — MIZANCOM ERP360

منصة محاسبة وإدارة موارد مؤسسية عالمية محايدة (`Global-Neutral ERP`) مبنية على القيد المزدوج الصارم (`Double-Entry Accounting`)، الدفتر غير القابل للتعديل (`Append-Only Ledger`)، والدقة المالية الصفرية للفواصل العائمة (`BIGINT / BigInt / Long` للمبالغ، و`NUMERIC(18,6)` لأسعار الصرف، والكسور الصحيحة للكميات).

تعتمد المنصة المعمارية الثنائية الأصلية الموحّدة المعتمدة في **[`ADR-023`](docs/v2_migration/ADR_023_DUAL_NATIVE_UNIFIED_ARCHITECTURE.md)**:
- **عميل Android الأصلي (`app/`):** `Kotlin + Jetpack Compose + Material 3 + Room v8` (`63` جدولاً مجمّداً ببصمة `8.json`) بوضعين منفصلين تماماً (`STANDALONE_LOCAL` المستقل و`CLOUD` المتصل بالخادم بلا كتابة مالية محلية في `Room`).
- **تطبيق الويب المستقل (`web-app/`):** `React + TypeScript + Vite + PWA` بنمط `Online-Only` صارم (`/api/*` عبر `NetworkOnly` وبلا دفتر مالي محلي) وعربية `RTL` أصلية مع تبديل فوري إلى الإنجليزية `LTR`.
- **النواة الخلفية الموحدة (`backend-core/`):** `Node.js + TypeScript + Hono + REST (/api/v1) + Zod + OpenAPI 3.1 + Drizzle ORM + PostgreSQL` (`21` ترحيلاً أمامياً `0001..0021`، `122` جدولاً بـ `ENABLE/FORCE RLS`، `187` صلاحية في `CANONICAL_PERMISSIONS_187`، و`166` مساراً / `214` عملية في OpenAPI 3.1).
- **المصادقة والذكاء الاصطناعي:** `Firebase Authentication` للهوية فقط (مع حظر `Firestore` عن الكتابة المالية وفق `CON-10`) + بوابة `Gemini` خادمية حصراً بوضع `Fail-Closed (503)` ومنع الترحيل المالي التلقائي (`CON-07`).

---

## بوابة الوثائق الحية والحوكمة

| الوثيقة | الدور الحصري |
|---|---|
| **[ملف الإقلاع السريع (`docs/AI_STUDIO_HANDOFF_BRIEF.md`)](docs/AI_STUDIO_HANDOFF_BRIEF.md)** | ملخص التشغيل السريع ونطاق المهام وحدود الأدلة |
| **[لقطة الحقيقة الخارجية (`docs/EXTERNAL_TRUTH_SNAPSHOT.json`)](docs/EXTERNAL_TRUTH_SNAPSHOT.json)** | سجل حالة GitHub CI (`Run 112` `9/9 PASS` على `9814b64d`، `235/235` Android) |
| **[المواصفة الحية (`docs/MIZANCOM_ERP360_LIVING_SPEC.md`)](docs/MIZANCOM_ERP360_LIVING_SPEC.md)** | مصفوفة الوحدات `M01..M60` وبيان الـ `33` وحدة للويب `V1.0` |
| **[القرار المعماري الأعلى (`ADR-023`)](docs/v2_migration/ADR_023_DUAL_NATIVE_UNIFIED_ARCHITECTURE.md)** | الدستور المعماري المجمّد (`Dual-Native`) |
| **[المواصفة الموحدة العليا (`MIZAN_MASTER_SPEC_V2_0_UNIFIED.md`)](docs/unified_spec/MIZAN_MASTER_SPEC_V2_0_UNIFIED.md)** | الضوابط المحاسبية والأمنية التفصيلية والوسائط |

---

## أوامر التحقق والبناء المحلية

> **ملاحظة صدق دليلي:** الأوامر المحلية تثبت الحالة على الجهاز المحلي فقط؛ بينما تبقى بوابات `GitHub Actions CI (PG16/17 + Android + Web E2E)` و`Staging` و`DEVICE_VERIFIED` خاضعة للتحقق المستقل.

```bash
# 1. تطبيق الويب (web-app: React + TypeScript + Vite PWA)
npm --prefix web-app run typecheck
npm --prefix web-app run test
npm --prefix web-app run build

# 2. النواة الخلفية الموحدة (backend-core: Node.js + TypeScript)
npm --prefix backend-core run typecheck
npm --prefix backend-core run build
npm --prefix backend-core run sql:audit
npm --prefix backend-core run openapi:generate
npm --prefix backend-core run test
npm --prefix backend-core run test:pg

# 3. تطبيق Android (يتطلب JDK + Android SDK في CI أو محلياً)
./gradlew :app:assembleDebug :app:testDebugUnitTest
```
