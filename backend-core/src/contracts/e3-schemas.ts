import { z } from "zod";
import { CreateSalesInvoicePayloadSchema, PositiveFxRateStringSchema } from "./domain-schemas.js";
import { CreateSupplierInvoicePayloadSchema } from "./p2p-schemas.js";

const MINOR_UNIT_STRING_REGEX = /^[0-9]+$/;
const POSITIVE_MINOR_UNIT_STRING_REGEX = /^[1-9][0-9]*$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const NonNegativeMinorStringSchema = z
  .string()
  .regex(MINOR_UNIT_STRING_REGEX, "Amount must be a non-negative integer minor-unit string.");

export const PositiveMinorStringSchema = z
  .string()
  .regex(POSITIVE_MINOR_UNIT_STRING_REGEX, "Amount must be a positive integer minor-unit string.");

export const IsoDateOnlySchema = z
  .string()
  .regex(ISO_DATE_REGEX, "Date must be YYYY-MM-DD.");

export const CurrencyCodeSchema = z
  .string()
  .trim()
  .min(3)
  .max(6)
  .regex(/^[A-Z]{3,6}$/, "Currency code must be uppercase 3..6 letters.");

// =============================================================================
// M07 — Quotations & Price Tiers (+ CRM Leads/Opportunities)
// =============================================================================

export const QuotationStatusSchema = z.enum(["draft", "sent", "accepted", "expired", "converted"]);
export type QuotationStatus = z.infer<typeof QuotationStatusSchema>;

export const CreateQuotationLineSchema = z.strictObject({
  item_id: z.string().uuid(),
  warehouse_id: z.string().uuid(),
  qty_scaled: PositiveMinorStringSchema,
  unit_price_minor: NonNegativeMinorStringSchema,
  tax_rate_id: z.string().uuid().optional(),
  tax_category: z.enum(["exempt", "zero_rated", "out_of_scope"]).optional(),
}).superRefine((val, ctx) => {
  const hasRate = typeof val.tax_rate_id === "string";
  const hasCat = typeof val.tax_category === "string";
  if (hasRate === hasCat) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Exactly one of tax_rate_id or tax_category (exempt, zero_rated, out_of_scope) is required.",
      path: [hasRate ? "tax_category" : "tax_rate_id"],
    });
  }
});

export const CreateQuotationPayloadSchema = z.strictObject({
  party_link_id: z.string().uuid(),
  document_number: z.string().trim().min(2).max(64).optional(),
  issue_date: IsoDateOnlySchema,
  valid_until: IsoDateOnlySchema,
  currency_code: CurrencyCodeSchema,
  grand_total_minor: NonNegativeMinorStringSchema,
  lines: z.array(CreateQuotationLineSchema).min(1).max(200),
});
export type CreateQuotationPayload = z.infer<typeof CreateQuotationPayloadSchema>;

export const CreateQuotationRevisionPayloadSchema = z.strictObject({
  issue_date: IsoDateOnlySchema,
  valid_until: IsoDateOnlySchema,
  currency_code: CurrencyCodeSchema,
  grand_total_minor: NonNegativeMinorStringSchema,
  lines: z.array(CreateQuotationLineSchema).min(1).max(200),
});
export type CreateQuotationRevisionPayload = z.infer<typeof CreateQuotationRevisionPayloadSchema>;

export const TransitionQuotationPayloadSchema = z.strictObject({
  target_status: z.enum(["sent", "accepted", "expired"]),
});
export type TransitionQuotationPayload = z.infer<typeof TransitionQuotationPayloadSchema>;

export const CreatePriceTierPayloadSchema = z.strictObject({
  item_id: z.string().uuid(),
  tier_code: z.string().trim().min(2).max(40),
  currency_code: CurrencyCodeSchema,
  min_qty_scaled: PositiveMinorStringSchema,
  unit_price_minor: NonNegativeMinorStringSchema,
});
export type CreatePriceTierPayload = z.infer<typeof CreatePriceTierPayloadSchema>;

export const CreateCrmLeadPayloadSchema = z.strictObject({
  lead_code: z.string().trim().min(2).max(40).optional(),
  contact_name: z.string().trim().min(2).max(160),
  organization_name: z.string().trim().max(160).optional(),
});
export type CreateCrmLeadPayload = z.infer<typeof CreateCrmLeadPayloadSchema>;

export const CreateCrmOpportunityPayloadSchema = z.strictObject({
  lead_id: z.string().uuid().optional(),
  party_link_id: z.string().uuid().optional(),
  title: z.string().trim().min(2).max(160),
  currency_code: CurrencyCodeSchema,
  expected_value_minor: NonNegativeMinorStringSchema,
  probability_bps: z.number().int().min(0).max(10000).optional(),
});
export type CreateCrmOpportunityPayload = z.infer<typeof CreateCrmOpportunityPayloadSchema>;


