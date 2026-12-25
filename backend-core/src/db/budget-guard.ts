import { getAccountActualSign } from "../contracts/e4-m35-m36-schemas.js";
import { MizanApiError } from "../contracts/error-catalog.js";
import type { SqlExecutor } from "./pg-migrator.js";

/**
 * MIZAN ERP — Universal Concurrency-Safe Budget Guard (M36)
 *
 * Must be invoked inside the SAME PostgreSQL transaction (`tx`) across ALL
 * paths that insert rows into `public.postings`:
 *  1. Manual Journal Entries (`pg-repository.ts`)
 *  2. Journal Reversals (`pg-repository.ts`)
 *  3. Supplier Debit Notes (`pg-repository.ts`)
 *  4. O2C Cycles (`pg-o2c-repository.ts`)
 *  5. P2P & Inventory Cycles (`pg-p2p-helpers.ts`)
 *  6. Batch 3 Treasury, Assets, Depreciation, Expenses & FX (`pg-batch3-shared.ts`)
 *  7. E3 POS Checkout (`pg-e3-repository.ts`)
 *  8. E3 Sales Delivery (`pg-e3-repository.ts`)
 *
 * Locking & Accounting Invariants:
 *  - Locks matching `budget_lines` rows in deterministic `ORDER BY bl.id ASC FOR UPDATE OF bl`
 *    so concurrent transactions on separate connections serialize cleanly.
 *  - Sums historical actuals from `postings JOIN journal_entries` using `base_amount_minor`
 *    normalized by `account_class` / `normal_side` (`+1n` debit-normal, `-1n` credit-normal).
 *  - Rejects with 409 CONFLICT (`conflict_reason: "BUDGET_EXCEEDED"`) when an approved/locked
 *    `block_over_budget` budget line experiences a net consumption increase (`delta > 0n`)
 *    that pushes `actualAfter > budgetedMinor`.
 *  - Reversals / consumption reductions (`delta <= 0n`) are NEVER blocked.
 */

export interface BudgetGuardPostingLine {
  readonly accountId: string;
  readonly baseAmountMinor: bigint;
  readonly costCenterId?: string | null;
}

export interface BudgetAdvisoryWarning {
  readonly budget_id: string;
  readonly budget_code: string;
  readonly budget_name: string;
  readonly budget_line_id: string;
  readonly fiscal_period_id: string;
  readonly account_id: string;
  readonly cost_center_id: string | null;
  readonly budgeted_minor: string;
  readonly actual_before_minor: string;
  readonly posting_delta_minor: string;
  readonly actual_after_minor: string;
  readonly enforcement_mode: "advisory";
}

