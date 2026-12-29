# WAVE_CONTRACT — PR #30: M44 Resource Bookings + M46 CRM completion

- Repository: `gmagencyye-sys/MIZAN_COM-ERP`
- Base branch / verified base SHA: `main` / `dd33d5aefd50895afb7dafa571df466a63c2ace1` (verified live 2026-12-29).
- PR #29: merged and closed; squash merge SHA `dd33d5aefd50895afb7dafa571df466a63c2ace1`; exact PR-head Run `52469771921` 10/10 SUCCESS; exact main-push Run `52539501523` 10/10 SUCCESS.
- Baseline: 38 forward migrations; 152 FORCE RLS tables. PR #30 adds only forward migration `0039_e4_m44_m46_bookings_crm_hardening.sql`; no public table; FORCE RLS remains 152.
- Scope: M44 bookings/resources only (rental scope already covered by M39 leases); M46 CRM Leads & Opportunities completion. No other module scope.
- Ownership: ChatGPT is sole code/docs/CI writer. Claude is read-only independent reviewer. Owner alone controls scope, further PRs and merge.
- Branch: `feat/pr30-m44-bookings-m46-crm`; Draft until exact final HEAD reaches 10/10 SUCCESS.
- Migration 0001..0038 are immutable. Workflow exception: only `EXPECTED_COUNT` and `ACTUAL_COUNT` migration literals 38→39 in `.github/workflows/mizan-ci-postgres-and-android.yml`. No other protected path changes.
- Protected exclusions: `app/**`, Room `8.json`, `permissions.ts` (257 keys exactly; do not edit), migrations `0001..0038`, `firestore.rules`, `onlineOnlyGuard.ts`, `package.json`, `tsconfig.json`, root `AGENTS.md`/`GEMINI.md`, `docs/EXTERNAL_TRUTH_SNAPSHOT.json`, secrets, and `company-accounting` (never inspect/touch). No Neon, Railway, Branch Protection, force-push or `[skip ci]`.

## Owner decisions D1–D10 (controlling)

- D1 — M44 scope: bookings and resources only. Rental/leasing is already covered by M39.
- D2 — pricing and one-time draft invoice: capture BigInt price/currency/tax snapshots at booking creation; recalculate atomically when time/resource changes before completion. No deposits and no parallel GL posting. A separate one-time `POST /api/v1/bookings/:id/draft-invoice` is permitted only for `completed` bookings (after check_out); create a sales invoice in Draft and link `sales_invoice_id` to booking in the same transaction. Second attempt returns 409. Authorization is `sales_invoice.create` + `booking.read`, allowing operator and excluding viewer. Server resolves the open fiscal period from `issue_date`; missing open period returns 409. Require a valid customer `party_link_id`, a tax snapshot, and an exchange rate for non-base currency; missing prerequisite returns 409 without mutation. Request carries `due_date`, which must not precede `issue_date`.
- D3 — tentative bookings reserve the slot. Every status except `cancelled` blocks overlap.
- D4 — half-open `[starts_at_utc, ends_at_utc)`; adjacent bookings may touch exactly. Times must be exact whole minutes (no seconds/fractional seconds); reject using the existing 422/400 catalog semantics.
- D5 — CRM lead conversion is atomic and one-time (second conversion 409), creating a Party or linking a Party in the same accounting entity; Opportunity creation is optional. Closing an Opportunity as `won` never auto-creates an invoice and creates no GL entry.
- D6 — replace CRM guards using `party_identity.read` / `party_link.create` with canonical `crm_*.read` and CRM write keys. Viewer must receive 403 and no CRM data. Update web, PG, and Batch 3 fixtures to canonical `crm_*` keys without deleting or weakening assertions; add viewer no-read proof.
- D7 — CRM create/update/convert/close writes remain owner/admin only.
- D8 — sourcebook conflict: explicitly record that the Owner's universal V1.0 Zero-Drop mandate overrides the sourcebook rows 3271–3272 classification “deferred”. M44 and M46 remain mandatory V1.0 scope; they are not deferred or removed.
- D9 — add only `slot_minutes` to `booking_resources`, positive integer default 60 and CHECK > 0. Existing `slot_rate_minor` and `currency_code` are reused; do not duplicate either. Billable slots are deterministic BigInt ceiling: `(duration_minutes + slot_minutes - 1) / slot_minutes`, with duration > 0. Capture total at booking creation; recalculate atomically on time/resource update before completion. Test exact multiple and non-multiple durations.
- D10 — owner/admin configure resource tax as `tax_rate_id XOR tax_category`; preserve existing resources with safe migration defaults, enforce the rule in API and a suitable CHECK. Snapshot tax on booking creation and when changing resource before completion. Operator invoice creation does not require `tax_policy.read`.

## Mandatory corrections / exact existing schema facts

1. Valid booking states are exactly `tentative`, `confirmed`, `checked_in`, `completed`, `cancelled`. There is no `checked_out`; `check_out` action transitions to `completed`.
2. Existing 0009 column names are `booking_resource_id`, `starts_at_utc`, `ends_at_utc`.
3. `slot_rate_minor` and `currency_code` already exist on `booking_resources`; add only `slot_minutes` plus D10 tax configuration.
4. `draft-invoice` must reject with 409 if customer party link, tax snapshot, open period, or non-base FX rate is missing. Server resolves the open period using `issue_date`; request includes `due_date >= issue_date`.
5. Before `completed`, time/resource changes recalculate price atomically; resource change also refreshes price and tax snapshots. After `completed`, booking is frozen except the one narrow NULL→non-NULL `sales_invoice_id` link performed atomically with invoice creation.
6. Booking timestamps must have zero seconds and fractional seconds; use existing catalog 422/400 semantics.

