import { Pool } from "pg";
import { hardenPostgresConnectionString } from "./db/pg-connection-url.js";
import {
  DEFAULT_MIGRATIONS_DIR,
  runForwardOnlyMigrations,
  type SqlExecutor,
} from "./db/pg-migrator.js";

/**
 * MIZAN ERP — Standalone Forward-Only PostgreSQL Migration Runner CLI (ADR-023 / Zero-Billing Staging)
 *
 * Compiled directly by `tsc` to `dist/migrate.js` alongside `dist/db/migrations/*.sql`,
 * enabling execution in production/staging Docker images without `tsx` or devDependencies:
 *   DATABASE_MIGRATOR_URL="postgresql://..." node dist/migrate.js
 *
 * Security Guarantees:
 * - Reads DATABASE_MIGRATOR_URL EXCLUSIVELY (never falls back to runtime DATABASE_URL).
 * - Uses a single pinned pg.PoolClient session across all migrations so BEGIN / COMMIT stay atomic.
 * - Never prints connection strings, credentials, or passwords in stdout/stderr.
 * - Honors standard SSL query parameters (e.g. ?sslmode=require for Neon / Cloud SQL).
 */
async function main(): Promise<void> {
  const rawUrl = process.env["DATABASE_MIGRATOR_URL"]?.trim() ?? "";
  if (!rawUrl) {
    process.stderr.write(
      JSON.stringify({
        event: "mizan_migrate_failed",
        error: "DATABASE_MIGRATOR_URL is required (runtime DATABASE_URL is intentionally NOT used as fallback).",
      }) + "\n"
    );
    process.exit(1);
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    process.stderr.write(
      JSON.stringify({
        event: "mizan_migrate_failed",
        error: "DATABASE_MIGRATOR_URL must be a valid postgres:// or postgresql:// URI.",
      }) + "\n"
    );
    process.exit(1);
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    process.stderr.write(
      JSON.stringify({
        event: "mizan_migrate_failed",
        error: "DATABASE_MIGRATOR_URL protocol must be postgres:// or postgresql://.",
      }) + "\n"
    );
    process.exit(1);
  }

  const pool = new Pool({
    connectionString: hardenPostgresConnectionString(rawUrl),
    max: 1,
    connectionTimeoutMillis: 15_000,
    idleTimeoutMillis: 10_000,
  });

  const client = await pool.connect();
  try {
    const executor: SqlExecutor = {
      async query(text, params) {
        const res = await client.query(text, params ? [...params] : undefined);
        return { rows: res.rows, rowCount: res.rowCount };
      },
      async exec(sql) {
        await client.query(sql);
      },
    };

    const applied = await runForwardOnlyMigrations(executor, DEFAULT_MIGRATIONS_DIR);
    const newlyApplied = applied.filter((m) => m.newlyApplied);
    const alreadyApplied = applied.filter((m) => !m.newlyApplied);

    process.stdout.write(
      JSON.stringify({
        event: "mizan_migrate_succeeded",
        total_migrations: applied.length,
        newly_applied_count: newlyApplied.length,
        already_applied_count: alreadyApplied.length,
        migrations: applied.map((m) => ({
          filename: m.filename,
          sha256: m.sha256,
          newly_applied: m.newlyApplied,
        })),
      }) + "\n"
    );
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err: unknown) => {
  const safeMsg = err instanceof Error ? err.message : String(err);
  process.stderr.write(
    JSON.stringify({
      event: "mizan_migrate_failed",
      error: safeMsg.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, "[REDACTED_URI]"),
    }) + "\n"
  );
  process.exit(1);
});
