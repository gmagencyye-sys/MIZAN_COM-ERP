# MIZANCOM ERP360 — E4 Closure Evidence Matrix (V1.0 Universal)

- PR #10 — E4 Slice 1: M35 Cost Centers & Dimensions + M36 Budgets & Variance Control.
- Exact code HEAD `b1ac2ba4a851e160ce90ef118273bdc731303f4b`; main base `99159e27318b7dd974207d8a99cf23cee4e88bce`.
- [Run #370 — 51814716933](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/51814716933) — **10/10 SUCCESS**.
- Causality: Run #370 completed before this documentation commit; the docs commit's own Run #371 must not be recorded here.

## 1. E4 vertical closure

| Module | UI | Logic / REST / OpenAPI | PostgreSQL / Security | Financial effect / Audit | Chromium / CI |
|---|---|---|---|---|---|
| M35 Cost Centers & Dimensions | `web-app/src/components/e4/CostCentersView.tsx:73,301`; AR/EN RTL hierarchy and summary | `backend-core/src/http/e4-routes.ts:119,216`; typed contracts; OpenAPI 3.1.0 | Migration 0026; concurrent cycle guard; composite tenant FKs; posting attribution; FORCE RLS | base_amount_minor summaries, reversal-aware balance, audit and M56 dynamic snapshot | Batch 3 Chromium PASS; PG16/17 four E4 tests PASS |
| M36 Budgets & Variance Control | `web-app/src/components/e4/BudgetsView.tsx:72,712`; lifecycle and variance panel | `backend-core/src/http/e4-routes.ts:356,367`; BigInt contracts | Tenant-scoped headers/lines; deterministic header→line locks; guard on eight posting paths | BigInt variance/utilization; zero-budget; 409 rollback without partial journals/postings; advisory and reversals | Chromium within-budget/over-budget 409; PG16/17 concurrency tests PASS |

## 2. SURGICAL_FIX #8070795027

| Finding | Fix | Regression evidence |
|---|---|---|
| Batch3 CASH variance 600 from offset to bank-control 1020 without bank subledger event | E4 offset changed to non-bank liability; zero-CASH assertion retained | `e2e/batch3-browser-e2e.mjs:3044`; assertion `:3618`; Batch3 log records 0.00 AR/AP/INVENTORY/CASH/FIXED_ASSETS |
| P1-A approve/post race | Lock budget headers including draft in id order, then active lines in id order; approve uses same header→line lock order | `backend-core/test-pg/e4-m35-m36-cost-centers-budgets.pg.test.ts:910`; two PG connections; posting waits, then 409 BUDGET_EXCEEDED; zero leaked JEs/postings |
| P1-B legacy self-parent cleanup after CHECK | Migration 0026 moves cleanup ahead of CHECK/composite FK; no 0027 | DDL order regression at test line 264; PG16/17 PASS |
| Previous overspend test still waited at old lines lock | Test barrier follows new header-lock location; existing 201/409 assertions unchanged | Existing cycle/overspend regression line 1035; PG16/17 PASS |

## 3. CI evidence

| Evidence | PG16 | PG17 |
|---|---:|---:|
| Backend unit tests | 138/138 PASS | 138/138 PASS |
| Live PostgreSQL suite | 55/55 PASS | 55/55 PASS |
| E4-specific tests | 4/4 PASS | 4/4 PASS |
| SQL audit | 26 migrations; zero floats | 26 migrations; zero floats |
| ENABLE+FORCE RLS | 146 | 146 |

Other Run #370 jobs: Android APK and Unit/Robolectric PASS; Room v8 checksum `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`; Web 110/110; Batch3, O2C, P2P/Inventory, Mobile/Tablet, Firestore and Docker PASS. Overall 10/10, zero failed/skipped jobs.

## 4. RBAC and protected boundaries

- Permissions remain 187; no #188.
- M35 mapping: `account.read`, `report.financial.read`, `account.create`, `account.update`, `account.deactivate`.
- M36 mapping: `report.financial.read`, `journal_draft.create`, `journal_draft.update`, `approval.approve`, `fiscal_period.lock`.
- Migrations 0001..0025 unchanged; 0026 forward-only; Room v8 hash matches; app/** frozen.
- Workflow diff is only the two previously Owner-approved migration-count counter lines. company-accounting was not inspected or touched.

## 5. Remaining mandatory V1.0 obligations

- All 60 modules remain mandatory; PR #10 closes M35/M36 only.
- Catalogue flags: 44 true / 16 false. Owner vertical closure: 43/60 excluding inherited partial M57.
- ADR-024/025 ACCEPTED; TD-06 OPEN; TD-07/CON-14 OPEN; AUD-09 Android alignment pending E5; M57 partial/open.
- Remaining E4/E5 modules and C01–C09 remain mandatory; C01–C09 NOT_VERIFIED.
- Next: PR #11 — E4 Slice 2, M37 Employees + M38 Payroll via M28.


---

## PR #11 — E4 Slice 2 vertical closure evidence (M37 + M38 + M28)

- PR #11 exact code HEAD: `6827fb4ebbc5aeb296b2891ffe89819c8cfaa76b`; base `main`: `00d7d74365658f8a97a88e4b5d4e719c83fc83d6`.
- [Run #388 — 51843424882](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/51843424882): **10/10 SUCCESS** on exact code HEAD. Keep PR open + Draft until the documentation-head run is also 10/10.
- Migration 0027 is additive and forward-only; total migrations **27**.
- PG16 and PG17 each pass 143/143 backend unit tests, 58/58 live PostgreSQL tests, and prove **149 FORCE RLS** tables. SQL audit: zero FLOAT/REAL/DOUBLE.
- Canonical RBAC remains **187**; no #188. Room v8 Git blob `6439c93eb940c02546814e89c3c41d78bbec1648` equals base and PR HEAD; Android Freeze SHA-256 `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` matches.

### E4 vertical closure

| Module | UI | Logic / REST / OpenAPI | PostgreSQL / Security | Financial effect / Audit | Chromium / CI |
|---|---|---|---|---|---|
| M37 Employees & HR Directory | `web-app/src/components/e4/EmployeesView.tsx:39-45,85-104,134-186` | `backend-core/src/http/hr-payroll-routes.ts:116-181`; `entity.members.read/manage` | Migration 0027; tenant-scoped employee constraints, cost-center/currency links; PG regression `e4-m37-m38-hr-payroll.pg.test.ts:65` | Integer minor units; compensation projection fail-closed; creation/reload persistence audited | Batch3 Run #388: browser employee creation, PostgreSQL verify, reload persistence |
| M38 Payroll Runs & Disbursement | `web-app/src/components/e4/PayrollRunsView.tsx:303-355` | `hr-payroll-routes.ts:184-305`; read `journal_entry.read + report.cost_margin.read`; create/update `journal_draft.create/update`; approve `approval.approve`; post `journal_entry.post`; cancel `journal_draft.delete / approval.reject`; disburse `payment.post` | Migration 0027; employee-period claims; append-only disbursements/allocations; posted payroll immutability; PG regression `e4-m37-m38-hr-payroll.pg.test.ts:9,65,209` | gross 210000; deductions 10000; net 200000; partial 80000 + final 120000; 2 posted payments; 2 disbursements; 3 balanced journals; audit | Run #388 Chromium: distinct Maker/Checker, partial/full M28 cash settlement, no over-allocation, reload posted + paid |
| M28 cash disbursement bridge | `PayrollRunsView.tsx:343-355` | `hr-payroll-routes.ts:291-305`; `payment.post` | Tenant-scoped payment/disbursement/allocation links; FORCE RLS total 149 | Two posted cash payments total 200000; cash/GL variance exactly zero | Batch3 exit code 0; Direct PG AR/AP/INVENTORY/CASH/FIXED_ASSETS require `"0"` |

### RBAC alignment item retained OPEN

- Registry M38 `required_read_permission = expense_claim.read` at `universal-registry-schemas.ts:113`.
- REST GET list/detail requires `journal_entry.read` and `report.cost_margin.read` at `hr-payroll-routes.ts:185-200`.
- Sensitive compensation fields require `sales_invoice.margin.read` + `item.cost.read` + `report.cost_margin.read` at `permissions.ts:304-307`.
- This catalog-to-REST mismatch remains OPEN; REST enforcement remains authoritative. No permission #188.

### Catalogue truth versus vertical completion

- `is_implemented=true`: **46/60**; `false`: **14/60** — `M39,M40,M41,M42,M43,M44,M46,M47,M49,M50,M53,M54,M59,M60`.
- Vertically closed: **45/60**, excluding inherited partial **M57**. All 60 remain mandatory V1.0 Universal; no E4/E5 module is dropped/deferred outside V1.0.
- ADR-024/025 ACCEPTED; TD-06 OPEN; TD-07/CON-14 OPEN; AUD-09 Android alignment OPEN; M57 PARTIAL; C01–C09 NOT_VERIFIED.
- Historical E1/E2 evidence matrix remains unchanged.


---

## PR #12 — E4 Slice 3 vertical closure evidence (M39 Asset & Property Rental Leases)

- PR #12 exact code HEAD: `732e4cf959f4990effcf1fffcffb6edbf3afd2a9`; base `main`: `5d909e632426a18a5abc366d69b76a49b978cf4e`.
- [Run #393 — 51860151339](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/51860151339) — **10/10 SUCCESS** on exact code HEAD. PR #11 main push [Run #390 — 51846869424](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/51846869424) — 10/10 on merge SHA `5d909e632426a18a5abc366d69b76a49b978cf4e`.
- Run #393 verified 28 forward migrations, 151 ENABLE+FORCE RLS, 187 canonical permissions, zero FLOAT/REAL/DOUBLE; PG16/17 each 147/147 backend unit and 61/61 live PG; Web 118/118; Android APK + Unit/Robolectric + Room v8 freeze PASS.
- Room v8 Git blob `6439c93eb940c02546814e89c3c41d78bbec1648`; SHA-256 `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` unchanged and freeze verified.

### E4 vertical closure — M39

| Module | UI | Logic / REST / OpenAPI | PostgreSQL / Security | Financial effect / Audit | Chromium / CI |
|---|---|---|---|---|---|
| M39 Asset & Property Rental Leases | `RentalLeasesView.tsx`; Android `RentalsScreen.kt:102,146,288,358,366,577,776,864` | `rental-leases-routes.ts:125-550`; typed Zod; OpenAPI 3.1; M28 receipt/payment bridge | Migration 0028; tenant FKs, idempotency/unique constraints, append-only collection/deposit rows, 151 FORCE RLS | M28 deposit collect/refund and installment partial/final collection; five balanced journals; no AR/AP control posting; zero AR/AP/INVENTORY/CASH/FIXED_ASSETS variance | `e2e/batch3-browser-e2e.mjs:3870-4109`; `E4_M39_RENTAL_LEASES_BROWSER_E2E=PASS`; reload persistence |

### M39 REST RBAC — Allowed Roles

| Permission | Allowed Roles | Used for |
|---|---|---|
| `fixed_asset.read` / `account.read` | Owner, Admin, Accountant, Viewer | Asset/contract/profitability and cost-center reads |
| `fixed_asset.create` / `fixed_asset.update` | Owner, Admin, Accountant | Asset creation/status updates |
| `journal_draft.create` / `journal_draft.update` | Owner, Admin, Accountant | Lease draft lifecycle |
| `approval.approve` | Owner, Admin | Activate/close/terminate/waive |
| `journal_entry.post` | Owner, Admin, Accountant | Installment accrual / forfeiture journal |
| `cash_receipt.post` | Owner, Admin, Accountant | M28 deposit/installment receipts |
| `payment.post` | Owner, Admin, Accountant | M28 deposit refunds |

Operator has no M39 grants; Viewer remains read-only. Canonical permissions remain 187; no permission #188.

### Android parity and remaining disclosure

- Android native assets/contracts/installments/deposit settlement/profitability are present in `RentalsScreen.kt`, `RentalLeaseViewModel.kt` and `RentalLeaseRepository.kt`; Room v8 remains frozen.
- P2 gap: Android maintenance log/expense is Room-native (`RentalsScreen.kt:366,864`; ViewModel `:230`; repository `:917`) and has no matching Web Online-Only maintenance CRUD/API path. Cloud Mode blocks local Room writes; remains mandatory V1.0.
- Findings in PR #12 scope: **0 P0 proven; 0 open P1**. Existing M38 catalogue/REST read-permission alignment remains separately OPEN.
- Catalogue flags **47/60** true / **13/60** false; vertical closure **46/60** plus `M57 = PARTIAL` (excluded from closed count). All 60 modules and C01–C09 remain mandatory V1.0; C01–C09 NOT_VERIFIED.
- Snapshot causality: Run #393 completed before the documentation commit; this docs commit's own CI is not recorded in `EXTERNAL_TRUTH_SNAPSHOT.json`.

---

## PR #13 — E4/E5 RBAC catalog alignment (non-vertical slice) — 2026-12-26

- Code HEAD 2e9447e663591285ea72fed7db4beeb691a1abf2; Run #400 (51882570525) 10/10 SUCCESS. Commits: e3a4cf8eb1ede2659782e07fc0f1246480e46c40; 15b3c6ee6c801416b2ee764c11e32db3a9d4a74a; 7257f1019de424b375ff74ed42dd75a131600026; 8b8732d81a99ea39d35b1c75d76b8846418cacc4; 18215e22f392e8331c596bcad8fc7318d3f8a313; 2e9447e663591285ea72fed7db4beeb691a1abf2.
- PG16/17 each 148/148 unit, 62/62 live PG, 29 migrations, 0 FLOAT/REAL/DOUBLE, 151 FORCE RLS. Web 118/118; Android APK/Robolectric/Room v8; O2C/P2P/Batch3 Chromium; Firestore/Docker/Mobile/Tablet PASS.
- 257 permissions = 254 Core + 3 Media/Identity; 70 new keys / 200 grants (Owner 70/Admin 70/Accountant 20/Operator 28/Viewer 12).
- Migration 0029 mappings: M38 payroll_run.read; M40 project.read; M41 work_order.read; M42 bom.read; M43 production_order.read; M44 booking.read; M46 crm_lead.read; M50 approval_workflow.read; M53 custom_report.read; M54 e_invoice.read; M59 print_layout.read; M60 printer_profile.read. M48 Roles & Permissions; M47/M49 unchanged; no new tables/RLS.
- M38 registry/REST/Web read guard use payroll_run.read; sensitive fields still require report.cost_margin.read. M38 P2 closed. Regression preserves historical SQL 0023 and checks forward 0029 overlay, including all twelve values and M48 labels.
- PR13 adds no posting/collection/inventory transaction. No new operation vertically closed. Existing O2C/Batch3 reconciliations 0.00 AR/AP/INVENTORY/CASH/FIXED_ASSETS; P2P 0.00 AP/INVENTORY/CASH/GRNI; five assertions unchanged.
- 0 P0 / 0 P1. P2 Docker descriptive count 23 vs actual runtime 29; separate M39 Android/Web maintenance parity debt remains.
- Catalogue 47/60; vertical 46/60; M57 PARTIAL/excluded. All 60 modules mandatory V1.0; ADR-023 FROZEN; ADR-024/025 ACCEPTED; TD-06/TD-07/CON-14/AUD-09 OPEN; C01–C09 NOT_VERIFIED.
- PR #12 main base f9e8d34cf66355787620ebfd1b2890d6a0e142f4 and Run #395 10/10. RELEASE_READY #8082336931. This docs commit's CI is not recorded in Snapshot.

---

## PR #14 — E4 Slice 4 vertical closure evidence (M40 Projects & Time Tracking) — 2026-12-26

- PR #14 branch `feat/pr14-e4-m40-projects-time-tracking`, base `main` SHA `3935d8b1778f934d233f23d7ada2822b88d94204`; exact code HEAD `c66f2e2f69e07bcbe56898bd43e969a77b4d9821`.
- [Run #405 — 51974318613](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/51974318613): **10/10 SUCCESS** on exact code HEAD, completed `2026-12-26T16:23:54Z`. PR remains Draft until documentation-head CI is also 10/10.
- Migration `0030_e4_m40_projects_and_time_tracking.sql` is forward-only; adds no table, preserves **151 FORCE RLS**, enforces fail-closed historical integrity and AE-composite project/employee/currency/cost-center/party FKs. The immutability trigger pins `search_path = pg_catalog, pg_temp`.
- Run #405 PG16 and PG17 each: **151/151 backend unit tests**, **65/65 live PostgreSQL tests**, true TCP two-connection concurrency with independent PIDs, **30 migrations**, **151 FORCE RLS**, **zero FLOAT/REAL/DOUBLE**.
- Web PWA **121/121** tests; typecheck and production build PASS. Android APK + Unit/Robolectric PASS; Room v8 checksum exactly `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.

### E4 vertical closure — M40

| Module | UI | Logic / REST / OpenAPI | PostgreSQL / Security | Financial effect / Audit | Chromium / CI |
|---|---|---|---|---|---|
| M40 Projects & Time Tracking | `web-app/src/components/e4/ProjectsTimeView.tsx:411,480,756,778`; AR/EN RTL; project lifecycle, time-entry form, budget/time summary | `backend-core/src/http/projects-time-routes.ts:145-454`; `GET /projects/assignable-employees`, projects, statuses, time entries and Maker/Checker; OpenAPI 3.1.0 | Migration 0030; AE-composite FKs, fail-closed prechecks, 151 FORCE RLS, idempotency + request hash, approved-entry UPDATE/DELETE freeze | BigInt/AUD-09 decimal strings; no journal/posting automation; audit on transitions; M56 dynamic backup includes `projects` + `time_entries`; all five reconciliation views remain zero | `e2e/batch3-browser-e2e.mjs:4109-4220`; `E4_M40_PROJECTS_TIME_BROWSER_E2E=PASS`; Maker self-approval 403 / Checker 200; reload and PG persistence |

### M40 RBAC — canonical permissions (257; no #258)

| Permission | Allowed roles | Purpose |
|---|---|---|
| `project.read` | Owner, Admin, Accountant, Operator, Viewer | Project list/detail; sensitive cost fields separately gated |
| `project.create`, `project.update`, `project.complete`, `project.cancel` | Owner, Admin | Project lifecycle |
| `time_entry.read` | Owner, Admin, Accountant, Operator, Viewer | Time-entry reads |
| `time_entry.create`, `time_entry.update`, `time_entry.submit` | Owner, Admin, Operator | Operational time entry |
| `time_entry.approve`, `time_entry.reject` | Owner, Admin | Maker/Checker controls |

- Operator employee picker: `GET /api/v1/entities/:ae_id/projects/assignable-employees` (`projects-time-routes.ts:145-160`) returns active employees with minimal identity fields; it adds no permission key and exposes no compensation.
- `report.cost_margin.read` controls sensitive project budget/cost/hourly-rate/computed-amount projections. Money and amounts serialize as canonical decimal-integer strings; arithmetic uses BigInt and the approved rounding engine.
- The PG test `backend-core/test-pg/e4-m40-projects-time.pg.test.ts:257-704` covers CRUD, role matrix, cost redaction, AE A/B, M56 snapshot and the five reconciliations. Two-connection concurrency is in lines 705-785.

### Findings, parity and remaining V1.0 obligations

- Chromium confirms 45 minutes × 10,000 minor units = **7,500**; Maker self-approval returns 403; a distinct Checker approves (200); data remains after reload and is verified directly in PostgreSQL.
- Batch 3 log explicitly records **0.00 AR/AP/INVENTORY/CASH/FIXED_ASSETS variance**. M40 creates no automatic journal entries, so no new accounting/inventory posting is claimed.
- Catalogue is **48/60 true**, **12/60 false**: `M41, M42, M43, M44, M46, M47, M49, M50, M53, M54, M59, M60`. Vertical closure is **47/60**, excluding inherited `M57 = PARTIAL`. All M01–M60 remain mandatory V1.0 Universal.
- **Android M40 parity = OPEN (E5)**; this PR closes M40 only for Backend/PG/Web/Chromium. No `app/**` or Room v8 change/unlock is authorized.
- Findings: **0 P0 proven; 0 open P1 in PR #14 scope**. P2: Migration 0030 enforces AE-composite FKs in PostgreSQL, but Drizzle does not declare every corresponding composite relationship; retain this schema-representation parity disclosure. M39 Android maintenance-log still has no Web Online-Only CRUD/API counterpart.
- `ADR-023 = FROZEN`; `ADR-024/025 = ACCEPTED`; `TD-06 = OPEN`; `TD-07/CON-14 = OPEN`; `AUD-09 Android alignment = OPEN (E5)`; `M57 = PARTIAL`; `C01–C09 = NOT_VERIFIED`. Historical E1/E2 evidence matrix remains unchanged.
- Snapshot causality: Run #405 completed before the documentation commit; the documentation-head CI and later main-push CI are not recorded in `EXTERNAL_TRUTH_SNAPSHOT.json`.


---

## E4 Slice 5 — PR #15 M41 Work Orders & Maintenance — 2026-12-27

| Evidence item | Verified result |
|---|---|
| PR / merge | PR #15 Squash and merge, `2026-12-27T01:17:46Z`; Merge SHA `873c26104ed145db4fc822b6c6d4957d688b8d06` |
| PR code HEAD / CI | `083b4e56a39588d3e7fbd02523bf24c8643dfc46`; Run #437 / `52035591145`; 10/10 SUCCESS; completed `01:10:36Z` |
| Main push CI | Run #438 / `52036977054`; exact Merge SHA; 10/10 SUCCESS; `01:17:48Z–01:23:23Z` |
| Merge audit marker | `AUDIT_PASS_MERGED`, PR comment ID `8108589656` |
| Main baseline | 31 migrations (`0001..0031`); 151 FORCE RLS; 257 canonical permissions; 49/60 implemented flags; Room v8 SHA-256 unchanged |
| Owner SQL decision | Migration 0031 `SET search_path = pg_catalog, pg_temp` accepted as intentional security hardening compatible with `sql:audit` |

### M41 vertical evidence boundary

M41 is recorded as delivered across **Backend / PostgreSQL / Web Online-Only / Chromium**. This is not Android parity closure and is not a claim that all M41 follow-up UI/negative-side-effect hardening is complete.

Immediate follow-up scope remains open: (1) type and priority filters; (2) cost summary cards with null redaction; (3) Chromium `page.reload()` and UI-freeze proof; (4) Before/After row counts proving no journal, inventory or M28 side effects.

No new accounting or inventory posting operation is claimed closed by this slice. Reconciliation invariants remain AR/AP/INVENTORY/CASH/FIXED_ASSETS = `0.00`.

### Open parity and governance obligations

- Android M41 parity = **OPEN (E5)**.
- M39 maintenance parity = **P2 OPEN**.
- M57 = **PARTIAL**; TD-06 = **OPEN**; TD-07 / CON-14 = **OPEN**; AUD-09 (E5) = **OPEN**.
- C01–C09 = **NOT_VERIFIED**; GitHub CI is not physical-device or production-live evidence.
- All M01–M60 remain mandatory V1.0 Universal obligations; no module is dropped or deferred.

### Causality

Run #437 and Run #438 completed before this evidence-matrix update was authored. CI for this documentation PR and any later main push are not pre-recorded here.


## E4 — M41 PR #17: currency-safe summary and UI/E2E follow-up evidence

| Gate | Evidence |
|---|---|
| PR | [#17](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/pull/17), merged by squash |
| Merge SHA / main HEAD | `ab336cceeb874027c069793216af14fa76870cff` |
| PR-head CI | Run #444 / `52045840053`; PR HEAD `4722e53da945285c7ac8727bb9398562fd004976`; 10/10 SUCCESS |
| Main-push CI | Run #445 / `52054643466`; exact merge SHA; 10/10 SUCCESS; completed `2026-12-27T04:11:37Z` |
| Merge audit marker | `AUDIT_PASS_MERGED`, PR comment ID `8111585400` |
| Currency-safe aggregation | `backend-core/src/db/pg-work-orders-repository.ts:330-373`; contract `backend-core/src/contracts/work-orders-schemas.ts:145-168` |
| Web currency cards | `web-app/src/components/e4/WorkOrdersView.tsx:70-95` |

### M41 vertical evidence boundary

PR #17 hardens the delivered Backend / PostgreSQL / Web Online-Only / Chromium slice. Cost totals are calculated per currency using BigInt; a mixed-currency result is represented as currency buckets rather than an invalid cross-currency scalar. Web cards format each bucket using its own currency code/scale, and cost visibility remains permission-redacted.

The PR-head and exact main-push workflow runs both passed 10/10. These are CI container/emulator results; they do not establish C01–C09 physical-device or production-live gates. Android M41 parity remains OPEN (E5).

### Accounting boundary and open P2

No new accounting journal or inventory posting operation is claimed closed by PR #17. Reconciliation invariants remain AR/AP/INVENTORY/CASH/FIXED_ASSETS = `0.00`. **P2 remains OPEN:** total cost variance semantics where open and cancelled work orders are included require an explicit accounting decision. Currency-safe grouping is not a resolution of that policy question.

### Governance

- M39 maintenance parity = P2 OPEN; M57 = PARTIAL; TD-06 = OPEN; TD-07 / CON-14 = OPEN; AUD-09 (E5) = OPEN.
- ADR-023 FROZEN; ADR-024 / ADR-025 ACCEPTED; no E5 unlock of `app/**` or Room v8 is implied.
- C01–C09 = NOT_VERIFIED; all M01–M60 remain mandatory V1.0 Universal obligations.

### Causality

Run #444 and Run #445 completed before this documentation commit. This documentation PR's CI and its later main-push CI are not pre-recorded here.


---

## E4 Slice 6 — PR #19: M42 Bill of Materials (BOM) — 2026-12-27

| Evidence gate | Verified result |
|---|---|
| PR / code HEAD | [PR #19](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/pull/19); 7 commits; HEAD `d390f4f8643497e34d9540554e4a45e0011eb093`; 50 files |
| Merge | Squash SHA `27cbccdcd3e1e1032203d3983ceb1cb93c444c12`; verified as exact `main` HEAD |
| PR CI | [Run #451 / 52139664805](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/52139664805) — 10/10 SUCCESS |
| Main-push CI | [Run #452 / 52147257005](https://github.com/gmagencyye-sys/MIZAN_COM-ERP/actions/runs/52147257005) — 10/10 SUCCESS on exact Merge SHA |
| Audit v2.1 | PG16 71/71; PG17 71/71; Backend 162/162; Web 130/130; 32 migrations / zero float; OpenAPI zero drift; Room v8 checksum preserved; Batch 3 Chromium marker PASS |
| Mutations | M2–M5 applied and killed; M1 (#15) not applied due to audit-script matcher and is not claimed killed |
| Merge marker | `AUDIT_PASS_MERGED`, PR comment ID `8126703757` |

### M42 vertical scope and evidence
- **UI:** `web-app/src/components/e4/BomView.tsx`, Web Online-Only; typed API client; catalogue updated to 50/60.
- **Backend:** Hono REST routes, Zod contracts, BIGINT decimal-string quantities, OpenAPI 3.1, idempotency and expected-version conflict handling.
- **PostgreSQL:** additive Migration `0032_e4_m42_bom_hardening.sql`; tenant-scoped BOM headers/lines, fail-closed integrity checks, cycle prevention, immutability/freeze triggers and concurrency protections.
- **Chromium:** Batch 3 proves create/update/deactivate/reload lifecycle, active M18 item lookup, audit trail, and zero accounting/inventory/production side effects.
- **RBAC:** existing 257 canonical permissions only; `bom.read` available to five roles; `bom.create/update/deactivate` Owner/Admin only; no #258.
- **RLS/schema:** no new table/RLS count increase; 151 FORCE RLS remains unchanged. Workflow modification is only the two migration-count literals 31→32.
- **Room:** frozen v8 SHA-256 `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.

### Accounting / inventory result
M42 adds BOM definitions only. It does not generate journals/postings, stock movements, FIFO valuation/consumption, cash transactions or production orders. No accounting/inventory operation is claimed newly closed. Reconciliation invariants AR/AP/INVENTORY/CASH/FIXED_ASSETS remain `0.00`.

### Remaining P2 and platform boundaries
1. M42 Web test gap: assert create/edit/deactivate controls are hidden for `bom.read`-only.
2. M42 Web test gap: assert `BomView` error banner appears on failed save/deactivate.
3. Android M42 parity = OPEN (E5).
4. M41 P2 accounting policy: include/exclude open and cancelled work orders in total cost variance remains an Owner/accounting decision; Android M41 parity OPEN (E5).
5. M39 P2: Android maintenance-log/expense capability has no Web Online-Only CRUD/API parity.
6. M57 = PARTIAL; TD-06, TD-07, CON-14, AUD-09 (E5) = OPEN; C01–C09 = NOT_VERIFIED.
7. ADR-023 FROZEN; ADR-024/025 ACCEPTED without unlocking `app/**` or Room v8. All 60 modules remain mandatory V1.0.

### Snapshot causality
Run #451 and exact main-push Run #452 completed before this evidence update. PR #20's own CI and subsequent main-push CI are intentionally absent from the snapshot.

---

## PR #26 — M32–M34 evidence baseline + M39/M40 implementation (IN PROGRESS)

- Base: main 9daae42ca354bf899399f746cbeba619d86e70d6. Branch: feat/pr26-e4-m39-m40-evidence-parity.
- Programming scope: M39 + M40 only. M32–M42 rows here record existing evidence and do not expand PR programming scope.
- Ownership: ChatGPT code/tests/docs/CI/merge exception approved by Owner; on 2026-12-29 the Owner stopped ChatGPT and transferred the remaining work to Claude.
- CI: PENDING. No vertical closure is claimed until exact PR HEAD 10/10, squash merge, and exact main push 10/10.

### Existing Batch 3 evidence — M32, M33, M34

| Module | Android Cloud evidence | Backend / Web evidence | Interpretation |
|---|---|---|---|
| M32 Fixed Assets | Batch3CloudScreen.kt:141-181,217-233; Batch3ExpensesAssetsSection.kt:480-610; MizanBackendRestClient.kt:2668-2757 | batch3-routes.ts:673-834; FixedAssetsView.tsx:58+; batch3-browser-e2e.mjs:4366+ | Cloud code exists on both platforms; full module-level parity/closure is not inferred. |
| M33 Depreciation Runs | Batch3ExpensesAssetsSection.kt:543-610; MizanBackendRestClient.kt:2759-2805 | batch3-routes.ts:836-925; FixedAssetsView.tsx:47-76,125-180; batch3-browser-e2e.mjs:2505+ | Cloud code exists on both platforms; complete behavior equivalence remains unverified. |
| M34 Operational Expenses | Batch3ExpensesAssetsSection.kt:49-479; MizanBackendRestClient.kt:2597-2665 | batch3-routes.ts:541-668; ExpenseClaimsView.tsx:62+ | Existing Cloud paths only; no new M34 effect is claimed in PR #26. |

### M39 — maintenance records and associated operational expenses

| Gate | Code evidence | CI state |
|---|---|---|
| Web | RentalMaintenanceRecordsSection.tsx:27-220; mounted inside RentalLeasesView selected-contract panel | Pending |
| REST/Zod/OpenAPI | rental-leases-routes.ts:269-320; rental-leases-schemas.ts; openapi-generator.ts | Pending |
| PostgreSQL | Migration 0036_e4_m39_rental_maintenance_records.sql:1-87; BIGINT minor units; AE+contract/currency FKs; FORCE RLS; mizan_app grants; terminal-state trigger | Pending PG16/17 |
| Persistence/audit | pg-rental-leases-repository.ts:919-1108; idempotency, active-contract requirement, tenant transaction and audit events | Pending |
| Tests | e4-m39-rental-leases.pg.test.ts; batch3-browser-e2e.mjs — create/update/lifecycle/isolation/audit/reload | Pending |

Maintenance expenses are operational records only. This PR intentionally creates no journal, cash or inventory posting; no reconciliation closure is claimed.

### M40 — seven Drizzle AE-composite FKs

- Schema names: fk_projects_ae_cost_center, fk_projects_ae_party_link, fk_projects_ae_manager_employee, fk_projects_ae_currency, fk_time_entries_ae_project, fk_time_entries_ae_employee, fk_time_entries_ae_currency.
- Implementation: backend-core/src/db/schema.ts:1680-1760. Structural assertion: backend-core/test/sql-and-drizzle-static-audit.test.ts.
- No migration 0001..0035 changed; no new M40 migration. PostgreSQL 16/17 proof pending.

### PR #26 protected boundaries

- The only Workflow edits permitted by the Owner exception are the exact EXPECTED_COUNT and ACTUAL_COUNT comparison literals (35→36) in .github/workflows/mizan-ci-postgres-and-android.yml. No other Workflow line is authorized.
- app/**, Room v8 8.json, permissions.ts, firestore.rules, onlineOnlyGuard.ts, migrations 0001..0035 and docs/EXTERNAL_TRUTH_SNAPSHOT.json are not changed.
- Canonical permissions remain 257; permission #258 is absent.
- Android gaps remain mandatory V1.0 obligations and are not marked matched/closed under the app/** and Room v8 freeze.

### M39 follow-up hardening — rental contract lifecycle guard

- Maintenance PATCH locks the parent rental contract and rejects changes unless its status is `active` (`409 RENTAL_CONTRACT_NOT_ACTIVE`).
- PostgreSQL regression coverage creates a non-terminal maintenance record, terminates its rental contract, verifies PATCH rejection, and confirms the stored status and BIGINT minor-unit amount remain unchanged.


---

## PR #27 — M41 cost-variance semantics + M42 BOM permission/error regressions (implementation record; not a closure claim)

- Base `main`: `58513600f2d7db381fa50d3cf6662eda70489df1`; branch: `feat/pr27-e4-m41-m42-cost-variance-bom-tests`; scope is exactly M41 + M42.
- M41 decision is encoded in the PostgreSQL summary: official `totals_by_currency` includes only `completed` work orders; `open` and `in_progress` are reported in separate per-currency indicative totals; cancelled work orders are excluded from official variance and expose incurred actual spend in a separate per-currency array. Aggregation uses BigInt signed-64 checks and never mixes currencies. Without `report.cost_margin.read`, all amounts in all three groups are null.
- M42 adds explicit Web and Chromium evidence for `bom.read`-only users (no create/edit/deactivate controls) and visible error banners on failed save and failed deactivate; no permission catalog expansion.
- The OpenAPI 3.1 generator and generated contract describe the added summary arrays. No migrations, workflow files, permission catalog, Android source, Room schema or financial-posting paths were changed.
- PG16/17 and Chromium CI evidence remains pending on the final PR HEAD. This section is implementation evidence only; it does not certify vertical closure. Android Cloud parity remains an open mandatory gap.

---

## PR #27 Owner-authorized M41 cancellation actual-spend and P3 contract addendum (implementation; CI pending)

- The Owner authorized a limited in-PR change after Claude's review.
- This Owner decision supersedes the earlier PR #17 note that the inclusion of open/cancelled work orders in official variance remained unresolved: official variance is completed-only; ongoing and cancelled amounts remain in their separate arrays.
 Optional `actual_cost_minor` is now supported on the cancel route, passed to the repository and recorded in the cancel audit summary. It remains non-negative signed-64 BigInt minor units. Omission uses `COALESCE` and preserves the existing database value.
- The cost-write authorization intentionally mirrors `/complete`: the route checks `work_order.cancel` (as `/complete` checks `work_order.complete`) and does not impose an additional `report.cost_margin.read` write check. That read permission continues to redact response amounts only. Canonical permission definitions/role assignments are unchanged (257; no #258).
- Web cancel input and Chromium/PG tests now use the actual UI/API path. The former direct SQL actual-cost updates were removed. Negative/overflow values, no-cancel-permission, cross-tenant isolation and idempotency payload mismatch are covered. Audit, no journal/posting/stock/payment side effects and 0.00 reconciliation checks are included.
- `ongoing_totals_by_currency` and `cancelled_actuals_by_currency` are required by Zod/OpenAPI/Web API. PG regression coverage verifies two completed currencies produce null top-level aggregates and distinct per-currency completed totals.
- No new migration or Workflow edit is included. This is implementation evidence, not a vertical-closure claim. The new final HEAD's CI has not started at the time of this note; no run identifier/result is recorded until observed live.



## Owner execution update — 2026-12-29 (PR #28; not a closure claim)

- PR #27 (M41+M42) is merged at `941784c1a90052c7b67ba36a1e802171280f8a0f`.
- PR-head Run #525 (`52419298875`) verified completed with 10/10 SUCCESS; exact main-push Run #526 (`52420902655`) verified completed with 10/10 SUCCESS on the merge SHA. `AUDIT_PASS_MERGED` was recorded in `BRIDGE.md`.
- Owner-approved E4 map: PR #28 M41; PR #29 M43; PR #30 M44+M46; PR #31 M47+M49; PR #32 M50.
- M41 root correction is being implemented in PR #28: forward migration `0037`, nullable actual-cost model, field completion separated from financial pricing, one-time finalized pricing, pending-pricing counter, actual-cost redaction-state flag, per-work-order assignment state, OpenAPI and PG/REST/Chromium coverage.
- **M41 status: IN PROGRESS / NOT CLOSED.** PR #28 requires 10/10 SUCCESS on its exact final HEAD, release evidence and independent Claude review. No merge or E4 closure claim is authorized by this update.
- Android parity remains `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`; no Android implementation is claimed.


---

## 2026-12-29 — PR #28 M41 root closure verified; PR #29 M43 execution

### PR #28 closure evidence (Web/PG closure; Android freeze remains)

| Evidence | Verified value |
|---|---|
| PR state | #28 CLOSED and MERGED |
| PR-head validation | Run #594 / Actions run `52444936590` — success on exact PR head |
| Main-push validation | Run #595 / Actions run `52446150035` — 10/10 SUCCESS |
| Merge SHA / current main baseline | `1fb3d55a0e8a30d0504b4b5febbcbd54e02be1bb` |
| Forward migration count | 37 (`0001..0037`) |
| FORCE ROW LEVEL SECURITY | 152 public tables |
| Historical closed rows | Existing closed production/work-order rows whose legacy material-cost value is `0` remain unchanged and immutable; no backfill or reinterpretation. |

The PR-head and main-push runs were independently retrieved from GitHub Actions; the main branch currently points to the stated merge SHA. This closes the Web/PG M41 root-correction evidence for PR #28 only. It does not close Android parity or authorize PR #30.

### PR #29 — M43 Production & Manufacturing Orders (implementation in progress; not closed)

| Layer | Current evidence | Closure state |
|---|---|---|
| Web UI | `ProductionOrdersView.tsx`: Online-Only; Arabic/English; Light/Dark tokens; permission-driven action and cost projection | Implemented in branch; CI/E2E proof pending |
| REST / Zod / OpenAPI | Production-order lifecycle routes, schemas, generated OpenAPI paths and response schemas | Implemented; generator parity job pending |
| PostgreSQL | Forward-only `0038_e4_m43_production_orders_hardening.sql`; existing `production_orders` and inventory/GL tables only; FORCE RLS target remains 152 | Implemented; PG16/17 proof pending |
| Inventory / GL | Atomic complete path, exact component quantities, two exact finished FIFO layers, zero-cost NULL journal reference | Regression tests added; 0.00 proof pending CI |
| RBAC / Audit | Existing six M43 permissions; operator completion with cost redaction; create/update/release/complete/cancel audit paths | Regression tests added; CI proof pending |
| Chromium | Independent M43 BOM and operator create→release→complete path; owner/operator cost projection checks | E2E added; exact-head CI proof pending |
| Android | No app/** or Room v8 changes permitted | `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE` |

PR #29's HEAD is intentionally treated as a live GitHub value rather than pinned in this evidence entry because implementation commits continue during the initial build. No CI run ID is recorded as final evidence here: only a run completed on the exact final PR HEAD can support RELEASE_READY. M43 remains NOT CLOSED until PG16/17, Web, OpenAPI parity, reconciliation, RBAC/Audit and Chromium E2E all pass on the same exact HEAD.


## 6. PR #30 — M44 Resource Bookings + M46 CRM (implementation evidence; not closed)

- Verified preceding wave: PR #29 M43 merged on dd33d5aefd50895afb7dafa571df466a63c2ace1; PR Run 52469771921; main-push Run 52539501523; 38 migrations before PR #30.
- PR #30 forward migration 0039_e4_m44_m46_bookings_crm_hardening.sql is additive over 0001..0038; no new public tables; FORCE RLS target remains 152; no protected Android/Room/permissions assets are changed.
- M44 implementation in feat/pr30-m44-bookings-m46-crm:
  - Web Online-Only BookingsWorkspaceView.tsx: resource create/update/deactivate, booking create/update, check-in/check-out/cancel, bilingual price/tax/invoice-status projection.
  - REST/Zod/OpenAPI: resource and booking routes; whole-minute timestamp contracts; only tentative|confirmed|checked_in|completed|cancelled; check-out transitions to completed.
  - PostgreSQL: resource row locks, half-open exclusion overlap handling, immutable BigInt price/tax snapshots, ceiling billable_slots, optimistic version, idempotency and audit.
  - Draft invoice: POST /api/v1/bookings/{booking_id}/draft-invoice?ae_id=...; permission pair booking.read + sales_invoice.create; server resolves open fiscal period and FX; shared insertDraftSalesInvoiceInTx helper keeps invoice and one-time booking link in the same transaction; invoice is Draft and GL effect is 0.00.
- M46 implementation:
  - Web CrmWorkspaceView.tsx supports lead update/stage, one-time conversion, opportunity update and won/lost close.
  - CRM permissions use only crm_lead.* and crm_opportunity.*; viewer read is denied; owner/admin write only.
  - Conversion reuses an existing same-entity customer party link or creates a new party through the configured base currency and AR control mapping; no fallback account is invented.
  - Won/lost close does not create an invoice or GL entry.
- Regression coverage added: M44 schema/BigInt contract tests, PostgreSQL lifecycle/draft-invoice tests, M46 PostgreSQL conversion/update/close tests, Web workspace/API tests, and Batch 3 Chromium M44/M46 flows. Full-chain migration expectations are 39 while historical upgrade fixtures remain historical.
- Android for both modules: GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE.
- Closure state: NOT CLOSED. The implementation and tests are on the PR branch, but no 10/10 SUCCESS result on the exact final PR #30 HEAD is recorded in this matrix yet. Do not infer closure from intermediate CI runs or file presence.


---

## 2026-12-29 — PR #29 / PR #30 exact CI closure evidence (Web/PG scope only)

| Module | Merged PR / exact PR CI | Exact main-push CI | Web/PG disposition | Android parity |
|---|---|---|---|---|
| M43 Production & Manufacturing Orders | PR #29, HEAD `b6733fea97618c1b669ac11ed1060837f3517aa2`, Run `52469771921` — 10/10 SUCCESS | Run `52539501523` — 10/10 SUCCESS on `dd33d5aefd50895afb7dafa571df466a63c2ace1` | Web/REST/PG vertical evidence merged; retain residual P3 items in progress record | `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE` |
| M44 Resource Bookings | PR #30, HEAD `4966e2412e5fc0c290e4a56233c15ee48137f792`, Run `52599731162` — 10/10 SUCCESS | Run `52601253574` — 10/10 SUCCESS on `5162cc23fc589c17ad60e4c44fd4d1a15961f665` | Web/REST/PG vertical evidence merged; P3-02/P3-03/P3-06 remain open | `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE` |
| M46 CRM | PR #30, HEAD `4966e2412e5fc0c290e4a56233c15ee48137f792`, Run `52599731162` — 10/10 SUCCESS | Run `52601253574` — 10/10 SUCCESS on `5162cc23fc589c17ad60e4c44fd4d1a15961f665` | Web/REST/PG lifecycle merged; no automatic invoice/GL on won/lost close | `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE` |

- Main baseline after PR #30: 39 migrations (`0001..0039`), FORCE RLS = 152, canonical permissions = 257.
- PR #30 used the Owner-authorized override of pending Claude exact-head review; do not describe the merge as Claude-approved. OpenAPI P2-01 was repaired before merge. P3-02, P3-03 and P3-06 remain tracked, not closed.
- This table records Web/REST/PG CI closure evidence only. It does not set Android rows to MATCHED, close E4 as an aggregate, or verify C01–C09.


## PR #32 — M47 / M49 evidence (2026-12-30)

| Area | Evidence / current status |
|---|---|
| Migration / RLS | Migration 0040 only; FORCE RLS remains 152. Reclaim SECURITY DEFINER ownership is explicitly `mizan_owner` with NOSUPERUSER/NOBYPASSRLS and scoped grants/policy. Search path: `pg_catalog, pg_temp`. |
| PostgreSQL tests | Added `e4-m47-m49-sites-attachments.pg.test.ts`; includes site caps/cycles/main transfer, active warehouse/open work-order blockers, attachment validation, orphan cleanup after DB insert failure, target-read authorization, archive/purge replay, negative RELEASE and 0.00 GL delta. Run #745 passed 10/10 on prior exact HEAD `1c376269`; [127] then identified the reactivation quota/parent gap and the missing-target 404 regression, now addressed in this repair commit. |
| Web | Added `SitesAttachmentsView.tsx` and API client methods; AR/EN, RTL/LTR, Light/Dark tokens, Online-Only and permission-gated controls. Run #745 passed 10/10 on prior exact HEAD; [127] identified missing focused Web coverage, added in this repair commit. |
| Chromium | Extended Batch 3 browser runner with M47 create/edit/main transfer/reload and M49 upload/archive/purge assertions, quota RELEASE and unchanged GL balance. Run #745 passed 10/10 on prior exact HEAD; this repair does not alter the browser runner. |
| D8 flags | Existing registry flags retained; no permission catalog changes. |


## PR #32 — M47/M49 exact-head Run #739 and [118] repair status (2026-12-30)

- Run #739 (52623864255) was prior-head evidence only. Run #745 (52638594351) completed 10/10 SUCCESS on exact PR HEAD 1c3762694f9a44fcd1ab7a615c802354bc186df9; it includes the post-reload/re-auth browser assertion and is recorded in RELEASE_READY comment 8201545770.
- Claude FINDINGS [127] closed the prior [118] review items except the newly identified P1 reactivation bypass and documented P2/P3 gaps. This repair addresses P1-1, restores 404 for null/missing attachment targets while preserving 409 for final targets, adds focused Web behavior tests, and corrects the stale status statements. Run #745 predates this repair commit; no new run number or result is asserted in this matrix.
- P3 debts: Drizzle sites version >= 1 CHECK; audit assertions for site.updated/site.deactivated; purge cancel and post-expiry immediate=false tests; post-reload parent/main reassertion; failed-save form retention; preserving edits when status is set inactive. Full 0001–0040 under one NOSUPERUSER/NOBYPASSRLS migrator remains unproven because protected 0022/0023 are admin-bootstrapped.


## PR #33 — M50 status (2026-12-30)
- PR #32 exact final HEAD `5bf3eb1d5a0946e60833a12854bd8b7902822f55`; PR Run #747 / `52641638503`, Main Run #748 / `52643824463`, Main Run #749 / `52645033998`. Current base `main=8f8dec2cde8cfd17d765a6b06484d0c17634c3fd`.
- PR #33 / M50: Draft, unmerged. Run `52856948388` was 10/10 SUCCESS on HEAD `c894fed`; the independent review of that HEAD returned NOT_MERGEABLE (three P1), addressed in a later commit that needs its own CI run and re-review. No E4 aggregate or C01–C09 closure is claimed.
- M50 requirements: multi-stage workflow definitions and per-stage approvals for the eight M45 document types; P0-1/P0-2 are mandatory blockers. Target migration count 41; FORCE RLS=152; permissions=257.
