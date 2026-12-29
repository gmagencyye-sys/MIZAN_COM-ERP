# PR #29 — M43 Production & Manufacturing Orders — WAVE_CONTRACT

- Scope: M43 only.
- Verified base: `1fb3d55a0e8a30d0504b4b5febbcbd54e02be1bb`; PR #28 merged and Run #595 (`52446150035`) passed 10/10 on exact main SHA.
- Baseline: 37 migrations; PG16/17 assert FORCE RLS = 152. No new table; preserve 152.
- Migration: add only `0038_e4_m43_production_orders_hardening.sql`; migrations `0001..0037` immutable. Workflow exception is limited to `EXPECTED_COUNT` and `ACTUAL_COUNT` 37→38.
- Lifecycle: planned → released → completed; cancellation only from planned/released by owner/admin; no draft/reversal; closed rows immutable; idempotency payload mismatch => 409.
- Consume only at complete, in one atomic transaction. Insert stock_movements issue/receipt and synchronize warehouse_stock. Post balanced inventory_control GL only for positive material cost; zero cost completes with NULL journal_entry_id. No WIP.
- Exact BOM issue quantity: required_qty × planned_qty ÷ output_qty; reject inexact unit_scale precision with 409 and no rounding. Validate matching unit_scale across BOM/item/FIFO layers.
- Finished-goods FIFO layer split must reconcile exact BigInt minor units using the prescribed rounded layer valuation; reject impossible exact split with 409 and full rollback.
- Reject batch/expiry-tracked raw or finished goods with 409 and no stock mutation.
- Extend existing public.production_orders and existing stock_movements, inventory_fifo_layers, warehouse_stock, journal_entries only. No new table. Composite FKs only for BOM and warehouse. New 0038 columns nullable or defaulted for direct M42 inserts.
- Use existing six M43 permissions only; permissions.ts stays exactly 257. Operator can complete. Cost fields are null/hidden without report.cost_margin.read.
- Required evidence: Web Online-Only AR/EN + Light/Dark → REST/Zod/OpenAPI 3.1 → PG16/17 + FORCE RLS 152 + mizan_app grants → exact stock/GL effects and five reconciliations 0.00 → five-role RBAC/cost redaction → Audit → Chromium E2E on exact final HEAD.
- Protected: app/**, 8.json, permissions.ts, migrations 0001..0037, firestore.rules, onlineOnlyGuard.ts, package.json, tsconfig.json, AGENTS.md, GEMINI.md, docs/EXTERNAL_TRUTH_SNAPSHOT.json, secrets, company-accounting.
- One commit per implementation/fix round; never use [skip ci]. Four-commit budget applies only to test-only failures. During initial PR construction, self-discovered defects may be corrected as normal build work and do not trigger BLOCKED. BLOCKED applies after a completed PR's CI exposes a product-code/SQL/protected-file defect, or when the same defect recurs twice; then stop and log it. Pre-push checks: exactOptionalPropertyTypes, duplicate E2E identifiers, migration counts/history, OpenAPI JSON parity, explicit waitFor.
- Draft until exact final HEAD reaches 10/10 SUCCESS. Then RELEASE_READY + REVIEW_REQUEST, wait for Claude FINDINGS and explicit Owner authorization. No merge or PR #30 under this mandate.
