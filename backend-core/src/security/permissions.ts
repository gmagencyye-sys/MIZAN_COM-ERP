import { MizanApiError } from "../contracts/error-catalog.js";

/**
 * MIZAN ERP — Canonical 257-Key RBAC Matrix & Sensitive Field Projection
 *
 * Authority:
 *  - Historical baseline CON-04 (`173` keys) preserved in governance records.
 *  - Owner Decision OD-2026-12-13-04 (3 dedicated Media & Identity keys).
 *  - Owner Decision OD-2026-12-13-05 (CONF-06 RATIFIED): 187-key baseline (184 Core + 3 Media/Identity)
 *    Owner-approved PR #13 adds 70 Core ERP resource.action keys, bringing the catalog to 257 (254 Core + 3 Media/Identity).
 *
 * Security invariants:
 *  - Deny-by-Default across all 5 canonical roles: owner, admin, accountant, operator, viewer.
 *  - Unknown / spoofed permissions ALWAYS evaluate to false (403 FORBIDDEN).
 *  - Restored 11 keys follow strict least-privilege (no automatic privilege creep).
 *  - Field projection strips cost, margin, and payroll figures from unauthorized roles.
 */

export type RoleCode = "owner" | "admin" | "accountant" | "operator" | "viewer";

export const ALL_ROLE_CODES: readonly RoleCode[] = [
  "owner",
  "admin",
  "accountant",
  "operator",
  "viewer",
] as const;

interface ResourceActionSpec {
  readonly resource: string;
  readonly moduleCode: string;
  readonly actions: readonly string[];
}

