import {
  assertOnlineForFinancialOperation,
  computeCanonicalRequestHash,
  generateIdempotencyKey,
} from "../domain/onlineOnlyGuard";
import {
  validatePureFinancialDebitNotePayload,
  type PureFinancialDebitNoteInput,
} from "../domain/monetary";

export interface ApiClientConfig {
  readonly baseUrl: string;
  readonly bearerToken: string;
  readonly isOnline?: () => boolean;
  readonly fetchImpl?: typeof fetch;
}

export class BackendNotConfiguredError extends Error {
  readonly code = "BACKEND_NOT_CONFIGURED";
  constructor() {
    super("VITE_MIZAN_API_BASE_URL is not configured. Fail-closed: no fabricated financial data.");
    this.name = "BackendNotConfiguredError";
  }
}

export interface ApiHttpResult<T> {
  readonly ok: boolean;
  readonly status: number;
  readonly data?: T;
  readonly errorCode?: string;
  readonly errorMessage?: string;
}

export interface TrialBalanceRow {
  readonly account_id: string;
  readonly account_code: string;
  readonly account_name: string;
  readonly normal_side: string;
  readonly total_debit_minor: string;
  readonly total_credit_minor: string;
  readonly net_minor: string;
}

export interface SubledgerReconciliationRow {
  readonly subledger_code: "AR" | "AP" | "INVENTORY" | "CASH";
  readonly control_account_mapped: boolean;
  readonly subledger_minor: string;
  readonly gl_minor: string;
  readonly variance_minor: string;
  readonly reconciled: boolean;
  readonly fail_closed_reason: string | null;
}

export interface SubledgerReconciliationReport {
  readonly accounting_entity_id: string;
  readonly generated_at_utc: string;
  readonly overall_status: "RECONCILED" | "UNRECONCILED_FAIL_CLOSED";
  readonly rows: readonly SubledgerReconciliationRow[];
}

export interface RbacCatalogResponse {
  readonly canonical_count: number;
  readonly core_count: number;
  readonly media_identity_count: number;
  readonly permissions: readonly {
    readonly key: string;
    readonly resource: string;
    readonly moduleCode: string;
    readonly category: "core" | "media_identity";
  }[];
}

export interface AuditEventRecord {
  readonly id: string;
  readonly action_type: string;
  readonly target_table: string;
  readonly target_id: string;
  readonly actor_user_id: string;
  readonly created_at: string;
}

export class MizanWebApiClient {
  private readonly baseUrl: string;
  private readonly bearerToken: string;
  private readonly isOnline: () => boolean;
  private readonly fetchFn: typeof fetch;

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl.trim().replace(/\/+$/, "");
    this.bearerToken = config.bearerToken.trim();
    this.isOnline =
      config.isOnline ??
      (() => (typeof navigator !== "undefined" ? navigator.onLine : true));
    this.fetchFn = config.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  private assertConfigured(): void {
    if (!this.baseUrl) {
      throw new BackendNotConfiguredError();
    }
  }

  private buildHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "X-Mizan-Client-Platform": "WEB_PWA_ONLINE_ONLY",
      "X-Mizan-Ledger-Mode": "CLOUD_LINKED_ONLINE_CENTRAL",
      ...extra,
    };
    if (this.bearerToken) {
      headers.Authorization = `Bearer ${this.bearerToken}`;
    }
    return headers;
  }

  private async requestJson<T>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
    idempotencyKey?: string
  ): Promise<ApiHttpResult<T>> {
    this.assertConfigured();
    assertOnlineForFinancialOperation(this.isOnline());

    const extraHeaders: Record<string, string> = {};
    let serializedBody: string | undefined;

    if (method === "POST") {
      extraHeaders["Content-Type"] = "application/json";
      extraHeaders["Idempotency-Key"] = idempotencyKey ?? generateIdempotencyKey();
      extraHeaders["X-Request-Hash"] = await computeCanonicalRequestHash(body ?? {});
      serializedBody = JSON.stringify(body ?? {});
    }

    const response = await this.fetchFn(`${this.baseUrl}${path}`, {
      method,
      headers: this.buildHeaders(extraHeaders),
      body: serializedBody,
      cache: "no-store",
    });

    const parsed = await response.json().catch(() => undefined);
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        data: parsed as T | undefined,
        errorCode:
          (parsed as { error?: { code?: string } } | undefined)?.error?.code ??
          `HTTP_${response.status}`,
        errorMessage:
          (parsed as { error?: { message?: string } } | undefined)?.error?.message ??
          response.statusText,
      };
    }

    return {
      ok: true,
      status: response.status,
      data: parsed as T,
    };
  }

  getRbacCatalog(aeId: string) {
    return this.requestJson<RbacCatalogResponse>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rbac/catalog`
    );
  }

  getTrialBalance(aeId: string) {
    return this.requestJson<{ accounting_entity_id: string; rows: TrialBalanceRow[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/reports/trial-balance`
    );
  }

  getSubledgerReconciliation(aeId: string, strict = false) {
    const query = strict ? "?strict=true" : "";
    return this.requestJson<SubledgerReconciliationReport>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/reconciliation/subledger-to-gl${query}`
    );
  }

  getAuditEvents(aeId: string, limit = 50) {
    return this.requestJson<{ events: AuditEventRecord[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/audit-events?limit=${limit}`
    );
  }

  postJournalEntry(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/journal-entries`,
      payload,
      idempotencyKey
    );
  }

  postDebitNote(
    aeId: string,
    rawPayload: PureFinancialDebitNoteInput & Record<string, unknown>,
    idempotencyKey?: string
  ) {
    const validated = validatePureFinancialDebitNotePayload(rawPayload);
    if (!validated.ok) {
      return Promise.resolve<ApiHttpResult<Record<string, unknown>>>({
        ok: false,
        status: 422,
        errorCode: validated.errors[0],
        errorMessage: `Pure Financial Debit Note validation failed: ${validated.errors.join(", ")}`,
      });
    }
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/debit-notes`,
      validated.payload,
      idempotencyKey
    );
  }

  checkIdempotencyKey(aeId: string, key: string) {
    return this.requestJson<Record<string, unknown>>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/idempotency/${encodeURIComponent(key)}`
    );
  }
}
