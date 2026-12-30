import { z } from "zod";

/**
 * MIZAN ERP — Wave 3 V1.0 Operational Closure Zod Schemas
 *
 * Covers:
 * - M01: Journal Register list / search / filter / pagination / detail
 * - M02: Chart of Accounts CRUD + 30-key Posting Maps (`0015` chk_posting_maps_mapping_key)
 * - M03: Fiscal Period Creation (btree_gist non-overlapping guard)
 * - M30/M31 functional coverage: AR Receivables, Customer Statement, Unified AR/AP Aging + GL Recon
 * - M45: Unified Maker-Checker Approvals Inbox over real domain documents
 * - M55: Audit Events pagination envelope (`offset`, `limit`, `total_count`)
 *
 * Strict Rules:
 * - Zero floats: all monetary amounts are signed/unsigned integer minor-unit strings.
 * - Zero forced default currency / country / tax (CON-13).
 * - `.strict()` rejects undeclared / spoofed fields.
 */

export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const MINOR_AMOUNT_REGEX = /^-?\d+$/;
export const UNSIGNED_MINOR_REGEX = /^\d+$/;
export const CURRENCY_CODE_REGEX = /^[A-Z]{3}$/;

export const CANONICAL_POSTING_MAP_KEYS_30 = [
  "ar_control",
  "ap_control",
  "inventory_control",
  "grni_control",
  "cash_control",
  "bank_control",
  "sales_revenue",
  "sales_returns",
  "cogs",
  "purchase_allowance",
  "purchase_expense",
  "purchase_price_variance",
  "tax_output",
  "tax_input",
  "fx_gain_loss",
  "retained_earnings",
  "depreciation_expense",
  "accumulated_depreciation",
  "inventory_variance",
  "inventory_gain",
  "inventory_loss",
  "fixed_asset_control",
  "cip_control",
  "expense_payable",
  "bank_charges",
  "interest_income",
  "asset_disposal_gain_loss",
  "unrealized_fx_gain_loss",
  "realized_fx_gain_loss",
  "fx_clearing",
] as const;

export const PostingMapKeySchema = z.enum(CANONICAL_POSTING_MAP_KEYS_30);
export type PostingMapKey = z.infer<typeof PostingMapKeySchema>;

export const LedgerAccountClassSchema = z.enum([
  "asset",
  "liability",
  "equity",
  "revenue",
  "expense",
  "fx_position",
]);
export type LedgerAccountClass = z.infer<typeof LedgerAccountClassSchema>;

export const NormalSideSchema = z.enum(["debit", "credit"]);
export type NormalSide = z.infer<typeof NormalSideSchema>;

// =============================================================================
// M01 — Journal Register List / Search / Filter / Detail
// =============================================================================

