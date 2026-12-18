import type { ResponseMeta } from "../contracts/error-catalog.js";
import { MizanApiError } from "../contracts/error-catalog.js";
import type {
  AcceptInvitationPayload,
  CreateInvitationPayload,
  OnboardingBootstrapPayload,
  UpdateMemberPayload,
  UpdateProfileModePayload,
} from "../contracts/onboarding-schemas.js";
import { getRolePermissions, type RoleCode } from "../security/permissions.js";
import type { TrustedRequestContext } from "../security/trusted-context.js";
import type { CommandExecutionResult } from "./persistence-port.js";

/**
 * MIZAN ERP — Wave 2A Onboarding, Profile Modes & Team Invitations Persistence Port
 */

export interface MeWorkspacesResult {
  readonly requires_onboarding: boolean;
  readonly principal: Record<string, unknown> | null;
  readonly workspaces: readonly Record<string, unknown>[];
  readonly pending_invitations: readonly Record<string, unknown>[];
}

export interface MizanOnboardingPersistencePort {
  getMeWorkspaces(params: {
    readonly firebaseUid: string;
    readonly verifiedEmail: string | null;
  }): Promise<MeWorkspacesResult>;

  bootstrapWorkspaceOrEntity(params: {
    readonly firebaseUid: string;
    readonly email: string;
    readonly displayName: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: OnboardingBootstrapPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  updateEntityProfileMode(params: {
    readonly ctx: TrustedRequestContext;
    readonly payload: UpdateProfileModePayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  createInvitation(params: {
    readonly ctx: TrustedRequestContext;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: CreateInvitationPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  listInvitations(params: {
    readonly ctx: TrustedRequestContext;
  }): Promise<readonly Record<string, unknown>[]>;

  revokeInvitation(params: {
    readonly ctx: TrustedRequestContext;
    readonly invitationId: string;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  acceptInvitation(params: {
    readonly firebaseUid: string;
    readonly verifiedEmail: string;
    readonly displayName: string;
    readonly payload: AcceptInvitationPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  listMembers(params: {
    readonly ctx: TrustedRequestContext;
  }): Promise<readonly Record<string, unknown>[]>;

  updateMember(params: {
    readonly ctx: TrustedRequestContext;
    readonly membershipId: string;
    readonly payload: UpdateMemberPayload;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;
}

/**
 * Privilege escalation guard:
 * An actor may NEVER assign or modify a target role containing ANY permission
 * that the actor's own role does not possess (evaluated strictly against
 * the authoritative 187-permission catalog).
 */
export function assertCanAssignOrManageRole(actorRole: RoleCode, targetRole: RoleCode): void {
  const actorPerms = new Set(getRolePermissions(actorRole));
  const targetPerms = getRolePermissions(targetRole);
  const escalated = targetPerms.filter((perm) => !actorPerms.has(perm));
  if (escalated.length > 0) {
    throw new MizanApiError(
      "FORBIDDEN",
      `Role '${actorRole}' cannot assign or manage higher-privilege role '${targetRole}'.`,
      {
        required_action: "role.assign",
        actor_role: actorRole,
        target_role: targetRole,
      }
    );
  }
}

export interface InMemoryOnboardingMemberRecord {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly principal_id: string;
  readonly role_code: RoleCode;
  readonly status: string;
  readonly updated_at_utc?: string;
}

export function createInMemoryOnboardingPersistencePort(
  initialMembers?: Iterable<InMemoryOnboardingMemberRecord>
): MizanOnboardingPersistencePort & {
  seedMember(member: InMemoryOnboardingMemberRecord): void;
} {
  const membersMap = new Map<
    string,
    {
      id: string;
      accounting_entity_id: string;
      principal_id: string;
      role_code: RoleCode;
      status: string;
      updated_at_utc: string;
    }
  >();

  if (initialMembers) {
    for (const m of initialMembers) {
      membersMap.set(m.id, {
        id: m.id,
        accounting_entity_id: m.accounting_entity_id,
        principal_id: m.principal_id,
        role_code: m.role_code,
        status: m.status,
        updated_at_utc: m.updated_at_utc ?? new Date().toISOString(),
      });
    }
  }

  return {
    seedMember(m: InMemoryOnboardingMemberRecord) {
      membersMap.set(m.id, {
        id: m.id,
        accounting_entity_id: m.accounting_entity_id,
        principal_id: m.principal_id,
        role_code: m.role_code,
        status: m.status,
        updated_at_utc: m.updated_at_utc ?? new Date().toISOString(),
      });
    },

    async getMeWorkspaces() {
      return {
        requires_onboarding: false,
        principal: null,
        workspaces: [],
        pending_invitations: [],
      };
    },

    async bootstrapWorkspaceOrEntity({ meta }) {
      return { statusCode: 201, body: { ok: true, data: {}, meta } };
    },

    async updateEntityProfileMode({ meta }) {
      return { statusCode: 200, body: { ok: true, data: {}, meta } };
    },

    async createInvitation({ meta }) {
      return { statusCode: 201, body: { ok: true, data: {}, meta } };
    },

    async listInvitations() {
      return [];
    },

    async revokeInvitation({ meta }) {
      return { statusCode: 200, body: { ok: true, data: {}, meta } };
    },

    async acceptInvitation({ meta }) {
      return { statusCode: 200, body: { ok: true, data: {}, meta } };
    },

    async listMembers() {
      return Array.from(membersMap.values());
    },

    async updateMember({ ctx, membershipId, payload, nowUtcIso, meta }) {
      const existing = membersMap.get(membershipId);
      if (existing) {
        assertCanAssignOrManageRole(ctx.actor.role_code, existing.role_code);
      }
      if (payload.role_code) {
        assertCanAssignOrManageRole(ctx.actor.role_code, payload.role_code);
      }

      const principalId = existing?.principal_id ?? membershipId;
      const roleCode = payload.role_code ?? existing?.role_code ?? "operator";
      const status = payload.status ?? existing?.status ?? "active";

      const updated = {
        id: membershipId,
        accounting_entity_id: ctx.entity.accounting_entity_id,
        principal_id: principalId,
        role_code: roleCode,
        status,
        updated_at_utc: nowUtcIso,
      };
      membersMap.set(membershipId, updated);

      return {
        statusCode: 200,
        body: {
          ok: true,
          data: {
            membership_id: updated.id,
            accounting_entity_id: updated.accounting_entity_id,
            principal_id: updated.principal_id,
            role_code: updated.role_code,
            status: updated.status,
            workspace_membership: null,
            updated_at_utc: updated.updated_at_utc,
          },
          meta,
        },
      };
    },
  };
}