export async function enforceBudgetGuardInTx(
  tx: SqlExecutor,
  params: {
    readonly aeId: string;
    readonly fiscalPeriodId: string;
    readonly lines: readonly BudgetGuardPostingLine[];
  }
): Promise<readonly BudgetAdvisoryWarning[]> {
  if (params.lines.length === 0) {
    return [];
  }

  const accountIds = Array.from(new Set(params.lines.map((l) => l.accountId))).sort();
  if (accountIds.length === 0) {
    return [];
  }

  // Lock matching budget headers first (including draft) so a concurrent approve cannot
  // race a posting past the guard. READ COMMITTED rechecks the updated row after lock wait.
  await tx.query<{ id: string }>(
    `SELECT b.id
     FROM public.budgets b
     WHERE b.accounting_entity_id = $1
       AND b.status IN ('draft', 'approved', 'locked')
       AND EXISTS (
         SELECT 1
         FROM public.budget_lines candidate
         WHERE candidate.accounting_entity_id = b.accounting_entity_id
           AND candidate.budget_id = b.id
           AND candidate.fiscal_period_id = $2
           AND candidate.account_id = ANY($3::uuid[])
       )
     ORDER BY b.id ASC
     FOR UPDATE OF b`,
    [params.aeId, params.fiscalPeriodId, accountIds]
  );

  // Re-read only budgets now approved/locked, then lock their matching lines in a
  // stable global order. All callers and budget transitions use header -> lines.
  const lockedLinesRes = await tx.query<{
    id: string;
    budget_id: string;
    budget_code: string;
    budget_name: string;
    enforcement_mode: "advisory" | "block_over_budget";
    fiscal_period_id: string;
    account_id: string;
    cost_center_id: string | null;
    budgeted_minor: string;
    account_class: string;
    normal_side: string;
  }>(
    `SELECT bl.id, bl.budget_id, b.code AS budget_code, b.name AS budget_name,
            b.enforcement_mode, bl.fiscal_period_id, bl.account_id, bl.cost_center_id,
            bl.budgeted_minor::text, la.account_class, la.normal_side
     FROM public.budget_lines bl
     JOIN public.budgets b
       ON b.accounting_entity_id = bl.accounting_entity_id
      AND b.id = bl.budget_id
     JOIN public.ledger_accounts la
       ON la.accounting_entity_id = bl.accounting_entity_id
      AND la.id = bl.account_id
     WHERE bl.accounting_entity_id = $1
       AND bl.fiscal_period_id = $2
       AND bl.account_id = ANY($3::uuid[])
       AND b.status IN ('approved', 'locked')
     ORDER BY bl.id ASC
     FOR UPDATE OF bl`,
    [params.aeId, params.fiscalPeriodId, accountIds]
  );

  if (lockedLinesRes.rows.length === 0) {
    return [];
  }

  const warnings: BudgetAdvisoryWarning[] = [];

  for (const bl of lockedLinesRes.rows) {
    const sign = getAccountActualSign(bl.account_class, bl.normal_side);
    let postingDelta = 0n;
    let matchedAnyLine = false;

    for (const line of params.lines) {
      if (line.accountId !== bl.account_id) continue;
      if (bl.cost_center_id !== null && (line.costCenterId ?? null) !== bl.cost_center_id) continue;
      matchedAnyLine = true;
      postingDelta += sign * line.baseAmountMinor;
    }

    if (!matchedAnyLine || postingDelta <= 0n) {
      continue;
    }

    const actualRes = await tx.query<{ sum_base: string }>(
      bl.cost_center_id === null
        ? `SELECT COALESCE(SUM(p.base_amount_minor), 0)::text AS sum_base
           FROM public.postings p
           JOIN public.journal_entries je
             ON je.accounting_entity_id = p.accounting_entity_id
            AND je.id = p.journal_entry_id
           WHERE p.accounting_entity_id = $1
             AND je.fiscal_period_id = $2
             AND p.account_id = $3`
        : `SELECT COALESCE(SUM(p.base_amount_minor), 0)::text AS sum_base
           FROM public.postings p
           JOIN public.journal_entries je
             ON je.accounting_entity_id = p.accounting_entity_id
            AND je.id = p.journal_entry_id
           WHERE p.accounting_entity_id = $1
             AND je.fiscal_period_id = $2
             AND p.account_id = $3
             AND p.cost_center_id = $4`,
      bl.cost_center_id === null
        ? [params.aeId, params.fiscalPeriodId, bl.account_id]
        : [params.aeId, params.fiscalPeriodId, bl.account_id, bl.cost_center_id]
    );

    const rawSumBase = BigInt(actualRes.rows[0]?.sum_base ?? "0");
    const actualBefore = sign * rawSumBase;
    const actualAfter = actualBefore + postingDelta;
    const budgetedMinor = BigInt(bl.budgeted_minor);

    if (actualAfter > budgetedMinor) {
      if (bl.enforcement_mode === "block_over_budget") {
        throw new MizanApiError(
          "CONFLICT",
          `Budget '${bl.budget_code}' exceeded on account ${bl.account_id}: budgeted=${budgetedMinor.toString()}, actual_before=${actualBefore.toString()}, delta=${postingDelta.toString()}, projected=${actualAfter.toString()}.`,
          {
            conflict_reason: "BUDGET_EXCEEDED",
            budget_id: bl.budget_id,
            budget_code: bl.budget_code,
            budget_line_id: bl.id,
            fiscal_period_id: bl.fiscal_period_id,
            account_id: bl.account_id,
            cost_center_id: bl.cost_center_id,
            budgeted_minor: budgetedMinor.toString(),
            actual_before_minor: actualBefore.toString(),
            posting_delta_minor: postingDelta.toString(),
            projected_actual_minor: actualAfter.toString(),
          }
        );
      }

      warnings.push({
        budget_id: bl.budget_id,
        budget_code: bl.budget_code,
        budget_name: bl.budget_name,
        budget_line_id: bl.id,
        fiscal_period_id: bl.fiscal_period_id,
        account_id: bl.account_id,
        cost_center_id: bl.cost_center_id,
        budgeted_minor: budgetedMinor.toString(),
        actual_before_minor: actualBefore.toString(),
        posting_delta_minor: postingDelta.toString(),
        actual_after_minor: actualAfter.toString(),
        enforcement_mode: "advisory",
      });
    }
  }

  return warnings;
}
