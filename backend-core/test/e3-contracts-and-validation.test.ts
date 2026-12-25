import test from "node:test";
import assert from "node:assert/strict";
import {
  CreateBackupJobPayloadSchema,
  CreateInstallmentSchedulePayloadSchema,
  CreatePriceTierPayloadSchema,
  CreatePurchaseOrderPayloadSchema,
  CreateQuotationPayloadSchema,
  CreateQuotationRevisionPayloadSchema,
  CreateSalesDeliveryPayloadSchema,
  CreateRecurringTemplatePayloadSchema,
  CreateSalesOrderPayloadSchema,
  OpenPosSessionPayloadSchema,
  PosCheckoutPayloadSchema,
  RecordInstallmentPaymentPayloadSchema,
  VerifyBackupRestorePayloadSchema,
} from "../src/contracts/e3-schemas.js";

const SAMPLE_UUID = "00000000-0000-4000-8000-000000000001";

test("E3 Contracts: reject float/JS Number money & quantities (ADR-023 zero-float invariant)", () => {
  const qFloat = CreateQuotationPayloadSchema.safeParse({
    party_link_id: SAMPLE_UUID,
    issue_date: "2026-04-01",
    valid_until: "2026-04-30",
    currency_code: "SAR",
    grand_total_minor: 1500,
    lines: [{ item_id: SAMPLE_UUID, warehouse_id: SAMPLE_UUID, qty_scaled: "100", unit_price_minor: "1500", tax_category: "exempt" }],
  });
  assert.equal(qFloat.success, false);

  const qDecimal = CreateQuotationPayloadSchema.safeParse({
    party_link_id: SAMPLE_UUID,
    issue_date: "2026-04-01",
    valid_until: "2026-04-30",
    currency_code: "SAR",
    grand_total_minor: "15.50",
    lines: [{ item_id: SAMPLE_UUID, warehouse_id: SAMPLE_UUID, qty_scaled: "100", unit_price_minor: "1500", tax_category: "exempt" }],
  });
  assert.equal(qDecimal.success, false);

  const posNeg = PosCheckoutPayloadSchema.safeParse({
    pos_session_id: SAMPLE_UUID,
    currency_code: "SAR",
    subtotal_minor: "1000",
    tax_total_minor: "150",
    grand_total_minor: "-1150",
  });
  assert.equal(posNeg.success, false);
});

test("E3 Contracts: reject arbitrary source_table in installment_schedules (no dynamic SQL)", () => {
  const badTable = CreateInstallmentSchedulePayloadSchema.safeParse({
    source_table: "users; DROP TABLE audit_logs;--",
    source_id: SAMPLE_UUID,
    installment_no: 1,
    due_date: "2026-05-01",
    currency_code: "SAR",
    amount_due_minor: "5000",
  });
  assert.equal(badTable.success, false);

  const validTable = CreateInstallmentSchedulePayloadSchema.safeParse({
    source_table: "sales_invoices",
    source_id: SAMPLE_UUID,
    installment_no: 1,
    due_date: "2026-05-01",
    currency_code: "SAR",
    amount_due_minor: "5000",
  });
  assert.equal(validTable.success, true);
});

test("M13 contracts fail closed for recurring journal entries and sales-order installments", () => {
  assert.equal(
    CreateRecurringTemplatePayloadSchema.safeParse({
      template_code: "REC-JE",
      document_kind: "journal_entry",
      cadence: "monthly",
      next_run_date: "2026-05-01",
      currency_code: "SAR",
      amount_minor: "10000",
    }).success,
    false
  );
  assert.equal(
    CreateRecurringTemplatePayloadSchema.safeParse({
      template_code: "REC-SI-OK",
      document_kind: "sales_invoice",
      cadence: "monthly",
      next_run_date: "2026-05-01",
      currency_code: "SAR",
      amount_minor: "10000",
      document_payload: {
        party_id: SAMPLE_UUID,
        fiscal_period_id: SAMPLE_UUID,
        issue_date: "2026-05-01",
        due_date: "2026-05-31",
        currency_code: "SAR",
        exchange_rate: "1.000000",
        lines: [{
          description: "Monthly Hosting",
          quantity_scaled: "1",
          unit_scale: 0,
          unit_price_minor: "10000",
          tax_category: "exempt",
        }],
      },
    }).success,
    true
  );
  assert.equal(
    CreateInstallmentSchedulePayloadSchema.safeParse({
      source_table: "sales_orders",
      source_id: SAMPLE_UUID,
      installment_no: 1,
      due_date: "2026-05-01",
      currency_code: "SAR",
      amount_due_minor: "5000",
    }).success,
    false
  );
});

