import type {
  CreateWorkOrderPayload,
  UpdateWorkOrderPayload,
  WorkOrderPriority,
  WorkOrderStatus,
  WorkOrderSummary,
  WorkOrderType,
} from "../contracts/work-orders-schemas.js";
import type { TrustedRequestContext } from "../security/trusted-context.js";

export interface WorkOrderLookupEmployeeItem {
  readonly id: string;
  readonly employee_code: string;
  readonly full_name: string;
  readonly status: string;
}

export interface WorkOrderLookupFixedAssetItem {
  readonly id: string;
  readonly asset_code: string;
  readonly name: string;
  readonly status: string;
}

export interface WorkOrderLookupCostCenterItem {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly is_active: boolean;
}

export interface WorkOrderLookupOptions {
  readonly employees: readonly WorkOrderLookupEmployeeItem[];
  readonly fixed_assets: readonly WorkOrderLookupFixedAssetItem[];
  readonly cost_centers: readonly WorkOrderLookupCostCenterItem[];
}

export interface WorkOrderRecord {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly project_id: string | null;
  readonly work_order_number: string;
  readonly title: string;
  readonly work_order_type: WorkOrderType;
  readonly priority: WorkOrderPriority;
  readonly description: string | null;
  readonly scheduled_date: string;
  readonly currency_code: string;
  readonly estimated_cost_minor: string | null;
  readonly actual_cost_minor: string | null;
  readonly actual_cost_recorded: boolean;
  readonly cost_variance_minor: string | null;
  readonly status: WorkOrderStatus;
  readonly fixed_asset_id: string | null;
  readonly assigned_employee_id: string | null;
  readonly cost_center_id: string | null;
  readonly site_id: string | null;
  readonly completion_notes: string | null;
  readonly cancellation_reason: string | null;
  readonly created_by_user_id: string | null;
  readonly updated_by_user_id: string | null;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
  readonly assigned_by_user_id: string | null;
  readonly assigned_at_utc: string | null;
  readonly started_by_user_id: string | null;
  readonly started_at_utc: string | null;
  readonly completed_by_user_id: string | null;
  readonly completed_at_utc: string | null;
  readonly cancelled_by_user_id: string | null;
  readonly cancelled_at_utc: string | null;
}

export type { WorkOrderSummary };

export interface WorkOrderListFilters {
  readonly status?: WorkOrderStatus | undefined;
  readonly priority?: WorkOrderPriority | undefined;
  readonly work_order_type?: WorkOrderType | undefined;
  readonly fixed_asset_id?: string | undefined;
  readonly assigned_employee_id?: string | undefined;
  readonly cost_center_id?: string | undefined;
  readonly site_id?: string | undefined;
  readonly project_id?: string | undefined;
  readonly from_date?: string | undefined;
  readonly to_date?: string | undefined;
}

export interface MizanWorkOrdersPersistencePort {
  getLookupOptions(aeId: string): Promise<WorkOrderLookupOptions>;
  listWorkOrders(
    aeId: string,
    filters: WorkOrderListFilters,
    options: { readonly includeCostMargin: boolean }
  ): Promise<{ readonly items: readonly WorkOrderRecord[]; readonly summary: WorkOrderSummary }>;
  getWorkOrderById(
    aeId: string,
    workOrderId: string,
    options: { readonly includeCostMargin: boolean }
  ): Promise<WorkOrderRecord | null>;
  createWorkOrder(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: CreateWorkOrderPayload;
    readonly includeCostMargin: boolean;
  }): Promise<{ readonly created: boolean; readonly work_order: WorkOrderRecord }>;
  updateWorkOrder(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly workOrderId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: UpdateWorkOrderPayload;
    readonly includeCostMargin: boolean;
  }): Promise<{ readonly work_order: WorkOrderRecord }>;
  assignWorkOrder(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly workOrderId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly employeeId: string;
    readonly includeCostMargin: boolean;
  }): Promise<{ readonly work_order: WorkOrderRecord }>;
  startWorkOrder(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly workOrderId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly includeCostMargin: boolean;
  }): Promise<{ readonly work_order: WorkOrderRecord }>;
  completeWorkOrder(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly workOrderId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly actualCostMinor?: string;
    readonly completionNotes: string | null;
    readonly includeCostMargin: boolean;
  }): Promise<{ readonly work_order: WorkOrderRecord }>;
  recordActualCost(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly workOrderId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly actualCostMinor: string;
    readonly includeCostMargin: boolean;
  }): Promise<{ readonly work_order: WorkOrderRecord }>;
  cancelWorkOrder(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly workOrderId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly cancellationReason: string;
    readonly actualCostMinor?: string;
    readonly includeCostMargin: boolean;
  }): Promise<{ readonly work_order: WorkOrderRecord }>;
}
