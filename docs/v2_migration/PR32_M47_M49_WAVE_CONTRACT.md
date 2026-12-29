# PR #32 — WAVE_CONTRACT: M47 Sites + M49 Attachments (Owner-authorized 2026-12-29)

## Baseline (verified live before branching)
- `main` = `448b8b78462a297e3d7132dbe51dddd4ae145437` (PR #31 merged).
- Main-push Run `52604504578` completed 10/10 SUCCESS on that SHA.
- Forward migrations `0001..0039` (39); FORCE RLS = 152; canonical permissions = 257.

## Ownership
Owner transferred PR #32 writing to ChatGPT at exact head `2f59551f7c5d950c715614122a85b019d6a75167`. ChatGPT is sole writer; Claude is independent reviewer. Claude FINDINGS [118] were appended verbatim to BRIDGE.md before repairs.

## Owner decisions
- **D1** Attachment deletion is logical archive (`archived`). `DELETE` is revoked from `mizan_app` on `document_attachments` and `sites`, with a trigger blocking direct `DELETE`.
- **D2** Attachments of posted/final documents cannot be archived or purged (`409`). GL effect of M47/M49 is zero (`0.00`).
- **D3** Storage is reclaimed only after the physical file is destroyed. `owner`/`admin` may purge an archived attachment (after `purge_after_utc` or by explicit immediate purge) while the target is not posted.
- **D4** PDF, JPEG, PNG, WebP only; at most 10485760 bytes; magic-byte verification; server-generated unique `storage_key`; `Cache-Control: no-store`, `nosniff`, safe `Content-Disposition`; reading needs `attachment.read` and the target document's read permission.
- **D5** Current persistent disk behind the storage port (plus `delete`); R2 deferred. No orphan files.
- **D6** RLS stays at accounting-entity level; `site_id` is operating context, not a user permission.
- **D7** Closed `target_table` list (`CHECK` + live server validation of existence, tenancy and finality).
- **D8** `is_implemented = true` for M43, M44, M46, M47, M49.

## Scope
Forward migration `0040` (no new public table; FORCE RLS stays 152), backend, OpenAPI, Web Online-Only, tests, parity/progress docs.
Workflow exception: only `EXPECTED_COUNT` / `ACTUAL_COUNT`, 39 → 40.

## Protected
`app/**`, `8.json`, `permissions.ts`, migrations `0001..0039`, `firestore.rules`, `onlineOnlyGuard.ts`, `package.json`, `tsconfig.json`, `AGENTS.md`, `GEMINI.md`, `docs/EXTERNAL_TRUTH_SNAPSHOT.json`, `company-accounting`, all other workflow lines.

Android M47/M49 stays `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`. No merge and no PR #33 (M50) under this mandate.

This contract records scope and verified base only; it is not a closure or CI claim.