const CORE_RESOURCE_ACTIONS: readonly ResourceActionSpec[] = [
  { resource: "workspace", moduleCode: "M48", actions: ["read", "update", "members.read", "members.manage", "settings.manage"] }, // 5
  { resource: "entity", moduleCode: "M48", actions: ["read", "create", "update", "members.read", "members.manage", "settings.manage"] }, // 6
  { resource: "legal_entity", moduleCode: "M48", actions: ["read", "create", "update"] }, // 3
  { resource: "site", moduleCode: "M47", actions: ["read", "create", "update", "deactivate"] }, // 4
  { resource: "role", moduleCode: "M48", actions: ["read", "assign", "revoke"] }, // 3
  { resource: "currency", moduleCode: "M01", actions: ["read", "create", "update_display_scale"] }, // 3
  { resource: "exchange_rate", moduleCode: "M01", actions: ["read", "append"] }, // 2 (Append-Only per OD-2026-12-13-01)
  { resource: "account", moduleCode: "M02", actions: ["read", "create", "update", "deactivate", "posting_map.manage"] }, // 5
  { resource: "journal", moduleCode: "M03", actions: ["read", "create", "update"] }, // 3
  { resource: "fiscal_period", moduleCode: "M03", actions: ["read", "create", "close", "reopen", "lock"] }, // 5
  { resource: "journal_draft", moduleCode: "M01", actions: ["read", "create", "update", "delete", "validate", "post"] }, // 6
  { resource: "journal_entry", moduleCode: "M01", actions: ["read", "post", "reverse"] }, // 3
  { resource: "ledger", moduleCode: "M01", actions: ["read", "trial_balance.read", "statement.read"] }, // 3
  { resource: "audit_event", moduleCode: "M55", actions: ["read", "export"] }, // 2
  { resource: "approval", moduleCode: "M45", actions: ["read", "submit", "approve", "reject"] }, // 4
  { resource: "party_identity", moduleCode: "M06", actions: ["read", "create", "update"] }, // 3
  { resource: "party_link", moduleCode: "M06", actions: ["read", "create", "update", "credit_limit.manage", "statement.read"] }, // 5
  { resource: "uom", moduleCode: "M22", actions: ["read", "create", "update", "conversion.manage"] }, // 4
  { resource: "item", moduleCode: "M18", actions: ["read", "create", "update", "deactivate", "cost.read", "price.manage", "barcode.manage"] }, // 7
  { resource: "warehouse", moduleCode: "M19", actions: ["read", "create", "update", "activate", "suspend", "close", "location.manage"] }, // 7
  { resource: "stock_movement", moduleCode: "M18", actions: ["read", "export"] }, // 2
  { resource: "stock_reservation", moduleCode: "M18", actions: ["read", "create", "release"] }, // 3
  { resource: "stock_transfer", moduleCode: "M20", actions: ["read", "create", "dispatch", "receive", "cancel"] }, // 5
  { resource: "stock_count", moduleCode: "M21", actions: ["read", "create", "record_line", "finalize", "post_variance"] }, // 5
  { resource: "stock_adjustment", moduleCode: "M21", actions: ["read", "create", "post"] }, // 3
  { resource: "fifo_layer", moduleCode: "M23", actions: ["read", "cost.read"] }, // 2
  { resource: "tax_policy", moduleCode: "M02", actions: ["read", "create", "publish", "deactivate"] }, // 4
  { resource: "sales_invoice", moduleCode: "M10", actions: ["read", "create", "update", "post", "reverse", "print", "margin.read"] }, // 7
  { resource: "sales_return", moduleCode: "M12", actions: ["read", "create", "post"] }, // 3
  { resource: "supplier_invoice", moduleCode: "M16", actions: ["read", "create", "update", "post", "reverse", "match"] }, // 6
  { resource: "purchase_return", moduleCode: "M17", actions: ["read", "create", "post"] }, // 3
  { resource: "cash_account", moduleCode: "M25", actions: ["read", "create", "update", "deactivate"] }, // 4
  { resource: "bank_account", moduleCode: "M27", actions: ["read", "create", "update", "deactivate"] }, // 4
  { resource: "cash_receipt", moduleCode: "M28", actions: ["read", "create", "post", "reverse"] }, // 4
  { resource: "payment", moduleCode: "M28", actions: ["read", "create", "post", "reverse"] }, // 4
  { resource: "treasury_transfer", moduleCode: "M26", actions: ["read", "create", "post", "reverse"] }, // 4
  { resource: "allocation", moduleCode: "M30", actions: ["read", "apply", "unapply"] }, // 3
  { resource: "bank_reconciliation", moduleCode: "M29", actions: ["read", "import", "match", "finalize"] }, // 4
  { resource: "fixed_asset", moduleCode: "M32", actions: ["read", "create", "update", "capitalize", "dispose"] }, // 5
  { resource: "depreciation", moduleCode: "M33", actions: ["read", "preview", "post", "reverse"] }, // 4
  { resource: "expense_claim", moduleCode: "M34", actions: ["read", "submit", "approve", "reimburse"] }, // 4
  { resource: "report", moduleCode: "M52", actions: ["financial.read", "inventory.read", "aging.read", "tax.read", "cost_margin.read"] }, // 5
  { resource: "export", moduleCode: "M56", actions: ["csv", "pdf", "backup.export", "backup.restore"] }, // 4
  { resource: "attachment", moduleCode: "M49", actions: ["read", "upload", "delete"] }, // 3
  { resource: "ai", moduleCode: "EXT-AI", actions: ["advisor.read", "scanner.extract"] }, // 2
  { resource: "device", moduleCode: "M57", actions: ["read", "register", "suspend", "revoke"] }, // 4
  { resource: "payroll_run", moduleCode: "M38", actions: ["read"] }, // 1
  { resource: "project", moduleCode: "M40", actions: ["read", "create", "update", "complete", "cancel"] }, // 5
  { resource: "time_entry", moduleCode: "M40", actions: ["read", "create", "update", "submit", "approve", "reject"] }, // 6
  { resource: "work_order", moduleCode: "M41", actions: ["read", "create", "update", "assign", "complete", "cancel"] }, // 6
  { resource: "bom", moduleCode: "M42", actions: ["read", "create", "update", "deactivate"] }, // 4
  { resource: "production_order", moduleCode: "M43", actions: ["read", "create", "update", "release", "complete", "cancel"] }, // 6
  { resource: "booking_resource", moduleCode: "M44", actions: ["read", "create", "update", "deactivate"] }, // 4
  { resource: "booking", moduleCode: "M44", actions: ["read", "create", "update", "check_in", "check_out", "cancel"] }, // 6
  { resource: "crm_lead", moduleCode: "M46", actions: ["read", "create", "update", "convert"] }, // 4
  { resource: "crm_opportunity", moduleCode: "M46", actions: ["read", "create", "update", "close"] }, // 4
  { resource: "approval_workflow", moduleCode: "M50", actions: ["read", "create", "update", "activate", "deactivate"] }, // 5
  { resource: "custom_report", moduleCode: "M53", actions: ["read", "create", "update", "run", "deactivate"] }, // 5
  { resource: "e_invoice", moduleCode: "M54", actions: ["read", "submit", "configure", "cancel"] }, // 4
  { resource: "print_layout", moduleCode: "M59", actions: ["read", "create", "update", "publish"] }, // 4
  { resource: "printer_profile", moduleCode: "M60", actions: ["read", "create", "update", "deactivate"] }, // 4
  { resource: "print_job", moduleCode: "M60", actions: ["read", "execute"] }, // 2
] as const;

