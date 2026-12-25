# MIZANCOM ERP360 — E1 & E2 Closure Evidence Matrix (V1.0 Universal)

- **Latest completed full CI:** GitHub Actions **Run 214** (`51682138021`) on tested PR code HEAD `607ecbc41387d28bc46d3b16538bd82046eb1c05` — **10/10 SUCCESS**.
- **PR state at this snapshot:** PR #2 remains OPEN and unmerged; base `main` at `c6d36416260337882f6e777e53906766ab81ffcf`, head `feat/e1-functional-closure` at tested code SHA `607ecbc41387d28bc46d3b16538bd82046eb1c05`. This docs roll-forward is committed after Run 214 and requires its own CI run.
- **Migration / security baseline proven by Run 214:** SQL audit verifies **24** migrations (`0001..0024`) and **0 FLOAT/REAL/DOUBLE money types**; PostgreSQL tests report **139 FORCE RLS tables**; canonical permissions remain **187**, no permission 188.
- **PostgreSQL evidence:** PostgreSQL 16 and 17 each report backend suite **130/130** and live PostgreSQL suite **51/51**; static SQL audit passed on both.
- **Android evidence:** Debug APK and `:app:testDebugUnitTest` succeeded; Room v8 checksum matches `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.
- **Browser evidence:** Batch 3 variance 0.00 AR/AP/INVENTORY/CASH/FIXED_ASSETS; P2P/Inventory variance 0.00 AP/INVENTORY/CASH/GRNI; O2C, Mobile/Tablet, Firestore and Web jobs succeeded.
- **E3 limited proof:** CRM/Price Tier CRUD persisted through REST/PostgreSQL with audit/reload; M13 template/schedule create-list passes while schedule-only settlement returns 409 and DB remains unchanged; M07 quotation conversion and M14 direct PO receipt are fail-closed. A new PG16/PG17 negative test prevents cross-customer delivery billing.
- **Frozen invariants:** ADR-023 `FROZEN`; ADR-024/025 `DRAFT`; TD-06 `OPEN`; Room v8 checksum as above; Web remains Online-Only with no offline ledger/IndexedDB/Outbox.
- **Evidence boundary:** PR CI is not main push CI, VM proof, Staging/Live, device or printer evidence.

---

## 1. معجم التصنيف الصادق
| التصنيف | المعنى |
|---|---|
| `CODE_PRESENT` | الشيفرة أو الاختبار موجود؛ لا يُعد إغلاقاً دون دليل الاختبار المستهدف |
| `TEST_VERIFIED` | مثبت عبر اختبارات آلية (Unit / PG16+PG17 / Static Audit) في Run 214 |
| `INTEGRATION_VERIFIED` | مثبت عبر Playwright Browser E2E حقيقي (`Chromium -> Vite -> node:http -> PostgreSQL -> Reload`) في **Run 214** |
| `NOT_VERIFIED` / `BLOCKED` | لم يثبت بعد بالدليل المستهدف أو محجوب في VM/Staging/Device/Prod |

---

## 2. مصفوفة موجة `E1` (الوحدتان + المحاور الثمانية للتأسيس المشترك)

| البند | UI | Logic | REST | PostgreSQL | Financial Effect | Permissions/RLS | Audit | Browser E2E |
|---|---|---|---|---|---|---|---|---|
| **`M48` استوديو التكوين والأدوار** | `TEST_VERIFIED` (`ConfigurationStudioView.tsx:141,1049-1150`) | `TEST_VERIFIED` (`pg-universal-foundation-repo.ts:73`) | `TEST_VERIFIED` (`universal-foundation-routes.ts:181,244,264`) | `TEST_VERIFIED` (`0022_e1_universal_foundation.sql:87`) | `CODE_PRESENT` (إعدادات/أدوار بلا ترحيل مالي) | `TEST_VERIFIED` (`permissions.ts:37`, `PLATFORM` 403) | `TEST_VERIFIED` (`configuration.upsert` — `pg-universal-foundation-repo.ts:1068`) | `INTEGRATION_VERIFIED` (التحويل الفعلي `STANDARD -> EXTENDED_UNIVERSAL` في Browser E2E — Run 214) |
| **`M55` — كتابة التدقيق (`Audit Write Persistence`)** | — (يكتب خادمياً تلقائياً) | `TEST_VERIFIED` (`pg-repository.ts` + `fn_append_audit_log`) | `TEST_VERIFIED` (جميع أوامر الكتابة الملتزمة) | `TEST_VERIFIED` (`0002_accounting_core_and_append_only.sql:273`) | `CODE_PRESENT` (Append-Only Audit) | `TEST_VERIFIED` (`FORCE RLS`, منع `INSERT/UPDATE/DELETE/TRUNCATE`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:2002` — Run 214) | `INTEGRATION_VERIFIED` (`audit_logs` في O2C/P2P/Batch3 — Run 214) |
| **`M55` — قراءة التدقيق وواجهة الحوكمة (`Audit Read REST / Governance UI`)** | `CODE_PRESENT` (`GovernanceRbacView.tsx:41-59,278`, فشل سابقاً في Run 126 عند `:57` وصُحح في `mizanApiClient.ts:164-200,1476-1525`) | `CODE_PRESENT` (`normalizeAuditEventRecord` في `mizanApiClient.ts:184`, `pg-repository.ts:2046`) | `TEST_VERIFIED` (`app.ts:1007`, `wave3-v1-operational-closure.test.ts:639`) | `TEST_VERIFIED` (`0002:273` + `countAuditEvents`) | `CODE_PRESENT` (قراءة غير مالية) | `TEST_VERIFIED` (`audit_event.read`, `FORCE RLS`) | `TEST_VERIFIED` (`audit-events-wire-normalization.test.ts`) | `INTEGRATION_VERIFIED` (عرض/بحث/تصفح/تصدير CSV في Browser E2E — Run 214) |

