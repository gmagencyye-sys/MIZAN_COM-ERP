# MIZAN ERP — Functional Diff Register v1.0.3 (ADR-023 — Wave 3 V1.0 Operational Closure)

**Date:** 2026-12-18  
**Repository:** `gmagencyye-sys/MIZAN_COM-ERP` (`main`) — local workspace `/app/applet`  
**Prior Independent CI Baseline (NOT Wave 3 proof):** Commit `54c14a5a54c36696b454b07bc49763c74504bd88` — GitHub Actions Run 54 (`50346528345`: `8/8 PASS`) and Run 55 (`50349931521`: `8/8 PASS`)  
**Supersedes (without modifying):** `MIZAN_Functional_Diff_Register_v1.0.2_ADR023_Run49.md` (previous registers preserved untouched)

---

## 1. Architectural Invariants & Red-Line Status

| Invariant / Boundary | Status | Verified Value |
|---|---|---|
| SQL migrations (forward-only) | **UNCHANGED** | `20` migrations (`0001..0020`), **0** new migrations, no `0021` |
| Floating-point columns (`FLOAT/REAL/DOUBLE`) | **PASS** | `0` (`sql:audit` exit 0) |
| Canonical RBAC catalog (`CANONICAL_PERMISSIONS_187`) | **UNCHANGED** | `187` unique canonical keys |
| Official Web V1.0 33-module manifest (`WEB_V1_0_THIRTY_THREE_MODULES`) | **UNCHANGED** | `33` modules (`M01..M03, M55, M45, M48, M52, M56..M58, M04..M06, M18..M23, M10..M12, M15..M17, M25..M29, M32..M34`) — no `M30`/`M31` added |
| Android Room v8 schema (`app/schemas/com.example.data.local.MizanDatabase/8.json`) | **FROZEN / UNCHANGED** | `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` |
| Android codebase (`app/`), `e2e/*.mjs`, `firestore.rules`, `firestore.test.js`, `.github/workflows/*` | **UNMODIFIED** | Zero edits in Wave 3 |
| OpenAPI 3.1.0 Contract (`backend-core/openapi/mizan-v2.openapi.json`) | **REGENERATED & PARITY-VERIFIED** | `166` paths / `214` operations (`openapi:generate` exit 0 + `route-openapi-parity.test.ts` pass) |
| Web Online-Only constraint (`CON-02`) | **PRESERVED** | No local financial ledger, no IndexedDB financial store, no Web replay outbox |
| `Wave 2B-1`, `Wave 2B-2`, `P1-A` | **CLOSED (not reopened)** | Preserved intact |

---

## 2. Wave 3 Operational Closure Matrix

| Scope Area | Backend REST (`v1-closure-routes.ts` / `app.ts`) | Web UI Wiring (`web-app/src/`) | Status (Local / PGlite) |
|---|---|---|---|
| **M01 — Journal Register & Account Picker** | `GET /api/v1/entities/:aeId/journal-entries`, `GET /api/v1/entities/:aeId/journal-entries/:entryId` (search, filters, pagination, read-only detail & reversal links) | `JournalLedgerView.tsx` wired with `entityContext`/`apiClient` and postable account dropdown picker; `ledgerSubTab` (`journal` \| `coa`) in `App.tsx` | **LOCAL VERIFIED + PGlite** |
| **M02 — Chart of Accounts CRUD & 30-Key Posting Maps** | `GET /accounts`, `POST /accounts`, `PATCH /accounts/:accountId`, `POST /accounts/:accountId/deactivate`, `GET /posting-maps`, `PUT /posting-maps/:mappingKey` (`POSTING_MAP_KEYS` = **30** keys; parent cycle returns `422 VALIDATION_FAILED`; duplicate code returns `409 ACCOUNT_CODE_CONFLICT`; in-use deactivate returns `409 ACCOUNT_IN_USE`) | `ChartOfAccountsView.tsx` (`web-app/src/components/accounting/ChartOfAccountsView.tsx`) | **LOCAL VERIFIED + PGlite** |
| **M03 — Fiscal Period Creation** | `POST /api/v1/entities/:aeId/fiscal-periods` (`23P01` mapped to `409 OVERLAPPING_FISCAL_PERIOD`, duplicate code mapped to `409 FISCAL_PERIOD_CODE_CONFLICT`, inverted range `422 VALIDATION_FAILED`) | Creation form added to `PeriodCloseView.tsx` | **LOCAL VERIFIED + PGlite** |
| **AR / Customer Statement / Historical AR & AP Aging** (functional coverage under existing 33-module manifest; manifest count unchanged at 33) | `GET /receivables`, `GET /customers/:customerId/statement` (currency-separated), `GET /reports/aging?ledger_type=ar\|ap` (historical `as_of_date`, per-currency buckets + GL control reconciliation; AP delegates to upgraded `getPayablesAging`) | `FinancialReportsView.tsx` wired with `customers={o2cData.customers}` | **LOCAL VERIFIED + PGlite** |
| **M45 — Unified Maker-Checker Approvals Inbox** | `GET /approvals`, `POST /approvals/submit`, `GET /approvals/:approvalId`, `POST /approvals/:approvalId/decide` (reuses `approval_instances` + `p2p`/`batch3` repos; blocks self-approval `409 SELF_APPROVAL_FORBIDDEN`, duplicate decision `409 APPROVAL_ALREADY_DECIDED`, mandatory reject note `422`; `FOR UPDATE OF ai` PG fix verified on `LEFT JOIN`) | `ApprovalsInboxView.tsx` (`web-app/src/components/governance/ApprovalsInboxView.tsx`); `governanceSubTab` (`rbac` \| `approvals`) in `App.tsx` | **LOCAL VERIFIED + PGlite** |
| **M55 — Audit Events Pagination** | `GET /api/v1/entities/:aeId/audit-events` (`offset`, `limit` default 100 / max 200, `ORDER BY created_at_utc DESC, id DESC`, `total_count`) | `GovernanceRbacView.tsx` pagination bar (`audit-pagination-bar`, `audit-pagination-prev`, `audit-pagination-next`) wired in `App.tsx` with `generation` & `accountingEntityId` stale-response guards | **LOCAL VERIFIED + PGlite** |
| **M57 — Idempotency & Sync UX** | Canonical raw-wire JSON `X-Request-Hash` v1 enforcement across all 7 mutating Wave 3 routes (`computeCanonicalRequestHash` hashes `rawBody`, matching `o2c-routes.ts` & `mizanApiClient.ts`) | Enhanced `LOCAL_COMMITTED` vs `CLOUD_POSTED` / committed / rejected / conflict UX, zero Web replay button, zero outbox (`OperationalModuleView.tsx` & `mizanApiClient.ts`) | **LOCAL VERIFIED** |
| **M58 — Clean A4/PDF Browser Print** | Existing `export.pdf` permission gate preserved | `@media print` A4 rules in `web-app/src/index.css` + `window.print()` trigger gated by `export.pdf` | **LOCAL VERIFIED** (visual print layout pending Browser E2E) |
| **M56 — Android Backup Verification (Read-Only)** | No changes (Android frozen) | Read-only check confirmed existing backup/export/print/release test suites present under `app/src/test/java/com/example/`: `MegaSprint2PrintExportImportAttachmentsTest.kt`, `Phase2EAndroidRestAndTailsTest.kt`, `MizanV3ReleaseTest.kt`, `Phase1ClosureVerificationTest.kt`, `MizanEnterpriseTest.kt` | **READ-ONLY PRESENT** (Gradle/SDK blocked locally) |

