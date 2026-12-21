

---

## 2026-12-21 — Batch B2: Android Native O2C Cloud UI Part 2 (`M12` Returns, `M28` Receipts, `M30` Allocations)

- **Reference HEAD:** `gmagencyye-sys/MIZAN_COM-ERP` / `main` / `4509796cdfb0554a8d8b3ec4d3c1b726d44dd2b4` (Run 84 `9/9 SUCCESS`). Code/CI/Staging Baseline: `64b0fcb536a232d12f7a374ba005a6b4dc4f5756` (Run 82 `9/9`).
- **Owner Scope:** Strictly 9-file scope (3 editable + 1 Append-Only + 5 read-only). Zero edits to `MizanBackendRestClient.kt`, `backend-core/`, `web-app/`, `e2e/`, `.github/`, `8.json`, `MizanDatabase.kt`, `ADR_023`, `docs/`, or archives. Zero `git commit / push / PR / deploy`.
- **Changes Summary:**
  - `app/src/main/java/com/example/ui/viewmodel/O2cCloudViewModel.kt`: Added typed B2 summaries (`O2cCloudSalesInvoiceLineSummary`, `O2cCloudSalesReturnSummary`, `O2cCloudCashReceiptSummary`, `O2cCloudAllocationSummary`, `O2cCloudTreasuryAccountSummary`), defaulted `lines` on `O2cCloudSalesInvoiceSummary`, `loadSalesInvoiceDetailOnline(...)` on-demand fetch with generation/UID/entity race guards, defensive `listCashAccounts`/`listBankAccounts` loading (rethrows `CancellationException` and `401`), `CLOUD` `ownerUid != uid` fail-closed guard (`CLOUD_ENTITY_OWNER_MISMATCH`), `refreshSelectedListsAfterSuccess` preserving `lastOutcome` while surfacing honest `refreshWarning` on follow-up GET failure, and `isExplicitOnlineAction: Boolean = true` default on `postSalesReturnOnline`/`postCashReceiptOnline`.
  - `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt`: Upgraded to `ScrollableTabRow` with all 3 B1 tabs (`customers`, `catalog`, `invoices`) preserved + 3 B2 tabs (`returns`, `receipts`, `allocations`), pure `BigInteger` helpers (`formatMinorSafeBigInt`, `parseStrictNonNegativeMinor`, `parseScaledQuantityBigInt`, `computeRemainingReturnQtyScaled`, `computeReceiptRemainingMinor`), explicit `AlertDialog` confirmations for posting returns (`M12`) and cash receipts (`M28`), `refreshWarning` banner, complete B2 form reset on UID/entity switch, and RTL/LTR support.
  - `app/src/test/java/com/example/O2cCloudScreenB2RobolectricTest.kt` (NEW): Added `13` Robolectric/Compose + Fake Transport tests covering all `12` required B2 scenarios plus bonus `refreshWarning` verification (single `setContent` per test via reactive `mutableStateOf`; deterministic mid-flight cancellation race using `Dispatchers.Default` + `CompletableDeferred`).
- **Static Verification (`REPORTED` — local Python/regex audit):**
  - Delimiter balance (`()`, `{}`, `[]`): **BALANCED OK** on all 3 Kotlin files.
  - Financial `Float`/`Double`: **NONE** across all 3 Kotlin files.
  - `Room` / `MizanDatabase` usage in `O2cCloudScreen.kt` & `O2cCloudViewModel.kt`: **NONE**.
  - Hardcoded currency defaults (`USD`/`SAR`/`YER`/`EUR`/`GBP`) in production Kotlin files: **NONE**.
  - `testTag` parity: `131` screen tags, `64` referenced in test, `0` missing/unmatched.
  - Duplicate static `testTag`s in `O2cCloudScreen.kt`: `o2c_cloud_alloc_form_error` appears in 4 mutually-exclusive `when` branches (at most 1 renders at runtime).
  - Backward compatibility with existing `P1O2cCanonicalHashAndRestTest.kt`: method/parameter names preserved.
  - Room v8 `8.json` SHA-256: `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d` (**EXACT MATCH / UNCHANGED**).
  - `AGENTS.md` / `GEMINI.md`: absent.
- **Honest Verification Status & Caveats:**
  - `BLOCKED LOCALLY — PENDING GITHUB CI`: No `JDK / Android SDK / Gradle` installed locally in `/app/applet`; neither Gradle compilation, existing Android tests, nor the `13` new tests in `O2cCloudScreenB2RobolectricTest.kt` were executed locally.
  - **Audit Caveat (`allocation.*` permission key):** `O2cCloudScreen.kt` gates allocation UI fail-closed using `allocation.apply || allocation.create`; exact canonical key could not be verified against `backend-core/src/security/permissions.ts` because that file is outside the 9-file scope (backend remains authoritative with HTTP `403`).
- **File SHA-256 Checksums:**
  - `32dffbe72f15792d7274d12ed6b1034bcee55e433377ed8218377b494192cfdf`  `app/src/main/java/com/example/ui/screens/O2cCloudScreen.kt` (`221245` B)
  - `050202ebb494122ae0258fc7e60a0fb6dced481367471e7e22bb090e31aaca42`  `app/src/main/java/com/example/ui/viewmodel/O2cCloudViewModel.kt` (`48034` B)
  - `6d7a0ed60baba5226bf599d655275e4cf095e8ca7a6042ad1e99c6d0cd9d5999`  `app/src/test/java/com/example/O2cCloudScreenB2RobolectricTest.kt` (`47573` B)
  - `c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d`  `app/schemas/com.example.data.local.MizanDatabase/8.json` (`208537` B)
- **Verdict:** **BATCH B2 LOCAL IMPLEMENTATION & STATIC AUDIT COMPLETE — PENDING MANUAL SYNC & GITHUB CI (DO NOT START BATCH B3)**.
