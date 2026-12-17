import { z } from "zod";
import { CurrencyCodeSchema, IsoDateSchema } from "./domain-schemas.js";

/**
 * MIZAN ERP — Wave 2A Onboarding, Profile Mode & Team Invitations Zod Schemas
 *
 * Strict objects (`z.strictObject` -> additionalProperties: false).
 * Client inputs NEVER accept actor_uid, principal_id, email_verified, or server attribution fields.
 */

export const EntityProfileModeSchema = z.enum(["PERSONAL", "SMALL_BUSINESS", "ENTERPRISE"]);
export const RoleCodeSchema = z.enum(["owner", "admin", "accountant", "operator", "viewer"]);
export const MemberStatusSchema = z.enum(["active", "suspended", "revoked"]);

export const OnboardingBootstrapPayloadSchema = z.strictObject({
  workspace_id: z.string().uuid().optional(),
  workspace_name: z.string().trim().min(2).max(120).optional(),
  entity_name: z.string().trim().min(2).max(120),
  entity_profile_mode: EntityProfileModeSchema,
  base_currency_code: CurrencyCodeSchema,
  entity_timezone: z.string().trim().min(2).max(64).default("UTC"),
  legal_name: z.string().trim().min(2).max(160).optional(),
  country_code: z
    .string()
    .trim()
    .regex(/^[A-Z]{2}$/, "country_code must be an ISO 3166-1 alpha-2 uppercase code.")
    .optional(),
  fiscal_year_code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{2,24}$/)
    .optional(),
  fiscal_period_start_date: IsoDateSchema.optional(),
  fiscal_period_end_date: IsoDateSchema.optional(),
  display_name: z.string().trim().min(1).max(120).optional(),
});

export type OnboardingBootstrapPayload = z.infer<typeof OnboardingBootstrapPayloadSchema>;

export const UpdateProfileModePayloadSchema = z.strictObject({
  entity_profile_mode: EntityProfileModeSchema,
});

export type UpdateProfileModePayload = z.infer<typeof UpdateProfileModePayloadSchema>;

export const CreateInvitationPayloadSchema = z.strictObject({
  invited_email: z
    .string()
    .trim()
    .min(3)
    .max(320)
    .email()
    .transform((v) => v.toLowerCase()),
  role_code: RoleCodeSchema,
  expires_in_hours: z.number().int().min(1).max(24 * 30).default(72),
});

export type CreateInvitationPayload = z.infer<typeof CreateInvitationPayloadSchema>;

export const AcceptInvitationPayloadSchema = z.strictObject({
  invite_token: z.string().trim().min(16).max(256),
  display_name: z.string().trim().min(1).max(120).optional(),
});

export type AcceptInvitationPayload = z.infer<typeof AcceptInvitationPayloadSchema>;

export const UpdateMemberPayloadSchema = z
  .strictObject({
    role_code: RoleCodeSchema.optional(),
    status: MemberStatusSchema.optional(),
  })
  .refine((v) => v.role_code !== undefined || v.status !== undefined, {
    message: "At least one of 'role_code' or 'status' must be provided.",
  });

export type UpdateMemberPayload = z.infer<typeof UpdateMemberPayloadSchema>;
