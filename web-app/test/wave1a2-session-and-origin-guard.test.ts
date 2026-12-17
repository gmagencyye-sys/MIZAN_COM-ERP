import test from "node:test";
import assert from "node:assert/strict";
import {
  isLoopbackHost,
  isLoopbackOrigin,
  validateApiOrigin,
  UntrustedOriginError,
} from "../src/security/originGuard";
import {
  MizanWebApiClient,
  BackendNotConfiguredError,
} from "../src/api/mizanApiClient";
import { EntityScopedVolatileCache } from "../src/domain/onlineOnlyGuard";

test("Wave 1A-2: 1. Loopback Host and Origin Classification", () => {
  // Loopback hosts
  assert.equal(isLoopbackHost("localhost"), true);
  assert.equal(isLoopbackHost("127.0.0.1"), true);
  assert.equal(isLoopbackHost("127.0.0.2"), true);
  assert.equal(isLoopbackHost("::1"), true);
  assert.equal(isLoopbackHost("[::1]"), true);
  assert.equal(isLoopbackHost("0.0.0.0"), true);

  // Non-loopback hosts
  assert.equal(isLoopbackHost("example.com"), false);
  assert.equal(isLoopbackHost("api.mizan.com"), false);
  assert.equal(isLoopbackHost("192.168.1.10"), false);
  assert.equal(isLoopbackHost("10.0.0.1"), false);

  // Loopback origins
  assert.equal(isLoopbackOrigin("http://localhost:3000"), true);
  assert.equal(isLoopbackOrigin("http://127.0.0.1:4173"), true);
  assert.equal(isLoopbackOrigin("https://127.0.0.1:3000"), true);
  assert.equal(isLoopbackOrigin("http://[::1]:8080"), true);

  // Non-loopback origins
  assert.equal(isLoopbackOrigin("https://erp.mizan.com"), false);
  assert.equal(isLoopbackOrigin("http://insecure.example.com"), false);
  assert.equal(isLoopbackOrigin("not-a-url"), false);
});

test("Wave 1A-2: 2. Loopback Validation: Local UI vs Public Domain UI", () => {
  // Scenario A: Both UI and API are loopback (Vite Preview / local test / Chromium CI E2E)
  const localUiLocalApi = validateApiOrigin("http://127.0.0.1:3000", {
    windowOrigin: "http://127.0.0.1:4173",
  });
  assert.equal(localUiLocalApi.ok, true);
  assert.equal(localUiLocalApi.targetOrigin, "http://127.0.0.1:3000");

  const localhostUiLocalhostApi = validateApiOrigin("http://localhost:3000", {
    windowOrigin: "http://localhost:5173",
  });
  assert.equal(localhostUiLocalhostApi.ok, true);

  // Scenario B: UI is hosted on a public domain, but tries to connect to loopback API -> STRICTLY REJECTED
  const publicUiLocalhostApi = validateApiOrigin("http://localhost:3000", {
    windowOrigin: "https://erp.mizan.com",
  });
  assert.equal(publicUiLocalhostApi.ok, false);
  assert.match(
    publicUiLocalhostApi.reason ?? "",
    /LOOPBACK_FORBIDDEN_FROM_PUBLIC_ORIGIN/
  );

  const publicUiIpApi = validateApiOrigin("http://127.0.0.1:3000", {
    windowOrigin: "https://erp.mizan.com",
  });
  assert.equal(publicUiIpApi.ok, false);
  assert.match(
    publicUiIpApi.reason ?? "",
    /LOOPBACK_FORBIDDEN_FROM_PUBLIC_ORIGIN/
  );
});

test("Wave 1A-2: 3. Remote Origin Validation: HTTPS Required and Allowlist Enforcement", () => {
  // Remote HTTP: strictly rejected even if domain is in allowlist
  const insecureRemote = validateApiOrigin("http://remote-api.example.com", {
    windowOrigin: "https://erp.mizan.com",
    configuredAllowedOrigins: ["http://remote-api.example.com"],
  });
  assert.equal(insecureRemote.ok, false);
  assert.match(insecureRemote.reason ?? "", /INSECURE_HTTP_FORBIDDEN/);

  // Remote HTTPS not in allowlist: strictly rejected
  const unapprovedHttps = validateApiOrigin("https://evil-unapproved.example.com", {
    windowOrigin: "https://erp.mizan.com",
    configuredAllowedOrigins: ["https://api.mizan.com"],
  });
  assert.equal(unapprovedHttps.ok, false);
  assert.match(unapprovedHttps.reason ?? "", /UNTRUSTED_REMOTE_ORIGIN/);

  // Remote HTTPS in configured allowlist: APPROVED
  const approvedHttps = validateApiOrigin("https://api.mizan.com/api/v1", {
    windowOrigin: "https://erp.mizan.com",
    configuredAllowedOrigins: ["https://api.mizan.com"],
  });
  assert.equal(approvedHttps.ok, true);
  assert.equal(approvedHttps.targetOrigin, "https://api.mizan.com");

  // Same-origin HTTPS: APPROVED by default
  const sameOriginHttps = validateApiOrigin("https://erp.mizan.com/api", {
    windowOrigin: "https://erp.mizan.com",
  });
  assert.equal(sameOriginHttps.ok, true);
  assert.equal(sameOriginHttps.targetOrigin, "https://erp.mizan.com");
});

