/**
 * Central fail-closed PostgreSQL connection URL policy.
 *
 * Strict TLS is mandatory for staging/production and every non-loopback host.
 * Local development/test connections may omit sslmode; explicitly weak modes
 * are rejected everywhere. No URI or credential is ever included in errors.
 */
export interface PgConnectionUrlOptions {
  readonly strictEnv?: boolean;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);
const WEAK_SSL_MODES = new Set(["verify-ca", "disable", "allow", "prefer", "no-verify"]);

function unsafe(): never {
  throw new Error("UNSAFE_DATABASE_SSL_MODE");
}

function normalizedHostname(hostname: string): string {
  const value = hostname.toLowerCase();
  return value.startsWith("[") && value.endsWith("]") ? value.slice(1, -1) : value;
}

function strictEnvironment(): boolean {
  const appEnv = [process.env["MIZAN_APP_ENV"], process.env["NODE_ENV"]]
    .map((value) => (value ?? "").toLowerCase());
  return appEnv.includes("staging") || appEnv.includes("production");
}

/**
 * Returns a safe URL for pg.Pool/pg.Client. The returned URL is the only value
 * callers may pass as connectionString.
 */
export function hardenPostgresConnectionString(
  connectionString: string,
  options: PgConnectionUrlOptions = {}
): string {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    return unsafe();
  }

  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") return unsafe();
  const hostname = normalizedHostname(url.hostname);
  if (!hostname) return unsafe();

  const isLocal = LOCAL_HOSTS.has(hostname);
  const strict = options.strictEnv === true || strictEnvironment() || !isLocal;

  const counts = new Map<string, number>();
  const keyNames = new Map<string, string>();
  for (const key of url.searchParams.keys()) {
    const normalized = key.toLowerCase();
    counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
    keyNames.set(normalized, key);
  }
  if ((counts.get("sslmode") ?? 0) > 1 || (counts.get("uselibpqcompat") ?? 0) > 1) {
    return unsafe();
  }

  // These parser-supported overrides can supersede the URL authority or TLS mode.
  // Require a single auditable source of truth: URL hostname + sslmode.
  if (keyNames.has("ssl") || keyNames.has("host") || keyNames.has("hostaddr")) return unsafe();

  const compatKey = keyNames.get("uselibpqcompat");
  if (compatKey !== undefined) {
    const compatValue = (url.searchParams.get(compatKey) ?? "").toLowerCase();
    // Only an explicit false value is safe; true, enabled, and unknown values fail closed.
    if (compatValue !== "false" && compatValue !== "0") return unsafe();
  }

  const sslKey = keyNames.get("sslmode");
  const sslMode = sslKey === undefined ? undefined : (url.searchParams.get(sslKey) ?? "").toLowerCase();

  if (sslMode !== undefined && WEAK_SSL_MODES.has(sslMode)) return unsafe();
  if (sslMode !== undefined && sslMode !== "require" && sslMode !== "verify-full") return unsafe();

  if (strict && sslMode === undefined) return unsafe();

  if (sslMode !== undefined) {
    // Normalize case before pg-connection-string sees the URL.
    url.searchParams.set(sslKey ?? "sslmode", sslMode === "require" ? "verify-full" : sslMode);
  }

  return url.toString();
}
