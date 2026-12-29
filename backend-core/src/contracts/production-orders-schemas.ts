import { z } from "zod";

const UUID = z.string().uuid();
const MAX_INT64 = 9223372036854775807n;
const PositiveInt64 = z.string().regex(/^(0|[1-9][0-9]*)$/).refine((value) => {
  try { const n = BigInt(value); return n > 0n && n <= MAX_INT64; } catch { return false; }
}, "Must be a positive signed BIGINT decimal string.");
const UnitScale = z.number().int().min(0).max(6);

export const ProductionOrderStatusSchema = z.enum(["planned", "released", "completed", "cancelled"]);
export const CreateProductionOrderPayloadSchema = z.strictObject({
  order_number: z.string().trim().min(1).max(64),
  bom_header_id: UUID,
  warehouse_id: UUID,
  planned_qty_scaled: PositiveInt64,
  unit_scale: UnitScale,
});
export const UpdateProductionOrderPayloadSchema = z.strictObject({
  order_number: z.string().trim().min(1).max(64).optional(),
  warehouse_id: UUID.optional(),
  planned_qty_scaled: PositiveInt64.optional(),
}).refine((value) => Object.keys(value).length > 0, "At least one field is required.");
export const EmptyProductionOrderActionPayloadSchema = z.strictObject({});
export const CancelProductionOrderPayloadSchema = z.strictObject({
  cancel_reason: z.string().trim().min(3).max(500),
});
export type CreateProductionOrderPayload = z.infer<typeof CreateProductionOrderPayloadSchema>;
export type UpdateProductionOrderPayload = z.infer<typeof UpdateProductionOrderPayloadSchema>;
