import { MizanApiError } from "../contracts/error-catalog.js";
import {
  CANONICAL_POSTING_MAP_KEYS_30,
  type LedgerAccountClass,
  type NormalSide,
  type PostingMapKey,
} from "../contracts/v1-closure-schemas.js";

/**
 * MIZAN ERP — Authoritative 30-Key Posting Map Classification Policy (M02 P0 Hardening)
 *
 * Prevents posting-map misclassifications (e.g. mapping `sales_revenue` to an `asset`
 * account, `ar_control` to an `expense` account, or binding a contra/non-base/FX-position
 * account to a base-currency control key).
 *
 * Policy values strictly align with `coa-templates.ts` and real O2C / P2P / Batch 3
 * accounting semantics. Zero floats, zero fabricated defaults (CON-13).
 */

export interface AllowedAccountSignature {
  readonly accountClass: LedgerAccountClass;
  readonly normalSide: NormalSide;
}

export interface PostingMapAccountPolicy {
  readonly allowed: readonly AllowedAccountSignature[];
  readonly requiresBaseCurrency: true;
  readonly forbidsFxPosition: true;
  readonly description: string;
}

export const POSTING_MAP_ACCOUNT_POLICY: Readonly<Record<PostingMapKey, PostingMapAccountPolicy>> = {
  // Asset control accounts (debit-normal)
  ar_control: {
    allowed: [{ accountClass: "asset", normalSide: "debit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Accounts Receivable control must be a debit-normal asset account.",
  },
  inventory_control: {
    allowed: [{ accountClass: "asset", normalSide: "debit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Inventory control must be a debit-normal asset account.",
  },
  cash_control: {
    allowed: [{ accountClass: "asset", normalSide: "debit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Cash control must be a debit-normal asset account.",
  },
  bank_control: {
    allowed: [{ accountClass: "asset", normalSide: "debit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Bank control must be a debit-normal asset account.",
  },
  tax_input: {
    allowed: [{ accountClass: "asset", normalSide: "debit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Input tax recoverable must be a debit-normal asset account.",
  },
  fixed_asset_control: {
    allowed: [{ accountClass: "asset", normalSide: "debit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Fixed asset control must be a debit-normal asset account.",
  },
  cip_control: {
    allowed: [{ accountClass: "asset", normalSide: "debit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Capital work in progress (CIP) must be a debit-normal asset account.",
  },
  fx_clearing: {
    allowed: [{ accountClass: "asset", normalSide: "debit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "FX clearing account must be a debit-normal asset account.",
  },

  // Contra-asset account (credit-normal)
  accumulated_depreciation: {
    allowed: [{ accountClass: "asset", normalSide: "credit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Accumulated depreciation must be a credit-normal contra-asset account.",
  },

  // Liability control accounts (credit-normal)
  ap_control: {
    allowed: [{ accountClass: "liability", normalSide: "credit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Accounts Payable control must be a credit-normal liability account.",
  },
  grni_control: {
    allowed: [{ accountClass: "liability", normalSide: "credit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Goods Received Not Invoiced (GRNI) must be a credit-normal liability account.",
  },
  tax_output: {
    allowed: [{ accountClass: "liability", normalSide: "credit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Output tax payable must be a credit-normal liability account.",
  },
  expense_payable: {
    allowed: [{ accountClass: "liability", normalSide: "credit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Expense payable must be a credit-normal liability account.",
  },

  // Equity account (credit-normal)
  retained_earnings: {
    allowed: [{ accountClass: "equity", normalSide: "credit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Retained earnings must be a credit-normal equity account.",
  },

  // Revenue accounts (credit-normal)
  sales_revenue: {
    allowed: [{ accountClass: "revenue", normalSide: "credit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Sales revenue must be a credit-normal revenue account.",
  },
  inventory_gain: {
    allowed: [{ accountClass: "revenue", normalSide: "credit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Inventory gain must be a credit-normal revenue account.",
  },
  interest_income: {
    allowed: [{ accountClass: "revenue", normalSide: "credit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Interest income must be a credit-normal revenue account.",
  },

  // Contra-revenue account (debit-normal)
  sales_returns: {
    allowed: [{ accountClass: "revenue", normalSide: "debit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Sales returns must be a debit-normal contra-revenue account.",
  },

  // Expense accounts (debit-normal)
  cogs: {
    allowed: [{ accountClass: "expense", normalSide: "debit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Cost of goods sold must be a debit-normal expense account.",
  },
  purchase_expense: {
    allowed: [{ accountClass: "expense", normalSide: "debit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Purchase expense must be a debit-normal expense account.",
  },
  purchase_price_variance: {
    allowed: [{ accountClass: "expense", normalSide: "debit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Purchase price variance must be a debit-normal expense account.",
  },
  depreciation_expense: {
    allowed: [{ accountClass: "expense", normalSide: "debit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Depreciation expense must be a debit-normal expense account.",
  },
  inventory_variance: {
    allowed: [{ accountClass: "expense", normalSide: "debit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Inventory variance must be a debit-normal expense account.",
  },
  inventory_loss: {
    allowed: [{ accountClass: "expense", normalSide: "debit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Inventory loss must be a debit-normal expense account.",
  },
  bank_charges: {
    allowed: [{ accountClass: "expense", normalSide: "debit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Bank charges must be a debit-normal expense account.",
  },

  // Contra-expense account (credit-normal)
  purchase_allowance: {
    allowed: [{ accountClass: "expense", normalSide: "credit" }],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Purchase allowance must be a credit-normal contra-expense account.",
  },

  // Dual-sided gain/loss accounts (revenue/credit OR expense/debit)
  fx_gain_loss: {
    allowed: [
      { accountClass: "revenue", normalSide: "credit" },
      { accountClass: "expense", normalSide: "debit" },
    ],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "FX gain/loss must be a credit-normal revenue or debit-normal expense account.",
  },
  realized_fx_gain_loss: {
    allowed: [
      { accountClass: "revenue", normalSide: "credit" },
      { accountClass: "expense", normalSide: "debit" },
    ],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Realized FX gain/loss must be a credit-normal revenue or debit-normal expense account.",
  },
  unrealized_fx_gain_loss: {
    allowed: [
      { accountClass: "revenue", normalSide: "credit" },
      { accountClass: "expense", normalSide: "debit" },
    ],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Unrealized FX gain/loss must be a credit-normal revenue or debit-normal expense account.",
  },
  asset_disposal_gain_loss: {
    allowed: [
      { accountClass: "revenue", normalSide: "credit" },
      { accountClass: "expense", normalSide: "debit" },
    ],
    requiresBaseCurrency: true,
    forbidsFxPosition: true,
    description: "Asset disposal gain/loss must be a credit-normal revenue or debit-normal expense account.",
  },
};

const POSTING_MAP_KEY_SET: ReadonlySet<string> = new Set<string>(CANONICAL_POSTING_MAP_KEYS_30);

export function isPostingMapKey(value: string): value is PostingMapKey {
  return POSTING_MAP_KEY_SET.has(value);
}

export interface PostingMapAccountCandidate {
  readonly code: string;
  readonly accountClass: string;
  readonly normalSide: string;
  readonly currencyCode: string;
  readonly isActive: boolean;
  readonly isPostable: boolean;
  readonly isFxPosition: boolean;
}

export interface PolicyViolation {
  readonly reason:
    | "INACTIVE_OR_NON_POSTABLE"
    | "FX_POSITION_FORBIDDEN"
    | "BASE_CURRENCY_MISMATCH"
    | "CLASS_OR_SIDE_MISMATCH";
  readonly message: string;
  readonly allowedSignatures: readonly AllowedAccountSignature[];
  readonly actual: {
    readonly code: string;
    readonly account_class: string;
    readonly normal_side: string;
    readonly currency_code: string;
    readonly is_active: boolean;
    readonly is_postable: boolean;
    readonly is_fx_position: boolean;
  };
}

export function evaluatePostingMapPolicy(
  mappingKey: PostingMapKey,
  account: PostingMapAccountCandidate,
  expectedBaseCurrency?: string | null
): PolicyViolation | null {
  const policy = POSTING_MAP_ACCOUNT_POLICY[mappingKey];
  const actual = {
    code: account.code,
    account_class: account.accountClass,
    normal_side: account.normalSide,
    currency_code: account.currencyCode,
    is_active: account.isActive,
    is_postable: account.isPostable,
    is_fx_position: account.isFxPosition,
  };

  if (!account.isActive || !account.isPostable) {
    return {
      reason: "INACTIVE_OR_NON_POSTABLE",
      message: `Posting map '${mappingKey}' target account ${account.code} must be active and postable.`,
      allowedSignatures: policy.allowed,
      actual,
    };
  }

  if (policy.forbidsFxPosition && (account.isFxPosition || account.accountClass === "fx_position")) {
    return {
      reason: "FX_POSITION_FORBIDDEN",
      message: `Posting map '${mappingKey}' cannot reference an FX position account (${account.code}).`,
      allowedSignatures: policy.allowed,
      actual,
    };
  }

  if (
    policy.requiresBaseCurrency &&
    expectedBaseCurrency &&
    account.currencyCode !== expectedBaseCurrency
  ) {
    return {
      reason: "BASE_CURRENCY_MISMATCH",
      message: `Posting map '${mappingKey}' requires base currency '${expectedBaseCurrency}', got '${account.currencyCode}' on account ${account.code}.`,
      allowedSignatures: policy.allowed,
      actual,
    };
  }

  const signatureOk = policy.allowed.some(
    (sig) => sig.accountClass === account.accountClass && sig.normalSide === account.normalSide
  );
  if (!signatureOk) {
    const allowedText = policy.allowed.map((s) => `${s.accountClass}/${s.normalSide}`).join(" or ");
    return {
      reason: "CLASS_OR_SIDE_MISMATCH",
      message: `Posting map '${mappingKey}' rejects account ${account.code} (${account.accountClass}/${account.normalSide}). Expected ${allowedText}.`,
      allowedSignatures: policy.allowed,
      actual,
    };
  }

  return null;
}

export function assertAccountMatchesPostingMapPolicy(
  mappingKey: PostingMapKey,
  account: PostingMapAccountCandidate,
  expectedBaseCurrency?: string | null
): void {
  const violation = evaluatePostingMapPolicy(mappingKey, account, expectedBaseCurrency);
  if (violation) {
    throw new MizanApiError("VALIDATION_FAILED", violation.message, {
      conflict_reason: "INVALID_POSTING_MAP_ACCOUNT",
      mapping_key: mappingKey,
      policy_violation: violation.reason,
      allowed_signatures: violation.allowedSignatures,
      actual_account: violation.actual,
      ...(expectedBaseCurrency ? { expected_base_currency: expectedBaseCurrency } : {}),
    });
  }
}
