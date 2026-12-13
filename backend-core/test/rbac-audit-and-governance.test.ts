import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMizanBackendApp } from "../src/http/app.js";
import {
  assertPermission,
  CANONICAL_PERMISSIONS_173,
  hasPermission,
  MEDIA_PROFILE_PERMISSIONS,
  projectSensitiveFields,
  RECOGNIZED_PERMISSION_SET,
  type RoleCode,
} from "../src/security/permissions.js";
import type { MembershipStore, TokenVerifier } from "../src/security/trusted-context.js";

/**
 * MIZAN ERP — Phase B RBAC Audit & CONF-06 Governance Regression Suite
 *
 * Verifies:
 *  1. Canonical 5-role matrix (`owner`, `admin`, `accountant`, `operator`, `viewer`)
 *     enforces Deny-by-Default and least-privilege boundaries.
 *  2. Unknown/spoofed permission keys ALWAYS fail closed (`false` / `403 FORBIDDEN`) for all roles.
 *  3. Sensitive financial fields (`total_cost_minor`, `gross_margin_minor`, `payroll_*`)
 *     are stripped for unauthorized roles (`operator`, `viewer`).
 *  4. CONF-06 (`BLOCKED / OWNER DECISION REQUIRED`): Until the Owner decides the authoritative
 *     resolution for the 184-vs-173 key catalog, the 11 truncated keys (`ai.advisor.read`,
 *     `ai.scanner.extract`, `attachment.*`, `export.backup.*`, `device.*`) MUST fail closed
 *     (never bypass RBAC).
 */