// Exact 254 Core ERP permissions across 62 resources (ZERO truncation!)
export const CORE_PERMISSIONS: readonly string[] = Object.freeze(
  CORE_RESOURCE_ACTIONS.flatMap(({ resource, actions }) => actions.map((action) => `${resource}.${action}`))
);

// Dedicated OD-2026-12-13-04 Media & Profile Identity permissions (3 keys)
export const MEDIA_PROFILE_PERMISSIONS = [
  "profile.avatar.write",
  "entity.logo.write",
  "media_asset.read",
] as const;

// Owner-approved PR #13 Canonical 257-Permission Catalog (254 Core + 3 Media/Identity)
export const CANONICAL_PERMISSIONS: readonly string[] = Object.freeze([
  ...CORE_PERMISSIONS,
  ...MEDIA_PROFILE_PERMISSIONS,
]);

export const CANONICAL_PERMISSION_SET: ReadonlySet<string> = new Set<string>(CANONICAL_PERMISSIONS);
export const RECOGNIZED_PERMISSION_SET: ReadonlySet<string> = CANONICAL_PERMISSION_SET;

export const E4_E5_EXPANSION_PERMISSIONS: readonly string[] = Object.freeze([
  "payroll_run.read",
  "project.read",
  "project.create",
  "project.update",
  "project.complete",
  "project.cancel",
  "time_entry.read",
  "time_entry.create",
  "time_entry.update",
  "time_entry.submit",
  "time_entry.approve",
  "time_entry.reject",
  "work_order.read",
  "work_order.create",
  "work_order.update",
  "work_order.assign",
  "work_order.complete",
  "work_order.cancel",
  "bom.read",
  "bom.create",
  "bom.update",
  "bom.deactivate",
  "production_order.read",
  "production_order.create",
  "production_order.update",
  "production_order.release",
  "production_order.complete",
  "production_order.cancel",
  "booking_resource.read",
  "booking_resource.create",
  "booking_resource.update",
  "booking_resource.deactivate",
  "booking.read",
  "booking.create",
  "booking.update",
  "booking.check_in",
  "booking.check_out",
  "booking.cancel",
  "crm_lead.read",
  "crm_lead.create",
  "crm_lead.update",
  "crm_lead.convert",
  "crm_opportunity.read",
  "crm_opportunity.create",
  "crm_opportunity.update",
  "crm_opportunity.close",
  "approval_workflow.read",
  "approval_workflow.create",
  "approval_workflow.update",
  "approval_workflow.activate",
  "approval_workflow.deactivate",
  "custom_report.read",
  "custom_report.create",
  "custom_report.update",
  "custom_report.run",
  "custom_report.deactivate",
  "e_invoice.read",
  "e_invoice.submit",
  "e_invoice.configure",
  "e_invoice.cancel",
  "print_layout.read",
  "print_layout.create",
  "print_layout.update",
  "print_layout.publish",
  "printer_profile.read",
  "printer_profile.create",
  "printer_profile.update",
  "printer_profile.deactivate",
  "print_job.read",
  "print_job.execute"
]);

