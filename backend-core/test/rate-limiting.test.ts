import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { createInMemoryCoreRepository, createInMemoryPersistencePort } from "../src/db/persistence-port.js";
import { createMizanBackendApp } from "../src/http/app.js";
import type { LiveMembershipRecord, MembershipStore, TokenVerifier } from "../src/security/trusted-context.js";

describe("C3-B — Per-Instance In-Memory Rate Limiting", () => {
  const workspaceId = randomUUID();
  const aeAlphaId = randomUUID();
  const aeBetaId = randomUUID();
  const actorAId = randomUUID();
  const actorBId = randomUUID();

  const makeSnapshot = (aeId: string) => ({
    accounting_entity_id: aeId,
    accounting_entity_name: "Rate Limit Test Entity",
    legal_entity_id: randomUUID(),
    legal_entity_name: "Rate Limit Test LLC",
    legal_registration_no: "CR-RL-01",
    tax_registration_no: "VAT-RL-01",
    site_id: randomUUID(),
    site_code: "HQ",
    site_name: "HQ",
    entity_timezone: "UTC",
  });

  const tokenVerifier: TokenVerifier = {
    async verifyBearerToken(token: string) {
      if (token === "tok-actor-a") {
        return { firebaseUid: "fb-a", email: "a@test.local", emailVerified: true, signInProvider: "password" };
      }
      if (token === "tok-actor-b") {
        return { firebaseUid: "fb-b", email: "b@test.local", emailVerified: true, signInProvider: "password" };
      }
      throw new Error("invalid token");
    },
  };

  const membershipStore: MembershipStore = {
    async resolveActivePrincipal(uid: string) {
      return {
        principalId: uid === "fb-a" ? actorAId : actorBId,
        username: uid,
        displayName: uid,
        isActive: true,
      };
    },
    async resolveLiveMembership(uid: string, aeId: string): Promise<LiveMembershipRecord | null> {
      return {
        principalId: uid === "fb-a" ? actorAId : actorBId,
        username: uid,
        displayName: uid,
        accountingEntityId: aeId,
        workspaceId,
        roleCode: "owner",
        isActive: true,
        entitySnapshot: makeSnapshot(aeId),
      };
    },
  };

  it("enforces 429 RATE_LIMITED with positive integer Retry-After, preserves CORS headers, and recovers after window", async () => {
    let nowMs = 1_700_000_000_000;
    const app = createMizanBackendApp({
      tokenVerifier,
      membershipStore,
      persistence: createInMemoryPersistencePort(createInMemoryCoreRepository()),
      allowedOrigins: ["https://erp.mizan.example"],
      rateLimitConfig: {
        nowMsProvider: () => nowMs,
        rules: {
          ai_gateway: { windowMs: 10_000, maxRequests: 2 },
        },
      },
    });

    const reqInit = () => ({
      method: "POST",
      headers: {
        Origin: "https://erp.mizan.example",
        Authorization: "Bearer tok-actor-a",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ question: "What is my margin?" }),
    });

    const r1 = await app.request(`/api/v1/entities/${aeAlphaId}/ai/financial-advisor`, reqInit());
    const r2 = await app.request(`/api/v1/entities/${aeAlphaId}/ai/financial-advisor`, reqInit());
    // Default AI gateway is fail-closed 503 when disabled, meaning requests reached handler
    assert.equal(r1.status, 503);
    assert.equal(r2.status, 503);

    const r3 = await app.request(`/api/v1/entities/${aeAlphaId}/ai/financial-advisor`, reqInit());
    assert.equal(r3.status, 429);
    assert.equal(r3.headers.get("Access-Control-Allow-Origin"), "https://erp.mizan.example");
    const retryAfter = r3.headers.get("Retry-After");
    assert.ok(retryAfter && /^[1-9]\d*$/.test(retryAfter), `Expected positive integer Retry-After, got ${retryAfter}`);

    const r3Json = (await r3.json()) as { ok: boolean; error: { code: string; retryable: boolean } };
    assert.equal(r3Json.ok, false);
    assert.equal(r3Json.error.code, "RATE_LIMITED");
    assert.equal(r3Json.error.retryable, true);

    // Advance clock past 10s window -> bucket resets
    nowMs += 10_001;
    const r4 = await app.request(`/api/v1/entities/${aeAlphaId}/ai/financial-advisor`, reqInit());
    assert.equal(r4.status, 503);
  });

  it("isolates buckets across tenants and actors and ignores X-Forwarded-For unless trustProxy is true", async () => {
    const appNoProxy = createMizanBackendApp({
      tokenVerifier,
      membershipStore,
      persistence: createInMemoryPersistencePort(createInMemoryCoreRepository()),
      rateLimitConfig: {
        trustProxy: false,
        rules: {
          onboarding: { windowMs: 60_000, maxRequests: 1 },
          ai_gateway: { windowMs: 60_000, maxRequests: 1 },
        },
      },
    });

    // Actor A in Entity Alpha hits limit on 2nd request even if X-Forwarded-For changes
    const aAlpha1 = await appNoProxy.request(`/api/v1/entities/${aeAlphaId}/ai/financial-advisor`, {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-actor-a",
        "Content-Type": "application/json",
        "X-Forwarded-For": "203.0.113.10",
      },
      body: JSON.stringify({ question: "What is my net revenue today?" }),
    });
    assert.equal(aAlpha1.status, 503);

    const aAlpha2Spoof = await appNoProxy.request(`/api/v1/entities/${aeAlphaId}/ai/financial-advisor`, {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-actor-a",
        "Content-Type": "application/json",
        "X-Forwarded-For": "203.0.113.99",
      },
      body: JSON.stringify({ question: "What is my net revenue today?" }),
    });
    assert.equal(aAlpha2Spoof.status, 429);

    // Different tenant (Entity Beta) for Actor A still allowed
    const aBeta1 = await appNoProxy.request(`/api/v1/entities/${aeBetaId}/ai/financial-advisor`, {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-actor-a",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ question: "What is my net revenue in Beta?" }),
    });
    assert.equal(aBeta1.status, 503);

    // Different actor (Actor B) in Entity Alpha still allowed
    const bAlpha1 = await appNoProxy.request(`/api/v1/entities/${aeAlphaId}/ai/financial-advisor`, {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-actor-b",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ question: "What is my net revenue for B?" }),
    });
    assert.equal(bAlpha1.status, 503);

    // When trustProxy: true, distinct X-Forwarded-For client IPs get separate buckets
    const appTrustProxy = createMizanBackendApp({
      tokenVerifier,
      membershipStore,
      persistence: createInMemoryPersistencePort(createInMemoryCoreRepository()),
      rateLimitConfig: {
        trustProxy: true,
        rules: {
          onboarding: { windowMs: 60_000, maxRequests: 1 },
        },
      },
    });

    const p1 = await appTrustProxy.request("/api/v1/me/workspaces", {
      headers: { "X-Forwarded-For": "198.51.100.1" },
    });
    assert.notEqual(p1.status, 429);
    const p1Blocked = await appTrustProxy.request("/api/v1/me/workspaces", {
      headers: { "X-Forwarded-For": "198.51.100.1" },
    });
    assert.equal(p1Blocked.status, 429);

    const p2Allowed = await appTrustProxy.request("/api/v1/me/workspaces", {
      headers: { "X-Forwarded-For": "198.51.100.2" },
    });
    assert.notEqual(p2Allowed.status, 429);
  });

  it("never rate limits /api/v1/health or /api/v1/openapi.json and covers media upload, export-csv, and profile-mode", async () => {
    const app = createMizanBackendApp({
      tokenVerifier,
      membershipStore,
      persistence: createInMemoryPersistencePort(createInMemoryCoreRepository()),
      rateLimitConfig: {
        rules: {
          onboarding: { windowMs: 60_000, maxRequests: 1 },
          invitations: { windowMs: 60_000, maxRequests: 1 },
          profile_mode: { windowMs: 60_000, maxRequests: 1 },
          export_csv: { windowMs: 60_000, maxRequests: 1 },
          ai_gateway: { windowMs: 60_000, maxRequests: 1 },
          media_upload: { windowMs: 60_000, maxRequests: 1 },
        },
      },
    });

    for (let i = 0; i < 15; i += 1) {
      const h = await app.request("/api/v1/health");
      assert.equal(h.status, 200);
      const o = await app.request("/api/v1/openapi.json");
      assert.equal(o.status, 200);
    }

    // Media upload (PUT /api/v1/profile/avatar)
    const m1 = await app.request("/api/v1/profile/avatar", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.notEqual(m1.status, 429);
    const m2 = await app.request("/api/v1/profile/avatar", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(m2.status, 429);

    // Export CSV
    const e1 = await app.request(`/api/v1/entities/${aeAlphaId}/reports/export-csv`, {
      method: "POST",
      headers: { Authorization: "Bearer tok-actor-a", "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.notEqual(e1.status, 429);
    const e2 = await app.request(`/api/v1/entities/${aeAlphaId}/reports/export-csv`, {
      method: "POST",
      headers: { Authorization: "Bearer tok-actor-a", "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(e2.status, 429);

    // Profile mode
    const pm1 = await app.request(`/api/v1/entities/${aeAlphaId}/profile-mode`, {
      method: "PATCH",
      headers: { Authorization: "Bearer tok-actor-a", "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.notEqual(pm1.status, 429);
    const pm2 = await app.request(`/api/v1/entities/${aeAlphaId}/profile-mode`, {
      method: "PATCH",
      headers: { Authorization: "Bearer tok-actor-a", "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(pm2.status, 429);
  });
});