### المحاور الثمانية للتأسيس المشترك (`E1` — `0022_e1_universal_foundation.sql`)
| المحور | المرجع البرمجي الفعلي | حالة PostgreSQL/CI (Run 214) | حالة Browser E2E |
|---|---|---|---|
| 1. التكوين الهرمي (`Platform/Workspace/AE/Site`) | `universal-foundation-routes.ts:244,264` · `0022:87` | `TEST_VERIFIED` (`PG16/17`) | `INTEGRATION_VERIFIED` (التبديل الفعلي `STANDARD -> EXTENDED_UNIVERSAL` — Run 214) |
| 2. السجل الوظيفي المعياري (`60` وحدة + 6 محاور صلاحية) | `universal-foundation-routes.ts:181` · `0023` | `TEST_VERIFIED` (`PG16/17`) | `INTEGRATION_VERIFIED` (عرض السجل الوظيفي المعياري — Run 214) |
| 3. دفتر الحصص والحجز الذري (`BIGINT + Idempotency`) | `pg-universal-foundation-repo.ts:1232,1374` | `TEST_VERIFIED` (`PG16/17`) | `NOT_VERIFIED` |
| 4. الحقول المخصصة المحددة النوع و`PII` | `universal-foundation-routes.ts:450` · `0022:265` | `TEST_VERIFIED` (`PG16/17`) | `NOT_VERIFIED` |
| 5. محرك القواعد التعريفي (`AST Allowlist`) | `pg-universal-foundation-repo.ts:1696` | `TEST_VERIFIED` (`PG16/17`) | `NOT_VERIFIED` |
| 6. حزم الامتثال الاختيارية (`ZATCA` معطّل افتراضياً) | `pg-universal-foundation-repo.ts:1832` | `TEST_VERIFIED` (`PG16/17`) | `NOT_VERIFIED` |
| 7. هوية الأجهزة (`ECDSA P-256 / SHA-256`) | `pg-universal-foundation-repo.ts:1914,2142` | `TEST_VERIFIED` (`PG16/17`) | `NOT_VERIFIED` |
| 8. الصلاحيات (`187` مفتاحاً) + `audit_logs` + `409` Fail-Closed | `permissions.ts:97` · `wave-e1-universal-foundation.pg.test.ts:162` | `TEST_VERIFIED` (`PG16/17`) | `INTEGRATION_VERIFIED` (الكتابة وقراءة واجهة التدقيق — Run 214) |

