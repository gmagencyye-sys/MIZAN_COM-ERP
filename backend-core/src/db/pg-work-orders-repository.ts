import { randomUUID } from "node:crypto";
import {
  assertInt64Range,
  parseBigIntMinorString,
} from "../accounting/money-engine.js";
import { MizanApiError } from "../contracts/error-catalog.js";
import {
  computeWorkOrderCostVarianceMinor,
  type WorkOrderPriority,
  type WorkOrderStatus,
  type WorkOrderType,
} from "../contracts/work-orders-schemas.js";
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
import { mapSitePgError } from "./pg-site-error.js";
import type {
  MizanWorkOrdersPersistencePort,
  WorkOrderLookupCostCenterItem,
  WorkOrderLookupEmployeeItem,
  WorkOrderLookupFixedAssetItem,
  WorkOrderRecord,
  WorkOrderSummary,
} from "./work-orders-port.js";

interface WorkOrderRow {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly project_id: string | null;
  readonly work_order_number: string;
  readonly title: string;
  readonly work_order_type: WorkOrderType;
  readonly priority: WorkOrderPriority;
  readonly description: string | null;
  readonly scheduled_date: unknown;
  readonly currency_code: string;
  readonly estimated_cost_minor: string;
  readonly actual_cost_minor: string | null;
  readonly status: WorkOrderStatus;
  readonly fixed_asset_id: string | null;
  readonly assigned_employee_id: string | null;
  readonly cost_center_id: string | null;
  readonly site_id: string | null;
  readonly completion_notes: string | null;
  readonly cancellation_reason: string | null;
  readonly created_by_user_id: string | null;
  readonly updated_by_user_id: string | null;
  readonly created_at_utc: unknown;
  readonly updated_at_utc: unknown;
  readonly assigned_by_user_id: string | null;
  readonly assigned_at_utc: unknown;
  readonly started_by_user_id: string | null;
  readonly started_at_utc: unknown;
  readonly completed_by_user_id: string | null;
  readonly completed_at_utc: unknown;
  readonly cancelled_by_user_id: string | null;
  readonly cancelled_at_utc: unknown;
}

function conflict(message: string, reason: string): MizanApiError {
  return new MizanApiError("CONFLICT", message, { conflict_reason: reason });
}

function mapWorkOrderPgError(err: unknown): never {
  const siteErr = mapSitePgError(err);
  if (siteErr) throw siteErr;
  const pgErr = err as { message?: string };
  const msg = pgErr?.message ?? "";
  if (msg.includes("WORK_ORDER_FINALIZED_IMMUTABLE") || msg.includes("WORK_ORDER_DELETE_FORBIDDEN")) {
    throw conflict("Finalized work orders cannot be modified or deleted.", "WORK_ORDER_FINALIZED");
  }
  mapP2pPgError(err);
}

function mapWorkOrderRow(row: WorkOrderRow, includeCostMargin: boolean): WorkOrderRecord {
  const estimated = parseBigIntMinorString(String(row.estimated_cost_minor), "estimated_cost_minor");
  const actual = row.actual_cost_minor === null ? null : parseBigIntMinorString(String(row.actual_cost_minor), "actual_cost_minor");
  const variance = actual === null ? null : computeWorkOrderCostVarianceMinor(actual, estimated);

  return {
    id: row.id,
    accounting_entity_id: row.accounting_entity_id,
    project_id: row.project_id,
    work_order_number: row.work_order_number,
    title: row.title,
    work_order_type: row.work_order_type,
    priority: row.priority,
    description: row.description,
    scheduled_date: normalizeDate(row.scheduled_date),
    currency_code: row.currency_code,
    estimated_cost_minor: includeCostMargin ? estimated.toString() : null,
    actual_cost_minor: includeCostMargin ? actual?.toString() ?? null : null,
    actual_cost_recorded: actual !== null,
    cost_variance_minor: includeCostMargin ? variance?.toString() ?? null : null,
    status: row.status,
    fixed_asset_id: row.fixed_asset_id,
    assigned_employee_id: row.assigned_employee_id,
    cost_center_id: row.cost_center_id,
    site_id: row.site_id,
    completion_notes: row.completion_notes,
    cancellation_reason: row.cancellation_reason,
    created_by_user_id: row.created_by_user_id,
    updated_by_user_id: row.updated_by_user_id,
    created_at_utc: normalizeIsoTs(row.created_at_utc),
    updated_at_utc: normalizeIsoTs(row.updated_at_utc),
    assigned_by_user_id: row.assigned_by_user_id,
    assigned_at_utc: row.assigned_at_utc ? normalizeIsoTs(row.assigned_at_utc) : null,
    started_by_user_id: row.started_by_user_id,
    started_at_utc: row.started_at_utc ? normalizeIsoTs(row.started_at_utc) : null,
    completed_by_user_id: row.completed_by_user_id,
    completed_at_utc: row.completed_at_utc ? normalizeIsoTs(row.completed_at_utc) : null,
    cancelled_by_user_id: row.cancelled_by_user_id,
    cancelled_at_utc: row.cancelled_at_utc ? normalizeIsoTs(row.cancelled_at_utc) : null,
  };
}