export const E4_E5_EXPANSION_ROLE_GRANTS: Readonly<Record<string, readonly RoleCode[]>> = Object.freeze({
  "payroll_run.read": [
    "owner",
    "admin",
    "accountant"
  ],
  "project.read": [
    "owner",
    "admin",
    "accountant",
    "operator",
    "viewer"
  ],
  "project.create": [
    "owner",
    "admin"
  ],
  "project.update": [
    "owner",
    "admin"
  ],
  "project.complete": [
    "owner",
    "admin"
  ],
  "project.cancel": [
    "owner",
    "admin"
  ],
  "time_entry.read": [
    "owner",
    "admin",
    "accountant",
    "operator",
    "viewer"
  ],
  "time_entry.create": [
    "owner",
    "admin",
    "operator"
  ],
  "time_entry.update": [
    "owner",
    "admin",
    "operator"
  ],
  "time_entry.submit": [
    "owner",
    "admin",
    "operator"
  ],
  "time_entry.approve": [
    "owner",
    "admin"
  ],
  "time_entry.reject": [
    "owner",
    "admin"
  ],
  "work_order.read": [
    "owner",
    "admin",
    "accountant",
    "operator",
    "viewer"
  ],
  "work_order.create": [
    "owner",
    "admin",
    "operator"
  ],
  "work_order.update": [
    "owner",
    "admin",
    "operator"
  ],
  "work_order.assign": [
    "owner",
    "admin",
    "operator"
  ],
  "work_order.complete": [
    "owner",
    "admin",
    "operator"
  ],
  "work_order.cancel": [
    "owner",
    "admin"
  ],
  "bom.read": [
    "owner",
    "admin",
    "accountant",
    "operator",
    "viewer"
  ],
  "bom.create": [
    "owner",
    "admin"
  ],
  "bom.update": [
    "owner",
    "admin"
  ],
  "bom.deactivate": [
    "owner",
    "admin"
  ],
  "production_order.read": [
    "owner",
    "admin",
    "accountant",
    "operator",
    "viewer"
  ],
  "production_order.create": [
    "owner",
    "admin",
    "operator"
  ],
  "production_order.update": [
    "owner",
    "admin",
    "operator"
  ],
  "production_order.release": [
    "owner",
    "admin",
    "operator"
  ],
  "production_order.complete": [
    "owner",
    "admin",
    "operator"
  ],
  "production_order.cancel": [
    "owner",
    "admin"
  ],
  "booking_resource.read": [
    "owner",
    "admin",
    "accountant",
    "operator",
    "viewer"
  ],
  "booking_resource.create": [
    "owner",
    "admin"
  ],
  "booking_resource.update": [
    "owner",
    "admin"
  ],
  "booking_resource.deactivate": [
    "owner",
    "admin"
  ],
  "booking.read": [
    "owner",
    "admin",
    "accountant",
    "operator",
    "viewer"
  ],
  "booking.create": [
    "owner",
    "admin",
    "operator"
  ],
  "booking.update": [
    "owner",
    "admin",
    "operator"
  ],
  "booking.check_in": [
    "owner",
    "admin",
    "operator"
  ],
  "booking.check_out": [
    "owner",
    "admin",
    "operator"
  ],
  "booking.cancel": [
    "owner",
    "admin"
  ],
  "crm_lead.read": [
    "owner",
    "admin",
    "accountant",
    "operator"
  ],
  "crm_lead.create": [
    "owner",
    "admin"
  ],
  "crm_lead.update": [
    "owner",
    "admin"
  ],
  "crm_lead.convert": [
    "owner",
    "admin"
  ],
  "crm_opportunity.read": [
    "owner",
    "admin",
    "accountant",
    "operator"
  ],
  "crm_opportunity.create": [
    "owner",
    "admin"
  ],
  "crm_opportunity.update": [
    "owner",
    "admin"
  ],
  "crm_opportunity.close": [
    "owner",
    "admin"
  ],
  "approval_workflow.read": [
    "owner",
    "admin",
    "accountant",
    "viewer"
  ],
  "approval_workflow.create": [
    "owner",
    "admin"
  ],
  "approval_workflow.update": [
    "owner",
    "admin"
  ],
  "approval_workflow.activate": [
    "owner",
    "admin"
  ],
  "approval_workflow.deactivate": [
    "owner",
    "admin"
  ],
  "custom_report.read": [
    "owner",
    "admin",
    "accountant",
    "viewer"
  ],
  "custom_report.create": [
    "owner",
    "admin",
    "accountant"
  ],
  "custom_report.update": [
    "owner",
    "admin",
    "accountant"
  ],
  "custom_report.run": [
    "owner",
    "admin",
    "accountant"
  ],
  "custom_report.deactivate": [
    "owner",
    "admin"
  ],
  "e_invoice.read": [
    "owner",
    "admin",
    "accountant"
  ],
  "e_invoice.submit": [
    "owner",
    "admin",
    "accountant"
  ],
  "e_invoice.configure": [
    "owner",
    "admin"
  ],
  "e_invoice.cancel": [
    "owner",
    "admin"
  ],
  "print_layout.read": [
    "owner",
    "admin",
    "accountant",
    "operator",
    "viewer"
  ],
  "print_layout.create": [
    "owner",
    "admin"
  ],
  "print_layout.update": [
    "owner",
    "admin"
  ],
  "print_layout.publish": [
    "owner",
    "admin"
  ],
  "printer_profile.read": [
    "owner",
    "admin",
    "accountant",
    "operator",
    "viewer"
  ],
  "printer_profile.create": [
    "owner",
    "admin"
  ],
  "printer_profile.update": [
    "owner",
    "admin"
  ],
  "printer_profile.deactivate": [
    "owner",
    "admin"
  ],
  "print_job.read": [
    "owner",
    "admin",
    "accountant",
    "operator",
    "viewer"
  ],
  "print_job.execute": [
    "owner",
    "admin",
    "operator"
  ]
});