---

## 3. مصفوفة موجة `E2` الكاملة (جميع الوحدات الـ `17`)

| الوحدة | UI | Logic | REST | PostgreSQL | Financial Effect | Permissions/RLS | Audit | Browser E2E |
|---|---|---|---|---|---|---|---|---|
| **`M01` الأستاذ العام** | `TEST_VERIFIED` (`JournalLedgerView.tsx:66`) | `TEST_VERIFIED` (`pg-repository.ts:561`) | `TEST_VERIFIED` (`app.ts:441`) | `TEST_VERIFIED` (`0002:123`) | `INTEGRATION_VERIFIED` (توازن `0.00`) | `TEST_VERIFIED` (`journal_entry.*`) | `INTEGRATION_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:1540` — Run 214) |
| **`M02` شجرة الحسابات** | `TEST_VERIFIED` (`ChartOfAccountsView.tsx:60`) | `TEST_VERIFIED` (`v1-closure-routes.ts:174`) | `TEST_VERIFIED` (`v1-closure-routes.ts:174`) | `TEST_VERIFIED` (`0002:72`) | `CODE_PRESENT` (حسابات/خرائط ترحيل) | `TEST_VERIFIED` (`account.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:399` — Run 214) |
| **`M03` اليوميات والفترات** | `TEST_VERIFIED` (`JournalLedgerView.tsx:485`) | `TEST_VERIFIED` (`pg-e2-repository.ts:302`) | `TEST_VERIFIED` (`e2-routes.ts:116`) | `TEST_VERIFIED` (`0023:94`) | `INTEGRATION_VERIFIED` (`annual-close` + `GEN-E2E`) | `TEST_VERIFIED` (`journal.*`, `fiscal_period.*`) | `INTEGRATION_VERIFIED` (`fiscal_period.lock/annual_close`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:288,1850` — Run 214) |
| **`M04` العملاء** | `TEST_VERIFIED` (`O2cWorkspaceView.tsx:200`) | `TEST_VERIFIED` (`o2c-routes.ts:179`) | `TEST_VERIFIED` (`o2c-routes.ts:179`) | `TEST_VERIFIED` (`0003:16`) | `CODE_PRESENT` (بيانات طرف/حد ائتمان) | `TEST_VERIFIED` (`party_link.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:613` — Run 214) |
| **`M05` الموردون** | `TEST_VERIFIED` (`P2pInventoryWorkspaceView.tsx:165`) | `TEST_VERIFIED` (`p2p-routes.ts:184`) | `TEST_VERIFIED` (`p2p-routes.ts:184`) | `TEST_VERIFIED` (`0003:16`) | `CODE_PRESENT` (بيانات طرف/شروط دفع) | `TEST_VERIFIED` (`party_link.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`p2p-browser-e2e.mjs:705` — Run 214) |
| **`M06` الأطراف الموحدة** | `TEST_VERIFIED` (`UnifiedPartiesView.tsx:241`) | `TEST_VERIFIED` (`pg-e2-repository.ts:571`) | `TEST_VERIFIED` (`e2-routes.ts:203`) | `TEST_VERIFIED` (`0003:16`) | `TEST_VERIFIED` (`409 BASE_CURRENCY_NOT_CONFIGURED`) | `TEST_VERIFIED` (`party_identity.*`, Tenant B = `0`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:1875` — Run 214) |
| **`M10` فواتير المبيعات** | `TEST_VERIFIED` (`O2cWorkspaceView.tsx:200`) | `TEST_VERIFIED` (`o2c-routes.ts:604`) | `TEST_VERIFIED` (`o2c-routes.ts:604`) | `TEST_VERIFIED` (`0004:7`) | `INTEGRATION_VERIFIED` (AR/Revenue/COGS) | `TEST_VERIFIED` (`sales_invoice.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:713` — Run 214) |
| **`M12` مرتجعات المبيعات** | `TEST_VERIFIED` (`O2cWorkspaceView.tsx:200`) | `TEST_VERIFIED` (`o2c-routes.ts:723`) | `TEST_VERIFIED` (`o2c-routes.ts:723`) | `TEST_VERIFIED` (`0008:188`) | `INTEGRATION_VERIFIED` (عكس ذمم/مخزون) | `TEST_VERIFIED` (`sales_return.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:765` — Run 214) |
| **`M25` الصناديق النقدية** | `TEST_VERIFIED` (`TreasuryBankReconView.tsx:78`) | `TEST_VERIFIED` (`batch3-routes.ts:190`) | `TEST_VERIFIED` (`batch3-routes.ts:190`) | `TEST_VERIFIED` (`0008:400`) | `INTEGRATION_VERIFIED` (`CASH variance = 0`) | `TEST_VERIFIED` (`cash_account.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:920` — Run 214) |
| **`M26` تحويلات الخزينة والعملات** | `TEST_VERIFIED` (`TreasuryBankReconView.tsx:78`) | `TEST_VERIFIED` (`batch3-routes.ts:254`) | `TEST_VERIFIED` (`batch3-routes.ts:254`) | `TEST_VERIFIED` (`0015:232`) | `INTEGRATION_VERIFIED` (`fx-reval +15000`) | `TEST_VERIFIED` (`treasury_transfer.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:1067,1497` — Run 214) |
| **`M27` الحسابات البنكية** | `TEST_VERIFIED` (`TreasuryBankReconView.tsx:78`) | `TEST_VERIFIED` (`batch3-routes.ts:222`) | `TEST_VERIFIED` (`batch3-routes.ts:222`) | `TEST_VERIFIED` (`0008:414`) | `INTEGRATION_VERIFIED` (`CASH/Bank = 0`) | `TEST_VERIFIED` (`bank_account.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:930` — Run 214) |
| **`M28` سندات القبض والصرف** | `TEST_VERIFIED` (`O2cWorkspaceView.tsx:200`) | `TEST_VERIFIED` (`o2c-routes.ts:840`) | `TEST_VERIFIED` (`o2c-routes.ts:840`) | `TEST_VERIFIED` (`0004:74`, `0008:429`) | `INTEGRATION_VERIFIED` (نقدية/ذمم) | `TEST_VERIFIED` (`cash_receipt.*`, `payment.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:832`, `p2p-browser-e2e.mjs:1069` — Run 214) |
| **`M29` التسوية البنكية** | `TEST_VERIFIED` (`TreasuryBankReconView.tsx:78`) | `TEST_VERIFIED` (`batch3-routes.ts:383`) | `TEST_VERIFIED` (`batch3-routes.ts:383`) | `TEST_VERIFIED` (`0008:475`) | `INTEGRATION_VERIFIED` (مطابقة كشف البنك) | `TEST_VERIFIED` (`bank_reconciliation.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:1217` — Run 214) |
| **`M30` تخصيص المدفوعات** | `CODE_PRESENT` (ضمن O2C/P2P) | `TEST_VERIFIED` (`o2c-routes.ts:959`) | `TEST_VERIFIED` (`o2c-routes.ts:959`) | `TEST_VERIFIED` (`0004:105`) | `INTEGRATION_VERIFIED` (تسوية فواتير) | `TEST_VERIFIED` (`allocation.*`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:861`, `p2p-browser-e2e.mjs:1068` — Run 214) |
| **`M31` الذمم والأعمار (AR/AP)** | `TEST_VERIFIED` (`ReconciliationView`) | `TEST_VERIFIED` (`v1-closure-routes.ts:426`) | `TEST_VERIFIED` (`v1-closure-routes.ts:426`) | `TEST_VERIFIED` (`0008:629`) | `INTEGRATION_VERIFIED` (`AR/AP variance = 0`) | `TEST_VERIFIED` (`report.aging.read`) | `TEST_VERIFIED` (`audit_logs`) | `INTEGRATION_VERIFIED` (`o2c-browser-e2e.mjs:883`, `batch3-browser-e2e.mjs:1836` — Run 214) |
| **`M45` الاعتمادات (`Maker-Checker`)** | `TEST_VERIFIED` (`ApprovalsInboxView.tsx:113`) | `TEST_VERIFIED` (`pg-v1-closure-repository.ts:2732`) | `TEST_VERIFIED` (`v1-closure-routes.ts:521,622`) | `TEST_VERIFIED` (`0004:137`) | `CODE_PRESENT` (يفوّض للخدمة الأصلية) | `TEST_VERIFIED` (`approval.*`, `403` + `409 SELF_APPROVAL_FORBIDDEN`) | `TEST_VERIFIED` (`approval.approved`) | `INTEGRATION_VERIFIED` (اختبار Maker-Checker وواجهة Checker أعيد تشغيله ضمن Browser Batch 3 — Run 214) |
| **`M52` التقارير وميزان المراجعة** | `TEST_VERIFIED` (`FinancialReportsView.tsx:50`) | `TEST_VERIFIED` (`pg-batch3-reports-repo.ts:11`, `mizanApiClient.ts:96`) | `TEST_VERIFIED` (`batch3-routes.ts:1266`) | `TEST_VERIFIED` (`0005:110`) | `INTEGRATION_VERIFIED` (`TB/BS/CF BALANCED`) | `TEST_VERIFIED` (`report.financial.read`) | `INTEGRATION_VERIFIED` (`export.csv`) | `INTEGRATION_VERIFIED` (`batch3-browser-e2e.mjs:1783` — Run 214) |

