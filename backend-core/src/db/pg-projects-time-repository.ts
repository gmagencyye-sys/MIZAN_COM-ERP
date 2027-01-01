import { randomUUID } from "node:crypto";
import {
  assertInt64Range,
  divideRoundHalfAwayFromZero,
  parseBigIntMinorString,
} from "../accounting/money-engine.js";
import { MizanApiError } from "../contracts/error-catalog.js";
import {
  computeTimeEntryAmountMinor,
  type ProjectBillingType,
  type ProjectStatus,
  type TimeEntryStatus,
} from "../contracts/projects-time-schemas.js";
import {
  appendAudit,
  getCurrencyScaleInTx,
  lookupIdempotencyInTx,
  mapP2pPgError,
  normalizeDate,
  normalizeIsoTs,
  saveIdempotencyInTx,
  type PgTxClient,
} from "./pg-p2p-helpers.js";
import { withTenantAppTransaction, type PgSessionRunner } from "./pg-repository.js";
import type {
  AssignableEmployeeItem,
  MizanProjectsTimeTrackingPersistencePort,
  ProjectRecord,
  ProjectSummary,
  TimeEntryRecord,
} from "./projects-time-port.js";

interface ProjectRow {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly project_code: string;
  readonly name: string;
  readonly party_link_id: string | null;
  readonly cost_center_id: string | null;
  readonly manager_employee_id: string | null;
  readonly currency_code: string;
  readonly budget_minor: string;
  readonly status: ProjectStatus;
  readonly billing_type: ProjectBillingType;
  readonly description: string | null;
  readonly start_date: unknown;
  readonly target_end_date: unknown;
  readonly actual_end_date: unknown;
  readonly created_by_user_id: string | null;
  readonly updated_by_user_id: string | null;
  readonly created_at_utc: unknown;
  readonly updated_at_utc: unknown;
  readonly completed_by_user_id: string | null;
  readonly completed_at_utc: unknown;
  readonly cancelled_by_user_id: string | null;
  readonly cancelled_at_utc: unknown;
  readonly cancellation_reason: string | null;
}

interface TimeEntryRow {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly project_id: string;
  readonly employee_id: string;
  readonly work_date: unknown;
  readonly duration_minutes: number | string;
  readonly billable: boolean;
  readonly hourly_rate_minor: string;
  readonly currency_code: string;
  readonly task_name: string | null;
  readonly description: string | null;
  readonly status: TimeEntryStatus;
  readonly computed_amount_minor: string;
  readonly created_by_user_id: string | null;
  readonly updated_by_user_id: string | null;
  readonly submitted_by_user_id: string | null;
  readonly submitted_at_utc: unknown;
  readonly approved_by_user_id: string | null;
  readonly approved_at_utc: unknown;
  readonly rejected_by_user_id: string | null;
  readonly rejected_at_utc: unknown;
  readonly rejection_reason: string | null;
  readonly created_at_utc: unknown;
  readonly updated_at_utc: unknown;
}

function conflict(message: string, reason: string): MizanApiError {
  return new MizanApiError("CONFLICT", message, { conflict_reason: reason });
}

function mapProjectRow(row: ProjectRow): ProjectRecord {
  return {
    id: row.id,
    accounting_entity_id: row.accounting_entity_id,
    project_code: row.project_code,
    name: row.name,
    party_link_id: row.party_link_id,
    cost_center_id: row.cost_center_id,
    manager_employee_id: row.manager_employee_id,
    currency_code: row.currency_code,
    budget_minor: parseBigIntMinorString(String(row.budget_minor), "budget_minor").toString(),
    status: row.status,
    billing_type: row.billing_type,
    description: row.description,
    start_date: row.start_date ? normalizeDate(row.start_date) : null,
    target_end_date: row.target_end_date ? normalizeDate(row.target_end_date) : null,
    actual_end_date: row.actual_end_date ? normalizeDate(row.actual_end_date) : null,
    created_by_user_id: row.created_by_user_id,
    updated_by_user_id: row.updated_by_user_id,
    created_at_utc: normalizeIsoTs(row.created_at_utc),
    updated_at_utc: normalizeIsoTs(row.updated_at_utc),
    completed_by_user_id: row.completed_by_user_id,
    completed_at_utc: row.completed_at_utc ? normalizeIsoTs(row.completed_at_utc) : null,
    cancelled_by_user_id: row.cancelled_by_user_id,
    cancelled_at_utc: row.cancelled_at_utc ? normalizeIsoTs(row.cancelled_at_utc) : null,
    cancellation_reason: row.cancellation_reason,
  };
}

