import { createHmac } from "node:crypto";
import type { SqlExecutor } from "../db/pg-migrator.js";

/**
 * W0-B signer. The database verifies the exact text signed here (mizan_auth).
 * One operational context per transaction; onboarding may step BOOTSTRAP -> PRINCIPAL -> ENTITY.
 */
export interface DbContextKey {
  readonly kid: string;
  readonly key: Buffer;
}

export type DbContextClaims = { readonly sub: string; readonly email?: string | null } & (
  | { readonly scope: "BOOTSTRAP" }
  | { readonly scope: "PRINCIPAL"; readonly principal: string; readonly ws?: string | null }
  | { readonly scope: "ENTITY"; readonly principal: string; readonly ae: string; readonly ws: string }
  | { readonly scope: "ENTITY_BOOTSTRAP"; readonly principal: string; readonly ae: string; readonly ws: string }
);

export interface SignedDbContext {
  readonly payload: string;
  readonly sig: string;
}

export const DB_CONTEXT_TTL_SECONDS = 60;

export function loadDbContextKey(env: Record<string, string | undefined>): DbContextKey {
  const hex = env["MIZAN_DB_CONTEXT_KEY"]?.trim() ?? "";
  const kid = env["MIZAN_DB_CONTEXT_KEY_ID"]?.trim() ?? "";
  // messages name the variable only, never its value
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error("MIZAN_DB_CONTEXT_KEY must be 32 bytes of hex.");
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(kid)) throw new Error("MIZAN_DB_CONTEXT_KEY_ID is missing or invalid.");
  return { kid, key: Buffer.from(hex, "hex") };
}

export function signDbContext(
  key: DbContextKey,
  claims: DbContextClaims,
  tx: { readonly pid: number; readonly txs: string },
  nowSeconds: number = Math.floor(Date.now() / 1000)
): SignedDbContext {
  const payload = JSON.stringify({
    v: 1,
    kid: key.kid,
    ...claims,
    pid: tx.pid,
    txs: tx.txs,
    iat: nowSeconds,
    exp: nowSeconds + DB_CONTEXT_TTL_SECONDS,
  });
  return { payload, sig: createHmac("sha256", key.key).update(payload, "utf8").digest("hex") };
}

/** Binds to the current backend and transaction. Uses the database clock for iat/exp. */
export async function signForTransaction(
  tx: SqlExecutor,
  key: DbContextKey,
  claims: DbContextClaims
): Promise<SignedDbContext> {
  const res = await tx.query<{ pid: number; txs: string; now: string }>(
    `SELECT pg_backend_pid() AS pid,
            (extract(epoch FROM transaction_timestamp()) * 1000000)::bigint::text AS txs,
            floor(extract(epoch FROM clock_timestamp()))::bigint::text AS now`
  );
  const row = res.rows[0]!;
  return signDbContext(key, claims, { pid: Number(row.pid), txs: row.txs }, Number(row.now));
}

export async function installDbContext(tx: SqlExecutor, key: DbContextKey, claims: DbContextClaims): Promise<void> {
  const signed = await signForTransaction(tx, key, claims);
  await tx.query("SELECT set_config('app.ctx', $1, true), set_config('app.ctx_sig', $2, true)", [
    signed.payload,
    signed.sig,
  ]);
}
