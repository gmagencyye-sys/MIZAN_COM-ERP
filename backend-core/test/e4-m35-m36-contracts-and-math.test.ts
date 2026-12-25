import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import {
  computeBudgetVarianceMetrics,
  CreateBudgetPayloadSchema,
  CreateCostCenterPayloadSchema,
  getAccountActualSign,
} from "../src/contracts/e4-m35-m36-schemas.js";
import { computeCanonicalRequestHash } from "../src/contracts/canonical-hash.js";
import { createInMemoryCoreRepository, createInMemoryPersistencePort } from "../src/db/persistence-port.js";
import { createMizanBackendApp } from "../src/http/app.js";
import type { RoleCode } from "../src/security/permissions.js";
import type { MembershipStore, TokenVerifier } from "../src/security/trusted-context.js";

const AE_A = "11111111-1111-4111-8111-111111111111";
const PERIOD_A = "22222222-2222-4222-8222-222222222222";
const EXP_ACC_A = "33333333-3333-4333-8333-333333333333";
const CASH_ACC_A = "44444444-4444-4444-8444-444444444444";

function makeSignedRequest(params: {
  method: "POST" | "PATCH";
  path: string;
  aeId: string;
  token: string;
  payload: unknown;
  idemKey?: string;
}) {
  const { requestHash } = computeCanonicalRequestHash({
    method: params.method,
    path: params.path,
    accountingEntityId: params.aeId,
    payload: params.payload,
  });
  return {
    method: params.method,
    headers: {
      Authorization: `Bearer ${params.token}`,
      "Content-Type": "application/json",
      "Idempotency-Key": params.idemKey ?? `idem-${randomUUID()}`,
      "X-Request-Hash": requestHash,
    },
    body: JSON.stringify({
      command_id: randomUUID(),
      execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
      schema_version: 1,
      payload: params.payload,
    }),
  };
}