const E4_E5_EXPANSION_PERMISSION_SET: ReadonlySet<string> = new Set(E4_E5_EXPANSION_PERMISSIONS);


if (CORE_PERMISSIONS.length !== 254) {
  throw new Error(`RBAC_INVARIANT_VIOLATION: expected 254 core keys, found ${CORE_PERMISSIONS.length}`);
}
if (CANONICAL_PERMISSIONS.length !== 257 || CANONICAL_PERMISSION_SET.size !== 257) {
  throw new Error(
    `RBAC_INVARIANT_VIOLATION: expected 257 unique canonical keys, found ${CANONICAL_PERMISSIONS.length}/${CANONICAL_PERMISSION_SET.size}`
  );
}

// Strict 5-Role Permission Matrix with explicit allow-lists (PR #13)
const OWNER_PERMS = new Set<string>(CANONICAL_PERMISSIONS);

const ADMIN_PERMS = new Set<string>(
  CANONICAL_PERMISSIONS.filter(
    (p) => p !== "export.backup.restore" && p !== "fiscal_period.lock"
  )
);

const ACCOUNTANT_PERMS = new Set<string>([
  "workspace.read",
  "workspace.members.read",
  "entity.read",
  "entity.members.read",
  "legal_entity.read",
  "site.read",
  "role.read",
  "currency.read",
  "exchange_rate.read",
  "exchange_rate.append",
  "account.read",
  "journal.read",
  "fiscal_period.read",
  "fiscal_period.close",
  "journal_draft.read",
  "journal_draft.create",
  "journal_draft.update",
  "journal_draft.delete",
  "journal_draft.validate",
  "journal_draft.post",
  "journal_entry.read",
  "journal_entry.post",
  "journal_entry.reverse",
  "ledger.read",
  "ledger.trial_balance.read",
  "ledger.statement.read",
  "audit_event.read",
  "approval.read",
  "party_identity.read",
  "party_link.read",
  "party_link.statement.read",
  "uom.read",
  "item.read",
  "item.cost.read",
  "warehouse.read",
  "stock_movement.read",
  "stock_reservation.read",
  "stock_transfer.read",
  "stock_count.read",
  "stock_count.create",
  "stock_count.record_line",
  "stock_count.finalize",
  "stock_count.post_variance",
  "stock_adjustment.read",
  "stock_adjustment.create",
  "stock_adjustment.post",
  "fifo_layer.read",
  "fifo_layer.cost.read",
  "tax_policy.read",
  "sales_invoice.read",
  "sales_invoice.create",
  "sales_invoice.update",
  "sales_invoice.post",
  "sales_invoice.reverse",
  "sales_invoice.print",
  "sales_invoice.margin.read",
  "sales_return.read",
  "sales_return.create",
  "sales_return.post",
  "supplier_invoice.read",
  "supplier_invoice.create",
  "supplier_invoice.update",
  "supplier_invoice.post",
  "supplier_invoice.reverse",
  "supplier_invoice.match",
  "purchase_return.read",
  "purchase_return.create",
  "purchase_return.post",
  "cash_account.read",
  "bank_account.read",
  "cash_receipt.read",
  "cash_receipt.create",
  "cash_receipt.post",
  "cash_receipt.reverse",
  "payment.read",
  "payment.create",
  "payment.post",
  "payment.reverse",
  "treasury_transfer.read",
  "treasury_transfer.create",
  "treasury_transfer.post",
  "treasury_transfer.reverse",
  "allocation.read",
  "allocation.apply",
  "allocation.unapply",
  "bank_reconciliation.read",
  "bank_reconciliation.import",
  "bank_reconciliation.match",
  "bank_reconciliation.finalize",
  "fixed_asset.read",
  "fixed_asset.create",
  "fixed_asset.update",
  "fixed_asset.capitalize",
  "fixed_asset.dispose",
  "depreciation.read",
  "depreciation.preview",
  "depreciation.post",
  "depreciation.reverse",
  "expense_claim.read",
  "expense_claim.submit",
  "expense_claim.approve",
  "expense_claim.reimburse",
  "report.financial.read",
  "report.inventory.read",
  "report.aging.read",
  "report.tax.read",
  "report.cost_margin.read",
  "export.csv",
  "export.pdf",
  "attachment.read",
  "attachment.upload",
  "ai.advisor.read",
  "ai.scanner.extract",
  "payroll_run.read",
  "project.read",
  "time_entry.read",
  "work_order.read",
  "bom.read",
  "production_order.read",
  "booking_resource.read",
  "booking.read",
  "crm_lead.read",
  "crm_opportunity.read",
  "approval_workflow.read",
  "custom_report.read",
  "custom_report.create",
  "custom_report.update",
  "custom_report.run",
  "e_invoice.read",
  "e_invoice.submit",
  "print_layout.read",
  "printer_profile.read",
  "print_job.read",
  "profile.avatar.write",
  "media_asset.read",
]);

