import test from "node:test";
import assert from "node:assert/strict";
import {
  OnboardingBootstrapPayloadSchema,
  EntityProfileModeSchema,
} from "../src/contracts/onboarding-schemas.js";
import { createInMemoryOnboardingPersistencePort } from "../src/db/onboarding-port.js";
import { createMizanBackendApp, createInMemoryCoreRepository } from "../src/http/app.js";
import { createInMemoryPersistencePort } from "../src/db/persistence-port.js";
import type { TokenVerifier } from "../src/security/trusted-context.js";
import { MizanApiError } from "../src/contracts/error-catalog.js";

test("OnboardingBootstrapPayloadSchema: accepts canonical ADR-023 payloads", () => {
  const validMinimal = {
    entity_name: "Al-Mizan Trading",
    entity_profile_mode: "SMALL_BUSINESS",
    base_currency_code: "SAR",
  };
  const parsed = OnboardingBootstrapPayloadSchema.safeParse(validMinimal);
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.entity_name, "Al-Mizan Trading");
    assert.equal(parsed.data.entity_profile_mode, "SMALL_BUSINESS");
    assert.equal(parsed.data.base_currency_code, "SAR");
    assert.equal(parsed.data.entity_timezone, "UTC");
  }

  const validModes = ["PERSONAL", "SMALL_BUSINESS", "ENTERPRISE"] as const;
  for (const m of validModes) {
    const res = EntityProfileModeSchema.safeParse(m);
    assert.equal(res.success, true);
  }

  const validFull = {
    workspace_name: "Mizan Holding HQ",
    entity_name: "Mizan Commercial Corp",
    entity_profile_mode: "ENTERPRISE",
    base_currency_code: "USD",
    entity_timezone: "Asia/Riyadh",
    legal_name: "Mizan Commercial Corporation LLC",
    tax_number: "300000000000003",
    country_code: "SA",
    fiscal_year_code: "FY-2026",
    fiscal_period_start_date: "2026-01-01",
    fiscal_period_end_date: "2026-12-31",
    display_name: "Founder Admin",
  };
  const parsedFull = OnboardingBootstrapPayloadSchema.safeParse(validFull);
  assert.equal(parsedFull.success, true);
});

test("OnboardingBootstrapPayloadSchema: strictly rejects legacy UI payload with HTTP 422 field errors", () => {
  // Exact payload that failed on staging
  const legacyStagingPayload = {
    mode: "DISTRIBUTED_RETAIL_ENTERPRISE",
    entity_legal_name: "Mizan Trading Co. LLC",
    trade_name: "Mizan Retail",
    base_currency: "SAR",
    initial_fiscal_year_start: "2026-01-01",
    operating_branches: [{ code: "HQ", name: "Main Branch" }],
  };

  const parsed = OnboardingBootstrapPayloadSchema.safeParse(legacyStagingPayload);
  assert.equal(parsed.success, false);
  if (!parsed.success) {
    const issueCodes = parsed.error.issues.map((i) => i.code);
    // Strict object flags unrecognized keys
    assert.ok(issueCodes.includes("unrecognized_keys"));
    // Missing required canonical fields
    const missingPaths = parsed.error.issues.map((i) => i.path.join("."));
    assert.ok(missingPaths.includes("entity_name"));
    assert.ok(missingPaths.includes("entity_profile_mode"));
    assert.ok(missingPaths.includes("base_currency_code"));
  }
});

test("OnboardingBootstrapPayloadSchema: rejects non-canonical profile modes", () => {
  const invalidModes = [
    "FREELANCER_MICRO",
    "DISTRIBUTED_RETAIL_ENTERPRISE",
    "HOLDING_CONGLOMERATE",
    "ENTERPRISE_V2",
    "personal",
  ];
  for (const badMode of invalidModes) {
    const res = OnboardingBootstrapPayloadSchema.safeParse({
      entity_name: "Test Entity",
      entity_profile_mode: badMode,
      base_currency_code: "SAR",
    });
    assert.equal(res.success, false, `Expected ${badMode} to be rejected`);
  }
});

test("OnboardingBootstrapPayloadSchema: rejects invalid currency codes and short names", () => {
  const badCurrency = OnboardingBootstrapPayloadSchema.safeParse({
    entity_name: "Test Entity",
    entity_profile_mode: "PERSONAL",
    base_currency_code: "US", // Needs 3 uppercase chars
  });
  assert.equal(badCurrency.success, false);

  const shortName = OnboardingBootstrapPayloadSchema.safeParse({
    entity_name: "A", // min 2
    entity_profile_mode: "PERSONAL",
    base_currency_code: "SAR",
  });
  assert.equal(shortName.success, false);
});

