import { z } from "zod";

/** M47 Sites + M49 Attachments request contracts. */

export const CreateSitePayloadSchema = z.strictObject({
  code: z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9_-]+$/),
  display_name: z.string().trim().min(1).max(160),
  parent_site_id: z.string().uuid().nullable().optional(),
  is_main: z.boolean().optional(),
});

export const UpdateSitePayloadSchema = z
  .strictObject({
    code: z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9_-]+$/).optional(),
    display_name: z.string().trim().min(1).max(160).optional(),
    parent_site_id: z.string().uuid().nullable().optional(),
    is_active: z.literal(true).optional(),
    /** Only `true` is accepted: the main flag moves to another site, it is never just removed. */
    is_main: z.literal(true).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "At least one field is required." });

export const DeactivateSitePayloadSchema = z.strictObject({});

export const ATTACHMENT_TARGET_TABLES = [
  "sales_invoices",
  "supplier_invoices",
  "sales_orders",
  "purchase_orders",
  "expenses",
  "work_orders",
  "projects",
] as const;

export type AttachmentTargetTable = (typeof ATTACHMENT_TARGET_TABLES)[number];

/** Target read permission required together with attachment.* (canonical keys only). */
export const ATTACHMENT_TARGET_READ_PERMISSION: Readonly<Record<AttachmentTargetTable, string>> = {
  sales_invoices: "sales_invoice.read",
  supplier_invoices: "supplier_invoice.read",
  sales_orders: "sales_invoice.read",
  purchase_orders: "supplier_invoice.read",
  expenses: "expense_claim.read",
  work_orders: "work_order.read",
  projects: "project.read",
};

export const UploadAttachmentQuerySchema = z.strictObject({
  target_table: z.enum(ATTACHMENT_TARGET_TABLES),
  target_id: z.string().uuid(),
  file_name: z.string().trim().min(1).max(200),
});

export const ArchiveAttachmentPayloadSchema = z.strictObject({});

export const PurgeAttachmentPayloadSchema = z.strictObject({
  /** true = owner/admin explicitly empties it before the retention deadline. */
  immediate: z.boolean(),
});

export const CancelAttachmentPurgePayloadSchema = z.strictObject({});

export const ATTACHMENT_RETENTION_DAYS = 30;
