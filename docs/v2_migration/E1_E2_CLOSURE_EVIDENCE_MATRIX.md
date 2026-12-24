# MIZANCOM ERP360 — E1 & E2 Closure Evidence Matrix (V1.0 Universal)

- **Latest completed full CI:** GitHub Actions **Run 202** (`51666620130`) on PR head `a7c9006fc264be4af68fe92773b457e5cbf282e8` — **10/10 SUCCESS** (all ten jobs completed successfully).
- **PR state at this snapshot:** PR #2 is OPEN, base `main` at `c6d36416260337882f6e777e53906766ab81ffcf`, head `feat/e1-functional-closure` at `a7c9006fc264be4af68fe92773b457e5cbf282e8`; it has not yet been merged.
- **Migration / security baseline proven by Run 202:** Docker runtime contains **24** migrations (`0001..0024`); PostgreSQL E1/E2 test reports **139 FORCE RLS tables**; canonical permissions remain **187** with no permission 188.
- **Run 202 integration evidence:** Batch 3 completed with M03/M06/M45/M48/M55 persistence and 0.00 AR/AP/INVENTORY/CASH/FIXED_ASSETS variance; P2P & Inventory completed with 0.00 AP/INVENTORY/CASH/GRNI variance; CRM/Price Tiers and the existing recurring/installment UI subflow passed in Chromium.
- **Frozen governance / platform invariants:** ADR-023 `FROZEN`; ADR-024/025 `DRAFT`; TD-06 `OPEN`; Room v8 checksum `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`; no offline web ledger / IndexedDB / outbox; no floating-point money types.
- **Evidence rule:** CI on PR head is not a main-branch push result, VM proof, Staging/Live, device, or printer evidence. Those remain separate.

---

## 1. معجم التصنيف الصادق
| التصنيف | المعنى |
|---|---|
| `CODE_PRESENT` | الشيفرة أو الاختبار موجود؛ لا يُعد إغلاقاً دون دليل الاختبار المستهدف |
| `TEST_VERIFIED` | مثبت عبر اختبارات آلية (Unit / PG16+PG17 / Static Audit) في Run 202 |
| `INTEGRATION_VERIFIED` | مثبت عبر Playwright Browser E2E حقيقي (`Chromium -> Vite -> node:http -> PostgreSQL -> Reload`) في **Run 202** |
| `NOT_VERIFIED` / `BLOCKED` | لم يثبت بعد بالدليل المستهدف أو محجوب في VM/Staging/Device/Prod |

---

## 2. مصفوفة موجة `E1` (الوحدتان + المحاور الثمانية للتأسيس المشترك)

