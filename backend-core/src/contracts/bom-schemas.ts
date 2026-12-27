import { z } from "zod";

const UUID = z.string().uuid();
const INT64 = z.string().regex(/^(0|[1-9][0-9]*)$/).refine((v) => {
  try { const n = BigInt(v); return n > 0n && n <= 9223372036854775807n; } catch { return false; }
}, "Must be a positive signed BIGINT decimal string.");
const Scale = z.number().int().min(0).max(6);
export const BomLineSchema = z.strictObject({
  component_item_id: UUID,
  line_no: z.number().int().positive(),
  required_qty_scaled: INT64,
  unit_scale: Scale,
});
const Lines = z.array(BomLineSchema).min(1).max(500).superRefine((lines, ctx) => {
  const components = new Set<string>();
  const numbers = new Set<number>();
  lines.forEach((line, i) => {
    if (components.has(line.component_item_id)) ctx.addIssue({ code: "custom", path: [i, "component_item_id"], message: "Duplicate component item." });
    if (numbers.has(line.line_no)) ctx.addIssue({ code: "custom", path: [i, "line_no"], message: "Duplicate line number." });
    components.add(line.component_item_id); numbers.add(line.line_no);
  });
});
export const CreateBomPayloadSchema = z.strictObject({
  bom_code: z.string().trim().min(1).max(64),
  finished_item_id: UUID,
  output_qty_scaled: INT64,
  unit_scale: Scale,
  supersedes_bom_header_id: UUID.nullable().optional(),
  effective_from: z.string().date().nullable().optional(),
  effective_to: z.string().date().nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  lines: Lines,
});
export const UpdateBomPayloadSchema = z.strictObject({
  bom_code: z.string().trim().min(1).max(64).optional(),
  output_qty_scaled: INT64.optional(),
  unit_scale: Scale.optional(),
  effective_from: z.string().date().nullable().optional(),
  effective_to: z.string().date().nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  lines: Lines.optional(),
}).refine((v) => Object.keys(v).length > 0, "At least one field is required.");
export const DeactivateBomPayloadSchema = z.strictObject({
  deactivation_reason: z.string().trim().min(3).max(500),
});
export type CreateBomPayload = z.infer<typeof CreateBomPayloadSchema>;
export type UpdateBomPayload = z.infer<typeof UpdateBomPayloadSchema>;
