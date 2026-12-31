import { createHash, randomUUID } from "node:crypto";
import { parseBigIntMinorString } from "../accounting/money-engine.js";
import { assertIdempotencyHashMatches, REQUEST_HASH_VERSION } from "../contracts/canonical-hash.js";
import {
  JournalOutputSchema,
  UnifiedPartyOutputSchema,
  type JournalOutput,
  type PartyLinkRole,
  type UnifiedPartyOutput,
} from "../contracts/e2-schemas.js";
import { attachInternalErrorDiagnostic, MizanApiError } from "../contracts/error-catalog.js";
import type { MizanE2PersistencePort } from "./e2-port.js";
import {
  assertIdempotencyActorMatches,
  extractActorPrincipalIdFromBody,
} from "./persistence-port.js";
import type { SqlExecutor } from "./pg-migrator.js";
import { withTenantAppTransaction, type PgSessionRunner } from "./pg-repository.js";

function normalizeIsoTs(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  const parsed = new Date(String(val));
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

function digestJson(obj: unknown): string {
  return createHash("sha256").update(JSON.stringify(obj), "utf8").digest("hex");
}

import { mapSitePgError } from "./pg-site-error.js";

function mapE2PgError(err: unknown): never {
  if (err instanceof MizanApiError) throw err;
  const pgErr = err as { code?: string; message?: string };
  const code = pgErr?.code ?? "";
  const throwMapped = (apiErr: MizanApiError): never => {
    throw attachInternalErrorDiagnostic(apiErr, err);
  };
  const siteErr = mapSitePgError(err);
  if (siteErr) throwMapped(siteErr);
  if (code === "23505") {
    throwMapped(
      new MizanApiError("CONFLICT", "A record with the same unique code or identifier already exists.", {
        conflict_reason: "UNIQUE_VIOLATION",
      })
    );
  }
  if (code === "23503") {
    throwMapped(
      new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Referenced resource was not found within the authorized entity scope.")
    );
  }
  if (code === "23514" || code === "22003" || code === "22P02") {
    throwMapped(new MizanApiError("VALIDATION_FAILED", "Submitted data violates structural validation rules."));
  }
  if (code === "42501") {
    throwMapped(new MizanApiError("FORBIDDEN", "Operation is not permitted for the current security context."));
  }
  if (code === "40001" || code === "40P01") {
    throwMapped(
      new MizanApiError("CONFLICT", "Concurrent modification detected; please retry safely.", {
        conflict_reason: "CONCURRENCY_CONFLICT",
      })
    );
  }
  return throwMapped(
    new MizanApiError("INTERNAL", "An unexpected internal error occurred.", {
      error_category: "INTERNAL",
    })
  );
}

async function lookupIdempotencyInTx(
  tx: SqlExecutor,
  aeId: string,
  key: string,
  currentActorId?: string
): Promise<{
  readonly requestHash: string;
  readonly requestHashVersion: number;
  readonly responseBody: Record<string, unknown>;
} | null> {
  const res = await tx.query<{
    request_hash: string;
    request_hash_version: number;
    actor_principal_id: string | null;
    session_principal_id: string | null;
    response_body: Record<string, unknown>;
  }>(
    `SELECT request_hash,
            request_hash_version,
            actor_principal_id,
            (public.fn_current_principal_id())::text AS session_principal_id,
            response_body
     FROM public.idempotency_records
     WHERE accounting_entity_id = $1 AND idempotency_key = $2
     LIMIT 1`,
    [aeId, key]
  );
  const row = res.rows[0];
  if (!row) return null;
  const effectiveActorId = currentActorId ?? row.session_principal_id;
  if (effectiveActorId) {
    assertIdempotencyActorMatches(
      row.actor_principal_id ?? extractActorPrincipalIdFromBody(row.response_body),
      effectiveActorId
    );
  }
  return {
    requestHash: row.request_hash,
    requestHashVersion: Number(row.request_hash_version),
    responseBody: row.response_body,
  };
}

async function saveIdempotencyInTx(
  tx: SqlExecutor,
  aeId: string,
  idempotencyKey: string,
  requestHash: string,
  resourceId: string,
  responseBody: Record<string, unknown>,
  actorPrincipalId?: string
): Promise<void> {
  const resolvedActorId = actorPrincipalId ?? extractActorPrincipalIdFromBody(responseBody);
  await tx.query(
    `INSERT INTO public.idempotency_records (
       accounting_entity_id, idempotency_key, request_hash, request_hash_version,
       state, resource_id, actor_principal_id, response_digest, response_body
     ) VALUES ($1,$2,$3,$4,'committed',$5,COALESCE($6::uuid, (public.fn_current_principal_id())::text::uuid),$7,$8::jsonb)`,
    [
      aeId,
      idempotencyKey,
      requestHash,
      REQUEST_HASH_VERSION,
      resourceId,
      resolvedActorId,
      digestJson(responseBody),
      JSON.stringify(responseBody),
    ]
  );
}

async function appendAudit(
  tx: SqlExecutor,
  params: {
    aeId: string;
    siteId: string | null;
    actorUserId: string;
    actorName: string;
    actorRole: string;
    action: string;
    entityTable: string;
    entityId: string;
    documentNumber: string;
    summary: string;
    requestId: string;
  }
): Promise<void> {
  await tx.query(
    `SELECT public.fn_append_audit_log($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::text,$7::text,$8::uuid,$9::text,$10::text,$11::text)`,
    [
      params.aeId,
      params.siteId,
      params.actorUserId,
      params.actorName,
      params.actorRole,
      params.action,
      params.entityTable,
      params.entityId,
      params.documentNumber,
      params.summary,
      params.requestId,
    ]
  );
}

async function resolveControlAccountAndCurrencyForLink(
  tx: SqlExecutor,
  aeId: string,
  role: PartyLinkRole,
  explicitAccountId: string | null | undefined
): Promise<{
  baseCurrencyCode: string;
  controlAccountId: string;
  arAccountId: string | null;
  apAccountId: string | null;
}> {
  const baseCurrRes = await tx.query<{ code: string }>(
    `SELECT code FROM public.currencies WHERE accounting_entity_id = $1 AND is_base = true LIMIT 1`,
    [aeId]
  );
  const baseCurrencyCode = baseCurrRes.rows[0]?.code;
  if (!baseCurrencyCode) {
    throw new MizanApiError(
      "CONFLICT",
      "Accounting entity must have a configured base currency before linking parties.",
      { conflict_reason: "BASE_CURRENCY_NOT_CONFIGURED" }
    );
  }

  const mapRes = await tx.query<{ mapping_key: string; account_id: string }>(
    `SELECT mapping_key, account_id FROM public.posting_maps WHERE accounting_entity_id = $1`,
    [aeId]
  );
  const maps = new Map<string, string>();
  for (const r of mapRes.rows) {
    maps.set(r.mapping_key, r.account_id);
  }

  if (explicitAccountId) {
    const accRes = await tx.query<{ is_postable: boolean; is_active: boolean }>(
      `SELECT is_postable, is_active FROM public.ledger_accounts WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
      [aeId, explicitAccountId]
    );
    if (!accRes.rows[0] || !accRes.rows[0].is_postable || !accRes.rows[0].is_active) {
      throw new MizanApiError(
        "VALIDATION_FAILED",
        "Specified control_account_id does not exist, is inactive, or is not postable."
      );
    }
  }

  const arDefault = maps.get("ar_control") ?? null;
  const apDefault = maps.get("ap_control") ?? null;
  const controlAccountId =
    explicitAccountId ??
    (role === "supplier" ? apDefault : arDefault);

  if (!controlAccountId) {
    throw new MizanApiError(
      "CONFLICT",
      `Posting map '${role === "supplier" ? "ap_control" : "ar_control"}' or explicit control_account_id is required to link party.`,
      { conflict_reason: "POSTING_MAP_MISSING" }
    );
  }

  return {
    baseCurrencyCode,
    controlAccountId,
    arAccountId: role === "customer" || role === "both" ? (explicitAccountId ?? arDefault ?? controlAccountId) : null,
    apAccountId: role === "supplier" || role === "both" ? (explicitAccountId ?? apDefault ?? controlAccountId) : null,
  };
}

function mapUnifiedPartyRow(r: Record<string, unknown>, aeId: string): UnifiedPartyOutput {
  return UnifiedPartyOutputSchema.parse({
    party_identity_id: String(r["party_identity_id"]),
    workspace_id: String(r["workspace_id"]),
    display_name: String(r["display_name"]),
    tax_number: r["tax_number"] ? String(r["tax_number"]) : null,
    phone: r["phone"] ? String(r["phone"]) : null,
    email: r["email"] ? String(r["email"]) : null,
    created_at_utc: normalizeIsoTs(r["created_at_utc"]),
    link_id: r["link_id"] ? String(r["link_id"]) : null,
    accounting_entity_id: aeId,
    party_role: r["party_kind"] ? (String(r["party_kind"]) as PartyLinkRole) : null,
    code: r["code"] ? String(r["code"]) : null,
    credit_limit_minor: r["credit_limit_minor"] !== undefined && r["credit_limit_minor"] !== null
      ? String(r["credit_limit_minor"])
      : "0",
    payment_terms_days: r["payment_terms_days"] !== undefined && r["payment_terms_days"] !== null
      ? Number(r["payment_terms_days"])
      : 0,
    control_account_id: r["control_account_id"] ? String(r["control_account_id"]) : null,
    notes: r["notes"] ? String(r["notes"]) : null,
    is_active: r["is_active"] !== undefined && r["is_active"] !== null ? Boolean(r["is_active"]) : null,
    version: r["version"] !== undefined && r["version"] !== null ? Number(r["version"]) : null,
  });
}

export function createPgE2PersistencePort(runner: PgSessionRunner): MizanE2PersistencePort {
  return {
    async listJournals({ ctx, activeOnly }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const res = await tx.query<Record<string, unknown>>(
            `SELECT id, accounting_entity_id, code, name, journal_type, is_active,
                    version::text, created_at_utc, updated_at_utc
             FROM public.journals
             WHERE accounting_entity_id = $1
               AND ($2::boolean = false OR is_active = true)
             ORDER BY code ASC`,
            [aeId, Boolean(activeOnly)]
          );
          return res.rows.map((r) =>
            JournalOutputSchema.parse({
              id: String(r["id"]),
              accounting_entity_id: String(r["accounting_entity_id"]),
              code: String(r["code"]),
              name: String(r["name"]),
              journal_type: String(r["journal_type"]),
              is_active: Boolean(r["is_active"]),
              version: Number(r["version"]),
              created_at_utc: normalizeIsoTs(r["created_at_utc"]),
              updated_at_utc: normalizeIsoTs(r["updated_at_utc"]),
            })
          );
        });
      } catch (err) {
        mapE2PgError(err);
      }
    },

    async createJournal({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(
          runner,
          aeId,
          async (tx) => {
            const existing = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, ctx.actor.user_id);
            if (existing) {
              assertIdempotencyHashMatches({
                storedHash: existing.requestHash,
                incomingHash: requestHash,
                requestHashVersion: existing.requestHashVersion,
              });
              return { statusCode: 200, body: existing.responseBody };
            }

            const journalId = randomUUID();
            const codeNorm = payload.code.trim().toUpperCase();
            const nameTrimmed = payload.name.trim();

            await tx.query(
              `INSERT INTO public.journals (
                 id, accounting_entity_id, code, name, journal_type, is_active, version,
                 created_by_user_id, created_by_name, created_at_utc,
                 updated_by_user_id, updated_by_name, updated_at_utc
               ) VALUES ($1,$2,$3,$4,$5,$6,1,$7,$8,$9,$7,$8,$9)`,
              [
                journalId,
                aeId,
                codeNorm,
                nameTrimmed,
                payload.journal_type,
                payload.is_active,
                ctx.actor.user_id,
                ctx.actor.display_name,
                nowUtcIso,
              ]
            );

            await appendAudit(tx, {
              aeId,
              siteId: ctx.entity.site_id,
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "journal.create",
              entityTable: "journals",
              entityId: journalId,
              documentNumber: codeNorm,
              summary: `Created named journal ${codeNorm} (${nameTrimmed}, type=${payload.journal_type})`,
              requestId: meta.request_id,
            });

            const data: JournalOutput = JournalOutputSchema.parse({
              id: journalId,
              accounting_entity_id: aeId,
              code: codeNorm,
              name: nameTrimmed,
              journal_type: payload.journal_type,
              is_active: payload.is_active,
              version: 1,
              created_at_utc: nowUtcIso,
              updated_at_utc: nowUtcIso,
            });

            const responseBody = {
              ok: true as const,
              command_id: commandId,
              resource_id: journalId,
              result_version: 1,
              operation_state: "SERVER_ACCEPTED" as const,
              data,
              meta,
            };
            await saveIdempotencyInTx(
              tx,
              aeId,
              idempotencyKey,
              requestHash,
              journalId,
              responseBody,
              ctx.actor.user_id
            );
            return { statusCode: 201, body: responseBody };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapE2PgError(err);
      }
    },

    async updateJournal({
      ctx,
      journalId,
      commandId,
      idempotencyKey,
      requestHash,
      expectedVersion,
      payload,
      nowUtcIso,
      meta,
    }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(
          runner,
          aeId,
          async (tx) => {
            const existing = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, ctx.actor.user_id);
            if (existing) {
              assertIdempotencyHashMatches({
                storedHash: existing.requestHash,
                incomingHash: requestHash,
                requestHashVersion: existing.requestHashVersion,
              });
              return { statusCode: 200, body: existing.responseBody };
            }

            const curRes = await tx.query<Record<string, unknown>>(
              `SELECT id, accounting_entity_id, code, name, journal_type, is_active,
                      version::text, created_at_utc, updated_at_utc
               FROM public.journals
               WHERE accounting_entity_id = $1 AND id = $2
               FOR UPDATE`,
              [aeId, journalId]
            );
            const cur = curRes.rows[0];
            if (!cur) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Journal not found in entity.", {
                resource_type: "journal",
              });
            }
            const curVersion = Number(cur["version"]);
            if (expectedVersion !== undefined && curVersion !== expectedVersion) {
              throw new MizanApiError(
                "CONFLICT",
                `Version conflict: expected ${expectedVersion}, actual ${curVersion}.`,
                { conflict_reason: "VERSION_CONFLICT" }
              );
            }

            const nextName = payload.name !== undefined ? payload.name.trim() : String(cur["name"]);
            const nextType = payload.journal_type ?? String(cur["journal_type"]);
            const nextActive = payload.is_active ?? Boolean(cur["is_active"]);
            const nextVersion = curVersion + 1;

            await tx.query(
              `UPDATE public.journals
               SET name = $3, journal_type = $4, is_active = $5, version = $6,
                   updated_by_user_id = $7, updated_by_name = $8, updated_at_utc = $9
               WHERE accounting_entity_id = $1 AND id = $2`,
              [
                aeId,
                journalId,
                nextName,
                nextType,
                nextActive,
                nextVersion,
                ctx.actor.user_id,
                ctx.actor.display_name,
                nowUtcIso,
              ]
            );

            await appendAudit(tx, {
              aeId,
              siteId: ctx.entity.site_id,
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "journal.update",
              entityTable: "journals",
              entityId: journalId,
              documentNumber: String(cur["code"]),
              summary: `Updated journal ${String(cur["code"])} (v${nextVersion})`,
              requestId: meta.request_id,
            });

            const data = JournalOutputSchema.parse({
              id: journalId,
              accounting_entity_id: aeId,
              code: String(cur["code"]),
              name: nextName,
              journal_type: nextType,
              is_active: nextActive,
              version: nextVersion,
              created_at_utc: normalizeIsoTs(cur["created_at_utc"]),
              updated_at_utc: nowUtcIso,
            });

            const responseBody = {
              ok: true as const,
              command_id: commandId,
              resource_id: journalId,
              result_version: nextVersion,
              operation_state: "SERVER_ACCEPTED" as const,
              data,
              meta,
            };
            await saveIdempotencyInTx(
              tx,
              aeId,
              idempotencyKey,
              requestHash,
              journalId,
              responseBody,
              ctx.actor.user_id
            );
            return { statusCode: 200, body: responseBody };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapE2PgError(err);
      }
    },

    async listUnifiedParties({ ctx, roleFilter, search }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const searchLike = search?.trim() ? `%${search.trim().toLowerCase()}%` : null;
          const res = await tx.query<Record<string, unknown>>(
            `SELECT wpi.id AS party_identity_id,
                    wpi.workspace_id,
                    wpi.display_name,
                    wpi.tax_identifier AS tax_number,
                    wpi.phone,
                    wpi.email,
                    wpi.created_at_utc,
                    pl.id AS link_id,
                    pl.party_kind,
                    pl.code,
                    pl.credit_limit_minor::text,
                    pl.payment_terms_days,
                    pl.control_account_id,
                    pl.notes,
                    pl.is_active,
                    pl.version::text
             FROM public.workspace_party_identities wpi
             LEFT JOIN public.accounting_entity_party_links pl
               ON pl.workspace_party_id = wpi.id
              AND pl.accounting_entity_id = $1
             WHERE (
               $2::text IS NULL
               OR ($2 = 'unlinked' AND pl.id IS NULL)
               OR ($2 = 'customer' AND pl.party_kind IN ('customer', 'both'))
               OR ($2 = 'supplier' AND pl.party_kind IN ('supplier', 'both'))
               OR ($2 = 'both' AND pl.party_kind = 'both')
             )
               AND (
                 $3::text IS NULL
                 OR LOWER(wpi.display_name) LIKE $3
                 OR LOWER(COALESCE(pl.code, '')) LIKE $3
                 OR LOWER(COALESCE(wpi.tax_identifier, '')) LIKE $3
                 OR LOWER(COALESCE(wpi.email, '')) LIKE $3
               )
             ORDER BY wpi.display_name ASC`,
            [aeId, roleFilter ?? null, searchLike]
          );
          return res.rows.map((r) => mapUnifiedPartyRow(r, aeId));
        });
      } catch (err) {
        mapE2PgError(err);
      }
    },

    async createUnifiedParty({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(
          runner,
          aeId,
          async (tx) => {
            const existing = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, ctx.actor.user_id);
            if (existing) {
              assertIdempotencyHashMatches({
                storedHash: existing.requestHash,
                incomingHash: requestHash,
                requestHashVersion: existing.requestHashVersion,
              });
              return { statusCode: 200, body: existing.responseBody };
            }

            const creditLimit = parseBigIntMinorString(payload.credit_limit_minor, "credit_limit_minor");
            if (creditLimit < 0n) {
              throw new MizanApiError("VALIDATION_FAILED", "credit_limit_minor cannot be negative.");
            }

            const identRes = await tx.query<{ id: string }>(
              `SELECT public.fn_upsert_workspace_party_identity($1::uuid, NULL::uuid, $2::text, $3::text, $4::text, $5::text) AS id`,
              [
                aeId,
                payload.display_name.trim(),
                payload.tax_number?.trim() || null,
                payload.phone?.trim() || null,
                payload.email?.trim() || null,
              ]
            );
            const partyIdentityId = identRes.rows[0]!.id;

            let linkId: string | null = null;
            if (payload.link_role) {
              const linkCfg = await resolveControlAccountAndCurrencyForLink(
                tx,
                aeId,
                payload.link_role,
                payload.control_account_id
              );
              linkId = randomUUID();
              const linkCode = payload.code?.trim() || `PTY-${partyIdentityId.slice(0, 8).toUpperCase()}`;
              await tx.query(
                `INSERT INTO public.accounting_entity_party_links (
                   id, accounting_entity_id, workspace_party_id, party_kind, code,
                   credit_limit_minor, currency_code, control_account_id,
                   ar_account_id, ap_account_id, payment_terms_days, notes,
                   is_active, version, created_at_utc, updated_at_utc
                 ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,true,1,$13,$13)`,
                [
                  linkId,
                  aeId,
                  partyIdentityId,
                  payload.link_role,
                  linkCode,
                  creditLimit.toString(),
                  linkCfg.baseCurrencyCode,
                  linkCfg.controlAccountId,
                  linkCfg.arAccountId,
                  linkCfg.apAccountId,
                  payload.payment_terms_days,
                  payload.notes ?? null,
                  nowUtcIso,
                ]
              );
            }

            await appendAudit(tx, {
              aeId,
              siteId: ctx.entity.site_id,
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "party_identity.create",
              entityTable: "workspace_party_identities",
              entityId: partyIdentityId,
              documentNumber: payload.code?.trim() || partyIdentityId.slice(0, 8),
              summary: `Created unified party ${payload.display_name.trim()}${payload.link_role ? ` (linked as ${payload.link_role})` : ""}`,
              requestId: meta.request_id,
            });

            const outRes = await tx.query<Record<string, unknown>>(
              `SELECT wpi.id AS party_identity_id,
                      wpi.workspace_id,
                      wpi.display_name,
                      wpi.tax_identifier AS tax_number,
                      wpi.phone,
                      wpi.email,
                      wpi.created_at_utc,
                      pl.id AS link_id,
                      pl.party_kind,
                      pl.code,
                      pl.credit_limit_minor::text,
                      pl.payment_terms_days,
                      pl.control_account_id,
                      pl.notes,
                      pl.is_active,
                      pl.version::text
               FROM public.workspace_party_identities wpi
               LEFT JOIN public.accounting_entity_party_links pl
                 ON pl.workspace_party_id = wpi.id
                AND pl.accounting_entity_id = $1
               WHERE wpi.id = $2
               LIMIT 1`,
              [aeId, partyIdentityId]
            );
            const data = mapUnifiedPartyRow(outRes.rows[0]!, aeId);

            const responseBody = {
              ok: true as const,
              command_id: commandId,
              resource_id: partyIdentityId,
              result_version: data.version ?? 1,
              operation_state: "SERVER_ACCEPTED" as const,
              data,
              meta,
            };
            await saveIdempotencyInTx(
              tx,
              aeId,
              idempotencyKey,
              requestHash,
              partyIdentityId,
              responseBody,
              ctx.actor.user_id
            );
            return { statusCode: 201, body: responseBody };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapE2PgError(err);
      }
    },

    async updateUnifiedParty({
      ctx,
      partyIdentityId,
      commandId,
      idempotencyKey,
      requestHash,
      expectedVersion,
      payload,
      nowUtcIso,
      meta,
    }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(
          runner,
          aeId,
          async (tx) => {
            const existing = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, ctx.actor.user_id);
            if (existing) {
              assertIdempotencyHashMatches({
                storedHash: existing.requestHash,
                incomingHash: requestHash,
                requestHashVersion: existing.requestHashVersion,
              });
              return { statusCode: 200, body: existing.responseBody };
            }

            const curIdentRes = await tx.query<Record<string, unknown>>(
              `SELECT id, workspace_id, display_name, tax_identifier AS tax_number, phone, email
               FROM public.workspace_party_identities
               WHERE id = $1
               LIMIT 1`,
              [partyIdentityId]
            );
            const curIdent = curIdentRes.rows[0];
            if (!curIdent) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Unified party identity not found in workspace.", {
                resource_type: "party_identity",
              });
            }

            const nextDisplayName =
              payload.display_name !== undefined ? payload.display_name.trim() : String(curIdent["display_name"]);
            const nextTax =
              payload.tax_number !== undefined
                ? payload.tax_number?.trim() || null
                : curIdent["tax_number"]
                ? String(curIdent["tax_number"])
                : null;
            const nextPhone =
              payload.phone !== undefined
                ? payload.phone?.trim() || null
                : curIdent["phone"]
                ? String(curIdent["phone"])
                : null;
            const nextEmail =
              payload.email !== undefined
                ? payload.email?.trim() || null
                : curIdent["email"]
                ? String(curIdent["email"])
                : null;

            await tx.query(
              `SELECT public.fn_upsert_workspace_party_identity($1::uuid, $2::uuid, $3::text, $4::text, $5::text, $6::text)`,
              [aeId, partyIdentityId, nextDisplayName, nextTax, nextPhone, nextEmail]
            );

            const touchesLink =
              payload.link_role !== undefined ||
              payload.code !== undefined ||
              payload.credit_limit_minor !== undefined ||
              payload.payment_terms_days !== undefined ||
              payload.control_account_id !== undefined ||
              payload.notes !== undefined ||
              payload.is_active !== undefined;

            if (touchesLink) {
              const curLinkRes = await tx.query<Record<string, unknown>>(
                `SELECT id, party_kind, code, credit_limit_minor::text, payment_terms_days,
                        control_account_id, ar_account_id, ap_account_id, notes, is_active, version::text
                 FROM public.accounting_entity_party_links
                 WHERE accounting_entity_id = $1 AND workspace_party_id = $2
                 FOR UPDATE`,
                [aeId, partyIdentityId]
              );
              const curLink = curLinkRes.rows[0];
              if (!curLink) {
                if (!payload.link_role) {
                  throw new MizanApiError(
                    "VALIDATION_FAILED",
                    "link_role is required when linking an unlinked workspace party to this accounting entity."
                  );
                }
                const linkCfg = await resolveControlAccountAndCurrencyForLink(
                  tx,
                  aeId,
                  payload.link_role,
                  payload.control_account_id
                );
                const newLinkId = randomUUID();
                const linkCode = payload.code?.trim() || `PTY-${partyIdentityId.slice(0, 8).toUpperCase()}`;
                const creditLimit = payload.credit_limit_minor
                  ? parseBigIntMinorString(payload.credit_limit_minor, "credit_limit_minor")
                  : 0n;
                if (creditLimit < 0n) {
                  throw new MizanApiError("VALIDATION_FAILED", "credit_limit_minor cannot be negative.");
                }
                await tx.query(
                  `INSERT INTO public.accounting_entity_party_links (
                     id, accounting_entity_id, workspace_party_id, party_kind, code,
                     credit_limit_minor, currency_code, control_account_id,
                     ar_account_id, ap_account_id, payment_terms_days, notes,
                     is_active, version, created_at_utc, updated_at_utc
                   ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,1,$14,$14)`,
                  [
                    newLinkId,
                    aeId,
                    partyIdentityId,
                    payload.link_role,
                    linkCode,
                    creditLimit.toString(),
                    linkCfg.baseCurrencyCode,
                    linkCfg.controlAccountId,
                    linkCfg.arAccountId,
                    linkCfg.apAccountId,
                    payload.payment_terms_days ?? 0,
                    payload.notes ?? null,
                    payload.is_active ?? true,
                    nowUtcIso,
                  ]
                );
              } else {
                const curVersion = Number(curLink["version"]);
                if (expectedVersion !== undefined && curVersion !== expectedVersion) {
                  throw new MizanApiError(
                    "CONFLICT",
                    `Version conflict: expected ${expectedVersion}, actual ${curVersion}.`,
                    { conflict_reason: "VERSION_CONFLICT" }
                  );
                }
                const nextRole = (payload.link_role ?? String(curLink["party_kind"])) as PartyLinkRole;
                const nextCode = payload.code !== undefined ? payload.code.trim() : String(curLink["code"]);
                const nextCredit =
                  payload.credit_limit_minor !== undefined
                    ? parseBigIntMinorString(payload.credit_limit_minor, "credit_limit_minor")
                    : BigInt(String(curLink["credit_limit_minor"]));
                if (nextCredit < 0n) {
                  throw new MizanApiError("VALIDATION_FAILED", "credit_limit_minor cannot be negative.");
                }
                const nextTerms = payload.payment_terms_days ?? Number(curLink["payment_terms_days"] ?? 0);
                const nextNotes =
                  payload.notes !== undefined
                    ? payload.notes
                    : curLink["notes"]
                    ? String(curLink["notes"])
                    : null;
                const nextActive = payload.is_active ?? Boolean(curLink["is_active"]);
                let nextControlAcc = String(curLink["control_account_id"]);
                let nextArAcc = curLink["ar_account_id"] ? String(curLink["ar_account_id"]) : null;
                let nextApAcc = curLink["ap_account_id"] ? String(curLink["ap_account_id"]) : null;

                if (payload.control_account_id !== undefined && payload.control_account_id !== null) {
                  const linkCfg = await resolveControlAccountAndCurrencyForLink(
                    tx,
                    aeId,
                    nextRole,
                    payload.control_account_id
                  );
                  nextControlAcc = linkCfg.controlAccountId;
                  nextArAcc = linkCfg.arAccountId;
                  nextApAcc = linkCfg.apAccountId;
                } else if (payload.link_role !== undefined) {
                  const linkCfg = await resolveControlAccountAndCurrencyForLink(tx, aeId, nextRole, null);
                  nextControlAcc = linkCfg.controlAccountId;
                  nextArAcc = linkCfg.arAccountId;
                  nextApAcc = linkCfg.apAccountId;
                }

                await tx.query(
                  `UPDATE public.accounting_entity_party_links
                   SET party_kind = $3,
                       code = $4,
                       credit_limit_minor = $5,
                       control_account_id = $6,
                       ar_account_id = $7,
                       ap_account_id = $8,
                       payment_terms_days = $9,
                       notes = $10,
                       is_active = $11,
                       version = $12,
                       updated_at_utc = $13
                   WHERE accounting_entity_id = $1 AND id = $2`,
                  [
                    aeId,
                    String(curLink["id"]),
                    nextRole,
                    nextCode,
                    nextCredit.toString(),
                    nextControlAcc,
                    nextArAcc,
                    nextApAcc,
                    nextTerms,
                    nextNotes,
                    nextActive,
                    curVersion + 1,
                    nowUtcIso,
                  ]
                );
              }
            }

            await appendAudit(tx, {
              aeId,
              siteId: ctx.entity.site_id,
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "party_identity.update",
              entityTable: "workspace_party_identities",
              entityId: partyIdentityId,
              documentNumber: payload.code?.trim() || partyIdentityId.slice(0, 8),
              summary: `Updated unified party ${nextDisplayName}`,
              requestId: meta.request_id,
            });

            const outRes = await tx.query<Record<string, unknown>>(
              `SELECT wpi.id AS party_identity_id,
                      wpi.workspace_id,
                      wpi.display_name,
                      wpi.tax_identifier AS tax_number,
                      wpi.phone,
                      wpi.email,
                      wpi.created_at_utc,
                      pl.id AS link_id,
                      pl.party_kind,
                      pl.code,
                      pl.credit_limit_minor::text,
                      pl.payment_terms_days,
                      pl.control_account_id,
                      pl.notes,
                      pl.is_active,
                      pl.version::text
               FROM public.workspace_party_identities wpi
               LEFT JOIN public.accounting_entity_party_links pl
                 ON pl.workspace_party_id = wpi.id
                AND pl.accounting_entity_id = $1
               WHERE wpi.id = $2
               LIMIT 1`,
              [aeId, partyIdentityId]
            );
            const data = mapUnifiedPartyRow(outRes.rows[0]!, aeId);

            const responseBody = {
              ok: true as const,
              command_id: commandId,
              resource_id: partyIdentityId,
              result_version: data.version ?? 1,
              operation_state: "SERVER_ACCEPTED" as const,
              data,
              meta,
            };
            await saveIdempotencyInTx(
              tx,
              aeId,
              idempotencyKey,
              requestHash,
              partyIdentityId,
              responseBody,
              ctx.actor.user_id
            );
            return { statusCode: 200, body: responseBody };
          },
          ctx.actor.user_id
        );
      } catch (err) {
        mapE2PgError(err);
      }
    },
  };
}
