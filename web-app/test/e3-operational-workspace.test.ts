import test from "node:test";
import assert from "node:assert/strict";
import { MizanWebApiClient } from "../src/api/mizanApiClient";

const AE = "10000000-0000-4000-8000-000000000001";
const JOB = "20000000-0000-4000-8000-000000000001";
const SCHEDULE = "30000000-0000-4000-8000-000000000001";

test("E3 API client routes M07/M08/M09/M11/M14/M56 to tenant-scoped v1 REST", async () => {
  const calls: Array<{ path: string; method: string; payload?: unknown }> = [];
  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizan.test", bearerToken: "test-token",
    allowedOrigins: ["https://api.mizan.test"], isOnline: () => true,
    fetchImpl: async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const body = typeof init?.body === "string" ? JSON.parse(init.body) as { payload?: unknown } : undefined;
      calls.push({ path: url.pathname + url.search, method: init?.method ?? "GET", payload: body?.payload });
      return new Response(JSON.stringify({ ok: true, data: { items: [], id: JOB }, resource_id: JOB }), {
        status: (init?.method ?? "GET") === "POST" ? 201 : 200,
        headers: { "content-type": "application/json" },
      });
    },
  });
  await client.listQuotations(AE);
  await client.listSalesOrders(AE);
  await client.listPosSessions(AE);
  await client.listPosOrders(AE, JOB);
  await client.createSalesDelivery(AE, { sales_order_id: JOB, movement_date: "2026-12-25", lines: [] });
  await client.listPurchaseOrders(AE);
  await client.listBackupJobs(AE);
  await client.getBackupJob(AE, JOB);
  assert.deepEqual(calls.map((x) => x.path), [
    `/api/v1/entities/${AE}/quotations`,
    `/api/v1/entities/${AE}/sales-orders`,
    `/api/v1/entities/${AE}/pos/sessions`,
    `/api/v1/entities/${AE}/pos/orders?pos_session_id=${JOB}`,
    `/api/v1/entities/${AE}/sales-deliveries`,
    `/api/v1/entities/${AE}/purchase-orders`,
    `/api/v1/entities/${AE}/backup-jobs`,
    `/api/v1/entities/${AE}/backup-jobs/${JOB}`,
  ]);
});

test("M13 API client sends canonical document_payload, run-due, and full M28 payment contract", async () => {
  const calls: Array<{ path: string; payload?: Record<string, unknown> }> = [];
  const client = new MizanWebApiClient({
    baseUrl: "https://api.mizan.test", bearerToken: "test-token",
    allowedOrigins: ["https://api.mizan.test"], isOnline: () => true,
    fetchImpl: async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const body = typeof init?.body === "string" ? JSON.parse(init.body) as { payload?: Record<string, unknown> } : undefined;
      calls.push({ path: url.pathname, payload: body?.payload });
      return new Response(JSON.stringify({ ok: true, data: { id: SCHEDULE } }), {
        status: 201, headers: { "content-type": "application/json" },
      });
    },
  });
  const documentPayload = { party_id: JOB, currency_code: "SAR", lines: [] };
  await client.createRecurringTemplate(AE, {
    template_code: "MONTHLY-01", document_kind: "sales_invoice", cadence: "monthly",
    next_run_date: "2027-01-01", currency_code: "SAR", amount_minor: "1000",
    document_payload: documentPayload,
  });
  await client.runDueRecurringTemplates(AE, { as_of_date: "2027-01-01", limit: 10 });
  const payment = {
    amount_paid_minor: "500", fiscal_period_id: JOB, payment_date: "2027-01-02",
    exchange_rate: "1.000000", cash_account_id: SCHEDULE, payment_method: "cash" as const,
  };
  await client.recordInstallmentPayment(AE, SCHEDULE, payment);
  assert.deepEqual(calls[0]?.payload, {
    template_code: "MONTHLY-01", document_kind: "sales_invoice", cadence: "monthly",
    next_run_date: "2027-01-01", currency_code: "SAR", amount_minor: "1000",
    document_payload: documentPayload,
  });
  assert.equal(calls[1]?.path, `/api/v1/entities/${AE}/recurring-templates/run-due`);
  assert.deepEqual(calls[1]?.payload, { as_of_date: "2027-01-01", limit: 10 });
  assert.equal(calls[2]?.path, `/api/v1/entities/${AE}/installment-schedules/${SCHEDULE}/pay`);
  assert.deepEqual(calls[2]?.payload, payment);
});
