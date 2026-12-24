# MIZANCOM ERP360 — E1 & E2 Closure Evidence Matrix (`V1.0 Universal`)

- **آخر نجاح CI كامل (`CI_VERIFIED`):** GitHub Actions **Run 125** (`51462516021`) على `03e434c86fc066d3da895075bccc6a85fce252c7` (`10/10 SUCCESS`, `0 P0`).
- **آخر تشغيل CI مكتمل مرصود:** GitHub Actions **Run 126** (`51467025765`) على `2000b1d1ba0a25148ee09ae7c5048561c14cd2d3` — **`9/10 FAILURE`** (نجحت `PG16`, `PG17`, `Docker 23`, `Android + Room v8`, `O2C`, `P2P`, `Web`, `Mobile Viewport`, `Firestore Emulator`؛ وفشلت فقط `Real Browser Batch 3 Final V1.0 E2E` عند `e2e/batch3-browser-e2e.mjs:1634` بسبب `undefined.trim()` في `GovernanceRbacView.tsx:57`).
- **الحالة الحالية:** تعديل جراحي معلّق لمراجعة المالك قبل الدفع وتشغيل **`Run 127`** (التحقق داخل VM: `sql:audit` و`node --check` ناجحان؛ أمّا `npm ci`/`Docker PG`/`Playwright` فمحجوبة داخل VM بتقييد الشبكة عن `registry.npmjs.org` و`registry-1.docker.io`).
- **الثوابت المجمّدة:** `ADR-023` (`FROZEN`) | `ADR-024/025` (`DRAFT`) | `TD-06` (`OPEN`) | `Room v8` (`8.json`) = `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` | `23` ترحيلاً (`0001..0023`) | `135` جدول `FORCE RLS` | `187` صلاحية قياسية.

---

## 1. معجم التصنيف الصادق
| التصنيف | المعنى |
|---|---|
| `CODE_PRESENT` | شيفرة/اختبار موجود على القرص بانتظار المراجعة أو تشغيل CI (Run 127) |
| `TEST_VERIFIED` | مثبت عبر اختبارات آلية (Unit / PG16+PG17 / Static Audit) في Run 125/126 |
| `INTEGRATION_VERIFIED` | مثبت عبر Playwright Browser E2E حقيقي (`Chromium -> Vite -> node:http -> PostgreSQL -> Reload`) في **Run 125/126** |
| `NOT_VERIFIED` / `BLOCKED` | لم يُثبت بعد في CI المستهدف (`Run 127`) أو محجوب في VM/Staging/Device/Prod |

---

## 2. مصفوفة موجة `E1` (الوحدتان + المحاور الثمانية للتأسيس المشترك)

