import type { TrustedRequestContext } from "../security/trusted-context.js";

export interface BomLineInput {
  readonly component_item_id: string;
  readonly line_no: number;
  readonly required_qty_scaled: string;
  readonly unit_scale: number;
}

export interface BomCreateInput {
  readonly bom_code: string;
  readonly finished_item_id: string;
  readonly output_qty_scaled: string;
  readonly unit_scale: number;
  readonly supersedes_bom_header_id?: string | null | undefined;
  readonly effective_from?: string | null | undefined;
  readonly effective_to?: string | null | undefined;
  readonly notes?: string | null | undefined;
  readonly lines: readonly BomLineInput[];
}

export interface BomUpdateInput {
  readonly bom_code?: string | undefined;
  readonly output_qty_scaled?: string | undefined;
  readonly unit_scale?: number | undefined;
  readonly effective_from?: string | null | undefined;
  readonly effective_to?: string | null | undefined;
  readonly notes?: string | null | undefined;
  readonly lines?: readonly BomLineInput[] | undefined;
}

export interface BomRecord {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly bom_code: string;
  readonly finished_item_id: string;
  readonly output_qty_scaled: string;
  readonly unit_scale: number;
  readonly is_active: boolean;
  readonly version_number: number;
  readonly supersedes_bom_header_id: string | null;
  readonly effective_from: string | null;
  readonly effective_to: string | null;
  readonly notes: string | null;
  readonly deactivation_reason: string | null;
  readonly deactivated_at_utc: string | null;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
  readonly lines: readonly BomLineInput[];
}

export interface BomLookupOptions {
  readonly items: readonly {
    readonly id: string;
    readonly sku: string;
    readonly name: string;
    readonly uom_id: string;
  }[];
  readonly boms: readonly {
    readonly id: string;
    readonly bom_code: string;
    readonly version_number: number;
    readonly finished_item_id: string;
  }[];
}

export interface MizanBomPersistencePort {
  lookupOptions(aeId: string): Promise<BomLookupOptions>;
  list(
    aeId: string,
    filters: {
      readonly is_active?: boolean;
      readonly finished_item_id?: string;
      readonly search?: string;
    }
  ): Promise<readonly BomRecord[]>;
  get(aeId: string, bomId: string): Promise<BomRecord | null>;
  create(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: BomCreateInput;
  }): Promise<{ readonly created: boolean; readonly bom: BomRecord }>;
  update(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly bomId: string;
    readonly payload: BomUpdateInput;
    readonly expectedUpdatedAtUtc: string;
  }): Promise<BomRecord>;
  deactivate(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly bomId: string;
    readonly reason: string;
    readonly expectedUpdatedAtUtc: string;
  }): Promise<BomRecord>;
}
