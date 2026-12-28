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

## E4 modules M32–M42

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
| M41 Work Orders & Maintenance | Local/native maintenance screens or repositories are not evidence of Cloud sync; Android Cloud parity remains unverified. | WorkOrdersView.tsx; work-order REST/PG paths. | GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE |
| M42 Bill of Materials (BOM) | Android Cloud BOM management is not evidenced. | BomView.tsx; BOM REST/PG paths. | GAP — OPEN_BLOCKED_BY_ANDROID_FREEZE |

## Controls and governance

1. All listed gaps remain mandatory V1.0 obligations. E5 requires a separate explicit Owner unlock for app/** and Room v8; ADR-025 acceptance alone does not unlock them.
2. PR #26 does not change Android source or Room v8.
3. M32–M34 have Batch 3 Cloud-backed code on both platforms, but remain NOT_VERIFIED until module-level action, field, permission, lifecycle and error-state crosswalks are complete.
4. M35–M42 gaps are open and are not deferred outside V1.0.
5. is_implemented=true, route existence, local Room persistence, or a green generic CI job is insufficient to change a row to MATCHED.
6. Vertical proof remains UI → Logic → REST/OpenAPI → PostgreSQL/RLS/grants → Operational/Financial Effect → RBAC → Audit → PG16/17 → Chromium E2E.
7. PR #26 CI is not complete at this revision. No future run, merge SHA or closure is recorded.