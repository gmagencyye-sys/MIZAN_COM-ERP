import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID, createSign } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { runForwardOnlyMigrations } from "../src/db/pg-migrator.js";
import { createPgMembershipStore, createPgPersistencePort, type PgSessionRunner } from "../src/db/pg-repository.js";
import { createMizanBackendApp } from "../src/http/app.js";
import { createIsolatedDb, type IsolatedDb } from "./isolated-db.js";

const PREV = "(date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') - interval '1 second'";
const ROLES = ["owner", "admin", "accountant", "operator"] as const;
type Role = (typeof ROLES)[number];

describe("PR-E1-Gamma-1 — monthly headroom, read-only quota status, device membership (live PostgreSQL)", () => {
  let db: IsolatedDb;
  const ws = randomUUID();
  const ids = Object.fromEntries(ROLES.map((r) => [r, randomUUID()])) as Record<Role, string>;

  const appFor = (runner: PgSessionRunner = db.runner) =>
    createMizanBackendApp({
      tokenVerifier: {
        async verifyBearerToken(token: string) {
          return { firebaseUid: token.replace("g1-token-", "fb-g1-"), email: `${token.replace("g1-token-", "")}@mizancom.test`, emailVerified: true, signInProvider: "password" };
        },
      },
      membershipStore: createPgMembershipStore(db.runner),
      persistence: createPgPersistencePort(runner),
    });

  /** Switches the transaction to READ ONLY once the identity context is installed (its resolver takes FOR SHARE). */
  const readOnly = (): PgSessionRunner => ({
    ...db.runner,
    withTransaction: (fn) =>
      db.runner.withTransaction((tx) =>
        fn({
          ...tx,
          async query<Row = Record<string, unknown>>(text: string, params?: readonly unknown[]) {
            const res = await tx.query<Row>(text, params);
            if (text.includes("set_config('app.accounting_entity_id'")) await tx.query("SET TRANSACTION READ ONLY");
            return res;
          },
        })
      ),
  });

  const call = (path: string, body?: object, opts: { as?: Role; app?: ReturnType<typeof appFor> } = {}) =>
    (opts.app ?? appFor()).request(`/api/v1/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer g1-token-${opts.as ?? "owner"}`, "Content-Type": "application/json", "Idempotency-Key": randomUUID() },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const data = async (res: Response) => ((await res.json()) as any).data;
  const one = async <T>(sql: string, params: unknown[]) => (await db.adminExec.query<{ v: T }>(sql, params)).rows[0]!.v;

  async function newEntity(): Promise<string> {
    const ae = randomUUID();
    await db.adminExec.query(
      `INSERT INTO public.accounting_entities (id, workspace_id, entity_type, display_name, setup_state, base_currency_code, entity_timezone, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
       VALUES ($1, $2, 'business', 'G1 AE', 'configured', 'USD', 'UTC', $3, 'G1', $3, 'G1')`,
      [ae, ws, ids.owner]
    );
    for (const role of ROLES) {
      await db.adminExec.query(
        `INSERT INTO public.accounting_entity_memberships (accounting_entity_id, principal_id, role_code, status) VALUES ($1, $2, $3, 'active')`,
        [ae, ids[role], role]
      );
    }
    return ae;
  }

  const quotaRow = (ae: string) =>
    db.adminExec.query(
      `INSERT INTO public.entity_quotas (accounting_entity_id, plan_code, max_users, max_sites, max_monthly_journal_entries, max_storage_bytes, used_storage_bytes, billing_cycle_start, billing_cycle_end)
       VALUES ($1, 'STANDARD', 10, 5, 10000, 1073741824, 0, current_date, current_date)`,
      [ae]
    );

  const seedLedger = (ae: string, type: string, amount: string) =>
    db.adminExec.query(
      `INSERT INTO public.quota_usage_ledger (accounting_entity_id, resource_type, delta_amount, balance_after, operation_type, idempotency_key, actor_principal_id, recorded_at_utc)
       VALUES ($1, $2, $3::bigint, $3::bigint, 'CONSUME', $4, $5, ${PREV})`,
      [ae, type, amount, randomUUID(), ids.owner]
    );

  const seedReservation = async (ae: string, status: string, expires: string) => {
    const id = randomUUID();
    await db.adminExec.query(
      `INSERT INTO public.quota_reservations (id, accounting_entity_id, resource_type, reserved_amount, status, idempotency_key, actor_principal_id, expires_at_utc)
       VALUES ($1, $2, 'JOURNAL_ENTRY', 1, $3, $4, $5, now() + interval '${expires}')`,
      [id, ae, status, randomUUID(), ids.owner]
    );
    return id;
  };
  const rsvStatus = (id: string) => one<string>("SELECT status AS v FROM public.quota_reservations WHERE id = $1", [id]);
  const headroom = (ae: string, type: string) =>
    one<string>("SELECT public.fn_w0a_quota_headroom($1, $2)::text AS v", [ae, type]);

  before(async () => {
    db = await createIsolatedDb("e1_gamma1", "live", { ensureRolesOnPglite: true, poolMax: 10 });
    await runForwardOnlyMigrations(db.adminExec);
    for (const role of ROLES) {
      await db.adminExec.query(
        `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status) VALUES ($1, $2, $3, $3, $4, 'active')`,
        [ids[role], `fb-g1-${role}`, `g1_${role}`, `${role}@mizancom.test`]
      );
    }
    await db.adminExec.query(
      `INSERT INTO public.workspaces (id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
       VALUES ($1, 'organization', 'G1 WS', $2, 'G1', $2, 'G1')`,
      [ws, ids.owner]
    );
    for (const role of ROLES) {
      await db.adminExec.query(
        `INSERT INTO public.workspace_memberships (workspace_id, principal_id, role_code, membership_status) VALUES ($1, $2, $3, 'active')`,
        [ws, ids[role], role]
      );
    }
  });

  after(async () => {
    await db.close();
  });

  for (const [type, limit] of [["JOURNAL_ENTRY", "10000"], ["API_CALL", "100000"]] as const) {
    it(`${type}: last month's usage does not count, balance_after stays cumulative`, async () => {
      const ae = await newEntity();
      await seedLedger(ae, type, limit);
      const rsv = await call(`entities/${ae}/quotas/reserve`, { resource_type: type, reserved_amount: "1", ttl_seconds: 120 });
      assert.equal(rsv.status, 201, await rsv.clone().text());
      const res = await call(`entities/${ae}/quotas/consume`, { resource_type: type, delta_amount: "1", reservation_id: (await data(rsv)).id });
      assert.equal(res.status, 200);
      assert.equal((await data(res)).balance_after, String(BigInt(limit) + 1n));
    });
  }

  for (const [type, limit] of [["STORAGE_BYTES", "1073741824"], ["USER_SEAT", "10"], ["SITE_SEAT", "5"]] as const) {
    it(`${type}: usage stays cumulative across months`, async () => {
      const ae = await newEntity();
      await quotaRow(ae);
      await seedLedger(ae, type, limit);
      assert.equal(await headroom(ae, type), "0");
      assert.equal((await call(`entities/${ae}/quotas/consume`, { resource_type: type, delta_amount: "1" })).status, 503);
    });
  }

  it("an API_CALL limit override applies only from effective_from_utc", async () => {
    const ae = await newEntity();
    await quotaRow(ae);
    await db.adminExec.query(
      `INSERT INTO public.configuration_entries (scope_type, accounting_entity_id, config_namespace, config_key, config_value, value_type, effective_from_utc)
       VALUES ('ACCOUNTING_ENTITY', $1, 'quotas', 'max_monthly_api_calls', '5'::jsonb, 'integer', now() + interval '1 day')`,
      [ae]
    );
    const limit = async () => (await data(await call(`entities/${ae}/quotas/status`))).resources.API_CALL.limit;
    assert.equal(await headroom(ae, "API_CALL"), "100000");
    assert.equal(await limit(), "100000");
    await db.adminExec.query(
      `UPDATE public.configuration_entries SET effective_from_utc = now() - interval '1 minute' WHERE accounting_entity_id = $1`,
      [ae]
    );
    assert.equal(await headroom(ae, "API_CALL"), "5");
    assert.equal(await limit(), "5");
  });

  it("GET quota status and module catalog are read-only: no quota row, no expiry write", async () => {
    const ae = await newEntity();
    const rsv = await seedReservation(ae, "ACTIVE", "-1 minute");
    const app = appFor(readOnly());
    const res = await call(`entities/${ae}/quotas/status`, undefined, { app });
    assert.equal(res.status, 200);
    const status = await data(res);
    assert.equal(status.resources.JOURNAL_ENTRY.limit, "10000");
    assert.equal(status.resources.JOURNAL_ENTRY.reserved, "0");
    assert.equal((await call(`entities/${ae}/modules/catalog`, undefined, { app })).status, 200);
    assert.equal(await one<number>("SELECT count(*)::int AS v FROM public.entity_quotas WHERE accounting_entity_id = $1", [ae]), 0);
    assert.equal(await rsvStatus(rsv), "ACTIVE");
  });

  it("consuming an elapsed reservation answers 409 and persists EXPIRED without charging", async () => {
    const ae = await newEntity();
    const rsv = await seedReservation(ae, "ACTIVE", "-1 minute");
    const body = { resource_type: "JOURNAL_ENTRY", delta_amount: "1", reservation_id: rsv };
    assert.equal((await call(`entities/${ae}/quotas/consume`, body)).status, 409);
    assert.equal(await rsvStatus(rsv), "EXPIRED");
    assert.equal(await one<number>("SELECT count(*)::int AS v FROM public.quota_usage_ledger WHERE accounting_entity_id = $1", [ae]), 0);
  });

  it("release replays on RELEASED with one audit event; CONSUMED, EXPIRED and elapsed stay 409", async () => {
    const ae = await newEntity();
    const release = (id: string) => call(`entities/${ae}/quotas/release/${id}`, {});
    const rsv = await seedReservation(ae, "ACTIVE", "10 minutes");
    for (let i = 0; i < 2; i++) {
      const res = await release(rsv);
      assert.equal(res.status, 200, `release #${i + 1}`);
      assert.deepEqual(await data(res), { released: true });
    }
    assert.equal(
      await one<number>("SELECT count(*)::int AS v FROM public.audit_logs WHERE accounting_entity_id = $1 AND action = 'quota.release'", [ae]),
      1
    );
    for (const status of ["CONSUMED", "EXPIRED"]) {
      assert.equal((await release(await seedReservation(ae, status, "10 minutes"))).status, 409, status);
    }
    const elapsed = await seedReservation(ae, "ACTIVE", "-1 minute");
    assert.equal((await release(elapsed)).status, 409);
    assert.equal(await rsvStatus(elapsed), "EXPIRED");
  });

  const deviceBody = (ae: string, spki: string) => ({
    accounting_entity_id: ae,
    device_name: "G1 Device",
    platform: "android",
    public_key_spki_base64: spki,
  });
  const newKey = () => {
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    return { privateKey, spki: publicKey.export({ type: "spki", format: "der" }).toString("base64") };
  };

  it("device enrollment needs device.register: owner and admin only", async () => {
    const ae = await newEntity();
    for (const [as, expected] of [["accountant", 403], ["operator", 403], ["owner", 201], ["admin", 201]] as const) {
      assert.equal((await call("profile/devices/enroll", deviceBody(ae, newKey().spki), { as })).status, expected, as);
    }
    assert.equal(await one<number>("SELECT count(*)::int AS v FROM public.registered_devices WHERE accounting_entity_id = $1", [ae]), 2);
  });

  for (const inactive of ["suspended", "revoked"] as const) {
    it(`a ${inactive} member cannot challenge or verify an enrolled device`, async () => {
      const ae = await newEntity();
      const key = newKey();
      const enrolled = await call("profile/devices/enroll", deviceBody(ae, key.spki), { as: "admin" });
      const deviceId = (await data(enrolled)).id as string;
      const challenge = () => call("devices/challenge", { device_id: deviceId, client_timestamp: new Date().toISOString() }, { as: "admin" });
      const first = await challenge();
      assert.equal(first.status, 200);
      const nonce = (await data(first)).challenge_nonce as string;
      await db.adminExec.query(
        `UPDATE public.accounting_entity_memberships SET status = $3 WHERE accounting_entity_id = $1 AND principal_id = $2`,
        [ae, ids.admin, inactive]
      );
      assert.equal((await challenge()).status, 403);
      const hash = "ab".repeat(32);
      const signer = createSign("SHA256");
      signer.update(`${nonce}:${hash}`);
      const verify = await call(
        "devices/verify-signature",
        { device_id: deviceId, challenge_nonce: nonce, signature_base64: signer.sign(key.privateKey).toString("base64"), payload_canonical_hash: hash },
        { as: "admin" }
      );
      assert.equal(verify.status, 403);
      assert.equal(
        await one<number>("SELECT count(*)::int AS v FROM public.device_auth_challenges WHERE challenge_nonce = $1 AND consumed_at_utc IS NULL", [nonce]),
        1
      );
    });
  }
});
