import { installDbContext, loadDbContextKey } from "../src/security/db-context.js";
import { randomBytes } from "node:crypto";
import { Client, Pool, type PoolClient } from "pg";
import { hardenPostgresConnectionString } from "../src/db/pg-connection-url.js";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import {
  isTwoConnectionPgTestEnabled,
  validateAllowedTestDatabaseUrl,
} from "../src/config/test-db-allowlist.js";
import { hasIdentityScope, runWithIdentity, setVerifiedIdentity } from "../src/security/identity-context.js";
import type { SqlExecutor } from "../src/db/pg-migrator.js";
import {
  createNodePgRunner,
  createSingleExecutorPgRunner,
  type PgSessionRunner,
} from "../src/db/pg-repository.js";

// temporary per-process signing key, generated at run time
const testKid = `test-${randomBytes(6).toString("hex")}`;
const testKey = randomBytes(32).toString("hex");
process.env["MIZAN_DB_CONTEXT_KEY"] = testKey;
process.env["MIZAN_DB_CONTEXT_KEY_ID"] = testKid;

const GUC = /^SELECT set_config\('app\.(accounting_entity_id|principal_id|firebase_uid)', \$1, true\)$/;

function withTestKey(runner: PgSessionRunner, admin: SqlExecutor, pool: Pool): PgSessionRunner {
  let installed = false;

  // upgrade-path tests start before 0034, so the table may not exist yet
  async function ensureKey(): Promise<void> {
    if (installed) return;
    const t = await admin.query<{ ok: boolean }>("SELECT to_regclass('mizan_auth.signing_keys') IS NOT NULL AS ok");
    if (!t.rows[0]?.ok) return;
    await admin.query(
      "INSERT INTO mizan_auth.signing_keys (kid,key,not_after) VALUES ($1,decode($2,'hex'),now()+interval '1 day') ON CONFLICT (kid) DO NOTHING",
      [testKid, testKey]
    );
    installed = true;
  }

  async function uidFor(guc: string, value: string): Promise<string | undefined> {
    if (guc === "firebase_uid") return value;
    const sql = guc === "principal_id"
      ? "SELECT firebase_uid FROM public.principals WHERE id::text = $1 AND status = 'active'"
      : `SELECT p.firebase_uid FROM public.accounting_entity_memberships m
           JOIN public.principals p ON p.id = m.principal_id
          WHERE m.accounting_entity_id::text = $1 AND m.status = 'active' AND p.status = 'active'
          ORDER BY (m.role_code = 'owner') DESC, p.id LIMIT 1`;
    // own connection: the caller already holds a pool slot, borrowing another can deadlock
    const { connectionString } = (pool as unknown as { options: { connectionString: string } }).options;
    const client = new Client({ connectionString: hardenPostgresConnectionString(connectionString) });
    await client.connect();
    try {
      return (await client.query<{ firebase_uid: string }>(sql, [value])).rows[0]?.firebase_uid;
    } finally {
      await client.end();
    }
  }

  return {
    ...runner,
    async withTransaction<T>(fn: (client: SqlExecutor) => Promise<T>): Promise<T> {
      await ensureKey();
      // HTTP requests own their identity scope: never inject into them
      if (hasIdentityScope()) return runner.withTransaction(fn);
      return runWithIdentity(() => {
        let bound = false;
        return runner.withTransaction((tx) => fn({
          ...tx,
          async query<Row = Record<string, unknown>>(text: string, params?: readonly unknown[]) {
            const guc = GUC.exec(text.trim())?.[1];
            if (guc && !bound) {
              const uid = await uidFor(guc, String(params?.[0] ?? ""));
              if (uid) {
                setVerifiedIdentity({ firebaseUid: uid });
                bound = true;
              }
            }
            return tx.query<Row>(text, params);
          },
        }));
      });
    },
  };
}

/**
 * Shared PostgreSQL / PGlite Test Harness (`test-pg/`)
 *
 * - Enforces positive `DATABASE_URL` allowlist before opening any TCP `pg.Pool`.
 * - Falls back to embedded PostgreSQL (`@electric-sql/pglite` + `btree_gist`)
 *   when `DATABASE_URL` is unset.
 */

