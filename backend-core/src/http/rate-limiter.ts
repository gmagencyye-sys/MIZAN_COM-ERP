import { createHash } from "node:crypto";
import type { Context, Next } from "hono";
import { buildErrorResponseEnvelope, MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";

/**
 * MIZANCOM ERP360 — In-Memory Per-Instance Rate Limiter (C3-B)
 *
 * Pure Node.js/Hono in-memory rate limiter (zero Redis, zero Cloudflare Workers).
 * - Exempts `/api/v1/health` and `/api/v1/openapi.json` unconditionally.
 * - Ignores `X-Forwarded-For` unless `trustProxy === true`.
 * - Keys buckets by category + tenant (`aeId`) + actor/token hash + resolved client IP.
 * - Emits canonical `429 RATE_LIMITED` envelope with positive integer `Retry-After` header.
 */

export type RateLimitCategory =
  | "onboarding"
  | "invitations"
  | "profile_mode"
  | "export_csv"
  | "ai_gateway"
  | "media_upload";

export interface RateLimitRule {
  readonly windowMs: number;
  readonly maxRequests: number;
}

export interface RateLimiterConfig {
  readonly enabled?: boolean;
  readonly trustProxy?: boolean;
  readonly maxBuckets?: number;
  readonly rules?: Partial<Record<RateLimitCategory, RateLimitRule>>;
  readonly nowMsProvider?: () => number;
}

export interface RateLimitBucketEntry {
  count: number;
  resetAtMs: number;
}

export const DEFAULT_RATE_LIMIT_RULES: Readonly<Record<RateLimitCategory, RateLimitRule>> = {
  onboarding: { windowMs: 60_000, maxRequests: 60 },
  invitations: { windowMs: 60_000, maxRequests: 60 },
  profile_mode: { windowMs: 60_000, maxRequests: 30 },
  export_csv: { windowMs: 60_000, maxRequests: 30 },
  ai_gateway: { windowMs: 60_000, maxRequests: 30 },
  media_upload: { windowMs: 60_000, maxRequests: 30 },
};

const EXEMPT_PATHS = new Set<string>(["/api/v1/health", "/api/v1/openapi.json"]);

export function resolveRateLimitCategory(method: string, path: string): RateLimitCategory | null {
  if (EXEMPT_PATHS.has(path)) {
    return null;
  }
  const upperMethod = method.toUpperCase();
  if (upperMethod === "OPTIONS" || upperMethod === "HEAD") {
    return null;
  }

  if (
    (upperMethod === "GET" && path === "/api/v1/me/workspaces") ||
    (upperMethod === "POST" && path === "/api/v1/onboarding/bootstrap")
  ) {
    return "onboarding";
  }

  if (
    (upperMethod === "POST" && path === "/api/v1/invitations/accept") ||
    ((upperMethod === "GET" || upperMethod === "POST") &&
      /^\/api\/v1\/entities\/[^/]+\/invitations$/.test(path)) ||
    (upperMethod === "POST" &&
      /^\/api\/v1\/entities\/[^/]+\/invitations\/[^/]+\/revoke$/.test(path))
  ) {
    return "invitations";
  }

  if (upperMethod === "PATCH" && /^\/api\/v1\/entities\/[^/]+\/profile-mode$/.test(path)) {
    return "profile_mode";
  }

  if (upperMethod === "POST" && /^\/api\/v1\/entities\/[^/]+\/reports\/export-csv$/.test(path)) {
    return "export_csv";
  }

  if (
    upperMethod === "POST" &&
    (/^\/api\/v1\/entities\/[^/]+\/ai\/financial-advisor$/.test(path) ||
      /^\/api\/v1\/entities\/[^/]+\/ai\/invoice-draft-extract$/.test(path))
  ) {
    return "ai_gateway";
  }

  if (
    upperMethod === "PUT" &&
    (path === "/api/v1/profile/avatar" || /^\/api\/v1\/entities\/[^/]+\/logo$/.test(path))
  ) {
    return "media_upload";
  }

  return null;
}

function extractTenantScope(path: string): string {
  const match = /^\/api\/v1\/entities\/([^/]+)(?:\/|$)/.exec(path);
  return match?.[1] ? match[1] : "global";
}

function extractClientIp(c: Context, trustProxy: boolean): string {
  if (trustProxy) {
    const xff = c.req.header("X-Forwarded-For");
    if (xff) {
      const first = xff.split(",")[0]?.trim();
      if (first && first.length <= 128) {
        return first;
      }
    }
  }
  const envObj = c.env as { readonly remoteAddress?: unknown } | undefined;
  if (envObj && typeof envObj.remoteAddress === "string" && envObj.remoteAddress.trim().length > 0) {
    return envObj.remoteAddress.trim();
  }
  return "direct";
}

function extractActorHash(c: Context): string {
  const auth = c.req.header("Authorization")?.trim();
  if (!auth) {
    return "anon";
  }
  const digest = createHash("sha256").update(auth).digest("hex").slice(0, 24);
  return `tok_${digest}`;
}

export function createInMemoryRateLimitMiddleware(options: {
  readonly config?: RateLimiterConfig;
  readonly buildMeta: (c: Context) => ResponseMeta;
}): {
  readonly middleware: (c: Context, next: Next) => Promise<Response | void>;
  readonly getBucketCount: () => number;
  readonly reset: () => void;
} {
  const enabled = options.config?.enabled ?? true;
  const trustProxy = options.config?.trustProxy ?? false;
  const maxBuckets = options.config?.maxBuckets ?? 10_000;
  const nowMsProvider = options.config?.nowMsProvider ?? (() => Date.now());
  const rules: Record<RateLimitCategory, RateLimitRule> = {
    onboarding: options.config?.rules?.onboarding ?? DEFAULT_RATE_LIMIT_RULES.onboarding,
    invitations: options.config?.rules?.invitations ?? DEFAULT_RATE_LIMIT_RULES.invitations,
    profile_mode: options.config?.rules?.profile_mode ?? DEFAULT_RATE_LIMIT_RULES.profile_mode,
    export_csv: options.config?.rules?.export_csv ?? DEFAULT_RATE_LIMIT_RULES.export_csv,
    ai_gateway: options.config?.rules?.ai_gateway ?? DEFAULT_RATE_LIMIT_RULES.ai_gateway,
    media_upload: options.config?.rules?.media_upload ?? DEFAULT_RATE_LIMIT_RULES.media_upload,
  };

  const buckets = new Map<string, RateLimitBucketEntry>();
  let opsSinceSweep = 0;

  const sweepExpired = (nowMs: number): void => {
    for (const [key, entry] of buckets.entries()) {
      if (entry.resetAtMs <= nowMs) {
        buckets.delete(key);
      }
    }
    if (buckets.size > maxBuckets) {
      const overflow = buckets.size - maxBuckets;
      let removed = 0;
      for (const key of buckets.keys()) {
        buckets.delete(key);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
  };

  const middleware = async (c: Context, next: Next): Promise<Response | void> => {
    if (!enabled) {
      await next();
      return;
    }

    const category = resolveRateLimitCategory(c.req.method, c.req.path);
    if (!category) {
      await next();
      return;
    }

    const rule = rules[category];
    const nowMs = nowMsProvider();
    opsSinceSweep += 1;
    if (opsSinceSweep >= 100 || buckets.size >= maxBuckets) {
      opsSinceSweep = 0;
      sweepExpired(nowMs);
    }

    const tenantScope = extractTenantScope(c.req.path);
    const actorHash = extractActorHash(c);
    const clientIp = extractClientIp(c, trustProxy);
    const bucketKey = `${category}|${tenantScope}|${actorHash}|${clientIp}`;

    let entry = buckets.get(bucketKey);
    if (!entry || entry.resetAtMs <= nowMs) {
      entry = { count: 1, resetAtMs: nowMs + rule.windowMs };
      buckets.set(bucketKey, entry);
      await next();
      return;
    }

    if (entry.count >= rule.maxRequests) {
      const remainingMs = Math.max(1, entry.resetAtMs - nowMs);
      const retryAfterSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
      const meta = options.buildMeta(c);
      const err = new MizanApiError(
        "RATE_LIMITED",
        "Too many requests for this endpoint. Please retry after the cooldown window.",
        {
          category,
          retry_after_seconds: retryAfterSeconds,
          limit: rule.maxRequests,
          window_ms: rule.windowMs,
        }
      );
      c.header("Retry-After", String(retryAfterSeconds));
      return c.json(buildErrorResponseEnvelope({ error: err, meta }), 429);
    }

    entry.count += 1;
    await next();
  };

  return {
    middleware,
    getBucketCount: () => buckets.size,
    reset: () => buckets.clear(),
  };
}