function mapTimeEntryRow(row: TimeEntryRow, includeCostMargin: boolean): TimeEntryRecord {
  return {
    id: row.id,
    accounting_entity_id: row.accounting_entity_id,
    project_id: row.project_id,
    employee_id: row.employee_id,
    work_date: normalizeDate(row.work_date),
    duration_minutes: Number(row.duration_minutes),
    billable: Boolean(row.billable),
    hourly_rate_minor: includeCostMargin
      ? parseBigIntMinorString(String(row.hourly_rate_minor), "hourly_rate_minor").toString()
      : null,
    currency_code: row.currency_code,
    task_name: row.task_name,
    description: row.description,
    status: row.status,
    computed_amount_minor: includeCostMargin
      ? parseBigIntMinorString(String(row.computed_amount_minor), "computed_amount_minor").toString()
      : null,
    created_by_user_id: row.created_by_user_id,
    updated_by_user_id: row.updated_by_user_id,
    submitted_by_user_id: row.submitted_by_user_id,
    submitted_at_utc: row.submitted_at_utc ? normalizeIsoTs(row.submitted_at_utc) : null,
    approved_by_user_id: row.approved_by_user_id,
    approved_at_utc: row.approved_at_utc ? normalizeIsoTs(row.approved_at_utc) : null,
    rejected_by_user_id: row.rejected_by_user_id,
    rejected_at_utc: row.rejected_at_utc ? normalizeIsoTs(row.rejected_at_utc) : null,
    rejection_reason: row.rejection_reason,
    created_at_utc: normalizeIsoTs(row.created_at_utc),
    updated_at_utc: normalizeIsoTs(row.updated_at_utc),
  };
}

export function redactTimeEntryRecord(entry: TimeEntryRecord, includeCostMargin: boolean): TimeEntryRecord {
  if (includeCostMargin) return entry;
  return {
    ...entry,
    hourly_rate_minor: null,
    computed_amount_minor: null,
  };
}

async function verifyCostCenterInTx(
  tx: PgTxClient,
  aeId: string,
  costCenterId: string | null | undefined
): Promise<void> {
  if (!costCenterId) return;
  const r = await tx.query<{ is_active: boolean }>(
    `SELECT is_active FROM public.cost_centers WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
    [aeId, costCenterId]
  );
  if (!r.rows[0]) {
    throw new MizanApiError("VALIDATION_FAILED", "Referenced cost_center_id does not exist in this entity.", {
      field_errors: [{ path: "payload.cost_center_id", code: "NOT_FOUND_OR_FORBIDDEN", message: "Cost center not found." }],
    });
  }
  if (!r.rows[0].is_active) {
    throw conflict("Referenced cost center is inactive.", "COST_CENTER_INACTIVE");
  }
}

async function verifyPartyLinkInTx(
  tx: PgTxClient,
  aeId: string,
  partyLinkId: string | null | undefined
): Promise<void> {
  if (!partyLinkId) return;
  const r = await tx.query<{ id: string }>(
    `SELECT id FROM public.accounting_entity_party_links WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
    [aeId, partyLinkId]
  );
  if (!r.rows[0]) {
    throw new MizanApiError("VALIDATION_FAILED", "Referenced party_link_id does not exist in this entity.", {
      field_errors: [{ path: "payload.party_link_id", code: "NOT_FOUND_OR_FORBIDDEN", message: "Party link not found." }],
    });
  }
}

