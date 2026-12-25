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
