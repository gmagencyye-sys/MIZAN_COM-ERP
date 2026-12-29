import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  buildMizanOpenApi31Document,
  validateOpenApiContractInvariants,
} from "../src/contracts/openapi-generator.js";
import { createInMemoryCoreRepository, createInMemoryPersistencePort } from "../src/db/persistence-port.js";
import { createMizanBackendApp } from "../src/http/app.js";
import type { MembershipStore, TokenVerifier } from "../src/security/trusted-context.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const openApiDiskPath = resolve(__dirname, "../openapi/mizan-v2.openapi.json");

const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

function normalizePathPattern(rawPath: string): string {
  const withoutBase = rawPath.startsWith("/api/v1") ? rawPath.slice("/api/v1".length) || "/" : rawPath;
  // Normalize both Hono `:paramName` and OpenAPI `{param_name}` to positional `{param}` for exact structural parity
  return withoutBase
    .replace(/:([A-Za-z0-9_]+)/g, "{param}")
    .replace(/\{([A-Za-z0-9_]+)\}/g, "{param}");
}

describe("Phase 2-D P0-D — Automated 1:1 Route / OpenAPI 3.1 Parity Gate", () => {
  const dummyVerifier: TokenVerifier = {
    async verifyBearerToken() {
      throw new Error("not used in route introspection");
    },
  };
  const dummyMembership: MembershipStore = {
    async resolveLiveMembership() {
      return null;
    },
    async resolveActivePrincipal() {
      return null;
    },
  };

  it("matches every live Hono route 1:1 with buildMizanOpenApi31Document() (zero phantom paths, zero undocumented runtime routes)", () => {
    const app = createMizanBackendApp({
      tokenVerifier: dummyVerifier,
      membershipStore: dummyMembership,
      persistence: createInMemoryPersistencePort(createInMemoryCoreRepository()),
    });

    const runtimeRoutes = new Set<string>();
    for (const r of app.routes) {
      const method = r.method.toUpperCase();
      if (!HTTP_METHODS.has(method)) continue;
      if (r.path === "/*" || r.path === "*") continue;
      runtimeRoutes.add(`${method} ${normalizePathPattern(r.path)}`);
    }

    const spec = buildMizanOpenApi31Document();
    validateOpenApiContractInvariants(spec);
    const pathsObj = spec["paths"] as Record<string, Record<string, unknown>>;

    const openApiRoutes = new Set<string>();
    for (const [pathKey, operations] of Object.entries(pathsObj)) {
      for (const opKey of Object.keys(operations)) {
        const method = opKey.toUpperCase();
        if (!HTTP_METHODS.has(method)) continue;
        openApiRoutes.add(`${method} ${normalizePathPattern(pathKey)}`);
      }
    }

    const phantomInOpenApi = [...openApiRoutes].filter((r) => !runtimeRoutes.has(r)).sort();
    const undocumentedInRuntime = [...runtimeRoutes].filter((r) => !openApiRoutes.has(r)).sort();

    assert.deepEqual(
      phantomInOpenApi,
      [],
      `OpenAPI declares phantom route(s) not registered in runtime app.ts: ${phantomInOpenApi.join(", ")}`
    );
    assert.deepEqual(
      undocumentedInRuntime,
      [],
      `Runtime app.ts exposes undocumented route(s) missing from OpenAPI: ${undocumentedInRuntime.join(", ")}`
    );
    assert.ok(runtimeRoutes.size >= 22, `Expected at least 22 verified runtime route operations, got ${runtimeRoutes.size}`);
  });

  it("keeps backend-core/openapi/mizan-v2.openapi.json on disk 100% synchronized and free of deferred phantom routes", () => {
    const generated = buildMizanOpenApi31Document();
    const diskJson = JSON.parse(readFileSync(openApiDiskPath, "utf8")) as Record<string, unknown>;
    assert.deepEqual(diskJson, generated, "Disk OpenAPI artifact is out of sync — run `npm run openapi:generate`.");

    const schemas = (generated["components"] as { schemas: Record<string, unknown> }).schemas;
    const expectedVersionEnvelope = schemas["ExpectedVersionCommandEnvelope"] as {
      allOf: Array<{ $ref?: string; required?: string[]; properties?: Record<string, unknown> }>;
    };
    assert.equal(expectedVersionEnvelope.allOf[0]?.$ref, "#/components/schemas/CommandEnvelope");
    assert.ok(expectedVersionEnvelope.allOf[1]?.required?.includes("expected_version"));
    assert.deepEqual(expectedVersionEnvelope.allOf[1]?.properties?.["expected_version"], { type: "integer", minimum: 1 });
    const generatedPaths = generated["paths"] as Record<string, Record<string, { requestBody?: { content?: { "application/json"?: { schema?: { $ref?: string } } } } }>>;
    assert.equal(
      generatedPaths["/entities/{ae_id}/booking-resources/{resource_id}"]?.["patch"]?.requestBody?.content?.["application/json"]?.schema?.$ref,
      "#/components/schemas/ExpectedVersionCommandEnvelope",
      "PATCH booking resource must require expected_version in OpenAPI."
    );
    assert.equal(
      generatedPaths["/entities/{ae_id}/booking-resources/{resource_id}/deactivate"]?.["post"]?.requestBody?.content?.["application/json"]?.schema?.$ref,
      "#/components/schemas/ExpectedVersionCommandEnvelope",
      "POST booking resource deactivate must require expected_version in OpenAPI."
    );

    const diskPaths = Object.keys((diskJson["paths"] as Record<string, unknown>) ?? {});
    const deferredPhantomPaths = [
      "/entities/{ae_id}/manufacturing-orders",
    ];
    for (const phantom of deferredPhantomPaths) {
      assert.equal(
        diskPaths.includes(phantom),
        false,
        `Deferred unimplemented route '${phantom}' must NOT appear in OpenAPI until runtime handler exists.`
      );
    }
    const hrPayrollImplementedPaths = [
      "/entities/{ae_id}/employees",
      "/entities/{ae_id}/employees/{employee_id}",
      "/entities/{ae_id}/employees/{employee_id}/status",
      "/entities/{ae_id}/payroll-runs",
      "/entities/{ae_id}/payroll-runs/{run_id}",
      "/entities/{ae_id}/payroll-runs/{run_id}/approve",
      "/entities/{ae_id}/payroll-runs/{run_id}/cancel",
      "/entities/{ae_id}/payroll-runs/{run_id}/post",
      "/entities/{ae_id}/payroll-runs/{run_id}/disburse",
    ];
    for (const livePath of hrPayrollImplementedPaths) {
      assert.equal(diskPaths.includes(livePath), true, `Implemented HR/payroll route '${livePath}' must be documented in OpenAPI.`);
    }

    const rentalLeasesImplementedPaths = [
      "/entities/{ae_id}/rental-assets",
      "/entities/{ae_id}/rental-assets/{asset_id}",
      "/entities/{ae_id}/rental-assets/{asset_id}/profitability",
      "/entities/{ae_id}/rental-assets/{asset_id}/status",
      "/entities/{ae_id}/rental-contracts",
      "/entities/{ae_id}/rental-contracts/{contract_id}",
      "/entities/{ae_id}/rental-contracts/{contract_id}/activate",
      "/entities/{ae_id}/rental-contracts/{contract_id}/deposit/collect",
      "/entities/{ae_id}/rental-contracts/{contract_id}/deposit/settle",
      "/entities/{ae_id}/rental-contracts/{contract_id}/close",
      "/entities/{ae_id}/rental-contracts/{contract_id}/terminate",
      "/entities/{ae_id}/rental-contracts/{contract_id}/installments/{installment_id}/accrue",
      "/entities/{ae_id}/rental-contracts/{contract_id}/installments/{installment_id}/collect",
      "/entities/{ae_id}/rental-contracts/{contract_id}/installments/{installment_id}/waive",
    ];
    for (const livePath of rentalLeasesImplementedPaths) {
      assert.equal(diskPaths.includes(livePath), true, `Implemented M39 route '${livePath}' must be documented in OpenAPI.`);
    }

    const m44ImplementedPaths = [
      "/entities/{ae_id}/booking-resources",
      "/entities/{ae_id}/booking-resources/{resource_id}",
      "/entities/{ae_id}/booking-resources/{resource_id}/deactivate",
      "/entities/{ae_id}/bookings",
      "/entities/{ae_id}/bookings/{booking_id}",
      "/bookings/{booking_id}/draft-invoice",
      "/entities/{ae_id}/bookings/{booking_id}/check-in",
      "/entities/{ae_id}/bookings/{booking_id}/check-out",
      "/entities/{ae_id}/bookings/{booking_id}/cancel",
    ];
    for (const livePath of m44ImplementedPaths) {
      assert.equal(diskPaths.includes(livePath), true, `Implemented M44 route '${livePath}' must be documented in OpenAPI.`);
    }
    const m46ImplementedPaths = [
      "/entities/{ae_id}/crm/leads",
      "/entities/{ae_id}/crm/leads/{lead_id}",
      "/entities/{ae_id}/crm/leads/{lead_id}/convert",
      "/entities/{ae_id}/crm/opportunities",
      "/entities/{ae_id}/crm/opportunities/{opportunity_id}",
      "/entities/{ae_id}/crm/opportunities/{opportunity_id}/close",
    ];
    for (const livePath of m46ImplementedPaths) {
      assert.equal(diskPaths.includes(livePath), true, `Implemented M46 route '${livePath}' must be documented in OpenAPI.`);
    }

    const batch2ImplementedPaths = [
      "/entities/{ae_id}/suppliers",
      "/entities/{ae_id}/goods-receipts",
      "/entities/{ae_id}/supplier-invoices",
      "/entities/{ae_id}/purchase-returns",
      "/entities/{ae_id}/supplier-debit-notes",
      "/entities/{ae_id}/payments",
      "/entities/{ae_id}/payables",
      "/entities/{ae_id}/payable-allocations",
      "/entities/{ae_id}/transfers",
      "/entities/{ae_id}/counts",
      "/entities/{ae_id}/adjustments",
      "/entities/{ae_id}/stock",
      "/entities/{ae_id}/valuation",
    ];
    for (const livePath of batch2ImplementedPaths) {
      assert.equal(
        diskPaths.includes(livePath),
        true,
        `Implemented Batch 2 route '${livePath}' must be documented in OpenAPI.`
      );
    }

    const components = (diskJson["components"] as Record<string, unknown>)["schemas"] as Record<string, unknown>;
    const requiredHrPayrollSchemas = [
      "CreateEmployeePayload", "UpdateEmployeePayload", "ChangeEmployeeStatusPayload", "CreatePayrollRunPayload",
      "UpdateDraftPayrollRunPayload", "PayrollTransitionPayload", "DisbursePayrollPayload",
    ];
    for (const schemaName of requiredHrPayrollSchemas) {
      assert.ok(components[schemaName], `Missing HR/payroll OpenAPI component schema '${schemaName}'`);
    }
    const requiredRentalLeasesSchemas = [
      "CreateRentalAssetPayload", "UpdateRentalAssetPayload", "ChangeRentalAssetStatusPayload",
      "CreateRentalLeaseContractPayload", "UpdateDraftRentalContractPayload", "ActivateRentalContractPayload",
      "CollectRentalDepositPayload", "SettleRentalDepositPayload", "CloseRentalContractPayload",
      "TerminateRentalContractPayload", "AccrueRentalInstallmentPayload", "CollectRentalInstallmentPayload",
      "WaiveRentalInstallmentPayload",
    ];
    for (const schemaName of requiredRentalLeasesSchemas) {
      assert.ok(components[schemaName], `Missing M39 rental leases OpenAPI component schema '${schemaName}'`);
    }

    const requiredWave2aSchemas = [
      "SupportedCurrencyCode",
      "OnboardingBootstrapRequest",
      "OnboardingBootstrapResponseEnvelope",
      "MeWorkspacesResponseEnvelope",
      "UpdateProfileModeRequest",
      "UpdateProfileModeResponseEnvelope",
      "CreateInvitationRequest",
      "CreateInvitationResponseEnvelope",
      "ListEntityInvitationsResponseEnvelope",
      "RevokeInvitationResponseEnvelope",
      "AcceptInvitationRequest",
      "AcceptInvitationResponseEnvelope",
      "ListEntityMembersResponseEnvelope",
      "UpdateMemberRequest",
      "UpdateMemberResponseEnvelope",
    ];
    for (const schemaName of requiredWave2aSchemas) {
      assert.ok(components[schemaName], `Missing Wave 2A OpenAPI component schema '${schemaName}'`);
    }

    const paths = diskJson["paths"] as Record<string, Record<string, Record<string, unknown>>>;
    const assertJsonRef = (obj: unknown, expectedRef: string, label: string) => {
      const schema = (obj as { content?: { "application/json"?: { schema?: { $ref?: string } } } })?.content?.[
        "application/json"
      ]?.schema;
      assert.equal(schema?.$ref, expectedRef, `${label} must use component $ref '${expectedRef}'`);
    };

    assertJsonRef(paths["/me/workspaces"]?.["get"]?.["responses"]?.["200"], "#/components/schemas/MeWorkspacesResponseEnvelope", "GET /me/workspaces 200");
    assertJsonRef(paths["/onboarding/bootstrap"]?.["post"]?.["requestBody"], "#/components/schemas/OnboardingBootstrapRequest", "POST /onboarding/bootstrap req");
    assertJsonRef(paths["/onboarding/bootstrap"]?.["post"]?.["responses"]?.["201"], "#/components/schemas/OnboardingBootstrapResponseEnvelope", "POST /onboarding/bootstrap 201");
    assertJsonRef(paths["/entities/{ae_id}/profile-mode"]?.["patch"]?.["requestBody"], "#/components/schemas/UpdateProfileModeRequest", "PATCH /profile-mode req");
    assertJsonRef(paths["/entities/{ae_id}/invitations"]?.["get"]?.["responses"]?.["200"], "#/components/schemas/ListEntityInvitationsResponseEnvelope", "GET /invitations 200");
    assertJsonRef(paths["/entities/{ae_id}/invitations"]?.["post"]?.["requestBody"], "#/components/schemas/CreateInvitationRequest", "POST /invitations req");
    assertJsonRef(paths["/entities/{ae_id}/invitations/{invitation_id}/revoke"]?.["post"]?.["responses"]?.["200"], "#/components/schemas/RevokeInvitationResponseEnvelope", "POST /invitations/revoke 200");
    assertJsonRef(paths["/invitations/accept"]?.["post"]?.["requestBody"], "#/components/schemas/AcceptInvitationRequest", "POST /invitations/accept req");
    assertJsonRef(paths["/entities/{ae_id}/members"]?.["get"]?.["responses"]?.["200"], "#/components/schemas/ListEntityMembersResponseEnvelope", "GET /members 200");
    assertJsonRef(paths["/entities/{ae_id}/members/{membership_id}"]?.["patch"]?.["requestBody"], "#/components/schemas/UpdateMemberRequest", "PATCH /members req");
    assertJsonRef(paths["/entities/{ae_id}/employees"]?.["post"]?.["requestBody"], "#/components/schemas/CreateEmployeeCommand", "POST /employees req");
    assertJsonRef(paths["/entities/{ae_id}/payroll-runs"]?.["post"]?.["requestBody"], "#/components/schemas/CreatePayrollRunCommand", "POST /payroll-runs req");
    assertJsonRef(paths["/entities/{ae_id}/payroll-runs/{run_id}/disburse"]?.["post"]?.["requestBody"], "#/components/schemas/DisbursePayrollCommand", "POST /payroll-runs/disburse req");
    assertJsonRef(paths["/entities/{ae_id}/rental-assets"]?.["post"]?.["requestBody"], "#/components/schemas/CreateRentalAssetCommand", "POST /rental-assets req");
    assertJsonRef(paths["/entities/{ae_id}/rental-contracts"]?.["post"]?.["requestBody"], "#/components/schemas/CreateRentalLeaseContractCommand", "POST /rental-contracts req");
    assertJsonRef(paths["/entities/{ae_id}/rental-contracts/{contract_id}/installments/{installment_id}/collect"]?.["post"]?.["requestBody"], "#/components/schemas/CollectRentalInstallmentCommand", "POST /rental-contracts/installments/collect req");
  });
});