---

## 4. فصل بيئات الإثبات بأمانة

- **CI_VERIFIED — Run 214 (`51682138021`, tested code SHA `607ecbc41387d28bc46d3b16538bd82046eb1c05`, 10/10 SUCCESS):** Web PWA, Android/Room v8, PostgreSQL 17, Docker runtime/migrator, Browser Batch 3, Browser O2C, Browser Mobile/Tablet, Firestore Emulator, Browser P2P/Inventory, PostgreSQL 16 — all successful.
- **PostgreSQL / SQL:** PG16 and PG17 each passed 130/130 backend suite tests and 51/51 live PostgreSQL suite tests. Static SQL audit passed on 24 migrations and 0 float types. PostgreSQL reports 139 FORCE RLS tables.
- **Android:** Room v8 checksum matched exactly; Debug APK and Android Unit/Robolectric tests completed successfully.
- **Browser reconciliation:** Batch 3 reports 0.00 AR/AP/INVENTORY/CASH/FIXED_ASSETS; P2P/Inventory reports 0.00 AP/INVENTORY/CASH/GRNI; O2C, Mobile/Tablet and Firestore Emulator succeeded.
- **M07 limited evidence:** CRM/Price Tier CRUD passes Chromium UI/REST/PostgreSQL/audit/reload. Quotation conversion is deliberately rejected with 409 `QUOTATION_LINES_REQUIRED` pending immutable quotation lines/revisions and atomic copy; PG verifies the quotation remains accepted and no empty SO is created.
- **M13 limited evidence:** Template/schedule create-list passes. Schedule-only settlement is rejected with 409 `M28_SETTLEMENT_REQUIRED`; E2E verifies no UI pay control and no DB paid-amount/status mutation. Recurring journal-entry and sales-order installment sources are rejected.
- **M14 limited evidence:** Direct PO transition to `received` is rejected with 409 `GOODS_RECEIPT_REQUIRED`; PG verifies no PO state mutation. PO lines and PO→GR integration remain unimplemented.
- **O2C integrity:** A cross-customer attempt to link one customer's invoice to another customer's posted delivery line is rejected with 422 in PostgreSQL 16/17; test confirms invoice remains draft and no journal entry is created.
- **Governance:** PR #2 remains open/unmerged. `main` Branch Protection remains disabled by explicit Owner decision; manual gate requires review plus 10/10 on the exact latest PR SHA and then push CI on the merged main SHA.
- **NOT_VERIFIED:** main push CI after merge, fresh VM verification, Staging, Live Firestore, physical Android device, 80mm printer, Production.