| البند | UI | Logic | REST | PostgreSQL | Financial Effect | Permissions/RLS | Audit | Browser E2E |
|---|---|---|---|---|---|---|---|---|
| **`M48` استوديو التكوين والأدوار** | `TEST_VERIFIED` (`ConfigurationStudioView.tsx:141,1049-1150`) | `TEST_VERIFIED` (`pg-universal-foundation-repo.ts:73`) | `TEST_VERIFIED` (`universal-foundation-routes.ts:181,244,264`) | `TEST_VERIFIED` (`0022_e1_universal_foundation.sql:87`) | `CODE_PRESENT` (إعدادات/أدوار بلا ترحيل مالي) | `TEST_VERIFIED` (`permissions.ts:37`, `PLATFORM` 403) | `TEST_VERIFIED` (`configuration.upsert` — `pg-universal-foundation-repo.ts:1068`) | `INTEGRATION_VERIFIED` (التحويل الفعلي `STANDARD -> EXTENDED_UNIVERSAL` في Browser E2E — Run 202) |
| **`M55` — كتابة التدقيق (`Audit Write Persistence`)** | — (يكتب خادمياً تلقائياً) | `TEST_VERIFIED` (`pg-repository.ts` + `fn_append_audit_log`) | `TEST_VERIFIED` (جميع أوامر الكتابة الملتزمة) | `TEST_VERIFIED` (`0002_accounting_core_and_append_only.sql:273`) | `CODE_PRESENT` (Append-Only Audit) | `TEST_VERIFIED` (`FORCE RLS`, منع `INSERT/UPDATE/DELETE/TRUNCATE`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:2002` — Run 202) | `INTEGRATION_VERIFIED` (`audit_logs` في O2C/P2P/Batch3 — Run 202) |
| **`M55` — قراءة التدقيق وواجهة الحوكمة (`Audit Read REST / Governance UI`)** | `CODE_PRESENT` (`GovernanceRbacView.tsx:41-59,278`, فشل سابقاً في Run 126 عند `:57` وصُحح في `mizanApiClient.ts:164-200,1476-1525`) | `CODE_PRESENT` (`normalizeAuditEventRecord` في `mizanApiClient.ts:184`, `pg-repository.ts:2046`) | `TEST_VERIFIED` (`app.ts:1007`, `wave3-v1-operational-closure.test.ts:639`) | `TEST_VERIFIED` (`0002:273` + `countAuditEvents`) | `CODE_PRESENT` (قراءة غير مالية) | `TEST_VERIFIED` (`audit_event.read`, `FORCE RLS`) | `TEST_VERIFIED` (`audit-events-wire-normalization.test.ts`) | `INTEGRATION_VERIFIED` (عرض/بحث/تصفح/تصدير CSV في Browser E2E — Run 202) |

### المحاور الثمانية للتأسيس المشترك (`E1` — `0022_e1_universal_foundation.sql`)
| المحور | المرجع البرمجي الفعلي | حالة PostgreSQL/CI (Run 202) | حالة Browser E2E |
|---|---|---|---|
| 1. التكوين الهرمي (`Platform/Workspace/AE/Site`) | `universal-foundation-routes.ts:244,264` · `0022:87` | `TEST_VERIFIED` (`PG16/17`) | `INTEGRATION_VERIFIED` (التبديل الفعلي `STANDARD -> EXTENDED_UNIVERSAL` — Run 202) |
| 2. السجل الوظيفي المعياري (`60` وحدة + 6 محاور صلاحية) | `universal-foundation-routes.ts:181` · `0023` | `TEST_VERIFIED` (`PG16/17`) | `INTEGRATION_VERIFIED` (عرض السجل الوظيفي المعياري — Run 202) |
| 3. دفتر الحصص والحجز الذري (`BIGINT + Idempotency`) | `pg-universal-foundation-repo.ts:1232,1374` | `TEST_VERIFIED` (`PG16/17`) | `NOT_VERIFIED` |
| 4. الحقول المخصصة المحددة النوع و`PII` | `universal-foundation-routes.ts:450` · `0022:265` | `TEST_VERIFIED` (`PG16/17`) | `NOT_VERIFIED` |
| 5. محرك القواعد التعريفي (`AST Allowlist`) | `pg-universal-foundation-repo.ts:1696` | `TEST_VERIFIED` (`PG16/17`) | `NOT_VERIFIED` |
| 6. حزم الامتثال الاختيارية (`ZATCA` معطّل افتراضياً) | `pg-universal-foundation-repo.ts:1832` | `TEST_VERIFIED` (`PG16/17`) | `NOT_VERIFIED` |
| 7. هوية الأجهزة (`ECDSA P-256 / SHA-256`) | `pg-universal-foundation-repo.ts:1914,2142` | `TEST_VERIFIED` (`PG16/17`) | `NOT_VERIFIED` |
| 8. الصلاحيات (`187` مفتاحاً) + `audit_logs` + `409` Fail-Closed | `permissions.ts:97` · `wave-e1-universal-foundation.pg.test.ts:162` | `TEST_VERIFIED` (`PG16/17`) | `INTEGRATION_VERIFIED` (الكتابة وقراءة واجهة التدقيق — Run 202) |

---

## 3. مصفوفة موجة `E2` الكاملة (جميع الوحدات الـ `17`)

| الوحدة | UI | Logic | REST | PostgreSQL | Financial Effect | Permissions/RLS | Audit | Browser E2E |
|---|---|---|---|---|---|---|---|---|
| **`M01` الأستاذ العام** | `TEST_VERIFIED` (`JournalLedgerView.tsx:66`) | `TEST_VERIFIED` (`pg-repository.ts:561`) | `TEST_VERIFIED` (`app.ts:441`) | `TEST_VERIFIED` (`0002:123`) | `INTEGRATION_VERIFIED` (توازن `0.00`) | `TEST_VERIFIED` (`journal_entry.*`) | `INTEGRATION_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:1540` — Run 202) |
| **`M02` شجرة الحسابات** | `TEST_VERIFIED` (`ChartOfAccountsView.tsx:60`) | `TEST_VERIFIED` (`v1-closure-routes.ts:174`) | `TEST_VERIFIED` (`v1-closure-routes.ts:174`) | `TEST_VERIFIED` (`0002:72`) | `CODE_PRESENT` (حسابات/خرائط ترحيل) | `TEST_VERIFIED` (`account.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:399` — Run 202) |
| **`M03` اليوميات والفترات** | `TEST_VERIFIED` (`JournalLedgerView.tsx:485`) | `TEST_VERIFIED` (`pg-e2-repository.ts:302`) | `TEST_VERIFIED` (`e2-routes.ts:116`) | `TEST_VERIFIED` (`0023:94`) | `INTEGRATION_VERIFIED` (`annual-close` + `GEN-E2E`) | `TEST_VERIFIED` (`journal.*`, `fiscal_period.*`) | `INTEGRATION_VERIFIED` (`fiscal_period.lock/annual_close`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:288,1850` — Run 202) |
| **`M04` العملاء** | `TEST_VERIFIED` (`O2cWorkspaceView.tsx:200`) | `TEST_VERIFIED` (`o2c-routes.ts:179`) | `TEST_VERIFIED` (`o2c-routes.ts:179`) | `TEST_VERIFIED` (`0003:16`) | `CODE_PRESENT` (بيانات طرف/حد ائتمان) | `TEST_VERIFIED` (`party_link.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:613` — Run 202) |
| **`M05` الموردون** | `TEST_VERIFIED` (`P2pInventoryWorkspaceView.tsx:165`) | `TEST_VERIFIED` (`p2p-routes.ts:184`) | `TEST_VERIFIED` (`p2p-routes.ts:184`) | `TEST_VERIFIED` (`0003:16`) | `CODE_PRESENT` (بيانات طرف/شروط دفع) | `TEST_VERIFIED` (`party_link.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`p2p-browser-e2e.mjs:705` — Run 202) |
| **`M06` الأطراف الموحدة** | `TEST_VERIFIED` (`UnifiedPartiesView.tsx:241`) | `TEST_VERIFIED` (`pg-e2-repository.ts:571`) | `TEST_VERIFIED` (`e2-routes.ts:203`) | `TEST_VERIFIED` (`0003:16`) | `TEST_VERIFIED` (`409 BASE_CURRENCY_NOT_CONFIGURED`) | `TEST_VERIFIED` (`party_identity.*`, Tenant B = `0`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:1875` — Run 202) |
| **`M10` فواتير المبيعات** | `TEST_VERIFIED` (`O2cWorkspaceView.tsx:200`) | `TEST_VERIFIED` (`o2c-routes.ts:604`) | `TEST_VERIFIED` (`o2c-routes.ts:604`) | `TEST_VERIFIED` (`0004:7`) | `INTEGRATION_VERIFIED` (AR/Revenue/COGS) | `TEST_VERIFIED` (`sales_invoice.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:713` — Run 202) |
| **`M12` مرتجعات المبيعات** | `TEST_VERIFIED` (`O2cWorkspaceView.tsx:200`) | `TEST_VERIFIED` (`o2c-routes.ts:723`) | `TEST_VERIFIED` (`o2c-routes.ts:723`) | `TEST_VERIFIED` (`0008:188`) | `INTEGRATION_VERIFIED` (عكس ذمم/مخزون) | `TEST_VERIFIED` (`sales_return.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:765` — Run 202) |
| **`M25` الصناديق النقدية** | `TEST_VERIFIED` (`TreasuryBankReconView.tsx:78`) | `TEST_VERIFIED` (`batch3-routes.ts:190`) | `TEST_VERIFIED` (`batch3-routes.ts:190`) | `TEST_VERIFIED` (`0008:400`) | `INTEGRATION_VERIFIED` (`CASH variance = 0`) | `TEST_VERIFIED` (`cash_account.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:920` — Run 202) |
| **`M26` تحويلات الخزينة والعملات** | `TEST_VERIFIED` (`TreasuryBankReconView.tsx:78`) | `TEST_VERIFIED` (`batch3-routes.ts:254`) | `TEST_VERIFIED` (`batch3-routes.ts:254`) | `TEST_VERIFIED` (`0015:232`) | `INTEGRATION_VERIFIED` (`fx-reval +15000`) | `TEST_VERIFIED` (`treasury_transfer.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:1067,1497` — Run 202) |
| **`M27` الحسابات البنكية** | `TEST_VERIFIED` (`TreasuryBankReconView.tsx:78`) | `TEST_VERIFIED` (`batch3-routes.ts:222`) | `TEST_VERIFIED` (`batch3-routes.ts:222`) | `TEST_VERIFIED` (`0008:414`) | `INTEGRATION_VERIFIED` (`CASH/Bank = 0`) | `TEST_VERIFIED` (`bank_account.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:930` — Run 202) |
| **`M28` سندات القبض والصرف** | `TEST_VERIFIED` (`O2cWorkspaceView.tsx:200`) | `TEST_VERIFIED` (`o2c-routes.ts:840`) | `TEST_VERIFIED` (`o2c-routes.ts:840`) | `TEST_VERIFIED` (`0004:74`, `0008:429`) | `INTEGRATION_VERIFIED` (نقدية/ذمم) | `TEST_VERIFIED` (`cash_receipt.*`, `payment.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:832`, `p2p-browser-e2e.mjs:1069` — Run 202) |
| **`M29` التسوية البنكية** | `TEST_VERIFIED` (`TreasuryBankReconView.tsx:78`) | `TEST_VERIFIED` (`batch3-routes.ts:383`) | `TEST_VERIFIED` (`batch3-routes.ts:383`) | `TEST_VERIFIED` (`0008:475`) | `INTEGRATION_VERIFIED` (مطابقة كشف البنك) | `TEST_VERIFIED` (`bank_reconciliation.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:1217` — Run 202) |
| **`M30` تخصيص المدفوعات** | `CODE_PRESENT` (ضمن O2C/P2P) | `TEST_VERIFIED` (`o2c-routes.ts:959`) | `TEST_VERIFIED` (`o2c-routes.ts:959`) | `TEST_VERIFIED` (`0004:105`) | `INTEGRATION_VERIFIED` (تسوية فواتير) | `TEST_VERIFIED` (`allocation.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:861`, `p2p-browser-e2e.mjs:1068` — Run 202) |
| **`M31` الذمم والأعمار (AR/AP)** | `TEST_VERIFIED` (`ReconciliationView`) | `TEST_VERIFIED` (`v1-closure-routes.ts:426`) | `TEST_VERIFIED` (`v1-closure-routes.ts:426`) | `TEST_VERIFIED` (`0008:629`) | `INTEGRATION_VERIFIED` (`AR/AP variance = 0`) | `TEST_VERIFIED` (`report.aging.read`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:883`, `batch3-browser-e2e.mjs:1836` — Run 202) |
| **`M45` الاعتمادات (`Maker-Checker`)** | `TEST_VERIFIED` (`ApprovalsInboxView.tsx:113`) | `TEST_VERIFIED` (`pg-v1-closure-repository.ts:2732`) | `TEST_VERIFIED` (`v1-closure-routes.ts:521,622`) | `TEST_VERIFIED` (`0004:137`) | `CODE_PRESENT` (يفوّض للخدمة الأصلية) | `TEST_VERIFIED` (`approval.*`, `403` + `409 SELF_APPROVAL_FORBIDDEN`) | `TEST_VERIFIED` (`approval.approved`) | `INTEGRATION_VERIFIED` (اختبار Maker-Checker وواجهة Checker أعيد تشغيله ضمن Browser Batch 3 — Run 202) |
| **`M52` التقارير وميزان المراجعة** | `TEST_VERIFIED` (`FinancialReportsView.tsx:50`) | `TEST_VERIFIED` (`pg-batch3-reports-repo.ts:11`, `mizanApiClient.ts:96`) | `TEST_VERIFIED` (`batch3-routes.ts:1266`) | `TEST_VERIFIED` (`0005:110`) | `INTEGRATION_VERIFIED` (`TB/BS/CF BALANCED`) | `TEST_VERIFIED` (`report.financial.read`) | `INTEGRATION_VERIFIED` (`export.csv`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:1783` — Run 202) |

