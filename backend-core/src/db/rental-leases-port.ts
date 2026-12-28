import type { ResponseMeta } from "../contracts/error-catalog.js";
import type {
  AccrueRentalInstallmentPayload,
  ActivateRentalContractPayload,
  ChangeRentalAssetStatusPayload,
  CloseRentalContractPayload,
  CollectRentalDepositPayload,
  CollectRentalInstallmentPayload,
  CreateRentalAssetPayload,
  CreateRentalLeaseContractPayload,
  SettleRentalDepositPayload,
  TerminateRentalContractPayload,
  UpdateDraftRentalContractPayload,
  UpdateRentalAssetPayload,
  WaiveRentalInstallmentPayload,
  CreateRentalMaintenanceRecordPayload,
  UpdateRentalMaintenanceRecordPayload,
} from "../contracts/rental-leases-schemas.js";
import type { TrustedRequestContext } from "../security/trusted-context.js";
import type { CommandExecutionResult } from "./persistence-port.js";

export interface RentalCommandBase<TPayload> {
  readonly ctx: TrustedRequestContext;
  readonly commandId: string;
  readonly idempotencyKey: string;
  readonly requestHash: string;
  readonly payload: TPayload;
  readonly nowUtcIso: string;
  readonly meta: ResponseMeta;
}

export interface MizanRentalLeasesPersistencePort {
  listRentalAssets(params: {
    readonly ctx: TrustedRequestContext;
    readonly status?: string;
  }): Promise<readonly Record<string, unknown>[]>;
  getRentalAsset(params: {
    readonly ctx: TrustedRequestContext;
    readonly assetId: string;
  }): Promise<Record<string, unknown> | null>;
  getRentalAssetProfitability(params: {
    readonly ctx: TrustedRequestContext;
    readonly assetId: string;
  }): Promise<Record<string, unknown> | null>;
  createRentalAsset(params: RentalCommandBase<CreateRentalAssetPayload>): Promise<CommandExecutionResult>;
  updateRentalAsset(
    params: RentalCommandBase<UpdateRentalAssetPayload> & { readonly assetId: string }
  ): Promise<CommandExecutionResult>;
  changeRentalAssetStatus(
    params: RentalCommandBase<ChangeRentalAssetStatusPayload> & { readonly assetId: string }
  ): Promise<CommandExecutionResult>;


  listRentalMaintenanceRecords(params: {
    readonly ctx: TrustedRequestContext;
    readonly contractId: string;
  }): Promise<readonly Record<string, unknown>[]>;
  createRentalMaintenanceRecord(
    params: RentalCommandBase<CreateRentalMaintenanceRecordPayload> & { readonly contractId: string }
  ): Promise<CommandExecutionResult>;
  updateRentalMaintenanceRecord(
    params: RentalCommandBase<UpdateRentalMaintenanceRecordPayload> & {
      readonly contractId: string;
      readonly recordId: string;
    }
  ): Promise<CommandExecutionResult>;

  listRentalContracts(params: {
    readonly ctx: TrustedRequestContext;
    readonly status?: string;
    readonly expiringWithinDays?: number;
    readonly overdueOnly?: boolean;
  }): Promise<readonly Record<string, unknown>[]>;
  getRentalContract(params: {
    readonly ctx: TrustedRequestContext;
    readonly contractId: string;
  }): Promise<Record<string, unknown> | null>;
  createRentalContract(
    params: RentalCommandBase<CreateRentalLeaseContractPayload>
  ): Promise<CommandExecutionResult>;
  updateDraftRentalContract(
    params: RentalCommandBase<UpdateDraftRentalContractPayload> & { readonly contractId: string }
  ): Promise<CommandExecutionResult>;
  activateRentalContract(
    params: RentalCommandBase<ActivateRentalContractPayload> & { readonly contractId: string }
  ): Promise<CommandExecutionResult>;
  collectRentalDeposit(
    params: RentalCommandBase<CollectRentalDepositPayload> & { readonly contractId: string }
  ): Promise<CommandExecutionResult>;
  settleRentalDeposit(
    params: RentalCommandBase<SettleRentalDepositPayload> & { readonly contractId: string }
  ): Promise<CommandExecutionResult>;
  closeRentalContract(
    params: RentalCommandBase<CloseRentalContractPayload> & { readonly contractId: string }
  ): Promise<CommandExecutionResult>;
  terminateRentalContract(
    params: RentalCommandBase<TerminateRentalContractPayload> & { readonly contractId: string }
  ): Promise<CommandExecutionResult>;

  accrueRentalInstallment(
    params: RentalCommandBase<AccrueRentalInstallmentPayload> & {
      readonly contractId: string;
      readonly installmentId: string;
    }
  ): Promise<CommandExecutionResult>;
  collectRentalInstallment(
    params: RentalCommandBase<CollectRentalInstallmentPayload> & {
      readonly contractId: string;
      readonly installmentId: string;
    }
  ): Promise<CommandExecutionResult>;
  waiveRentalInstallment(
    params: RentalCommandBase<WaiveRentalInstallmentPayload> & {
      readonly contractId: string;
      readonly installmentId: string;
    }
  ): Promise<CommandExecutionResult>;
}