test("E3 Contracts: accept canonical minor-unit strings for Quotations, SO, PO, POS, Delivery, Price Tiers, Installments", () => {
  const validQuotation = {
    party_link_id: SAMPLE_UUID,
    issue_date: "2026-04-01",
    valid_until: "2026-04-30",
    currency_code: "SAR",
    grand_total_minor: "1000",
    lines: [{
      item_id: SAMPLE_UUID,
      warehouse_id: SAMPLE_UUID,
      qty_scaled: "100",
      unit_price_minor: "1000",
      tax_category: "exempt" as const,
    }],
  };
  assert.equal(CreateQuotationPayloadSchema.safeParse(validQuotation).success, true);
  assert.equal(CreateQuotationRevisionPayloadSchema.safeParse({
    issue_date: "2026-04-02",
    valid_until: "2026-05-01",
    currency_code: "SAR",
    grand_total_minor: "1000",
    lines: validQuotation.lines,
  }).success, true);
  assert.equal(CreateQuotationPayloadSchema.safeParse({
    party_link_id: SAMPLE_UUID,
    issue_date: "2026-04-01",
    valid_until: "2026-04-30",
    currency_code: "SAR",
    grand_total_minor: "1000",
  }).success, false);
  assert.equal(
    CreatePriceTierPayloadSchema.safeParse({
      item_id: SAMPLE_UUID,
      tier_code: "WHOLESALE",
      currency_code: "SAR",
      min_qty_scaled: "1000",
      unit_price_minor: "2500",
    }).success,
    true
  );
  assert.equal(
    CreateSalesOrderPayloadSchema.safeParse({
      party_link_id: SAMPLE_UUID,
      order_date: "2026-04-10",
      currency_code: "SAR",
      lines: [
        {
          item_id: SAMPLE_UUID,
          warehouse_id: SAMPLE_UUID,
          qty_ordered_scaled: "200",
          unit_price_minor: "5750",
          tax_category: "exempt",
        },
      ],
    }).success,
    true
  );
  assert.equal(
    CreateSalesOrderPayloadSchema.safeParse({
      party_link_id: SAMPLE_UUID,
      order_date: "2026-04-10",
      currency_code: "SAR",
      lines: [],
    }).success,
    false
  );
  assert.equal(
    OpenPosSessionPayloadSchema.safeParse({
      cash_account_id: SAMPLE_UUID,
      currency_code: "SAR",
      opening_float_minor: "50000",
    }).success,
    true
  );
  assert.equal(
    CreateSalesDeliveryPayloadSchema.safeParse({
      sales_order_id: SAMPLE_UUID,
      movement_date: "2026-04-11",
      lines: [
        {
          sales_order_line_id: SAMPLE_UUID,
          qty_delivered_scaled: "200",
        },
      ],
    }).success,
    true
  );
  assert.equal(
    CreateSalesDeliveryPayloadSchema.safeParse({
      sales_order_id: SAMPLE_UUID,
      movement_date: "2026-04-11",
      lines: [],
    }).success,
    false
  );
  assert.equal(
    RecordInstallmentPaymentPayloadSchema.safeParse({
      amount_paid_minor: "2500",
      fiscal_period_id: SAMPLE_UUID,
      payment_date: "2026-05-01",
      cash_account_id: SAMPLE_UUID,
    }).success,
    true
  );
  assert.equal(
    RecordInstallmentPaymentPayloadSchema.safeParse({
      amount_paid_minor: "2500",
      fiscal_period_id: SAMPLE_UUID,
      payment_date: "2026-05-01",
    }).success,
    false
  );
  assert.equal(
    RecordInstallmentPaymentPayloadSchema.safeParse({
      amount_paid_minor: "2500",
      fiscal_period_id: SAMPLE_UUID,
      payment_date: "2026-05-01",
      cash_account_id: SAMPLE_UUID,
      bank_account_id: SAMPLE_UUID,
    }).success,
    false
  );
  assert.equal(
    CreatePurchaseOrderPayloadSchema.safeParse({
      party_link_id: SAMPLE_UUID,
      order_date: "2026-04-10",
      currency_code: "SAR",
      grand_total_minor: "20000",
      lines: [
        {
          line_kind: "stock",
          description: "Stock item",
          item_id: SAMPLE_UUID,
          warehouse_id: SAMPLE_UUID,
          uom_id: SAMPLE_UUID,
          qty_ordered_scaled: "200",
          unit_cost_minor: "10000",
        },
        {
          line_kind: "service",
          description: "Installation service",
          uom_id: SAMPLE_UUID,
          qty_ordered_scaled: "1",
          unit_cost_minor: "5000",
          posting_account_id: SAMPLE_UUID,
        },
      ],
    }).success,
    true
  );
  assert.equal(
    CreatePurchaseOrderPayloadSchema.safeParse({
      party_link_id: SAMPLE_UUID,
      order_date: "2026-04-10",
      currency_code: "SAR",
      grand_total_minor: "0",
      lines: [],
    }).success,
    false
  );
  assert.equal(
    PosCheckoutPayloadSchema.safeParse({
      pos_session_id: SAMPLE_UUID,
      currency_code: "SAR",
      subtotal_minor: "1000",
      tax_total_minor: "150",
      grand_total_minor: "1150",
      lines: [],
    }).success,
    false
  );
  assert.equal(
    PosCheckoutPayloadSchema.safeParse({
      pos_session_id: SAMPLE_UUID,
      currency_code: "SAR",
      lines: [
        {
          item_id: SAMPLE_UUID,
          warehouse_id: SAMPLE_UUID,
          qty_scaled: "100",
          unit_price_minor: "10000",
          tax_rate_id: SAMPLE_UUID,
        },
      ],
    }).success,
    true
  );
});