export interface CloseDbReport {
  readonly mode: "tcp-pg-pool" | "embedded-pglite";
  readonly remainingConnectionsBeforeDrop: number;
  readonly poolTotalAfterEnd: number;
  readonly liveClientsAfterEnd: number;
  readonly forcedDropUsed: boolean;
}

export interface IsolatedDb {
  readonly mode: "tcp-pg-pool" | "embedded-pglite";
  readonly pgVersion: string;
  readonly serverVersionNum: number;
  readonly pool: Pool | null;
  readonly adminExec: SqlExecutor;
  readonly runner: PgSessionRunner;
  close(): Promise<CloseDbReport>;
}

export function canRunTwoConnectionPgTests(): boolean {
  return isTwoConnectionPgTestEnabled(process.env);
}

async function drainPoolAndWaitSockets(
  targetPool: Pool,
  liveClients: Set<PoolClient>,
  timeoutMs = 4000
): Promise<void> {
  let removeListener: (() => void) | undefined;
  const allRemoved = new Promise<void>((resolve) => {
    if (liveClients.size === 0) {
      resolve();
      return;
    }
    const onRemove = () => {
      if (liveClients.size === 0) {
        resolve();
      }
    };
    removeListener = onRemove;
    targetPool.on("remove", onRemove);
  });

  await targetPool.end();

  if (liveClients.size > 0) {
    await Promise.race([
      allRemoved,
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  }
  if (removeListener) {
    targetPool.removeListener("remove", removeListener);
  }
}

const ENSURE_ROLES_SQL = `
  DO $$
  BEGIN
    BEGIN
      CREATE ROLE mizan_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END;
    BEGIN
      CREATE ROLE mizan_internal NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END;
    BEGIN
      CREATE ROLE mizan_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END;
  END $$;
`;

export interface IsolatedDbOptions {
  readonly prefix?: string;
  readonly maxPoolSize?: number;
  readonly poolMax?: number;
  readonly ensureRolesOnPglite?: boolean;
  readonly strictLeakCheck?: boolean;
}

export async function createIsolatedDb(
  arg1: string,
  arg2?: string | IsolatedDbOptions,
  arg3?: IsolatedDbOptions
): Promise<IsolatedDb> {
  let label: string;
  let options: IsolatedDbOptions | undefined;
  if (typeof arg2 === "string") {
    label = arg2;
    options = { prefix: arg1, ...(arg3 ?? {}) };
  } else {
    label = arg1;
    options = arg2;
  }

  const rawDbUrl = process.env["DATABASE_URL"]?.trim();
  if (rawDbUrl) {
    const { validatedUrl } = validateAllowedTestDatabaseUrl(rawDbUrl, process.env);
    const parsed = new URL(validatedUrl);
    const safePrefix = (options?.prefix ?? "mizan_pg").replace(/[^a-z0-9_]/gi, "").toLowerCase() || "mizan_pg";
    const safeLabel = label.replace(/[^a-z0-9_]/gi, "_").toLowerCase().slice(0, 20) || "db";
    const tempDbName = `${safePrefix}_${safeLabel}_${randomBytes(4).toString("hex")}`.toLowerCase();

    const maintUrl = new URL(validatedUrl);
    maintUrl.pathname = "/postgres";

    let isClosing = false;
    const unexpectedPoolErrors: Error[] = [];
    const liveMaintClients = new Set<PoolClient>();
    const livePoolClients = new Set<PoolClient>();

    const maintPool = new Pool({ connectionString: hardenPostgresConnectionString(maintUrl.toString()), max: 2 });
    maintPool.on("connect", (c) => liveMaintClients.add(c));
    maintPool.on("remove", (c) => liveMaintClients.delete(c));
    maintPool.on("error", (err) => {
      const pgErr = err as { code?: string };
      if (!(isClosing && pgErr.code === "57P01")) {
        unexpectedPoolErrors.push(err);
      }
    });

    await maintPool.query(ENSURE_ROLES_SQL);
    await maintPool.query(`CREATE DATABASE ${tempDbName}`);

    parsed.pathname = `/${tempDbName}`;
    const pool = new Pool({
      connectionString: hardenPostgresConnectionString(parsed.toString()),
      max: options?.maxPoolSize ?? 10,
    });
    pool.on("connect", (c) => livePoolClients.add(c));
    pool.on("remove", (c) => livePoolClients.delete(c));
    pool.on("error", (err) => {
      const pgErr = err as { code?: string };
      if (!(isClosing && pgErr.code === "57P01")) {
        unexpectedPoolErrors.push(err);
      }
    });

    const runner = createNodePgRunner(pool);
    const adminExec: SqlExecutor = {
      async query(text, params) {
        const res = await pool.query(text, params ? [...params] : undefined);
        return { rows: res.rows, rowCount: res.rowCount };
      },
      async exec(sql) {
        await pool.query(sql);
      },
    };

    const ver = await adminExec.query<{ version: string; num: number }>(
      `SELECT version() AS version, current_setting('server_version_num')::int AS num`
    );

    return {
      mode: "tcp-pg-pool",
      pgVersion: ver.rows[0]?.version ?? "unknown",
      serverVersionNum: ver.rows[0]?.num ?? 0,
      pool,
      adminExec,
      runner: withTestKey(runner, adminExec, pool),
      async close() {
        isClosing = true;
        await drainPoolAndWaitSockets(pool, livePoolClients, 4000);
        const poolTotalAfterEnd = pool.totalCount;
        const liveClientsAfterEnd = livePoolClients.size;

        const drainDeadline = Date.now() + 4000;
        let remaining = -1;
        while (true) {
          const res = await maintPool.query<{ cnt: number }>(
            `SELECT count(*)::int AS cnt FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
            [tempDbName]
          );
          remaining = res.rows[0]?.cnt ?? 0;
          if (remaining === 0 || Date.now() >= drainDeadline) {
            break;
          }
          await new Promise<void>((resolve) => setTimeout(resolve, 50));
        }

        let forcedDropUsed = false;
        try {
          if (remaining === 0) {
            await maintPool.query(`DROP DATABASE IF EXISTS ${tempDbName}`);
          } else {
            forcedDropUsed = true;
            await maintPool.query(`DROP DATABASE IF EXISTS ${tempDbName} WITH (FORCE)`);
          }
        } finally {
          await drainPoolAndWaitSockets(maintPool, liveMaintClients, 2000);
        }

        if (unexpectedPoolErrors.length > 0) {
          throw new Error(
            `UNEXPECTED_PG_POOL_ERRORS (${unexpectedPoolErrors.length}): ${unexpectedPoolErrors.map((e) => e.message).join("; ")}`
          );
        }

        return {
          mode: "tcp-pg-pool",
          remainingConnectionsBeforeDrop: remaining,
          poolTotalAfterEnd,
          liveClientsAfterEnd,
          forcedDropUsed,
        };
      },
    };
  }

  const pglite = new PGlite({ extensions: { btree_gist } });
  await pglite.waitReady;
  const adminExec: SqlExecutor = {
    async query(text, params) {
      const res = await pglite.query(text, params ? [...params] : undefined);
      return {
        rows: res.rows as unknown as readonly never[],
        rowCount: res.affectedRows ?? res.rows.length,
      };
    },
    async exec(sql) {
      await pglite.exec(sql);
    },
  };
  await adminExec.exec?.(ENSURE_ROLES_SQL);
  const ver = await adminExec.query<{ version: string; num: number }>(
    `SELECT version() AS version, current_setting('server_version_num')::int AS num`
  );

  return {
    mode: "embedded-pglite",
    pgVersion: ver.rows[0]?.version ?? "unknown",
    serverVersionNum: ver.rows[0]?.num ?? 0,
    pool: null,
    adminExec,
    runner: createSingleExecutorPgRunner(adminExec),
    async close() {
      await pglite.close();
      return {
        mode: "embedded-pglite",
        remainingConnectionsBeforeDrop: 0,
        poolTotalAfterEnd: 0,
        liveClientsAfterEnd: 0,
        forcedDropUsed: false,
      };
    },
  };
}

/**
 * Direct TCP pool or embedded PGlite harness for suites running directly
 * against the allowlisted target database (e.g. CI pre-seeded `mizan_test`).
 */
export async function createDirectTestDbHarness(): Promise<IsolatedDb> {
  const rawDbUrl = process.env["DATABASE_URL"]?.trim();
  if (rawDbUrl) {
    const { validatedUrl } = validateAllowedTestDatabaseUrl(rawDbUrl, process.env);
    let isClosing = false;
    const unexpectedPoolErrors: Error[] = [];
    const liveClients = new Set<PoolClient>();
    const pool = new Pool({ connectionString: hardenPostgresConnectionString(validatedUrl), max: 10 });
    pool.on("connect", (c) => liveClients.add(c));
    pool.on("remove", (c) => liveClients.delete(c));
    pool.on("error", (err) => {
      const pgErr = err as { code?: string };
      if (!(isClosing && pgErr.code === "57P01")) {
        unexpectedPoolErrors.push(err);
      }
    });
    const runner = createNodePgRunner(pool);
    const adminExec: SqlExecutor = {
      async query(text, params) {
        const res = await pool.query(text, params ? [...params] : undefined);
        return { rows: res.rows, rowCount: res.rowCount };
      },
      async exec(sql) {
        await pool.query(sql);
      },
    };
    const ver = await adminExec.query<{ version: string; num: number }>(
      `SELECT version() AS version, current_setting('server_version_num')::int AS num`
    );
    return {
      mode: "tcp-pg-pool",
      pgVersion: ver.rows[0]?.version ?? "unknown",
      serverVersionNum: ver.rows[0]?.num ?? 0,
      pool,
      adminExec,
      runner: withTestKey(runner, adminExec, pool),
      async close() {
        isClosing = true;
        await drainPoolAndWaitSockets(pool, liveClients, 4000);
        const poolTotalAfterEnd = pool.totalCount;
        const liveClientsAfterEnd = liveClients.size;
        if (unexpectedPoolErrors.length > 0) {
          throw new Error(
            `UNEXPECTED_PG_POOL_ERRORS (${unexpectedPoolErrors.length}): ${unexpectedPoolErrors.map((e) => e.message).join("; ")}`
          );
        }
        return {
          mode: "tcp-pg-pool",
          remainingConnectionsBeforeDrop: 0,
          poolTotalAfterEnd,
          liveClientsAfterEnd,
          forcedDropUsed: false,
        };
      },
    };
  }

  return createIsolatedDb("direct");
}

async function installKey(db: IsolatedDb): Promise<void> {
  await db.adminExec.query(
    "INSERT INTO mizan_auth.signing_keys (kid,key,not_after) VALUES ($1,decode($2,'hex'),now()+interval '1 day') ON CONFLICT (kid) DO NOTHING",
    [testKid, testKey]
  );
}

/** Signs a raw test connection as the entity's real active member. */
export async function signTestSession(db: IsolatedDb, conn: unknown, aeId: string): Promise<void> {
  await installKey(db);
  const m = (await db.adminExec.query<{ sub: string; principal: string; ws: string }>(
    `SELECT p.firebase_uid AS sub, p.id AS principal, e.workspace_id AS ws
       FROM public.accounting_entity_memberships x
       JOIN public.principals p ON p.id = x.principal_id AND p.status = 'active'
       JOIN public.accounting_entities e ON e.id = x.accounting_entity_id
      WHERE x.accounting_entity_id = $1 AND x.status = 'active'
      ORDER BY (x.role_code = 'owner') DESC, p.id LIMIT 1`, [aeId])).rows[0];
  if (!m) throw new Error("signTestSession: no active member");
  await installDbContext(conn as SqlExecutor, loadDbContextKey(process.env),
    { sub: m.sub, email: null, scope: "ENTITY", principal: m.principal, ae: aeId, ws: m.ws });
}

export async function signTestBootstrap(db: IsolatedDb, tx: SqlExecutor, sub: string, email: string): Promise<void> {
  await installKey(db);
  await installDbContext(tx, loadDbContextKey(process.env), { sub, email, scope: "BOOTSTRAP" });
}
