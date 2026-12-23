/**
 * MIZANCOM ERP360 — Test DATABASE_URL Positive Allowlist Guard
 *
 * Fail-closed protection against accidentally running destructive test harnesses
 * (CREATE/DROP DATABASE or migrations) against Neon, Railway, Supabase, RDS,
 * staging, or production PostgreSQL instances.
 *
 * Error messages are strictly redacted and never echo the URI, credentials,
 * hostname, or database name.
 */

export interface AllowedTestDatabaseConfig {
  readonly validatedUrl: string;
  readonly host: string;
  readonly databaseName: string;
}

const BASE_ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  "127.0.0.1",
  "localhost",
  "::1",
  "postgres",
]);

const BASE_ALLOWED_DB_NAMES: ReadonlySet<string> = new Set([
  "mizan_test",
  "postgres",
]);

function normalizeHost(rawHostname: string): string {
  const lower = rawHostname.trim().toLowerCase();
  if (lower.startsWith("[") && lower.endsWith("]")) {
    return lower.slice(1, -1);
  }
  return lower;
}

function parseExtraAllowlistTokens(
  raw: string | undefined,
  pattern: RegExp,
  lowercase: boolean
): ReadonlySet<string> {
  const tokens = new Set<string>();
  if (!raw) return tokens;
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed || trimmed.includes("*")) continue;
    const candidate = lowercase ? normalizeHost(trimmed) : trimmed;
    if (pattern.test(candidate)) {
      tokens.add(candidate);
    }
  }
  return tokens;
}

export function validateAllowedTestDatabaseUrl(
  rawUrl: string | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env
): AllowedTestDatabaseConfig {
  const trimmed = rawUrl?.trim() ?? "";
  if (!trimmed) {
    throw new Error(
      "TEST_DB_ALLOWLIST_ERROR: DATABASE_URL is empty or unset; refusing TCP PostgreSQL connection."
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      "TEST_DB_ALLOWLIST_ERROR: Invalid DATABASE_URL syntax; only postgres:// or postgresql:// URIs targeting an allowlisted local/CI test host are permitted."
    );
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(
      "TEST_DB_ALLOWLIST_ERROR: Unsupported DATABASE_URL protocol; only postgres:// or postgresql:// are permitted."
    );
  }

  const host = normalizeHost(parsed.hostname);
  if (!host) {
    throw new Error(
      "TEST_DB_ALLOWLIST_ERROR: DATABASE_URL is missing a host; refusing connection."
    );
  }

  const extraHosts = parseExtraAllowlistTokens(
    env["MIZAN_CI_TEST_DB_HOSTS"],
    /^[a-z0-9._:-]{1,128}$/,
    true
  );
  if (!BASE_ALLOWED_HOSTS.has(host) && !extraHosts.has(host)) {
    throw new Error(
      "TEST_DB_ALLOWLIST_ERROR: Refusing test DATABASE_URL because host is outside the approved local/CI positive allowlist."
    );
  }

  const rawPathDb = parsed.pathname.replace(/^\/+/, "").split("/")[0]?.trim() ?? "";
  const extraDbNames = parseExtraAllowlistTokens(
    env["MIZAN_CI_TEST_DB_NAME"],
    /^[a-zA-Z0-9_-]{1,64}$/,
    false
  );
  if (!rawPathDb || (!BASE_ALLOWED_DB_NAMES.has(rawPathDb) && !extraDbNames.has(rawPathDb))) {
    throw new Error(
      "TEST_DB_ALLOWLIST_ERROR: Refusing test DATABASE_URL because target database name is outside the approved local/CI positive allowlist."
    );
  }

  return {
    validatedUrl: parsed.toString(),
    host,
    databaseName: rawPathDb,
  };
}

export function isTwoConnectionPgTestEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env
): boolean {
  const rawUrl = env["DATABASE_URL"]?.trim() ?? "";
  if (!rawUrl) {
    return false;
  }
  validateAllowedTestDatabaseUrl(rawUrl, env);
  return true;
}
