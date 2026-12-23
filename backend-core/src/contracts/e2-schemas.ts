import { z } from "zod";
import { IsoUtcTimestampSchema } from "./attribution.js";
import { BigIntMinorStringSchema } from "./domain-schemas.js";

// =============================================================================
// M03 — Named Journals Contracts
// =============================================================================

export const JournalTypeSchema = z.enum([
  "general",
  "sales",
  "purchase",
  "cash",
  "bank",
  "adjustment",
]);
export type JournalType = z.infer<typeof JournalTypeSchema>;

export const CreateJournalPayloadSchema = z.strictObject({
  code: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(160),
  journal_type: JournalTypeSchema,
  is_active: z.boolean().default(true),
});
export type CreateJournalPayload = z.infer<typeof CreateJournalPayloadSchema>;

export const UpdateJournalPayloadSchema = z.strictObject({
  name: z.string().trim().min(1).max(160).optional(),
  journal_type: JournalTypeSchema.optional(),
  is_active: z.boolean().optional(),
});
export type UpdateJournalPayload = z.infer<typeof UpdateJournalPayloadSchema>;

export const JournalOutputSchema = z.strictObject({
  id: z.string().uuid(),
  accounting_entity_id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  journal_type: JournalTypeSchema,
  is_active: z.boolean(),
  version: z.number().int().min(1),
  created_at_utc: IsoUtcTimestampSchema,
  updated_at_utc: IsoUtcTimestampSchema,
});
export type JournalOutput = z.infer<typeof JournalOutputSchema>;

// =============================================================================
// M06 — Unified Parties Contracts (Workspace Identity + Entity Link)
// =============================================================================

export const PartyLinkRoleSchema = z.enum(["customer", "supplier", "both"]);
export type PartyLinkRole = z.infer<typeof PartyLinkRoleSchema>;

export const CreateUnifiedPartyPayloadSchema = z.strictObject({
  display_name: z.string().trim().min(1).max(200),
  tax_number: z.string().trim().max(64).nullable().optional(),
  phone: z.string().trim().max(64).nullable().optional(),
  email: z.string().trim().email().max(200).nullable().optional(),
  link_role: PartyLinkRoleSchema.optional(),
  code: z.string().trim().min(1).max(64).optional(),
  credit_limit_minor: BigIntMinorStringSchema.default("0"),
  payment_terms_days: z.number().int().min(0).max(3650).default(0),
  control_account_id: z.string().uuid().nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});
export type CreateUnifiedPartyPayload = z.infer<typeof CreateUnifiedPartyPayloadSchema>;

export const UpdateUnifiedPartyPayloadSchema = z.strictObject({
  display_name: z.string().trim().min(1).max(200).optional(),
  tax_number: z.string().trim().max(64).nullable().optional(),
  phone: z.string().trim().max(64).nullable().optional(),
  email: z.string().trim().email().max(200).nullable().optional(),
  link_role: PartyLinkRoleSchema.optional(),
  code: z.string().trim().min(1).max(64).optional(),
  credit_limit_minor: BigIntMinorStringSchema.optional(),
  payment_terms_days: z.number().int().min(0).max(3650).optional(),
  control_account_id: z.string().uuid().nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  is_active: z.boolean().optional(),
});
export type UpdateUnifiedPartyPayload = z.infer<typeof UpdateUnifiedPartyPayloadSchema>;

export const UnifiedPartyOutputSchema = z.strictObject({
  party_identity_id: z.string().uuid(),
  workspace_id: z.string().uuid(),
  display_name: z.string(),
  tax_number: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  created_at_utc: IsoUtcTimestampSchema,
  link_id: z.string().uuid().nullable(),
  accounting_entity_id: z.string().uuid(),
  party_role: PartyLinkRoleSchema.nullable(),
  code: z.string().nullable(),
  credit_limit_minor: BigIntMinorStringSchema,
  payment_terms_days: z.number().int().min(0),
  control_account_id: z.string().uuid().nullable(),
  notes: z.string().nullable(),
  is_active: z.boolean().nullable(),
  version: z.number().int().min(1).nullable(),
});
export type UnifiedPartyOutput = z.infer<typeof UnifiedPartyOutputSchema>;