test("Wave 1A-2: 4. Fail-Closed Bearer Token Protection: getBearerToken & fetch NEVER called on untrusted origin", async () => {
  let bearerTokenCallCount = 0;
  let fetchCallCount = 0;

  const client = new MizanWebApiClient({
    baseUrl: "http://malicious.example.com", // untrusted remote HTTP
    windowOrigin: "https://erp.mizan.com",
    getBearerToken: async () => {
      bearerTokenCallCount++;
      return "super-secret-firebase-id-token";
    },
    fetchImpl: async () => {
      fetchCallCount++;
      return new Response("{}", { status: 200 });
    },
  });

  // Calling any API method must throw UntrustedOriginError
  await assert.rejects(
    () => client.getTrialBalance("ae-entity-001"),
    (err: unknown) =>
      err instanceof UntrustedOriginError &&
      /INSECURE_HTTP_FORBIDDEN/.test(err.message)
  );

  // Crucial invariant: Firebase token extractor was NEVER invoked!
  assert.equal(bearerTokenCallCount, 0, "getBearerToken must NOT be called when origin is rejected");
  // Crucial invariant: No network fetch was dispatched!
  assert.equal(fetchCallCount, 0, "fetch must NOT be called when origin is rejected");
});

test("Wave 1A-2: 5. Authenticated Requests Enforce redirect: 'error' (Preventing Token Leakage on 3xx)", async () => {
  let capturedRedirectOption: RequestRedirect | undefined;
  let capturedAuthHeader: string | undefined;

  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizan.com",
    windowOrigin: "https://erp.mizan.com",
    allowedOrigins: ["https://api.mizan.com"],
    isOnline: () => true,
    getBearerToken: async () => "valid-test-token-12345",
    fetchImpl: async (_input, init) => {
      capturedRedirectOption = init?.redirect;
      capturedAuthHeader = (init?.headers as Record<string, string>)?.["Authorization"];
      return new Response(JSON.stringify({ ok: true, data: { rows: [] } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
  });

  const res = await client.getTrialBalance("ae-test-01");
  assert.equal(res.ok, true);
  assert.equal(capturedRedirectOption, "error", "Authenticated fetch MUST specify redirect: 'error'");
  assert.equal(capturedAuthHeader, "Bearer valid-test-token-12345");
});

test("Wave 1A-2: 6. Session & Tenant Isolation: Volatile Cache Wipe on UID Change", () => {
  const cache = new EntityScopedVolatileCache();

  // User 1 populates financial data in cache
  cache.setActiveEntity("ae-100");
  cache.set("ae-100", "trial_balance", [{ account: "101", balance: "5000" }]);
  cache.set("ae-100", "entity_context", { name: "Entity 100" });

  assert.ok(cache.get("ae-100", "trial_balance"));
  assert.ok(cache.get("ae-100", "entity_context"));

  // UID switch (User 1 -> User 2) triggers complete wipeAll()
  cache.wipeAll();

  // All previous user data is obliterated
  assert.equal(cache.get("ae-100", "trial_balance"), undefined);
  assert.equal(cache.get("ae-100", "entity_context"), undefined);
  assert.equal(cache.getActiveEntity(), null);
});

test("Wave 1A-2: 7. Request Generation Guard: Stale In-Flight Responses Ignored on Switch", async () => {
  // Simulates race condition: Request 1 starts for Entity A with generation 1
  let currentGeneration = 1;
  let currentEntity = "entity-A";
  let stateUpdatedWith: string | null = null;

  const initiateSync = async (entityId: string, gen: number, delayMs: number) => {
    // Simulated network delay
    await new Promise((resolve) => setTimeout(resolve, delayMs));

    // Generation check before applying state:
    if (gen !== currentGeneration || entityId !== currentEntity) {
      // Stale response ignored!
      return;
    }
    stateUpdatedWith = entityId;
  };

  // Request 1 starts with 50ms delay
  const req1 = initiateSync("entity-A", 1, 50);

  // User immediately switches to Entity B: generation increments to 2
  currentGeneration = 2;
  currentEntity = "entity-B";

  // Request 2 starts with 10ms delay
  const req2 = initiateSync("entity-B", 2, 10);

  await Promise.all([req1, req2]);

  // State must reflect Entity B, NOT overwritten by delayed Request 1!
  assert.equal(stateUpdatedWith, "entity-B");
});
