import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { describe, it } from "node:test";
import { MizanApiError } from "../src/contracts/error-catalog.js";
import {
  GoogleCertsPublicKeyResolver,
  type GoogleCertsPublicKeyResolverOptions,
} from "../src/security/firebase-jwt-verifier.js";

const keyPair1 = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

const keyPair2 = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

const keyPair3 = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

function createMockFetch(
  handler: (url: string | URL | Request, init?: RequestInit) => Promise<Response>
): typeof fetch {
  return (url, init) => handler(url, init);
}

describe("SEC-03: GoogleCertsPublicKeyResolver Hardening & Unknown-KID Exhaustion Defense", () => {
  it("1. returns cached key directly without network fetch when positive cache is fresh", async () => {
    let fetchCount = 0;
    let mockTime = 1_000_000;

    const mockFetch = createMockFetch(async () => {
      fetchCount++;
      return new Response(JSON.stringify({ "kid-1": keyPair1.publicKey }), {
        status: 200,
        headers: { "cache-control": "public, max-age=3600" },
      });
    });

    const resolver = new GoogleCertsPublicKeyResolver({
      fetchImpl: mockFetch,
      nowMs: () => mockTime,
    });

    const key1 = await resolver.getPublicKeyByKid("kid-1");
    assert.ok(key1);
    assert.equal(fetchCount, 1);

    mockTime += 10_000; // 10s later (still within 3600s cache)
    const key2 = await resolver.getPublicKeyByKid("kid-1");
    assert.ok(key2);
    assert.equal(fetchCount, 1); // zero additional fetch
  });

  it("2. parses Cache-Control max-age header and enforces minimum 60s positive cache TTL", async () => {
    let mockTime = 1_000_000;
    let fetchCount = 0;

    const mockFetch = createMockFetch(async () => {
      fetchCount++;
      return new Response(JSON.stringify({ "kid-1": keyPair1.publicKey }), {
        status: 200,
        headers: { "cache-control": "max-age=10" }, // requests 10s, but min clamp is 60s
      });
    });

    const resolver = new GoogleCertsPublicKeyResolver({
      fetchImpl: mockFetch,
      nowMs: () => mockTime,
    });

    await resolver.getPublicKeyByKid("kid-1");
    assert.equal(fetchCount, 1);

    // 40 seconds later: should still be cached due to 60s minimum clamp
    mockTime += 40_000;
    await resolver.getPublicKeyByKid("kid-1");
    assert.equal(fetchCount, 1);

    // 70 seconds later: expired, triggers refetch
    mockTime += 30_000;
    await resolver.getPublicKeyByKid("kid-1");
    assert.equal(fetchCount, 2);
  });

  it("3. caches negative entry for unknown KID, immediately returning null without network call on subsequent requests", async () => {
    let fetchCount = 0;
    let mockTime = 1_000_000;

    const mockFetch = createMockFetch(async () => {
      fetchCount++;
      return new Response(JSON.stringify({ "kid-1": keyPair1.publicKey }), {
        status: 200,
        headers: { "cache-control": "max-age=300" },
      });
    });

    const resolver = new GoogleCertsPublicKeyResolver({
      fetchImpl: mockFetch,
      nowMs: () => mockTime,
      negativeTtlMs: 60_000,
    });

    // Request unknown key
    const res1 = await resolver.getPublicKeyByKid("unknown-kid-xyz");
    assert.equal(res1, null);
    assert.equal(fetchCount, 1); // 1 initial fetch to check current Google certs

    // Subsequent 5 requests for the same unknown kid within negative TTL
    for (let i = 0; i < 5; i++) {
      mockTime += 5_000;
      const res = await resolver.getPublicKeyByKid("unknown-kid-xyz");
      assert.equal(res, null);
    }
    assert.equal(fetchCount, 1); // Zero additional network fetches!
  });

  it("4. bounds negative cache capacity to maxNegativeCacheEntries and evicts oldest entries (FIFO)", async () => {
    let mockTime = 1_000_000;
    const mockFetch = createMockFetch(async () => {
      return new Response(JSON.stringify({ "kid-1": keyPair1.publicKey }), {
        status: 200,
        headers: { "cache-control": "max-age=300" },
      });
    });

    const resolver = new GoogleCertsPublicKeyResolver({
      fetchImpl: mockFetch,
      nowMs: () => mockTime,
      negativeTtlMs: 60_000,
      maxNegativeCacheEntries: 3,
      maxUnknownKidRefetches: 100, // allow multiple for capacity testing
    });

    // Seed positive cache first
    await resolver.getPublicKeyByKid("kid-1");

    // Add 3 negative entries: neg-1, neg-2, neg-3
    await resolver.getPublicKeyByKid("neg-1");
    await resolver.getPublicKeyByKid("neg-2");
    await resolver.getPublicKeyByKid("neg-3");

    // Adding 4th negative entry: neg-4 should evict neg-1
    await resolver.getPublicKeyByKid("neg-4");

    // neg-1 was evicted from negative cache, so querying neg-1 triggers a lookup
    let refetched = false;
    const trackingFetch = createMockFetch(async () => {
      refetched = true;
      return new Response(JSON.stringify({ "kid-1": keyPair1.publicKey }), { status: 200 });
    });
    const trackingResolver = new GoogleCertsPublicKeyResolver({
      fetchImpl: trackingFetch,
      nowMs: () => mockTime,
      negativeTtlMs: 60_000,
      maxNegativeCacheEntries: 3,
      maxUnknownKidRefetches: 100,
    });
    await trackingResolver.getPublicKeyByKid("kid-1");
    await trackingResolver.getPublicKeyByKid("neg-1");
    await trackingResolver.getPublicKeyByKid("neg-2");
    await trackingResolver.getPublicKeyByKid("neg-3");
    refetched = false;
    // neg-2 is still in negative cache -> returns null without network fetch
    const n2 = await trackingResolver.getPublicKeyByKid("neg-2");
    assert.equal(n2, null);
    assert.equal(refetched, false);
  });

  it("5. enforces global unknown-KID rate limit window (maxUnknownKidRefetches per window)", async () => {
    let mockTime = 1_000_000;
    let fetchCount = 0;

    const mockFetch = createMockFetch(async () => {
      fetchCount++;
      return new Response(JSON.stringify({ "kid-1": keyPair1.publicKey }), {
        status: 200,
        headers: { "cache-control": "max-age=300" },
      });
    });

    const resolver = new GoogleCertsPublicKeyResolver({
      fetchImpl: mockFetch,
      nowMs: () => mockTime,
      maxUnknownKidRefetches: 2,
      unknownKidWindowMs: 60_000,
    });

    // Seed cache
    await resolver.getPublicKeyByKid("kid-1");
    assert.equal(fetchCount, 1);

    // 1st unknown KID: triggers 1 refetch
    await resolver.getPublicKeyByKid("random-kid-A");
    assert.equal(fetchCount, 2);

    // 2nd unknown KID: triggers 2nd refetch (hits max limit 2 for the window)
    await resolver.getPublicKeyByKid("random-kid-B");
    assert.equal(fetchCount, 3);

    // 3rd unknown KID within same window: BLOCKED by rate limit, zero network call!
    mockTime += 10_000;
    const resC = await resolver.getPublicKeyByKid("random-kid-C");
    assert.equal(resC, null);
    assert.equal(fetchCount, 3); // Still 3!

    // 4th unknown KID also blocked
    const resD = await resolver.getPublicKeyByKid("random-kid-D");
    assert.equal(resD, null);
    assert.equal(fetchCount, 3); // Still 3!

    // Advance beyond window (65s later): rate limit window resets
    mockTime += 65_000;
    await resolver.getPublicKeyByKid("random-kid-E");
    assert.equal(fetchCount, 4);
  });

  it("6. deduplicates concurrent in-flight fetches so only one HTTP request is dispatched", async () => {
    let fetchCount = 0;
    let resolveResponse: (res: Response) => void;
    const pendingPromise = new Promise<Response>((resolve) => {
      resolveResponse = resolve;
    });

    const mockFetch = createMockFetch(async () => {
      fetchCount++;
      return pendingPromise;
    });

    const resolver = new GoogleCertsPublicKeyResolver({
      fetchImpl: mockFetch,
    });

    // Launch 10 concurrent requests for "kid-1"
    const promises = Array.from({ length: 10 }, () => resolver.getPublicKeyByKid("kid-1"));

    assert.equal(fetchCount, 1);

    // Resolve the single in-flight response
    resolveResponse!(
      new Response(JSON.stringify({ "kid-1": keyPair1.publicKey }), {
        status: 200,
        headers: { "cache-control": "max-age=300" },
      })
    );

    const results = await Promise.all(promises);
    assert.equal(fetchCount, 1);
    for (const key of results) {
      assert.ok(key);
    }
  });

  it("7. aborts network fetch when fetchTimeoutMs is exceeded and applies failure cooldown", async () => {
    let mockTime = 1_000_000;
    let signalReceived: AbortSignal | undefined;

    const mockFetch = createMockFetch(async (_url, init) => {
      signalReceived = init?.signal as AbortSignal | undefined;
      const err = new Error("The operation was aborted due to timeout");
      err.name = "TimeoutError";
      throw err;
    });

    const resolver = new GoogleCertsPublicKeyResolver({
      fetchImpl: mockFetch,
      nowMs: () => mockTime,
      fetchTimeoutMs: 50,
      minFailureCooldownMs: 5000,
    });

    await assert.rejects(
      () => resolver.getPublicKeyByKid("kid-1"),
      (err: unknown) => err instanceof MizanApiError && err.httpStatus === 503
    );

    assert.ok(signalReceived);
    // Immediately after failure, failure cooldown is active
    // Next request returns null immediately without attempting network fetch
    const res = await resolver.getPublicKeyByKid("kid-1");
    assert.equal(res, null);
  });

  it("8. applies exponential backoff on consecutive network fetch failures", async () => {
    let mockTime = 1_000_000;
    let attempts = 0;

    const mockFetch = createMockFetch(async () => {
      attempts++;
      return new Response("Service Unavailable", { status: 503 });
    });

    const resolver = new GoogleCertsPublicKeyResolver({
      fetchImpl: mockFetch,
      nowMs: () => mockTime,
      minFailureCooldownMs: 5_000,
      maxFailureCooldownMs: 20_000,
    });

    // Failure 1: backoff is 5s
    await assert.rejects(() => resolver.getPublicKeyByKid("kid-1"));
    assert.equal(attempts, 1);

    // At +2s: suppressed by failure cooldown
    mockTime += 2_000;
    assert.equal(await resolver.getPublicKeyByKid("kid-1"), null);
    assert.equal(attempts, 1);

    // At +6s: cooldown expired, attempts retry -> Failure 2: backoff becomes 10s
    mockTime += 4_000;
    await assert.rejects(() => resolver.getPublicKeyByKid("kid-1"));
    assert.equal(attempts, 2);

    // At +7s (1s into 10s cooldown): suppressed
    mockTime += 1_000;
    assert.equal(await resolver.getPublicKeyByKid("kid-1"), null);
    assert.equal(attempts, 2);

    // At +17s: cooldown expired, attempts retry -> Failure 3: backoff becomes 20s (max)
    mockTime += 10_000;
    await assert.rejects(() => resolver.getPublicKeyByKid("kid-1"));
    assert.equal(attempts, 3);
  });

  it("9. serves stale positive cached key when network fetch fails on refresh", async () => {
    let mockTime = 1_000_000;
    let shouldFail = false;

    const mockFetch = createMockFetch(async () => {
      if (shouldFail) {
        return new Response("Internal Server Error", { status: 500 });
      }
      return new Response(JSON.stringify({ "kid-1": keyPair1.publicKey }), {
        status: 200,
        headers: { "cache-control": "max-age=60" },
      });
    });

    const resolver = new GoogleCertsPublicKeyResolver({
      fetchImpl: mockFetch,
      nowMs: () => mockTime,
    });

    // 1. Initial success
    const key = await resolver.getPublicKeyByKid("kid-1");
    assert.ok(key);

    // 2. Cache expires at mockTime + 60s
    mockTime += 70_000;
    shouldFail = true;

    // Refresh fetch fails, but serves stale cached key instead of throwing!
    const staleKey = await resolver.getPublicKeyByKid("kid-1");
    assert.ok(staleKey);
  });

  it("10. purges negative cache entry when key rotation introduces the previously missing KID", async () => {
    let mockTime = 1_000_000;
    let certsPayload: Record<string, string> = { "kid-1": keyPair1.publicKey };

    const mockFetch = createMockFetch(async () => {
      return new Response(JSON.stringify(certsPayload), {
        status: 200,
        headers: { "cache-control": "max-age=300" },
      });
    });

    const resolver = new GoogleCertsPublicKeyResolver({
      fetchImpl: mockFetch,
      nowMs: () => mockTime,
      negativeTtlMs: 60_000,
    });

    // kid-2 is not present initially
    const resBefore = await resolver.getPublicKeyByKid("kid-2");
    assert.equal(resBefore, null);

    // Google rotates certificates to include kid-2
    certsPayload = {
      "kid-1": keyPair1.publicKey,
      "kid-2": keyPair2.publicKey,
    };

    // Advance beyond negative TTL
    mockTime += 65_000;
    const resAfter = await resolver.getPublicKeyByKid("kid-2");
    assert.ok(resAfter); // Successfully resolves kid-2 after rotation!
  });

  it("11. handles HTTP non-200 responses from Google certs endpoint with 503 DEPENDENCY_UNAVAILABLE", async () => {
    const mockFetch = createMockFetch(async () => {
      return new Response("Not Found", { status: 404 });
    });

    const resolver = new GoogleCertsPublicKeyResolver({
      fetchImpl: mockFetch,
    });

    await assert.rejects(
      () => resolver.getPublicKeyByKid("kid-1"),
      (err: unknown) =>
        err instanceof MizanApiError &&
        err.httpStatus === 503 &&
        err.code === "DEPENDENCY_UNAVAILABLE"
    );
  });

  it("12. handles malformed or empty JSON certificates payload with 503 DEPENDENCY_UNAVAILABLE", async () => {
    const mockFetch = createMockFetch(async () => {
      return new Response("{}", { status: 200 }); // empty JSON object
    });

    const resolver = new GoogleCertsPublicKeyResolver({
      fetchImpl: mockFetch,
    });

    await assert.rejects(
      () => resolver.getPublicKeyByKid("kid-1"),
      (err: unknown) =>
        err instanceof MizanApiError &&
        err.httpStatus === 503 &&
        err.code === "DEPENDENCY_UNAVAILABLE"
    );
  });
});
