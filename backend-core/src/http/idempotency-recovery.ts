/**
 * Read gate and redaction for M38–M43 records returned by idempotency recovery.
 * Stored rows are never changed; only the recovery response is projected.
 */
import { redactStoredOrder } from "../db/pg-production-orders-repository.js";
import { redactTimeEntryRecord } from "../db/pg-projects-time-repository.js";
import { redactWorkOrderRecord } from "../db/pg-work-orders-repository.js";
import { MizanApiError } from "../contracts/error-catalog.js";
import { hasPermission, type RoleCode } from "../security/permissions.js";

export const RECOVERY_READ_PERMISSIONS = {
  payroll_run: ["payroll_run.read", "report.cost_margin.read"],
  rental: ["fixed_asset.read"],
  project: ["project.read"],
  time_entry: ["time_entry.read"],
  work_order: ["work_order.read"],
  bom: ["bom.read"],
  production_order: ["production_order.read"],
} as const;

export type RecoveryResourceKind = keyof typeof RECOVERY_READ_PERMISSIONS;
/** Every table whose id can be the resource_id of an M38–M43 command. */
export const RECOVERY_RESOURCE_TABLES: ReadonlyArray<readonly [RecoveryResourceKind, string]> = [
  ["payroll_run", "payroll_runs"],
  ["rental", "rental_assets"],
  ["rental", "rental_contracts"],
  ["rental", "rental_installments"],
  ["rental", "rental_installment_collections"],
  ["rental", "rental_deposit_transactions"],
  ["rental", "rental_maintenance_records"],
  ["project", "projects"],
  ["time_entry", "time_entries"],
  ["work_order", "work_orders"],
  ["bom", "bom_headers"],
  ["production_order", "production_orders"],
];

export type PermissionPredicate = (role: RoleCode, permission: string) => boolean;

export function assertRecoveryReadable(kind: RecoveryResourceKind, role: RoleCode, can: PermissionPredicate): void {
  for (const permission of RECOVERY_READ_PERMISSIONS[kind]) {
    if (!can(role, permission)) {
      throw new MizanApiError("FORBIDDEN", `Recovering this record requires ${permission}.`);
    }
  }
}

/** Same redaction as the normal response of the owning module. */
export function redactRecoveryData(data: Record<string, unknown>, role: RoleCode): Record<string, unknown> {
  const includeCostMargin = hasPermission(role, "report.cost_margin.read");
  const out = { ...data };
  if (out["work_order"]) {
    out["work_order"] = redactWorkOrderRecord(out["work_order"] as Parameters<typeof redactWorkOrderRecord>[0], includeCostMargin);
  }
  if (out["entry"]) {
    out["entry"] = redactTimeEntryRecord(out["entry"] as Parameters<typeof redactTimeEntryRecord>[0], includeCostMargin);
  }
  if (out["production_order"]) {
    out["production_order"] = redactStoredOrder(out["production_order"], includeCostMargin);
  }
  return out;
}
