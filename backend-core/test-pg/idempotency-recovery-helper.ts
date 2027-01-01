/** Shared HTTP assertions for idempotency recovery of M38–M43 records (PR-A). */
import assert from "node:assert/strict";
import { createMizanBackendApp } from "../src/http/app.js";
import { createPgMembershipStore, createPgPersistencePort, type PgSessionRunner } from "../src/db/pg-repository.js";
import type { SqlExecutor } from "../src/db/pg-migrator.js";
import { RECOVERY_READ_PERMISSIONS, type RecoveryResourceKind } from "../src/http/idempotency-recovery.js";
import { hasPermission, type RoleCode } from "../src/security/permissions.js";
import type { TokenVerifier } from "../src/security/trusted-context.js";

export async function assertRecoveryContract(params: {
  readonly db: { readonly adminExec: SqlExecutor; readonly runner: PgSessionRunner };
  readonly verifier: TokenVerifier;
  readonly tokens: readonly string[];
  readonly aeId: string;
  readonly kind: RecoveryResourceKind;
  readonly table: string;
  /** Role that must have executed the stored command. */
  readonly actorRole: RoleCode;
  /** Nested record under data (or null for flat data) and its cost fields. */
  readonly record: string | null;
  readonly costFields: readonly string[];
  /** Role the record owner is moved to before recovery. */
  readonly downgradeTo?: RoleCode;
  /** Role the owner holds for the authorized checks, when the executing role cannot read costs. */
  readonly authorizedRole?: RoleCode;
}): Promise<void> {
  const { db, aeId } = params;
  const costFilter = params.costFields.length
    ? `AND ${params.record ? `i.response_body->'data'->'${params.record}'` : `i.response_body->'data'`}->>'${params.costFields[0]}' IS NOT NULL`
    : "";
  const found = await db.adminExec.query<{ idempotency_key: string; firebase_uid: string; principal_id: string }>(
    `SELECT i.idempotency_key, p.firebase_uid, p.id AS principal_id
       FROM public.idempotency_records i
       JOIN public.${params.table} t ON t.id = i.resource_id
       JOIN public.principals p ON p.id = i.actor_principal_id
       JOIN public.accounting_entity_memberships m ON m.principal_id = p.id AND m.accounting_entity_id = i.accounting_entity_id
      WHERE i.accounting_entity_id = $1 AND m.role_code = $2
        ${params.record ? `AND i.response_body->'data' ? '${params.record}'` : ""} ${costFilter}
      LIMIT 1`,
    [aeId, params.actorRole]
  );
  const stored = found.rows[0];
  assert.ok(stored, `${params.kind}: no stored command by ${params.actorRole}`);

  const tokenByUid = new Map<string, string>();
  for (const token of params.tokens) tokenByUid.set((await params.verifier.verifyBearerToken(token)).firebaseUid, token);
  const ownerToken = tokenByUid.get(stored.firebase_uid);
  assert.ok(ownerToken, `${params.kind}: no token for record owner`);

  const recover = async (token: string, predicate?: (role: RoleCode, permission: string) => boolean) => {
    const app = createMizanBackendApp({
      tokenVerifier: params.verifier,
      membershipStore: createPgMembershipStore(db.runner),
      persistence: createPgPersistencePort(db.runner),
      ...(predicate ? { recoveryPermissionPredicate: predicate } : {}),
    });
    const res = await app.request(`/api/v1/entities/${aeId}/idempotency/${encodeURIComponent(stored.idempotency_key)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return { status: res.status, json: (await res.json()) as { record?: { data?: Record<string, unknown> } } };
  };
  const fieldsOf = (json: { record?: { data?: Record<string, unknown> } }): Record<string, unknown> => {
    const data = json.record?.data ?? {};
    return (params.record ? data[params.record] : data) as Record<string, unknown>;
  };

  const setRole = (role: RoleCode) =>
    db.adminExec.query(
      `UPDATE public.accounting_entity_memberships SET role_code = $1 WHERE accounting_entity_id = $2 AND principal_id = $3`,
      [role, aeId, stored.principal_id]
    );
  if (params.authorizedRole) await setRole(params.authorizedRole);

  const allowed = await recover(ownerToken);
  assert.equal(allowed.status, 200, `${params.kind}: authorized owner recovers`);
  for (const field of params.costFields) assert.notEqual(fieldsOf(allowed.json)[field] ?? null, null, `${params.kind}.${field}`);

  for (const denied of RECOVERY_READ_PERMISSIONS[params.kind]) {
    const res = await recover(ownerToken, (role, permission) => permission !== denied && hasPermission(role, permission as never));
    assert.equal(res.status, 403, `${params.kind}: ${denied} is enforced by the HTTP handler`);
  }

  for (const token of params.tokens) {
    if (token === ownerToken) continue;
    assert.notEqual((await recover(token)).status, 200, `${params.kind}: another actor is refused`);
  }

  if (!params.downgradeTo) {
    if (params.authorizedRole) await setRole(params.actorRole);
    return;
  }
  await setRole(params.downgradeTo);
  try {
    const res = await recover(ownerToken);
    const readable = RECOVERY_READ_PERMISSIONS[params.kind].every((p) => hasPermission(params.downgradeTo!, p));
    assert.equal(res.status, readable ? 200 : 403, `${params.kind}: as ${params.downgradeTo}`);
    if (readable && !hasPermission(params.downgradeTo, "report.cost_margin.read")) {
      for (const field of params.costFields) assert.equal(fieldsOf(res.json)[field] ?? null, null, `${params.kind}.${field} redacted`);
    }
  } finally {
    await setRole(params.actorRole);
  }
}