## Required implementation

- Inspect migration 0009 booking/CRM definitions, existing E3 routes/repository, the actual `createSalesInvoice` implementation and its transaction boundaries before implementation. Extract/use an in-transaction O2C helper for invoice creation; do not nest a second transaction.
- Migration 0039 only; zero new tables. Preserve 152 FORCE RLS. Revoke DELETE on `booking_resources`, `bookings`, `crm_leads`, `crm_opportunities` from `mizan_app`. Add AE-composite unique keys/FKs for booking resource, party, sales invoice as appropriate and CRM lead/party/opportunity links. Add `checked_in` to status constraint. Add D9/D10 resource fields; booking `version`, update audit fields, price/tax snapshots and unique nullable `sales_invoice_id`; CRM version/update/convert/close fields. Add partial unique index on non-null `sales_invoice_id`.
- Add GiST exclusion constraint using existing `btree_gist`: `accounting_entity_id WITH =`, `booking_resource_id WITH =`, `tstzrange(starts_at_utc, ends_at_utc, '[)') WITH &&`, predicate `status <> 'cancelled'`. Lock resource row FOR UPDATE; map SQLSTATE `23P01` explicitly to HTTP 409. Reject inactive resources with 409.
- Add DB immutability guards: DELETE prohibited; final booking/CRM states immutable. Booking completed state permits only one NULL→non-NULL sales_invoice_id update with version/updated_at/updated_by fields. Preserve valid lifecycle transitions.
- If 0039 updates existing rows, apply NO FORCE then FORCE RLS and test under NOSUPERUSER NOBYPASSRLS. Keep `search_path = pg_catalog, pg_temp` on security-sensitive trigger functions.
- Drizzle represents the changed/new existing tables and composite tenant relationships. Idempotency-Key + payload-hash conflict, Audit, and optimistic version conflict (409) are required for every write in M44/M46.
- Update only the two approved workflow migration-count literals 38→39; update full-chain migration expectations 38→39 while preserving historical migration fixtures. Keep OpenAPI JSON in sync.

## Vertical closure and test requirements

- Web Online-Only only; bilingual AR/EN, RTL, Light/Dark. M44: owner/admin resource management; booking lifecycle tentative/confirmed → check_in/checked_in → check_out/completed → one-time draft invoice / cancel; price, tax and invoice state visible. M46: complete CRM editing, stage transitions, atomic conversion, won/lost close; viewer hidden and blocked.
- PG16 and PG17: full M44 lifecycle; overlap 23P01→409 including tentative; adjacent [) allowed; seconds rejected; exact and ceiling slot billing; atomic recalc on time/resource changes; one-time operator invoice + second 409; all missing invoice prerequisites 409; due date validation; direct SQL DELETE/final-row mutation/second invoice-link rejection; version conflict; idempotency; RLS; all five reconciliation values 0.00.
- M46: CRM viewer 403/UI denial; owner/admin write boundary; update/stage; one-time conversion and repeated 409; won/lost close with no invoice/GL; SQL immutability; RLS; idempotency; Chromium E2E and reload persistence.
- Chromium E2E on exact final HEAD with explicit waitFor after mutations. Web tests preserve every existing assertion and update legacy actor fixtures to canonical crm_* permissions; add viewer no-read.
- No financial posting is created by booking or CRM operations. Draft invoice has GL effect 0.00. Reconciliations AR/AP/INVENTORY/CASH/FIXED_ASSETS remain exactly 0.00.

## Documentation in this PR

- Record PR #29 merge SHA `dd33d5aefd50895afb7dafa571df466a63c2ace1`, PR Run `52469771921`, main Run `52539501523`, Claude [62], bridge [64], and residual P3 carry-forwards.
- Add M44 and M46 rows/evidence to `E4_CLOSURE_EVIDENCE_MATRIX.md` and update `MIZAN_EXECUTION_PROGRESS.md`.
- Update `ANDROID_WEB_CLOUD_PARITY_MATRIX.md` with `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE` for M44 and M46.
- Do not edit `docs/EXTERNAL_TRUTH_SNAPSHOT.json`.

## Execution and release gate

- One commit per implementation/fix round; never `[skip ci]`. Up to four test-only repair commits only, with arithmetic proof for any expected-value changes and no weakened assertions.
- Initial implementation may be corrected as part of build-out. Once initial build is complete, stop and record BLOCKED immediately for a product-code, SQL/migration or protected-asset defect; also stop after two failures of the same defect or exhausted test-fix budget.
- Pre-push: exactOptionalPropertyTypes; no duplicate E2E identifiers; migration counts and historical fixtures; generated OpenAPI parity; explicit waitFor.
- Draft PR. Only exact final HEAD 10/10 SUCCESS permits RELEASE_READY + REVIEW_REQUEST. Then stop for Claude's independent FINDINGS and Owner authorization. No merge and no PR #31.