export const UpdateCrmLeadPayloadSchema = z.strictObject({
  contact_name: z.string().trim().min(2).max(160).optional(),
  organization_name: z.string().trim().max(160).nullable().optional(),
  stage: z.enum(["new", "qualified", "disqualified"]).optional(),
}).refine((v) => Object.keys(v).length > 0, "At least one CRM lead field must be supplied.");
export type UpdateCrmLeadPayload = z.infer<typeof UpdateCrmLeadPayloadSchema>;
export const ConvertCrmLeadPayloadSchema = z.strictObject({
  existing_party_link_id: z.string().uuid().optional(),
  new_party: z.strictObject({
    display_name: z.string().trim().min(2).max(160),
    tax_identifier: z.string().trim().max(80).optional(),
    phone: z.string().trim().max(40).optional(),
    email: z.string().trim().email().max(254).optional(),
    currency_code: CurrencyCodeSchema.optional(),
    control_account_id: z.string().uuid().optional(),
  }).optional(),
  opportunity: z.strictObject({
    title: z.string().trim().min(2).max(160),
    currency_code: CurrencyCodeSchema,
    expected_value_minor: NonNegativeMinorStringSchema,
    probability_bps: z.number().int().min(0).max(10000).optional(),
  }).optional(),
}).superRefine((v, ctx) => {
  if ((v.existing_party_link_id !== undefined) === (v.new_party !== undefined)) ctx.addIssue({
    code: z.ZodIssueCode.custom, message: "Provide exactly one of existing_party_link_id or new_party.", path: ["existing_party_link_id"]
  });
});
export type ConvertCrmLeadPayload = z.infer<typeof ConvertCrmLeadPayloadSchema>;
export const UpdateCrmOpportunityPayloadSchema = z.strictObject({
  title: z.string().trim().min(2).max(160).optional(),
  currency_code: CurrencyCodeSchema.optional(),
  expected_value_minor: NonNegativeMinorStringSchema.optional(),
  probability_bps: z.number().int().min(0).max(10000).optional(),
  stage: z.enum(["discovery", "proposal", "negotiation"]).optional(),
}).refine((v) => Object.keys(v).length > 0, "At least one CRM opportunity field must be supplied.");
export type UpdateCrmOpportunityPayload = z.infer<typeof UpdateCrmOpportunityPayloadSchema>;
export const CloseCrmOpportunityPayloadSchema = z.strictObject({ target_stage: z.enum(["won", "lost"]) });
export type CloseCrmOpportunityPayload = z.infer<typeof CloseCrmOpportunityPayloadSchema>;

// =============================================================================
// M08 — Sales Orders
// =============================================================================

export const SalesOrderStatusSchema = z.enum([
  "draft",
  "open",
  "partially_delivered",
  "fulfilled",
  "cancelled",
]);
export type SalesOrderStatus = z.infer<typeof SalesOrderStatusSchema>;

export const CreateSalesOrderLineSchema = z.strictObject({
  item_id: z.string().uuid(),
  warehouse_id: z.string().uuid(),
  qty_ordered_scaled: PositiveMinorStringSchema,
  unit_price_minor: NonNegativeMinorStringSchema,
  tax_rate_id: z.string().uuid().optional(),
  tax_category: z.enum(["exempt", "zero_rated", "out_of_scope"]).optional(),
}).superRefine((val, ctx) => {
  const hasRate = typeof val.tax_rate_id === "string";
  const hasCat = typeof val.tax_category === "string";
  if (hasRate === hasCat) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Exactly one of tax_rate_id or tax_category (exempt, zero_rated, out_of_scope) is required.",
      path: [hasRate ? "tax_category" : "tax_rate_id"],
    });
  }
});

export const CreateSalesOrderPayloadSchema = z.strictObject({
  quotation_id: z.string().uuid().optional(),
  party_link_id: z.string().uuid(),
  document_number: z.string().trim().min(2).max(64).optional(),
  order_date: IsoDateOnlySchema,
  currency_code: CurrencyCodeSchema,
  grand_total_minor: NonNegativeMinorStringSchema.optional(),
  lines: z.array(CreateSalesOrderLineSchema).min(1).max(200),
});
export type CreateSalesOrderPayload = z.infer<typeof CreateSalesOrderPayloadSchema>;

export const TransitionSalesOrderPayloadSchema = z.strictObject({
  target_status: z.enum(["open", "cancelled"]),
});
export type TransitionSalesOrderPayload = z.infer<typeof TransitionSalesOrderPayloadSchema>;

// =============================================================================
// M09 — POS Sessions & Retail Checkout
// =============================================================================

