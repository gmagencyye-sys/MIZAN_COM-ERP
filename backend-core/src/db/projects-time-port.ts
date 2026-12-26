import type {
  ChangeProjectStatusPayload,
  CreateProjectPayload,
  CreateTimeEntryPayload,
  ProjectBillingType,
  ProjectStatus,
  TimeEntryStatus,
  UpdateProjectPayload,
  UpdateTimeEntryPayload,
} from "../contracts/projects-time-schemas.js";
import type { TrustedRequestContext } from "../security/trusted-context.js";

export interface AssignableEmployeeItem {
  readonly id: string;
  readonly employee_code: string;
  readonly full_name: string;
  readonly status: string;
}

export interface ProjectRecord {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly project_code: string;
  readonly name: string;
  readonly party_link_id: string | null;
  readonly cost_center_id: string | null;
  readonly manager_employee_id: string | null;
  readonly currency_code: string;
  readonly budget_minor: string;
  readonly status: ProjectStatus;
  readonly billing_type: ProjectBillingType;
  readonly description: string | null;
  readonly start_date: string | null;
  readonly target_end_date: string | null;
  readonly actual_end_date: string | null;
  readonly created_by_user_id: string | null;
  readonly updated_by_user_id: string | null;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
  readonly completed_by_user_id: string | null;
  readonly completed_at_utc: string | null;
  readonly cancelled_by_user_id: string | null;
  readonly cancelled_at_utc: string | null;
  readonly cancellation_reason: string | null;
}

export interface ProjectSummary {
  readonly total_minutes: number;
  readonly billable_minutes: number;
  readonly non_billable_minutes: number;
  readonly approved_minutes: number;
  readonly draft_or_submitted_minutes: number;
  readonly rejected_count: number;
  readonly approved_cost_minor: string | null;
  readonly approved_billable_minor: string | null;
  readonly budget_remaining_minor: string | null;
  readonly budget_overrun_minor: string | null;
  readonly utilization_bps: string | null;
}

export interface TimeEntryRecord {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly project_id: string;
  readonly employee_id: string;
  readonly work_date: string;
  readonly duration_minutes: number;
  readonly billable: boolean;
  readonly hourly_rate_minor: string | null;
  readonly currency_code: string;
  readonly task_name: string | null;
  readonly description: string | null;
  readonly status: TimeEntryStatus;
  readonly computed_amount_minor: string | null;
  readonly created_by_user_id: string | null;
  readonly updated_by_user_id: string | null;
  readonly submitted_by_user_id: string | null;
  readonly submitted_at_utc: string | null;
  readonly approved_by_user_id: string | null;
  readonly approved_at_utc: string | null;
  readonly rejected_by_user_id: string | null;
  readonly rejected_at_utc: string | null;
  readonly rejection_reason: string | null;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}

export interface ProjectListFilters {
  readonly status?: ProjectStatus | undefined;
  readonly cost_center_id?: string | undefined;
  readonly party_link_id?: string | undefined;
  readonly manager_employee_id?: string | undefined;
}

export interface TimeEntryListFilters {
  readonly project_id?: string | undefined;
  readonly employee_id?: string | undefined;
  readonly status?: TimeEntryStatus | undefined;
  readonly billable?: boolean | undefined;
  readonly from_date?: string | undefined;
  readonly to_date?: string | undefined;
}

export interface MizanProjectsTimeTrackingPersistencePort {
  listAssignableEmployees(aeId: string): Promise<readonly AssignableEmployeeItem[]>;
  listProjects(aeId: string, filters: ProjectListFilters): Promise<readonly ProjectRecord[]>;
  getProjectDetail(
    aeId: string,
    projectId: string,
    options: { readonly includeCostMargin: boolean }
  ): Promise<{ readonly project: ProjectRecord; readonly summary: ProjectSummary } | null>;
  createProject(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: CreateProjectPayload;
  }): Promise<{ readonly created: boolean; readonly project: ProjectRecord }>;
  updateProject(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly projectId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: UpdateProjectPayload;
  }): Promise<{ readonly project: ProjectRecord }>;
  changeProjectStatus(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly projectId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: ChangeProjectStatusPayload;
  }): Promise<{ readonly project: ProjectRecord }>;
  listTimeEntries(
    aeId: string,
    filters: TimeEntryListFilters,
    options: { readonly includeCostMargin: boolean }
  ): Promise<readonly TimeEntryRecord[]>;
  createTimeEntry(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly projectId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: CreateTimeEntryPayload;
    readonly includeCostMargin: boolean;
  }): Promise<{ readonly created: boolean; readonly entry: TimeEntryRecord }>;
  updateTimeEntry(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly projectId: string;
    readonly entryId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: UpdateTimeEntryPayload;
    readonly includeCostMargin: boolean;
  }): Promise<{ readonly entry: TimeEntryRecord }>;
  submitTimeEntry(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly projectId: string;
    readonly entryId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly includeCostMargin: boolean;
  }): Promise<{ readonly entry: TimeEntryRecord }>;
  approveTimeEntry(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly projectId: string;
    readonly entryId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly includeCostMargin: boolean;
  }): Promise<{ readonly entry: TimeEntryRecord }>;
  rejectTimeEntry(params: {
    readonly ctx: TrustedRequestContext;
    readonly requestId: string;
    readonly projectId: string;
    readonly entryId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly rejectionReason: string;
    readonly includeCostMargin: boolean;
  }): Promise<{ readonly entry: TimeEntryRecord }>;
}