describe("Wave E4 Slice 1 (M35 + M36) — Pure BigInt Variance Math, Zod Contracts & RBAC", () => {
  it("computes variance_minor and utilization_bps purely with BigInt + divideRoundHalfAwayFromZero including budget=0 and >MAX_SAFE_INTEGER", () => {
    // 1. budget = 0, actual = 0 -> utilization_bps = "0", status = "on_budget"
    const zeroZero = computeBudgetVarianceMetrics({ budgetedMinor: 0n, actualAmountMinor: 0n });
    assert.deepEqual(zeroZero, {
      budgeted_minor: "0",
      actual_amount_minor: "0",
      variance_minor: "0",
      utilization_bps: "0",
      variance_status: "on_budget",
    });

    // 2. budget = 0, actual > 0 -> utilization_bps = null, status = "over_zero_budget"
    const overZero = computeBudgetVarianceMetrics({ budgetedMinor: 0n, actualAmountMinor: 25_000n });
    assert.deepEqual(overZero, {
      budgeted_minor: "0",
      actual_amount_minor: "25000",
      variance_minor: "-25000",
      utilization_bps: null,
      variance_status: "over_zero_budget",
    });

    // 3. Under budget (+), exact (0), over budget (-)
    const under = computeBudgetVarianceMetrics({ budgetedMinor: 100_000n, actualAmountMinor: 40_000n });
    assert.equal(under.variance_minor, "60000");
    assert.equal(under.utilization_bps, "4000");
    assert.equal(under.variance_status, "under_budget");

    const exact = computeBudgetVarianceMetrics({ budgetedMinor: 100_000n, actualAmountMinor: 100_000n });
    assert.equal(exact.variance_minor, "0");
    assert.equal(exact.utilization_bps, "10000");
    assert.equal(exact.variance_status, "on_budget");

    const over = computeBudgetVarianceMetrics({ budgetedMinor: 100_000n, actualAmountMinor: 125_000n });
    assert.equal(over.variance_minor, "-25000");
    assert.equal(over.utilization_bps, "12500");
    assert.equal(over.variance_status, "over_budget");

    // 4. Symmetric HALF_AWAY_FROM_ZERO rounding check:
    //    actual = 1n, budgeted = 20000n -> (1 * 10000) / 20000 = 0.5 -> rounds to "1" bps
    const halfTiePos = computeBudgetVarianceMetrics({ budgetedMinor: 20_000n, actualAmountMinor: 1n });
    assert.equal(halfTiePos.utilization_bps, "1");

    // 5. > Number.MAX_SAFE_INTEGER (9_007_199_254_740_991) exact BigInt arithmetic
    const hugeBudget = 900_719_925_474_099_300n; // > 2^53 - 1
    const hugeActual = 450_359_962_737_049_650n; // exact 50%
    const hugeRes = computeBudgetVarianceMetrics({ budgetedMinor: hugeBudget, actualAmountMinor: hugeActual });
    assert.equal(hugeRes.variance_minor, "450359962737049650");
    assert.equal(hugeRes.utilization_bps, "5000");
    assert.equal(hugeRes.variance_status, "under_budget");

    // Extreme huge utilization_bps exceeding MAX_SAFE_INTEGER preserved losslessly as string
    const extremeBps = computeBudgetVarianceMetrics({
      budgetedMinor: 1n,
      actualAmountMinor: 9_007_199_254_740_995n,
    });
    assert.equal(extremeBps.utilization_bps, "90071992547409950000");

    // 6. Account nature sign normalization
    assert.equal(getAccountActualSign("expense", "debit"), 1n);
    assert.equal(getAccountActualSign("asset", "debit"), 1n);
    assert.equal(getAccountActualSign("revenue", "credit"), -1n);
    assert.equal(getAccountActualSign("liability", "credit"), -1n);
    assert.equal(getAccountActualSign("equity", "credit"), -1n);
  });

  it("rejects floats, negative budgeted_minor, and invalid strings in M35/M36 Zod schemas", () => {
    assert.equal(
      CreateBudgetPayloadSchema.safeParse({
        code: "BUD-2026",
        name: "FY2026",
        currency_code: "SAR",
        enforcement_mode: "block_over_budget",
        lines: [{ fiscal_period_id: PERIOD_A, account_id: EXP_ACC_A, budgeted_minor: 100.5 }],
      }).success,
      false
    );
    assert.equal(
      CreateBudgetPayloadSchema.safeParse({
        code: "BUD-2026",
        name: "FY2026",
        currency_code: "SAR",
        enforcement_mode: "block_over_budget",
        lines: [{ fiscal_period_id: PERIOD_A, account_id: EXP_ACC_A, budgeted_minor: "-100" }],
      }).success,
      false
    );
    assert.equal(
      CreateCostCenterPayloadSchema.safeParse({
        code: "CC-OPS",
        name: "Operations",
      }).success,
      true
    );
  });

  it("enforces least-privilege 187-permission RBAC matrix and full M35/M36 HTTP workflows", async () => {
    const repo = createInMemoryCoreRepository();
    repo.baseCurrencyCodeByEntity.set(AE_A, { code: "SAR", minorUnitScale: 2 });
    repo.periods.set(PERIOD_A, {
      id: PERIOD_A,
      accountingEntityId: AE_A,
      status: "open",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
    });
    repo.accounts.set(EXP_ACC_A, {
      id: EXP_ACC_A,
      accountingEntityId: AE_A,
      currencyCode: "SAR",
      currencyMinorUnitScale: 2,
      isPostable: true,
      isFxPosition: false,
    });
    repo.accounts.set(CASH_ACC_A, {
      id: CASH_ACC_A,
      accountingEntityId: AE_A,
      currencyCode: "SAR",
      currencyMinorUnitScale: 2,
      isPostable: true,
      isFxPosition: false,
    });

    const rolesByUid: Record<string, { readonly role: RoleCode; readonly pid: string }> = {
      "tok-e4-owner-01": { role: "owner", pid: "00000000-0000-4000-8000-000000000001" },
      "tok-e4-admin-01": { role: "admin", pid: "00000000-0000-4000-8000-000000000002" },
      "tok-e4-acct-01": { role: "accountant", pid: "00000000-0000-4000-8000-000000000003" },
      "tok-e4-oper-01": { role: "operator", pid: "00000000-0000-4000-8000-000000000004" },
      "tok-e4-view-01": { role: "viewer", pid: "00000000-0000-4000-8000-000000000005" },
    };

    const tokenVerifier: TokenVerifier = {
      async verifyBearerToken(tok) {
        return { firebaseUid: tok, email: `${tok}@mizan.test`, emailVerified: true, signInProvider: "password" };
      },
    };
    const membershipStore: MembershipStore = {
      async resolveActivePrincipal(uid) {
        const entry = rolesByUid[uid];
        if (!entry) return null;
        return {
          principalId: entry.pid,
          username: uid,
          displayName: uid,
          isActive: true,
        };
      },
      async resolveLiveMembership(uid, aeId) {
        const entry = rolesByUid[uid];
        if (!entry || aeId !== AE_A) return null;
        return {
          principalId: entry.pid,
          username: uid,
          displayName: uid,
          accountingEntityId: aeId,
          workspaceId: "99999999-9999-4999-8999-999999999999",
          roleCode: entry.role,
          isActive: true,
          entitySnapshot: {
            accounting_entity_id: aeId,
            accounting_entity_name: "Alpha Co",
            legal_entity_id: null,
            legal_entity_name: null,
            legal_registration_no: null,
            tax_registration_no: null,
            site_id: null,
            site_code: null,
            site_name: null,
            entity_timezone: "UTC",
          },
        };
      },
    };

    const app = createMizanBackendApp({
      tokenVerifier,
      membershipStore,
      persistence: createInMemoryPersistencePort(repo),
    });

    // Operator denied reading M35 & M36
    assert.equal((await app.request(`/api/v1/entities/${AE_A}/cost-centers`, { headers: { Authorization: "Bearer tok-e4-oper-01" } })).status, 403);
    assert.equal((await app.request(`/api/v1/entities/${AE_A}/budgets`, { headers: { Authorization: "Bearer tok-e4-oper-01" } })).status, 403);

    // Viewer can read, denied creating
    assert.equal((await app.request(`/api/v1/entities/${AE_A}/cost-centers`, { headers: { Authorization: "Bearer tok-e4-view-01" } })).status, 200);
    assert.equal(
      (
        await app.request(
          `/api/v1/entities/${AE_A}/cost-centers`,
          makeSignedRequest({
            method: "POST",
            path: `/api/v1/entities/${AE_A}/cost-centers`,
            aeId: AE_A,
            token: "tok-e4-view-01",
            payload: { code: "CC-V", name: "Viewer CC" },
          })
        )
      ).status,
      403
    );

    // Accountant denied creating cost centers (account.create is owner/admin), allowed creating draft budget (journal_draft.create)
    assert.equal(
      (
        await app.request(
          `/api/v1/entities/${AE_A}/cost-centers`,
          makeSignedRequest({
            method: "POST",
            path: `/api/v1/entities/${AE_A}/cost-centers`,
            aeId: AE_A,
            token: "tok-e4-acct-01",
            payload: { code: "CC-A", name: "Acct CC" },
          })
        )
      ).status,
      403
    );

    // Owner creates parent & child cost centers, verifies cycle detection
    const cc1Res = await app.request(
      `/api/v1/entities/${AE_A}/cost-centers`,
      makeSignedRequest({
        method: "POST",
        path: `/api/v1/entities/${AE_A}/cost-centers`,
        aeId: AE_A,
        token: "tok-e4-owner-01",
        payload: { code: "CC-ROOT", name: "Headquarters" },
      })
    );
    assert.equal(cc1Res.status, 201);
    const cc1Id = ((await cc1Res.json()) as { data: { id: string } }).data.id;

    const cc2Res = await app.request(
      `/api/v1/entities/${AE_A}/cost-centers`,
      makeSignedRequest({
        method: "POST",
        path: `/api/v1/entities/${AE_A}/cost-centers`,
        aeId: AE_A,
        token: "tok-e4-owner-01",
        payload: { code: "CC-SUB", name: "Branch Ops", parent_id: cc1Id },
      })
    );
    assert.equal(cc2Res.status, 201);
    const cc2Id = ((await cc2Res.json()) as { data: { id: string } }).data.id;

    const cycleRes = await app.request(
      `/api/v1/entities/${AE_A}/cost-centers/${cc1Id}`,
      makeSignedRequest({
        method: "PATCH",
        path: `/api/v1/entities/${AE_A}/cost-centers/${cc1Id}`,
        aeId: AE_A,
        token: "tok-e4-owner-01",
        payload: { parent_id: cc2Id },
      })
    );
    assert.equal(cycleRes.status, 409);

    // Accountant creates draft budget, denied approve (403); Admin approves, denied lock (403); Owner locks
    const budRes = await app.request(
      `/api/v1/entities/${AE_A}/budgets`,
      makeSignedRequest({
        method: "POST",
        path: `/api/v1/entities/${AE_A}/budgets`,
        aeId: AE_A,
        token: "tok-e4-acct-01",
        payload: {
          code: "BUD-2026-Q1",
          name: "Q1 Budget",
          currency_code: "SAR",
          enforcement_mode: "block_over_budget",
          lines: [{ fiscal_period_id: PERIOD_A, account_id: EXP_ACC_A, cost_center_id: cc2Id, budgeted_minor: "50000" }],
        },
      })
    );
    assert.equal(budRes.status, 201);
    const budgetId = ((await budRes.json()) as { data: { id: string } }).data.id;

    assert.equal(
      (
        await app.request(
          `/api/v1/entities/${AE_A}/budgets/${budgetId}/approve`,
          makeSignedRequest({
            method: "POST",
            path: `/api/v1/entities/${AE_A}/budgets/${budgetId}/approve`,
            aeId: AE_A,
            token: "tok-e4-acct-01",
            payload: {},
          })
        )
      ).status,
      403
    );

    assert.equal(
      (
        await app.request(
          `/api/v1/entities/${AE_A}/budgets/${budgetId}/approve`,
          makeSignedRequest({
            method: "POST",
            path: `/api/v1/entities/${AE_A}/budgets/${budgetId}/approve`,
            aeId: AE_A,
            token: "tok-e4-admin-01",
            payload: {},
          })
        )
      ).status,
      200
    );

    // Admin denied lock (fiscal_period.lock is owner-only)
    assert.equal(
      (
        await app.request(
          `/api/v1/entities/${AE_A}/budgets/${budgetId}/lock`,
          makeSignedRequest({
            method: "POST",
            path: `/api/v1/entities/${AE_A}/budgets/${budgetId}/lock`,
            aeId: AE_A,
            token: "tok-e4-admin-01",
            payload: {},
          })
        )
      ).status,
      403
    );

    // Update after approval rejected with 409
    assert.equal(
      (
        await app.request(
          `/api/v1/entities/${AE_A}/budgets/${budgetId}`,
          makeSignedRequest({
            method: "PATCH",
            path: `/api/v1/entities/${AE_A}/budgets/${budgetId}`,
            aeId: AE_A,
            token: "tok-e4-owner-01",
            payload: { name: "Tamper" },
          })
        )
      ).status,
      409
    );

    // Owner locks budget
    assert.equal(
      (
        await app.request(
          `/api/v1/entities/${AE_A}/budgets/${budgetId}/lock`,
          makeSignedRequest({
            method: "POST",
            path: `/api/v1/entities/${AE_A}/budgets/${budgetId}/lock`,
            aeId: AE_A,
            token: "tok-e4-owner-01",
            payload: {},
          })
        )
      ).status,
      200
    );
  });
});
