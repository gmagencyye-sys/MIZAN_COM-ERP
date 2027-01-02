import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { runForwardOnlyMigrations } from "../src/db/pg-migrator.js";
import { createPgMembershipStore, createPgPersistencePort, type PgSessionRunner } from "../src/db/pg-repository.js";
import { createMizanBackendApp } from "../src/http/app.js";
import { createIsolatedDb, type IsolatedDb } from "./isolated-db.js";

const TOKEN = "e1-beta-owner";
const UID = "fb-e1-beta-owner";
const PREV = "(date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') - interval '1 second'";
const CURR = "(date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') + interval '1 second'";

describe("PR-E1-Beta — quotas, device revocation and AST numbers (live PostgreSQL)", () => {
  let db: IsolatedDb;
  const principal = randomUUID();
  const ws = randomUUID();

  const appFor = (runner: PgSessionRunner = db.runner) =>
    createMizanBackendApp({
      tokenVerifier: {
        async verifyBearerToken(token: string) {
          assert.equal(token, TOKEN);
          return { firebaseUid: UID, email: "beta@mizancom.test", emailVerified: true, signInProvider: "password" };
        },
      },
      membershipStore: createPgMembershipStore(db.runner),
      persistence: createPgPersistencePort(runner),
    });

  const inZone = (zone: "America/Los_Angeles" | "Asia/Aden"): PgSessionRunner => ({
    ...db.runner,
    withTransaction: (fn) =>
      db.runner.withTransaction(async (tx) => {
        await tx.query(`SET LOCAL TimeZone = '${zone}'`);
        return fn(tx);
      }),
  });

  async function newEntity(): Promise<string> {
    const ae = randomUUID();
    await db.adminExec.query(
      `INSERT INTO public.accounting_entities (id, workspace_id, entity_type, display_name, setup_state, base_currency_code, entity_timezone, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
       VALUES ($1, $2, 'business', 'Beta AE', 'configured', 'USD', 'UTC', $3, 'Beta', $3, 'Beta')`,
      [ae, ws, principal]
    );
    await db.adminExec.query(
      `INSERT INTO public.accounting_entity_memberships (accounting_entity_id, principal_id, role_code, status)
       VALUES ($1, $2, 'owner', 'active')`,
      [ae, principal]
    );
    return ae;
  }

  const call = (path: string, body?: string | object, key: string | null = randomUUID(), app = appFor()) =>
    app.request(`/api/v1/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });

  const count = async (sql: string, params: unknown[]) =>
    (await db.adminExec.query<{ c: number }>(`SELECT count(*)::int AS c FROM ${sql}`, params)).rows[0]!.c;

  before(async () => {
    db = await createIsolatedDb("e1_beta", "live", { ensureRolesOnPglite: true, poolMax: 10 });
    await runForwardOnlyMigrations(db.adminExec);
    await db.adminExec.query(
      `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
       VALUES ($1, $2, 'e1_beta', 'Beta', 'beta@mizancom.test', 'active')`,
      [principal, UID]
    );
    await db.adminExec.query(
      `INSERT INTO public.workspaces (id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
       VALUES ($1, 'organization', 'Beta WS', $2, 'Beta', $2, 'Beta')`,
      [ws, principal]
    );
    await db.adminExec.query(
      `INSERT INTO public.workspace_memberships (workspace_id, principal_id, role_code, membership_status)
       VALUES ($1, $2, 'owner', 'active')`,
      [ws, principal]
    );
  });

  after(async () => {
    await db.close();
  });

  it("reserve/consume: the Idempotency-Key header alone drives replay and conflict", async () => {
    const ae = await newEntity();
    const reserve = { resource_type: "JOURNAL_ENTRY", reserved_amount: "10", ttl_seconds: 120 };
    const first = await call(`entities/${ae}/quotas/reserve`, reserve, "beta-rsv-0001");
    assert.equal(first.status, 201);
    const rsv = ((await first.json()) as any).data;
    assert.equal(rsv.idempotency_key, "beta-rsv-0001");
    const replay = await call(`entities/${ae}/quotas/reserve`, reserve, "beta-rsv-0001");
    assert.equal(((await replay.json()) as any).data.id, rsv.id);
    for (const other of [{ ...reserve, reserved_amount: "11" }, { ...reserve, ttl_seconds: 121 }]) {
      assert.equal((await call(`entities/${ae}/quotas/reserve`, other, "beta-rsv-0001")).status, 409);
    }
    assert.equal(await count("public.quota_reservations WHERE accounting_entity_id = $1", [ae]), 1);

    const consume = { resource_type: "JOURNAL_ENTRY", delta_amount: "10", reservation_id: rsv.id };
    const c1 = await call(`entities/${ae}/quotas/consume`, consume, "beta-con-0001");
    assert.equal(c1.status, 200);
    const d1 = ((await c1.json()) as any).data;
    const c2 = await call(`entities/${ae}/quotas/consume`, consume, "beta-con-0001");
    assert.equal(c2.status, 200);
    assert.deepEqual(((await c2.json()) as any).data, d1);
    const { reservation_id: _drop, ...noReservation } = consume;
    for (const other of [
      { ...consume, delta_amount: "9" },
      { ...consume, reservation_id: randomUUID() },
      noReservation,
      { ...consume, reference_document_type: "SALES_INVOICE" },
    ]) {
      assert.equal((await call(`entities/${ae}/quotas/consume`, other, "beta-con-0001")).status, 409);
    }
    assert.equal(await count("public.quota_usage_ledger WHERE accounting_entity_id = $1", [ae]), 1);
    assert.equal(await count("public.audit_logs WHERE accounting_entity_id = $1 AND action LIKE 'quota.%'", [ae]), 2);
  });

  it("reserve/consume: missing header and body idempotency_key are 422 with no effect", async () => {
    const ae = await newEntity();
    for (const [path, body] of [
      ["reserve", { resource_type: "JOURNAL_ENTRY", reserved_amount: "1" }],
      ["consume", { resource_type: "JOURNAL_ENTRY", delta_amount: "1" }],
    ] as const) {
      assert.equal((await call(`entities/${ae}/quotas/${path}`, body, null)).status, 422);
      const withBodyKey = { ...body, idempotency_key: "beta-body-key-1" };
      assert.equal((await call(`entities/${ae}/quotas/${path}`, withBodyKey, "beta-body-key-1")).status, 422);
    }
    assert.equal(await count("public.quota_reservations WHERE accounting_entity_id = $1", [ae]), 0);
    assert.equal(await count("public.quota_usage_ledger WHERE accounting_entity_id = $1", [ae]), 0);
  });

  async function seedLedger(ae: string, amount: string, at: string): Promise<void> {
    await db.adminExec.query(
      `INSERT INTO public.quota_usage_ledger
         (accounting_entity_id, resource_type, delta_amount, balance_after, operation_type, idempotency_key, actor_principal_id, recorded_at_utc)
       VALUES ($1, 'JOURNAL_ENTRY', $2::bigint, $2::bigint, 'CONSUME', $3, $4, ${at})`,
      [ae, amount, randomUUID(), principal]
    );
  }

  it("monthly usage starts at the UTC month boundary in any session time zone", async () => {
    for (const zone of ["America/Los_Angeles", "Asia/Aden"] as const) {
      const ae = await newEntity();
      await seedLedger(ae, "5", PREV);
      await seedLedger(ae, "7", CURR);
      const res = await call(`entities/${ae}/quotas/status`, undefined, null, appFor(inZone(zone)));
      assert.equal(res.status, 200);
      const data = ((await res.json()) as any).data;
      assert.equal(data.resources.JOURNAL_ENTRY.used, "7", zone);
      const utc = await db.adminExec.query<{ d: string }>("SELECT date_trunc('month', now() AT TIME ZONE 'UTC')::date::text AS d");
      assert.equal(data.billing_cycle_start, utc.rows[0]!.d, zone);
    }
  });

  it("quota transactions run in UTC, so the 0033 default-row policy holds in any session zone", async () => {
    // A POSIX offset of up to a week pushes the session into the neighbouring month when now() is near a boundary.
    const farOffset = new Date().getUTCDate() <= 15 ? "XXX+167" : "XXX-167";
    for (const zone of ["America/Los_Angeles", "Asia/Aden", farOffset]) {
      const seen: string[] = [];
      const runner: PgSessionRunner = {
        ...db.runner,
        withTransaction: (fn) =>
          db.runner.withTransaction(async (tx) => {
            await tx.query(`SET LOCAL TimeZone = '${zone}'`);
            return fn({
              ...tx,
              query: (async (sql: string, params?: unknown[]) => {
                if (sql.includes("INSERT INTO public.entity_quotas")) {
                  const tz = await tx.query<{ tz: string }>("SELECT current_setting('TIMEZONE') AS tz");
                  seen.push(tz.rows[0]!.tz);
                }
                return tx.query(sql, params);
              }) as typeof tx.query,
            });
          }),
      };
      const ae = await newEntity();
      // GET status is read-only now; reserve is the path that inserts the default row.
      const body = { resource_type: "JOURNAL_ENTRY", reserved_amount: "1" };
      const res = await call(`entities/${ae}/quotas/reserve`, body, randomUUID(), appFor(runner));
      assert.equal(res.status, 201, zone);
      assert.deepEqual(seen, ["UTC"], zone);
    }
  });

  it("month boundary: session-zone date_trunc differs from UTC until the zone is set to UTC", async () => {
    for (const [zone, ts] of [
      ["America/Los_Angeles", "2026-03-01T02:00:00Z"],
      ["Asia/Aden", "2026-03-31T22:30:00Z"],
    ] as const) {
      await db.runner.withTransaction(async (tx) => {
        const same = async () =>
          (
            await tx.query<{ same: boolean }>(
              `SELECT date_trunc('month', $1::timestamptz)
                    = (date_trunc('month', $1::timestamptz AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS same`,
              [ts]
            )
          ).rows[0]!.same;
        await tx.query(`SET LOCAL TimeZone = '${zone}'`);
        assert.equal(await same(), false, zone);
        await tx.query("SET LOCAL TimeZone = 'UTC'");
        assert.equal(await same(), true, zone);
      });
    }
  });

  it("an existing quota row from an earlier month reports the current UTC cycle", async () => {
    const ae = await newEntity();
    await db.adminExec.query(
      `INSERT INTO public.entity_quotas (
         accounting_entity_id, plan_code, max_users, max_sites, max_monthly_journal_entries,
         max_storage_bytes, used_storage_bytes, billing_cycle_start, billing_cycle_end
       ) VALUES ($1, 'STANDARD', 10, 5, 10000, 1073741824, 0,
         (date_trunc('month', now() AT TIME ZONE 'UTC') - interval '2 months')::date,
         (date_trunc('month', now() AT TIME ZONE 'UTC') - interval '1 month - 1 day')::date)`,
      [ae]
    );
    await seedLedger(ae, "5", PREV);
    await seedLedger(ae, "7", CURR);
    const res = await call(`entities/${ae}/quotas/status`);
    assert.equal(res.status, 200);
    const data = ((await res.json()) as any).data;
    const utc = await db.adminExec.query<{ s: string; e: string }>(
      `SELECT date_trunc('month', now() AT TIME ZONE 'UTC')::date::text AS s,
              (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month - 1 day')::date::text AS e`
    );
    assert.equal(data.billing_cycle_start, utc.rows[0]!.s);
    assert.equal(data.billing_cycle_end, utc.rows[0]!.e);
    assert.equal(data.resources.JOURNAL_ENTRY.used, "7");
  });

  it("consume after a month rollover satisfies the DB ledger guard (balance_after stays cumulative)", async () => {
    const ae = await newEntity();
    await seedLedger(ae, "5", PREV);
    const res = await call(`entities/${ae}/quotas/consume`, { resource_type: "JOURNAL_ENTRY", delta_amount: "3" });
    assert.equal(res.status, 200);
    assert.equal(((await res.json()) as any).data.balance_after, "8");
    const status = await call(`entities/${ae}/quotas/status`);
    assert.equal(((await status.json()) as any).data.resources.JOURNAL_ENTRY.used, "3");
  });

  it("the DB headroom resets monthly, and this month's usage still surfaces as 503 QUOTA_EXCEEDED", async () => {
    const attempts = [
      ["reserve", { resource_type: "JOURNAL_ENTRY", reserved_amount: "1" }],
      ["consume", { resource_type: "JOURNAL_ENTRY", delta_amount: "1" }],
    ] as const;
    for (const [at, expected] of [[PREV, [201, 200]], [CURR, [503, 503]]] as const) {
      const ae = await newEntity();
      await seedLedger(ae, "10000", at);
      for (const [i, [path, body]] of attempts.entries()) {
        const res = await call(`entities/${ae}/quotas/${path}`, body);
        assert.equal(res.status, expected[i], `${path} ${at}`);
        if (res.status === 503) assert.equal(((await res.json()) as any).error.code, "QUOTA_EXCEEDED");
      }
    }
  });

  async function enroll(ae: string): Promise<string> {
    const { publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const res = await call("profile/devices/enroll", {
      accounting_entity_id: ae,
      device_name: "Beta Device",
      platform: "android",
      public_key_spki_base64: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
    });
    assert.equal(res.status, 201);
    return ((await res.json()) as any).data.id;
  }
  const setStatus = (ae: string, id: string, status: string) =>
    call(`entities/${ae}/devices/${id}/status`, { status });
  const deviceRow = async (id: string) =>
    (await db.adminExec.query<{ status: string; revoked: string | null }>(
      "SELECT status, revoked_at_utc::text AS revoked FROM public.registered_devices WHERE id = $1",
      [id]
    )).rows[0]!;

  it("a REVOKED device cannot become ACTIVE or SUSPENDED", async () => {
    const ae = await newEntity();
    const id = await enroll(ae);
    assert.equal((await setStatus(ae, id, "REVOKED")).status, 200);
    const before = await deviceRow(id);
    for (const next of ["ACTIVE", "SUSPENDED"]) {
      const res = await setStatus(ae, id, next);
      assert.equal(res.status, 409, next);
      assert.equal(((await res.json()) as any).error.code, "CONFLICT");
    }
    assert.deepEqual(await deviceRow(id), before);
    assert.equal(
      await count("public.audit_logs WHERE accounting_entity_id = $1 AND action IN ('device.active','device.suspended')", [ae]),
      0
    );
    // repeating the revocation keeps the original timestamp
    assert.equal((await setStatus(ae, id, "REVOKED")).status, 200);
    assert.deepEqual(await deviceRow(id), before);
  });

  it("concurrent revoke and activate always ends REVOKED", async () => {
    const ae = await newEntity();
    for (let i = 0; i < 8; i++) {
      const id = await enroll(ae);
      const order = i % 2 === 0 ? ["REVOKED", "ACTIVE"] : ["ACTIVE", "REVOKED"];
      await Promise.all(order.map((s) => setStatus(ae, id, s)));
      assert.equal((await deviceRow(id)).status, "REVOKED", `round ${i}`);
    }
  });

  const OPS = ["EQ", "NEQ", "GT", "GTE", "LT", "LTE", "IN", "NOT_IN"] as const;
  const isList = (op: string) => op === "IN" || op === "NOT_IN";

  async function createRule(ae: string, code: string, op: string, valueJson: string, event: string) {
    const value = isList(op) ? `[${valueJson}]` : valueJson;
    return call(
      `entities/${ae}/rules`,
      `{"rule_code":"${code}","rule_name_en":"rule","rule_name_ar":"قاعدة","target_event":"${event}",` +
        `"ast_expression":{"op":"${op}","field":"n","value":${value}},"action_type":"ALERT"}`
    );
  }
  const evaluate = (ae: string, event: string, contextJson: string) =>
    call(`entities/${ae}/rules/evaluate`, `{"target_event":"${event}","context_data":${contextJson}}`);

  it("unsafe integers are rejected with 422 in AST values and context_data, arrays included", async () => {
    const ae = await newEntity();
    for (const op of OPS) {
      for (const n of ["9007199254740992", "9007199254740993"]) {
        assert.equal((await createRule(ae, `AST_${op}_${n}`, op, n, "ON_INVOICE_SUBMIT")).status, 422, `${op} ${n}`);
      }
      assert.equal((await createRule(ae, `SAFE_${op}`, op, "9007199254740991", "ON_INVOICE_SUBMIT")).status, 201, op);
    }
    for (const ctx of ['{"n":9007199254740992}', '{"n":9007199254740993}', '{"n":1,"x":[[9007199254740993]]}']) {
      assert.equal((await evaluate(ae, "ON_INVOICE_SUBMIT", ctx)).status, 422, ctx);
    }
    assert.equal((await evaluate(ae, "ON_INVOICE_SUBMIT", '{"n":9007199254740991}')).status, 200);
  });

  it("large integers sent as strings compare exactly with every operator", async () => {
    const ae = await newEntity();
    for (const op of OPS) {
      assert.equal((await createRule(ae, `BIG_${op}`, op, '"9007199254740992"', "ON_STOCK_MOVEMENT")).status, 201, op);
    }
    const expected: Record<string, string[]> = {
      "9007199254740991": ["NEQ", "LT", "LTE", "NOT_IN"],
      "9007199254740992": ["EQ", "GTE", "LTE", "IN"],
      "9007199254740993": ["NEQ", "GT", "GTE", "NOT_IN"],
    };
    for (const [n, matched] of Object.entries(expected)) {
      const res = await evaluate(ae, "ON_STOCK_MOVEMENT", `{"n":"${n}"}`);
      assert.equal(res.status, 200);
      const got = ((await res.json()) as any).data.filter((r: any) => r.matched).map((r: any) => r.rule_code.slice(4));
      assert.deepEqual(got.sort(), [...matched].sort(), n);
    }
  });

  async function storeLegacyRule(ae: string, code: string, ast: string, event: string): Promise<void> {
    await db.adminExec.query(
      `INSERT INTO public.declarative_rules
         (accounting_entity_id, rule_code, rule_name_en, rule_name_ar, target_event, ast_expression, action_type, created_by_principal_id)
       VALUES ($1, $2, 'rule', 'قاعدة', $3, $4::jsonb, 'ALERT', $5)`,
      [ae, code, event, ast, principal]
    );
  }

  it("new rules need field and value; stored rules are kept and behave as before", async () => {
    const ae = await newEntity();
    for (const ast of ['{"op":"EQ","value":1}', '{"op":"EQ","field":"  ","value":1}', '{"op":"GT","field":"n"}', '{"op":"NOT","children":[{"op":"IN","field":"n"}]}']) {
      const res = await call(
        `entities/${ae}/rules`,
        `{"rule_code":"NEW","rule_name_en":"rule","rule_name_ar":"قاعدة","target_event":"ON_PAYMENT_SUBMIT","ast_expression":${ast},"action_type":"ALERT"}`
      );
      assert.equal(res.status, 422, ast);
    }
    await storeLegacyRule(ae, "LEGACY_NO_VALUE", '{"op":"GT","field":"n"}', "ON_PAYMENT_SUBMIT");
    const res = await evaluate(ae, "ON_PAYMENT_SUBMIT", '{"n":5}');
    assert.equal(res.status, 200);
    assert.deepEqual(((await res.json()) as any).data.map((r: any) => [r.rule_code, r.matched]), [["LEGACY_NO_VALUE", false]]);

    await storeLegacyRule(ae, "LEGACY_UNSAFE", '{"op":"NEQ","field":"n","value":9007199254740993}', "ON_PAYMENT_SUBMIT");
    const rejected = await evaluate(ae, "ON_PAYMENT_SUBMIT", '{"n":5}');
    assert.equal(rejected.status, 422);
    assert.match(((await rejected.json()) as any).error.message, /LEGACY_UNSAFE/);
    assert.equal(
      await count("public.declarative_rules WHERE accounting_entity_id = $1 AND is_enabled AND version = 1", [ae]),
      2
    );
  });
});