async function verifyActiveEmployeeInTx(
  tx: PgTxClient,
  aeId: string,
  employeeId: string | null | undefined,
  fieldPath: string
): Promise<void> {
  if (!employeeId) return;
  const r = await tx.query<{ status: string }>(
    `SELECT status FROM public.employees WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
    [aeId, employeeId]
  );
  if (!r.rows[0]) {
    throw new MizanApiError("VALIDATION_FAILED", `Referenced ${fieldPath} does not exist in this entity.`, {
      field_errors: [{ path: `payload.${fieldPath}`, code: "NOT_FOUND_OR_FORBIDDEN", message: "Employee not found." }],
    });
  }
  if (r.rows[0].status !== "active") {
    throw conflict(`Referenced employee (${fieldPath}) is not active.`, "EMPLOYEE_NOT_ACTIVE");
  }
}

export function createPgProjectsTimeTrackingPersistencePort(
  runner: PgSessionRunner
): MizanProjectsTimeTrackingPersistencePort {
  return {
    async listAssignableEmployees(aeId) {
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const res = await tx.query<AssignableEmployeeItem>(
          `SELECT id, employee_code, full_name, status
           FROM public.employees
           WHERE accounting_entity_id = $1 AND status = 'active'
           ORDER BY employee_code ASC, id ASC`,
          [aeId]
        );
        return res.rows;
      });
    },

    async listProjects(aeId, filters) {
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const conds: string[] = ["accounting_entity_id = $1"];
        const params: unknown[] = [aeId];
        if (filters.status) {
          params.push(filters.status);
          conds.push(`status = $${params.length}`);
        }
        if (filters.cost_center_id) {
          params.push(filters.cost_center_id);
          conds.push(`cost_center_id = $${params.length}`);
        }
        if (filters.party_link_id) {
          params.push(filters.party_link_id);
          conds.push(`party_link_id = $${params.length}`);
        }
        if (filters.manager_employee_id) {
          params.push(filters.manager_employee_id);
          conds.push(`manager_employee_id = $${params.length}`);
        }
        const res = await tx.query<ProjectRow>(
          `SELECT * FROM public.projects WHERE ${conds.join(" AND ")} ORDER BY created_at_utc DESC, project_code ASC`,
          params
        );
        return res.rows.map(mapProjectRow);
      });
    },

    async getProjectDetail(aeId, projectId, options) {
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const pRes = await tx.query<ProjectRow>(
          `SELECT * FROM public.projects WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
          [aeId, projectId]
        );
        const pRow = pRes.rows[0];
        if (!pRow) return null;

        const project = mapProjectRow(pRow);
        const budgetMinor = parseBigIntMinorString(project.budget_minor, "budget_minor");

        const eRes = await tx.query<{
          status: TimeEntryStatus;
          duration_minutes: number | string;
          billable: boolean;
          computed_amount_minor: string;
        }>(
          `SELECT status, duration_minutes, billable, computed_amount_minor
           FROM public.time_entries
           WHERE accounting_entity_id = $1 AND project_id = $2`,
          [aeId, projectId]
        );

        let totalMinutes = 0;
        let billableMinutes = 0;
        let nonBillableMinutes = 0;
        let approvedMinutes = 0;
        let draftOrSubmittedMinutes = 0;
        let rejectedCount = 0;
        let approvedCostMinor = 0n;
        let approvedBillableMinor = 0n;

        for (const r of eRes.rows) {
          if (r.status === "rejected") {
            rejectedCount += 1;
            continue;
          }
          const mins = Number(r.duration_minutes);
          totalMinutes += mins;
          if (r.billable) {
            billableMinutes += mins;
          } else {
            nonBillableMinutes += mins;
          }
          if (r.status === "approved") {
            approvedMinutes += mins;
            const amt = parseBigIntMinorString(String(r.computed_amount_minor), "computed_amount_minor");
            approvedCostMinor = assertInt64Range(approvedCostMinor + amt);
            if (r.billable) {
              approvedBillableMinor = assertInt64Range(approvedBillableMinor + amt);
            }
          } else {
            draftOrSubmittedMinutes += mins;
          }
        }

        const budgetRemainingMinor = budgetMinor > approvedCostMinor ? budgetMinor - approvedCostMinor : 0n;
        const budgetOverrunMinor = approvedCostMinor > budgetMinor ? approvedCostMinor - budgetMinor : 0n;
        const utilizationBps =
          options.includeCostMargin && budgetMinor > 0n
            ? assertInt64Range(divideRoundHalfAwayFromZero(approvedCostMinor * 10_000n, budgetMinor)).toString()
            : null;

        const summary: ProjectSummary = {
          total_minutes: totalMinutes,
          billable_minutes: billableMinutes,
          non_billable_minutes: nonBillableMinutes,
          approved_minutes: approvedMinutes,
          draft_or_submitted_minutes: draftOrSubmittedMinutes,
          rejected_count: rejectedCount,
          approved_cost_minor: options.includeCostMargin ? approvedCostMinor.toString() : null,
          approved_billable_minor: options.includeCostMargin ? approvedBillableMinor.toString() : null,
          budget_remaining_minor: options.includeCostMargin ? budgetRemainingMinor.toString() : null,
          budget_overrun_minor: options.includeCostMargin ? budgetOverrunMinor.toString() : null,
          utilization_bps: utilizationBps,
        };

        return { project, summary };
      });
    },

    async createProject({ ctx, requestId, idempotencyKey, requestHash, payload }) {
      try {
        return await withTenantAppTransaction(
          runner,
          ctx.entity.accounting_entity_id,
          async (tx) => {
            const cached = await lookupIdempotencyInTx(
              tx,
              ctx.entity.accounting_entity_id,
              idempotencyKey,
              requestHash,
              ctx.actor.user_id
            );
            if (cached) {
              const data = cached.body["data"] as { project: ProjectRecord };
              return { created: false, project: data.project };
            }

            await getCurrencyScaleInTx(tx, ctx.entity.accounting_entity_id, payload.currency_code);
            await verifyCostCenterInTx(tx, ctx.entity.accounting_entity_id, payload.cost_center_id);
            await verifyPartyLinkInTx(tx, ctx.entity.accounting_entity_id, payload.party_link_id);
            await verifyActiveEmployeeInTx(
              tx,
              ctx.entity.accounting_entity_id,
              payload.manager_employee_id,
              "manager_employee_id"
            );

            const id = randomUUID();
            const budgetMinor = assertInt64Range(
              parseBigIntMinorString(payload.budget_minor ?? "0", "budget_minor")
            ).toString();

            const ins = await tx.query<ProjectRow>(
              `INSERT INTO public.projects (
                 id, accounting_entity_id, project_code, name, party_link_id, cost_center_id,
                 manager_employee_id, currency_code, budget_minor, status, billing_type,
                 description, start_date, target_end_date, idempotency_key,
                 created_by_user_id, updated_by_user_id
               ) VALUES (
                 $1, $2, $3, $4, $5, $6,
                 $7, $8, $9, $10, $11,
                 $12, $13, $14, $15,
                 $16, $16
               )
               RETURNING *`,
              [
                id,
                ctx.entity.accounting_entity_id,
                payload.project_code,
                payload.name,
                payload.party_link_id ?? null,
                payload.cost_center_id ?? null,
                payload.manager_employee_id ?? null,
                payload.currency_code,
                budgetMinor,
                payload.status ?? "planned",
                payload.billing_type ?? "time_and_materials",
                payload.description ?? null,
                payload.start_date ?? null,
                payload.target_end_date ?? null,
                idempotencyKey,
                ctx.actor.user_id,
              ]
            );

            const project = mapProjectRow(ins.rows[0]!);

            await appendAudit(tx, {
              aeId: ctx.entity.accounting_entity_id,
              siteId: (ctx.entity.site_id ?? null),
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "project.created",
              entityTable: "projects",
              entityId: project.id,
              documentNumber: project.project_code,
              summary: `Created project ${project.project_code} (${project.name}) [${project.status}]`,
              requestId: requestId,
            });

            await saveIdempotencyInTx(
              tx,
              ctx.entity.accounting_entity_id,
              idempotencyKey,
              requestHash,
              project.id,
              { data: { project } },
              ctx.actor.user_id
            );

            return { created: true, project };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapP2pPgError(err);
      }
    },

    async updateProject({ ctx, requestId, projectId, idempotencyKey, requestHash, payload }) {
      try {
        return await withTenantAppTransaction(
          runner,
          ctx.entity.accounting_entity_id,
          async (tx) => {
            const cached = await lookupIdempotencyInTx(
              tx,
              ctx.entity.accounting_entity_id,
              idempotencyKey,
              requestHash,
              ctx.actor.user_id
            );
            if (cached) {
              const data = cached.body["data"] as { project: ProjectRecord };
              return { project: data.project };
            }

            const existingRes = await tx.query<ProjectRow>(
              `SELECT * FROM public.projects WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
              [ctx.entity.accounting_entity_id, projectId]
            );
            const existing = existingRes.rows[0];
            if (!existing) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Project not found.");
            }
            if (existing.status === "completed" || existing.status === "cancelled") {
              throw conflict(
                `Cannot update project in terminal status '${existing.status}'.`,
                "PROJECT_TERMINAL_STATUS"
              );
            }

            if (payload.currency_code !== undefined && payload.currency_code !== existing.currency_code) {
              const teCountRes = await tx.query<{ cnt: number }>(
                `SELECT COUNT(*)::int AS cnt FROM public.time_entries WHERE accounting_entity_id = $1 AND project_id = $2`,
                [ctx.entity.accounting_entity_id, projectId]
              );
              if ((teCountRes.rows[0]?.cnt ?? 0) > 0) {
                throw conflict(
                  "Cannot change project currency_code after time entries have been logged.",
                  "PROJECT_CURRENCY_LOCKED_BY_TIME_ENTRIES"
                );
              }
              await getCurrencyScaleInTx(tx, ctx.entity.accounting_entity_id, payload.currency_code);
            }

            if (payload.cost_center_id !== undefined) {
              await verifyCostCenterInTx(tx, ctx.entity.accounting_entity_id, payload.cost_center_id);
            }
            if (payload.party_link_id !== undefined) {
              await verifyPartyLinkInTx(tx, ctx.entity.accounting_entity_id, payload.party_link_id);
            }
            if (payload.manager_employee_id !== undefined) {
              await verifyActiveEmployeeInTx(
                tx,
                ctx.entity.accounting_entity_id,
                payload.manager_employee_id,
                "manager_employee_id"
              );
            }

            const nextStartDate =
              payload.start_date !== undefined
                ? payload.start_date
                : existing.start_date
                  ? normalizeDate(existing.start_date)
                  : null;
            const nextTargetEndDate =
              payload.target_end_date !== undefined
                ? payload.target_end_date
                : existing.target_end_date
                  ? normalizeDate(existing.target_end_date)
                  : null;
            if (nextStartDate && nextTargetEndDate && nextTargetEndDate < nextStartDate) {
              throw new MizanApiError("VALIDATION_FAILED", "target_end_date must be >= start_date.", {
                field_errors: [
                  {
                    path: "payload.target_end_date",
                    code: "DATE_ORDER",
                    message: "target_end_date must be greater than or equal to start_date.",
                  },
                ],
              });
            }

            const nextBudgetMinor =
              payload.budget_minor !== undefined
                ? assertInt64Range(parseBigIntMinorString(payload.budget_minor, "budget_minor")).toString()
                : existing.budget_minor;

            const upd = await tx.query<ProjectRow>(
              `UPDATE public.projects
               SET project_code = $3,
                   name = $4,
                   party_link_id = $5,
                   cost_center_id = $6,
                   manager_employee_id = $7,
                   currency_code = $8,
                   budget_minor = $9,
                   billing_type = $10,
                   description = $11,
                   start_date = $12,
                   target_end_date = $13,
                   updated_by_user_id = $14,
                   updated_at_utc = now()
               WHERE accounting_entity_id = $1 AND id = $2
               RETURNING *`,
              [
                ctx.entity.accounting_entity_id,
                projectId,
                payload.project_code ?? existing.project_code,
                payload.name ?? existing.name,
                payload.party_link_id !== undefined ? payload.party_link_id : existing.party_link_id,
                payload.cost_center_id !== undefined ? payload.cost_center_id : existing.cost_center_id,
                payload.manager_employee_id !== undefined
                  ? payload.manager_employee_id
                  : existing.manager_employee_id,
                payload.currency_code ?? existing.currency_code,
                nextBudgetMinor,
                payload.billing_type ?? existing.billing_type,
                payload.description !== undefined ? payload.description : existing.description,
                nextStartDate,
                nextTargetEndDate,
                ctx.actor.user_id,
              ]
            );

            const project = mapProjectRow(upd.rows[0]!);

            await appendAudit(tx, {
              aeId: ctx.entity.accounting_entity_id,
              siteId: (ctx.entity.site_id ?? null),
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "project.updated",
              entityTable: "projects",
              entityId: project.id,
              documentNumber: project.project_code,
              summary: `Updated project ${project.project_code}`,
              requestId: requestId,
            });

            await saveIdempotencyInTx(
              tx,
              ctx.entity.accounting_entity_id,
              idempotencyKey,
              requestHash,
              project.id,
              { data: { project } },
              ctx.actor.user_id
            );

            return { project };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapP2pPgError(err);
      }
    },

    async changeProjectStatus({ ctx, requestId, projectId, idempotencyKey, requestHash, payload }) {
      try {
        return await withTenantAppTransaction(
          runner,
          ctx.entity.accounting_entity_id,
          async (tx) => {
            const cached = await lookupIdempotencyInTx(
              tx,
              ctx.entity.accounting_entity_id,
              idempotencyKey,
              requestHash,
              ctx.actor.user_id
            );
            if (cached) {
              const data = cached.body["data"] as { project: ProjectRecord };
              return { project: data.project };
            }

            const existingRes = await tx.query<ProjectRow>(
              `SELECT * FROM public.projects WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
              [ctx.entity.accounting_entity_id, projectId]
            );
            const existing = existingRes.rows[0];
            if (!existing) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Project not found.");
            }

            const allowedMap: Record<ProjectStatus, readonly ProjectStatus[]> = {
              planned: ["active", "cancelled"],
              active: ["on_hold", "completed", "cancelled"],
              on_hold: ["active", "cancelled"],
              completed: [],
              cancelled: [],
            };
            if (!allowedMap[existing.status].includes(payload.target_status)) {
              throw conflict(
                `Invalid project status transition '${existing.status}' -> '${payload.target_status}'.`,
                "INVALID_PROJECT_STATUS_TRANSITION"
              );
            }

            if (payload.target_status === "completed") {
              const pendingRes = await tx.query<{ cnt: number }>(
                `SELECT COUNT(*)::int AS cnt
                 FROM public.time_entries
                 WHERE accounting_entity_id = $1 AND project_id = $2 AND status IN ('draft', 'submitted')`,
                [ctx.entity.accounting_entity_id, projectId]
              );
              if ((pendingRes.rows[0]?.cnt ?? 0) > 0) {
                throw conflict(
                  "Cannot complete project while draft or submitted time entries remain unresolved.",
                  "PROJECT_HAS_PENDING_TIME_ENTRIES"
                );
              }
            }

            const upd = await tx.query<ProjectRow>(
              `UPDATE public.projects
               SET status = $3::text,
                   actual_end_date = CASE WHEN $3::text = 'completed' THEN COALESCE($4::date, CURRENT_DATE) ELSE actual_end_date END,
                   completed_by_user_id = CASE WHEN $3::text = 'completed' THEN $5::uuid ELSE completed_by_user_id END,
                   completed_at_utc = CASE WHEN $3::text = 'completed' THEN now() ELSE completed_at_utc END,
                   cancelled_by_user_id = CASE WHEN $3::text = 'cancelled' THEN $5::uuid ELSE cancelled_by_user_id END,
                   cancelled_at_utc = CASE WHEN $3::text = 'cancelled' THEN now() ELSE cancelled_at_utc END,
                   cancellation_reason = CASE WHEN $3::text = 'cancelled' THEN $6::text ELSE cancellation_reason END,
                   updated_by_user_id = $5::uuid,
                   updated_at_utc = now()
               WHERE accounting_entity_id = $1 AND id = $2
               RETURNING *`,
              [
                ctx.entity.accounting_entity_id,
                projectId,
                payload.target_status,
                payload.actual_end_date ?? null,
                ctx.actor.user_id,
                payload.cancellation_reason ?? null,
              ]
            );

            const project = mapProjectRow(upd.rows[0]!);

            await appendAudit(tx, {
              aeId: ctx.entity.accounting_entity_id,
              siteId: (ctx.entity.site_id ?? null),
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: `project.${payload.target_status}`,
              entityTable: "projects",
              entityId: project.id,
              documentNumber: project.project_code,
              summary: `Transitioned project ${project.project_code} from ${existing.status} to ${project.status}`,
              requestId: requestId,
            });

            await saveIdempotencyInTx(
              tx,
              ctx.entity.accounting_entity_id,
              idempotencyKey,
              requestHash,
              project.id,
              { data: { project } },
              ctx.actor.user_id
            );

            return { project };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapP2pPgError(err);
      }
    },

    async listTimeEntries(aeId, filters, options) {
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const conds: string[] = ["accounting_entity_id = $1"];
        const params: unknown[] = [aeId];
        if (filters.project_id) {
          params.push(filters.project_id);
          conds.push(`project_id = $${params.length}`);
        }
        if (filters.employee_id) {
          params.push(filters.employee_id);
          conds.push(`employee_id = $${params.length}`);
        }
        if (filters.status) {
          params.push(filters.status);
          conds.push(`status = $${params.length}`);
        }
        if (filters.billable !== undefined) {
          params.push(filters.billable);
          conds.push(`billable = $${params.length}`);
        }
        if (filters.from_date) {
          params.push(filters.from_date);
          conds.push(`work_date >= $${params.length}`);
        }
        if (filters.to_date) {
          params.push(filters.to_date);
          conds.push(`work_date <= $${params.length}`);
        }

        const res = await tx.query<TimeEntryRow>(
          `SELECT * FROM public.time_entries
           WHERE ${conds.join(" AND ")}
           ORDER BY work_date DESC, created_at_utc DESC`,
          params
        );
        return res.rows.map((r) => mapTimeEntryRow(r, options.includeCostMargin));
      });
    },

    async createTimeEntry({ ctx, requestId, projectId, idempotencyKey, requestHash, payload, includeCostMargin }) {
      try {
        return await withTenantAppTransaction(
          runner,
          ctx.entity.accounting_entity_id,
          async (tx) => {
            const cached = await lookupIdempotencyInTx(
              tx,
              ctx.entity.accounting_entity_id,
              idempotencyKey,
              requestHash,
              ctx.actor.user_id
            );
            if (cached) {
              const data = cached.body["data"] as { entry: TimeEntryRecord };
              return { created: false, entry: redactTimeEntryRecord(data.entry, includeCostMargin) };
            }

            const pRes = await tx.query<ProjectRow>(
              `SELECT * FROM public.projects WHERE accounting_entity_id = $1 AND id = $2 FOR SHARE`,
              [ctx.entity.accounting_entity_id, projectId]
            );
            const project = pRes.rows[0];
            if (!project) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Project not found.");
            }
            if (project.status !== "active") {
              throw conflict(
                `Cannot log time against project in status '${project.status}'. Project must be active.`,
                "PROJECT_NOT_ACTIVE"
              );
            }

            await verifyActiveEmployeeInTx(tx, ctx.entity.accounting_entity_id, payload.employee_id, "employee_id");

            const hourlyRateMinor = assertInt64Range(
              parseBigIntMinorString(payload.hourly_rate_minor ?? "0", "hourly_rate_minor")
            );
            const computedAmountMinor = computeTimeEntryAmountMinor(payload.duration_minutes, hourlyRateMinor);

            const id = randomUUID();
            const ins = await tx.query<TimeEntryRow>(
              `INSERT INTO public.time_entries (
                 id, accounting_entity_id, project_id, employee_id, work_date,
                 duration_minutes, billable, hourly_rate_minor, currency_code,
                 task_name, description, status, computed_amount_minor, idempotency_key,
                 created_by_user_id, updated_by_user_id
               ) VALUES (
                 $1, $2, $3, $4, $5,
                 $6, $7, $8, $9,
                 $10, $11, 'draft', $12, $13,
                 $14, $14
               )
               RETURNING *`,
              [
                id,
                ctx.entity.accounting_entity_id,
                projectId,
                payload.employee_id,
                payload.work_date,
                payload.duration_minutes,
                payload.billable ?? true,
                hourlyRateMinor.toString(),
                project.currency_code,
                payload.task_name ?? null,
                payload.description ?? null,
                computedAmountMinor.toString(),
                idempotencyKey,
                ctx.actor.user_id,
              ]
            );

            const fullEntry = mapTimeEntryRow(ins.rows[0]!, true);

            await appendAudit(tx, {
              aeId: ctx.entity.accounting_entity_id,
              siteId: (ctx.entity.site_id ?? null),
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "time_entry.created",
              entityTable: "time_entries",
              entityId: fullEntry.id,
              documentNumber: `${project.project_code}:${fullEntry.work_date}`,
              summary: `Logged ${fullEntry.duration_minutes}m draft time entry on ${project.project_code}`,
              requestId: requestId,
            });

            await saveIdempotencyInTx(
              tx,
              ctx.entity.accounting_entity_id,
              idempotencyKey,
              requestHash,
              fullEntry.id,
              { data: { entry: fullEntry } },
              ctx.actor.user_id
            );

            return { created: true, entry: redactTimeEntryRecord(fullEntry, includeCostMargin) };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapP2pPgError(err);
      }
    },

    async updateTimeEntry({ ctx, requestId, projectId, entryId, idempotencyKey, requestHash, payload, includeCostMargin }) {
      try {
        return await withTenantAppTransaction(
          runner,
          ctx.entity.accounting_entity_id,
          async (tx) => {
            const cached = await lookupIdempotencyInTx(
              tx,
              ctx.entity.accounting_entity_id,
              idempotencyKey,
              requestHash,
              ctx.actor.user_id
            );
            if (cached) {
              const data = cached.body["data"] as { entry: TimeEntryRecord };
              return { entry: redactTimeEntryRecord(data.entry, includeCostMargin) };
            }

            const existingRes = await tx.query<TimeEntryRow>(
              `SELECT * FROM public.time_entries
               WHERE accounting_entity_id = $1 AND project_id = $2 AND id = $3
               FOR UPDATE`,
              [ctx.entity.accounting_entity_id, projectId, entryId]
            );
            const existing = existingRes.rows[0];
            if (!existing) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Time entry not found.");
            }
            if (existing.status !== "draft" && existing.status !== "rejected") {
              throw conflict(
                `Cannot update time entry in status '${existing.status}'. Only draft or rejected entries can be edited.`,
                "TIME_ENTRY_NOT_EDITABLE"
              );
            }

            if (payload.employee_id !== undefined) {
              await verifyActiveEmployeeInTx(tx, ctx.entity.accounting_entity_id, payload.employee_id, "employee_id");
            }

            const nextDuration = payload.duration_minutes ?? Number(existing.duration_minutes);
            const nextRate =
              payload.hourly_rate_minor !== undefined
                ? assertInt64Range(parseBigIntMinorString(payload.hourly_rate_minor, "hourly_rate_minor"))
                : assertInt64Range(parseBigIntMinorString(String(existing.hourly_rate_minor), "hourly_rate_minor"));
            const nextComputedAmount = computeTimeEntryAmountMinor(nextDuration, nextRate);

            const upd = await tx.query<TimeEntryRow>(
              `UPDATE public.time_entries
               SET employee_id = $4,
                   work_date = $5,
                   duration_minutes = $6,
                   billable = $7,
                   hourly_rate_minor = $8,
                   task_name = $9,
                   description = $10,
                   computed_amount_minor = $11,
                   updated_by_user_id = $12,
                   updated_at_utc = now()
               WHERE accounting_entity_id = $1 AND project_id = $2 AND id = $3
               RETURNING *`,
              [
                ctx.entity.accounting_entity_id,
                projectId,
                entryId,
                payload.employee_id ?? existing.employee_id,
                payload.work_date ?? normalizeDate(existing.work_date),
                nextDuration,
                payload.billable ?? existing.billable,
                nextRate.toString(),
                payload.task_name !== undefined ? payload.task_name : existing.task_name,
                payload.description !== undefined ? payload.description : existing.description,
                nextComputedAmount.toString(),
                ctx.actor.user_id,
              ]
            );

            const fullEntry = mapTimeEntryRow(upd.rows[0]!, true);

            await appendAudit(tx, {
              aeId: ctx.entity.accounting_entity_id,
              siteId: (ctx.entity.site_id ?? null),
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "time_entry.updated",
              entityTable: "time_entries",
              entityId: fullEntry.id,
              documentNumber: fullEntry.work_date,
              summary: `Updated time entry ${fullEntry.id} (${fullEntry.duration_minutes}m)`,
              requestId: requestId,
            });

            await saveIdempotencyInTx(
              tx,
              ctx.entity.accounting_entity_id,
              idempotencyKey,
              requestHash,
              fullEntry.id,
              { data: { entry: fullEntry } },
              ctx.actor.user_id
            );

            return { entry: redactTimeEntryRecord(fullEntry, includeCostMargin) };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapP2pPgError(err);
      }
    },

    async submitTimeEntry({ ctx, requestId, projectId, entryId, idempotencyKey, requestHash, includeCostMargin }) {
      try {
        return await withTenantAppTransaction(
          runner,
          ctx.entity.accounting_entity_id,
          async (tx) => {
            const cached = await lookupIdempotencyInTx(
              tx,
              ctx.entity.accounting_entity_id,
              idempotencyKey,
              requestHash,
              ctx.actor.user_id
            );
            if (cached) {
              const data = cached.body["data"] as { entry: TimeEntryRecord };
              return { entry: redactTimeEntryRecord(data.entry, includeCostMargin) };
            }

            const existingRes = await tx.query<TimeEntryRow>(
              `SELECT * FROM public.time_entries
               WHERE accounting_entity_id = $1 AND project_id = $2 AND id = $3
               FOR UPDATE`,
              [ctx.entity.accounting_entity_id, projectId, entryId]
            );
            const existing = existingRes.rows[0];
            if (!existing) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Time entry not found.");
            }
            if (existing.status !== "draft" && existing.status !== "rejected") {
              throw conflict(
                `Cannot submit time entry in status '${existing.status}'.`,
                "INVALID_TIME_ENTRY_STATUS_TRANSITION"
              );
            }

            const upd = await tx.query<TimeEntryRow>(
              `UPDATE public.time_entries
               SET status = 'submitted',
                   submitted_by_user_id = $4,
                   submitted_at_utc = now(),
                   updated_by_user_id = $4,
                   updated_at_utc = now()
               WHERE accounting_entity_id = $1 AND project_id = $2 AND id = $3
               RETURNING *`,
              [ctx.entity.accounting_entity_id, projectId, entryId, ctx.actor.user_id]
            );

            const fullEntry = mapTimeEntryRow(upd.rows[0]!, true);

            await appendAudit(tx, {
              aeId: ctx.entity.accounting_entity_id,
              siteId: (ctx.entity.site_id ?? null),
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "time_entry.submitted",
              entityTable: "time_entries",
              entityId: fullEntry.id,
              documentNumber: fullEntry.work_date,
              summary: `Submitted time entry ${fullEntry.id} for approval`,
              requestId: requestId,
            });

            await saveIdempotencyInTx(
              tx,
              ctx.entity.accounting_entity_id,
              idempotencyKey,
              requestHash,
              fullEntry.id,
              { data: { entry: fullEntry } },
              ctx.actor.user_id
            );

            return { entry: redactTimeEntryRecord(fullEntry, includeCostMargin) };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapP2pPgError(err);
      }
    },

    async approveTimeEntry({ ctx, requestId, projectId, entryId, idempotencyKey, requestHash, includeCostMargin }) {
      try {
        return await withTenantAppTransaction(
          runner,
          ctx.entity.accounting_entity_id,
          async (tx) => {
            const cached = await lookupIdempotencyInTx(
              tx,
              ctx.entity.accounting_entity_id,
              idempotencyKey,
              requestHash,
              ctx.actor.user_id
            );
            if (cached) {
              const data = cached.body["data"] as { entry: TimeEntryRecord };
              return { entry: redactTimeEntryRecord(data.entry, includeCostMargin) };
            }

            const existingRes = await tx.query<TimeEntryRow>(
              `SELECT * FROM public.time_entries
               WHERE accounting_entity_id = $1 AND project_id = $2 AND id = $3
               FOR UPDATE`,
              [ctx.entity.accounting_entity_id, projectId, entryId]
            );
            const existing = existingRes.rows[0];
            if (!existing) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Time entry not found.");
            }
            if (existing.status !== "submitted") {
              throw conflict(
                `Cannot approve time entry in status '${existing.status}'. Must be 'submitted'.`,
                "INVALID_TIME_ENTRY_STATUS_TRANSITION"
              );
            }
            if (
              existing.created_by_user_id === ctx.actor.user_id ||
              existing.submitted_by_user_id === ctx.actor.user_id
            ) {
              throw new MizanApiError(
                "FORBIDDEN",
                "Maker/Checker violation: creator or submitter cannot approve their own time entry.",
                { conflict_reason: "MAKER_CHECKER_SELF_APPROVAL_FORBIDDEN" }
              );
            }

            const upd = await tx.query<TimeEntryRow>(
              `UPDATE public.time_entries
               SET status = 'approved',
                   approved_by_user_id = $4,
                   approved_at_utc = now(),
                   updated_by_user_id = $4,
                   updated_at_utc = now()
               WHERE accounting_entity_id = $1 AND project_id = $2 AND id = $3
               RETURNING *`,
              [ctx.entity.accounting_entity_id, projectId, entryId, ctx.actor.user_id]
            );

            const fullEntry = mapTimeEntryRow(upd.rows[0]!, true);

            await appendAudit(tx, {
              aeId: ctx.entity.accounting_entity_id,
              siteId: (ctx.entity.site_id ?? null),
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "time_entry.approved",
              entityTable: "time_entries",
              entityId: fullEntry.id,
              documentNumber: fullEntry.work_date,
              summary: `Approved time entry ${fullEntry.id} (${fullEntry.duration_minutes}m)`,
              requestId: requestId,
            });

            await saveIdempotencyInTx(
              tx,
              ctx.entity.accounting_entity_id,
              idempotencyKey,
              requestHash,
              fullEntry.id,
              { data: { entry: fullEntry } },
              ctx.actor.user_id
            );

            return { entry: redactTimeEntryRecord(fullEntry, includeCostMargin) };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapP2pPgError(err);
      }
    },

    async rejectTimeEntry({
      ctx,
      requestId, projectId,
      entryId,
      idempotencyKey,
      requestHash,
      rejectionReason,
      includeCostMargin,
    }) {
      try {
        return await withTenantAppTransaction(
          runner,
          ctx.entity.accounting_entity_id,
          async (tx) => {
            const cached = await lookupIdempotencyInTx(
              tx,
              ctx.entity.accounting_entity_id,
              idempotencyKey,
              requestHash,
              ctx.actor.user_id
            );
            if (cached) {
              const data = cached.body["data"] as { entry: TimeEntryRecord };
              return { entry: redactTimeEntryRecord(data.entry, includeCostMargin) };
            }

            const existingRes = await tx.query<TimeEntryRow>(
              `SELECT * FROM public.time_entries
               WHERE accounting_entity_id = $1 AND project_id = $2 AND id = $3
               FOR UPDATE`,
              [ctx.entity.accounting_entity_id, projectId, entryId]
            );
            const existing = existingRes.rows[0];
            if (!existing) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Time entry not found.");
            }
            if (existing.status !== "submitted") {
              throw conflict(
                `Cannot reject time entry in status '${existing.status}'. Must be 'submitted'.`,
                "INVALID_TIME_ENTRY_STATUS_TRANSITION"
              );
            }
            if (
              existing.created_by_user_id === ctx.actor.user_id ||
              existing.submitted_by_user_id === ctx.actor.user_id
            ) {
              throw new MizanApiError(
                "FORBIDDEN",
                "Maker/Checker violation: creator or submitter cannot reject their own time entry.",
                { conflict_reason: "MAKER_CHECKER_SELF_APPROVAL_FORBIDDEN" }
              );
            }

            const upd = await tx.query<TimeEntryRow>(
              `UPDATE public.time_entries
               SET status = 'rejected',
                   rejected_by_user_id = $4,
                   rejected_at_utc = now(),
                   rejection_reason = $5,
                   updated_by_user_id = $4,
                   updated_at_utc = now()
               WHERE accounting_entity_id = $1 AND project_id = $2 AND id = $3
               RETURNING *`,
              [ctx.entity.accounting_entity_id, projectId, entryId, ctx.actor.user_id, rejectionReason]
            );

            const fullEntry = mapTimeEntryRow(upd.rows[0]!, true);

            await appendAudit(tx, {
              aeId: ctx.entity.accounting_entity_id,
              siteId: (ctx.entity.site_id ?? null),
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "time_entry.rejected",
              entityTable: "time_entries",
              entityId: fullEntry.id,
              documentNumber: fullEntry.work_date,
              summary: `Rejected time entry ${fullEntry.id}: ${rejectionReason}`,
              requestId: requestId,
            });

            await saveIdempotencyInTx(
              tx,
              ctx.entity.accounting_entity_id,
              idempotencyKey,
              requestHash,
              fullEntry.id,
              { data: { entry: fullEntry } },
              ctx.actor.user_id
            );

            return { entry: redactTimeEntryRecord(fullEntry, includeCostMargin) };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapP2pPgError(err);
      }
    },
  };
}
