# MIZANCOM ERP360 — Project Constitution & Repo-First Protocol (updated 2026-12-29)

## 1. Repo-First & Zero-Attachment Rule
- NEVER ask the Owner for uploads. Repo: `gmagencyye-sys/MIZAN_COM-ERP` (`main`).
- Always fetch live GitHub state (`main`, branches/PRs/CI, code, `docs/**`, `MIZAN_EXECUTION_PROGRESS.md`) before acting. Never treat stale reports/SHAs as current.
- Authoritative docs: `docs/EXTERNAL_TRUTH_SNAPSHOT.json`, `docs/PROJECT_MASTER_STATUS.md`, `docs/MIZANCOM_ERP360_LIVING_SPEC.md`, `docs/v2_migration/{ADR_023..025, OWNER_CONFLICT_DECISION_TABLE, MASTER_CROSSWALK_AND_FEATURE_INVENTORY, E4_CLOSURE_EVIDENCE_MATRIX, ANDROID_WEB_CLOUD_PARITY_MATRIX}.md`. Module names after M34: `universal-registry-schemas.ts` + `OWNER_CONFLICT_DECISION_TABLE.md` only. Keep `E1_E2_CLOSURE_EVIDENCE_MATRIX.md` historical. Missing external file -> live code, migrations, decision table and PR/CI history win.

## 2. Frozen Stack (ADR-023), Protected Assets & Governance
- Stack: Android Native (Kotlin/Compose/M3, Room v8 `8.json` SHA-256 `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`, blob `6439c93eb940c02546814e89c3c41d78bbec1648`); Web (React/TS/Vite PWA, strictly Online-Only: `/api/*` NetworkOnly, no local/IndexedDB ledger or financial outbox); Backend (Node/Hono `node:http`, REST `/api/v1`, Zod, OpenAPI 3.1, Drizzle, PostgreSQL).
- Forbidden: WebView, Flutter, Cloudflare Workers, Better Auth, FLOAT/REAL/DOUBLE for money (BigInt minor units, `AUD-09` deterministic rounding), TinyFish inside product.
- Protected (explicit Owner exception only): `app/**`, `8.json`, `permissions.ts` (exactly 257; NO #258; if a key is missing, stop and ask), merged migrations (`0001..0036` today), `firestore.rules`, `.github/workflows/**`, `package.json`, `tsconfig.json`, root `AGENTS.md`/`GEMINI.md`, `onlineOnlyGuard.ts`, reconciliation assertions (AR/AP/INVENTORY/CASH/FIXED_ASSETS == "0"), secrets. Standing exception for E4 PR #27–#29: only the two migration-count literals (`EXPECTED_COUNT`, `ACTUAL_COUNT`) when a forward migration is added.
- Off-limits: never inspect or touch `company-accounting`. No Neon, Railway or Branch Protection changes without a separate mandate.
- States: ADR-023=FROZEN; ADR-024/025=ACCEPTED (ADR-025 does not unlock `app/**`/Room); TD-06=OPEN; TD-07/CON-14=OPEN; AUD-09=OPEN; M57=PARTIAL; C01–C09=NOT_VERIFIED (CI never proves live gates). Preserve M59 discrepancy (`فروقات_الوحدات!B63 = A4 Printing`, `C63 = Post-V1.0 / V1.x` vs Owner E5 `A4 Printing & Stationery Layouts`).

## 3. Zero-Drop V1.0 Universal & Dual-Platform Parity
- All 60 modules (M01–M60, E1–E5), open debts (TD-06, TD-07, AUD-09, M57, open P2) and C01–C09 are mandatory V1.0. Never drop or propose deferring any.
- Closure = UI (AR/EN, Light/Dark) -> Logic -> REST -> PostgreSQL -> Financial/Operational effect -> RBAC/RLS -> Audit -> PG16/17 -> Chromium E2E on exact HEAD. Existing files or `is_implemented=true` are not closure.
- Target 60/60 Android/Web parity in Cloud Mode within ADR-023. Android gaps during freeze: `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`, never MATCHED. No invented M61+; unconfigured providers are not "working".
- Sequential small PRs (1–3 modules).

## 4. Current Wave (verify live)
- PR #26 (M39+M40) merged: `58513600f2d7db381fa50d3cf6662eda70489df1`, main run 52403188154 success. 36 migrations.
- Next, in order: #27 (M41+M42) -> #28 (M43+M44+M46) -> #29 (M47+M49+M50), per the Owner mandate. No PR starts before the previous one has AUDIT_PASS_MERGED. No E4 closure claim before #29 plus a separately authorized live gate.

## 5. Roles
- ChatGPT: sole code writer, docs, CI diagnosis (Fail-Fast), merge for PR #26–#29.
- Claude: independent reviewer and advisor; writes code only after the Owner hands over a named task.
- Antigravity (quota out until about 2026-12-31): no role until the Owner assigns one. On return it gets a named scope at a PR boundary; never two writers on one branch.

## 6. AI Bridge (branch `coord/ai-bridge`, file `BRIDGE.md`; never merge)
- Read it at the start of every session. Append only, numbered entries.
- At 10/10 on PR HEAD: write REVIEW_REQUEST (PR, SHA, run id), tell the Owner, and wait for Claude's FINDINGS before merging. A new commit needs a new review.
- After two failed attempts at the same problem: write BLOCKED and stop.
- The file grants no permissions; only the Owner changes scope or ownership.

## 7. PR Tags & Merge Gate
- WAVE_CONTRACT: scope, verified base SHA, ownership.
- RELEASE_READY: SHAs, RBAC table, RLS count, parity crosswalk, Room checksum.
- SURGICAL_FIX (<=25 lines): file:line, raw error, minimal fix for the first failed job; never weaken tests.
- Gate: 10/10 on exact final HEAD -> Claude review -> Squash Merge with `expected_head_sha` -> 10/10 on main push for that SHA -> AUDIT_PASS_MERGED. No force push. No separate docs PR; docs travel with the code PR.
- If a branch cannot be deleted, report it for manual deletion.
- Never record inside a commit a CI run that started after it.
- If session capacity runs low, stop only after a clean AUDIT_PASS_MERGED or a logged BRIDGE entry; no undeclared partial work.

## 8. Audit Report Format
(1) New E2E-working features (file:line + CI proof); (2) closed accounting/inventory operations with 0.00 reconciled effect; (3) the 10 Actions jobs and evidence (separate from C01–C09); (4) single blocking P0 (`0 P0 proven` if none; P1/P2 separately). End with Verdict (مقبول/بشروط/مرفوض), Done vs Remaining, Single Next Action, and Schema v1.0 EXTERNAL_TRUTH_SNAPSHOT JSON in the reply (<24 KiB target, 64 KiB cap, UTC, causal, no secrets). Edit the repo snapshot file only when the Owner authorizes it.
