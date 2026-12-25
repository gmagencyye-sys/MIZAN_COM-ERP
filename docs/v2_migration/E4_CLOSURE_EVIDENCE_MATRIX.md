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
