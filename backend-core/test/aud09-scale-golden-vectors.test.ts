import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CANONICAL_MINOR_UNIT_SCALE_MAX,
  CANONICAL_MINOR_UNIT_SCALE_MIN,
  CANONICAL_QTY_SCALE_MAX,
  CANONICAL_QTY_SCALE_MIN,
  assertCanonicalScale,
  computeAud09LineTotalMinor,
  parseStrictDecimalToScaledBigInt,
  rescaleBigIntExactOrExplicitRound,
} from "../src/accounting/aud09-canonical-scale.js";
import { AccountingConstraintError, convertMinorToBase } from "../src/accounting/money-engine.js";

describe("AUD-09 Canonical Scale Contract (0..6 Pure BigInt Golden Vectors)", () => {
  it("enforces exact canonical scale bounds 0..6 for both currency and quantity", () => {
    assert.equal(CANONICAL_MINOR_UNIT_SCALE_MIN, 0);
    assert.equal(CANONICAL_MINOR_UNIT_SCALE_MAX, 6);
    assert.equal(CANONICAL_QTY_SCALE_MIN, 0);
    assert.equal(CANONICAL_QTY_SCALE_MAX, 6);

    for (let s = 0; s <= 6; s++) {
      assert.equal(assertCanonicalScale(s, "minor_unit_scale"), s);
      assert.equal(assertCanonicalScale(s, "unit_scale"), s);
    }

    for (const bad of [-1, 7, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(() => assertCanonicalScale(bad, "minor_unit_scale"), AccountingConstraintError);
      assert.throws(() => assertCanonicalScale(bad, "unit_scale"), AccountingConstraintError);
    }
  });

  it("verifies deterministic Golden Vectors for currencies scale 0, 2, 3, 4, 6", () => {
    // YER / JPY (scale = 0): 15000 -> 15000n
    assert.equal(parseStrictDecimalToScaledBigInt("15000", 0, "yer"), 15000n);
    // SAR / USD (scale = 2): 123.45 -> 12345n
    assert.equal(parseStrictDecimalToScaledBigInt("123.45", 2, "sar"), 12345n);
    // KWD / BHD / OMR (scale = 3): 12.345 -> 12345n
    assert.equal(parseStrictDecimalToScaledBigInt("12.345", 3, "kwd"), 12345n);
    // High-precision rate/unit (scale = 4): 0.0005 -> 5n
    assert.equal(parseStrictDecimalToScaledBigInt("0.0005", 4, "rate4"), 5n);
    // Micro-precision (scale = 6): 1.000001 -> 1000001n
    assert.equal(parseStrictDecimalToScaledBigInt("1.000001", 6, "micro6"), 1000001n);

    // Cross-scale FX conversion: 100.000 KWD (scale=3, 100000n) * 12.250000 -> 1225.00 SAR (scale=2, 122500n)
    assert.equal(convertMinorToBase(100_000n, "12.250000", 3, 2), 122_500n);
    // YER (scale=0, 1000n) * 0.015000 -> 15.00 SAR (scale=2, 1500n)
    assert.equal(convertMinorToBase(1000n, "0.015000", 0, 2), 1500n);
  });

  it("forbids silent truncation on parse and rescale while supporting explicit HALF_AWAY_FROM_ZERO rounding", () => {
    // Reject silent truncation from 6 decimals to 2 decimals
    assert.throws(
      () => parseStrictDecimalToScaledBigInt("1.123456", 2, "qty"),
      (err: unknown) => err instanceof AccountingConstraintError && /silent truncation/i.test(err.message)
    );
    assert.throws(
      () => rescaleBigIntExactOrExplicitRound(1_123_456n, 6, 2, "EXACT_ONLY"),
      (err: unknown) => err instanceof AccountingConstraintError && /silent truncation/i.test(err.message)
    );

    // Exact downscale (trailing zeros) is allowed in EXACT_ONLY
    assert.equal(rescaleBigIntExactOrExplicitRound(1_250_000n, 6, 2, "EXACT_ONLY"), 125n);
    // Exact upscale from scale=2 to scale=6
    assert.equal(rescaleBigIntExactOrExplicitRound(125n, 2, 6, "EXACT_ONLY"), 1_250_000n);
    // Explicit HALF_AWAY_FROM_ZERO rounding from scale=6 to scale=2: 1.235000 -> 1.24 (124n)
    assert.equal(rescaleBigIntExactOrExplicitRound(1_235_000n, 6, 2, "HALF_AWAY_FROM_ZERO"), 124n);
  });

  it("computes deterministic qty * unit_price Golden Vectors across scales 0..6", () => {
    // 1) Integer qty (scale=0): 3 units * 100.50 SAR (10050n) = 301.50 SAR (30150n)
    assert.equal(
      computeAud09LineTotalMinor({ quantityScaled: 3n, unitScale: 0, unitPriceMinor: 10050n, currencyScale: 2 }),
      30150n
    );
    // 2) KWD 3-decimal currency + scale=2 qty: 2.50 (250n) * 1.235 KWD (1235n) = 3.0875 -> 3.088 KWD (3088n, HALF_AWAY_FROM_ZERO)
    assert.equal(
      computeAud09LineTotalMinor({ quantityScaled: 250n, unitScale: 2, unitPriceMinor: 1235n, currencyScale: 3 }),
      3088n
    );
    // 3) Scale=6 fractional qty: 0.125000 kg (125000n) * 40.00 SAR (4000n) = 5.00 SAR (500n)
    assert.equal(
      computeAud09LineTotalMinor({ quantityScaled: 125_000n, unitScale: 6, unitPriceMinor: 4000n, currencyScale: 2 }),
      500n
    );
    // 4) Rejects negative values and invalid scientific notation / floats
    assert.throws(
      () => computeAud09LineTotalMinor({ quantityScaled: -1n, unitScale: 2, unitPriceMinor: 100n, currencyScale: 2 }),
      AccountingConstraintError
    );
    assert.throws(() => parseStrictDecimalToScaledBigInt("1e5", 2, "qty"), AccountingConstraintError);
    assert.throws(() => parseStrictDecimalToScaledBigInt("-10.00", 2, "qty"), AccountingConstraintError);
  });
});
