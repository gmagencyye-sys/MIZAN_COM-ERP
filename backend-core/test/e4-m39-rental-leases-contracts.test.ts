import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { computeCanonicalRequestHash } from "../src/contracts/canonical-hash.js";
import {
  addMonthsClampedUtc,
  buildDeterministicRentalSchedule,
  CollectRentalDepositPayloadSchema,
  CollectRentalInstallmentPayloadSchema,
  CreateRentalAssetPayloadSchema,
  CreateRentalLeaseContractPayloadSchema,
  SettleRentalDepositPayloadSchema,
} from "../src/contracts/rental-leases-schemas.js";
import { createInMemoryCoreRepository, createInMemoryPersistencePort } from "../src/db/persistence-port.js";
import { createMizanBackendApp } from "../src/http/app.js";
import type { RoleCode } from "../src/security/permissions.js";
import type { MembershipStore, TokenVerifier } from "../src/security/trusted-context.js";

const AE_A = "11111111-1111-4111-8111-111111111111";
const ASSET_A = "22222222-2222-4222-8222-222222222222";
const PARTY_A = "33333333-3333-4333-8333-333333333333";
const CONTRACT_A = "44444444-4444-4444-8444-444444444444";
const INST_A = "55555555-5555-4555-8555-555555555555";
const PERIOD_A = "66666666-6666-4666-8666-666666666666";
const CASH_A = "77777777-7777-4777-8777-777777777777";
const BANK_A = "88888888-8888-4888-8888-888888888888";
const ACC_REC = "99999999-9999-4999-8999-999999999991";
const ACC_REV = "99999999-9999-4999-8999-999999999992";
const ACC_DEP = "99999999-9999-4999-8999-999999999993";

function makeSignedRequest(params: {
  method: "POST" | "PATCH";
  path: string;
  aeId: string;
  token: string;
  payload: unknown;
  executionMode?: string;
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
      execution_mode: params.executionMode ?? "CLOUD_LINKED_ONLINE_CENTRAL",
      schema_version: 1,
      payload: params.payload,
    }),
  };
}