const OPERATOR_PERMS = new Set<string>([
  "workspace.read",
  "entity.read",
  "site.read",
  "currency.read",
  "exchange_rate.read",
  "party_identity.read",
  "party_link.read",
  "uom.read",
  "item.read",
  "warehouse.read",
  "stock_movement.read",
  "stock_reservation.read",
  "stock_reservation.create",
  "stock_transfer.read",
  "stock_transfer.create",
  "stock_count.read",
  "stock_count.record_line",
  "sales_invoice.read",
  "sales_invoice.create",
  "sales_invoice.print",
  "cash_receipt.read",
  "cash_receipt.create",
  "expense_claim.read",
  "expense_claim.submit",
  "attachment.read",
  "attachment.upload",
  "ai.scanner.extract",
  "profile.avatar.write",
  "media_asset.read",
  "project.read",
  "time_entry.read",
  "time_entry.create",
  "time_entry.update",
  "time_entry.submit",
  "work_order.read",
  "work_order.create",
  "work_order.update",
  "work_order.assign",
  "work_order.complete",
  "bom.read",
  "production_order.read",
  "production_order.create",
  "production_order.update",
  "production_order.release",
  "production_order.complete",
  "booking_resource.read",
  "booking.read",
  "booking.create",
  "booking.update",
  "booking.check_in",
  "booking.check_out",
  "crm_lead.read",
  "crm_opportunity.read",
  "print_layout.read",
  "printer_profile.read",
  "print_job.read",
  "print_job.execute",
]);

const VIEWER_PERMS = new Set<string>([
  "workspace.read",
  "workspace.members.read",
  "entity.read",
  "entity.members.read",
  "legal_entity.read",
  "site.read",
  "role.read",
  "currency.read",
  "exchange_rate.read",
  "account.read",
  "journal.read",
  "fiscal_period.read",
  "journal_draft.read",
  "journal_entry.read",
  "ledger.read",
  "ledger.trial_balance.read",
  "ledger.statement.read",
  "approval.read",
  "party_identity.read",
  "party_link.read",
  "party_link.statement.read",
  "uom.read",
  "item.read",
  "warehouse.read",
  "stock_movement.read",
  "stock_reservation.read",
  "stock_transfer.read",
  "stock_count.read",
  "stock_adjustment.read",
  "fifo_layer.read",
  "tax_policy.read",
  "sales_invoice.read",
  "sales_return.read",
  "supplier_invoice.read",
  "purchase_return.read",
  "cash_account.read",
  "bank_account.read",
  "cash_receipt.read",
  "payment.read",
  "treasury_transfer.read",
  "allocation.read",
  "bank_reconciliation.read",
  "fixed_asset.read",
  "depreciation.read",
  "expense_claim.read",
  "report.financial.read",
  "report.inventory.read",
  "report.aging.read",
  "report.tax.read",
  "attachment.read",
  "project.read",
  "time_entry.read",
  "work_order.read",
  "bom.read",
  "production_order.read",
  "booking_resource.read",
  "booking.read",
  "approval_workflow.read",
  "custom_report.read",
  "print_layout.read",
  "printer_profile.read",
  "print_job.read",
  "profile.avatar.write",
  "media_asset.read",
]);