## 5. E3 partial status — no module closure claims

| Module | What Run 214 proves | What remains required for closure |
|---|---|---|
| **M07 — Quotations & Price Tiers + CRM** | CRM/Price Tier Chromium CRUD with REST 201/200, PostgreSQL persistence, audit and reload; conversion guard returns 409 and prevents empty SO creation. | Quotation lines, explicit immutable revisions after `sent`, frozen price/tax/UOM snapshots, and atomic/idempotent copy of accepted lines into `sales_order_lines`. |
| **M13 — Recurring Billing & Installments** | Template/schedule create-list in Chromium; schedule-only payment returns 409 M28 required with no database mutation; unsupported journal-entry and sales-order source blocked; supplier/sales permissions scoped by source. | Structured template lines; occurrence table + worker/route with SKIP LOCKED; invoice generation as approval-gated drafts via document services; M28 cash/payment + allocation + GL integration. |
| **M14 — Purchase Orders** | Header-level endpoints; direct `received` status transition returns 409 and state remains unchanged. | PO lines, PO→GR line linkage, partial/concurrent receipt checks, stock/FIFO/GRNI, and fail-closed configured accounts for service/expense/asset. |
| **O2C delivery/customer integrity** | Cross-customer delivery-line claim returns 422 in PG16/PG17; no post and no journal entry. | No further module scope is claimed from this single integrity fix; keep it as regression proof in the O2C suite. |



