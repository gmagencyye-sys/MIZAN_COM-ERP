import type { TrustedRequestContext } from "../security/trusted-context.js";

export type ProductionOrderStatus = "planned" | "released" | "completed" | "cancelled";

export interface ProductionOrderRecord {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly order_number: string;
  readonly bom_header_id: string;
  readonly finished_item_id: string;
  readonly finished_item_name: string;
  readonly warehouse_id: string;
  readonly warehouse_code: string;
  readonly planned_qty_scaled: string;
  readonly completed_qty_scaled: string;
  readonly unit_scale: number;
  readonly status: ProductionOrderStatus;
  readonly released_at_utc: string | null;
  readonly released_by_user_id: string | null;
  readonly completed_at_utc: string | null;
  readonly completed_by_user_id: string | null;
  readonly cancelled_at_utc: string | null;
  readonly cancelled_by_user_id: string | null;
  readonly cancel_reason: string | null;
  readonly total_material_cost_minor: string | null;
  readonly currency_code: string | null;
  readonly journal_entry_id: string | null;
  readonly created_at_utc: string;
  readonly updated_at_utc: string | null;
}

export interface ProductionOrderLookupOptions {
  readonly boms: readonly {
    readonly id: string;
    readonly bom_code: string;
    readonly finished_item_id: string;
    readonly finished_item_name: string;
    readonly output_qty_scaled: string;
    readonly unit_scale: number;
  }[];
  readonly warehouses: readonly {
    readonly id: string;
    readonly code: string;
    readonly name: string;
  }[];
}

export interface ProductionOrderCreateInput {
  readonly order_number: string;
  readonly bom_header_id: string;
  readonly warehouse_id: string;
  readonly planned_qty_scaled: string;
  readonly unit_scale: number;
}

export interface ProductionOrderUpdateInput {
  readonly order_number?: string | undefined;
  readonly warehouse_id?: string | undefined;
  readonly planned_qty_scaled?: string | undefined;
}

export interface MizanProductionOrdersPersistencePort {
  lookupOptions(aeId: string): Promise<ProductionOrderLookupOptions>;
  list(aeId: string, filters: { readonly status?: ProductionOrderStatus; readonly search?: string }, includeCostMargin: boolean): Promise<readonly ProductionOrderRecord[]>;
  get(aeId: string, orderId: string, includeCostMargin: boolean): Promise<ProductionOrderRecord | null>;
  create(params: { readonly ctx: TrustedRequestContext; readonly requestId: string; readonly idempotencyKey: string; readonly requestHash: string; readonly payload: ProductionOrderCreateInput; readonly includeCostMargin: boolean }): Promise<{ readonly created: boolean; readonly production_order: ProductionOrderRecord }>;
  update(params: { readonly ctx: TrustedRequestContext; readonly requestId: string; readonly idempotencyKey: string; readonly requestHash: string; readonly orderId: string; readonly payload: ProductionOrderUpdateInput; readonly includeCostMargin: boolean }): Promise<ProductionOrderRecord>;
  release(params: { readonly ctx: TrustedRequestContext; readonly requestId: string; readonly idempotencyKey: string; readonly requestHash: string; readonly orderId: string; readonly includeCostMargin: boolean }): Promise<ProductionOrderRecord>;
  complete(params: { readonly ctx: TrustedRequestContext; readonly requestId: string; readonly idempotencyKey: string; readonly requestHash: string; readonly orderId: string; readonly includeCostMargin: boolean; readonly nowUtcIso: string }): Promise<ProductionOrderRecord>;
  cancel(params: { readonly ctx: TrustedRequestContext; readonly requestId: string; readonly idempotencyKey: string; readonly requestHash: string; readonly orderId: string; readonly reason: string; readonly includeCostMargin: boolean }): Promise<ProductionOrderRecord>;
}
