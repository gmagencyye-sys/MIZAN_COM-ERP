import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { runForwardOnlyMigrations } from "../src/db/pg-migrator.js";
import { createPgMembershipStore, createPgPersistencePort } from "../src/db/pg-repository.js";
import { createMizanBackendApp } from "../src/http/app.js";
import type { TokenVerifier, VerifiedTokenClaims } from "../src/security/trusted-context.js";
import { createIsolatedDb, type IsolatedDb } from "./isolated-db.js";

describe("PR-E1-Alpha — M48/M55/config regressions (REST + PostgreSQL)", () => {
  let db: IsolatedDb;
  let app: ReturnType<typeof createMizanBackendApp>;

  const owner = randomUUID();
  const admin = randomUUID();
  const accountant = randomUUID();
  const ownerB = randomUUID();
  const wsA = randomUUID();
  const wsB = randomUUID();
  const aeA = randomUUID();
  const aeB = randomUUID();

  const claims: Record<string, VerifiedTokenClaims> = Object.fromEntries(
    ["owner", "admin", "accountant", "ownerb"].map((name) => [
      `tok-e1a-verified-${name}`,
      { firebaseUid: `fb-e1a-${name}`, email: `${name}@e1a.test`, emailVerified: true, signInProvider: "password" },
    ])
  );
  const tokenVerifier: TokenVerifier = {
    async verifyBearerToken(token: string) {
      const hit = claims[token];
      if (!hit) throw new Error("UNKNOWN_TEST_TOKEN");
      return hit;
    },
  };

  async function call(method: string, path: string, who: string, body?: unknown, idem?: string) {
    const res = await app.request(path, {
      method,
      headers: {
        Authorization: `Bearer tok-e1a-verified-${who}`,
        "Content-Type": "application/json",
        ...(idem ? { "Idempotency-Key": idem } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, json: (await res.json()) as any };
  }

  before(async () => {
    db = await createIsolatedDb("e1_alpha", "live", { ensureRolesOnPglite: true, poolMax: 10 });
    await runForwardOnlyMigrations(db.adminExec);
    app = createMizanBackendApp({
      tokenVerifier,
      membershipStore: createPgMembershipStore(db.runner),
      persistence: createPgPersistencePort(db.runner),
    });

    for (const [id, name] of [[owner, "owner"], [admin, "admin"], [accountant, "accountant"], [ownerB, "ownerb"]]) {
      await db.adminExec.query(
        `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
         VALUES ($1, $2, $3, $3, $4, 'active')`,
        [id, `fb-e1a-${name}`, `e1a_${name}`, `${name}@e1a.test`]
      );
    }
    for (const [ws, ae, by] of [[wsA, aeA, owner], [wsB, aeB, ownerB]]) {
      await db.adminExec.query(
        `INSERT INTO public.workspaces (id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES ($1, 'organization', 'E1A WS', $2, 'E1A', $2, 'E1A')`,
        [ws, by]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entities (id, workspace_id, entity_type, display_name, setup_state, base_currency_code,
           entity_timezone, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES ($1, $2, 'business', 'E1A AE', 'configured', 'USD', 'UTC', $3, 'E1A', $3, 'E1A')`,
        [ae, ws, by]
      );
    }
    await db.adminExec.query(
      `INSERT INTO public.workspace_memberships (workspace_id, principal_id, role_code, membership_status)
       VALUES ($1, $3, 'owner', 'active'), ($2, $4, 'owner', 'active')`,
      [wsA, wsB, owner, ownerB]
    );
    await db.adminExec.query(
      `INSERT INTO public.accounting_entity_memberships (accounting_entity_id, principal_id, role_code, status)
       VALUES ($1, $3, 'owner', 'active'), ($1, $4, 'admin', 'active'), ($1, $5, 'accountant', 'active'), ($2, $6, 'owner', 'active')`,
      [aeA, aeB, owner, admin, accountant, ownerB]
    );

    const seed = (ae: string, action: string, table: string, actor: string, name: string, at: string) =>
      db.adminExec.query(
        `INSERT INTO public.audit_logs (id, accounting_entity_id, actor_user_id, actor_name, actor_role, action,
           entity_table, entity_id, summary, request_id, created_at_utc)
         VALUES ($1, $2, $3, $4, 'owner', $5, $6, $7, 'seed', 'req-seed', $8)`,
        [randomUUID(), ae, actor, name, action, table, randomUUID(), at]
      );
    await seed(aeA, "e1a.alpha", "e1a_table_x", owner, "Alpha Actor", "2026-03-01T00:00:00Z");
    await seed(aeA, "e1a.alpha", "e1a_table_y", admin, "Beta Actor", "2026-03-15T23:30:00Z");
    await seed(aeA, "e1a.beta", "e1a_table_x", admin, "Beta Actor", "2026-04-01T12:00:00Z");
    await seed(aeB, "e1a.alpha", "e1a_table_x", ownerB, "Alpha Actor", "2026-03-01T00:00:00Z");
  });

  after(async () => {
    await db.close();
  });

  it("M55 export-csv: accountant is 403 with no audit row; owner succeeds and is recorded", async () => {
    const countExports = async () =>
      (
        await db.adminExec.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM public.audit_logs WHERE accounting_entity_id = $1 AND action = 'audit_log.export_csv'",
          [aeA]
        )
      ).rows[0]!.n;
    const url = `/api/v1/entities/${aeA}/audit-events/export-csv`;
    const denied = await call("POST", url, "accountant", { row_count: 1 });
    assert.equal(denied.status, 403);
    assert.equal(await countExports(), 0);
    const ok = await call("POST", url, "owner", { row_count: 1 });
    assert.equal(ok.status, 200);
    assert.equal(await countExports(), 1);
  });

  it("M55 export-csv: all five filters are recorded; invalid filters are 422 and record nothing", async () => {
    const url = `/api/v1/entities/${aeA}/audit-events/export-csv`;
    const exports = async () =>
      (
        await db.adminExec.query<{ row: string }>(
          "SELECT row_to_json(a)::text AS row FROM public.audit_logs a WHERE accounting_entity_id = $1 AND action = 'audit_log.export_csv'",
          [aeA]
        )
      ).rows.map((r) => r.row);
    const before = (await exports()).length;
    for (const filters of [{ date_from: "2026-04-02", date_to: "2026-04-01" }, { action: "x".repeat(121) }, { unknown: "y" }]) {
      assert.equal((await call("POST", url, "owner", { row_count: 1, filters })).status, 422, JSON.stringify(filters));
    }
    assert.equal((await exports()).length, before);
    const filters = {
      action: "e1a.alpha",
      entity_table: "e1a_table_y",
      actor: "Beta",
      date_from: "2026-03-01",
      date_to: "2026-03-31",
    };
    assert.equal((await call("POST", url, "owner", { row_count: 1, filters })).status, 200);
    const recorded = (await exports()).find((row) => row.includes("e1a_table_y"));
    assert.ok(recorded, "export event must carry the filters");
    for (const part of ["e1a.alpha", "Beta", "2026-03-01T00:00:00.000000Z", "2026-03-31T23:59:59.999999Z", "Exported 1 audit"]) {
      assert.ok(recorded.includes(part), part);
    }
  });

  it("M55 export-csv: invalid client-reported row_count is 422 and records nothing", async () => {
    const url = `/api/v1/entities/${aeA}/audit-events/export-csv`;
    const count = async () =>
      (
        await db.adminExec.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM public.audit_logs WHERE accounting_entity_id = $1 AND action = 'audit_log.export_csv'",
          [aeA]
        )
      ).rows[0]!.n;
    const before = await count();
    for (const body of [{ row_count: -1 }, { row_count: 1.5 }, { row_count: "3" }, { row_count: null }, { row_count: 9007199254740992 }, []]) {
      assert.equal((await call("POST", url, "owner", body)).status, 422, JSON.stringify(body));
    }
    assert.equal(await count(), before);
    assert.equal((await call("POST", url, "owner", { row_count: 7 })).status, 200);
    const last = await db.adminExec.query<{ row: string }>(
      "SELECT row_to_json(a)::text AS row FROM public.audit_logs a WHERE accounting_entity_id = $1 AND action = 'audit_log.export_csv' AND a.summary LIKE '%Exported 7 audit%'",
      [aeA]
    );
    assert.ok(last.rows[0]?.row.includes("Authorized export request (client-reported row_count)"));
  });

  it("M55 filters: each alone, combined, total_count parity, date-only end of day, 422 and entity isolation", async () => {
    const get = (query: string, who = "owner", ae = aeA) =>
      call("GET", `/api/v1/entities/${ae}/audit-events?${query}`, who);
    const expectRows = async (query: string, n: number) => {
      const r = await get(query);
      assert.equal(r.status, 200, query);
      assert.equal(r.json.data.events.length, n, query);
      assert.equal(r.json.data.total_count, n, `total_count parity: ${query}`);
    };
    await expectRows("action=e1a.alpha", 2);
    await expectRows("entity_table=e1a_table_x", 2);
    await expectRows("actor=beta%20act", 2);
    await expectRows("date_from=2026-03-15&date_to=2026-04-01", 2);
    // A date-only date_to must include the whole day.
    await expectRows("date_from=2026-03-15&date_to=2026-03-15", 1);
    await expectRows("action=e1a.alpha&entity_table=e1a_table_y&actor=Beta&date_from=2026-03-01&date_to=2026-03-31", 1);
    // LIKE metacharacters are literals, not wildcards.
    await expectRows("actor=%25", 0);

    const paged = await get("action=e1a.alpha&limit=1&offset=1");
    assert.equal(paged.json.data.events.length, 1);
    assert.equal(paged.json.data.total_count, 2);

    for (const bad of ["date_from=2026-04-02&date_to=2026-04-01", "date_from=not-a-date", "date_to=2026-02-31", "date_from=1"]) {
      assert.equal((await get(bad)).status, 422, bad);
    }

    const other = await get("action=e1a.alpha", "ownerb", aeB);
    assert.equal(other.json.data.total_count, 1);
    assert.equal((await get("action=e1a.alpha", "ownerb", aeA)).status, 404);
  });

  it("M48 revoke: admin cannot revoke an owner invitation; state is unchanged; owner can", async () => {
    const created = await call(
      "POST",
      `/api/v1/entities/${aeA}/invitations`,
      "owner",
      { invited_email: "future.owner@e1a.test", role_code: "owner" },
      "e1a-inv-owner"
    );
    assert.equal(created.status, 201);
    const id = String(created.json.data.id);
    const url = `/api/v1/entities/${aeA}/invitations/${id}/revoke`;
    assert.equal((await call("POST", url, "admin")).status, 403);
    const row = await db.adminExec.query<{ status: string }>("SELECT status FROM public.workspace_invitations WHERE id = $1", [id]);
    assert.equal(row.rows[0]?.status, "PENDING");
    assert.equal((await call("POST", url, "owner")).status, 200);
  });

  it("M55 filters: a range inverted only below the millisecond is 422", async () => {
    const q = "date_from=2026-03-01T10:00:00.000900Z&date_to=2026-03-01T10:00:00.000100Z";
    assert.equal((await call("GET", `/api/v1/entities/${aeA}/audit-events?${q}`, "owner")).status, 422);
    const ok = "date_from=2026-03-01T10:00:00.000100Z&date_to=2026-03-01T10:00:00.000900Z";
    assert.equal((await call("GET", `/api/v1/entities/${aeA}/audit-events?${ok}`, "owner")).status, 200);
  });

  it("config: the WORKSPACE guard alone refuses when only workspace.settings.manage is missing", async () => {
    const guarded = createMizanBackendApp({
      tokenVerifier,
      membershipStore: createPgMembershipStore(db.runner),
      persistence: createPgPersistencePort(db.runner),
      workspaceScopePermissionPredicate: (_role, permission) => permission !== "workspace.settings.manage",
    });
    // The owner passes the real entity.settings.manage check, so only the new guard can refuse.
    const res = await guarded.request(`/api/v1/entities/${aeA}/config`, {
      method: "PUT",
      headers: {
        Authorization: "Bearer tok-e1a-verified-owner",
        "Content-Type": "application/json",
        "Idempotency-Key": "e1a-cfg-guard-only",
      },
      body: JSON.stringify({ scope_type: "WORKSPACE", config_namespace: "accounting", config_key: "e1a.guard", config_value: "x", value_type: "string" }),
    });
    assert.equal(res.status, 403);
    const n = await db.adminExec.query<{ n: number }>("SELECT count(*)::int AS n FROM public.configuration_entries WHERE config_key = 'e1a.guard'");
    assert.equal(n.rows[0]?.n, 0);
  });

  it("config: a role without workspace.settings.manage gets 403 on WORKSPACE scope and nothing is written", async () => {
    const res = await call(
      "PUT",
      `/api/v1/entities/${aeA}/config`,
      "accountant",
      { scope_type: "WORKSPACE", config_namespace: "accounting", config_key: "e1a.denied", config_value: "x", value_type: "string" },
      "e1a-cfg-denied"
    );
    assert.equal(res.status, 403);
    const n = await db.adminExec.query<{ n: number }>("SELECT count(*)::int AS n FROM public.configuration_entries WHERE config_key = 'e1a.denied'");
    assert.equal(n.rows[0]?.n, 0);
  });
});
