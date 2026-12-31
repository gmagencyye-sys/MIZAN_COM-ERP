# PR #33 — M50 Approval Workflows Wave Contract

**Status:** DRAFT / implementation in progress  
**Owner-authorized branch:** `feat/pr33-m50-approval-workflows`  
**Base:** `main` at `8f8dec2cde8cfd17d765a6b06484d0c17634c3fd`  
**Baseline evidence:** Main Push Run #749 / `52645033998`, completed `success`, 10/10 jobs on the exact base SHA.  
**Baseline invariants:** migrations `0001..0040` (40); FORCE RLS=152; permissions=257; Room v8 checksum `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`.

## 1. Scope and non-negotiable invariants

Implement M50, **multi-stage approval workflows**, at `/api/v1/approval-workflows`, depending on M45. Only the eight M45 document types are eligible. No new public tables; preserve FORCE RLS=152 and the 257-permission catalog (no #258). Preserve online-only Web architecture. No Android/Room changes; Android parity is recorded as `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`.

The PR is a vertical closure attempt: migration/schema, service/repository/routes, Web UI, OpenAPI, PG16/17, contracts, Web component tests, Chromium E2E, and evidence/docs. A feature is not closed by file presence alone.

## 2. Owner decisions D1–D9 (binding)

- **D1 — Identity and catalogue:** M50 means “سلاسل الاعتماد متعددة المراحل” / multi-stage approval workflows. Correct `docs/MIZANCOM_ERP360_LIVING_SPEC.md:111`; set M50 `is_implemented=true` in `backend-core/src/contracts/universal-registry-schemas.ts`.
- **D2 — Document types:** Support only the eight M45 document types in `backend-core/src/contracts/v1-closure-schemas.ts:376-385`.
- **D3 — Storage/RLS:** No new public tables. Extend `approval_workflows`, `approval_steps`, and `approval_instances` only. Store one row per approval stage in `approval_instances`; keep FORCE RLS exactly 152.
- **D4 — Approver roles:** Only `owner` and `admin`; enforce `approval_steps.required_role_code` with a CHECK. Do not add permission #258.
- **D5 — Distinct approvers/self-approval:** Every stage approver must differ from all previous stage approvers in the same chain. The document creator/submitter cannot approve any stage (403/409). Activation returns 409 if active eligible owner/admin members in the entity are fewer than the workflow's stage count.
- **D6 — Amount matching:** Compare `min_amount_minor` (BigInt) in the entity base currency, converting/reading the document amount in base currency. A null document amount matches active threshold zero. Select the matching active workflow with the greatest threshold not exceeding the document amount. For `fx_revaluation` only, the threshold is compared with `ABS(total_gain_loss_base_minor)` (Owner decision 2026-12-31); stored amounts, `snapshot_amount_base_minor` and postings keep their sign. A zero threshold matches every amount. A partial unique index prevents duplicate active `(accounting_entity_id, document_type, min_amount_minor)`.
- **D7 — Immutable in-flight snapshot:** In-flight approval chains pin workflow id, total stages, stage order, required role, base-currency amount, and document version. A document change invalidates earlier intermediate approvals or is rejected according to M45 state rules, and restarts at stage 1. Freeze steps of active or previously used workflows.
- **D8 — Rejection/audit/GL:** A rejection ends the chain where the document type supports rejection; otherwise return M45-compatible 409. Audit every intermediate approval, final approval, and rejection. Workflow definition and intermediate approvals have exactly 0.00 GL effect. Only the final stage invokes the original posting service and posts once; reconcile all five ledgers at 0.00.
- **D9 — Default/fallback/feature flag:** `is_active` defaults false. With no matching active workflow, preserve existing one-stage M45 behavior. Disabling `approval_workflows_enabled` affects new requests only and must not release/bypass an in-flight chain.

## 3. Mandatory P0 traps

### P0-1 — No stage bypass
When an intermediate stage is approved, within the same atomic transaction mark its row approved and create the next stage's pending row immediately. Service and database invariants must prevent final execution/posting unless all stages are approved and the final stage is `step_order = total_steps`. The pending inbox and direct execution path must not treat the existence of any one pending row as sufficient proof of the entire chain's state.

### P0-2 — No direct-route bypass
A shared service/repository guard must run for every direct approve/post operation for all eight M45 types, including supplier invoices, payments, and transfers (known P2P routes around lines 712, 1021, 1220). If an active matching workflow exists or an in-flight chain is incomplete, direct paths return 409. Execution is allowed only after the final workflow stage completes.

## 4. Migration 0041 and database hardening

Create `backend-core/src/db/migrations/0041_e4_m50_approval_workflows_hardening.sql`:
- Extend existing workflow/step tables: revoke DELETE from `mizan_app`; triggers reject direct DELETE and freeze steps for active/used workflows; add `version integer NOT NULL DEFAULT 1`, `updated_at_utc`, `updated_by_user_id`; default `is_active=false`.
- Add composite FK `approval_steps(accounting_entity_id, workflow_id)` to workflow entity/id; checks for nonnegative threshold, step_order >=1, and role in owner/admin; unique entity/workflow/order index; partial unique active workflow threshold index.
- Extend approval instances with workflow/chain/stage/snapshot/version columns and composite FK where workflow_id is non-null. Before creating the partial unique pending-document index, prove there are no duplicate pending rows in seeds/tests. Add trigger preventing mutation/deletion of resolved instances.
- Preserve established lock ordering (R:305, 2484, 2639). Any UPDATE of existing rows must use NO FORCE then restore FORCE ROW LEVEL SECURITY. Functions use `SET search_path = pg_catalog, pg_temp`. Prove migration succeeds as `NOSUPERUSER NOBYPASSRLS` migrator, restoring current_user if role switching is necessary.
- Add complete 1:1 Drizzle definitions for approvalWorkflows, approvalSteps, and approvalInstances.
- Change only the two permitted migration count literals `EXPECTED_COUNT` and `ACTUAL_COUNT` from 40 to 41 in `.github/workflows/mizan-ci-postgres-and-android.yml`; update every full-chain test count 40→41 together, without modifying historical upgrade fixtures. FORCE RLS remains 152.

## 5. API, OpenAPI and Web requirements

- Use the existing five permissions only: `approval_workflow.read/create/update/activate/deactivate`. Keep the permission catalog at 257.
- CRUD and activation/deactivation require `expected_version` (OpenAPI required integer minimum 1) and return 409 on stale version. Idempotency uses `Idempotency-Key`, `pg_advisory_xact_lock` before reading/writing idempotency state, rejects payload mismatch, and writes Audit.
- Every read response includes `version`. Pass `ctx.actor.role_code` to `assertPermission`; satisfy exactOptionalPropertyTypes and TS4111.
- Expose chain progress and prior approver/status history in `GET /api/v1/approvals` or workflow detail.
- Web is Online-Only. Add bilingual AR/EN, Light/Dark workflow management UI (create/edit steps before activation, activate/deactivate confirmations, permission-gated controls). Update ApprovalsInboxView with current stage/total, prior approvers and per-stage status; distinguish intermediate from final stage.
- Keep `openapi-generator.ts` and `backend-core/openapi/mizan-v2.openapi.json` in exact sync.

## 6. Required verification

- PG16 and PG17: 2-stage and 3-stage full cycles; intermediate stage has 0.00 GL and atomically creates next pending row; final stage posts once; all five ledger reconciliations 0.00.
- P0-1 direct execution after stage 1 returns 409. P0-2 direct P2P supplier invoice/payment/transfer paths and analogous M45 direct paths return 409 when a workflow matches or is incomplete.
- D5–D9: self-approval rejection; distinct approvers; insufficient eligible approvers activation 409; highest base-currency threshold; null amount threshold zero; duplicate active threshold 409; in-flight snapshot survives workflow/feature-flag disable; document mutation invalidates/rejects stale approvals; rejection terminates chain; no-match M45 one-stage fallback.
- Security: cross-entity RLS isolation; SQL direct DELETE, resolved-instance mutation, and frozen-step mutation rejected; version conflict 409; concurrent idempotency; audit rows; FORCE RLS=152; M50 registry flag true; migration under NOSUPERUSER NOBYPASSRLS.
- Web tests exercise rendered components (not helper-only): permission visibility, create/activate workflow and approval progress. Chromium E2E uses row-scoped bilingual AR/EN assertions, explicit waitFor after mutations, reload, and signInAndSync.
- Do not delete, skip, or weaken assertions.

## 7. Documentation and parity

Update `MIZAN_EXECUTION_PROGRESS.md`, `docs/v2_migration/E4_CLOSURE_EVIDENCE_MATRIX.md`, and `docs/v2_migration/ANDROID_WEB_CLOUD_PARITY_MATRIX.md`. Record PR #32 evidence: PR Run #747 / `52641638503`, Main Run #748 / `52643824463`, Main Run #749 / `52645033998`, base HEAD `8f8dec2cde8cfd17d765a6b06484d0c17634c3fd`. Record M50 as in progress; do not invent future CI run IDs or claim aggregate E4 or C01–C09 closure. Android M50 parity must be `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`.

## 8. Protected assets / stop conditions / delivery gate

Do not modify: `app/**`, `8.json`, `permissions.ts` (257 only), migrations `0001..0040`, `firestore.rules`, `onlineOnlyGuard.ts`, `package.json`, `tsconfig.json`, `AGENTS.md`, `GEMINI.md`, `docs/EXTERNAL_TRUTH_SNAPSHOT.json`, `company-accounting`, or any workflow line other than the two approved migration-count literals. No direct main commits; no `[skip ci]`; no local git.

After the first complete 10-job CI run following Layer 4, wait for the entire run before each repair. Up to six self-authorized repair commits are allowed, without weakening assertions. Stop and append BLOCKED to BRIDGE.md on budget exhaustion, same failure twice, or any need to touch protected assets.

Only when exact final PR HEAD has 10/10 SUCCESS: publish a complete `RELEASE_READY` comment (exact HEAD/run, M50 RBAC table, Room v8 checksum, FORCE RLS=152, five-ledger 0.00 reconciliation, P0-1/P0-2 closure), append `REVIEW_REQUEST` to `coord/ai-bridge/BRIDGE.md` for Claude, and stop. Do not merge, convert from Draft, or start E5/PR #34.
