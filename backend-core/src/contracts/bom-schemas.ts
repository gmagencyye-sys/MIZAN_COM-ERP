import { z } from "zod";

const UUID = z.string().uuid();
const MAX_INT64 = 9223372036854775807n;

const INT64 = z
  .string()
  .regex(/^(0|[1-9][0-9]*)$/)
  .refine((value) => {
    try {
      const quantity = BigInt(value);
      return quantity > 0n && quantity <= MAX_INT64;
    } catch {
      return false;
    }
  }, "Must be a positive signed BIGINT decimal string.");

const UnitScale = z.number().int().min(0).max(6);
const UpdatedAtToken = z.string().min(10).max(64);

export const BomLineSchema = z.strictObject({
  component_item_id: UUID,
  line_no: z.number().int().positive(),
  required_qty_scaled: INT64,
  unit_scale: UnitScale,
});

const BomLinesSchema = z
  .array(BomLineSchema)
  .min(1)
  .max(500)
  .superRefine((lines, context) => {
    const componentIds = new Set<string>();
    const lineNumbers = new Set<number>();

    lines.forEach((line, index) => {
      if (componentIds.has(line.component_item_id)) {
        context.addIssue({
          code: "custom",
          path: [index, "component_item_id"],
          message: "Duplicate component item.",
        });
      }
      if (lineNumbers.has(line.line_no)) {
        context.addIssue({
          code: "custom",
          path: [index, "line_no"],
          message: "Duplicate line number.",
        });
      }
      componentIds.add(line.component_item_id);
      lineNumbers.add(line.line_no);
    });
  });

export const CreateBomPayloadSchema = z.strictObject({
  bom_code: z.string().trim().min(1).max(64),
  finished_item_id: UUID,
  output_qty_scaled: INT64,
  unit_scale: UnitScale,
  supersedes_bom_header_id: UUID.nullable().optional(),
  effective_from: z.string().date().nullable().optional(),
  effective_to: z.string().date().nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  lines: BomLinesSchema,
});

export const UpdateBomPayloadSchema = z
  .strictObject({
    bom_code: z.string().trim().min(1).max(64).optional(),
    output_qty_scaled: INT64.optional(),
    unit_scale: UnitScale.optional(),
    effective_from: z.string().date().nullable().optional(),
    effective_to: z.string().date().nullable().optional(),
    notes: z.string().max(2000).nullable().optional(),
    lines: BomLinesSchema.optional(),
    expected_updated_at_utc: UpdatedAtToken,
  })
  .refine(
    (value) =>
      Object.keys(value).some((key) => key !== "expected_updated_at_utc"),
    "At least one BOM field is required."
  );

export const DeactivateBomPayloadSchema = z.strictObject({
  deactivation_reason: z.string().trim().min(3).max(500),
  expected_updated_at_utc: UpdatedAtToken,
});

export type CreateBomPayload = z.infer<typeof CreateBomPayloadSchema>;
export type UpdateBomPayload = z.infer<typeof UpdateBomPayloadSchema>;