const ROLE_PERMISSION_MAP: Readonly<Record<RoleCode, ReadonlySet<string>>> = {
  owner: OWNER_PERMS,
  admin: ADMIN_PERMS,
  accountant: ACCOUNTANT_PERMS,
  operator: OPERATOR_PERMS,
  viewer: VIEWER_PERMS,
};

export interface PermissionCatalogEntry {
  readonly key: string;
  readonly resource: string;
  readonly action: string;
  readonly moduleCode: string;
  readonly category: "core" | "media_identity";
  readonly authoritySource: "CON-04" | "OD-2026-12-13-04" | "OD-2026-12-13-05" | "OWNER_FULL_SLICE_DELEGATION_PR13";
  readonly allowedRoles: readonly RoleCode[];
}

const RESTORED_CONF06_KEYS = new Set<string>([
  "export.backup.export",
  "export.backup.restore",
  "attachment.read",
  "attachment.upload",
  "attachment.delete",
  "ai.advisor.read",
  "ai.scanner.extract",
  "device.read",
  "device.register",
  "device.suspend",
  "device.revoke",
]);

export const PERMISSION_CATALOG_METADATA: readonly PermissionCatalogEntry[] = Object.freeze([
  ...CORE_RESOURCE_ACTIONS.flatMap(({ resource, moduleCode, actions }) =>
    actions.map((action): PermissionCatalogEntry => {
      const key = `${resource}.${action}`;
      return {
        key,
        resource,
        action,
        moduleCode,
        category: "core",
        authoritySource: E4_E5_EXPANSION_PERMISSION_SET.has(key) ? "OWNER_FULL_SLICE_DELEGATION_PR13" : RESTORED_CONF06_KEYS.has(key) ? "OD-2026-12-13-05" : "CON-04",
        allowedRoles: ALL_ROLE_CODES.filter((role) => ROLE_PERMISSION_MAP[role].has(key)),
      };
    })
  ),
  ...MEDIA_PROFILE_PERMISSIONS.map((key): PermissionCatalogEntry => {
    const dot = key.indexOf(".");
    return {
      key,
      resource: key.slice(0, dot),
      action: key.slice(dot + 1),
      moduleCode: "EXT-DEV",
      category: "media_identity",
      authoritySource: "OD-2026-12-13-04",
      allowedRoles: ALL_ROLE_CODES.filter((role) => ROLE_PERMISSION_MAP[role].has(key)),
    };
  }),
]);

export function getRolePermissions(role: RoleCode): readonly string[] {
  return Array.from(ROLE_PERMISSION_MAP[role]);
}

export function hasPermission(role: RoleCode, permission: string): boolean {
  if (!RECOGNIZED_PERMISSION_SET.has(permission)) {
    return false; // Deny-by-Default for any unknown permission key
  }
  return ROLE_PERMISSION_MAP[role].has(permission);
}

export function assertPermission(role: RoleCode, permission: string): void {
  if (!hasPermission(role, permission)) {
    throw new MizanApiError("FORBIDDEN", `Role '${role}' is denied permission '${permission}'.`, {
      required_action: permission,
    });
  }
}

const SENSITIVE_COST_MARGIN_FIELDS = new Set<string>([
  "total_cost_minor",
  "unit_cost_minor",
  "gross_margin_minor",
  "margin_bps",
  "cost_minor",
  "payroll_gross_minor",
  "payroll_net_minor",
  "base_salary_minor",
  "allowances_minor",
  "deductions_minor",
  "gross_minor",
  "net_minor",
]);

/**
 * Strips sensitive cost/margin/payroll fields from outbound JSON records when the actor's role
 * lacks `sales_invoice.margin.read` / `item.cost.read` / `report.cost_margin.read`.
 */
export function projectSensitiveFields<T extends Record<string, unknown>>(
  role: RoleCode,
  record: T
): Record<string, unknown> {
  const canReadCostAndMargin =
    hasPermission(role, "sales_invoice.margin.read") &&
    hasPermission(role, "item.cost.read") &&
    hasPermission(role, "report.cost_margin.read");
  if (canReadCostAndMargin) {
    return { ...record };
  }
  const projected: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(record)) {
    if (SENSITIVE_COST_MARGIN_FIELDS.has(key)) {
      continue;
    }
    projected[key] = val;
  }
  return projected;
}