test("Onboarding HTTP routes: authentication, idempotency and schema validation checks", async () => {
  const tokenVerifier: TokenVerifier = {
    async verifyBearerToken(token: string) {
      if (token === "valid-token") {
        return {
          firebaseUid: "user-123",
          email: "founder@mizan.test",
          emailVerified: true,
          signInProvider: "password",
        };
      }
      throw new MizanApiError("UNAUTHENTICATED", "Invalid or expired token");
    },
  };
  const onboardingPort = createInMemoryOnboardingPersistencePort();
  const repo = createInMemoryCoreRepository();
  const persistence = {
    ...createInMemoryPersistencePort(repo),
    onboarding: onboardingPort,
  };

  const app = createMizanBackendApp({
    tokenVerifier,
    membershipStore: {
      async resolveLiveMembership() {
        return null;
      },
    },
    persistence,
    clock: { nowUtcIso: () => "2026-03-01T12:00:00.000Z" },
    allowedOrigins: ["https://mizan.example.com"],
  });

  // 1. Unauthenticated -> 401
  const resNoAuth = await app.request("/api/v1/onboarding/bootstrap", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": "idemp-01",
    },
    body: JSON.stringify({
      entity_name: "Test Entity",
      entity_profile_mode: "SMALL_BUSINESS",
      base_currency_code: "SAR",
    }),
  });
  assert.equal(resNoAuth.status, 401);

  // 2. Missing Idempotency-Key -> 400
  const resNoIdemp = await app.request("/api/v1/onboarding/bootstrap", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer valid-token",
    },
    body: JSON.stringify({
      entity_name: "Test Entity",
      entity_profile_mode: "SMALL_BUSINESS",
      base_currency_code: "SAR",
    }),
  });
  assert.equal(resNoIdemp.status, 422);

  // 3. Legacy UI payload -> 422 VALIDATION_FAILED
  const resLegacy = await app.request("/api/v1/onboarding/bootstrap", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer valid-token",
      "Idempotency-Key": "idemp-02",
    },
    body: JSON.stringify({
      mode: "DISTRIBUTED_RETAIL_ENTERPRISE",
      entity_legal_name: "Mizan Trading Co. LLC",
      base_currency: "SAR",
    }),
  });
  assert.equal(resLegacy.status, 422);
  const legacyBody = (await resLegacy.json()) as any;
  assert.equal(legacyBody.ok, false);
  assert.equal(legacyBody.error.code, "VALIDATION_FAILED");
  assert.ok(legacyBody.error.message.includes("onboarding bootstrap"));

  // 4. Invalid / expired Firebase Bearer token -> 401 and zero persistence calls
  let bootstrapCalls = 0;
  const auditedPersistence = {
    ...persistence,
    onboarding: {
      ...onboardingPort,
      async bootstrapWorkspaceOrEntity(params: Parameters<typeof onboardingPort.bootstrapWorkspaceOrEntity>[0]) {
        bootstrapCalls += 1;
        return onboardingPort.bootstrapWorkspaceOrEntity(params);
      },
    },
  };
  const auditedApp = createMizanBackendApp({
    tokenVerifier,
    membershipStore: {
      async resolveLiveMembership() {
        return null;
      },
    },
    persistence: auditedPersistence,
    clock: { nowUtcIso: () => "2026-03-01T12:00:00.000Z" },
    allowedOrigins: ["https://mizan.example.com"],
  });

  const resInvalidToken = await auditedApp.request("/api/v1/onboarding/bootstrap", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer invalid-or-expired-token",
      "Idempotency-Key": "idemp-invalid-token-01",
    },
    body: JSON.stringify({
      entity_name: "Blocked Token Entity",
      entity_profile_mode: "SMALL_BUSINESS",
      base_currency_code: "EUR",
    }),
  });
  assert.equal(resInvalidToken.status, 401);
  const invalidTokenBody = (await resInvalidToken.json()) as {
    ok: boolean;
    error?: { code?: string };
  };
  assert.equal(invalidTokenBody.ok, false);
  assert.equal(invalidTokenBody.error?.code, "UNAUTHENTICATED");
  assert.equal(bootstrapCalls, 0, "Invalid token must never reach onboarding persistence");

  // 5. Valid canonical payload -> 201
  const resValid = await app.request("/api/v1/onboarding/bootstrap", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer valid-token",
      "Idempotency-Key": "idemp-03",
    },
    body: JSON.stringify({
      entity_name: "Mizan Enterprise HQ",
      entity_profile_mode: "ENTERPRISE",
      base_currency_code: "SAR",
      workspace_name: "Mizan Group",
    }),
  });
  assert.equal(resValid.status, 201);
});