## 6. PR #8 — E1/E2/E3 + M56 zero-deferral audit observation (2026-12-25)

**Release disposition:** PR #8 is OPEN, base `main` = `7a5a19540a5c813debe695da0389cbcd48ce40f7`. PR #7 is CLOSED / superseded. No merge is authorized by evidence presently available.

**CI evidence (do not conflate runs):**

| Run | Code SHA | Observation | Evidence disposition |
|---|---|---|---|
| #312 / `51719209749` | `3a997aa1ecf84a21c402d2359c68799c2596100c` | 6 jobs passed; Batch3, O2C, PG16 and PG17 failed | Strict tax-schema mismatch; PG fixture references undefined `salesOrderId` |
| #319 / `51721538976` | `4fdc157edc0f516589282ca06f5cd9f0573726d2` | Web, Firestore, Docker, Mobile passed; Batch3/O2C/PG16/PG17 failed; Android and P2P were still running when observed | Batch3 stopped at malformed dynamic CSS selector; O2C 422; PG16/17 reproduced undefined `salesOrderId` and O2C 422 |
| #320 / `ab182bbe63ea8caf53124f8ea0f4975fe4114eb5` | latest code head at this record | Web, Firestore, Docker and Mobile reported success; remaining jobs were running | Contains the corrected dynamic E3 row selector; not yet a completed 10/10 run |

**New web/E2E implementation in PR branch:** fail-closed workspace-role default to `viewer` with hidden member-admin controls and tests; E3 REST client and bilingual workspace for M07/M08/M09/M11/M14/M56; M13 canonical recurring payload/run-due/M28 settlement controls; M14 PO→GR→supplier invoice workflow; M56 AES-256-GCM/ SHA-256 verify-restore UI and Chromium assertions; E3 Batch3 Chromium cycle was expanded for quotation revisions/conversion, POS checkout/close, sales delivery and PO→GR→supplier invoice. These are implementation claims only until the corresponding test passes on the current HEAD.

