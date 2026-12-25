/**
 * MIZAN ERP — AUD-09 Canonical Precision & Scale Contract (0..6, Pure BigInt)
 *
 * Enforces unified server-side precision across currencies (minor_unit_scale 0..6)
 * and quantities (unit_scale 0..6) with ZERO floating-point arithmetic and
 * ZERO silent truncation.
 */

import {
  AccountingConstraintError,
  assertInt64Range,
  computeLineGrossMinor,
} from "./money-engine.js";

export const CANONICAL_MINOR_UNIT_SCALE_MIN = 0 as const;
export const CANONICAL_MINOR_UNIT_SCALE_MAX = 6 as const;
export const CANONICAL_QTY_SCALE_MIN = 0 as const;
export const CANONICAL_QTY_SCALE_MAX = 6 as const;

export type Aud09ScaleKind = "minor_unit_scale" | "unit_scale";
export type Aud09RescaleMode = "EXACT_ONLY" | "HALF_AWAY_FROM_ZERO";

const STRICT_UNSIGNED_DECIMAL_REGEX = /^\d+(?:\.\d+)?$/;

function pow10(exp: number): bigint {
  return 10n ** BigInt(exp);
}

function divideHalfAwayFromZero(numerator: bigint, divisor: bigint): bigint {
  const q = numerator / divisor;
  const r = numerator % divisor;
  if (r === 0n) return q;
  const absR = r < 0n ? -r : r;
  if (absR * 2n >= divisor) {
    return numerator >= 0n ? q + 1n : q - 1n;
  }
  return q;
}

export function assertCanonicalScale(scale: number, kind: Aud09ScaleKind = "minor_unit_scale"): number {
  const min = kind === "minor_unit_scale" ? CANONICAL_MINOR_UNIT_SCALE_MIN : CANONICAL_QTY_SCALE_MIN;
  const max = kind === "minor_unit_scale" ? CANONICAL_MINOR_UNIT_SCALE_MAX : CANONICAL_QTY_SCALE_MAX;
  if (!Number.isInteger(scale) || scale < min || scale > max) {
    throw new AccountingConstraintError(
      "22P02",
      `AUD-09 ${kind} must be an integer in ${min}..${max}, got ${String(scale)}.`
    );
  }
  return scale;
}

/**
 * Parses a strict decimal string into a scaled BigInt at `scale` (0..6).
 * Rejects scientific notation, negative values, and any fractional precision
 * exceeding `scale` (prevents silent truncation).
 */
export function parseStrictDecimalToScaledBigInt(
  raw: string,
  scale: number,
  fieldName = "amount"
): bigint {
  const validScale = assertCanonicalScale(scale, "unit_scale");
  const trimmed = raw.trim();
  if (!STRICT_UNSIGNED_DECIMAL_REGEX.test(trimmed)) {
    throw new AccountingConstraintError(
      "22P02",
      `AUD-09 ${fieldName} must be a non-negative decimal string (no floats/scientific notation), got '${raw}'.`
    );
  }
  const [wholePart = "0", fracPart = ""] = trimmed.split(".");
  if (fracPart.length > validScale) {
    throw new AccountingConstraintError(
      "22P02",
      `AUD-09 silent truncation forbidden on ${fieldName}: ${fracPart.length} fractional digits exceed scale ${validScale}.`
    );
  }
  const paddedFrac = fracPart.padEnd(validScale, "0");
  const combined = `${wholePart}${paddedFrac}`;
  return assertInt64Range(BigInt(combined));
}

/**
 * Rescales a BigInt value between two canonical scales in 0..6.
 * In `EXACT_ONLY` mode, downscaling with non-zero remainder is rejected (no silent truncation).
 */
export function rescaleBigIntExactOrExplicitRound(
  value: bigint,
  fromScale: number,
  toScale: number,
  mode: Aud09RescaleMode = "EXACT_ONLY"
): bigint {
  const validFrom = assertCanonicalScale(fromScale, "unit_scale");
  const validTo = assertCanonicalScale(toScale, "unit_scale");
  assertInt64Range(value);

  if (validFrom === validTo) return value;
  if (validTo > validFrom) {
    return assertInt64Range(value * pow10(validTo - validFrom));
  }

  const divisor = pow10(validFrom - validTo);
  if (mode === "EXACT_ONLY") {
    if (value % divisor !== 0n) {
      throw new AccountingConstraintError(
        "22P02",
        `AUD-09 silent truncation forbidden: rescaling ${value.toString()} from scale ${validFrom} to ${validTo} loses precision.`
      );
    }
    return assertInt64Range(value / divisor);
  }

  return assertInt64Range(divideHalfAwayFromZero(value, divisor));
}

/**
 * Computes line gross minor units under AUD-09 canonical scale bounds (0..6 for both
 * quantity unit_scale and currency minor_unit_scale) with HALF_AWAY_FROM_ZERO rounding.
 */
export function computeAud09LineTotalMinor(params: {
  readonly quantityScaled: bigint;
  readonly unitScale: number;
  readonly unitPriceMinor: bigint;
  readonly currencyScale: number;
}): bigint {
  assertCanonicalScale(params.unitScale, "unit_scale");
  assertCanonicalScale(params.currencyScale, "minor_unit_scale");
  if (params.quantityScaled < 0n || params.unitPriceMinor < 0n) {
    throw new AccountingConstraintError("22P02", "AUD-09 quantityScaled and unitPriceMinor must be non-negative.");
  }
  return computeLineGrossMinor(params.quantityScaled, params.unitPriceMinor, params.unitScale);
}
