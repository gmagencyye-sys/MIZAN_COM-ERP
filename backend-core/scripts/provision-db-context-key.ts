import { randomBytes } from "node:crypto";
import { chmod, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Pool } from "pg";
import { hardenPostgresConnectionString } from "../src/db/pg-connection-url.js";

/** Provision a W0-B signing key without printing its value. */
async function main(): Promise<void> {
  const databaseUrl = process.env["DATABASE_MIGRATOR_URL"]?.trim();
  if (!databaseUrl) throw new Error("DATABASE_MIGRATOR_URL is required.");
  const parsed = new URL(databaseUrl);
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("DATABASE_MIGRATOR_URL must use postgres:// or postgresql://.");
  }

  const key = randomBytes(32);
  const kid = `w0b-${randomBytes(12).toString("hex")}`;
  const target = resolve(process.env["MIZAN_DB_CONTEXT_KEY_FILE"]?.trim() || ".secrets/mizan-db-context-key.env");
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  await chmod(dirname(target), 0o700);
  let fileCreated = false;
  const pool = new Pool({ connectionString: hardenPostgresConnectionString(databaseUrl), max: 1, connectionTimeoutMillis: 10_000 });
  try {
    await writeFile(
      target,
      `MIZAN_DB_CONTEXT_KEY=${key.toString("hex")}\nMIZAN_DB_CONTEXT_KEY_ID=${kid}\n`,
      { flag: "wx", mode: 0o600 }
    );
    fileCreated = true;
    await chmod(target, 0o600);
    await pool.query(
      `INSERT INTO mizan_auth.signing_keys (kid, key, not_before, not_after)
       VALUES ($1, $2, clock_timestamp(), clock_timestamp() + interval '10 years')`,
      [kid, key]
    );
    process.stdout.write(`W0-B signing key provisioned. Secure env file: ${target}\n`);
  } catch {
    if (fileCreated) await rm(target, { force: true });
    throw new Error("Provisioning failed; no key value or database error details were emitted.");
  } finally {
    key.fill(0);
    await pool.end();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error && /DATABASE_MIGRATOR_URL/.test(error.message)
    ? error.message
    : "Check DATABASE_MIGRATOR_URL, migration 0034, and secure file permissions.";
  process.stderr.write(`W0-B key provisioning failed: ${message}\n`);
  process.exitCode = 1;
});
