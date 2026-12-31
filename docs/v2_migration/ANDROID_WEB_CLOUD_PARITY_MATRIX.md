# MIZANCOM ERP360 — Android/Web Cloud Parity Matrix (V1.0 Universal)

Purpose: Track native Android Cloud Mode versus Web Online-Only feature parity. Local Room functionality is not proof of Cloud parity. This matrix is a mandatory V1.0 gap register, not a vertical-closure certificate.

## Status definitions

| Status | Meaning |
|---|---|
| MATCHED | Equivalent Cloud workflow is evidenced on both platforms, including behavior, permissions and lifecycle. |
| GAP | A known material Cloud capability is absent or materially differs. |
| NOT_VERIFIED | Some code evidence exists, but same-scope parity is not demonstrated. |
| N/A_OWNER_APPROVED | Owner explicitly approved that a named capability is not applicable. No row below uses this status. |

Android freeze rule: GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE remains an open V1.0 obligation. It only means app/** and Room v8 are frozen until a separate explicit E5 Owner unlock. It is not a waiver, match, or closure.

## E4 modules M32–M43

| Module | Android Cloud evidence / limitation | Web Online-Only evidence | Status |
|---|---|---|---|
| M32 Fixed Assets | Batch3CloudScreen.kt:141-181,217-233; Batch3ExpensesAssetsSection.kt:480-610; MizanBackendRestClient.kt:2668-2757. | FixedAssetsView.tsx; batch3-routes.ts:673-834. | NOT_VERIFIED — Cloud paths exist on both platforms; complete field/action/permission parity is not proven. |
| M33 Depreciation Runs | Batch3ExpensesAssetsSection.kt:543-610; MizanBackendRestClient.kt:2759-2805. | FixedAssetsView.tsx; batch3-routes.ts:836-925. | NOT_VERIFIED — implementation evidence exists on both platforms; full behavioral equivalence remains unproven. |
| M34 Operational Expenses | Batch3ExpensesAssetsSection.kt:49-479; MizanBackendRestClient.kt:2597-2665. | ExpenseClaimsView.tsx; batch3-routes.ts:541-668. | NOT_VERIFIED — implementation evidence exists on both platforms; full behavioral equivalence remains unproven. |
| M35 Cost Centers & Dimensions | No dedicated Android Cloud cost-center lifecycle verified; selectors/local repository code do not prove Cloud CRUD parity. | CostCentersView.tsx; e4-routes.ts. | GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE |
| M36 Budgets & Variance Control | No dedicated Android Cloud budget lifecycle verified. | BudgetsView.tsx; e4-routes.ts. | GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE |
| M37 Employees & HR Directory | No complete Android Cloud employee-directory lifecycle verified. | EmployeesView.tsx; HR/payroll REST routes. | GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE |
| M38 Payroll Runs & Disbursement | No complete Android Cloud payroll-run/disbursement lifecycle verified. | PayrollRunsView.tsx; HR/payroll REST routes. | GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE |
| M39 Asset & Property Rental Leases | Native Room rental/maintenance sources exist; no equivalent Android Cloud maintenance-record CRUD route/client was found. Local maintenance is not Cloud parity. | RentalLeasesView.tsx; PR #26 introduces RentalMaintenanceRecordsSection.tsx and the Online-Only REST/PG lifecycle. | GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE |
| M40 Projects & Time Tracking | No dedicated Android Cloud project/time-entry lifecycle verified. | ProjectsTimeView.tsx; project/time-entry REST/PG paths. | GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE |
| M41 Work Orders & Maintenance | Local/native maintenance screens or repositories are not evidence of Cloud sync; Android Cloud parity remains unverified. | WorkOrdersView.tsx; PR #28 merged M41 root closure with Run #594 and main Run #595 10/10 on `1fb3d55a0e8a30d0504b4b5febbcbd54e02be1bb`. | GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE |
| M42 Bill of Materials (BOM) | Android Cloud BOM management is not evidenced. | BomView.tsx; PR #27 adds `bom.read`-only view and save/deactivate error-banner browser regressions. | GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE |
| M43 Production & Manufacturing Orders | No Android Cloud production-order lifecycle is evidenced; app/** and Room v8 remain frozen. | ProductionOrdersView.tsx; PR #29 adds Online-Only create/update/release/complete/cancel UI, cost permission projection and REST/PG lifecycle. Chromium proof is pending exact-head CI. | GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE |
| M44 Resource Bookings | No dedicated Android Cloud resource/booking lifecycle verified; native app/** and Room v8 remain frozen. | BookingsWorkspaceView.tsx; M44 resource/booking REST, PG and one-time Draft invoice path in PR #30. | GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE |
| M46 CRM Leads & Opportunities | No dedicated Android Cloud CRM lead conversion/opportunity lifecycle verified. | CrmWorkspaceView.tsx; CRM REST/PG update, one-time conversion and won/lost close in PR #30. | GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE |

## Controls and governance

1. All listed gaps remain mandatory V1.0 obligations. E5 requires a separate explicit Owner unlock for app/** and Room v8; ADR-025 acceptance alone does not unlock them.
2. PR #26 does not change Android source or Room v8.
3. M32–M34 have Batch 3 Cloud-backed code on both platforms, but remain NOT_VERIFIED until module-level action, field, permission, lifecycle and error-state crosswalks are complete.
4. M35–M43 gaps are open and are not deferred outside V1.0.
5. is_implemented=true, route existence, local Room persistence, or a green generic CI job is insufficient to change a row to MATCHED.
6. Vertical proof remains UI → Logic → REST/OpenAPI → PostgreSQL/RLS/grants → Operational/Financial Effect → RBAC → Audit → PG16/17 → Chromium E2E.
7. PR #26 main-push Run #513 (`52403188154`) completed 10/10 SUCCESS on merge SHA `58513600f2d7db381fa50d3cf6662eda70489df1`. PR #27 does not unlock Android or Room v8.

## PR #27 M41/M42 update — Web evidence only; Android gaps remain open

- Base `main`: `58513600f2d7db381fa50d3cf6662eda70489df1`; PR #27 branch `feat/pr27-e4-m41-m42-cost-variance-bom-tests`.
- M41 Web summary separates official completed variance, ongoing indicative amounts and cancelled incurred spend per currency. This does not prove Android Cloud parity.
- M42 Web tests verify the `bom.read`-only view has no write controls and that save/deactivate failures render an error banner.
- Both rows remain `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`; no Android E5 unlock is included. This is not a module closure claim.



## 2026-12-29 — M41 parity execution status (PR #28)

- Web: PR #28 is closed/merged; PR-head Run #594 and main-push Run #595 (10/10 SUCCESS) verify the M41 Web/PG root correction on merge SHA `1fb3d55a0e8a30d0504b4b5febbcbd54e02be1bb`.
- Android: `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`. No Android code or Room schema change is authorized or claimed.
- Overall M41 remains **NOT MATCHED** because Android Cloud parity is still an open mandatory V1.0 gap; Web closure does not imply cross-platform parity.

## 2026-12-29 — M43 parity execution status (PR #29)

- Web: M43 Online-Only UI and API implementation is in progress on PR #29; exact-head PG16/17, Web, OpenAPI parity and Chromium evidence remain pending.
- Android: `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`. No Android code or Room schema change is authorized or claimed.
- Overall M43 parity remains **NOT MATCHED / NOT CLOSED**. The Android gap remains a mandatory V1.0 obligation; no deferral or waiver is implied.


## 2026-12-29 — PR #30 M44/M46 Web implementation status

- M44 Web Online-Only now includes resource management, booking lifecycle, price/tax snapshots and one-time draft invoice presentation. M46 Web includes lead update/conversion and opportunity update/close.
- These are Web implementation facts only. PG16/17, exact-head Chromium and complete vertical closure remain pending CI evidence.
- Android remains GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE for both M44 and M46. No parity match, waiver or deferral is claimed.


## 2026-12-29 — PR #29 and PR #30 Web evidence updated; Android freeze unchanged

- M43 (PR #29): Web/REST/PostgreSQL merged; exact PR Run `52469771921` and main-push Run `52539501523` each passed 10/10. Android Cloud remains `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`.
- M44 (PR #30): Web/REST/PostgreSQL merged; exact PR Run `52599731162` and main-push Run `52601253574` each passed 10/10 on the exact respective heads. Android Cloud remains `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`.
- M46 (PR #30): Web/REST/PostgreSQL merged; the same exact PR and main-push runs passed 10/10. Android Cloud remains `GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE`.
- These CI results do not establish cross-platform parity. No Android app/** or Room v8 change, E5 unlock, waiver, or deferral is claimed. C01–C09 remain `NOT_VERIFIED`.


## M47 / M49 parity status — PR #32

| Surface | Status | Notes |
|---|---|---|
| Web | IMPLEMENTED — PR Run #745: 10/10 SUCCESS on prior HEAD 1c376269; focused edit/parent/permission/purge tests added in the [127] repair commit, whose CI result is not yet recorded here. | Online-Only AR/EN interface; Light/Dark; controls gated by actor permissions; Chromium lifecycle test added. |
| Cloud API / PostgreSQL | IMPLEMENTED — PR Run #745: 10/10 SUCCESS on prior HEAD 1c376269; [127] reactivation quota/parent and null-target status corrections added in the repair commit, whose CI result is not yet recorded here. | Migration 0040, RLS=152, NOBYPASSRLS reclaim owner, storage lifecycle and target-read checks. |
| Android | GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE | No Android implementation is claimed; parity remains open until the Android freeze is lifted. |


## E4 PR #32 — Android parity remains open (2026-12-30)

| Module | Android Cloud evidence / limitation | Web Online-Only evidence | Status |
|---|---|---|---|
| M47 Multi-Branch & Site Operations | Native Android work remains blocked by ADR-023 freeze; no Android implementation claimed. | SitesAttachmentsView.tsx includes create/edit, parent hierarchy, main transfer and deactivation over Online-Only REST. | **GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE** |
| M49 Document Attachments & Private Media | Native Android work remains blocked by ADR-023 freeze; no Android implementation claimed. | SitesAttachmentsView.tsx includes private upload/download/archive/confirmed purge over Online-Only REST. | **GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE** |

Run #739 is prior-head CI only. This repair round requires exact-head CI and independent review. No parity match inferred from Android build.


| M50 Multi-Stage Approval Workflows | Native Android work remains blocked by ADR-023 freeze; no Android implementation claimed. | Web Online-Only management and multi-stage ApprovalsInboxView are implemented in PR #33 (Draft, unmerged). | **GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE** |