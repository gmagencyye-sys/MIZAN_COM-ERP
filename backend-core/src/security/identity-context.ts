import { AsyncLocalStorage } from "node:async_hooks";
import type { SqlExecutor } from "../db/pg-migrator.js";
import { installDbContext, loadDbContextKey, signForTransaction } from "./db-context.js";

interface Identity { sub?: string; email?: string | null }
const als = new AsyncLocalStorage<Identity>();

export function runWithIdentity<T>(fn: () => T): T {
  return als.run({}, fn);
}

export function setVerifiedIdentity(c: { firebaseUid: string; email?: string; emailVerified?: boolean }): void {
  const s = als.getStore();
  if (!s) return;
  s.sub = c.firebaseUid;
  s.email = c.emailVerified === true ? (c.email ?? null) : null;
}

const GUC = /^SELECT set_config\('app\.(accounting_entity_id|principal_id|workspace_id|firebase_uid|verified_email)', \$1, true\)$/;

/** Identity comes only from the verified token; principal and membership come from the database. */
export function bindIdentity(tx: SqlExecutor): SqlExecutor {
  const hint: { ae?: string; ws?: string } = {};

  async function sign(): Promise<void> {
    const id = als.getStore();
    if (!id?.sub) throw new Error("DB_CONTEXT_REQUIRED");
    const key = loadDbContextKey(process.env);
    const base = { sub: id.sub, email: id.email ?? null };
    const boot = await signForTransaction(tx, key, { ...base, scope: "BOOTSTRAP" });

    if (hint.ae) {
      const m = (await tx.query<{ principal_id: string; workspace_id: string }>(
        "SELECT principal_id, workspace_id FROM public.fn_ctx_resolve_entity($1,$2,$3)",
        [boot.payload, boot.sig, hint.ae])).rows[0];
      if (m) {
        return installDbContext(tx, key,
          { ...base, scope: "ENTITY", principal: m.principal_id, ae: hint.ae, ws: m.workspace_id });
      }
    }
    const p = (await tx.query<{ id: string; status: string }>(
      "SELECT id, status FROM public.fn_ctx_resolve_principal($1,$2)", [boot.payload, boot.sig])).rows[0];
    if (!p || p.status !== "active") return installDbContext(tx, key, { ...base, scope: "BOOTSTRAP" });
    // The bootstrap scope is only issued after PostgreSQL proves this is a new
    // entity created by an active workspace owner in the current transaction.
    if (hint.ae && hint.ws) {
      const allowed = (await tx.query<{ allowed: boolean }>(
        "SELECT mizan_auth.fn_ctx_entity_bootstrap_allowed($1,$2,$3,$4) AS allowed",
        [boot.payload, boot.sig, hint.ae, hint.ws]
      )).rows[0]?.allowed === true;
      if (allowed) {
        return installDbContext(tx, key, {
          ...base, scope: "ENTITY_BOOTSTRAP", principal: p.id, ae: hint.ae, ws: hint.ws,
        });
      }
    }
    return installDbContext(tx, key, { ...base, scope: "PRINCIPAL", principal: p.id, ws: hint.ws ?? null });
  }

  return {
    ...tx,
    async query<Row = Record<string, unknown>>(text: string, params?: readonly unknown[]) {
      const res = await tx.query<Row>(text, params);
      const guc = GUC.exec(text.trim())?.[1];
      if (guc) {
        const value = String(params?.[0] ?? "");
        if (guc === "firebase_uid" && value !== als.getStore()?.sub) throw new Error("DB_CONTEXT_REQUIRED");
        if (guc === "accounting_entity_id") hint.ae = value;
        if (guc === "workspace_id") hint.ws = value;
        await sign();
      }
      return res;
    },
  };
}

export function hasIdentityScope(): boolean {
  return als.getStore() !== undefined;
}