describe("Wave E4 Slice 3 (M39) — Rental Leases Zod Contracts, Schedule Engine & RBAC Guards", () => {
  it("enforces CON-13 explicit currency and BIGINT minor-unit strings for assets and contracts", () => {
    const validAsset = CreateRentalAssetPayloadSchema.parse({
      asset_code: "VEH-001",
      name: "Fleet Van",
      asset_category: "vehicle",
      currency_code: "SAR",
      standard_rate_minor: "900719925474099300",
    });
    assert.equal(validAsset.standard_rate_minor, "900719925474099300");

    assert.equal(
      CreateRentalAssetPayloadSchema.safeParse({
        asset_code: "VEH-002",
        name: "Missing Currency",
        asset_category: "vehicle",
        standard_rate_minor: "50000",
      }).success,
      false
    );
    assert.equal(
      CreateRentalAssetPayloadSchema.safeParse({
        asset_code: "VEH-003",
        name: "Numeric Rate",
        asset_category: "vehicle",
        currency_code: "SAR",
        standard_rate_minor: 50000,
      }).success,
      false
    );
    assert.equal(
      CreateRentalAssetPayloadSchema.safeParse({
        asset_code: "VEH-004",
        name: "Float Rate",
        asset_category: "vehicle",
        currency_code: "SAR",
        standard_rate_minor: "500.25",
      }).success,
      false
    );

    const baseContract = {
      rental_asset_id: ASSET_A,
      party_link_id: PARTY_A,
      contract_number: "LSE-2026-001",
      lease_type: "operating" as const,
      billing_frequency: "monthly" as const,
      start_date: "2026-01-31",
      end_date: "2026-03-31",
      first_due_date: "2026-01-31",
      installment_count: 3,
      currency_code: "SAR",
      exchange_rate: "1.000000",
      periodic_rent_minor: "250000",
      security_deposit_minor: "500000",
      rental_receivable_account_id: ACC_REC,
      rental_revenue_account_id: ACC_REV,
      security_deposit_liability_account_id: ACC_DEP,
    };
    assert.equal(CreateRentalLeaseContractPayloadSchema.safeParse(baseContract).success, true);

    // balloon_payment_minor > 0 rejected on operating leases
    assert.equal(
      CreateRentalLeaseContractPayloadSchema.safeParse({
        ...baseContract,
        balloon_payment_minor: "100000",
      }).success,
      false
    );

    // lease_to_own allows balloon_payment_minor
    assert.equal(
      CreateRentalLeaseContractPayloadSchema.safeParse({
        ...baseContract,
        lease_type: "lease_to_own",
        balloon_payment_minor: "100000",
      }).success,
      true
    );

    // exchange_rate is required and cannot be <= 0
    assert.equal(
      CreateRentalLeaseContractPayloadSchema.safeParse({
        ...baseContract,
        exchange_rate: "0",
      }).success,
      false
    );
  });

  it("validates custom_schedule and M28 cash/bank mutual exclusion on deposit and installment payloads", () => {
    const customContract = {
      rental_asset_id: ASSET_A,
      party_link_id: PARTY_A,
      contract_number: "LSE-CUSTOM-1",
      lease_type: "operating" as const,
      billing_frequency: "custom" as const,
      start_date: "2026-01-01",
      end_date: "2026-06-30",
      installment_count: 2,
      currency_code: "USD",
      exchange_rate: "3.750000",
      periodic_rent_minor: "100000",
      rental_receivable_account_id: ACC_REC,
      rental_revenue_account_id: ACC_REV,
      security_deposit_liability_account_id: ACC_DEP,
      custom_schedule: [
        { due_date: "2026-02-15", amount_due_minor: "120000" },
        { due_date: "2026-05-15", amount_due_minor: "80000" },
      ],
    };
    assert.equal(CreateRentalLeaseContractPayloadSchema.safeParse(customContract).success, true);

    // Out of order custom dates rejected
    assert.equal(
      CreateRentalLeaseContractPayloadSchema.safeParse({
        ...customContract,
        custom_schedule: [
          { due_date: "2026-05-15", amount_due_minor: "120000" },
          { due_date: "2026-02-15", amount_due_minor: "80000" },
        ],
      }).success,
      false
    );

    // M28 deposit collect & installment collect require exclusive cash or bank account
    assert.equal(
      CollectRentalDepositPayloadSchema.safeParse({
        fiscal_period_id: PERIOD_A,
        receipt_date: "2026-01-05",
        amount_minor: "50000",
        exchange_rate: "1.000000",
        payment_source_type: "cash",
        cash_account_id: CASH_A,
      }).success,
      true
    );
    assert.equal(
      CollectRentalDepositPayloadSchema.safeParse({
        fiscal_period_id: PERIOD_A,
        receipt_date: "2026-01-05",
        amount_minor: "50000",
        exchange_rate: "1.000000",
        payment_source_type: "cash",
        cash_account_id: CASH_A,
        bank_account_id: BANK_A,
      }).success,
      false
    );
    assert.equal(
      CollectRentalInstallmentPayloadSchema.safeParse({
        fiscal_period_id: PERIOD_A,
        receipt_date: "2026-02-01",
        amount_minor: "25000",
        exchange_rate: "1.000000",
        payment_source_type: "bank",
      }).success,
      false
    );

    // Settle deposit requires refund + forfeit > 0 and treasury account only when refund > 0
    assert.equal(
      SettleRentalDepositPayloadSchema.safeParse({
        fiscal_period_id: PERIOD_A,
        settlement_date: "2026-12-31",
        exchange_rate: "1.000000",
        refund_minor: "0",
        forfeit_minor: "0",
      }).success,
      false
    );
    assert.equal(
      SettleRentalDepositPayloadSchema.safeParse({
        fiscal_period_id: PERIOD_A,
        settlement_date: "2026-12-31",
        exchange_rate: "1.000000",
        forfeit_minor: "50000",
      }).success,
      true
    );
    assert.equal(
      SettleRentalDepositPayloadSchema.safeParse({
        fiscal_period_id: PERIOD_A,
        settlement_date: "2026-12-31",
        exchange_rate: "1.000000",
        refund_minor: "50000",
      }).success,
      false
    );
  });

  it("generates deterministic schedules with UTC EOM clamping, balloon installments, and BigInt > MAX_SAFE_INTEGER", () => {
    assert.equal(addMonthsClampedUtc("2026-01-31", 1), "2026-02-28");
    assert.equal(addMonthsClampedUtc("2024-01-31", 1), "2024-02-29");
    assert.equal(addMonthsClampedUtc("2026-01-31", 2), "2026-03-31");

    const monthlyEom = buildDeterministicRentalSchedule({
      leaseType: "lease_to_own",
      billingFrequency: "monthly",
      startDate: "2026-01-31",
      endDate: "2026-03-31",
      firstDueDate: "2026-01-31",
      installmentCount: 3,
      periodicRentMinor: 900719925474099300n,
      balloonPaymentMinor: 500000n,
    });
    assert.deepEqual(
      monthlyEom.map((r) => ({ no: r.installment_no, due: r.due_date, amt: r.amount_due_minor })),
      [
        { no: 1, due: "2026-01-31", amt: 900719925474099300n },
        { no: 2, due: "2026-02-28", amt: 900719925474099300n },
        { no: 3, due: "2026-03-31", amt: 900719925474099300n },
        { no: 4, due: "2026-03-31", amt: 500000n },
      ]
    );

    const quarterly = buildDeterministicRentalSchedule({
      leaseType: "operating",
      billingFrequency: "quarterly",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      firstDueDate: "2026-01-01",
      installmentCount: 4,
      periodicRentMinor: 100000n,
      balloonPaymentMinor: 0n,
    });
    assert.deepEqual(
      quarterly.map((r) => r.due_date),
      ["2026-01-01", "2026-04-01", "2026-07-01", "2026-10-01"]
    );

    assert.throws(() =>
      buildDeterministicRentalSchedule({
        leaseType: "operating",
        billingFrequency: "monthly",
        startDate: "2026-01-01",
        endDate: "2026-03-31",
        firstDueDate: "2026-01-01",
        installmentCount: 2,
        periodicRentMinor: 100000n,
        balloonPaymentMinor: 0n,
      })
    );
  });

  it("enforces least-privilege RBAC, Online-Only execution mode, and anti-spoofing attribution on M39 routes", async () => {
    const rolesByUid: Record<string, { readonly role: RoleCode; readonly pid: string }> = {
      "tok-m39-owner-01": { role: "owner", pid: "00000000-0000-4000-8000-000000000001" },
      "tok-m39-acct-01": { role: "accountant", pid: "00000000-0000-4000-8000-000000000003" },
      "tok-m39-oper-01": { role: "operator", pid: "00000000-0000-4000-8000-000000000004" },
      "tok-m39-view-01": { role: "viewer", pid: "00000000-0000-4000-8000-000000000005" },
    };
    const tokenVerifier: TokenVerifier = {
      async verifyBearerToken(token: string) {
        return { firebaseUid: token, email: `${token}@mizan.test`, emailVerified: true, signInProvider: "password" };
      },
    };
    const membershipStore: MembershipStore = {
      async resolveActivePrincipal(uid: string) {
        const entry = rolesByUid[uid];
        if (!entry) return null;
        return { principalId: entry.pid, username: uid, displayName: uid, isActive: true };
      },
      async resolveLiveMembership(uid: string, aeId: string) {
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

    const persistence = {
      ...createInMemoryPersistencePort(createInMemoryCoreRepository()),
      rentalLeases: {} as NonNullable<ReturnType<typeof createInMemoryPersistencePort>["rentalLeases"]>,
    };
    const app = createMizanBackendApp({
      tokenVerifier,
      membershipStore,
      persistence,
      clock: { nowUtcIso: () => "2026-03-01T00:00:00.000Z" },
    });

    // Viewer blocked from creating rental assets (fixed_asset.create)
    const viewerAssetRes = await app.request(
      `/api/v1/entities/${AE_A}/rental-assets`,
      makeSignedRequest({
        method: "POST",
        path: `/api/v1/entities/${AE_A}/rental-assets`,
        aeId: AE_A,
        token: "tok-m39-view-01",
        payload: {
          asset_code: "A-1",
          name: "Asset 1",
          asset_category: "vehicle",
          currency_code: "SAR",
          standard_rate_minor: "10000",
        },
      })
    );
    assert.equal(viewerAssetRes.status, 403);

    // Accountant blocked from activating contracts (approval.approve)
    const acctActivateRes = await app.request(
      `/api/v1/entities/${AE_A}/rental-contracts/${CONTRACT_A}/activate`,
      makeSignedRequest({
        method: "POST",
        path: `/api/v1/entities/${AE_A}/rental-contracts/${CONTRACT_A}/activate`,
        aeId: AE_A,
        token: "tok-m39-acct-01",
        payload: {},
      })
    );
    assert.equal(acctActivateRes.status, 403);

    // Accountant blocked from waiving installments (approval.approve)
    const acctWaiveRes = await app.request(
      `/api/v1/entities/${AE_A}/rental-contracts/${CONTRACT_A}/installments/${INST_A}/waive`,
      makeSignedRequest({
        method: "POST",
        path: `/api/v1/entities/${AE_A}/rental-contracts/${CONTRACT_A}/installments/${INST_A}/waive`,
        aeId: AE_A,
        token: "tok-m39-acct-01",
        payload: { reason: "Goodwill" },
      })
    );
    assert.equal(acctWaiveRes.status, 403);

    // Viewer blocked from accrual (journal_entry.post) and collection (cash_receipt.post)
    const viewAccrueRes = await app.request(
      `/api/v1/entities/${AE_A}/rental-contracts/${CONTRACT_A}/installments/${INST_A}/accrue`,
      makeSignedRequest({
        method: "POST",
        path: `/api/v1/entities/${AE_A}/rental-contracts/${CONTRACT_A}/installments/${INST_A}/accrue`,
        aeId: AE_A,
        token: "tok-m39-view-01",
        payload: {
          fiscal_period_id: PERIOD_A,
          accrual_date: "2026-02-01",
          exchange_rate: "1.000000",
        },
      })
    );
    assert.equal(viewAccrueRes.status, 403);

    // Offline execution_mode blocked even for Owner (ADR-023)
    const offlineActivateRes = await app.request(
      `/api/v1/entities/${AE_A}/rental-contracts/${CONTRACT_A}/activate`,
      makeSignedRequest({
        method: "POST",
        path: `/api/v1/entities/${AE_A}/rental-contracts/${CONTRACT_A}/activate`,
        aeId: AE_A,
        token: "tok-m39-owner-01",
        executionMode: "OFFLINE_LOCAL_DRAFT",
        payload: {},
      })
    );
    assert.ok([409, 422].includes(offlineActivateRes.status), `Expected 409 or 422, got ${offlineActivateRes.status}`);

    // Spoofed attribution blocked
    const spoofedRes = await app.request(
      `/api/v1/entities/${AE_A}/rental-contracts/${CONTRACT_A}/activate`,
      makeSignedRequest({
        method: "POST",
        path: `/api/v1/entities/${AE_A}/rental-contracts/${CONTRACT_A}/activate`,
        aeId: AE_A,
        token: "tok-m39-owner-01",
        payload: { created_by_user_id: randomUUID() },
      })
    );
    assert.ok([400, 422].includes(spoofedRes.status), `Expected 400 or 422, got ${spoofedRes.status}`);
  });
});