---

## 3. Defects Discovered & Fixed During Wave 3 Verification

1. **PostgreSQL `0A000` on `LEFT JOIN ... FOR UPDATE` (`pg-v1-closure-repository.ts`):** `decideApproval` triggered PostgreSQL `0A000` when locking a `LEFT JOIN` query with plain `FOR UPDATE`. Fixed to `FOR UPDATE OF ai` and re-verified with `test:pg` (PGlite).
2. **Canonical request hash mismatch on Zod defaults (`v1-closure-routes.ts`):** All 7 mutating Wave 3 routes initially hashed Zod-parsed objects (with `.default(...)` applied) rather than raw wire JSON. Fixed to hash `rawBody`, matching `o2c-routes.ts` and `mizanApiClient.ts`, and re-verified with `wave3-v1-closure-http.test.ts`.
3. **OpenAPI duplicate path (`openapi-generator.ts`):** Merged `POST` into the existing `"/entities/{ae_id}/fiscal-periods"` path entry and regenerated `mizan-v2.openapi.json`.
4. **CoA cycle error consistency (`v1-closure-port.ts` & `pg-v1-closure-repository.ts`):** Both consistently return `422 VALIDATION_FAILED`.

---

## 4. Honest Evidence Tier Separation

| Tier | Status for Wave 3 | Exact Evidence |
|---|---|---|
| **LOCAL VERIFIED** | **PASS** | `sql:audit` (exit 0, 20 migrations, 0 float types), `openapi:generate` (exit 0, 166 paths / 214 ops), `backend-core` `typecheck` (exit 0), `build` (exit 0), `test` (exit 0, `20 suites / 95 tests / 95 pass / 0 fail / 0 skipped`), `web-app` `typecheck` (exit 0), `test` (exit 0, `31/31 pass`), `build` (exit 0), `audit --audit-level=high` (exit 0, `0` vulnerabilities), `node --check e2e/*.mjs` (exit 0) |
| **PGlite (Embedded PG)** | **PASS** | `npm --prefix backend-core run test:pg -- --test-concurrency=1` (exit 0, `12 suites / 40 tests / 39 pass / 0 fail / 1 skipped` — 1 TCP-only test skipped because `DATABASE_URL` is unset) |
| **CI Prior Baseline (NOT Wave 3)** | Historical reference only | Run 54 (`50346528345`: `8/8 PASS`) and Run 55 (`50349931521`: `8/8 PASS`) on commit `54c14a5a54c36696b454b07bc49763c74504bd88` |
| **BLOCKED LOCALLY** | **PENDING GITHUB CI** | Android Gradle / SDK builds & Robolectric tests; local Playwright Chromium (`NO_LOCAL_PLAYWRIGHT_BROWSER`) |
| **NOT VERIFIED for Wave 3** | **PENDING** | GitHub CI real TCP PostgreSQL 16 & 17 for Wave 3, Wave 3 Browser E2E, physical Android device, production Firebase Auth / Cloud SQL / external notification providers |
