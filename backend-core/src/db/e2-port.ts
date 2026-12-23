import { randomUUID } from "node:crypto";
import { parseBigIntMinorString } from "../accounting/money-engine.js";
import { assertIdempotencyHashMatches, REQUEST_HASH_VERSION } from "../contracts/canonical-hash.js";
import {
  JournalOutputSchema,
  UnifiedPartyOutputSchema,
  type CreateJournalPayload,
  type CreateUnifiedPartyPayload,
  type JournalOutput,
  type PartyLinkRole,
  type UnifiedPartyOutput,
  type UpdateJournalPayload,
  type UpdateUnifiedPartyPayload,
} from "../contracts/e2-schemas.js";
import { MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";
import type { TrustedRequestContext } from "../security/trusted-context.js";
import {
  assertIdempotencyActorMatches,
  extractActorPrincipalIdFromBody,
  type BackendCoreRepository,
  type CommandExecutionResult,
} from "./persistence-port.js";

export interface MizanE2PersistencePort {
  listJournals(params: {
    readonly ctx: TrustedRequestContext;
    readonly activeOnly?: boolean;
  }): Promise<readonly JournalOutput[]>;

  createJournal(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: CreateJournalPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  updateJournal(params: {
    readonly ctx: TrustedRequestContext;
    readonly journalId: string;
    readonly commandId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly expectedVersion?: number;
    readonly payload: UpdateJournalPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  listUnifiedParties(params: {
    readonly ctx: TrustedRequestContext;
    readonly roleFilter?: PartyLinkRole | "unlinked";
    readonly search?: string;
  }): Promise<readonly UnifiedPartyOutput[]>;

  createUnifiedParty(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: CreateUnifiedPartyPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  updateUnifiedParty(params: {
    readonly ctx: TrustedRequestContext;
    readonly partyIdentityId: string;
    readonly commandId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly expectedVersion?: number;
    readonly payload: UpdateUnifiedPartyPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;
}

interface StoredPartyIdentityRecord {
  party_identity_id: string;
  workspace_id: string;
  display_name: string;
  tax_number: string | null;
  phone: string | null;
  email: string | null;
  created_at_utc: string;
}

interface StoredEntityPartyLinkRecord {
  link_id: string;
  accounting_entity_id: string;
  party_identity_id: string;
  party_role: PartyLinkRole;
  code: string;
  credit_limit_minor: string;
  payment_terms_days: number;
  control_account_id: string | null;
  notes: string | null;
  is_active: boolean;
  version: number;
}

export function createInMemoryE2PersistencePort(repo: BackendCoreRepository): MizanE2PersistencePort {
  const journals = repo.journals ?? new Map<string, JournalOutput>();
  const partyIdentities = new Map<string, StoredPartyIdentityRecord>();
  const partyLinksByAeAndIdentity = new Map<string, StoredEntityPartyLinkRecord>();

  function toUnifiedPartyOutput(
    ident: StoredPartyIdentityRecord,
    aeId: string
  ): UnifiedPartyOutput {
    const link = partyLinksByAeAndIdentity.get(`${aeId}|${ident.party_identity_id}`) ?? null;
    return UnifiedPartyOutputSchema.parse({
      party_identity_id: ident.party_identity_id,
      workspace_id: ident.workspace_id,
      display_name: ident.display_name,
      tax_number: ident.tax_number,
      phone: ident.phone,
      email: ident.email,
      created_at_utc: ident.created_at_utc,
      link_id: link ? link.link_id : null,
      accounting_entity_id: aeId,
      party_role: link ? link.party_role : null,
      code: link ? link.code : null,
      credit_limit_minor: link ? link.credit_limit_minor : "0",
      payment_terms_days: link ? link.payment_terms_days : 0,
      control_account_id: link ? link.control_account_id : null,
      notes: link ? link.notes : null,
      is_active: link ? link.is_active : null,
      version: link ? link.version : null,
    });
  }

  return {
    async listJournals({ ctx, activeOnly }) {
      const aeId = ctx.entity.accounting_entity_id;
      return Array.from(journals.values())
        .filter((j) => j.accounting_entity_id === aeId && (!activeOnly || j.is_active))
        .sort((a, b) => a.code.localeCompare(b.code));
    },

    async createJournal({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const idemKey = `${aeId}|${idempotencyKey}`;
      const existing = repo.idempotencyRecords.get(idemKey);
      if (existing) {
        assertIdempotencyActorMatches(
          existing.actorPrincipalId ?? extractActorPrincipalIdFromBody(existing.responseBody),
          ctx.actor.user_id
        );
        assertIdempotencyHashMatches({
          storedHash: existing.requestHash,
          incomingHash: requestHash,
          requestHashVersion: existing.requestHashVersion,
        });
        return { statusCode: 200, body: existing.responseBody };
      }

      const codeNorm = payload.code.trim().toUpperCase();
      for (const j of journals.values()) {
        if (j.accounting_entity_id === aeId && j.code.toUpperCase() === codeNorm) {
          throw new MizanApiError("CONFLICT", `Journal code '${codeNorm}' already exists in this entity.`, {
            conflict_reason: "UNIQUE_VIOLATION",
          });
        }
      }

      const journal = JournalOutputSchema.parse({
        id: randomUUID(),
        accounting_entity_id: aeId,
        code: codeNorm,
        name: payload.name.trim(),
        journal_type: payload.journal_type,
        is_active: payload.is_active,
        version: 1,
        created_at_utc: nowUtcIso,
        updated_at_utc: nowUtcIso,
      });
      journals.set(journal.id, journal);

      const responseBody = {
        ok: true as const,
        command_id: commandId,
        resource_id: journal.id,
        result_version: 1,
        operation_state: "SERVER_ACCEPTED" as const,
        data: journal,
        meta,
      };
      repo.idempotencyRecords.set(idemKey, {
        accountingEntityId: aeId,
        key: idempotencyKey,
        requestHash,
        requestHashVersion: REQUEST_HASH_VERSION,
        resourceId: journal.id,
        actorPrincipalId: ctx.actor.user_id,
        responseBody,
      });
      return { statusCode: 201, body: responseBody };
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
      const idemKey = `${aeId}|${idempotencyKey}`;
      const existing = repo.idempotencyRecords.get(idemKey);
      if (existing) {
        assertIdempotencyActorMatches(
          existing.actorPrincipalId ?? extractActorPrincipalIdFromBody(existing.responseBody),
          ctx.actor.user_id
        );
        assertIdempotencyHashMatches({
          storedHash: existing.requestHash,
          incomingHash: requestHash,
          requestHashVersion: existing.requestHashVersion,
        });
        return { statusCode: 200, body: existing.responseBody };
      }

      const cur = journals.get(journalId);
      if (!cur || cur.accounting_entity_id !== aeId) {
        throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Journal not found in entity.", {
          resource_type: "journal",
        });
      }
      if (expectedVersion !== undefined && cur.version !== expectedVersion) {
        throw new MizanApiError(
          "CONFLICT",
          `Version conflict: expected ${expectedVersion}, actual ${cur.version}.`,
          { conflict_reason: "VERSION_CONFLICT" }
        );
      }

      const updated = JournalOutputSchema.parse({
        ...cur,
        name: payload.name !== undefined ? payload.name.trim() : cur.name,
        journal_type: payload.journal_type ?? cur.journal_type,
        is_active: payload.is_active ?? cur.is_active,
        version: cur.version + 1,
        updated_at_utc: nowUtcIso,
      });
      journals.set(updated.id, updated);

      const responseBody = {
        ok: true as const,
        command_id: commandId,
        resource_id: updated.id,
        result_version: updated.version,
        operation_state: "SERVER_ACCEPTED" as const,
        data: updated,
        meta,
      };
      repo.idempotencyRecords.set(idemKey, {
        accountingEntityId: aeId,
        key: idempotencyKey,
        requestHash,
        requestHashVersion: REQUEST_HASH_VERSION,
        resourceId: updated.id,
        actorPrincipalId: ctx.actor.user_id,
        responseBody,
      });
      return { statusCode: 200, body: responseBody };
    },

    async listUnifiedParties({ ctx, roleFilter, search }) {
      const aeId = ctx.entity.accounting_entity_id;
      const wsId = ctx.workspaceId;
      const needle = search?.trim().toLowerCase() ?? "";
      return Array.from(partyIdentities.values())
        .filter((p) => p.workspace_id === wsId)
        .map((p) => toUnifiedPartyOutput(p, aeId))
        .filter((row) => {
          if (roleFilter === "unlinked") {
            if (row.link_id !== null) return false;
          } else if (roleFilter === "customer") {
            if (row.party_role !== "customer" && row.party_role !== "both") return false;
          } else if (roleFilter === "supplier") {
            if (row.party_role !== "supplier" && row.party_role !== "both") return false;
          } else if (roleFilter === "both") {
            if (row.party_role !== "both") return false;
          }
          if (needle) {
            const hay = `${row.display_name} ${row.code ?? ""} ${row.tax_number ?? ""} ${row.email ?? ""}`.toLowerCase();
            if (!hay.includes(needle)) return false;
          }
          return true;
        })
        .sort((a, b) => a.display_name.localeCompare(b.display_name));
    },

    async createUnifiedParty({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const wsId = ctx.workspaceId;
      const idemKey = `${aeId}|${idempotencyKey}`;
      const existing = repo.idempotencyRecords.get(idemKey);
      if (existing) {
        assertIdempotencyActorMatches(
          existing.actorPrincipalId ?? extractActorPrincipalIdFromBody(existing.responseBody),
          ctx.actor.user_id
        );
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

      const ident: StoredPartyIdentityRecord = {
        party_identity_id: randomUUID(),
        workspace_id: wsId,
        display_name: payload.display_name.trim(),
        tax_number: payload.tax_number?.trim() || null,
        phone: payload.phone?.trim() || null,
        email: payload.email?.trim() || null,
        created_at_utc: nowUtcIso,
      };
      partyIdentities.set(ident.party_identity_id, ident);

      if (payload.link_role) {
        const code = payload.code?.trim() || `PTY-${ident.party_identity_id.slice(0, 8).toUpperCase()}`;
        for (const l of partyLinksByAeAndIdentity.values()) {
          if (l.accounting_entity_id === aeId && l.code === code) {
            throw new MizanApiError("CONFLICT", `Party code '${code}' already exists in entity.`, {
              conflict_reason: "UNIQUE_VIOLATION",
            });
          }
        }
        partyLinksByAeAndIdentity.set(`${aeId}|${ident.party_identity_id}`, {
          link_id: randomUUID(),
          accounting_entity_id: aeId,
          party_identity_id: ident.party_identity_id,
          party_role: payload.link_role,
          code,
          credit_limit_minor: creditLimit.toString(),
          payment_terms_days: payload.payment_terms_days,
          control_account_id: payload.control_account_id ?? null,
          notes: payload.notes ?? null,
          is_active: true,
          version: 1,
        });
      }

      const data = toUnifiedPartyOutput(ident, aeId);
      const responseBody = {
        ok: true as const,
        command_id: commandId,
        resource_id: data.party_identity_id,
        result_version: data.version ?? 1,
        operation_state: "SERVER_ACCEPTED" as const,
        data,
        meta,
      };
      repo.idempotencyRecords.set(idemKey, {
        accountingEntityId: aeId,
        key: idempotencyKey,
        requestHash,
        requestHashVersion: REQUEST_HASH_VERSION,
        resourceId: data.party_identity_id,
        actorPrincipalId: ctx.actor.user_id,
        responseBody,
      });
      return { statusCode: 201, body: responseBody };
    },

    async updateUnifiedParty({
      ctx,
      partyIdentityId,
      commandId,
      idempotencyKey,
      requestHash,
      expectedVersion,
      payload,
      meta,
    }) {
      const aeId = ctx.entity.accounting_entity_id;
      const wsId = ctx.workspaceId;
      const idemKey = `${aeId}|${idempotencyKey}`;
      const existing = repo.idempotencyRecords.get(idemKey);
      if (existing) {
        assertIdempotencyActorMatches(
          existing.actorPrincipalId ?? extractActorPrincipalIdFromBody(existing.responseBody),
          ctx.actor.user_id
        );
        assertIdempotencyHashMatches({
          storedHash: existing.requestHash,
          incomingHash: requestHash,
          requestHashVersion: existing.requestHashVersion,
        });
        return { statusCode: 200, body: existing.responseBody };
      }

      const ident = partyIdentities.get(partyIdentityId);
      if (!ident || ident.workspace_id !== wsId) {
        throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Unified party identity not found in workspace.", {
          resource_type: "party_identity",
        });
      }

      if (payload.display_name !== undefined) ident.display_name = payload.display_name.trim();
      if (payload.tax_number !== undefined) ident.tax_number = payload.tax_number?.trim() || null;
      if (payload.phone !== undefined) ident.phone = payload.phone?.trim() || null;
      if (payload.email !== undefined) ident.email = payload.email?.trim() || null;

      const linkKey = `${aeId}|${partyIdentityId}`;
      const curLink = partyLinksByAeAndIdentity.get(linkKey) ?? null;

      const touchesLink =
        payload.link_role !== undefined ||
        payload.code !== undefined ||
        payload.credit_limit_minor !== undefined ||
        payload.payment_terms_days !== undefined ||
        payload.control_account_id !== undefined ||
        payload.notes !== undefined ||
        payload.is_active !== undefined;

      if (touchesLink) {
        if (!curLink) {
          if (!payload.link_role) {
            throw new MizanApiError(
              "VALIDATION_FAILED",
              "link_role is required when linking an unlinked workspace party to this accounting entity."
            );
          }
          const code = payload.code?.trim() || `PTY-${partyIdentityId.slice(0, 8).toUpperCase()}`;
          const credit = payload.credit_limit_minor
            ? parseBigIntMinorString(payload.credit_limit_minor, "credit_limit_minor")
            : 0n;
          if (credit < 0n) {
            throw new MizanApiError("VALIDATION_FAILED", "credit_limit_minor cannot be negative.");
          }
          partyLinksByAeAndIdentity.set(linkKey, {
            link_id: randomUUID(),
            accounting_entity_id: aeId,
            party_identity_id: partyIdentityId,
            party_role: payload.link_role,
            code,
            credit_limit_minor: credit.toString(),
            payment_terms_days: payload.payment_terms_days ?? 0,
            control_account_id: payload.control_account_id ?? null,
            notes: payload.notes ?? null,
            is_active: payload.is_active ?? true,
            version: 1,
          });
        } else {
          if (expectedVersion !== undefined && curLink.version !== expectedVersion) {
            throw new MizanApiError(
              "CONFLICT",
              `Version conflict: expected ${expectedVersion}, actual ${curLink.version}.`,
              { conflict_reason: "VERSION_CONFLICT" }
            );
          }
          const nextCredit =
            payload.credit_limit_minor !== undefined
              ? parseBigIntMinorString(payload.credit_limit_minor, "credit_limit_minor")
              : BigInt(curLink.credit_limit_minor);
          if (nextCredit < 0n) {
            throw new MizanApiError("VALIDATION_FAILED", "credit_limit_minor cannot be negative.");
          }
          const nextCode = payload.code !== undefined ? payload.code.trim() : curLink.code;
          for (const l of partyLinksByAeAndIdentity.values()) {
            if (l.accounting_entity_id === aeId && l.link_id !== curLink.link_id && l.code === nextCode) {
              throw new MizanApiError("CONFLICT", `Party code '${nextCode}' already exists in entity.`, {
                conflict_reason: "UNIQUE_VIOLATION",
              });
            }
          }
          partyLinksByAeAndIdentity.set(linkKey, {
            ...curLink,
            party_role: payload.link_role ?? curLink.party_role,
            code: nextCode,
            credit_limit_minor: nextCredit.toString(),
            payment_terms_days: payload.payment_terms_days ?? curLink.payment_terms_days,
            control_account_id:
              payload.control_account_id !== undefined
                ? payload.control_account_id
                : curLink.control_account_id,
            notes: payload.notes !== undefined ? payload.notes : curLink.notes,
            is_active: payload.is_active ?? curLink.is_active,
            version: curLink.version + 1,
          });
        }
      }

      const data = toUnifiedPartyOutput(ident, aeId);
      const responseBody = {
        ok: true as const,
        command_id: commandId,
        resource_id: data.party_identity_id,
        result_version: data.version ?? 1,
        operation_state: "SERVER_ACCEPTED" as const,
        data,
        meta,
      };
      repo.idempotencyRecords.set(idemKey, {
        accountingEntityId: aeId,
        key: idempotencyKey,
        requestHash,
        requestHashVersion: REQUEST_HASH_VERSION,
        resourceId: data.party_identity_id,
        actorPrincipalId: ctx.actor.user_id,
        responseBody,
      });
      return { statusCode: 200, body: responseBody };
    },
  };
}
