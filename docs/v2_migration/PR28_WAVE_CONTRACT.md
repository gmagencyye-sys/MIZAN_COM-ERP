# PR #28 — WAVE_CONTRACT (Owner-authorized 2026-12-29)

- Verified base `main`: `941784c1a90052c7b67ba36a1e802171280f8a0f`.
- PR #27 is merged; Run #526 (`52420902655`) completed 10/10 SUCCESS on that exact SHA; `AUDIT_PASS_MERGED` is recorded in `BRIDGE.md` entry [11].
- Scope: M41 root closure only, including nullable `actual_cost_minor`, one-time deferred pricing on finalized rows, permission separation, variance/pending-pricing semantics, UI, `assignEmployee` isolation, OpenAPI, REST/PG16/PG17/Chromium and migration-upgrade/direct-SQL tests.
- Forward-only migration `0037`; preserve migrations `0001..0036`. The only workflow exception is the two migration-count literals `EXPECTED_COUNT` and `ACTUAL_COUNT`, 36→37.
- Five-PR map: #28 M41; #29 M43; #30 M44+M46; #31 M47+M49; #32 M50. Sequential, no overlap.
- Protected exclusions: `app/**`, Room `8.json`, permissions (257; no #258), `0001..0036`, Firestore rules, online-only guard, package/TS config, root governance files, external truth snapshot, and `company-accounting`.
- Android M41 remains `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`; no E5 unlock. No Neon, Railway, Branch Protection or force-push operations.
- Gate: exact final HEAD 10/10 → `RELEASE_READY` PR comment → `REVIEW_REQUEST` append on `coord/ai-bridge` → wait for Claude FINDINGS. No merge and no PR #29 start under this mandate.

This contract records scope and verified base only; it is not a closure or CI claim.