test("E3 Contracts: fail-closed tax classification on SO and POS lines (forbid silent NULL tax)", () => {
  assert.equal(
    CreateSalesOrderPayloadSchema.safeParse({
      party_link_id: SAMPLE_UUID,
      order_date: "2026-04-10",
      currency_code: "SAR",
      lines: [
        {
          item_id: SAMPLE_UUID,
          warehouse_id: SAMPLE_UUID,
          qty_ordered_scaled: "100",
          unit_price_minor: "5000",
        },
      ],
    }).success,
    false
  );

  assert.equal(
    CreateSalesOrderPayloadSchema.safeParse({
      party_link_id: SAMPLE_UUID,
      order_date: "2026-04-10",
      currency_code: "SAR",
      lines: [
        {
          item_id: SAMPLE_UUID,
          warehouse_id: SAMPLE_UUID,
          qty_ordered_scaled: "100",
          unit_price_minor: "5000",
          tax_rate_id: SAMPLE_UUID,
          tax_category: "exempt",
        },
      ],
    }).success,
    false
  );

  assert.equal(
    PosCheckoutPayloadSchema.safeParse({
      pos_session_id: SAMPLE_UUID,
      currency_code: "SAR",
      lines: [
        {
          item_id: SAMPLE_UUID,
          warehouse_id: SAMPLE_UUID,
          qty_scaled: "100",
          unit_price_minor: "5000",
        },
      ],
    }).success,
    false
  );

  assert.equal(
    PosCheckoutPayloadSchema.safeParse({
      pos_session_id: SAMPLE_UUID,
      currency_code: "SAR",
      lines: [
        {
          item_id: SAMPLE_UUID,
          warehouse_id: SAMPLE_UUID,
          qty_scaled: "100",
          unit_price_minor: "5000",
          tax_rate_id: SAMPLE_UUID,
          tax_category: "zero_rated",
        },
      ],
    }).success,
    false
  );

  assert.equal(
    PosCheckoutPayloadSchema.safeParse({
      pos_session_id: SAMPLE_UUID,
      currency_code: "SAR",
      lines: [
        {
          item_id: SAMPLE_UUID,
          warehouse_id: SAMPLE_UUID,
          qty_scaled: "100",
          unit_price_minor: "5000",
          tax_category: "out_of_scope",
        },
      ],
    }).success,
    true
  );
});

test("M56 Contracts: strict backup job and restore verification payloads", () => {
  assert.equal(CreateBackupJobPayloadSchema.safeParse({}).success, true);
  assert.equal(CreateBackupJobPayloadSchema.safeParse({ notes: "Month-end close snapshot" }).success, true);
  assert.equal(CreateBackupJobPayloadSchema.safeParse({ notes: null }).success, true);
  assert.equal(CreateBackupJobPayloadSchema.safeParse({ unexpected_key: "bad" }).success, false);
  assert.equal(CreateBackupJobPayloadSchema.safeParse({ notes: "x".repeat(501) }).success, false);

  assert.equal(VerifyBackupRestorePayloadSchema.safeParse({}).success, true);
  assert.equal(VerifyBackupRestorePayloadSchema.safeParse({ notes: "Dry-run restore audit" }).success, true);
  assert.equal(VerifyBackupRestorePayloadSchema.safeParse({ overwrite_live: true }).success, false);
});
