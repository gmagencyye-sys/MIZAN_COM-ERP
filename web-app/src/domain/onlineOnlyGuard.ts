/**
 * MIZAN ERP — Strict Online-Only Policy, Canonical SHA-256 Request Hashing,
 * and Entity-Scoped Volatile Memory Cache (ADR-023)
 *
 * Security invariants:
 *  - ZERO local financial ledger, ZERO IndexedDB financial tables, ZERO offline outbox.
 *  - All cached API query snapshots live strictly in volatile in-memory Map keyed by
 *    accounting_entity_id and are wiped immediately on entity switch or sign-out.
 *  - Mutating requests fail closed if browser/runtime is offline.
 */

export class OnlineOnlyBlockedError extends Error {
  readonly code = "ONLINE_ONLY_OFFLINE_BLOCKED";
  constructor(message = "MIZAN Web ERP is strictly Online-Only. Reconnect to post financial operations.") {
    super(message);
    this.name = "OnlineOnlyBlockedError";
  }
}

export function assertOnlineForFinancialOperation(isOnline: boolean): void {
  if (!isOnline) {
    throw new OnlineOnlyBlockedError();
  }
}

export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const entries = keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`);
  return `{${entries.join(",")}}`;
}

export async function computeCanonicalRequestHash(payload: unknown): Promise<string> {
  const normalized = canonicalizeJson(payload);
  const bytes = new TextEncoder().encode(normalized);
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(bytes).digest("hex");
}

export function generateIdempotencyKey(): string {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return `mizan-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export interface ActiveTenantContext {
  readonly workspaceId: string;
  readonly accountingEntityId: string;
  readonly fiscalPeriodId: string;
  readonly branchSiteId: string;
  readonly currencyCode: string;
  readonly currencyScale: number;
}

export class EntityScopedVolatileCache {
  private activeEntityId: string | null = null;
  private readonly store = new Map<string, unknown>();

  setActiveEntity(entityId: string | null): boolean {
    if (this.activeEntityId !== entityId) {
      this.store.clear();
      this.activeEntityId = entityId;
      return true;
    }
    return false;
  }

  getActiveEntity(): string | null {
    return this.activeEntityId;
  }

  set<T>(entityId: string, cacheKey: string, value: T): void {
    if (this.activeEntityId !== entityId) {
      this.store.clear();
      this.activeEntityId = entityId;
    }
    this.store.set(`${entityId}::${cacheKey}`, value);
  }

  get<T>(entityId: string, cacheKey: string): T | undefined {
    if (this.activeEntityId !== entityId) {
      return undefined;
    }
    return this.store.get(`${entityId}::${cacheKey}`) as T | undefined;
  }

  wipeAll(): void {
    this.store.clear();
    this.activeEntityId = null;
  }

  size(): number {
    return this.store.size;
  }
}