**Open P1 blockers (backend-owned, escalated via SURGICAL_FIX comments):**

1. `SalesInvoiceLineInputSchema` still requires client `tax_rate_bps` and rejects `tax_rate_id`/`tax_category`; O2C create/PATCH and recurring document flow return 422. Update shared strict Zod contract and PG16/17 fixtures to require exactly one server-resolvable tax rate ID or explicit category.
2. `backend-core/test-pg/e3-commercial-pos-and-orders.pg.test.ts:964` uses undeclared `salesOrderId`; PG16/17 fail with ReferenceError.
3. M13 successful M28 payment path must persist both `installment_m28_links.status='allocated'` and increment `installment_schedules.amount_paid_minor/status` under overpayment and idempotency guards; the prior source audit observed response/database divergence.
4. M11 `listSalesOrders` read contract was observed to omit `sales_order_lines`, while web payload preparation requires real line IDs; a backend read-contract fix is required before automatic UI preparation can be verified.

**No closure/merge assertion:** `is_implemented` remains false for all seven immediate modules. No current exact-head 10/10 evidence, no proof of absence of all P1s, no push-to-main confirmation. Staging/Cloud SQL restore, Firestore live, physical Android, printer and production remain separate live gates.


## 7. PR #8 completed CI observation — Run #332 (2026-12-25)

Run `51725198514` completed against exact code SHA `31edab80b0371ef453d5469867afa22012caab73` with **6/10 jobs successful and 4/10 failed**. It is not a merge candidate.

| Job | Result | Evidence |
|---|---:|---|
| Web ERP PWA Typecheck / Invariants / Build | PASS | Online-only production build and tests |
| Firestore CON-10 Rules Emulator | PASS | Rules emulator suite |
| P2P & Inventory Chromium | PASS | Browser flow |
| Mobile & Tablet Chromium | PASS | 390×844 / 768×1024, AR/EN, light/dark |
| Docker Runtime / Fail-Closed Migrator | PASS | 25 migrations; 0 float types |
| Android / Robolectric / Room v8 | PASS | Room v8 SHA unchanged: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` |
| Batch 3 Chromium | FAIL | M14 GR post HTTP 500 / SQLSTATE 42703 |
| O2C Chromium | FAIL | `POST /sales-invoices` HTTP 422 |
| PostgreSQL 16 | FAIL | undefined `salesOrderId` in E3 PG test; O2C PATCH 422 |
| PostgreSQL 17 | FAIL | same E3 undefined identifier and O2C PATCH 422 |

### Root-cause evidence and ownership

- **M14 GR 500 / 42703:** `pg-p2p-procurement-repo.ts:1980-1982` updates `purchase_orders.updated_by_user_id` and `updated_at_utc`, but Migration 0009's `purchase_orders` header DDL contains neither column. A specific `SURGICAL_FIX` was posted to Antigravity; it must add a forward-only schema fix or use only schema-guaranteed audited fields. No backend file was changed by ChatGPT.
- **O2C tax contract:** `SalesInvoiceLineInputSchema` still requires `tax_rate_bps`, rejects `tax_rate_id`/`tax_category`, while the repository resolver requires exactly one of the new server-resolvable tax inputs. Antigravity-owned.
- **E3 PG test:** `e3-commercial-pos-and-orders.pg.test.ts:964:33` uses undeclared `salesOrderId`; the preceding sales-order installment 422 is an intentional negative test, not the failure. Antigravity-owned.
- **M13 M28 persisted reconciliation:** still unproven; the DB link and schedule balance/status require PG16/17 partial/full/retry assertions.
- **M11 line read contract:** remains open; `listSalesOrders` omits line records. The UI now fails closed and never fabricates IDs or quantities.

**Verdict for this observation:** `0 P0 proven`; P1 blockers remain. PR #8 OPEN; no merge and no `is_implemented=true` changes.
