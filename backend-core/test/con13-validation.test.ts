import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { SalesInvoiceLineInputSchema } from "../src/contracts/domain-schemas.js";
import {
  CreateUomPayloadSchema,
  UpdateSalesInvoiceDraftPayloadSchema,
} from "../src/contracts/o2c-schemas.js";
import {
  PurchaseReturnLineInputSchema,
  SupplierInvoiceLineInputSchema as P2pSupplierInvoiceLineInputSchema,
} from "../src/contracts/p2p-schemas.js";
import { SupplierInvoiceLineInputSchema as V1SupplierInvoiceLineInputSchema } from "../src/contracts/v1-module-schemas.js";
import { CreateBatchPayloadSchema } from "../src/contracts/wave2b-schemas.js";
import { createInMemoryCoreRepository, createInMemoryPersistencePort } from "../src/db/persistence-port.js";
import { createMizanBackendApp } from "../src/http/app.js";
import type { MembershipStore, TokenVerifier } from "../src/security/trusted-context.js";

describe("CON-13 Closure — Zero Silent unit_scale & tax_rate_bps Defaults", () => {
  it("fails closed on omitted unit_scale and tax_rate_bps while accepting explicit 0", () => {
    // 1. CreateUomPayloadSchema
    assert.equal(CreateUomPayloadSchema.safeParse({ code: "PCS", name: "Piece" }).success, false);
    assert.equal(CreateUomPayloadSchema.safeParse({ code: "PCS", name: "Piece", unit_scale: 0 }).success, true);

    // 2. SalesInvoiceLineInputSchema (domain-schemas: forbids client tax_rate_bps, requires XOR tax_rate_id | tax_category)
    const missingSalesUnit = SalesInvoiceLineInputSchema.safeParse({
      description: "Line",
      quantity_scaled: "100",
      unit_price_minor: "500",
      tax_category: "exempt",
    });
    assert.equal(missingSalesUnit.success, false);

    const missingSalesTax = SalesInvoiceLineInputSchema.safeParse({
      description: "Line",
      quantity_scaled: "100",
      unit_scale: 2,
      unit_price_minor: "500",
    });
    assert.equal(missingSalesTax.success, false);

    const spoofedBpsSales = SalesInvoiceLineInputSchema.safeParse({
      description: "Line",
      quantity_scaled: "100",
      unit_scale: 0,
      unit_price_minor: "500",
      tax_rate_bps: 0,
    });
    assert.equal(spoofedBpsSales.success, false);

    const bothTaxSales = SalesInvoiceLineInputSchema.safeParse({
      description: "Line",
      quantity_scaled: "100",
      unit_scale: 0,
      unit_price_minor: "500",
      tax_rate_id: randomUUID(),
      tax_category: "exempt",
    });
    assert.equal(bothTaxSales.success, false);

    const explicitZeroSales = SalesInvoiceLineInputSchema.safeParse({
      description: "Line",
      quantity_scaled: "100",
      unit_scale: 0,
      unit_price_minor: "500",
      tax_category: "exempt",
    });
    assert.equal(explicitZeroSales.success, true);

    // 3. UpdateSalesInvoiceDraftPayloadSchema (A-X11: forbids client tax_rate_bps, requires tax_rate_id or tax_category)
    const missingDraftDefaults = UpdateSalesInvoiceDraftPayloadSchema.safeParse({
      lines: [{ description: "Edit", quantity_scaled: "10", unit_price_minor: "200" }],
    });
    assert.equal(missingDraftDefaults.success, false);
    assert.equal(
      UpdateSalesInvoiceDraftPayloadSchema.safeParse({
        lines: [{ description: "Edit", quantity_scaled: "10", unit_scale: 0, unit_price_minor: "200", tax_rate_bps: 0 }],
      }).success,
      false
    );
    assert.equal(
      UpdateSalesInvoiceDraftPayloadSchema.safeParse({
        lines: [{ description: "Edit", quantity_scaled: "10", unit_scale: 0, unit_price_minor: "200", tax_category: "exempt" }],
      }).success,
      true
    );

    // 4. V1 SupplierInvoiceLineInputSchema
    assert.equal(
      V1SupplierInvoiceLineInputSchema.safeParse({
        description: "Supp",
        quantity_scaled: "10",
        unit_cost_minor: "100",
        tax_rate_bps: 0,
      }).success,
      false
    );
    assert.equal(
      V1SupplierInvoiceLineInputSchema.safeParse({
        description: "Supp",
        quantity_scaled: "10",
        unit_scale: 2,
        unit_cost_minor: "100",
      }).success,
      false
    );
    assert.equal(
      V1SupplierInvoiceLineInputSchema.safeParse({
        description: "Supp",
        quantity_scaled: "10",
        unit_scale: 0,
        unit_cost_minor: "100",
        tax_rate_bps: 0,
      }).success,
      true
    );

    // 5. P2P SupplierInvoiceLineInputSchema (A-X12) & PurchaseReturnLineInputSchema
    assert.equal(
      P2pSupplierInvoiceLineInputSchema.safeParse({
        description: "P2P",
        quantity_scaled: "100",
        unit_cost_minor: "250",
        tax_category: "exempt",
      }).success,
      false
    );
    assert.equal(
      P2pSupplierInvoiceLineInputSchema.safeParse({
        description: "P2P",
        quantity_scaled: "100",
        unit_scale: 0,
        unit_cost_minor: "250",
      }).success,
      false
    );
    assert.equal(
      P2pSupplierInvoiceLineInputSchema.safeParse({
        description: "P2P",
        quantity_scaled: "100",
        unit_scale: 0,
        unit_cost_minor: "250",
        tax_rate_bps: 0,
      }).success,
      false
    );
    assert.equal(
      P2pSupplierInvoiceLineInputSchema.safeParse({
        description: "P2P",
        quantity_scaled: "100",
        unit_scale: 0,
        unit_cost_minor: "250",
        tax_category: "exempt",
      }).success,
      true
    );
    assert.equal(
      PurchaseReturnLineInputSchema.safeParse({
        item_id: randomUUID(),
        warehouse_id: randomUUID(),
        quantity_scaled: "10",
      }).success,
      false
    );
    assert.equal(
      PurchaseReturnLineInputSchema.safeParse({
        item_id: randomUUID(),
        warehouse_id: randomUUID(),
        quantity_scaled: "10",
        unit_scale: 0,
      }).success,
      true
    );

    // 6. CreateBatchPayloadSchema
    assert.equal(
      CreateBatchPayloadSchema.safeParse({
        item_id: randomUUID(),
        warehouse_id: randomUUID(),
        lot_number: "LOT-1",
        quantity_on_hand_scaled: "100",
        received_date: "2026-12-01",
      }).success,
      false
    );
    assert.equal(
      CreateBatchPayloadSchema.safeParse({
        item_id: randomUUID(),
        warehouse_id: randomUUID(),
        lot_number: "LOT-1",
        quantity_on_hand_scaled: "100",
        unit_scale: 0,
        received_date: "2026-12-01",
      }).success,
      true
    );
  });

  it("returns HTTP 422 VALIDATION_FAILED over Hono routes when unit_scale or tax_rate_bps is omitted", async () => {
    const aeId = randomUUID();
    const dummyVerifier: TokenVerifier = {
      async verifyBearerToken() {
        return { firebaseUid: "fb-con13", email: "con13@test.local", signInProvider: "password" };
      },
    };
    const dummyMembership: MembershipStore = {
      async resolveActivePrincipal() {
        return null;
      },
      async resolveLiveMembership() {
        return null;
      },
    };

    const app = createMizanBackendApp({
      tokenVerifier: dummyVerifier,
      membershipStore: dummyMembership,
      persistence: createInMemoryPersistencePort(createInMemoryCoreRepository()),
    });

    const uomRes = await app.request(`/api/v1/entities/${aeId}/uoms`, {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-con13",
        "Content-Type": "application/json",
        "Idempotency-Key": "idem-con13-uom-01",
      },
      body: JSON.stringify({
        command_id: randomUUID(),
        execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
        schema_version: 1,
        payload: { code: "EA", name: "Each" },
      }),
    });
    assert.equal(uomRes.status, 422);
    const uomJson = (await uomRes.json()) as { error: { code: string } };
    assert.equal(uomJson.error.code, "VALIDATION_FAILED");

    const sinvRes = await app.request(`/api/v1/entities/${aeId}/sales-invoices`, {
      method: "POST",
      headers: {
        Authorization: "Bearer tok-con13",
        "Content-Type": "application/json",
        "Idempotency-Key": "idem-con13-sinv-01",
      },
      body: JSON.stringify({
        command_id: randomUUID(),
        execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
        schema_version: 1,
        payload: {
          party_id: randomUUID(),
          fiscal_period_id: randomUUID(),
          issue_date: "2026-12-01",
          due_date: "2026-12-30",
          currency_code: "USD",
          exchange_rate: "1.000000",
          lines: [
            {
              description: "Item missing scale/tax",
              quantity_scaled: "100",
              unit_price_minor: "500",
            },
          ],
        },
      }),
    });
    assert.equal(sinvRes.status, 422);
    const sinvJson = (await sinvRes.json()) as { error: { code: string } };
    assert.equal(sinvJson.error.code, "VALIDATION_FAILED");
  });
});