export const OpenPosSessionPayloadSchema = z.strictObject({
  cash_account_id: z.string().uuid(),
  site_id: z.string().uuid().optional(),
  session_code: z.string().trim().min(2).max(48).optional(),
  currency_code: CurrencyCodeSchema,
  opening_float_minor: NonNegativeMinorStringSchema,
});
export type OpenPosSessionPayload = z.infer<typeof OpenPosSessionPayloadSchema>;

export const ClosePosSessionPayloadSchema = z.strictObject({
  closing_counted_minor: NonNegativeMinorStringSchema,
});
export type ClosePosSessionPayload = z.infer<typeof ClosePosSessionPayloadSchema>;

export const PosCheckoutLineSchema = z.strictObject({
  item_id: z.string().uuid(),
  warehouse_id: z.string().uuid(),
  qty_scaled: PositiveMinorStringSchema,
  unit_price_minor: NonNegativeMinorStringSchema,
  tax_rate_id: z.string().uuid().optional(),
  tax_category: z.enum(["exempt", "zero_rated", "out_of_scope"]).optional(),
}).superRefine((val, ctx) => {
  const hasRate = typeof val.tax_rate_id === "string";
  const hasCat = typeof val.tax_category === "string";
  if (hasRate === hasCat) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Exactly one of tax_rate_id or tax_category (exempt, zero_rated, out_of_scope) is required.",
      path: [hasRate ? "tax_category" : "tax_rate_id"],
    });
  }
});

export const PosCheckoutPayloadSchema = z.strictObject({
  pos_session_id: z.string().uuid(),
  party_link_id: z.string().uuid().optional(),
  currency_code: CurrencyCodeSchema,
  subtotal_minor: NonNegativeMinorStringSchema.optional(),
  tax_total_minor: NonNegativeMinorStringSchema.optional(),
  grand_total_minor: PositiveMinorStringSchema.optional(),
  lines: z.array(PosCheckoutLineSchema).min(1).max(100),
});
export type PosCheckoutPayload = z.infer<typeof PosCheckoutPayloadSchema>;

// =============================================================================
// M11 — Sales Delivery (Linked to Sales Orders, Lines, Stock & GL)
// =============================================================================

export const CreateSalesDeliveryLineSchema = z.strictObject({
  sales_order_line_id: z.string().uuid(),
  warehouse_id: z.string().uuid().optional(),
  qty_delivered_scaled: PositiveMinorStringSchema,
});

export const CreateSalesDeliveryPayloadSchema = z.strictObject({
  sales_order_id: z.string().uuid(),
  movement_date: IsoDateOnlySchema,
  reference_note: z.string().trim().max(240).optional(),
  lines: z.array(CreateSalesDeliveryLineSchema).min(1).max(200),
});
export type CreateSalesDeliveryPayload = z.infer<typeof CreateSalesDeliveryPayloadSchema>;

// =============================================================================
// M13 — Recurring Billing & Installment Schedules
// =============================================================================

export const RecurringDocumentPayloadSchema = z.union([
  CreateSalesInvoicePayloadSchema,
  CreateSupplierInvoicePayloadSchema,
]);
export type RecurringDocumentPayload = z.infer<typeof RecurringDocumentPayloadSchema>;

export const CreateRecurringTemplatePayloadSchema = z.strictObject({
  template_code: z.string().trim().min(2).max(48),
  document_kind: z.enum(["sales_invoice", "supplier_invoice"]),
  cadence: z.enum(["weekly", "monthly", "quarterly", "annual"]),
  next_run_date: IsoDateOnlySchema,
  currency_code: CurrencyCodeSchema,
  amount_minor: PositiveMinorStringSchema,
  document_payload: RecurringDocumentPayloadSchema,
}).superRefine((payload, ctx) => {
  if (payload.document_payload.currency_code !== payload.currency_code) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Recurring template currency_code must match the immutable document payload currency.",
      path: ["document_payload", "currency_code"],
    });
  }
  const isSales = "party_id" in payload.document_payload;
  if (payload.document_kind === "sales_invoice" && !isSales) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "sales_invoice templates require a canonical sales invoice payload.", path: ["document_payload"] });
  }
  if (payload.document_kind === "supplier_invoice" && isSales) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "supplier_invoice templates require a canonical supplier invoice payload.", path: ["document_payload"] });
  }
});
export type CreateRecurringTemplatePayload = z.infer<typeof CreateRecurringTemplatePayloadSchema>;

export const RunRecurringTemplatesPayloadSchema = z.strictObject({
  as_of_date: IsoDateOnlySchema.optional(),
  limit: z.number().int().min(1).max(50).default(20),
});
export type RunRecurringTemplatesPayload = z.infer<typeof RunRecurringTemplatesPayloadSchema>;

