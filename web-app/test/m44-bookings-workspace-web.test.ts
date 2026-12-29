import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient } from "../src/api/mizanApiClient";
import { BookingsWorkspaceView, BookingUpdateGate } from "../src/components/e4/BookingsWorkspaceView";
import { createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";

const AE_ID = "00000000-0000-4000-8000-000000000201";

test("M44 booking API client uses tenant scope, idempotency and expected versions", async () => {
  const calls: Array<{ url: string; method: string; headers: Headers; body?: string }> = [];
  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    calls.push({ url, method: init?.method ?? "GET", headers: new Headers(init?.headers), body: typeof init?.body === "string" ? init.body : undefined });
    return new Response(JSON.stringify({ ok: true, data: { id: "booking-id", version: 2 } }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const client = new MizanWebApiClient({ baseUrl: "https://api.mizan.test", bearerToken: "token", allowedOrigins: ["https://api.mizan.test"], isOnline: () => true, fetchImpl: mockFetch });
  await client.listBookingResources(AE_ID);
  await client.listBookings(AE_ID);
  await client.createBooking(AE_ID, { booking_resource_id: "resource-id", starts_at_utc: "2026-12-29T10:00Z", ends_at_utc: "2026-12-29T11:00Z" }, "booking-create-1");
  await client.updateBooking(AE_ID, "booking-id", { starts_at_utc: "2026-12-29T11:00Z" }, 1, "booking-update-1");
  await client.transitionBooking(AE_ID, "booking-id", "check-in", 2, undefined, "booking-checkin-1");
  await client.createBookingDraftInvoice(AE_ID, "booking-id", { due_date: "2027-01-05" }, "booking-invoice-1");
  assert.equal(calls.length, 6);
  assert.ok(calls[0]?.url.endsWith("/api/v1/entities/" + AE_ID + "/booking-resources"));
  assert.ok(calls[1]?.url.endsWith("/api/v1/entities/" + AE_ID + "/bookings"));
  assert.equal(calls[2]?.headers.get("Idempotency-Key"), "booking-create-1");
  assert.equal(calls[3]?.headers.get("Idempotency-Key"), "booking-update-1");
  assert.equal(JSON.parse(calls[3]?.body ?? "{}").expected_version, 1);
  assert.ok(calls[5]?.url.includes("/api/v1/bookings/booking-id/draft-invoice?ae_id=" + AE_ID));
});

test("M44 bookings workspace renders bilingual online-only and role-gated resource management", () => {
  const client = new MizanWebApiClient({ baseUrl: "https://api.mizan.test", bearerToken: "token", allowedOrigins: ["https://api.mizan.test"], isOnline: () => true, fetchImpl: async () => new Response(JSON.stringify({ok:true,data:{items:[]}}), {status:200,headers:{"content-type":"application/json"}}) });
  const base = { ...createEmptyTenantContext(), accountingEntityId: AE_ID, currencyCode: "SAR", currencyScale: 2, actorPermissions: ["booking.read", "booking.create"] };
  const render = (locale: "ar" | "en", context = base, online = true) => renderToStaticMarkup(React.createElement(BookingsWorkspaceView, { locale, isOnline: online, tenantContext: context, entityContext: null, apiClient: client, customers: [] }));
  const ar = render("ar");
  assert.ok(ar.includes("حجوزات الموارد"));
  assert.ok(ar.includes('data-testid="m44-create-booking-form"'));
  assert.equal(ar.includes('data-testid="m44-create-resource-form"'), false);
  const manager = { ...base, actorPermissions: ["booking.read", "booking.create", "booking_resource.read", "booking_resource.create", "booking_resource.update", "booking_resource.deactivate"] };
  const en = render("en", manager);
  assert.ok(en.includes('data-testid="m44-create-resource-form"'));
  assert.ok(en.includes("Resource Bookings"));
  const offline = render("en", manager, false);
  assert.ok(offline.includes('data-testid="m44-online-only"'));
});

test("M44 resource writes carry expected_version and edit controls require booking.update", async () => {
  const bodies: string[] = [];
  const mockFetch: typeof fetch = async (_input, init) => {
    bodies.push(typeof init?.body === "string" ? init.body : "");
    return new Response(JSON.stringify({ ok: true, data: {} }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const client = new MizanWebApiClient({ baseUrl: "https://api.mizan.test", bearerToken: "token", allowedOrigins: ["https://api.mizan.test"], isOnline: () => true, fetchImpl: mockFetch });
  await client.updateBookingResource(AE_ID, "resource-id", { name: "Room" }, 3, "resource-update-1");
  await client.deactivateBookingResource(AE_ID, "resource-id", 4, "resource-deactivate-1");
  assert.equal(JSON.parse(bodies[0] ?? "{}").expected_version, 3);
  assert.equal(JSON.parse(bodies[1] ?? "{}").expected_version, 4);
  const control = React.createElement("button", null, "Confirm");
  assert.equal(renderToStaticMarkup(React.createElement(BookingUpdateGate, { allowed: false }, control)), "");
  assert.equal(renderToStaticMarkup(React.createElement(BookingUpdateGate, { allowed: true }, control)), "<button>Confirm</button>");
});
