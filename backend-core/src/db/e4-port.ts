import { randomUUID } from "node:crypto";
import type { CreateBookingPayload, CreateBookingResourcePayload, UpdateBookingPayload, UpdateBookingResourcePayload, BookingCancelPayload, CreateBookingDraftInvoicePayload } from "../contracts/m44-bookings-schemas.js";
import {
  computeBudgetVarianceMetrics,
  getAccountActualSign,
  type CostCenterStatusActionPayload,
  type CreateBudgetPayload,
  type CreateCostCenterPayload,
  type CreateDimensionPayload,
  type BudgetTransitionPayload,
  type UpdateBudgetPayload,
  type UpdateCostCenterPayload,
  type UpdateDimensionPayload,
} from "../contracts/e4-m35-m36-schemas.js";
import { assertIdempotencyHashMatches, REQUEST_HASH_VERSION } from "../contracts/canonical-hash.js";
import { MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";
import type { TrustedRequestContext } from "../security/trusted-context.js";
import {
  assertIdempotencyActorMatches,
  extractActorPrincipalIdFromBody,
  type BackendCoreRepository,
  type CommandExecutionResult,
} from "./persistence-port.js";

/**
 * MIZAN ERP — Wave E4 Slice 1 Persistence Port (M35 Cost Centers & Dimensions + M36 Budgets)
 */

export interface MizanE4PersistencePort {
  listBookingResources?(params: { readonly ctx: TrustedRequestContext; readonly includeInactive?: boolean }): Promise<readonly Record<string, unknown>[]>;
  createBookingResource?(params: { readonly ctx: TrustedRequestContext; readonly commandId: string; readonly idempotencyKey: string; readonly requestHash: string; readonly payload: CreateBookingResourcePayload; readonly nowUtcIso: string; readonly meta: ResponseMeta }): Promise<CommandExecutionResult>;
  updateBookingResource?(params: { readonly ctx: TrustedRequestContext; readonly resourceId: string; readonly expectedVersion: number; readonly commandId: string; readonly idempotencyKey: string; readonly requestHash: string; readonly payload: UpdateBookingResourcePayload; readonly nowUtcIso: string; readonly meta: ResponseMeta }): Promise<CommandExecutionResult>;
  deactivateBookingResource?(params: { readonly ctx: TrustedRequestContext; readonly resourceId: string; readonly expectedVersion: number; readonly commandId: string; readonly idempotencyKey: string; readonly requestHash: string; readonly meta: ResponseMeta }): Promise<CommandExecutionResult>;
  listBookings?(params: { readonly ctx: TrustedRequestContext; readonly fromUtc?: string; readonly toUtc?: string }): Promise<readonly Record<string, unknown>[]>;
  createBooking?(params: { readonly ctx: TrustedRequestContext; readonly commandId: string; readonly idempotencyKey: string; readonly requestHash: string; readonly payload: CreateBookingPayload; readonly nowUtcIso: string; readonly meta: ResponseMeta }): Promise<CommandExecutionResult>;
  updateBooking?(params: { readonly ctx: TrustedRequestContext; readonly bookingId: string; readonly commandId: string; readonly idempotencyKey: string; readonly requestHash: string; readonly expectedVersion: number; readonly payload: UpdateBookingPayload; readonly nowUtcIso: string; readonly meta: ResponseMeta }): Promise<CommandExecutionResult>;
  createBookingDraftInvoice?(params: { readonly ctx: TrustedRequestContext; readonly bookingId: string; readonly commandId: string; readonly idempotencyKey: string; readonly requestHash: string; readonly payload: CreateBookingDraftInvoicePayload; readonly nowUtcIso: string; readonly meta: ResponseMeta }): Promise<CommandExecutionResult>;
  transitionBooking?(params: { readonly ctx: TrustedRequestContext; readonly bookingId: string; readonly action: "check_in" | "check_out" | "cancel"; readonly commandId: string; readonly idempotencyKey: string; readonly requestHash: string; readonly expectedVersion: number; readonly payload: BookingCancelPayload; readonly nowUtcIso: string; readonly meta: ResponseMeta }): Promise<CommandExecutionResult>;

  listDimensions(params: {
    readonly ctx: TrustedRequestContext;
    readonly includeInactive?: boolean;
  }): Promise<readonly Record<string, unknown>[]>;

  createDimension(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: CreateDimensionPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  updateDimension(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly dimensionId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly expectedVersion?: number;
    readonly payload: UpdateDimensionPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  listCostCenters(params: {
    readonly ctx: TrustedRequestContext;
    readonly includeInactive?: boolean;
  }): Promise<readonly Record<string, unknown>[]>;

  getCostCenterSummary(params: {
    readonly ctx: TrustedRequestContext;
    readonly fiscalPeriodId?: string;
  }): Promise<Record<string, unknown>>;

  createCostCenter(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: CreateCostCenterPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  updateCostCenter(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly costCenterId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly expectedVersion?: number;
    readonly payload: UpdateCostCenterPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  deactivateCostCenter(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly costCenterId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: CostCenterStatusActionPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  activateCostCenter(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly costCenterId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: CostCenterStatusActionPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  listBudgets(params: {
    readonly ctx: TrustedRequestContext;
  }): Promise<readonly Record<string, unknown>[]>;

  getBudget(params: {
    readonly ctx: TrustedRequestContext;
    readonly budgetId: string;
  }): Promise<Record<string, unknown> | null>;

  getBudgetVariance(params: {
    readonly ctx: TrustedRequestContext;
    readonly budgetId: string;
  }): Promise<Record<string, unknown> | null>;

  createBudget(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: CreateBudgetPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  updateBudget(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly budgetId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly expectedVersion?: number;
    readonly payload: UpdateBudgetPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  approveBudget(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly budgetId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: BudgetTransitionPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  lockBudget(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly budgetId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: BudgetTransitionPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;
}

interface InMemoryDimension {
  id: string;
  accounting_entity_id: string;
  code: string;
  name: string;
  description: string;
  is_active: boolean;
  version: number;
  created_at_utc: string;
  updated_at_utc: string;
}

interface InMemoryCostCenter {
  id: string;
  accounting_entity_id: string;
  code: string;
  name: string;
  parent_id: string | null;
  dimension_id: string | null;
  description: string;
  is_active: boolean;
  version: number;
  created_at_utc: string;
  updated_at_utc: string;
}

interface InMemoryBudgetLine {
  id: string;
  line_no: number;
  fiscal_period_id: string;
  account_id: string;
  cost_center_id: string | null;
  currency_code: string;
  budgeted_minor: string;
  notes: string;
}

interface InMemoryBudget {
  id: string;
  accounting_entity_id: string;
  code: string;
  name: string;
  fiscal_year_label: string;
  currency_code: string;
  version_no: number;
  status: "draft" | "approved" | "locked";
  enforcement_mode: "advisory" | "block_over_budget";
  notes: string;
  version: number;
  created_by_user_id: string;
  created_by_name: string;
  created_at_utc: string;
  updated_at_utc: string;
  approved_by_user_id: string | null;
  approved_by_name: string | null;
  approved_at_utc: string | null;
  locked_by_user_id: string | null;
  locked_by_name: string | null;
  locked_at_utc: string | null;
  lines: InMemoryBudgetLine[];
}

export function createInMemoryE4PersistencePort(repo: BackendCoreRepository): MizanE4PersistencePort {
  const dimensions = new Map<string, InMemoryDimension>();
  const costCenters = new Map<string, InMemoryCostCenter>();
  const budgets = new Map<string, InMemoryBudget>();

  function replayOrNull(
    aeId: string,
    idempotencyKey: string,
    requestHash: string,
    userId: string
  ): CommandExecutionResult | null {
    const existing = repo.idempotencyRecords.get(`${aeId}|${idempotencyKey}`);
    if (!existing) return null;
    assertIdempotencyActorMatches(
      existing.actorPrincipalId ?? extractActorPrincipalIdFromBody(existing.responseBody),
      userId
    );
    assertIdempotencyHashMatches({
      storedHash: existing.requestHash,
      incomingHash: requestHash,
      requestHashVersion: existing.requestHashVersion,
    });
    return { statusCode: 200, body: { ...existing.responseBody } };
  }

  function storeIdem(
    aeId: string,
    idempotencyKey: string,
    requestHash: string,
    resourceId: string,
    userId: string,
    body: Record<string, unknown>
  ): void {
    repo.idempotencyRecords.set(`${aeId}|${idempotencyKey}`, {
      accountingEntityId: aeId,
      key: idempotencyKey,
      requestHash,
      requestHashVersion: REQUEST_HASH_VERSION,
      resourceId,
      actorPrincipalId: userId,
      responseBody: body,
    });
  }

  return {
    async listDimensions({ ctx, includeInactive }) {
      const aeId = ctx.entity.accounting_entity_id;
      return Array.from(dimensions.values())
        .filter((d) => d.accounting_entity_id === aeId && (includeInactive || d.is_active))
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((d) => ({ ...d }));
    },

    async createDimension({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const replay = replayOrNull(aeId, idempotencyKey, requestHash, ctx.actor.user_id);
      if (replay) return replay;

      for (const d of dimensions.values()) {
        if (d.accounting_entity_id === aeId && d.code === payload.code) {
          throw new MizanApiError("CONFLICT", `Dimension code '${payload.code}' already exists.`, {
            conflict_reason: "UNIQUE_VIOLATION",
          });
        }
      }

      const id = randomUUID();
      const rec: InMemoryDimension = {
        id,
        accounting_entity_id: aeId,
        code: payload.code,
        name: payload.name,
        description: payload.description ?? "",
        is_active: true,
        version: 1,
        created_at_utc: nowUtcIso,
        updated_at_utc: nowUtcIso,
      };
      dimensions.set(id, rec);
      const body = {
        ok: true,
        command_id: commandId,
        resource_id: id,
        result_version: 1,
        operation_state: "CLOUD_POSTED",
        data: { ...rec },
        meta,
      };
      storeIdem(aeId, idempotencyKey, requestHash, id, ctx.actor.user_id, body);
      return { statusCode: 201, body };
    },

    async updateDimension({ ctx, commandId, dimensionId, idempotencyKey, requestHash, expectedVersion, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const replay = replayOrNull(aeId, idempotencyKey, requestHash, ctx.actor.user_id);
      if (replay) return replay;

      const rec = dimensions.get(dimensionId);
      if (!rec || rec.accounting_entity_id !== aeId) {
        throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Analytical dimension not found.");
      }
      if (expectedVersion !== undefined && rec.version !== expectedVersion) {
        throw new MizanApiError("STALE_VERSION", "Analytical dimension version mismatch.", {}, rec.version);
      }
      if (payload.name !== undefined) rec.name = payload.name;
      if (payload.description !== undefined) rec.description = payload.description;
      if (payload.is_active !== undefined) rec.is_active = payload.is_active;
      rec.version += 1;
      rec.updated_at_utc = nowUtcIso;

      const body = {
        ok: true,
        command_id: commandId,
        resource_id: rec.id,
        result_version: rec.version,
        operation_state: "CLOUD_POSTED",
        data: { ...rec },
        meta,
      };
      storeIdem(aeId, idempotencyKey, requestHash, rec.id, ctx.actor.user_id, body);
      return { statusCode: 200, body };
    },

    async listCostCenters({ ctx, includeInactive }) {
      const aeId = ctx.entity.accounting_entity_id;
      return Array.from(costCenters.values())
        .filter((cc) => cc.accounting_entity_id === aeId && (includeInactive || cc.is_active))
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((cc) => {
          const dim = cc.dimension_id ? dimensions.get(cc.dimension_id) : undefined;
          return {
            ...cc,
            dimension_code: dim?.code ?? null,
            dimension_name: dim?.name ?? null,
          };
        });
    },

    async getCostCenterSummary({ ctx, fiscalPeriodId }) {
      const aeId = ctx.entity.accounting_entity_id;
      const baseCurr = repo.baseCurrencyCodeByEntity.get(aeId);
      const agg = new Map<string, { debit: bigint; credit: bigint; net: bigint; count: number }>();

      for (const je of repo.journalEntries.values()) {
        if (je.accountingEntityId !== aeId) continue;
        if (fiscalPeriodId && je.fiscalPeriodId !== fiscalPeriodId) continue;
        for (const l of je.lines) {
          const ccId = (l as { readonly costCenterId?: string | null }).costCenterId;
          if (!ccId) continue;
          const cur = agg.get(ccId) ?? { debit: 0n, credit: 0n, net: 0n, count: 0 };
          if (l.baseAmountMinor > 0n) cur.debit += l.baseAmountMinor;
          else cur.credit += -l.baseAmountMinor;
          cur.net += l.baseAmountMinor;
          cur.count += 1;
          agg.set(ccId, cur);
        }
      }

      const items = Array.from(costCenters.values())
        .filter((cc) => cc.accounting_entity_id === aeId)
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((cc) => {
          const cur = agg.get(cc.id) ?? { debit: 0n, credit: 0n, net: 0n, count: 0 };
          return {
            cost_center_id: cc.id,
            code: cc.code,
            name: cc.name,
            parent_id: cc.parent_id,
            dimension_id: cc.dimension_id,
            is_active: cc.is_active,
            debit_base_minor: cur.debit.toString(),
            credit_base_minor: cur.credit.toString(),
            net_base_minor: cur.net.toString(),
            posting_count: cur.count,
          };
        });

      return {
        accounting_entity_id: aeId,
        currency_code: baseCurr?.code ?? "SAR",
        fiscal_period_id: fiscalPeriodId ?? null,
        items,
      };
    },

    async createCostCenter({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const replay = replayOrNull(aeId, idempotencyKey, requestHash, ctx.actor.user_id);
      if (replay) return replay;

      for (const cc of costCenters.values()) {
        if (cc.accounting_entity_id === aeId && cc.code === payload.code) {
          throw new MizanApiError("CONFLICT", `Cost center code '${payload.code}' already exists.`, {
            conflict_reason: "UNIQUE_VIOLATION",
          });
        }
      }
      if (payload.parent_id) {
        const parent = costCenters.get(payload.parent_id);
        if (!parent || parent.accounting_entity_id !== aeId) {
          throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Parent cost center not found.");
        }
      }
      if (payload.dimension_id) {
        const dim = dimensions.get(payload.dimension_id);
        if (!dim || dim.accounting_entity_id !== aeId) {
          throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Analytical dimension not found.");
        }
      }

      const id = randomUUID();
      const rec: InMemoryCostCenter = {
        id,
        accounting_entity_id: aeId,
        code: payload.code,
        name: payload.name,
        parent_id: payload.parent_id ?? null,
        dimension_id: payload.dimension_id ?? null,
        description: payload.description ?? "",
        is_active: true,
        version: 1,
        created_at_utc: nowUtcIso,
        updated_at_utc: nowUtcIso,
      };
      costCenters.set(id, rec);

      const body = {
        ok: true,
        command_id: commandId,
        resource_id: id,
        result_version: 1,
        operation_state: "CLOUD_POSTED",
        data: { ...rec },
        meta,
      };
      storeIdem(aeId, idempotencyKey, requestHash, id, ctx.actor.user_id, body);
      return { statusCode: 201, body };
    },

    async updateCostCenter({ ctx, commandId, costCenterId, idempotencyKey, requestHash, expectedVersion, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const replay = replayOrNull(aeId, idempotencyKey, requestHash, ctx.actor.user_id);
      if (replay) return replay;

      const rec = costCenters.get(costCenterId);
      if (!rec || rec.accounting_entity_id !== aeId) {
        throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Cost center not found.");
      }
      if (expectedVersion !== undefined && rec.version !== expectedVersion) {
        throw new MizanApiError("STALE_VERSION", "Cost center version mismatch.", {}, rec.version);
      }

      if (payload.parent_id !== undefined) {
        if (payload.parent_id === costCenterId) {
          throw new MizanApiError("CONFLICT", "Cost center cannot be its own parent.", {
            conflict_reason: "COST_CENTER_CYCLE_DETECTED",
          });
        }
        if (payload.parent_id !== null) {
          let cursor: string | null = payload.parent_id;
          const seen = new Set<string>();
          while (cursor) {
            if (cursor === costCenterId) {
              throw new MizanApiError("CONFLICT", "Cost center hierarchy cycle detected.", {
                conflict_reason: "COST_CENTER_CYCLE_DETECTED",
              });
            }
            if (seen.has(cursor)) break;
            seen.add(cursor);
            const node = costCenters.get(cursor);
            if (!node || node.accounting_entity_id !== aeId) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Parent cost center not found.");
            }
            cursor = node.parent_id;
          }
        }
        rec.parent_id = payload.parent_id;
      }

      if (payload.dimension_id !== undefined) {
        if (payload.dimension_id !== null) {
          const dim = dimensions.get(payload.dimension_id);
          if (!dim || dim.accounting_entity_id !== aeId) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Analytical dimension not found.");
          }
        }
        rec.dimension_id = payload.dimension_id;
      }
      if (payload.name !== undefined) rec.name = payload.name;
      if (payload.description !== undefined) rec.description = payload.description;
      if (payload.is_active !== undefined) rec.is_active = payload.is_active;
      rec.version += 1;
      rec.updated_at_utc = nowUtcIso;

      const body = {
        ok: true,
        command_id: commandId,
        resource_id: rec.id,
        result_version: rec.version,
        operation_state: "CLOUD_POSTED",
        data: { ...rec },
        meta,
      };
      storeIdem(aeId, idempotencyKey, requestHash, rec.id, ctx.actor.user_id, body);
      return { statusCode: 200, body };
    },

    async deactivateCostCenter({ ctx, commandId, costCenterId, idempotencyKey, requestHash, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const replay = replayOrNull(aeId, idempotencyKey, requestHash, ctx.actor.user_id);
      if (replay) return replay;

      const rec = costCenters.get(costCenterId);
      if (!rec || rec.accounting_entity_id !== aeId) {
        throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Cost center not found.");
      }
      rec.is_active = false;
      rec.version += 1;
      rec.updated_at_utc = nowUtcIso;

      const body = {
        ok: true,
        command_id: commandId,
        resource_id: rec.id,
        result_version: rec.version,
        operation_state: "CLOUD_POSTED",
        data: { ...rec },
        meta,
      };
      storeIdem(aeId, idempotencyKey, requestHash, rec.id, ctx.actor.user_id, body);
      return { statusCode: 200, body };
    },

    async activateCostCenter({ ctx, commandId, costCenterId, idempotencyKey, requestHash, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const replay = replayOrNull(aeId, idempotencyKey, requestHash, ctx.actor.user_id);
      if (replay) return replay;

      const rec = costCenters.get(costCenterId);
      if (!rec || rec.accounting_entity_id !== aeId) {
        throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Cost center not found.");
      }
      rec.is_active = true;
      rec.version += 1;
      rec.updated_at_utc = nowUtcIso;

      const body = {
        ok: true,
        command_id: commandId,
        resource_id: rec.id,
        result_version: rec.version,
        operation_state: "CLOUD_POSTED",
        data: { ...rec },
        meta,
      };
      storeIdem(aeId, idempotencyKey, requestHash, rec.id, ctx.actor.user_id, body);
      return { statusCode: 200, body };
    },

    async listBudgets({ ctx }) {
      const aeId = ctx.entity.accounting_entity_id;
      return Array.from(budgets.values())
        .filter((b) => b.accounting_entity_id === aeId)
        .sort((a, b) => a.code.localeCompare(b.code) || a.version_no - b.version_no)
        .map((b) => ({
          ...b,
          line_count: b.lines.length,
          total_budgeted_minor: b.lines.reduce((acc, l) => acc + BigInt(l.budgeted_minor), 0n).toString(),
        }));
    },

    async getBudget({ ctx, budgetId }) {
      const aeId = ctx.entity.accounting_entity_id;
      const b = budgets.get(budgetId);
      if (!b || b.accounting_entity_id !== aeId) return null;
      return { ...b, lines: b.lines.map((l) => ({ ...l })) };
    },

    async getBudgetVariance({ ctx, budgetId }) {
      const aeId = ctx.entity.accounting_entity_id;
      const b = budgets.get(budgetId);
      if (!b || b.accounting_entity_id !== aeId) return null;

      let totalBudgeted = 0n;
      let totalActual = 0n;

      const lines = b.lines.map((bl) => {
        const sign = getAccountActualSign("expense", "debit");
        let sumBase = 0n;
        for (const je of repo.journalEntries.values()) {
          if (je.accountingEntityId !== aeId || je.fiscalPeriodId !== bl.fiscal_period_id) continue;
          for (const pl of je.lines) {
            if (pl.accountId !== bl.account_id) continue;
            const ccId = (pl as { readonly costCenterId?: string | null }).costCenterId ?? null;
            if (bl.cost_center_id !== null && ccId !== bl.cost_center_id) continue;
            sumBase += pl.baseAmountMinor;
          }
        }
        const budgetedMinor = BigInt(bl.budgeted_minor);
        const actualMinor = sign * sumBase;
        totalBudgeted += budgetedMinor;
        totalActual += actualMinor;
        const metrics = computeBudgetVarianceMetrics({ budgetedMinor, actualAmountMinor: actualMinor });
        return {
          id: bl.id,
          line_no: bl.line_no,
          fiscal_period_id: bl.fiscal_period_id,
          fiscal_period_code: bl.fiscal_period_id,
          account_id: bl.account_id,
          account_code: bl.account_id,
          account_name: bl.account_id,
          account_class: "expense",
          normal_side: "debit",
          cost_center_id: bl.cost_center_id,
          cost_center_code: bl.cost_center_id ? costCenters.get(bl.cost_center_id)?.code ?? null : null,
          cost_center_name: bl.cost_center_id ? costCenters.get(bl.cost_center_id)?.name ?? null : null,
          ...metrics,
        };
      });

      return {
        budget: {
          id: b.id,
          code: b.code,
          name: b.name,
          fiscal_year_label: b.fiscal_year_label,
          currency_code: b.currency_code,
          version_no: b.version_no,
          status: b.status,
          enforcement_mode: b.enforcement_mode,
        },
        totals: computeBudgetVarianceMetrics({ budgetedMinor: totalBudgeted, actualAmountMinor: totalActual }),
        lines,
      };
    },

    async createBudget({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const replay = replayOrNull(aeId, idempotencyKey, requestHash, ctx.actor.user_id);
      if (replay) return replay;

      const baseCurr = repo.baseCurrencyCodeByEntity.get(aeId);
      if (!baseCurr || baseCurr.code !== payload.currency_code) {
        throw new MizanApiError("VALIDATION_FAILED", "Budget currency_code must match entity base currency.");
      }

      const seenScopes = new Set<string>();
      const lines: InMemoryBudgetLine[] = payload.lines.map((l, idx) => {
        const period = repo.periods.get(l.fiscal_period_id);
        if (!period || period.accountingEntityId !== aeId) {
          throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Fiscal period not found.");
        }
        const acc = repo.accounts.get(l.account_id);
        if (!acc || acc.accountingEntityId !== aeId || !acc.isPostable) {
          throw new MizanApiError("VALIDATION_FAILED", "Budget account must exist in entity and be postable.");
        }
        if (l.cost_center_id) {
          const cc = costCenters.get(l.cost_center_id);
          if (!cc || cc.accounting_entity_id !== aeId) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Cost center not found.");
          }
        }
        const scopeKey = `${l.fiscal_period_id}|${l.account_id}|${l.cost_center_id ?? "ALL"}`;
        if (seenScopes.has(scopeKey)) {
          throw new MizanApiError("VALIDATION_FAILED", "Duplicate budget line scope (period, account, cost center).");
        }
        seenScopes.add(scopeKey);
        return {
          id: randomUUID(),
          line_no: idx + 1,
          fiscal_period_id: l.fiscal_period_id,
          account_id: l.account_id,
          cost_center_id: l.cost_center_id ?? null,
          currency_code: payload.currency_code,
          budgeted_minor: l.budgeted_minor,
          notes: l.notes ?? "",
        };
      });

      const id = randomUUID();
      const rec: InMemoryBudget = {
        id,
        accounting_entity_id: aeId,
        code: payload.code,
        name: payload.name,
        fiscal_year_label: payload.fiscal_year_label ?? "",
        currency_code: payload.currency_code,
        version_no: payload.version_no ?? 1,
        status: "draft",
        enforcement_mode: payload.enforcement_mode,
        notes: payload.notes ?? "",
        version: 1,
        created_by_user_id: ctx.actor.user_id,
        created_by_name: ctx.actor.display_name,
        created_at_utc: nowUtcIso,
        updated_at_utc: nowUtcIso,
        approved_by_user_id: null,
        approved_by_name: null,
        approved_at_utc: null,
        locked_by_user_id: null,
        locked_by_name: null,
        locked_at_utc: null,
        lines,
      };
      budgets.set(id, rec);

      const body = {
        ok: true,
        command_id: commandId,
        resource_id: id,
        result_version: 1,
        operation_state: "CLOUD_POSTED",
        data: { ...rec },
        meta,
      };
      storeIdem(aeId, idempotencyKey, requestHash, id, ctx.actor.user_id, body);
      return { statusCode: 201, body };
    },

    async updateBudget({ ctx, commandId, budgetId, idempotencyKey, requestHash, expectedVersion, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const replay = replayOrNull(aeId, idempotencyKey, requestHash, ctx.actor.user_id);
      if (replay) return replay;

      const rec = budgets.get(budgetId);
      if (!rec || rec.accounting_entity_id !== aeId) {
        throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Budget not found.");
      }
      if (rec.status !== "draft") {
        throw new MizanApiError("CONFLICT", "Cannot modify budget lines or settings after approval.", {
          conflict_reason: "BUDGET_IMMUTABLE_AFTER_APPROVAL",
        });
      }
      if (expectedVersion !== undefined && rec.version !== expectedVersion) {
        throw new MizanApiError("STALE_VERSION", "Budget version mismatch.", {}, rec.version);
      }
      if (payload.name !== undefined) rec.name = payload.name;
      if (payload.fiscal_year_label !== undefined) rec.fiscal_year_label = payload.fiscal_year_label;
      if (payload.enforcement_mode !== undefined) rec.enforcement_mode = payload.enforcement_mode;
      if (payload.notes !== undefined) rec.notes = payload.notes;
      if (payload.lines !== undefined) {
        rec.lines = payload.lines.map((l, idx) => ({
          id: randomUUID(),
          line_no: idx + 1,
          fiscal_period_id: l.fiscal_period_id,
          account_id: l.account_id,
          cost_center_id: l.cost_center_id ?? null,
          currency_code: rec.currency_code,
          budgeted_minor: l.budgeted_minor,
          notes: l.notes ?? "",
        }));
      }
      rec.version += 1;
      rec.updated_at_utc = nowUtcIso;

      const body = {
        ok: true,
        command_id: commandId,
        resource_id: rec.id,
        result_version: rec.version,
        operation_state: "CLOUD_POSTED",
        data: { ...rec },
        meta,
      };
      storeIdem(aeId, idempotencyKey, requestHash, rec.id, ctx.actor.user_id, body);
      return { statusCode: 200, body };
    },

    async approveBudget({ ctx, commandId, budgetId, idempotencyKey, requestHash, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const replay = replayOrNull(aeId, idempotencyKey, requestHash, ctx.actor.user_id);
      if (replay) return replay;

      const rec = budgets.get(budgetId);
      if (!rec || rec.accounting_entity_id !== aeId) {
        throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Budget not found.");
      }
      if (rec.status !== "draft") {
        throw new MizanApiError("CONFLICT", `Budget cannot be approved from status '${rec.status}'.`, {
          conflict_reason: rec.status === "locked" ? "BUDGET_LOCKED" : "BUDGET_ALREADY_APPROVED",
        });
      }
      rec.status = "approved";
      rec.approved_by_user_id = ctx.actor.user_id;
      rec.approved_by_name = ctx.actor.display_name;
      rec.approved_at_utc = nowUtcIso;
      rec.updated_at_utc = nowUtcIso;
      rec.version += 1;

      const body = {
        ok: true,
        command_id: commandId,
        resource_id: rec.id,
        result_version: rec.version,
        operation_state: "CLOUD_POSTED",
        data: { ...rec },
        meta,
      };
      storeIdem(aeId, idempotencyKey, requestHash, rec.id, ctx.actor.user_id, body);
      return { statusCode: 200, body };
    },

    async lockBudget({ ctx, commandId, budgetId, idempotencyKey, requestHash, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const replay = replayOrNull(aeId, idempotencyKey, requestHash, ctx.actor.user_id);
      if (replay) return replay;

      const rec = budgets.get(budgetId);
      if (!rec || rec.accounting_entity_id !== aeId) {
        throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Budget not found.");
      }
      if (rec.status !== "approved") {
        throw new MizanApiError("CONFLICT", `Budget must be approved before locking (current='${rec.status}').`, {
          conflict_reason: rec.status === "locked" ? "BUDGET_ALREADY_LOCKED" : "BUDGET_MUST_BE_APPROVED_BEFORE_LOCK",
        });
      }
      rec.status = "locked";
      rec.locked_by_user_id = ctx.actor.user_id;
      rec.locked_by_name = ctx.actor.display_name;
      rec.locked_at_utc = nowUtcIso;
      rec.updated_at_utc = nowUtcIso;
      rec.version += 1;

      const body = {
        ok: true,
        command_id: commandId,
        resource_id: rec.id,
        result_version: rec.version,
        operation_state: "CLOUD_POSTED",
        data: { ...rec },
        meta,
      };
      storeIdem(aeId, idempotencyKey, requestHash, rec.id, ctx.actor.user_id, body);
      return { statusCode: 200, body };
    },
  };
}