export function redactWorkOrderRecord(record: WorkOrderRecord, includeCostMargin: boolean): WorkOrderRecord {
  if (includeCostMargin) return record;
  return {
    ...record,
    estimated_cost_minor: null,
    actual_cost_minor: null,
    cost_variance_minor: null,
  };
}

async function verifyProjectInTx(
  tx: PgTxClient,
  aeId: string,
  projectId: string | null | undefined
): Promise<void> {
  if (!projectId) return;
  const r = await tx.query<{ status: string }>(
    `SELECT status FROM public.projects WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
    [aeId, projectId]
  );
  if (!r.rows[0]) {
    throw new MizanApiError("VALIDATION_FAILED", "Referenced project_id does not exist in this entity.", {
      field_errors: [{ path: "payload.project_id", code: "NOT_FOUND_OR_FORBIDDEN", message: "Project not found." }],
    });
  }
  if (r.rows[0].status === "cancelled") {
    throw conflict("Cannot link work order to a cancelled project.", "PROJECT_CANCELLED");
  }
}

async function verifyFixedAssetInTx(
  tx: PgTxClient,
  aeId: string,
  fixedAssetId: string | null | undefined
): Promise<void> {
  if (!fixedAssetId) return;
  const r = await tx.query<{ status: string }>(
    `SELECT status FROM public.fixed_assets WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
    [aeId, fixedAssetId]
  );
  if (!r.rows[0]) {
    throw new MizanApiError("VALIDATION_FAILED", "Referenced fixed_asset_id does not exist in this entity.", {
      field_errors: [
        { path: "payload.fixed_asset_id", code: "NOT_FOUND_OR_FORBIDDEN", message: "Fixed asset not found." },
      ],
    });
  }
  if (r.rows[0].status !== "active") {
    throw conflict(
      `Referenced fixed asset is not active (status=${r.rows[0].status}).`,
      "FIXED_ASSET_NOT_ACTIVE"
    );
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
      field_errors: [
        { path: "payload.cost_center_id", code: "NOT_FOUND_OR_FORBIDDEN", message: "Cost center not found." },
      ],
    });
  }
  if (!r.rows[0].is_active) {
    throw conflict("Referenced cost center is inactive.", "COST_CENTER_INACTIVE");
  }
}

async function verifySiteInTx(
  tx: PgTxClient,
  aeId: string,
  siteId: string | null | undefined
): Promise<void> {
  if (!siteId) return;
  const r = await tx.query<{ is_active: boolean }>(
    `SELECT is_active FROM public.sites WHERE accounting_entity_id = $1 AND id = $2 FOR SHARE`,
    [aeId, siteId]
  );
  if (!r.rows[0]) {
    throw new MizanApiError("VALIDATION_FAILED", "Referenced site_id does not exist in this entity.", {
      field_errors: [
        { path: "payload.site_id", code: "NOT_FOUND_OR_FORBIDDEN", message: "Site not found." },
      ],
    });
  }
  if (!r.rows[0].is_active) {
    throw conflict("Referenced site is inactive.", "SITE_INACTIVE");
  }
}