| البند | UI | Logic | REST | PostgreSQL | Financial Effect | Permissions/RLS | Audit | Browser E2E |
|---|---|---|---|---|---|---|---|---|
| **`M48` استوديو التكوين والأدوار** | `TEST_VERIFIED` (`ConfigurationStudioView.tsx:141,1049-1150`) | `TEST_VERIFIED` (`pg-universal-foundation-repo.ts:73`) | `TEST_VERIFIED` (`universal-foundation-routes.ts:181,244,264`) | `TEST_VERIFIED` (`0022_e1_universal_foundation.sql:87`) | `CODE_PRESENT` (إعدادات/أدوار بلا ترحيل مالي) | `TEST_VERIFIED` (`permissions.ts:37`, `PLATFORM` 403) | `TEST_VERIFIED` (`configuration.upsert` — `pg-universal-foundation-repo.ts:1068`) | `NOT_VERIFIED` *(تحديث فعلي `STANDARD -> EXTENDED_UNIVERSAL` في `batch3-browser-e2e.mjs:1912` بانتظار Run 127)* |
| **`M55` — كتابة التدقيق (`Audit Write Persistence`)** | — (يكتب خادمياً تلقائياً) | `TEST_VERIFIED` (`pg-repository.ts` + `fn_append_audit_log`) | `TEST_VERIFIED` (جميع أوامر الكتابة الملتزمة) | `TEST_VERIFIED` (`0002_accounting_core_and_append_only.sql:273`) | `CODE_PRESENT` (Append-Only Audit) | `TEST_VERIFIED` (`FORCE RLS`, منع `INSERT/UPDATE/DELETE/TRUNCATE`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:2002` — Run 125) | `INTEGRATION_VERIFIED` (`audit_logs` في O2C/P2P/Batch3 — Run 125/126) |
| **`M55` — قراءة التدقيق وواجهة الحوكمة (`Audit Read REST / Governance UI`)** | `CODE_PRESENT` (`GovernanceRbacView.tsx:41-59,278`, فشل في Run 126 عند `:57` وصحح في `mizanApiClient.ts:164-200,1476-1525`) | `CODE_PRESENT` (`normalizeAuditEventRecord` في `mizanApiClient.ts:184`, `pg-repository.ts:2046`) | `TEST_VERIFIED` (`app.ts:1007`, `wave3-v1-operational-closure.test.ts:639`) | `TEST_VERIFIED` (`0002:273` + `countAuditEvents`) | `CODE_PRESENT` (قراءة غير مالية) | `TEST_VERIFIED` (`audit_event.read`, `FORCE RLS`) | `TEST_VERIFIED` (`audit-events-wire-normalization.test.ts`) | `NOT_VERIFIED` *(أُضيف عرض/بحث/تصفح `GovernanceRbacView` في `batch3-browser-e2e.mjs:1961` بانتظار Run 127)* |

### المحاور الثمانية للتأسيس المشترك (`E1` — `0022_e1_universal_foundation.sql`)
| المحور | المرجع البرمجي الفعلي | حالة PostgreSQL/CI (Run 125/126) | حالة Browser E2E |
|---|---|---|---|
| 1. التكوين الهرمي (`Platform/Workspace/AE/Site`) | `universal-foundation-routes.ts:244,264` · `0022:87` | `TEST_VERIFIED` (`PG16/17`) | `NOT_VERIFIED` *(تبديل فعلي `STANDARD -> EXTENDED_UNIVERSAL` بانتظار Run 127)* |
| 2. السجل الوظيفي المعياري (`60` وحدة + 6 محاور صلاحية) | `universal-foundation-routes.ts:181` · `0023` | `TEST_VERIFIED` (`PG16/17`) | `NOT_VERIFIED` *(مضاف بانتظار Run 127)* |
| 3. دفتر الحصص والحجز الذري (`BIGINT + Idempotency`) | `pg-universal-foundation-repo.ts:1232,1374` | `TEST_VERIFIED` (`PG16/17`) | `NOT_VERIFIED` |
| 4. الحقول المخصصة المحددة النوع و`PII` | `universal-foundation-routes.ts:450` · `0022:265` | `TEST_VERIFIED` (`PG16/17`) | `NOT_VERIFIED` |
| 5. محرك القواعد التعريفي (`AST Allowlist`) | `pg-universal-foundation-repo.ts:1696` | `TEST_VERIFIED` (`PG16/17`) | `NOT_VERIFIED` |
| 6. حزم الامتثال الاختيارية (`ZATCA` معطّل افتراضياً) | `pg-universal-foundation-repo.ts:1832` | `TEST_VERIFIED` (`PG16/17`) | `NOT_VERIFIED` |
| 7. هوية الأجهزة (`ECDSA P-256 / SHA-256`) | `pg-universal-foundation-repo.ts:1914,2142` | `TEST_VERIFIED` (`PG16/17`) | `NOT_VERIFIED` |
| 8. الصلاحيات (`187` مفتاحاً) + `audit_logs` + `409` Fail-Closed | `permissions.ts:97` · `wave-e1-universal-foundation.pg.test.ts:162` | `TEST_VERIFIED` (`PG16/17`) | `INTEGRATION_VERIFIED` (الكتابة في Run 125؛ واجهة القراءة بانتظار Run 127) |

---

## 3. مصفوفة موجة `E2` الكاملة (جميع الوحدات الـ `17`)

| الوحدة | UI | Logic | REST | PostgreSQL | Financial Effect | Permissions/RLS | Audit | Browser E2E |
|---|---|---|---|---|---|---|---|---|
| **`M01` الأستاذ العام** | `TEST_VERIFIED` (`JournalLedgerView.tsx:66`) | `TEST_VERIFIED` (`pg-repository.ts:561`) | `TEST_VERIFIED` (`app.ts:441`) | `TEST_VERIFIED` (`0002:123`) | `INTEGRATION_VERIFIED` (توازن `0.00`) | `TEST_VERIFIED` (`journal_entry.*`) | `INTEGRATION_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:1540` — Run 125) |
| **`M02` شجرة الحسابات** | `TEST_VERIFIED` (`ChartOfAccountsView.tsx:60`) | `TEST_VERIFIED` (`v1-closure-routes.ts:174`) | `TEST_VERIFIED` (`v1-closure-routes.ts:174`) | `TEST_VERIFIED` (`0002:72`) | `CODE_PRESENT` (حسابات/خرائط ترحيل) | `TEST_VERIFIED` (`account.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:399` — Run 125) |
| **`M03` اليوميات والفترات** | `TEST_VERIFIED` (`JournalLedgerView.tsx:485`) | `TEST_VERIFIED` (`pg-e2-repository.ts:302`) | `TEST_VERIFIED` (`e2-routes.ts:116`) | `TEST_VERIFIED` (`0023:94`) | `INTEGRATION_VERIFIED` (`annual-close` + `GEN-E2E`) | `TEST_VERIFIED` (`journal.*`, `fiscal_period.*`) | `INTEGRATION_VERIFIED` (`fiscal_period.lock/annual_close`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:288,1850` — Run 125) |
| **`M04` العملاء** | `TEST_VERIFIED` (`O2cWorkspaceView.tsx:200`) | `TEST_VERIFIED` (`o2c-routes.ts:179`) | `TEST_VERIFIED` (`o2c-routes.ts:179`) | `TEST_VERIFIED` (`0003:16`) | `CODE_PRESENT` (بيانات طرف/حد ائتمان) | `TEST_VERIFIED` (`party_link.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:613` — Run 125/126) |
| **`M05` الموردون** | `TEST_VERIFIED` (`P2pInventoryWorkspaceView.tsx:165`) | `TEST_VERIFIED` (`p2p-routes.ts:184`) | `TEST_VERIFIED` (`p2p-routes.ts:184`) | `TEST_VERIFIED` (`0003:16`) | `CODE_PRESENT` (بيانات طرف/شروط دفع) | `TEST_VERIFIED` (`party_link.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`p2p-browser-e2e.mjs:705` — Run 125/126) |
| **`M06` الأطراف الموحدة** | `TEST_VERIFIED` (`UnifiedPartiesView.tsx:241`) | `TEST_VERIFIED` (`pg-e2-repository.ts:571`) | `TEST_VERIFIED` (`e2-routes.ts:203`) | `TEST_VERIFIED` (`0003:16`) | `TEST_VERIFIED` (`409 BASE_CURRENCY_NOT_CONFIGURED`) | `TEST_VERIFIED` (`party_identity.*`, Tenant B = `0`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:1875` — Run 125) |
| **`M10` فواتير المبيعات** | `TEST_VERIFIED` (`O2cWorkspaceView.tsx:200`) | `TEST_VERIFIED` (`o2c-routes.ts:604`) | `TEST_VERIFIED` (`o2c-routes.ts:604`) | `TEST_VERIFIED` (`0004:7`) | `INTEGRATION_VERIFIED` (AR/Revenue/COGS) | `TEST_VERIFIED` (`sales_invoice.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:713` — Run 125/126) |
| **`M12` مرتجعات المبيعات** | `TEST_VERIFIED` (`O2cWorkspaceView.tsx:200`) | `TEST_VERIFIED` (`o2c-routes.ts:723`) | `TEST_VERIFIED` (`o2c-routes.ts:723`) | `TEST_VERIFIED` (`0008:188`) | `INTEGRATION_VERIFIED` (عكس ذمم/مخزون) | `TEST_VERIFIED` (`sales_return.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:765` — Run 125/126) |
| **`M25` الصناديق النقدية** | `TEST_VERIFIED` (`TreasuryBankReconView.tsx:78`) | `TEST_VERIFIED` (`batch3-routes.ts:190`) | `TEST_VERIFIED` (`batch3-routes.ts:190`) | `TEST_VERIFIED` (`0008:400`) | `INTEGRATION_VERIFIED` (`CASH variance = 0`) | `TEST_VERIFIED` (`cash_account.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:920` — Run 125) |
| **`M26` تحويلات الخزينة والعملات** | `TEST_VERIFIED` (`TreasuryBankReconView.tsx:78`) | `TEST_VERIFIED` (`batch3-routes.ts:254`) | `TEST_VERIFIED` (`batch3-routes.ts:254`) | `TEST_VERIFIED` (`0015:232`) | `INTEGRATION_VERIFIED` (`fx-reval +15000`) | `TEST_VERIFIED` (`treasury_transfer.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:1067,1497` — Run 125) |
| **`M27` الحسابات البنكية** | `TEST_VERIFIED` (`TreasuryBankReconView.tsx:78`) | `TEST_VERIFIED` (`batch3-routes.ts:222`) | `TEST_VERIFIED` (`batch3-routes.ts:222`) | `TEST_VERIFIED` (`0008:414`) | `INTEGRATION_VERIFIED` (`CASH/Bank = 0`) | `TEST_VERIFIED` (`bank_account.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:930` — Run 125) |
| **`M28` سندات القبض والصرف** | `TEST_VERIFIED` (`O2cWorkspaceView.tsx:200`) | `TEST_VERIFIED` (`o2c-routes.ts:840`) | `TEST_VERIFIED` (`o2c-routes.ts:840`) | `TEST_VERIFIED` (`0004:74`, `0008:429`) | `INTEGRATION_VERIFIED` (نقدية/ذمم) | `TEST_VERIFIED` (`cash_receipt.*`, `payment.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:832`, `p2p-browser-e2e.mjs:1069` — Run 125/126) |
| **`M29` التسوية البنكية** | `TEST_VERIFIED` (`TreasuryBankReconView.tsx:78`) | `TEST_VERIFIED` (`batch3-routes.ts:383`) | `TEST_VERIFIED` (`batch3-routes.ts:383`) | `TEST_VERIFIED` (`0008:475`) | `INTEGRATION_VERIFIED` (مطابقة كشف البنك) | `TEST_VERIFIED` (`bank_reconciliation.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:1217` — Run 125) |
| **`M30` تخصيص المدفوعات** | `CODE_PRESENT` (ضمن O2C/P2P) | `TEST_VERIFIED` (`o2c-routes.ts:959`) | `TEST_VERIFIED` (`o2c-routes.ts:959`) | `TEST_VERIFIED` (`0004:105`) | `INTEGRATION_VERIFIED` (تسوية فواتير) | `TEST_VERIFIED` (`allocation.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:861`, `p2p-browser-e2e.mjs:1068` — Run 125/126) |
| **`M31` الذمم والأعمار (AR/AP)** | `TEST_VERIFIED` (`ReconciliationView`) | `TEST_VERIFIED` (`v1-closure-routes.ts:426`) | `TEST_VERIFIED` (`v1-closure-routes.ts:426`) | `TEST_VERIFIED` (`0008:629`) | `INTEGRATION_VERIFIED` (`AR/AP variance = 0`) | `TEST_VERIFIED` (`report.aging.read`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:883`, `batch3-browser-e2e.mjs:1836` — Run 125) |
| **`M45` الاعتمادات (`Maker-Checker`)** | `TEST_VERIFIED` (`ApprovalsInboxView.tsx:113`) | `TEST_VERIFIED` (`pg-v1-closure-repository.ts:2732`) | `TEST_VERIFIED` (`v1-closure-routes.ts:521,622`) | `TEST_VERIFIED` (`0004:137`) | `CODE_PRESENT` (يفوّض للخدمة الأصلية) | `TEST_VERIFIED` (`approval.*`, `403` + `409 SELF_APPROVAL_FORBIDDEN`) | `TEST_VERIFIED` (`approval.approved`) | `NOT_VERIFIED` *(مسار `403` + `409 SELF_APPROVAL_FORBIDDEN` + Checker UI في `batch3-browser-e2e.mjs:1633` بانتظار Run 127)* |
| **`M52` التقارير وميزان المراجعة** | `TEST_VERIFIED` (`FinancialReportsView.tsx:50`) | `TEST_VERIFIED` (`pg-batch3-reports-repo.ts:11`, `mizanApiClient.ts:96`) | `TEST_VERIFIED` (`batch3-routes.ts:1266`) | `TEST_VERIFIED` (`0005:110`) | `INTEGRATION_VERIFIED` (`TB/BS/CF BALANCED`) | `TEST_VERIFIED` (`report.financial.read`) | `INTEGRATION_VERIFIED` (`export.csv`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:1783` — Run 125) |