export const JournalRegisterQuerySchema = z
  .object({
    from_date: z.string().regex(ISO_DATE_REGEX).optional(),
    to_date: z.string().regex(ISO_DATE_REGEX).optional(),
    fiscal_period_id: z.string().uuid().optional(),
    document_number: z.string().trim().min(1).max(120).optional(),
    search: z.string().trim().min(1).max(160).optional(),
    status: z.enum(["posted", "reversal", "reversed"]).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict();

export const JournalRegisterItemSchema = z.object({
  id: z.string().uuid(),
  document_number: z.string(),
  entry_number: z.string(),
  fiscal_period_id: z.string().uuid(),
  fiscal_period_code: z.string().nullable(),
  entry_date: z.string().regex(ISO_DATE_REGEX),
  description: z.string(),
  status: z.enum(["posted", "reversal", "reversed"]),
  reversal_of_id: z.string().uuid().nullable(),
  reversed_by_id: z.string().uuid().nullable(),
  reversed_by_document_number: z.string().nullable(),
  total_debit_base_minor: z.string().regex(MINOR_AMOUNT_REGEX),
  total_credit_base_minor: z.string().regex(MINOR_AMOUNT_REGEX),
  line_count: z.number().int().nonnegative(),
  created_by_user_id: z.string().uuid(),
  created_by_name: z.string(),
  created_at_utc: z.string(),
});

export const JournalEntryLineDetailSchema = z.object({
  id: z.string().uuid(),
  line_no: z.number().int().positive(),
  account_id: z.string().uuid(),
  account_code: z.string(),
  account_name: z.string(),
  currency_code: z.string().regex(CURRENCY_CODE_REGEX),
  amount_minor: z.string().regex(MINOR_AMOUNT_REGEX),
  exchange_rate: z.string(),
  base_amount_minor: z.string().regex(MINOR_AMOUNT_REGEX),
  memo: z.string(),
});

export const JournalEntryDetailSchema = JournalRegisterItemSchema.extend({
  lines: z.array(JournalEntryLineDetailSchema),
});

export const JournalRegisterListOutputSchema = z.object({
  accounting_entity_id: z.string().uuid(),
  total_count: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
  items: z.array(JournalRegisterItemSchema),
});

// =============================================================================
// M02 — Chart of Accounts CRUD & Posting Maps
// =============================================================================

export const CreateAccountPayloadSchema = z
  .object({
    code: z.string().trim().min(1).max(32),
    name: z.string().trim().min(1).max(160),
    account_class: LedgerAccountClassSchema,
    normal_side: NormalSideSchema,
    currency_code: z.string().trim().toUpperCase().regex(CURRENCY_CODE_REGEX),
    parent_id: z.string().uuid().nullable().optional(),
    is_postable: z.boolean().default(true),
    is_fx_position: z.boolean().default(false),
  })
  .strict();

export const UpdateAccountPayloadSchema = z
  .object({
    expected_version: z.number().int().positive(),
    name: z.string().trim().min(1).max(160).optional(),
    parent_id: z.string().uuid().nullable().optional(),
    is_postable: z.boolean().optional(),
    is_fx_position: z.boolean().optional(),
  })
  .strict()
  .refine(
    (d) =>
      d.name !== undefined ||
      d.parent_id !== undefined ||
      d.is_postable !== undefined ||
      d.is_fx_position !== undefined,
    { message: "At least one updatable account field must be provided." }
  );

export const DeactivateAccountPayloadSchema = z
  .object({
    expected_version: z.number().int().positive(),
    reason: z.string().trim().min(3).max(300).optional(),
  })
  .strict();

export const LedgerAccountOutputSchema = z.object({
  id: z.string().uuid(),
  accounting_entity_id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  account_class: LedgerAccountClassSchema,
  normal_side: NormalSideSchema,
  currency_code: z.string().regex(CURRENCY_CODE_REGEX),
  parent_id: z.string().uuid().nullable(),
  is_postable: z.boolean(),
  is_fx_position: z.boolean(),
  is_active: z.boolean(),
  has_postings: z.boolean(),
  version: z.number().int().positive(),
  created_at_utc: z.string(),
});

export const ListAccountsQuerySchema = z
  .object({
    include_inactive: z.enum(["true", "false"]).optional(),
    is_active: z.enum(["true", "false"]).optional(),
    is_postable: z.enum(["true", "false"]).optional(),
    account_class: LedgerAccountClassSchema.optional(),
    search: z.string().trim().min(1).max(160).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict();

export const AccountsListOutputSchema = z.object({
  accounting_entity_id: z.string().uuid(),
  total_count: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
  items: z.array(LedgerAccountOutputSchema),
});

export const UpsertPostingMapPayloadSchema = z
  .object({
    account_id: z.string().uuid(),
    is_active: z.boolean().default(true),
  })
  .strict();

export const PostingMapOutputSchema = z.object({
  id: z.string().uuid(),
  accounting_entity_id: z.string().uuid(),
  mapping_key: PostingMapKeySchema,
  account_id: z.string().uuid(),
  account_code: z.string(),
  account_name: z.string(),
  account_class: LedgerAccountClassSchema,
  is_active: z.boolean(),
  updated_by_user_id: z.string().uuid(),
  updated_at_utc: z.string(),
});

// =============================================================================
// M03 — Fiscal Period Creation
// =============================================================================

export const CreateFiscalPeriodPayloadSchema = z
  .object({
    code: z.string().trim().min(2).max(40),
    name: z.string().trim().min(2).max(160),
    start_date: z.string().regex(ISO_DATE_REGEX),
    end_date: z.string().regex(ISO_DATE_REGEX),
  })
  .strict()
  .refine((d) => d.start_date <= d.end_date, {
    message: "start_date must be less than or equal to end_date.",
    path: ["end_date"],
  });

export const FiscalPeriodOutputSchema = z.object({
  id: z.string().uuid(),
  accounting_entity_id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  start_date: z.string().regex(ISO_DATE_REGEX),
  end_date: z.string().regex(ISO_DATE_REGEX),
  status: z.enum(["open", "closing", "closed", "locked"]),
  close_type: z.string().nullable(),
  close_version: z.number().int().nonnegative(),
  closed_at_utc: z.string().nullable(),
  version: z.number().int().positive(),
});

// =============================================================================
// AR Receivables, Customer Statement & Unified Historical AR/AP Aging
// =============================================================================

export const ReceivableItemSchema = z.object({
  sales_invoice_id: z.string().uuid(),
  document_number: z.string(),
  party_link_id: z.string().uuid(),
  customer_code: z.string().nullable(),
  customer_name: z.string(),
  issue_date: z.string().regex(ISO_DATE_REGEX),
  due_date: z.string().regex(ISO_DATE_REGEX),
  currency_code: z.string().regex(CURRENCY_CODE_REGEX),
  invoiced_minor: z.string().regex(MINOR_AMOUNT_REGEX),
  returned_minor: z.string().regex(MINOR_AMOUNT_REGEX),
  allocated_minor: z.string().regex(MINOR_AMOUNT_REGEX),
  outstanding_minor: z.string().regex(MINOR_AMOUNT_REGEX),
  status: z.enum(["open", "partially_paid"]),
});

export const ReceivablesListOutputSchema = z.object({
  accounting_entity_id: z.string().uuid(),
  as_of_date: z.string().regex(ISO_DATE_REGEX),
  total_count: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
  items: z.array(ReceivableItemSchema),
});

export const CustomerStatementLineSchema = z.object({
  date: z.string().regex(ISO_DATE_REGEX),
  document_type: z.enum(["sales_invoice", "sales_return", "cash_receipt", "allocation"]),
  document_id: z.string().uuid(),
  document_number: z.string(),
  reference: z.string().nullable(),
  currency_code: z.string().regex(CURRENCY_CODE_REGEX),
  debit_minor: z.string().regex(UNSIGNED_MINOR_REGEX),
  credit_minor: z.string().regex(UNSIGNED_MINOR_REGEX),
  running_balance_minor: z.string().regex(MINOR_AMOUNT_REGEX),
});

export const CustomerStatementCurrencySectionSchema = z.object({
  currency_code: z.string().regex(CURRENCY_CODE_REGEX),
  opening_balance_minor: z.string().regex(MINOR_AMOUNT_REGEX),
  closing_balance_minor: z.string().regex(MINOR_AMOUNT_REGEX),
  total_debit_minor: z.string().regex(UNSIGNED_MINOR_REGEX),
  total_credit_minor: z.string().regex(UNSIGNED_MINOR_REGEX),
  lines: z.array(CustomerStatementLineSchema),
});

export const CustomerStatementOutputSchema = z.object({
  accounting_entity_id: z.string().uuid(),
  customer_id: z.string().uuid(),
  customer_code: z.string().nullable(),
  customer_name: z.string(),
  from_date: z.string().regex(ISO_DATE_REGEX),
  to_date: z.string().regex(ISO_DATE_REGEX),
  currencies: z.array(CustomerStatementCurrencySectionSchema),
});

export const AgingCurrencyReconciliationSchema = z.object({
  currency_code: z.string().regex(CURRENCY_CODE_REGEX),
  control_account_id: z.string().uuid().nullable(),
  control_account_code: z.string().nullable(),
  subledger_balance_minor: z.string().regex(MINOR_AMOUNT_REGEX),
  gl_control_balance_minor: z.string().regex(MINOR_AMOUNT_REGEX).nullable(),
  variance_minor: z.string().regex(MINOR_AMOUNT_REGEX).nullable(),
  status: z.enum(["RECONCILED", "UNRECONCILED", "UNMAPPED_CONTROL_ACCOUNT"]),
  buckets: z.object({
    current: z.string().regex(MINOR_AMOUNT_REGEX),
    days_1_30: z.string().regex(MINOR_AMOUNT_REGEX),
    days_31_60: z.string().regex(MINOR_AMOUNT_REGEX),
    days_61_90: z.string().regex(MINOR_AMOUNT_REGEX),
    days_91_plus: z.string().regex(MINOR_AMOUNT_REGEX),
  }),
});

export const AgingReportItemSchema = z.object({
  document_id: z.string().uuid(),
  document_number: z.string(),
  party_link_id: z.string().uuid(),
  party_code: z.string().nullable(),
  party_name: z.string(),
  issue_date: z.string().regex(ISO_DATE_REGEX),
  due_date: z.string().regex(ISO_DATE_REGEX),
  currency_code: z.string().regex(CURRENCY_CODE_REGEX),
  invoiced_minor: z.string().regex(MINOR_AMOUNT_REGEX),
  adjusted_minor: z.string().regex(MINOR_AMOUNT_REGEX),
  allocated_minor: z.string().regex(MINOR_AMOUNT_REGEX),
  outstanding_minor: z.string().regex(MINOR_AMOUNT_REGEX),
  days_past_due: z.number().int().nonnegative(),
  aging_bucket: z.enum(["current", "days_1_30", "days_31_60", "days_61_90", "days_91_plus"]),
});

export const UnifiedAgingReportOutputSchema = z.object({
  accounting_entity_id: z.string().uuid(),
  ledger_type: z.enum(["ar", "ap"]),
  as_of_date: z.string().regex(ISO_DATE_REGEX),
  total_count: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
  reconciliation_status: z.enum(["RECONCILED", "UNRECONCILED"]),
  by_currency: z.array(AgingCurrencyReconciliationSchema),
  items: z.array(AgingReportItemSchema),
});

// =============================================================================
// M45 — Unified Maker-Checker Approvals Inbox
// =============================================================================

export const ApprovalDocumentTypeSchema = z.enum([
  "supplier_invoice",
  "supplier_payment",
  "stock_transfer",
  "expense_claim",
  "depreciation_run",
  "fx_revaluation",
  "remittance_change_request",
  "exchange_rate_proposal",
]);
export type ApprovalDocumentType = z.infer<typeof ApprovalDocumentTypeSchema>;

export const ApprovalStatusSchema = z.enum(["pending", "approved", "rejected", "expired"]);
export type ApprovalStatus = z.infer<typeof ApprovalStatusSchema>;

export const SubmitApprovalRequestPayloadSchema = z
  .object({
    document_type: ApprovalDocumentTypeSchema,
    document_id: z.string().uuid(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const DecideApprovalPayloadSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    note: z.string().trim().max(500).optional(),
    expected_version: z.number().int().positive().optional(),
  })
  .strict()
  .refine(
    (d) => d.decision !== "reject" || (typeof d.note === "string" && d.note.trim().length >= 3),
    { message: "Rejection requires a decision note of at least 3 characters.", path: ["note"] }
  );


export const ApprovalWorkflowStepInputSchema = z.object({ required_role_code: z.enum(["owner", "admin"]) }).strict();
export const CreateApprovalWorkflowPayloadSchema = z.object({ workflow_code: z.string().trim().min(2).max(64), document_type: ApprovalDocumentTypeSchema, min_amount_minor: z.string().regex(UNSIGNED_MINOR_REGEX), steps: z.array(ApprovalWorkflowStepInputSchema).min(1).max(20) }).strict();
export const UpdateApprovalWorkflowPayloadSchema = z.object({ expected_version: z.number().int().min(1), workflow_code: z.string().trim().min(2).max(64), document_type: ApprovalDocumentTypeSchema, min_amount_minor: z.string().regex(UNSIGNED_MINOR_REGEX), steps: z.array(ApprovalWorkflowStepInputSchema).min(1).max(20) }).strict();
export const ApprovalWorkflowVersionPayloadSchema = z.object({ expected_version: z.number().int().min(1) }).strict();
export const ApprovalWorkflowOutputSchema = z.object({
  id: z.string().uuid(), accounting_entity_id: z.string().uuid(), workflow_code: z.string(), document_type: ApprovalDocumentTypeSchema,
  min_amount_minor: z.string().regex(UNSIGNED_MINOR_REGEX), is_active: z.boolean(), version: z.number().int().min(1),
  steps: z.array(z.object({ id: z.string().uuid(), step_order: z.number().int().min(1), required_role_code: z.enum(["owner", "admin"]) })),
});
export type ApprovalWorkflowOutput = z.infer<typeof ApprovalWorkflowOutputSchema>;

export const ApprovalInboxItemSchema = z.object({
  id: z.string().uuid(),
  source: z.enum(["approval_instance", "domain_document"]),
  document_type: ApprovalDocumentTypeSchema,
  entity_table: z.string(),
  document_id: z.string().uuid(),
  document_number: z.string(),
  status: ApprovalStatusSchema,
  workflow_status: z.string(),
  summary: z.string(),
  expected_impact: z.string(),
  currency_code: z.string().nullable(),
  amount_minor: z.string().nullable(),
  version: z.number().int().positive().nullable(),
  maker_user_id: z.string().uuid(),
  maker_name: z.string(),
  checker_user_id: z.string().uuid().nullable(),
  checker_name: z.string().nullable(),
  decision_note: z.string().nullable(),
  created_at_utc: z.string(),
  decided_at_utc: z.string().nullable(),
  can_current_actor_decide: z.boolean(),
  supports_reject: z.boolean(),
  reject_block_reason: z.string().nullable(),
  workflow_id: z.string().uuid().nullable().optional(), chain_id: z.string().uuid().nullable().optional(),
  step_order: z.number().int().positive().nullable().optional(), total_steps: z.number().int().positive().nullable().optional(),
  required_role_code: z.enum(["owner", "admin"]).nullable().optional(),
  prior_approvers: z.array(z.object({ user_id: z.string().uuid(), display_name: z.string(), step_order: z.number().int().positive(), decided_at_utc: z.string() })).optional(),
});

export const ApprovalInboxListOutputSchema = z.object({
  accounting_entity_id: z.string().uuid(),
  total_count: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
  items: z.array(ApprovalInboxItemSchema),
});

export type JournalRegisterItem = z.infer<typeof JournalRegisterItemSchema>;
export type JournalEntryDetail = z.infer<typeof JournalEntryDetailSchema>;
export type LedgerAccountOutput = z.infer<typeof LedgerAccountOutputSchema>;
export type PostingMapOutput = z.infer<typeof PostingMapOutputSchema>;
export type FiscalPeriodOutput = z.infer<typeof FiscalPeriodOutputSchema>;
export type ReceivableItem = z.infer<typeof ReceivableItemSchema>;
export type CustomerStatementOutput = z.infer<typeof CustomerStatementOutputSchema>;
export type UnifiedAgingReportOutput = z.infer<typeof UnifiedAgingReportOutputSchema>;
export type ApprovalInboxItem = z.infer<typeof ApprovalInboxItemSchema>;
export type CreateApprovalWorkflowPayload = z.infer<typeof CreateApprovalWorkflowPayloadSchema>;
export type UpdateApprovalWorkflowPayload = z.infer<typeof UpdateApprovalWorkflowPayloadSchema>;