describe("Phase B: RBAC Matrix, Deny-by-Default & CONF-06 Fail-Closed Audit", () => {
  const allRoles: readonly RoleCode[] = ["owner", "admin", "accountant", "operator", "viewer"];

  it("enforces exact 173 canonical catalog length plus 3 OD-2026-12-13-04 media keys without duplicates", () => {
    assert.equal(CANONICAL_PERMISSIONS_173.length, 173);
    assert.equal(new Set(CANONICAL_PERMISSIONS_173).size, 173);
    assert.equal(MEDIA_PROFILE_PERMISSIONS.length, 3);
    assert.equal(RECOGNIZED_PERMISSION_SET.size, 176);
  });

  it("enforces Deny-by-Default for unknown or spoofed permission keys across all 5 roles", () => {
    const unknownKeys = [
      "",
      "*",
      "journal_entry.delete",
      "exchange_rate.update",
      "exchange_rate.delete",
      "workspace.drop_database",
      "admin.super_override",
    ];
    for (const role of allRoles) {
      for (const key of unknownKeys) {
        assert.equal(hasPermission(role, key), false, `Role ${role} must deny unknown key '${key}'`);
        assert.throws(() => assertPermission(role, key), { name: "MizanApiError" });
      }
    }
  });

  it("enforces role privilege separation across core accounting, governance, and media keys", () => {
    // Owner: full canonical 173 + entity.logo.write + fiscal_period.lock
    assert.equal(hasPermission("owner", "fiscal_period.lock"), true);
    assert.equal(hasPermission("owner", "journal_entry.post"), true);
    assert.equal(hasPermission("owner", "journal_entry.reverse"), true);
    assert.equal(hasPermission("owner", "entity.logo.write"), true);

    // Admin: denied fiscal_period.lock, allowed entity.logo.write & journal_entry.post
    assert.equal(hasPermission("admin", "fiscal_period.lock"), false);
    assert.equal(hasPermission("admin", "entity.logo.write"), true);
    assert.equal(hasPermission("admin", "journal_entry.post"), true);

    // Accountant: allowed posting/reversing/margin, denied entity.logo.write & fiscal_period.lock
    assert.equal(hasPermission("accountant", "journal_entry.post"), true);
    assert.equal(hasPermission("accountant", "journal_entry.reverse"), true);
    assert.equal(hasPermission("accountant", "sales_invoice.margin.read"), true);
    assert.equal(hasPermission("accountant", "entity.logo.write"), false);
    assert.equal(hasPermission("accountant", "fiscal_period.lock"), false);

    // Operator: operational draft/create only; denied GL posting/reversal/cost/margin/logo
    assert.equal(hasPermission("operator", "sales_invoice.create"), true);
    assert.equal(hasPermission("operator", "journal_entry.post"), false);
    assert.equal(hasPermission("operator", "journal_entry.reverse"), false);
    assert.equal(hasPermission("operator", "sales_invoice.margin.read"), false);
    assert.equal(hasPermission("operator", "entity.logo.write"), false);

    // Viewer: strictly read-only, denied all mutations, cost/margin, and audit_event.read
    assert.equal(hasPermission("viewer", "sales_invoice.read"), true);
    assert.equal(hasPermission("viewer", "sales_invoice.create"), false);
    assert.equal(hasPermission("viewer", "journal_entry.post"), false);
    assert.equal(hasPermission("viewer", "sales_invoice.margin.read"), false);
    assert.equal(hasPermission("viewer", "item.cost.read"), false);
    assert.equal(hasPermission("viewer", "audit_event.read"), false);
    assert.equal(hasPermission("viewer", "entity.logo.write"), false);
  });

  it("strips sensitive cost, margin, and payroll fields for operator and viewer while keeping them for owner/admin/accountant", () => {
    const sample = {
      id: "inv-1",
      total_minor: "10000",
      total_cost_minor: "6000",
      unit_cost_minor: "3000",
      gross_margin_minor: "4000",
      margin_bps: 4000,
      cost_minor: "6000",
      payroll_gross_minor: "500000",
      payroll_net_minor: "450000",
    };

    for (const privileged of ["owner", "admin", "accountant"] as const) {
      const projected = projectSensitiveFields(privileged, sample);
      assert.equal(projected["total_cost_minor"], "6000");
      assert.equal(projected["gross_margin_minor"], "4000");
    }

    for (const restricted of ["operator", "viewer"] as const) {
      const projected = projectSensitiveFields(restricted, sample);
      assert.equal(projected["total_minor"], "10000");
      assert.equal("total_cost_minor" in projected, false);
      assert.equal("unit_cost_minor" in projected, false);
      assert.equal("gross_margin_minor" in projected, false);
      assert.equal("margin_bps" in projected, false);
      assert.equal("cost_minor" in projected, false);
      assert.equal("payroll_gross_minor" in projected, false);
      assert.equal("payroll_net_minor" in projected, false);
    }
  });

  it("CONF-06 BLOCKED audit: verifies truncated keys fail closed (403 FORBIDDEN) on HTTP AI endpoints and never bypass auth", async () => {
    const truncatedBySlice = [
      "export.backup.export",
      "export.backup.restore",
      "attachment.read",
      "attachment.upload",
      "attachment.delete",
      "ai.advisor.read",
      "ai.scanner.extract",
      "device.read",
      "device.register",
      "device.suspend",
      "device.revoke",
    ];
    for (const key of truncatedBySlice) {
      assert.equal(CANONICAL_PERMISSIONS_173.includes(key), false);
      assert.equal(hasPermission("owner", key), false, `CONF-06 fail-closed check failed for ${key}`);
    }

    const tokenVerifier: TokenVerifier = {
      async verifyBearerToken() {
        return {
          firebaseUid: "uid-owner",
          email: "owner@mizan.example",
          signInProvider: "google.com",
          revoked: false,
        };
      },
    };
    const membershipStore: MembershipStore = {
      async resolveActivePrincipal() {
        return {
          principalId: "00000000-0000-4000-8000-000000000001",
          username: "owner1",
          displayName: "Owner",
          isActive: true,
        };
      },
      async resolveLiveMembership() {
        return {
          principalId: "00000000-0000-4000-8000-000000000001",
          username: "owner1",
          displayName: "Owner",
          workspaceId: "00000000-0000-4000-8000-000000000010",
          accountingEntityId: "00000000-0000-4000-8000-000000000100",
          roleCode: "owner",
          isActive: true,
          entitySnapshot: {
            accounting_entity_id: "00000000-0000-4000-8000-000000000100",
            legal_entity_id: null,
            site_id: null,
            legal_name: "Alpha Trading",
            display_name: "Alpha Trading",
            logo_media_asset_id: null,
            tax_registration_number: null,
          },
        };
      },
    };

    const app = createMizanBackendApp({ tokenVerifier, membershipStore });

    const advisorRes = await app.fetch(
      new Request("http://localhost/api/v1/entities/00000000-0000-4000-8000-000000000100/ai/financial-advisor", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ question: "Summarize cash position" }),
      })
    );
    assert.equal(advisorRes.status, 403);

    const scannerRes = await app.fetch(
      new Request("http://localhost/api/v1/entities/00000000-0000-4000-8000-000000000100/ai/invoice-draft-extract", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ document_text: "Invoice #101 Total 500 SAR" }),
      })
    );
    assert.equal(scannerRes.status, 403);
  });
});