---

## 4. فصل بيئات الإثبات بأمانة
- **`CI_VERIFIED` (Run 125 — `51462516021` — `10/10 SUCCESS`):** `PG16`, `PG17`, `Batch 3` (مع `M03/M06` و`Audit Write Persistence` و`0.00` variance)، `O2C`, `P2P`, `Docker 23`, `Android + Room v8`, `Web`, `Mobile Viewport`, `Firestore Emulator`.
- **آخر تشغيل CI مكتمل (`Run 126` — `51467025765` — `9/10 FAILURE`):** نجحت `9` وظائف وفشلت `Real Browser Batch 3 Final V1.0 E2E` عند `e2e/batch3-browser-e2e.mjs:1634` بسبب عدم تطابق عقد `/audit-events` (`undefined.trim()`).
- **معلّق لمراجعة المالك (`Run 127`):** إصلاح `normalizeAuditEventRecord` في `mizanApiClient.ts:164-200,1476-1525` + اختبار العقد + إثباتات `M55/M45/M48` في `batch3-browser-e2e.mjs`.
- **`BLOCKED` في VM / `NOT_VERIFIED`:** `npm ci` (`registry.npmjs.org`) و`Docker PG` (`registry-1.docker.io`) محجوبان بشبكة VM؛ و`Run 127 CI`، `Staging`، `Live Firestore`، الجهاز الفيزيائي، الطابعة، والإنتاج غير متحقق منها.