export const AllowedInstallmentSourceTableSchema = z.enum([
  "sales_invoices",
  "supplier_invoices",
]);

export const CreateInstallmentSchedulePayloadSchema = z.strictObject({
  source_table: AllowedInstallmentSourceTableSchema,
  source_id: z.string().uuid(),
  installment_no: z.number().int().min(1).max(360),
  due_date: IsoDateOnlySchema,
  currency_code: CurrencyCodeSchema,
  amount_due_minor: PositiveMinorStringSchema,
});
export type CreateInstallmentSchedulePayload = z.infer<typeof CreateInstallmentSchedulePayloadSchema>;

export const RecordInstallmentPaymentPayloadSchema = z.strictObject({
  amount_paid_minor: PositiveMinorStringSchema,
  fiscal_period_id: z.string().uuid(),
  payment_date: IsoDateOnlySchema,
  exchange_rate: PositiveFxRateStringSchema.default("1.000000"),
  cash_account_id: z.string().uuid().nullable().optional(),
  bank_account_id: z.string().uuid().nullable().optional(),
  payment_method: z.enum(["cash", "bank_transfer", "cheque", "card", "other"]).optional(),
  reference: z.string().trim().max(120).nullable().optional(),
  provider_confirmation_status: z.enum(["not_applicable", "pending_confirmation", "confirmed", "failed"]).default("not_applicable"),
  notes: z.string().max(1000).nullable().optional(),
}).superRefine((payload, ctx) => {
  const hasCash = Boolean(payload.cash_account_id);
  const hasBank = Boolean(payload.bank_account_id);
  if (hasCash === hasBank) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Specify exactly one of cash_account_id or bank_account_id.", path: ["cash_account_id"] });
  }
});
export type RecordInstallmentPaymentPayload = z.infer<typeof RecordInstallmentPaymentPayloadSchema>;

// =============================================================================
// M14 — Purchase Orders
// =============================================================================

export const PurchaseOrderStatusSchema = z.enum([
  "draft",
  "approved",
  "open",
  "received",
  "cancelled",
]);
export type PurchaseOrderStatus = z.infer<typeof PurchaseOrderStatusSchema>;

export const CreatePurchaseOrderLineSchema = z.strictObject({
  line_kind: z.enum(["stock", "service", "expense", "asset"]),
  description: z.string().trim().min(1).max(400),
  item_id: z.string().uuid().nullable().optional(),
  warehouse_id: z.string().uuid().nullable().optional(),
  uom_id: z.string().uuid(),
  qty_ordered_scaled: PositiveMinorStringSchema,
  unit_cost_minor: NonNegativeMinorStringSchema,
  posting_account_id: z.string().uuid().nullable().optional(),
}).superRefine((line, ctx) => {
  if (line.line_kind === "stock") {
    if (!line.item_id || !line.warehouse_id) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Stock PO lines require item_id and warehouse_id.", path: ["item_id"] });
    }
    if (line.posting_account_id) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Stock PO lines use Inventory/GRNI posting maps, not a line posting account.", path: ["posting_account_id"] });
    }
  } else if (line.warehouse_id) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Non-stock PO lines cannot target an inventory warehouse.", path: ["warehouse_id"] });
  }
});

export const CreatePurchaseOrderPayloadSchema = z.strictObject({
  party_link_id: z.string().uuid(),
  document_number: z.string().trim().min(2).max(64).optional(),
  order_date: IsoDateOnlySchema,
  currency_code: CurrencyCodeSchema,
  grand_total_minor: NonNegativeMinorStringSchema,
  lines: z.array(CreatePurchaseOrderLineSchema).min(1).max(200),
});
export type CreatePurchaseOrderPayload = z.infer<typeof CreatePurchaseOrderPayloadSchema>;

export const TransitionPurchaseOrderPayloadSchema = z.strictObject({
  target_status: z.enum(["approved", "open", "received", "cancelled"]),
});
export type TransitionPurchaseOrderPayload = z.infer<typeof TransitionPurchaseOrderPayloadSchema>;

// =============================================================================
// M56 — Encrypted Backup Jobs & Non-Destructive Restore Verification
// =============================================================================

export const CreateBackupJobPayloadSchema = z.strictObject({
  notes: z.string().trim().max(500).nullable().optional(),
});
export type CreateBackupJobPayload = z.infer<typeof CreateBackupJobPayloadSchema>;

export const VerifyBackupRestorePayloadSchema = z.strictObject({
  notes: z.string().trim().max(500).nullable().optional(),
});
export type VerifyBackupRestorePayload = z.infer<typeof VerifyBackupRestorePayloadSchema>;
