import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CreateBomPayloadSchema,
  DeactivateBomPayloadSchema,
  UpdateBomPayloadSchema,
} from "../src/contracts/bom-schemas.js";
import { ALL_ROLE_CODES, hasPermission } from "../src/security/permissions.js";

const itemA = "11111111-1111-4111-8111-111111111111";
const itemB = "22222222-2222-4222-8222-222222222222";
const itemC = "33333333-3333-4333-8333-333333333333";
const INT64_MAX = "9223372036854775807";
const validPayload = {
  bom_code: "BOM-001",
  finished_item_id: itemA,
  output_qty_scaled: "1000",
  unit_scale: 3,
  lines: [
    {
      component_item_id: itemB,
      line_no: 1,
      required_qty_scaled: "250",
      unit_scale: 3,
    },
  ],
};

describe("M42 BOM Zod contracts and AUD-09 quantity boundaries", () => {
  it("accepts canonical positive BIGINT decimal strings, including INT64_MAX", () => {
    assert.equal(
      CreateBomPayloadSchema.parse({
        ...validPayload,
        output_qty_scaled: INT64_MAX,
        lines: [{ ...validPayload.lines[0], required_qty_scaled: INT64_MAX }],
      }).output_qty_scaled,
      INT64_MAX
    );
  });

  it("rejects JSON numbers, fractions, signs, whitespace and non-canonical integer strings", () => {
    for (const invalid of [1000, 1.25, "1.5", "-1", "+1", " 1", "1 ", "01", "00"]) {
      assert.equal(
        CreateBomPayloadSchema.safeParse({
          ...validPayload,
          output_qty_scaled: invalid,
        }).success,
        false,
        `Expected output quantity ${String(invalid)} to be rejected`
      );
    }
  });

  it("rejects zero and values above signed INT64_MAX on the header and line", () => {
    const aboveMax = "9223372036854775808";
    for (const invalid of ["0", aboveMax]) {
      assert.equal(
        CreateBomPayloadSchema.safeParse({
          ...validPayload,
          output_qty_scaled: invalid,
        }).success,
        false
      );
      assert.equal(
        CreateBomPayloadSchema.safeParse({
          ...validPayload,
          lines: [{ ...validPayload.lines[0], required_qty_scaled: invalid }],
        }).success,
        false
      );
    }
  });

  it("accepts every supported unit scale and rejects non-integers or out-of-range scales", () => {
    for (let scale = 0; scale <= 6; scale += 1) {
      assert.equal(
        CreateBomPayloadSchema.safeParse({
          ...validPayload,
          unit_scale: scale,
          lines: [{ ...validPayload.lines[0], unit_scale: scale }],
        }).success,
        true
      );
    }
    for (const invalidScale of [-1, 7, 1.5, "2"]) {
      assert.equal(
        CreateBomPayloadSchema.safeParse({
          ...validPayload,
          unit_scale: invalidScale,
        }).success,
        false
      );
    }
  });

  it("requires positive integer line numbers and rejects duplicate components or line numbers", () => {
    assert.equal(
      CreateBomPayloadSchema.safeParse({
        ...validPayload,
        lines: [{ ...validPayload.lines[0], line_no: 0 }],
      }).success,
      false
    );
    assert.equal(
      CreateBomPayloadSchema.safeParse({
        ...validPayload,
        lines: [
          validPayload.lines[0],
          { ...validPayload.lines[0], component_item_id: itemC, line_no: 1 },
        ],
      }).success,
      false
    );
    assert.equal(
      CreateBomPayloadSchema.safeParse({
        ...validPayload,
        lines: [
          validPayload.lines[0],
          { ...validPayload.lines[0], component_item_id: itemC, line_no: 2 },
        ],
      }).success,
      true
    );
    assert.equal(
      CreateBomPayloadSchema.safeParse({
        ...validPayload,
        lines: [
          validPayload.lines[0],
          { ...validPayload.lines[0], line_no: 2 },
        ],
      }).success,
      false
    );
  });

  it("rejects empty updates, unknown properties and invalid deactivation reasons", () => {
    assert.equal(UpdateBomPayloadSchema.safeParse({}).success, false);
    assert.equal(
      UpdateBomPayloadSchema.safeParse({ bom_code: "BOM-002" }).success,
      false,
      "Every update must carry the version token read from the server."
    );
    assert.equal(
      UpdateBomPayloadSchema.safeParse({
        bom_code: "BOM-002",
        expected_updated_at_utc: "2026-12-27T08:00:00.000000+00:00",
      }).success,
      true
    );
    assert.equal(
      UpdateBomPayloadSchema.safeParse({
        bom_code: "BOM-002",
        expected_updated_at_utc: "2026-12-27T08:00:00.000000+00:00",
        unexpected: true,
      }).success,
      false
    );
    for (const reason of ["", "  ", "ab", "x".repeat(501)]) {
      assert.equal(
        DeactivateBomPayloadSchema.safeParse({
          deactivation_reason: reason,
          expected_updated_at_utc: "2026-12-27T08:00:00.000000+00:00",
        }).success,
        false
      );
    }
    assert.equal(
      DeactivateBomPayloadSchema.safeParse({
        deactivation_reason: "Superseded by a later BOM revision.",
      }).success,
      false,
      "Every deactivation must carry the server version token."
    );
    assert.equal(
      DeactivateBomPayloadSchema.safeParse({
        deactivation_reason: "Superseded by a later BOM revision.",
        expected_updated_at_utc: "2026-12-27T08:00:00.000000+00:00",
      }).success,
      true
    );
  });

  it("keeps the complete four-permission M42 RBAC matrix across all five canonical roles", () => {
    const permissions = ["bom.read", "bom.create", "bom.update", "bom.deactivate"] as const;
    const expected: Record<(typeof permissions)[number], readonly string[]> = {
      "bom.read": ["owner", "admin", "accountant", "operator", "viewer"],
      "bom.create": ["owner", "admin"],
      "bom.update": ["owner", "admin"],
      "bom.deactivate": ["owner", "admin"],
    };

    assert.deepEqual([...ALL_ROLE_CODES], ["owner", "admin", "accountant", "operator", "viewer"]);
    for (const role of ALL_ROLE_CODES) {
      for (const permission of permissions) {
        assert.equal(
          hasPermission(role, permission),
          expected[permission].includes(role),
          `Unexpected ${permission} grant for ${role}`
        );
      }
    }
  });

  it("does not treat self-component validation as a Zod quantity or shape rule", () => {
    const selfComponent = CreateBomPayloadSchema.safeParse({
      ...validPayload,
      lines: [{ ...validPayload.lines[0], component_item_id: itemA }],
    });
    assert.equal(selfComponent.success, true);
    // The self-reference and graph-cycle invariant is enforced inside the
    // PostgreSQL repository transaction and is covered by the PG/REST suite.
  });
});