---

## 4. فصل بيئات الإثبات بأمانة

- **CI_VERIFIED — Run 202 (`51666620130`, tested SHA `a7c9006fc264be4af68fe92773b457e5cbf282e8`, 10/10 SUCCESS):** Web PWA, Android/Room v8, PostgreSQL 17, Docker runtime/migrator, Browser Batch 3, Browser O2C, Browser Mobile/Tablet, Firestore Emulator, Browser P2P/Inventory, PostgreSQL 16 — all successful.
- **PostgreSQL / Docker details:** PostgreSQL 16 and 17 jobs passed; Docker runtime preserved and verified all 24 migrations; live PostgreSQL test reported 139 FORCE RLS tables. The Run 202 logs contain the tested suite's pass/fail summaries; no current VM run is claimed here.
- **Browser reconciliation evidence:** Batch 3 reports 0.00 AR/AP/INVENTORY/CASH/FIXED_ASSETS variance; P2P/Inventory reports 0.00 AP/INVENTORY/CASH/GRNI variance; O2C suite passed its full cycle.
- **Limited E3 evidence:** `E3_CRM_PRICE_TIERS_BROWSER_E2E=PASS` proves CRM/price-tier CRUD, REST persistence, PostgreSQL, audit, and reload. `E3_M13_RECURRING_INSTALLMENTS_BROWSER_E2E=PASS` proves only UI template/schedule create/list/partial-pay persistence and audit. Neither proves the full M07/M13/M14 accounting workflows.
- **Open E3 gaps:** M07 quotation lines/revisions/line-copy; M13 occurrence generation and M28 cash/payment + allocation + GL; M14 PO lines, PO→GR matching and type-specific receipt accounting remain unclosed.
- **Governance:** PR #2 remains open/unmerged at the snapshot's tested SHA. `main` Branch Protection remains disabled by Owner decision; manual merge gate is latest-HEAD CI 10/10 + review.
- **NOT_VERIFIED:** main push CI after merge, current-SHA VM verification, Staging, Live Firestore, physical Android device, 80mm printer, and Production.

## 5. E3 partial status — do not promote to module closure

| Module | What Run 202 proves | What remains required for closure |
|---|---|---|
| **M07 — Quotations & Price Tiers + CRM** | CRM and Price Tier Browser CRUD with REST 201/200, PostgreSQL persistence, audit and reload. Existing quotation header lifecycle has PG coverage. | Quotation line persistence, sent-version immutability with explicit revisions, and atomic/idempotent accepted-line + snapshot copy into `sales_order_lines`. |
| **M13 — Recurring Billing & Installments** | Chromium UI create/list/partial-pay subflow, REST persistence, PostgreSQL and audit. | Automatic occurrence generation through invoice services, approval-safe draft lifecycle, M28 receipt/payment documents and allocations with reconciled GL; reject `sales_orders` payment source; recurring `journal_entry` stays disabled. |
| **M14 — Purchase Orders** | Existing header-level endpoints/state handling only; no module closure claim. | PO lines, PO→GR line linkage, partial receipts, concurrency-safe overreceipt 409, fail-closed account setup for service/expense/asset, stock/FIFO/GRNI and type-specific financial reconciliation. |