export function createPgWorkOrdersPersistencePort(
  runner: PgSessionRunner
): MizanWorkOrdersPersistencePort {
  return {
    async getLookupOptions(aeId) {
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const empRes = await tx.query<WorkOrderLookupEmployeeItem>(
          `SELECT id, employee_code, full_name, status
           FROM public.employees
           WHERE accounting_entity_id = $1 AND status = 'active'
           ORDER BY employee_code ASC, id ASC`,
          [aeId]
        );
        const assetRes = await tx.query<WorkOrderLookupFixedAssetItem>(
          `SELECT id, asset_code, name, status
           FROM public.fixed_assets
           WHERE accounting_entity_id = $1 AND status = 'active'
           ORDER BY asset_code ASC, id ASC`,
          [aeId]
        );
        const ccRes = await tx.query<WorkOrderLookupCostCenterItem>(
          `SELECT id, code, name, is_active
           FROM public.cost_centers
           WHERE accounting_entity_id = $1 AND is_active = true
           ORDER BY code ASC, id ASC`,
          [aeId]
        );
        return {
          employees: empRes.rows,
          fixed_assets: assetRes.rows,
          cost_centers: ccRes.rows,
        };
      });
    },

    async listWorkOrders(aeId, filters, options) {
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const conds: string[] = ["accounting_entity_id = $1"];
        const params: unknown[] = [aeId];
        if (filters.status) {
          params.push(filters.status);
          conds.push(`status = $${params.length}`);
        }
        if (filters.priority) {
          params.push(filters.priority);
          conds.push(`priority = $${params.length}`);
        }
        if (filters.work_order_type) {
          params.push(filters.work_order_type);
          conds.push(`work_order_type = $${params.length}`);
        }
        if (filters.fixed_asset_id) {
          params.push(filters.fixed_asset_id);
          conds.push(`fixed_asset_id = $${params.length}`);
        }
        if (filters.assigned_employee_id) {
          params.push(filters.assigned_employee_id);
          conds.push(`assigned_employee_id = $${params.length}`);
        }
        if (filters.cost_center_id) {
          params.push(filters.cost_center_id);
          conds.push(`cost_center_id = $${params.length}`);
        }
        if (filters.site_id) {
          params.push(filters.site_id);
          conds.push(`site_id = $${params.length}`);
        }
        if (filters.project_id) {
          params.push(filters.project_id);
          conds.push(`project_id = $${params.length}`);
        }
        if (filters.from_date) {
          params.push(filters.from_date);
          conds.push(`scheduled_date >= $${params.length}`);
        }
        if (filters.to_date) {
          params.push(filters.to_date);
          conds.push(`scheduled_date <= $${params.length}`);
        }

        const res = await tx.query<WorkOrderRow>(
          `SELECT * FROM public.work_orders
           WHERE ${conds.join(" AND ")}
           ORDER BY scheduled_date DESC, work_order_number ASC, id ASC`,
          params
        );

        let openCount = 0;
        let inProgressCount = 0;
        let completedCount = 0;
        let completedPendingPricingCount = 0;
        let cancelledCount = 0;
        // Official cost variance is restricted to completed work orders. Ongoing and
        // cancelled work is deliberately reported in separate, non-official buckets.
        // Minor units are only additive within one currency_code.
        const completedCostByCurrency = new Map<string, { estimated: bigint; actual: bigint }>();
        const ongoingByCurrency = new Map<string, {
          openCount: number;
          inProgressCount: number;
          estimated: bigint;
          actual: bigint;
          actualCount: number;
        }>();
        const cancelledByCurrency = new Map<string, { count: number; actual: bigint }>();

        const items = res.rows.map((row) => {
          if (row.status === "open") openCount++;
          else if (row.status === "in_progress") inProgressCount++;
          else if (row.status === "completed") completedCount++;
          else if (row.status === "cancelled") cancelledCount++;

          if (row.status === "completed" && row.actual_cost_minor !== null) {
            const bucket = completedCostByCurrency.get(row.currency_code) ?? { estimated: 0n, actual: 0n };
            if (options.includeCostMargin) {
              bucket.estimated = assertInt64Range(
                bucket.estimated + parseBigIntMinorString(String(row.estimated_cost_minor), "estimated_cost_minor")
              );
              bucket.actual = assertInt64Range(
                bucket.actual + parseBigIntMinorString(String(row.actual_cost_minor), "actual_cost_minor")
              );
            }
            completedCostByCurrency.set(row.currency_code, bucket);
          } else if (row.status === "completed") {
            completedPendingPricingCount++;
          } else if (row.status === "open" || row.status === "in_progress") {
            const bucket = ongoingByCurrency.get(row.currency_code) ?? {
              openCount: 0, inProgressCount: 0, estimated: 0n, actual: 0n, actualCount: 0,
            };
            if (row.status === "open") bucket.openCount++;
            else bucket.inProgressCount++;
            if (options.includeCostMargin) {
              bucket.estimated = assertInt64Range(
                bucket.estimated + parseBigIntMinorString(String(row.estimated_cost_minor), "estimated_cost_minor")
              );
              if (row.actual_cost_minor !== null) {
                bucket.actual = assertInt64Range(
                  bucket.actual + parseBigIntMinorString(String(row.actual_cost_minor), "actual_cost_minor")
                );
                bucket.actualCount++;
              }
            }
            ongoingByCurrency.set(row.currency_code, bucket);
          } else if (row.status === "cancelled" && row.actual_cost_minor !== null) {
            const bucket = cancelledByCurrency.get(row.currency_code) ?? { count: 0, actual: 0n };
            bucket.count++;
            if (options.includeCostMargin) {
              bucket.actual = assertInt64Range(
                bucket.actual + parseBigIntMinorString(String(row.actual_cost_minor), "actual_cost_minor")
              );
            }
            cancelledByCurrency.set(row.currency_code, bucket);
          }

          return mapWorkOrderRow(row, options.includeCostMargin);
        });

        const totalsByCurrency = [...completedCostByCurrency.entries()]
          .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
          .map(([currencyCode, bucket]) => ({
            currency_code: currencyCode,
            total_estimated_cost_minor: options.includeCostMargin ? bucket.estimated.toString() : null,
            total_actual_cost_minor: options.includeCostMargin ? bucket.actual.toString() : null,
            total_cost_variance_minor: options.includeCostMargin
              ? computeWorkOrderCostVarianceMinor(bucket.actual, bucket.estimated).toString()
              : null,
          }));
        const ongoingTotalsByCurrency = [...ongoingByCurrency.entries()]
          .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
          .map(([currencyCode, bucket]) => ({
            currency_code: currencyCode,
            open_count: bucket.openCount,
            in_progress_count: bucket.inProgressCount,
            total_estimated_cost_minor: options.includeCostMargin ? bucket.estimated.toString() : null,
            total_actual_cost_minor: options.includeCostMargin && bucket.actualCount > 0 ? bucket.actual.toString() : null,
            indicative_cost_variance_minor: options.includeCostMargin
              && bucket.actualCount > 0
              && bucket.actualCount === bucket.openCount + bucket.inProgressCount
              ? computeWorkOrderCostVarianceMinor(bucket.actual, bucket.estimated).toString()
              : null,
          }));
        const cancelledActualsByCurrency = [...cancelledByCurrency.entries()]
          .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
          .map(([currencyCode, bucket]) => ({
            currency_code: currencyCode,
            cancelled_count: bucket.count,
            actual_spent_minor: options.includeCostMargin ? bucket.actual.toString() : null,
          }));
        const singleCurrency = totalsByCurrency.length === 1 ? totalsByCurrency[0] : undefined;
        // Zero orders -> "0"; mixed currencies -> null. Both stay null without cost permission.
        const emptyTotal = totalsByCurrency.length === 0 && completedPendingPricingCount === 0 && options.includeCostMargin ? "0" : null;

        const summary: WorkOrderSummary = {
          open_count: openCount,
          in_progress_count: inProgressCount,
          completed_count: completedCount,
          cancelled_count: cancelledCount,
          completed_pending_pricing_count: completedPendingPricingCount,
          cost_currency_code: singleCurrency?.currency_code ?? null,
          totals_by_currency: totalsByCurrency,
          ongoing_totals_by_currency: ongoingTotalsByCurrency,
          cancelled_actuals_by_currency: cancelledActualsByCurrency,
          total_estimated_cost_minor: singleCurrency ? singleCurrency.total_estimated_cost_minor : emptyTotal,
          total_actual_cost_minor: singleCurrency ? singleCurrency.total_actual_cost_minor : emptyTotal,
          total_cost_variance_minor: singleCurrency ? singleCurrency.total_cost_variance_minor : emptyTotal,
        };

        return { items, summary };
      });
    },

    async getWorkOrderById(aeId, workOrderId, options) {
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const res = await tx.query<WorkOrderRow>(
          `SELECT * FROM public.work_orders WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
          [aeId, workOrderId]
        );
        const row = res.rows[0];
        return row ? mapWorkOrderRow(row, options.includeCostMargin) : null;
      });
    },

    async createWorkOrder({ ctx, requestId, idempotencyKey, requestHash, payload, includeCostMargin }) {
      try {
        return await withTenantAppTransaction(
          runner,
          ctx.entity.accounting_entity_id,
          async (tx) => {
            const aeId = ctx.entity.accounting_entity_id;
            const cached = await lookupIdempotencyInTx(
              tx,
              aeId,
              idempotencyKey,
              requestHash,
              ctx.actor.user_id
            );
            if (cached) {
              const data = cached.body["data"] as { work_order: WorkOrderRecord };
              return {
                created: false,
                work_order: redactWorkOrderRecord(data.work_order, includeCostMargin),
              };
            }

            await getCurrencyScaleInTx(tx, aeId, payload.currency_code);
            await verifyProjectInTx(tx, aeId, payload.project_id);
            await verifyFixedAssetInTx(tx, aeId, payload.fixed_asset_id);
            await verifyActiveEmployeeInTx(tx, aeId, payload.assigned_employee_id, "assigned_employee_id");
            await verifyCostCenterInTx(tx, aeId, payload.cost_center_id);
            await verifySiteInTx(tx, aeId, payload.site_id);

            const id = randomUUID();
            const estimatedMinor = assertInt64Range(
              parseBigIntMinorString(payload.estimated_cost_minor ?? "0", "estimated_cost_minor")
            ).toString();
            const hasAssignee = Boolean(payload.assigned_employee_id);

            const ins = await tx.query<WorkOrderRow>(
              `INSERT INTO public.work_orders (
                 id, accounting_entity_id, project_id, work_order_number, title,
                 work_order_type, priority, description, scheduled_date, currency_code,
                 estimated_cost_minor, actual_cost_minor, status,
                 fixed_asset_id, assigned_employee_id, cost_center_id, site_id,
                 idempotency_key, created_by_user_id, updated_by_user_id,
                 assigned_by_user_id, assigned_at_utc
               ) VALUES (
                 $1, $2, $3, $4, $5,
                 $6, $7, $8, $9, $10,
                 $11, NULL, 'open',
                 $12, $13, $14, $15,
                 $16, $17, $17,
                 $18, CASE WHEN $18::uuid IS NOT NULL THEN now() ELSE NULL END
               )
               RETURNING *`,
              [
                id,
                aeId,
                payload.project_id ?? null,
                payload.work_order_number,
                payload.title,
                payload.work_order_type ?? "corrective",
                payload.priority ?? "medium",
                payload.description ?? null,
                payload.scheduled_date,
                payload.currency_code,
                estimatedMinor,
                payload.fixed_asset_id ?? null,
                payload.assigned_employee_id ?? null,
                payload.cost_center_id ?? null,
                payload.site_id ?? null,
                idempotencyKey,
                ctx.actor.user_id,
                hasAssignee ? ctx.actor.user_id : null,
              ]
            );

            const unredacted = mapWorkOrderRow(ins.rows[0]!, true);

            await appendAudit(tx, {
              aeId,
              siteId: payload.site_id ?? ctx.entity.site_id ?? null,
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "work_order.created",
              entityTable: "work_orders",
              entityId: unredacted.id,
              documentNumber: unredacted.work_order_number,
              summary: `Created work order ${unredacted.work_order_number} (${unredacted.title}) [${unredacted.work_order_type}/${unredacted.priority}]`,
              requestId,
            });

            if (hasAssignee) {
              await appendAudit(tx, {
                aeId,
                siteId: payload.site_id ?? ctx.entity.site_id ?? null,
                actorUserId: ctx.actor.user_id,
                actorName: ctx.actor.display_name,
                actorRole: ctx.actor.role_code,
                action: "work_order.assigned",
                entityTable: "work_orders",
                entityId: unredacted.id,
                documentNumber: unredacted.work_order_number,
                summary: `Assigned work order ${unredacted.work_order_number} to employee ${unredacted.assigned_employee_id}`,
                requestId,
              });
            }

            await saveIdempotencyInTx(
              tx,
              aeId,
              idempotencyKey,
              requestHash,
              unredacted.id,
              { data: { work_order: unredacted } },
              ctx.actor.user_id
            );

            return {
              created: true,
              work_order: redactWorkOrderRecord(unredacted, includeCostMargin),
            };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapWorkOrderPgError(err);
      }
    },

    async updateWorkOrder({ ctx, requestId, workOrderId, idempotencyKey, requestHash, payload, includeCostMargin }) {
      try {
        return await withTenantAppTransaction(
          runner,
          ctx.entity.accounting_entity_id,
          async (tx) => {
            const aeId = ctx.entity.accounting_entity_id;
            const cached = await lookupIdempotencyInTx(
              tx,
              aeId,
              idempotencyKey,
              requestHash,
              ctx.actor.user_id
            );
            if (cached) {
              const data = cached.body["data"] as { work_order: WorkOrderRecord };
              return { work_order: redactWorkOrderRecord(data.work_order, includeCostMargin) };
            }

            const existingRes = await tx.query<WorkOrderRow>(
              `SELECT * FROM public.work_orders WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
              [aeId, workOrderId]
            );
            const existing = existingRes.rows[0];
            if (!existing) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Work order not found.");
            }
            if (existing.status === "completed" || existing.status === "cancelled") {
              throw conflict(
                `Work order in status '${existing.status}' is finalized and cannot be edited.`,
                "WORK_ORDER_FINALIZED"
              );
            }

            if (payload.currency_code !== undefined) {
              await getCurrencyScaleInTx(tx, aeId, payload.currency_code);
            }
            if (payload.project_id !== undefined) {
              await verifyProjectInTx(tx, aeId, payload.project_id);
            }
            if (payload.fixed_asset_id !== undefined) {
              await verifyFixedAssetInTx(tx, aeId, payload.fixed_asset_id);
            }
            if (payload.cost_center_id !== undefined) {
              await verifyCostCenterInTx(tx, aeId, payload.cost_center_id);
            }
            if (payload.site_id !== undefined) {
              await verifySiteInTx(tx, aeId, payload.site_id);
            }

            const estimatedMinor =
              payload.estimated_cost_minor !== undefined
                ? assertInt64Range(
                    parseBigIntMinorString(payload.estimated_cost_minor, "estimated_cost_minor")
                  ).toString()
                : String(existing.estimated_cost_minor);

            const upd = await tx.query<WorkOrderRow>(
              `UPDATE public.work_orders
               SET work_order_number = $3,
                   title = $4,
                   work_order_type = $5,
                   priority = $6,
                   description = $7,
                   scheduled_date = $8,
                   currency_code = $9,
                   estimated_cost_minor = $10,
                   project_id = $11,
                   fixed_asset_id = $12,
                   cost_center_id = $13,
                   site_id = $14,
                   actual_cost_minor = COALESCE($15::bigint, actual_cost_minor),
                   updated_by_user_id = $16,
                   updated_at_utc = now()
               WHERE accounting_entity_id = $1 AND id = $2
               RETURNING *`,
              [
                aeId,
                workOrderId,
                payload.work_order_number ?? existing.work_order_number,
                payload.title ?? existing.title,
                payload.work_order_type ?? existing.work_order_type,
                payload.priority ?? existing.priority,
                payload.description !== undefined ? payload.description : existing.description,
                payload.scheduled_date ?? normalizeDate(existing.scheduled_date),
                payload.currency_code ?? existing.currency_code,
                estimatedMinor,
                payload.project_id !== undefined ? payload.project_id : existing.project_id,
                payload.fixed_asset_id !== undefined ? payload.fixed_asset_id : existing.fixed_asset_id,
                payload.cost_center_id !== undefined ? payload.cost_center_id : existing.cost_center_id,
                payload.site_id !== undefined ? payload.site_id : existing.site_id,
                 payload.actual_cost_minor === undefined
                   ? null
                   : assertInt64Range(parseBigIntMinorString(payload.actual_cost_minor, "actual_cost_minor")).toString(),
                 ctx.actor.user_id,
              ]
            );

            const unredacted = mapWorkOrderRow(upd.rows[0]!, true);
            const actualCostAudit = payload.actual_cost_minor === undefined
              ? ""
              : `; actual_cost_minor ${existing.actual_cost_minor ?? "NULL"} -> ${unredacted.actual_cost_minor ?? "NULL"}`;

            await appendAudit(tx, {
              aeId,
              siteId: unredacted.site_id ?? ctx.entity.site_id ?? null,
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "work_order.updated",
              entityTable: "work_orders",
              entityId: unredacted.id,
              documentNumber: unredacted.work_order_number,
              summary: `Updated work order ${unredacted.work_order_number}${actualCostAudit}`,
              requestId,
            });

            await saveIdempotencyInTx(
              tx,
              aeId,
              idempotencyKey,
              requestHash,
              unredacted.id,
              { data: { work_order: unredacted } },
              ctx.actor.user_id
            );

            return { work_order: redactWorkOrderRecord(unredacted, includeCostMargin) };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapWorkOrderPgError(err);
      }
    },

    async assignWorkOrder({ ctx, requestId, workOrderId, idempotencyKey, requestHash, employeeId, includeCostMargin }) {
      try {
        return await withTenantAppTransaction(
          runner,
          ctx.entity.accounting_entity_id,
          async (tx) => {
            const aeId = ctx.entity.accounting_entity_id;
            const cached = await lookupIdempotencyInTx(
              tx,
              aeId,
              idempotencyKey,
              requestHash,
              ctx.actor.user_id
            );
            if (cached) {
              const data = cached.body["data"] as { work_order: WorkOrderRecord };
              return { work_order: redactWorkOrderRecord(data.work_order, includeCostMargin) };
            }

            const existingRes = await tx.query<WorkOrderRow>(
              `SELECT * FROM public.work_orders WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
              [aeId, workOrderId]
            );
            const existing = existingRes.rows[0];
            if (!existing) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Work order not found.");
            }
            if (existing.status === "completed" || existing.status === "cancelled") {
              throw conflict(
                `Work order in status '${existing.status}' is finalized and cannot be assigned.`,
                "WORK_ORDER_FINALIZED"
              );
            }

            await verifyActiveEmployeeInTx(tx, aeId, employeeId, "employee_id");

            const upd = await tx.query<WorkOrderRow>(
              `UPDATE public.work_orders
               SET assigned_employee_id = $3,
                   assigned_by_user_id = $4,
                   assigned_at_utc = now(),
                   updated_by_user_id = $4,
                   updated_at_utc = now()
               WHERE accounting_entity_id = $1 AND id = $2
               RETURNING *`,
              [aeId, workOrderId, employeeId, ctx.actor.user_id]
            );

            const unredacted = mapWorkOrderRow(upd.rows[0]!, true);

            await appendAudit(tx, {
              aeId,
              siteId: unredacted.site_id ?? ctx.entity.site_id ?? null,
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "work_order.assigned",
              entityTable: "work_orders",
              entityId: unredacted.id,
              documentNumber: unredacted.work_order_number,
              summary: `Assigned work order ${unredacted.work_order_number} to employee ${employeeId}`,
              requestId,
            });

            await saveIdempotencyInTx(
              tx,
              aeId,
              idempotencyKey,
              requestHash,
              unredacted.id,
              { data: { work_order: unredacted } },
              ctx.actor.user_id
            );

            return { work_order: redactWorkOrderRecord(unredacted, includeCostMargin) };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapWorkOrderPgError(err);
      }
    },

    async startWorkOrder({ ctx, requestId, workOrderId, idempotencyKey, requestHash, includeCostMargin }) {
      try {
        return await withTenantAppTransaction(
          runner,
          ctx.entity.accounting_entity_id,
          async (tx) => {
            const aeId = ctx.entity.accounting_entity_id;
            const cached = await lookupIdempotencyInTx(
              tx,
              aeId,
              idempotencyKey,
              requestHash,
              ctx.actor.user_id
            );
            if (cached) {
              const data = cached.body["data"] as { work_order: WorkOrderRecord };
              return { work_order: redactWorkOrderRecord(data.work_order, includeCostMargin) };
            }

            const existingRes = await tx.query<WorkOrderRow>(
              `SELECT * FROM public.work_orders WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
              [aeId, workOrderId]
            );
            const existing = existingRes.rows[0];
            if (!existing) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Work order not found.");
            }
            if (existing.status !== "open") {
              throw conflict(
                `Only 'open' work orders can be started (current status='${existing.status}').`,
                "WORK_ORDER_INVALID_TRANSITION"
              );
            }

            const upd = await tx.query<WorkOrderRow>(
              `UPDATE public.work_orders
               SET status = 'in_progress',
                   started_by_user_id = $3,
                   started_at_utc = now(),
                   updated_by_user_id = $3,
                   updated_at_utc = now()
               WHERE accounting_entity_id = $1 AND id = $2
               RETURNING *`,
              [aeId, workOrderId, ctx.actor.user_id]
            );

            const unredacted = mapWorkOrderRow(upd.rows[0]!, true);

            await appendAudit(tx, {
              aeId,
              siteId: unredacted.site_id ?? ctx.entity.site_id ?? null,
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "work_order.started",
              entityTable: "work_orders",
              entityId: unredacted.id,
              documentNumber: unredacted.work_order_number,
              summary: `Started work order ${unredacted.work_order_number}`,
              requestId,
            });

            await saveIdempotencyInTx(
              tx,
              aeId,
              idempotencyKey,
              requestHash,
              unredacted.id,
              { data: { work_order: unredacted } },
              ctx.actor.user_id
            );

            return { work_order: redactWorkOrderRecord(unredacted, includeCostMargin) };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapWorkOrderPgError(err);
      }
    },

    async completeWorkOrder({
      ctx,
      requestId,
      workOrderId,
      idempotencyKey,
      requestHash,
      actualCostMinor,
      completionNotes,
      includeCostMargin,
    }) {
      try {
        return await withTenantAppTransaction(
          runner,
          ctx.entity.accounting_entity_id,
          async (tx) => {
            const aeId = ctx.entity.accounting_entity_id;
            const cached = await lookupIdempotencyInTx(
              tx,
              aeId,
              idempotencyKey,
              requestHash,
              ctx.actor.user_id
            );
            if (cached) {
              const data = cached.body["data"] as { work_order: WorkOrderRecord };
              return { work_order: redactWorkOrderRecord(data.work_order, includeCostMargin) };
            }

            const existingRes = await tx.query<WorkOrderRow>(
              `SELECT * FROM public.work_orders WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
              [aeId, workOrderId]
            );
            const existing = existingRes.rows[0];
            if (!existing) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Work order not found.");
            }
            if (existing.status === "completed" || existing.status === "cancelled") {
              throw conflict(
                `Work order in status '${existing.status}' is already finalized.`,
                "WORK_ORDER_FINALIZED"
              );
            }

            const actualMinorStr = actualCostMinor === undefined
              ? null
              : assertInt64Range(parseBigIntMinorString(actualCostMinor, "actual_cost_minor")).toString();

            const upd = await tx.query<WorkOrderRow>(
              `UPDATE public.work_orders
               SET status = 'completed',
                   actual_cost_minor = COALESCE($3::bigint, actual_cost_minor),
                   completion_notes = $4,
                   completed_by_user_id = $5,
                   completed_at_utc = now(),
                   updated_by_user_id = $5,
                   updated_at_utc = now()
               WHERE accounting_entity_id = $1 AND id = $2
               RETURNING *`,
              [aeId, workOrderId, actualMinorStr, completionNotes, ctx.actor.user_id]
            );

            const unredacted = mapWorkOrderRow(upd.rows[0]!, true);
            const actualCostAudit = actualCostMinor === undefined
              ? ""
              : `; actual_cost_minor ${existing.actual_cost_minor ?? "NULL"} -> ${unredacted.actual_cost_minor ?? "NULL"}`;

            await appendAudit(tx, {
              aeId,
              siteId: unredacted.site_id ?? ctx.entity.site_id ?? null,
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "work_order.completed",
              entityTable: "work_orders",
              entityId: unredacted.id,
              documentNumber: unredacted.work_order_number,
              summary: `Completed work order ${unredacted.work_order_number}${actualCostAudit}`,
              requestId,
            });

            await saveIdempotencyInTx(
              tx,
              aeId,
              idempotencyKey,
              requestHash,
              unredacted.id,
              { data: { work_order: unredacted } },
              ctx.actor.user_id
            );

            return { work_order: redactWorkOrderRecord(unredacted, includeCostMargin) };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapWorkOrderPgError(err);
      }
    },

    async recordActualCost({
      ctx, requestId, workOrderId, idempotencyKey, requestHash, actualCostMinor, includeCostMargin,
    }) {
      try {
        return await withTenantAppTransaction(runner, ctx.entity.accounting_entity_id, async (tx) => {
          const aeId = ctx.entity.accounting_entity_id;
          const cached = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (cached) {
            const data = cached.body["data"] as { work_order: WorkOrderRecord };
            return { work_order: redactWorkOrderRecord(data.work_order, includeCostMargin) };
          }
          const existingRes = await tx.query<WorkOrderRow>(
            `SELECT * FROM public.work_orders WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, workOrderId]
          );
          const existing = existingRes.rows[0];
          if (!existing) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Work order not found.");
          if (existing.status !== "completed" && existing.status !== "cancelled") {
            throw conflict("Actual cost can only be recorded after finalization.", "WORK_ORDER_NOT_FINALIZED");
          }
          if (existing.actual_cost_minor !== null) {
            throw conflict("Actual cost has already been recorded.", "WORK_ORDER_ACTUAL_COST_ALREADY_RECORDED");
          }
          const actualMinor = assertInt64Range(parseBigIntMinorString(actualCostMinor, "actual_cost_minor")).toString();
          const upd = await tx.query<WorkOrderRow>(
            `UPDATE public.work_orders
             SET actual_cost_minor = $3::bigint,
                 updated_by_user_id = $4,
                 updated_at_utc = now()
             WHERE accounting_entity_id = $1 AND id = $2
               AND status IN ('completed', 'cancelled') AND actual_cost_minor IS NULL
             RETURNING *`,
            [aeId, workOrderId, actualMinor, ctx.actor.user_id]
          );
          if (!upd.rows[0]) {
            throw conflict("Actual cost has already been recorded.", "WORK_ORDER_ACTUAL_COST_ALREADY_RECORDED");
          }
          const unredacted = mapWorkOrderRow(upd.rows[0], true);
          await appendAudit(tx, {
            aeId, siteId: unredacted.site_id ?? ctx.entity.site_id ?? null,
            actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name, actorRole: ctx.actor.role_code,
            action: "work_order.actual_cost_recorded", entityTable: "work_orders", entityId: unredacted.id,
            documentNumber: unredacted.work_order_number,
            summary: `Recorded finalized actual cost for work order ${unredacted.work_order_number}: actual_cost_minor=${actualMinor}`,
            requestId,
          });
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, unredacted.id, {
            data: { work_order: unredacted },
          }, ctx.actor.user_id);
          return { work_order: redactWorkOrderRecord(unredacted, includeCostMargin) };
        }, ctx.actor.user_id);
      } catch (err) {
        mapWorkOrderPgError(err);
      }
    },

    async cancelWorkOrder({
      ctx,
      requestId,
      workOrderId,
      idempotencyKey,
      requestHash,
      cancellationReason,
      actualCostMinor,
      includeCostMargin,
    }) {
      try {
        return await withTenantAppTransaction(
          runner,
          ctx.entity.accounting_entity_id,
          async (tx) => {
            const aeId = ctx.entity.accounting_entity_id;
            const cached = await lookupIdempotencyInTx(
              tx,
              aeId,
              idempotencyKey,
              requestHash,
              ctx.actor.user_id
            );
            if (cached) {
              const data = cached.body["data"] as { work_order: WorkOrderRecord };
              return { work_order: redactWorkOrderRecord(data.work_order, includeCostMargin) };
            }

            const existingRes = await tx.query<WorkOrderRow>(
              `SELECT * FROM public.work_orders WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
              [aeId, workOrderId]
            );
            const existing = existingRes.rows[0];
            if (!existing) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Work order not found.");
            }
            if (existing.status === "completed" || existing.status === "cancelled") {
              throw conflict(
                `Work order in status '${existing.status}' is already finalized.`,
                "WORK_ORDER_FINALIZED"
              );
            }

            const actualMinorStr = actualCostMinor === undefined
              ? null
              : assertInt64Range(parseBigIntMinorString(actualCostMinor, "actual_cost_minor")).toString();
            const upd = await tx.query<WorkOrderRow>(
              `UPDATE public.work_orders
               SET status = 'cancelled',
                   cancellation_reason = $3,
                   cancelled_by_user_id = $4,
                   cancelled_at_utc = now(),
                   updated_by_user_id = $4,
                   updated_at_utc = now(),
                   actual_cost_minor = COALESCE($5::bigint, actual_cost_minor)
               WHERE accounting_entity_id = $1 AND id = $2
               RETURNING *`,
              [aeId, workOrderId, cancellationReason, ctx.actor.user_id, actualMinorStr]
            );

            const unredacted = mapWorkOrderRow(upd.rows[0]!, true);

            await appendAudit(tx, {
              aeId,
              siteId: unredacted.site_id ?? ctx.entity.site_id ?? null,
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "work_order.cancelled",
              entityTable: "work_orders",
              entityId: unredacted.id,
              documentNumber: unredacted.work_order_number,
              summary: `Cancelled work order ${unredacted.work_order_number}: ${cancellationReason}${actualMinorStr === null ? "" : `; actual_cost_minor=${actualMinorStr}`}`,
              requestId,
            });

            await saveIdempotencyInTx(
              tx,
              aeId,
              idempotencyKey,
              requestHash,
              unredacted.id,
              { data: { work_order: unredacted } },
              ctx.actor.user_id
            );

            return { work_order: redactWorkOrderRecord(unredacted, includeCostMargin) };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapWorkOrderPgError(err);
      }
    },
  };
}
