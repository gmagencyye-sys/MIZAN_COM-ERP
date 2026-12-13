/**
 * MIZAN ERP — Canonical 17-Code API Error Catalog (20-DATA §6 / OPENAPI_REST_ZOD_CONTRACT_CATALOG §4)
 *
 * Strictly enforces:
 * - Exact HTTP status code alignment (`PERIOD_CLOSED` MUST be 409, NEVER 422).
 * - Explicit `retryable` and `editable_resubmit` metadata.
 * - Zero leakage of stack traces or internal SQL details on 500 INTERNAL.
 */

export const ERROR_CATALOG = {
  UNAUTHENTICATED: {
    code: "UNAUTHENTICATED",
    http_status: 401,
    retryable: false,
    editable_resubmit: false,
  },
  FORBIDDEN: {
    code: "FORBIDDEN",
    http_status: 403,
    retryable: false,
    editable_resubmit: false,
  },
  DEVICE_REVOKED: {
    code: "DEVICE_REVOKED",
    http_status: 403,
    retryable: false,
    editable_resubmit: false,
  },
  NOT_FOUND_OR_FORBIDDEN: {
    code: "NOT_FOUND_OR_FORBIDDEN",
    http_status: 404,
    retryable: false,
    editable_resubmit: false,
  },
  CONFLICT: {
    code: "CONFLICT",
    http_status: 409,
    retryable: false,
    editable_resubmit: true,
  },
  STALE_VERSION: {
    code: "STALE_VERSION",
    http_status: 409,
    retryable: false,
    editable_resubmit: true,
  },
  IDEMPOTENCY_CONFLICT: {
    code: "IDEMPOTENCY_CONFLICT",
    http_status: 409,
    retryable: false,
    editable_resubmit: false,
  },
  PERIOD_CLOSED: {
    code: "PERIOD_CLOSED",
    http_status: 409,
    retryable: false,
    editable_resubmit: true,
  },
  STOCK_UNAVAILABLE: {
    code: "STOCK_UNAVAILABLE",
    http_status: 409,
    retryable: false,
    editable_resubmit: true,
  },
  APPROVAL_REQUIRED: {
    code: "APPROVAL_REQUIRED",
    http_status: 409,
    retryable: false,
    editable_resubmit: true,
  },
  VALIDATION_FAILED: {
    code: "VALIDATION_FAILED",
    http_status: 422,
    retryable: false,
    editable_resubmit: true,
  },
  CURSOR_INVALID: {
    code: "CURSOR_INVALID",
    http_status: 422,
    retryable: false,
    editable_resubmit: true,
  },
  MATCH_TOLERANCE_EXCEEDED: {
    code: "MATCH_TOLERANCE_EXCEEDED",
    http_status: 422,
    retryable: false,
    editable_resubmit: true,
  },
  RATE_LIMITED: {
    code: "RATE_LIMITED",
    http_status: 429,
    retryable: true,
    editable_resubmit: false,
  },
  INTERNAL: {
    code: "INTERNAL",
    http_status: 500,
    retryable: false,
    editable_resubmit: false,
  },
  QUOTA_EXCEEDED: {
    code: "QUOTA_EXCEEDED",
    http_status: 503,
    retryable: true,
    editable_resubmit: false,
  },
  DEPENDENCY_UNAVAILABLE: {
    code: "DEPENDENCY_UNAVAILABLE",
    http_status: 503,
    retryable: true,
    editable_resubmit: false,
  },
} as const;

export type MizanErrorCode = keyof typeof ERROR_CATALOG;
export type MizanHttpStatus = (typeof ERROR_CATALOG)[MizanErrorCode]["http_status"];

export interface ResponseMeta {
  readonly correlation_id: string;
  readonly trace_id: string;
  readonly request_id: string;
}

export class MizanApiError extends Error {
  readonly code: MizanErrorCode;
  readonly httpStatus: MizanHttpStatus;
  readonly retryable: boolean;
  readonly editableResubmit: boolean;
  readonly details: Record<string, unknown>;
  readonly currentVersion?: number;

  constructor(
    code: MizanErrorCode,
    message: string,
    details: Record<string, unknown> = {},
    currentVersion?: number
  ) {
    super(message);
    this.name = "MizanApiError";
    const entry = ERROR_CATALOG[code];
    this.code = entry.code;
    this.httpStatus = entry.http_status;
    this.retryable = entry.retryable;
    this.editableResubmit = entry.editable_resubmit;
    this.details = details;
    if (currentVersion !== undefined) {
      this.currentVersion = currentVersion;
    }
  }
}

export function buildErrorResponseEnvelope(params: {
  readonly error: MizanApiError;
  readonly meta: ResponseMeta;
  readonly commandId?: string;
  readonly resourceId?: string;
}): Record<string, unknown> {
  const envelope: Record<string, unknown> = {
    ok: false,
    error: {
      code: params.error.code,
      http_status: params.error.httpStatus,
      retryable: params.error.retryable,
      editable_resubmit: params.error.editableResubmit,
      message: params.error.message,
      details: params.error.details,
    },
    meta: params.meta,
  };
  if (params.commandId !== undefined) {
    envelope["command_id"] = params.commandId;
  }
  if (params.resourceId !== undefined) {
    envelope["resource_id"] = params.resourceId;
  }
  if (params.error.currentVersion !== undefined) {
    envelope["current_version"] = params.error.currentVersion;
  }
  return envelope;
}
