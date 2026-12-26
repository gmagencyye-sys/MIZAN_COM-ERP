# MIZAN ERP — مصفوفة الجرد الموحّد والتقاطع وحفظ الميزات (`Master Crosswalk & Feature Preservation Matrix`)

> **Controlling Owner release rule (2026-12-25):** every canonical module `M01–M60` across `E1–E5` is mandatory in `V1.0 Universal`. No module is outside V1.0. Historical `V1.1/V1.2/V2.0` phase labels describe technical sequencing only and do not waive the universal V1.0 obligation. Preserve canonical registry `execution_wave` values.


- **تاريخ التحديث:** `2026-12-26` (PR #14 M40 — Run #405 10/10 على Code HEAD؛ Docs-head CI بانتظار التشغيل)
- **المرجعية العليا:** [`ADR_023_DUAL_NATIVE_UNIFIED_ARCHITECTURE.md`](./ADR_023_DUAL_NATIVE_UNIFIED_ARCHITECTURE.md) + [`OWNER_CONFLICT_DECISION_TABLE.md`](./OWNER_CONFLICT_DECISION_TABLE.md) (`CON-01..CON-15`) + [`MIZAN_MASTER_SPEC_V2_0_UNIFIED.md`](../unified_spec/MIZAN_MASTER_SPEC_V2_0_UNIFIED.md)
- **سجلات الحوكمة والأدلة المرتبطة:** [`MIZAN_REFERENCE_AUTHORITY_REGISTER.md`](../governance/MIZAN_REFERENCE_AUTHORITY_REGISTER.md) | [`MIZAN_REFERENCE_CONFLICT_REGISTER.md`](../governance/MIZAN_REFERENCE_CONFLICT_REGISTER.md) | [`PROJECT_MASTER_STATUS.md`](../PROJECT_MASTER_STATUS.md)
- **القاعدة الحاكمة (`CON-03: ALL`):** حفظ جميع الميزات الموجودة في تطبيق Android (`63` جدول `Room v8`) وكافة الوحدات الـ `60` في مواصفة Codex (`v1.0.1`) وقدرات `Batch 5`، إلى جانب حفظ متطلبات الإثراء المستلهمة من الدراسات المرجعية (`2.745` و`دفترة 2.4.5`) دون نسخ كود أو واجهات، مع التزام إصدار موحّد `V1.0 Universal` لجميع الوحدات الـ60؛ ترتيب التنفيذ لا يؤجل أي وحدة عن هذا الالتزام.

---

> **Current controlling truth — PR #14 / 2026-12-26:** all 60 canonical modules remain mandatory V1.0 Universal across E1–E5 (2/17/16/17/8). Catalogue flags: **48 true / 12 false**; vertical closure **47/60**, excluding inherited partial M57. M35/M36, M37/M38, M39 and M40 have E4 vertical evidence; M40 is closed only on Backend/PG/Web/Chromium, with Android M40 parity **OPEN (E5)**. PR #14 code HEAD `c66f2e2f69e07bcbe56898bd43e969a77b4d9821`, Run #405 (`51974318613`) = **10/10 SUCCESS**. PR #13 merge/main SHA `3935d8b1778f934d233f23d7ada2822b88d94204`, push Run #402 = 10/10. Candidate PR14 branch: **30 migrations** (`0001..0030`); OpenAPI 3.1.0 (**261 paths / 340 operations**); 257 permissions; **151 ENABLE+FORCE RLS** tables in temporary PG16/17 CI; zero FLOAT/REAL/DOUBLE. `ADR-024/025 = ACCEPTED`; `TD-06 = OPEN`; TD-07/CON-14 and Android AUD-09 remain OPEN. Web remains Online-Only; `app/**` and Room v8 frozen until explicit E5 unlock. M57 partial; M39 maintenance parity P2 OPEN; Drizzle composite-FK representation gap P2 disclosed; M59 discrepancy preserved. C01–C09 NOT_VERIFIED; CI is not live/physical evidence. `main` remains at 29 migrations until PR #14 merge.

---

## 1. ملخص الجرد المقاس مباشرة من الملفات الفعلية على القرص (`/app/applet`)

> **تصحيح دليلي مشدّد:** أُعيد استخراج كافة الأرقام أدناه مباشرة من الملفات الفعلية في `/app/applet`؛ ولا يُعامل وجود ملف SQL أو اختبار أو XML محفوظ على القرص دليلاً على إعادة التشغيل في هذه الجولة أو على التطبيق الحي في Cloud SQL أو GitHub CI.

| الأصل التقني | العدد المقاس فعلياً | مسار الدليل المباشر على القرص | التصنيف المشدّد للدليل |
|---|---:|---|---|
| كيانات Android `Room v8` (`@Entity`) | **`63`** جدولاً (`version=8`, `identityHash=a1d6dc6388c58bf16c170de1c4e3c6c3`) | `app/schemas/com.example.data.local.MizanDatabase/8.json` | `STATIC FILE INSPECTED` (`UNCHANGED`) |
| مشغلات SQLite في Android | **`15`** مشغلاً فريداً (`CREATE TRIGGER`) *(تصحيح لرقم `13` في تقارير سابقة)* | `app/src/main/java/com/example/data/local/MizanDatabase.kt` | `CODE PRESENT / STATIC SOURCE INSPECTION` |
| تقارير واختبارات Android (`JUnit XML` + `Robolectric`) | **`16`** ملف XML بإجمالي **`107/107`** (`32/32` Robolectric، `0` إخفاق/خطأ/تخطي) | `app/src/test/` + Artifact `16701558760` (`Run 49174797018` على `gmagencyye-sys/MIZAN_COM-ERP`) | `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` (`BUILD/TEST VERIFIED` في CI؛ **`DEVICE = NOT VERIFIED`**) |
| ترحيلات SQL النشطة في `backend-core` | **28** ترحيلاً أمامياً (`0001..0028`)، وصفر `FLOAT/REAL/DOUBLE`؛ Run #393 أثبت **151** جدولاً بـ `ENABLE + FORCE RLS` في PostgreSQL 16/17 المؤقتتين | `backend-core/src/db/migrations/0001..0028*.sql` | `CI_VERIFIED` على Run #393؛ `LIVE CLOUD SQL = NOT VERIFIED` وفق `CON-06` |
| مسارات عقد `OpenAPI 3.1.0` في `backend-core` | **251 paths / 327 operations** (PR #12 code HEAD) | `backend-core/openapi/mizan-v2.openapi.json` | `STATIC FILE INSPECTED` / `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` |
| مصفوفة الصلاحيات في `backend-core` | **قبل `Phase 2-B`:** **`184`** معرّفة ← **`173`** بعد `.slice(0, 173)` (**`11` مسقطة**) + **`3`** وسائط = **`176`** معترف بها. **المعتمد (`OD-2026-12-13-05`):** **`187`** (`184 + 3`) تُنفّذ في **`Phase 2-B`** *(التسمية التاريخية `Batch 6`)* | `backend-core/src/security/permissions.ts` | **`CONF-06 = OWNER DECISION RATIFIED`** (`OD-2026-12-13-05`؛ `CONF-05` `hono/node:http` = `RESOLVED BY OWNER DECISION` بموجب `OD-2026-12-13-06`) |
| اختبارات `backend-core` على القرص | **`39/39`** Backend + **`7/7`** PG (PG16/PG17) + **`5/5`** Firestore Emulator | `backend-core/test/*.test.ts` + `backend-core/test-pg/*.test.ts` + `firestore.test.js` | `INDEPENDENT GITHUB CI VERIFIED EVIDENCE` (`Run 49174797018` على `MIZAN_COM-ERP`؛ **`LIVE CLOUD SQL = NOT VERIFIED`**) |
| المتجهات المحاسبية الذهبية | **`22`** متجهاً محاسبياً (`targetArchitecture = ADR-023`) | `docs/v2_migration/GOLDEN_ACCOUNTING_VECTORS_22.json` | `STATIC FILE INSPECTED` (`UNCHANGED` — ضمن `39/39` في Run `49174797018`) |
| أرشيف Codex المرجعي المقروء فقط (`mizan-accounting-pwa @ 226c7c1a`) | `39` SQL (`41` جدولاً) + `66` مساراً + `15` حزمة اختبار + `60` وحدة | `public/assets/aistudio/MIZAN_Codex_Sourcebook_Full_fef3356b.md` | `SOURCEBOOK / ARCHIVE (READ-ONLY — CON-15 SEPARATE REPO)` |

---

## 2. الجرد الكامل لكيانات Android `Room v8` الـ `63` ومطابقتها مع PostgreSQL والإصدارات

> **ملاحظة هيكلية:** كافة الـ `63` جدولاً التالية موجودة فعلياً في `app/src/main/java/com/example/data/local/entity/` (`Room v8`, `identityHash = a1d6dc6388c58bf16c170de1c4e3c6c3`, `15` مشغل SQLite في `MizanDatabase.kt`، `0` Physical `@ForeignKey`).

| # | ملف المصدر في Android | جدول `Room v8` | المقابل المعياري في PostgreSQL (`CON-08`) | حالته في `backend-core` (`0001..0025.sql`) | المرحلة المجدولة (`CON-03`) |
|---:|---|---|---|---|---|
| 1 | `CoreLedgerEntities.kt` | `companies` | `workspaces` + `accounting_entities` + `legal_entities` (`CON-01`) | موجود (`0001`) | `V1.0` |
| 2 | `CoreLedgerEntities.kt` | `currencies` | `currencies` | موجود (`0002`) | `V1.0` |
| 3 | `CoreLedgerEntities.kt` | `exchange_rates` | `exchange_rates` (`Append-Only` — `OD-2026-12-13-01`) | موجود (`0002`) | `V1.0` |
| 4 | `CoreLedgerEntities.kt` | `fiscal_periods` | `fiscal_periods` (`EXCLUDE USING gist`) | موجود (`0002`) | `V1.0` |
| 5 | `CoreLedgerEntities.kt` | `ledger_accounts` | `ledger_accounts` | موجود (`0002`) | `V1.0` |
| 6 | `CoreLedgerEntities.kt` | `entry_counters` | `document_sequence_counters` | موجود (`0002`) | `V1.0` |
| 7 | `CoreLedgerEntities.kt` | `journal_entries` | `journal_entries` (`Append-Only`) | موجود (`0002`) | `V1.0` |
| 8 | `CoreLedgerEntities.kt` | `postings` | `postings` (`Append-Only`) | موجود (`0002`) | `V1.0` |
| 9 | `CoreLedgerEntities.kt` | `audit_logs` | `audit_logs` (`/audit-events`) | موجود (`0002`) | `V1.0` |
| 10 | `CoreLedgerEntities.kt` | `journal_drafts` | `journal_drafts` | مخطط لاحقاً في `V1.0` | `V1.0` |
| 11 | `CoreLedgerEntities.kt` | `journal_draft_lines` | `journal_draft_lines` | مخطط لاحقاً في `V1.0` | `V1.0` |
| 12 | `CoreLedgerEntities.kt` | `posting_maps` | `posting_maps` (قابل للتهيئة `CON-13`) | مخطط لاحقاً في `V1.0` | `V1.0` |
| 13 | `CoreLedgerEntities.kt` | `period_close_logs` | `period_close_logs` / `audit_logs` | جزئياً عبر `audit_logs` | `V1.0` |
| 14 | `CoreLedgerEntities.kt` | `fx_revaluation_runs` | `fx_revaluation_runs` | مخطط لاحقاً في `V1.0` | `V1.0` |
| 15 | `CommercialEntities.kt` | `tax_rates` | `tax_rates` (تهيئة اختيارية `CON-13`) | مخطط لاحقاً في `V1.0` | `V1.0` |
| 16 | `CommercialEntities.kt` | `parties` | `workspace_party_identities` + `accounting_entity_party_links` | موجود (`0003`) | `V1.0` |
| 17 | `CommercialEntities.kt` | `warehouses` | `warehouses` (4 حالات + حراس `CON-05`) | موجود (`0003`) | `V1.0` |
| 18 | `CommercialEntities.kt` | `inventory_items` | `items` | موجود (`0003`) | `V1.0` |
| 19 | `CommercialEntities.kt` | `warehouse_stock` | `warehouse_stock` / `stock_movements` | جزئي (`stock_movements` في `0003`) | `V1.0` |
| 20 | `CommercialEntities.kt` | `fifo_layers` | `inventory_fifo_layers` (`CON-08`) | مخطط لاحقاً في `V1.0` | `V1.0` |
| 21 | `CommercialEntities.kt` | `stock_movements` | `stock_movements` | موجود (`0003`) | `V1.0` |
| 22 | `CommercialEntities.kt` | `invoices` | `sales_invoices` + `supplier_invoices` (`CON-08`) | `sales_invoices` موجود (`0004`) | `V1.0` |
| 23 | `CommercialEntities.kt` | `invoice_lines` | `sales_invoice_lines` + `supplier_invoice_lines` (`CON-08`) | `sales_invoice_lines` موجود (`0004`) | `V1.0` |
| 24 | `CommercialEntities.kt` | `treasury_accounts` | `cash_accounts` / `bank_accounts` | مخطط لاحقاً في `V1.0` | `V1.0` |
| 25 | `CommercialEntities.kt` | `vouchers` | `cash_receipts` + `payments` (`CON-08`) | `cash_receipts` موجود (`0004`) | `V1.0` |
| 26 | `CommercialEntities.kt` | `bank_reconciliations` | `bank_reconciliations` + `reconciliation_matches` | مخطط لاحقاً في `V1.0` | `V1.0` |
| 27 | `CommercialEntities.kt` | `fixed_assets` | `fixed_assets` | مخطط لاحقاً في `V1.0` | `V1.0` |
| 28 | `CommercialEntities.kt` | `depreciation_runs` | `depreciation_runs` | مخطط لاحقاً في `V1.0` | `V1.0` |
| 29 | `CommercialGrowthEntities.kt` | `local_accounts` | `principals` (Firebase Auth UID) + ملف محلي لوضع `Standalone` | موجود (`principals` في `0001`) | `V1.0` |
| 30 | `CommercialGrowthEntities.kt` | `branches` | `sites` (`CON-01`, `M47`) | موجود (`sites` في `0001`) | `V1.1` |
| 31 | `CommercialGrowthEntities.kt` | `recurring_invoice_templates` | `recurring_templates` | مخطط لاحقاً | `V1.1` |
| 32 | `CommercialGrowthEntities.kt` | `installment_plans` | `installment_plans` | مخطط لاحقاً | `V1.1` |
| 33 | `CommercialGrowthEntities.kt` | `installment_items` | `installment_schedules` | مخطط لاحقاً | `V1.1` |
| 34 | `CommercialGrowthEntities.kt` | `workspace_invites` | `workspace_invitations` | مخطط لاحقاً | `V1.0` |
| 35 | `CommercialV6Entities.kt` | `document_counters` | `document_sequence_counters` (`M50`) | موجود (`0002`) | `V1.0` |
| 36 | `CommercialV6Entities.kt` | `payment_allocations` | `invoice_payment_allocations` | موجود (`0004`) | `V1.0` |
| 37 | `CommercialV6Entities.kt` | `voucher_lines` | `cash_receipt_lines` + `payment_lines` | مخطط لاحقاً | `V1.0` |
| 38 | `CommercialV6Entities.kt` | `item_barcodes` | `item_barcodes` | مخطط لاحقاً | `V1.1` |
| 39 | `CommercialV6Entities.kt` | `item_price_tiers` | `item_price_tiers` | مخطط لاحقاً | `V1.1` |
| 40 | `CommercialV6Entities.kt` | `stock_count_sessions` | `stock_counts` (`M21`) | مخطط لاحقاً | `V1.0` |
| 41 | `CommercialV6Entities.kt` | `stock_count_lines` | `stock_count_lines` (`M21`) | مخطط لاحقاً | `V1.0` |
| 42 | `EnterpriseEntities.kt` | `cash_sessions` | `pos_sessions` / `cash_sessions` (`M24`, `M25`) | مخطط لاحقاً | `V1.1` |
| 43 | `EnterpriseEntities.kt` | `trade_orders` | `quotations`, `sales_orders`, `purchase_orders` (`M08/09/14`) | مخطط لاحقاً | `V1.1` |
| 44 | `EnterpriseEntities.kt` | `trade_order_lines` | سطور العروض وأوامر البيع/الشراء | مخطط لاحقاً | `V1.1` |
| 45 | `EnterpriseEntities.kt` | `credit_debit_notes` | `sales_returns` + `purchase_returns` (`M12/M17`) | مسارات API في OpenAPI (`sales/purchase-returns`) | `V1.0` |
| 46 | `EnterpriseEntities.kt` | `units_of_measure` | `units_of_measure` (`M22`) | موجود (`0003`) | `V1.0` |
| 47 | `EnterpriseEntities.kt` | `employees` | `employees` (`M36`, `M37`) | مخطط لاحقاً | `V1.2` |
| 48 | `EnterpriseEntities.kt` | `payroll_runs` | `payroll_runs` (`M38`) | مخطط لاحقاً | `V1.2` |
| 49 | `EnterpriseEntities.kt` | `payroll_lines` | `payroll_lines` (`M38`) | مخطط لاحقاً | `V1.2` |
| 50 | `EnterpriseEntities.kt` | `expense_claims` | `expense_claims` (`M34`) | مخطط لاحقاً | `V1.2` |
| 51 | `EnterpriseEntities.kt` | `local_users` | `workspace_memberships` + `accounting_entity_memberships` | موجود (`0001`) | `V1.0` |
| 52 | `EnterpriseEntities.kt` | `approval_requests` | `approval_instances` (`M45`) | موجود (`0004`) | `V1.2` |
| 53 | `EnterpriseEntities.kt` | `backup_records` | `backup_jobs` (`M56`) | مخطط لاحقاً | `V1.0` |
| 54 | `PrintingAndAttachmentsV7Entities.kt` | `printer_profiles` | إعدادات طباعة العميل `A4/80mm` (`M59/M60`) | مخصص للعميل | `V1.1` |
| 55 | `PrintingAndAttachmentsV7Entities.kt` | `document_attachments` | `attachments` + `media_assets` (`0007`) | `media_assets` موجود (`0007` — `FORCE RLS`) | `V1.1` |
| 56 | `RentalAndMonetizationEntities.kt` | `rental_assets` | `rental_assets` (`M44`) | مخطط لاحقاً | `V1.2` |
| 57 | `RentalAndMonetizationEntities.kt` | `rental_contracts` | `rental_contracts` (`M44`) | مخطط لاحقاً | `V1.2` |
| 58 | `RentalAndMonetizationEntities.kt` | `rental_installments` | `rental_installments` (`M44`) | مخطط لاحقاً | `V1.2` |
| 59 | `RentalAndMonetizationEntities.kt` | `rental_maintenance_logs` | `rental_maintenance_logs` (`M44`) | مخطط لاحقاً | `V1.2` |
| 60 | `RentalAndMonetizationEntities.kt` | `quota_usage_counters` | `quota_usage_counters` (`CON-12`) | مخطط لاحقاً | `V1.1` |
| 61 | `RentalAndMonetizationEntities.kt` | `local_license_state` | `license_grants` (`CON-12`) | مخطط لاحقاً | `V1.1` |
| 62 | `RentalAndMonetizationEntities.kt` | `pending_feedback_queue` | `feedback_submissions` | مخطط لاحقاً | `V1.1` |
| 63 | `SyncOutboxV8Entity.kt` | `sync_outbox` | `/api/v1/sync/*` (`M57` — Android `Cloud-Linked` بعد `TD-06`) | مخطط في `Batch 9` | `V2.0` |

---

## 3. جرد حماية PostgreSQL الحالية — 146 جدولاً بـ `ENABLE + FORCE RLS` في CI Run #370 (ضمن 26 ترحيلاً `0001..0026`؛ لا يثبت قاعدة إنتاجية)

- **`0001_roles_and_tenant_hierarchy.sql` (`10` جداول):** `principals`, `workspaces`, `workspace_memberships`, `accounting_entities`, `accounting_entity_memberships` *(RLS)*, `legal_entities`, `accounting_entity_legal_entity_links` *(RLS)*, `sites` *(RLS)*, `role_definitions`, `role_permissions`.
- **`0002_accounting_core_and_append_only.sql` (`9` جداول — جميعها `FORCE RLS`):** `currencies`, `exchange_rates`, `ledger_accounts`, `fiscal_periods`, `document_sequence_counters`, `journal_entries`, `postings`, `idempotency_records`, `audit_logs`.
- **`0003_parties_inventory_and_warehouses.sql` (`6` جداول — `5` `FORCE RLS` + `workspace_party_identities`):** `workspace_party_identities`, `accounting_entity_party_links` *(RLS)*, `units_of_measure` *(RLS)*, `items` *(RLS)*, `warehouses` *(RLS)*, `stock_movements` *(RLS)*.
- **`0004_commercial_treasury_and_attribution.sql` (`6` جداول — جميعها `FORCE RLS`):** `sales_invoices`, `sales_invoice_lines`, `cash_receipts`, `invoice_payment_allocations`, `document_state_events`, `approval_instances`.
- **`0005` و`0006`:** تطبيق `ENABLE + FORCE RLS` على `23` جدولاً معزولاً + `v_trial_balance (security_invoker = true)` وتحصينات وقت التشغيل.
- **`0007_media_assets_and_profiles.sql` (`1` جدول — `FORCE RLS`):** `media_assets` (صورة الملف الشخصي وشعار المنشأة مع فحص الصلاحيات وعزل المستأجرين).
- **الحالة الحالية في CI:** 146 جدولاً بـ `ENABLE + FORCE RLS` عبر PostgreSQL 16/17 المؤقتتين في Run #370؛ 26 migration (`0001..0026`)؛ صفر `FLOAT/REAL/DOUBLE`. هذا لا يثبت اتصال Cloud SQL حي أو نشر إنتاجي (`CON-06`).

---

## 4. مصفوفة التقاطع الكاملة للوحدات الستين (`M01..M60`) + الامتدادات (`EXT-*`)

| # | الوحدة | المسار المعياري | Android `Room v8` | `backend-core` (`0001..0025`) | المرحلة المستهدفة |
|---|---|---|---|---|---|
| `M01` | General Ledger | `/ledger`, `/journal-entries` | `CODE PRESENT` | `CODE PRESENT` (`0002`, OpenAPI) | `V1.0` |
| `M02` | Chart of Accounts | `/accounts` | `CODE PRESENT` | `CODE PRESENT` (`0002`) | `V1.0` |
| `M03` | Journals & Financial Periods | `/journals`, `/periods` | `CODE PRESENT` | `CODE PRESENT` (`fiscal_periods`) | `V1.0` |
| `M04..M06` | Customers, Suppliers & Unified Parties | `/parties` | `CODE PRESENT` | `CODE PRESENT` (`0003`) | `V1.0` |
| `M07` | CRM | `/leads`, `/opportunities` | غير موجود | غير موجود | V1.0 Universal — mandatory; implementation/vertical proof remains required |
| `M08..M09` | Quotations & Sales Orders | `/quotations`, `/orders` | `CODE PRESENT` (`trade_orders`) | غير موجود | V1.0 Universal — mandatory; implementation/vertical proof remains required |
| `M10..M12` | Sales Invoices, Delivery & Returns | `/sales-invoices`, `/sales-returns` | `CODE PRESENT` | `CODE PRESENT` (`0004`, OpenAPI) | `V1.0` |
| `M13..M17` | Purchasing, PO, Receiving, Supplier Invoices & Returns | `/supplier-invoices`, `/purchase-returns` | `CODE PRESENT` (جزئي للطلبات) | جزئي (`purchase-returns` OpenAPI) | V1.0 Universal — mandatory; implementation/vertical proof remains required |
| `M18..M23` | Inventory, Warehouses (`CON-05`), Transfers, Counts, UoM, Costing | `/warehouses`, `/items`, `/stock` | `CODE PRESENT` (`M19` محصّن) | `CODE PRESENT` (`0003`) | `V1.0` |
| `M24` | POS | `/pos/sessions`, `/pos/sales` | `CODE PRESENT` (`cash_sessions`) | غير موجود | V1.0 Universal — mandatory; implementation/vertical proof remains required |
| `M25..M31` | Cash, Treasury, Banks, Receipts/Payments, Reconciliation, AR/AP | `/cash-receipts`, `/allocations` | `CODE PRESENT` | جزئي (`cash_receipts` + `allocations` في `0004`) | `V1.0` |
| `M32..M33` | Fixed Assets & Depreciation | `/assets`, `/depreciation-runs` | `CODE PRESENT` | غير موجود | `V1.0` |
| `M34..M38` | Expenses, Revenues, HR, Employees, Payroll | `/expenses`, `/payroll-runs` | `CODE PRESENT` | غير موجود | V1.0 Universal — mandatory; implementation/vertical proof remains required |
| `M39..M43` | Projects, Time, Work Orders, Manufacturing, Bookings | `/projects`, `/bookings` | غير موجود | غير موجود | V1.0 Universal — mandatory; implementation/vertical proof remains required |
| `M44` | Rentals & Lease-to-Own | `/rentals` | `CODE PRESENT` (`4` جداول) | غير موجود | V1.0 Universal — mandatory; implementation/vertical proof remains required |
| `M45..M46` | Approvals & Workflows | `/approvals`, `/workflows` | `CODE PRESENT` (`approval_requests`) | `CODE PRESENT` (`approval_instances` في `0004`) | V1.0 Universal — mandatory; implementation/vertical proof remains required |
| `M47` | Branch Management (`Sites`) | `/sites` | `CODE PRESENT` (`branches`) | `CODE PRESENT` (`sites` في `0001`) | V1.0 Universal — mandatory; implementation/vertical proof remains required |
| `M48` | Roles & Permissions (`187` معتمد بـ `OD-2026-12-13-05`؛ `173` تاريخياً في `CON-04`) | `/roles`, `/permission-grants` | `CODE PRESENT` (محصّن في Batch 2) | `CODE PRESENT` (`CONF-06 = OWNER DECISION RATIFIED`؛ `176` قبل `Phase 2-B` → `187` في `Phase 2-B`) | `V1.0` |
| `M49..M50` | Attachments & Document Centre | `/attachments`, `/document-sequences` | `CODE PRESENT` | `CODE PRESENT` (`0002`, `0007`) | V1.0 Universal — mandatory; implementation/vertical proof remains required |
| `M51..M54` | Notifications, Reports, Integrations, API Management | `/reports/{id}` | جزئي (التقارير موجودة) | `v_trial_balance` (`0005`) | V1.0 Universal — mandatory; implementation/vertical proof remains required |
| `M55..M56` | Audit & Compliance, Backup & Restore | `/audit-events`, `.mizanbak v3` | `CODE PRESENT` | `CODE PRESENT` (`audit_logs`, OpenAPI) | `V1.0` |
| `M57` | Offline Operations & Sync | `/sync/*` (`Cloud-Linked` فقط) | `is_implemented=true` في السجل الموروث بسبب بنية جزئية؛ `PARTIAL / FAIL-CLOSED` | عقود Idempotency موجودة؛ مزامنة Cloud-Linked الحية غير مغلقة رأسياً | V1.0 Universal / E5 — mandatory; M57 remains OPEN under TD-06 and TD-07 |
| `M58..M60` | PDF/CSV Export, A4 & 80mm Thermal Printing | طباعة وتصدير آمن | `CODE PRESENT` (`DEVICE = NOT VERIFIED`) | مخطط للويب في `Phase 2-H` *(التسمية التاريخية `Batch 8`)* | V1.0 Universal — mandatory; implementation/vertical proof remains required |
| `EXT-AI` | Server Gemini Governance (`CON-07`) | `/entities/{ae_id}/ai/*` | `ServerAiGateway` Fail-Closed (**`AUD-10 CLOSED`** في `Wave 1`) | `CODE PRESENT` (`ai.*` يُفتح في `Phase 2-B` ضمن `187` مع بقاء `503` وفق `CON-06/07`) | `V1.0` |
| `EXT-MON` | Local Wallets & Licensing (`CON-12`) | إعدادات محلية قابلة للتهيئة | `CODE PRESENT` (`MonetizationConfig`) | مخطط لاحقاً | `V1.1` |
| **`EXT-DEV`** | **Device Integration & User Media (`Batch 5`)** | `/profile/avatar`, `/entities/{ae_id}/logo`, `/media-assets/{asset_id}` | `CODE PRESENT` (`FinancialCalculator`, `MediaIdentityRepository`, `ContactPickerParser`, `Camera` — `DEVICE = NOT VERIFIED`) | `CODE PRESENT` (`0007`, `media-validator.ts`, OpenAPI) | `V1.0 / V1.1` |

---

## 5. سجل الديون التقنية المرقّمة (`TD-01..TD-07`)

تبقى حالة الديون التقنية المرجعية متسقة مع [`MIZAN_REFERENCE_CONFLICT_REGISTER.md`](../governance/MIZAN_REFERENCE_CONFLICT_REGISTER.md):
- **`TD-01` (`CON-10`):** **`CLOSED` في `Wave 1`** — عميل Android `Fail-Closed` + قفل `firestore.rules` ونجاح `5/5` اختبارات المحاكي (`AUD-08 = CI_VERIFIED / LIVE_NOT_VERIFIED`؛ لا نشر حي وفق `CON-06`).
- **`TD-02` (`CON-11`):** مغلق محلياً (`requestHash` إلزامي وعزل `Standalone`)؛ تكامل REST لعميل Android مجدول في **`Phase 2-E`** دون مساس بـ `TD-06`.
- **`TD-03` (`CON-07`):** **`CLOSED` في `Wave 1`** — أُزيل استدعاء Gemini المباشر وأُزيلت تبعية `libs.firebase.ai` من `app/build.gradle.kts` (`AUD-10 CLOSED` في `Run 49174797018` على `MIZAN_COM-ERP`).
- **`TD-04` (`CON-04`):** حُصّنت مستودعات Android في `Batch 2`؛ وفجوة `CONF-06 (PERM-SLICE)` أصبحت **`OWNER DECISION RATIFIED`** (`OD-2026-12-13-05`: من `176` قبل `Phase 2-B` إلى **`187`** معيارياً في **`Phase 2-B`** المقابلة تاريخياً لـ `Batch 6`).
- **`TD-05` (`CON-13`):** القوالب والضرائب الاختيارية منفّذة في `CompanyProvisioningRepository`؛ **`AUD-09 = BACKEND_CANONICAL_LOCKED (0..6 BigInt + Golden Vectors) / ANDROID_ALIGNMENT_PENDING_E5_UNLOCK`.**
- **`TD-06` (`CON-02`):** **`OPEN — Android/M57 Cloud-Linked sync/device trust only`** مع حفظ حد `OD-2026-12-13-02` المثبت (المسودات الأوفلاين غير مرحّلة).
- **`TD-07` (`CON-14`):** **`OPEN` ومطلوب ضمن V1.0 Universal** — تشفير `SQLCipher` لقاعدة Room الحية دون كسر `Room v8`; remains protected until Owner unlock.

---

## 6. مصفوفة متطلبات الإثراء المستلهمة من التطبيقات المرجعية (`2.745` و`دفترة 2.4.5`)

> **ضابط الملكية الفكرية والأدلة:** الجدول التالي يوثّق **الأفكار والمتطلبات التشغيلية فقط** المستلهمة من الدراسات المحلية (`b0e98054.md`, `6b15300a.md`, `9474ab71`, `554a1367`, `71a9e525`) دون نسخ أي كود أو أصول أو تصميم واجهة، ودون اعتبار تحليل APK دليلاً تشغيلياً.

| المجال / الميزة المستلهمة | المصدر المرجعي | الهدف التشغيلي داخل `MIZAN ERP` | التوافق مع `ADR-023` | أولوية الإصدار | المنصة | الأثر على `Room v8` و`PostgreSQL` | قرار مالك مطلوب؟ |
|---|---|---|---|---|---|---|---|
| لوحة تحكم واختصارات يومية قابلة للتخصيص + دليل «تعلّم ميزان» | `2.745` (`§3.1`) + `دفترة` (`71a9e525`) | تسريع الوصول لعمليات التاجر اليومية وتبسيط الإعداد الأولي | متوافق 100% (طبقة UI فقط) | `V1.1` | Android + Web | صفر تغيير على `Room v8` أو PG | لا |
| تحسين دورة الفواتير وحالات المستند (`Draft → Approved → Posted → Reversed`) | `2.745` (`§3.2`) + `دفترة` | وضوح سير العمل ومنع تعديل المرحّل والربط بـ `document_state_events` | متوافق 100% (قيد مزدوج + `Append-Only`) | `V1.0 / V1.1` | Android + Web + Backend | `0004` موجود؛ `Room v8` ثابت | تأكيد `CONF-08` لتفاصيل التوثيق |
| المدفوعات المختلطة والدفعات الجزئية في الفاتورة وPOS | `2.745` (`§3.3`) | السداد بأكثر من وسيلة (نقدي + بنكي + آجل) مع توزيع آلي بـ `BIGINT` | متوافق بشرط سطور تخصيص ذرية (`invoice_payment_allocations`) | `V1.1` | Android + Web + Backend | لا تغيير على `Room v8` (`payment_allocations` موجود)؛ توسعة PG | لا |
| السندات متعددة الحسابات والتوزيعات | `2.745` (`§3.4`) | سند قبض/صرف واحد يوزّع على عدة حسابات أو أطراف بتوازن صارم | متوافق (`voucher_lines` + `postings` متوازنة) | `V1.1` | Android + Web + Backend | `voucher_lines` موجود في `Room v8`؛ ترحيل PG لاحق | لا |
| كشوف الحساب التفصيلية والرصيد الافتتاحي وتحليلات الأعمار (`AR/AP Aging`) | `2.745` (`§3.5`, `§3.9`) + `دفترة` | تقارير SQL حية دقيقة مع عزل المنشأة والعملات | متوافق (`security_invoker` views + `BIGINT`) | `V1.0` | Android + Web + Backend | صفر تغيير على `Room v8`؛ Views في PG | لا |
| الأصناف متعددة الوحدات والباركود وشرائح الأسعار | `2.745` (`§3.6`) | تسريع البيع والجرد مع ضبط `unit_scale` دون فواصل عائمة | متوافق بعد حسم `CONF-03 (AUD-09)` | `V1.1` | Android + Web + Backend | `item_barcodes` و`item_price_tiers` موجودة في `Room v8` | نعم (`CONF-03 / AUD-09`) |
| المخازن وحركة الأصناف والجرد الدوري | `2.745` (`§3.7`) | حراس المستودعات السبعة (`CON-05`) ومطابقة فروق الجرد مع GL | متوافق (مُثبّت كمعيار `CON-05`) | `V1.0` | Android + Web + Backend | `0003` موجود؛ `Room v8` ثابت | لا |
| الصرافة السريعة والتحويلات متعددة العملات مع `Append-Only` | `2.745` (`§3.8`) | تحويل عملات سريع بسعر صرف مثبت تاريخياً وحساب فروق الصرف | متوافق (`OD-2026-12-13-01` + `22` متجهاً محاسبياً) | `V1.0 / V1.1` | Android + Web + Backend | `0002` + `Room v8` ثابتان | لا |
| تصدير PDF / CSV المحمي من `Formula Injection` ومشاركة المستندات | `2.745` (`§3.10`, `§3.14`) | مشاركة الفواتير والكشوف بأمان دون صلاحيات تخزين عامة | متوافق (`Photo Picker` + `FileProvider` + CSV Guard) | `V1.0 / V1.1` | Android + Web | صفر تغيير على `Room v8` | لا |
| الطباعة الحرارية `80mm` وإدارة ملفات الطابعات | `2.745` (`§3.11`) | دعم طابعات الإيصالات `ESC/POS` بملفات تعريف محفوظة | متوافق (Android أصلي + Web عبر Print/Bridge) | `V1.1` | Android (موجود) + Web | `printer_profiles` موجود في `Room v8` | اختبار جهاز فعلي (`DEVICE VERIFIED`) |
| مؤشر حالة الاتصال والنسخ الاحتياطي المشفر والاستعادة المعزولة | `2.745` (`§3.12`) | شفافية `LOCAL_COMMITTED` مقابل `CLOUD_POSTED` + `.mizanbak v3` | متوافق (`CON-02`, `CON-11`, `OD-2026-12-13-02`) | `V1.0 / V2.0` | Android + Web | يتأثر بقرار `TD-06` و`TD-07 (SQLCipher)` | نعم (`CONF-01 / TD-06`) |
| الآلة الحاسبة المالية وهوية المستخدم وشعار المنشأة واستيراد جهات الاتصال | `Batch 5` + متطلبات المالك | أدوات مساعدة دقيقة وسريعة دون المساس بالدفتر أو صلاحيات Google Play | متوافق (`BigDecimal`, صفر `READ_CONTACTS`, `0007` RLS) | `V1.0 / V1.1` | Android + Web + Backend | `0007` موجود؛ `Room v8` ثابت | تأكيد `CONF-08 (OD-04)` + جهاز فعلي |


## 2026-12-25 — Canonical Registry Mapping + Owner V1.0 Scope Overlay

The following is the single module-code/path mapping for release reconciliation. Source of truth for symbol, name and path is `backend-core/src/contracts/universal-registry-schemas.ts`; Owner V1.0 scope is separately overlaid and never changes `execution_wave`.

| Module | Canonical name | Registry wave | Canonical path | Owner V1.0 Universal | Owner disposition |
|---|---|---|---|---|---|
| M48 | Roles & 187 Permissions | E1 | `/rbac/catalog` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M55 | Audit & Compliance Log | E1 | `/audit-events` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M01 | General Ledger | E2 | `/journal-entries` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M02 | Chart of Accounts & Posting Maps | E2 | `/accounts` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M03 | Journals & Fiscal Periods | E2 | `/journals` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M04 | Customers | E2 | `/parties?role=customer` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M05 | Suppliers | E2 | `/parties?role=supplier` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M06 | Unified Parties | E2 | `/parties` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M10 | Sales Invoices | E2 | `/sales-invoices` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M12 | Sales Returns | E2 | `/sales-returns` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M25 | Cash Management | E2 | `/cash-accounts` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M26 | Treasury Transfers | E2 | `/treasury-transfers` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M27 | Bank Accounts | E2 | `/bank-accounts` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M28 | Cash Receipts & Payments | E2 | `/cash-receipts` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M29 | Bank Reconciliation & Control | E2 | `/reconciliation/subledger-to-gl` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M30 | AR/AP Allocations & Aging | E2 | `/allocations` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M31 | Multi-Currency FX Revaluation | E2 | `/fx-revaluation` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M45 | Maker-Checker Approvals | E2 | `/approvals` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M52 | Core Financial Reports | E2 | `/reports/trial-balance` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M07 | Quotations & Price Lists | E3 | `/quotations` | IN | Immediate vertical closure required |
| M08 | Sales Orders | E3 | `/sales-orders` | IN | Immediate vertical closure required |
| M09 | POS Sessions & Retail Checkout | E3 | `/pos/sessions` | IN | Immediate vertical closure required |
| M11 | Sales Delivery | E3 | `/stock-movements` | IN | Immediate vertical closure required |
| M13 | Recurring Billing & Installments | E3 | `/recurring-templates` | IN | Immediate vertical closure required |
| M14 | Purchase Orders | E3 | `/purchase-orders` | IN | Immediate vertical closure required |
| M15 | Goods Receiving | E3 | `/goods-receipts` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M16 | Supplier Invoices | E3 | `/supplier-invoices` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M17 | Purchase Returns & Debit Notes | E3 | `/debit-notes` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M18 | Inventory & Items | E3 | `/items` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M19 | Warehouses (CON-05) | E3 | `/warehouses` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M20 | Stock Transfers | E3 | `/stock-transfers` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M21 | Stock Counts & Adjustments | E3 | `/stock-counts` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M22 | Units of Measure | E3 | `/units-of-measure` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M23 | Inventory Valuation (FIFO) | E3 | `/fifo-layers` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M24 | Barcodes & Multi-Tier Pricing | E3 | `/items/barcodes` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M32 | Fixed Assets | E4 | `/fixed-assets` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M33 | Depreciation Runs | E4 | `/depreciation-runs` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M34 | Operational Expenses | E4 | `/expenses` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M35 | Cost Centers & Dimensions | E4 | `/cost-centers` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |
| M36 | Budgets & Variance Control | E4 | `/budgets` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |
| M37 | Employees & HR Directory | E4 | `/employees` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |
| M38 | Payroll Runs & Disbursement | E4 | `/payroll-runs` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |
| M39 | Asset & Property Rental Leases | E4 | `/rentals/contracts` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |
| M40 | Projects & Time Tracking | E4 | `/projects` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |
| M41 | Work Orders & Maintenance | E4 | `/work-orders` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |
| M42 | Bill of Materials (BOM) | E4 | `/boms` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |
| M43 | Production & Manufacturing Orders | E4 | `/production-orders` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |
| M44 | Resource Bookings & Rentals | E4 | `/bookings` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |
| M46 | CRM Leads & Opportunities | E4 | `/crm/leads` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |
| M47 | Multi-Branch & Site Operations | E4 | `/sites` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |
| M49 | Document Attachments & Private Media | E4 | `/attachments` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |
| M50 | Multi-Step Approval Workflows | E4 | `/approval-workflows` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |
| M51 | Notifications & Escalations | E5 | `/notifications` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M53 | Custom Financial Report Builder | E5 | `/custom-reports` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |
| M54 | Regional E-Invoicing & Compliance | E5 | `/tax-plugins` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |
| M56 | Encrypted Backup & Restore | E5 | `/backup-jobs` | IN | Immediate vertical closure required |
| M57 | Offline Sync & Device Trust | E5 | `/idempotency` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M58 | Safe CSV/PDF Export | E5 | `/exports` | IN | Mandatory V1.0 Universal — closure evidence tracked independently |
| M59 | A4 Printing & Stationery Layouts | E5 | `/printing/a4` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |
| M60 | Thermal Printing 80mm & Hardware | E5 | `/hardware/printers` | IN | Mandatory V1.0 Universal — implementation and vertical proof required |

Owner release disposition: **60/60 modules are mandatory in V1.0 Universal; zero modules are excluded.** Immediate closure of M07/M08/M09/M11/M13/M14/M56 is an execution priority only; all remaining E1/E2/E3/E4/E5 modules also remain V1.0 obligations. Preserve canonical registry waves and paths.

TD-06 remains **OPEN and mandatory V1.0 debt**; ADR-023 Online-Only continues to prohibit Web financial drafts/ledger/outbox. TD-07/CON-14 Room v9 + SQLCipher is **OPEN and mandatory V1.0 debt**; preserve Room v8 and `app/**` until separate explicit Owner unlock. `AUD-09` and `M57` are mandatory V1.0 obligations. `ADR-024 = ACCEPTED — OWNER APPROVED FOR V1.0 UNIVERSAL`; `ADR-025 = ACCEPTED — OWNER APPROVED FOR V1.0 UNIVERSAL`. `C01–C09 = NOT_VERIFIED` live gates, distinct from CI.

M59 source discrepancy remains unchanged: `فروقات_الوحدات!B63 = A4 Printing`; `فروقات_الوحدات!C63 = Post-V1.0 / V1.x`; Owner roadmap display label `A4 Printing & Stationery Layouts`. M59 remains mandatory in V1.0 Universal.

---

## PR #9 historical controlling inventory state (superseded by PR #10)

25 migrations (0001..0025); OpenAPI 3.1.0 with 216 paths / 280 operations; 144 tables with ENABLE+FORCE RLS verified in temporary PG16/17 CI. AUD-09 backend lock is 0..6 BigInt + Golden Vectors, Android alignment pending E5. AUD-10=CLOSED; AUD-08=CI_VERIFIED / LIVE_NOT_VERIFIED. TD-06 is Android/M57-only and does not change Web Online-Only. TD-07/CON-14 remains OPEN for E5 Room v9 + SQLCipher. M57 is true in the inherited registry for partial structure only, not vertically closed for live Cloud-Linked sync.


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


## PR #11 — E4 Slice 2 current crosswalk update (2026-12-25)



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
- Catalogue flags after PR #12: **47/60** `is_implemented=true`; **13/60 false**: `M40,M41,M42,M43,M44,M46,M47,M49,M50,M53,M54,M59,M60`.
- Vertically proven: **45/60**, excluding inherited partial **M57**. Catalogue flags are not vertical closure.
- All 60 modules M01–M60 across E1–E5 remain mandatory V1.0 Universal obligations. PR #11 does not declare V1.0 complete.
- All 14 false modules above remain mandatory V1.0 delivery; M57 stays PARTIAL/open.

### Governance and remaining gates
- `ADR-024 = ACCEPTED`; `ADR-025 = ACCEPTED`.
- `TD-06 = OPEN`; `TD-07 / CON-14 = OPEN`; `AUD-09 Android alignment = OPEN`; `M57 = PARTIAL`.
- `C01–C09 = NOT_VERIFIED`; CI evidence does not substitute for physical/live verification.
- `M59` discrepancy remains verbatim: `فروقات_الوحدات!B63 = A4 Printing`; `فروقات_الوحدات!C63 = Post-V1.0 / V1.x`; Owner roadmap label = `A4 Printing & Stationery Layouts`.
- `company-accounting` remains NOT_INSPECTED / NOT_TOUCHED. The historical `E1_E2_CLOSURE_EVIDENCE_MATRIX.md` is unchanged.
- PR #12 M39 is vertically closed on Run #393; continue the next authorized E4/E5 V1.0 slice without deferring any module or technical/live gate.


## PR #12 — E4 Slice 3 M39 vertical closure update (2026-12-26)

- Exact code HEAD `732e4cf959f4990effcf1fffcffb6edbf3afd2a9`; PR #12 Run #393 (`51860151339`) = **10/10 SUCCESS**. PR #11 `main` merge SHA `5d909e632426a18a5abc366d69b76a49b978cf4e` was confirmed by push Run #390 (`51846869424`) = 10/10.
- M39: Asset & Property Rental Leases (`E4`), Web Online-Only `RentalLeasesView.tsx`, REST `/api/v1/entities/:aeId/rental-assets` and `/rental-contracts`, PostgreSQL Migration 0028; M28 supplies deposit receipts/refunds and installment collections.
- Chromium `e2e/batch3-browser-e2e.mjs:3870-4109`: asset/cost center, lease lifecycle, deposit, accrual, partial/full installments, termination and reload persistence. Direct PG proves five balanced journals, no AR/AP control-account postings and zero AR/AP/INVENTORY/CASH/FIXED_ASSETS variance.
- Totals: 28 migrations, 151 ENABLE+FORCE RLS, 187 permissions, zero floating money types. PG16/17 each 147/147 backend unit and 61/61 live PG tests. OpenAPI 3.1.0: 251 paths / 327 operations.
- Catalogue: 47/60 true, 13 false; vertical closure 46/60, M57 PARTIAL and excluded. All 60 M01–M60 across E1–E5 remain mandatory V1.0 Universal.
- Android parity: assets/contracts/installments/deposits/profitability have corresponding native Room surfaces; Android maintenance-log UI/Room workflow has no matching Web Online-Only CRUD workflow. Cloud Mode blocks local Room writes. Track as P2, not closed; it remains mandatory V1.0.
- M39 RBAC: `fixed_asset.read` and `account.read` Owner/Admin/Accountant/Viewer; asset create/update, journal draft/post, cash receipt and payment post Owner/Admin/Accountant; `approval.approve` Owner/Admin; Operator has no M39 permissions.
- Findings: 0 P0 proven / 0 open P1 in PR #12 scope. Existing M38 catalogue-vs-REST read-permission alignment remains separately OPEN. `ADR-024/025 = DRAFT`, `TD-06 = OPEN`; Room v8/app/** frozen until E5 unlock; C01–C09 NOT_VERIFIED.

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
