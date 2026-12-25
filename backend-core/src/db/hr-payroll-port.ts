import type { ResponseMeta } from "../contracts/error-catalog.js";
import type {
  ChangeEmployeeStatusPayload,
  CreateEmployeePayload,
  CreatePayrollRunPayload,
  DisbursePayrollPayload,
  PayrollTransitionPayload,
  UpdateDraftPayrollRunPayload,
  UpdateEmployeePayload,
} from "../contracts/hr-payroll-schemas.js";
import type { TrustedRequestContext } from "../security/trusted-context.js";
import type { CommandExecutionResult } from "./persistence-port.js";

export interface HrPayrollCommandBase<TPayload> {
  readonly ctx: TrustedRequestContext;
  readonly commandId: string;
  readonly idempotencyKey: string;
  readonly requestHash: string;
  readonly payload: TPayload;
  readonly nowUtcIso: string;
  readonly meta: ResponseMeta;
}

export interface MizanHrPayrollPersistencePort {
  listEmployees(params: {
    readonly ctx: TrustedRequestContext;
    readonly includeInactive?: boolean;
  }): Promise<readonly Record<string, unknown>[]>;
  getEmployee(params: {
    readonly ctx: TrustedRequestContext;
    readonly employeeId: string;
  }): Promise<Record<string, unknown> | null>;
  createEmployee(params: HrPayrollCommandBase<CreateEmployeePayload>): Promise<CommandExecutionResult>;
  updateEmployee(
    params: HrPayrollCommandBase<UpdateEmployeePayload> & { readonly employeeId: string }
  ): Promise<CommandExecutionResult>;
  changeEmployeeStatus(
    params: HrPayrollCommandBase<ChangeEmployeeStatusPayload> & { readonly employeeId: string }
  ): Promise<CommandExecutionResult>;

  listPayrollRuns(params: {
    readonly ctx: TrustedRequestContext;
  }): Promise<readonly Record<string, unknown>[]>;
  getPayrollRun(params: {
    readonly ctx: TrustedRequestContext;
    readonly runId: string;
  }): Promise<Record<string, unknown> | null>;
  createPayrollRun(params: HrPayrollCommandBase<CreatePayrollRunPayload>): Promise<CommandExecutionResult>;
  updateDraftPayrollRun(
    params: HrPayrollCommandBase<UpdateDraftPayrollRunPayload> & { readonly runId: string }
  ): Promise<CommandExecutionResult>;
  transitionPayrollRun(
    params: HrPayrollCommandBase<PayrollTransitionPayload> & {
      readonly runId: string;
      readonly action: "approve" | "cancel" | "post";
    }
  ): Promise<CommandExecutionResult>;
  disbursePayrollRun(
    params: HrPayrollCommandBase<DisbursePayrollPayload> & { readonly runId: string }
  ): Promise<CommandExecutionResult>;
}
