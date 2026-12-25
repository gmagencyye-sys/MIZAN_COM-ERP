import { z } from "zod";
import { V1_0_THIRTY_THREE_MODULES } from "./v1-module-schemas.js";
import {
  UNIVERSAL_60_MODULE_DEFINITIONS,
  type ExecutionWave,
  type UniversalModuleDefinition,
} from "./universal-registry-schemas.js";
import { CurrencyCodeSchema, IsoDateSchema, PositiveBigIntMinorStringSchema } from "./domain-schemas.js";

/**
 * MIZAN ERP — Unified V1.0 Universal 60-Module Catalog
 * Single source of truth: derived directly from UNIVERSAL_60_MODULE_DEFINITIONS (60/60 V1.0 across E1..E5).
 */

export type ReleaseWave = "V1.0" | "V1.1" | "V1.2" | "V2.0";

export interface EnterpriseModuleDescriptor {
  readonly code: string;
  readonly releaseWave: ReleaseWave;
  readonly executionWave: ExecutionWave;
  readonly priority: string;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly canonicalPath: string;
  readonly requiredReadPermission: string;
  readonly isImplemented: boolean;
}

const V1_MANIFEST_CODE_SET = new Set(V1_0_THIRTY_THREE_MODULES.map((m) => m.code));

function toEnterpriseDescriptor(m: UniversalModuleDefinition): EnterpriseModuleDescriptor {
  return {
    code: m.module_code,
    releaseWave: "V1.0",
    executionWave: m.execution_wave,
    priority: m.execution_wave,
    nameEn: m.name_en,
    nameAr: m.name_ar,
    canonicalPath: m.canonical_path,
    requiredReadPermission: m.required_read_permission,
    isImplemented: m.is_implemented,
  };
}

export const FULL_60_MODULE_CATALOG: readonly EnterpriseModuleDescriptor[] = Object.freeze(
  UNIVERSAL_60_MODULE_DEFINITIONS.map(toEnterpriseDescriptor)
);

export const V1_1_TO_V2_0_TWENTY_SEVEN_MODULES: readonly EnterpriseModuleDescriptor[] = Object.freeze(
  FULL_60_MODULE_CATALOG.filter((m) => !V1_MANIFEST_CODE_SET.has(m.code))
);

/**
 * Foundational platform capabilities (CON-12 Quotas & CON-07 Server-Only AI Gateway)
 * kept distinct from M59 (A4 Printing) and M60 (Thermal Printing 80mm).
 */
export const FOUNDATIONAL_PLATFORM_CAPABILITIES = Object.freeze([
  {
    capabilityCode: "CAP-CON12-QUOTAS",
    nameEn: "Entity Quotas & Metering (CON-12)",
    nameAr: "حصص المنشأة والقياس (CON-12)",
    canonicalPath: "/quotas/status",
    requiredReadPermission: "entity.settings.manage",
  },
  {
    capabilityCode: "CAP-CON07-AI",
    nameEn: "Server-Only AI Advisory Gateway (CON-07)",
    nameAr: "بوابة الذكاء الاصطناعي عبر الخادم",
    canonicalPath: "/ai/financial-advisor",
    requiredReadPermission: "ai.advisor.read",
  },
] as const);

// --- Strict Zod Schemas for Enterprise Endpoints ---

export const CreatePosSessionPayloadSchema = z.strictObject({
  site_id: z.string().uuid().optional(),
  cash_account_id: z.string().uuid(),
  session_code: z.string().min(2).max(60),
  currency_code: CurrencyCodeSchema,
  opening_float_minor: z.string().regex(/^\d+$/),
});

export const CreateRentalContractPayloadSchema = z.strictObject({
  rental_asset_id: z.string().uuid(),
  party_link_id: z.string().uuid(),
  contract_number: z.string().min(2).max(80),
  start_date: IsoDateSchema,
  end_date: IsoDateSchema,
  currency_code: CurrencyCodeSchema,
  periodic_rent_minor: PositiveBigIntMinorStringSchema,
  security_deposit_minor: z.string().regex(/^\d+$/).default("0"),
});

export const EntityQuotaStatusSchema = z.strictObject({
  accounting_entity_id: z.string().uuid(),
  plan_code: z.string(),
  max_users: z.number().int().min(1),
  max_sites: z.number().int().min(1),
  max_monthly_journal_entries: z.number().int().min(100),
  max_storage_bytes: z.string().regex(/^\d+$/),
  used_storage_bytes: z.string().regex(/^\d+$/),
  billing_cycle_start: IsoDateSchema,
  billing_cycle_end: IsoDateSchema,
});
