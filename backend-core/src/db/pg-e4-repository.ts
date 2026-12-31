import { createHash, randomUUID } from "node:crypto";
import { assertInt64Range, computeTaxMinor, MoneyOverflowError, safeAdd } from "../accounting/money-engine.js";
import { calculateBookingBillableSlots } from "../contracts/m44-bookings-schemas.js";

import {
  computeBudgetVarianceMetrics,
  getAccountActualSign,
  type BudgetTransitionPayload,
  type CostCenterStatusActionPayload,
  type CreateBudgetPayload,
  type CreateCostCenterPayload,
  type CreateDimensionPayload,
  type UpdateBudgetPayload,
  type UpdateCostCenterPayload,
  type UpdateDimensionPayload,
} from "../contracts/e4-m35-m36-schemas.js";
import { assertIdempotencyHashMatches, REQUEST_HASH_VERSION } from "../contracts/canonical-hash.js";
import { MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";
import type { MizanE4PersistencePort } from "./e4-port.js";
import type { TrustedRequestContext } from "../security/trusted-context.js";
import type { SqlExecutor } from "./pg-migrator.js";
import { withTenantAppTransaction, type PgSessionRunner } from "./pg-repository.js";
import {
  assertIdempotencyActorMatches,
  extractActorPrincipalIdFromBody,
  type StoredIdempotencyRecord,
  type CreateSalesInvoicePayload,
  type CommandExecutionResult,
} from "./persistence-port.js";

/**
 * MIZAN ERP — PostgreSQL Repository for Wave E4 Slice 1:
 *  - M35: Analytical Dimensions & Cost Centers (concurrency-safe cycle detection + postings summary)
 *  - M36: Budgets & Variance Control (BigInt + divideRoundHalfAwayFromZero + immutable approval/lock)
 */

function digestJson(body: Record<string, unknown>): string {
  return createHash("sha256").update(JSON.stringify(body), "utf8").digest("hex");
}

function normalizeIsoTs(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  const d = new Date(String(val));
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

async function lookupE4Idem(
  tx: SqlExecutor,
  aeId: string,
  idempotencyKey: string
): Promise<StoredIdempotencyRecord | null> {
  await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))`, [aeId, idempotencyKey]);
  const res = await tx.query<{
    idempotency_key: string;
    request_hash: string;
    request_hash_version: number;
    resource_id: string | null;
    actor_principal_id: string | null;
    response_body: Record<string, unknown>;
  }>(
    `SELECT idempotency_key, request_hash, request_hash_version, resource_id, actor_principal_id, response_body
     FROM public.idempotency_records
     WHERE accounting_entity_id = $1 AND idempotency_key = $2
     LIMIT 1`,
    [aeId, idempotencyKey]
  );
  const r = res.rows[0];
  if (!r) return null;
  return {
    accountingEntityId: aeId,
    key: r.idempotency_key,
    requestHash: r.request_hash,
    requestHashVersion: r.request_hash_version,
    resourceId: r.resource_id ?? "",
    actorPrincipalId: r.actor_principal_id,
    responseBody: r.response_body,
  };
}

async function saveE4Idem(
  tx: SqlExecutor,
  params: {
    readonly aeId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly resourceId: string;
    readonly actorUserId: string;
    readonly responseBody: Record<string, unknown>;
  }
): Promise<void> {
  await tx.query(
    `INSERT INTO public.idempotency_records (
       accounting_entity_id, idempotency_key, request_hash, request_hash_version,
       state, resource_id, actor_principal_id, response_digest, response_body
     ) VALUES ($1,$2,$3,$4,'committed',$5,$6,$7,$8::jsonb)`,
    [
      params.aeId,
      params.idempotencyKey,
      params.requestHash,
      REQUEST_HASH_VERSION,
      params.resourceId,
      params.actorUserId,
      digestJson(params.responseBody),
      JSON.stringify(params.responseBody),
    ]
  );
}

async function appendE4Audit(
  tx: SqlExecutor,
  params: {
    readonly aeId: string;
    readonly siteId: string | null;
    readonly actorUserId: string;
    readonly actorName: string;
    readonly actorRole: string;
    readonly action: string;
    readonly entityTable: string;
    readonly entityId: string;
    readonly documentNumber: string;
    readonly summary: string;
    readonly requestId: string;
  }
): Promise<void> {
  await tx.query(
    `SELECT public.fn_append_audit_log($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      params.aeId,
      params.siteId,
      params.actorUserId,
      params.actorName,
      params.actorRole,
      params.action,
      params.entityTable,
      params.entityId,
      params.documentNumber,
      params.summary,
      params.requestId,
    ]
  );
}

import { mapSitePgError } from "./pg-site-error.js";

function mapE4PgError(err: unknown): never {
  if (err instanceof MizanApiError) throw err;
  const siteErr = mapSitePgError(err);
  if (siteErr) throw siteErr;
  const pgErr = err as { code?: string; message?: string; constraint?: string };
  const msg = pgErr?.message ?? "PostgreSQL operation failed.";
  const code = pgErr?.code ?? "";
  if (err instanceof MoneyOverflowError || code === "22003") {
    throw new MizanApiError("VALIDATION_FAILED", "Booking monetary amount exceeds the signed 64-bit BIGINT range.", { sqlstate: code || "22003" });
  }
  if (code === "23P01") throw new MizanApiError("CONFLICT", "The selected booking resource is already reserved for part of this time range.", { conflict_reason: "BOOKING_SLOT_UNAVAILABLE", sqlstate: code });
  if (code === "23514") throw new MizanApiError("VALIDATION_FAILED", "Booking database invariant was violated.", { sqlstate: code });
  if (code === "55000") throw new MizanApiError("CONFLICT", msg, { conflict_reason: "IMMUTABLE_RECORD", sqlstate: code });
  if (code === "23503") throw new MizanApiError("VALIDATION_FAILED", "A referenced booking party, currency, or tax rate is not valid for this entity.", { sqlstate: code });
  if (code === "23505") {
    throw new MizanApiError("CONFLICT", "Record with the same unique code/key already exists.", {
      conflict_reason: "UNIQUE_VIOLATION",
      sqlstate: code,
    });
  }
  if (
    msg.includes("BUDGET_IMMUTABLE") ||
    msg.includes("BUDGET_LOCKED_IMMUTABLE") ||
    msg.includes("BUDGET_APPROVED_IMMUTABLE") ||
    msg.includes("BUDGET_LINES_FROZEN_AFTER_APPROVAL")
  ) {
    throw new MizanApiError("CONFLICT", msg, { conflict_reason: "BUDGET_IMMUTABLE_AFTER_APPROVAL", sqlstate: code });
  }
  if (code === "42501") {
    throw new MizanApiError("FORBIDDEN", msg, { sqlstate: code });
  }
  throw err;
}

export function createPgE4PersistencePort(runner: PgSessionRunner, insertDraftSalesInvoiceInTx?: (tx: SqlExecutor, params: { readonly ctx: TrustedRequestContext; readonly commandId: string; readonly executionMode: string; readonly idempotencyKey: string; readonly requestHash: string; readonly payload: CreateSalesInvoicePayload; readonly nowUtcIso: string; readonly meta: ResponseMeta; readonly taxSnapshotOverride?: { readonly taxRateId: string | null; readonly taxCategory: string; readonly rateBps: number } }) => Promise<CommandExecutionResult>): MizanE4PersistencePort {
  async function loadBookingResourceSnapshot(tx: SqlExecutor, aeId: string, resourceId: string) {
    const res = await tx.query<Record<string, unknown>>(
      `SELECT r.id, r.resource_code, r.name, r.currency_code, r.slot_rate_minor::text AS slot_rate_minor,
              r.slot_minutes, r.tax_rate_id, r.tax_category, r.is_active,
              tr.rate_bps, tr.tax_category AS tax_rate_category, tr.is_active AS tax_rate_active
       FROM public.booking_resources r
       LEFT JOIN public.tax_rates tr ON tr.accounting_entity_id=r.accounting_entity_id AND tr.id=r.tax_rate_id
       WHERE r.accounting_entity_id=$1 AND r.id=$2 FOR UPDATE OF r`,
      [aeId, resourceId]
    );
    const row = res.rows[0];
    if (!row) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Booking resource not found in this accounting entity.");
    if (row["is_active"] !== true) throw new MizanApiError("CONFLICT", "Inactive booking resources cannot be booked.", { conflict_reason: "BOOKING_RESOURCE_INACTIVE" });
    const taxRateId = row["tax_rate_id"] as string | null;
    const taxCategory = row["tax_category"] as string | null;
    let taxRateBps = 0;
    let taxCategorySnapshot = taxCategory;
    if (taxRateId) {
      if (row["tax_rate_active"] !== true) throw new MizanApiError("CONFLICT", "Booking resource tax rate is missing or inactive.", { conflict_reason: "BOOKING_TAX_POLICY_INVALID" });
      if (typeof row["tax_rate_category"] !== "string") {
        throw new MizanApiError("CONFLICT", "Configured tax rate must have an explicit tax_category before it can be booked.", { conflict_reason: "BOOKING_TAX_CATEGORY_REQUIRED" });
      }
      taxRateBps = Number(row["rate_bps"]);
      taxCategorySnapshot = row["tax_rate_category"];
    }
    return {
      taxRateId, taxCategorySnapshot, taxRateBps,
      slotRateMinor: BigInt(String(row["slot_rate_minor"])),
      slotMinutes: BigInt(Number(row["slot_minutes"])),
      currencyCode: String(row["currency_code"]),
    };
  }

  function calculateBookingSnapshot(resource: Awaited<ReturnType<typeof loadBookingResourceSnapshot>>, startsAt: string, endsAt: string) {
    const durationMs = Date.parse(endsAt) - Date.parse(startsAt);
    if (!Number.isSafeInteger(durationMs) || durationMs <= 0 || durationMs % 60_000 !== 0) {
      throw new MizanApiError("VALIDATION_FAILED", "Booking times must define a positive whole-minute duration.");
    }
    const durationMinutes = BigInt(durationMs / 60_000);
    const billableSlots = calculateBookingBillableSlots(durationMinutes, resource.slotMinutes);
    const subtotalMinor = assertInt64Range(resource.slotRateMinor * billableSlots);
    const taxAmountMinor = computeTaxMinor(subtotalMinor, resource.taxRateBps);
    const totalMinor = safeAdd(subtotalMinor, taxAmountMinor);
    return {
      priceRateMinor: resource.slotRateMinor.toString(), priceCurrencyCode: resource.currencyCode,
      priceSlotMinutes: Number(resource.slotMinutes), billableSlots: billableSlots.toString(),
      subtotalMinor: subtotalMinor.toString(), taxRateIdSnapshot: resource.taxRateId,
      taxCategorySnapshot: resource.taxCategorySnapshot, taxRateBpsSnapshot: resource.taxRateBps,
      taxAmountMinor: taxAmountMinor.toString(), totalMinor: totalMinor.toString(),
    };
  }


  return {
    async createBookingDraftInvoice({ctx,bookingId,commandId,idempotencyKey,requestHash,payload,nowUtcIso,meta}) {
      const aeId=ctx.entity.accounting_entity_id;
      if(!insertDraftSalesInvoiceInTx)throw new MizanApiError("DEPENDENCY_UNAVAILABLE","Shared in-transaction O2C invoice helper is not configured.");
      try{return await withTenantAppTransaction(runner,aeId,async(tx)=>{
        const existing=await lookupE4Idem(tx,aeId,idempotencyKey);
        if(existing){assertIdempotencyActorMatches(existing.actorPrincipalId??extractActorPrincipalIdFromBody(existing.responseBody),ctx.actor.user_id);assertIdempotencyHashMatches({storedHash:existing.requestHash,incomingHash:requestHash,requestHashVersion:existing.requestHashVersion});return {statusCode:200,body:existing.responseBody};}
        const locked=await tx.query<Record<string,unknown>>(
          `SELECT id,booking_resource_id,party_link_id,starts_at_utc,ends_at_utc,status,version,
                  price_rate_minor::text AS price_rate_minor,price_currency_code,price_slot_minutes,
                  billable_slots::text AS billable_slots,subtotal_minor::text AS subtotal_minor,
                  tax_rate_id_snapshot,tax_category_snapshot,tax_rate_bps_snapshot,
                  tax_amount_minor::text AS tax_amount_minor,total_minor::text AS total_minor,sales_invoice_id
           FROM public.bookings WHERE accounting_entity_id=$1 AND id=$2 FOR UPDATE`,[aeId,bookingId]);
        const booking=locked.rows[0];
        if(!booking)throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","Booking not found.");
        if(booking["status"]!=="completed")throw new MizanApiError("CONFLICT","A draft invoice can only be created for a completed booking.",{conflict_reason:"BOOKING_NOT_COMPLETED"});
        if(booking["sales_invoice_id"]!==null)throw new MizanApiError("CONFLICT","A draft invoice has already been linked to this booking.",{conflict_reason:"BOOKING_INVOICE_ALREADY_CREATED"});
        if(!booking["party_link_id"])throw new MizanApiError("CONFLICT","Booking has no customer party link.",{conflict_reason:"BOOKING_CUSTOMER_REQUIRED"});
        if(booking["price_rate_minor"]===null||booking["price_currency_code"]===null||booking["billable_slots"]===null||booking["tax_rate_bps_snapshot"]===null||booking["tax_category_snapshot"]===null)throw new MizanApiError("CONFLICT","Booking is missing a complete immutable price/tax snapshot.",{conflict_reason:"BOOKING_SNAPSHOT_MISSING"});
        const issueDate=nowUtcIso.slice(0,10);
        if(payload.due_date<issueDate)throw new MizanApiError("VALIDATION_FAILED","due_date cannot precede issue_date.",{field_errors:[{path:"payload.due_date",code:"DATE_ORDER",message:"due_date must be >= issue_date."}]});
        const period=await tx.query<{id:string}>(`SELECT id FROM public.fiscal_periods WHERE accounting_entity_id=$1 AND status='open' AND start_date<=$2::date AND end_date>=$2::date ORDER BY start_date DESC LIMIT 1`,[aeId,issueDate]);
        if(!period.rows[0])throw new MizanApiError("CONFLICT","No open fiscal period covers the invoice issue date.",{conflict_reason:"BOOKING_INVOICE_OPEN_PERIOD_REQUIRED"});
        const currency=String(booking["price_currency_code"]);
        const currencies=await tx.query<{code:string;minor_unit_scale:number;is_base:boolean}>(`SELECT code,minor_unit_scale,is_base FROM public.currencies WHERE accounting_entity_id=$1`,[aeId]);
        const base=currencies.rows.filter(x=>x.is_base);
        if(base.length!==1)throw new MizanApiError("CONFLICT","Accounting entity must have exactly one base currency.",{conflict_reason:"BASE_CURRENCY_NOT_CONFIGURED"});
        const txn=currencies.rows.find(x=>x.code===currency);
        if(!txn)throw new MizanApiError("CONFLICT","Booking currency is not configured for this entity.",{conflict_reason:"BOOKING_INVOICE_CURRENCY_MISSING"});
        let exchangeRate="1.000000";
        if(!txn.is_base){
          const fx=await tx.query<{rate:string}>(`SELECT rate::text AS rate FROM public.exchange_rates WHERE accounting_entity_id=$1 AND from_currency=$2 AND to_currency=$3 AND effective_date<=$4::date ORDER BY effective_date DESC,revision DESC LIMIT 1`,[aeId,currency,base[0]!.code,issueDate]);
          if(!fx.rows[0])throw new MizanApiError("CONFLICT","No exchange rate is available for the booking currency and invoice issue date.",{conflict_reason:"BOOKING_INVOICE_FX_REQUIRED"});
          exchangeRate=fx.rows[0].rate;
        }
        const party=await tx.query<{id:string;party_kind:string;is_active:boolean}>(`SELECT id,party_kind,is_active FROM public.accounting_entity_party_links WHERE accounting_entity_id=$1 AND id=$2 FOR SHARE`,[aeId,booking["party_link_id"]]);
        if(!party.rows[0]||!party.rows[0].is_active||(party.rows[0].party_kind!=="customer"&&party.rows[0].party_kind!=="both"))throw new MizanApiError("CONFLICT","Booking customer is not an active customer party link in this entity.",{conflict_reason:"BOOKING_CUSTOMER_INVALID"});
        const rateId=booking["tax_rate_id_snapshot"] as string|null;
        const taxCategory = String(booking["tax_category_snapshot"]);
        const lineTaxCategory = taxCategory as "exempt" | "zero_rated" | "out_of_scope";
        const invoicePayload:CreateSalesInvoicePayload={
          party_id:String(booking["party_link_id"]),fiscal_period_id:period.rows[0].id,
          issue_date:issueDate,due_date:payload.due_date,currency_code:currency,exchange_rate:exchangeRate,
          notes:payload.notes??`Draft invoice for booking ${bookingId}`,
          lines:[{description:`Booking ${bookingId}`,quantity_scaled:String(booking["billable_slots"]),unit_scale:0,unit_price_minor:String(booking["price_rate_minor"]),...(rateId?{tax_rate_id:rateId}:{tax_category:lineTaxCategory})}],
        };
        const invoiceKey=`booking-invoice-${createHash("sha256").update(idempotencyKey).digest("hex").slice(0,40)}`;
        const invoice=await insertDraftSalesInvoiceInTx(tx,{ctx,commandId,executionMode:"SERVER_ACCEPTED",idempotencyKey:invoiceKey,requestHash,payload:invoicePayload,nowUtcIso,meta,taxSnapshotOverride:{taxRateId:rateId,taxCategory,rateBps:Number(booking["tax_rate_bps_snapshot"])}});
        const invoiceId=String(invoice.body["resource_id"]);
        await tx.query(`UPDATE public.bookings SET sales_invoice_id=$3,version=version+1,updated_at_utc=$4,updated_by_user_id=$5 WHERE accounting_entity_id=$1 AND id=$2`,[aeId,bookingId,invoiceId,nowUtcIso,ctx.actor.user_id]);
        await appendE4Audit(tx,{aeId,siteId:ctx.entity.site_id,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:"booking.draft_invoice.create",entityTable:"bookings",entityId:bookingId,documentNumber:bookingId,summary:`Linked draft sales invoice ${invoiceId} to completed booking`,requestId:meta.request_id});
        const body={...invoice.body,booking_id:bookingId,data:{...(invoice.body["data"] as Record<string,unknown>),booking_id:bookingId,sales_invoice_id:invoiceId}};
        await saveE4Idem(tx,{aeId,idempotencyKey,requestHash,resourceId:bookingId,actorUserId:ctx.actor.user_id,responseBody:body});
        return {statusCode:201,body};
      },ctx.actor.user_id);}catch(err){mapE4PgError(err);}
    },

    // M44 Resource Bookings
    async listBookingResources({ ctx, includeInactive }) {
      const aeId=ctx.entity.accounting_entity_id;
      return withTenantAppTransaction(runner,aeId,async(tx)=>{
        const res=await tx.query<Record<string,unknown>>(
          `SELECT id,accounting_entity_id,resource_code,name,currency_code,slot_rate_minor::text AS slot_rate_minor,
                  slot_minutes,tax_rate_id,tax_category,is_active,version::int AS version
           FROM public.booking_resources WHERE accounting_entity_id=$1 AND ($2::boolean OR is_active=true)
           ORDER BY resource_code`,[aeId,Boolean(includeInactive)]);
        return res.rows;
      });
    },

    async createBookingResource({ctx,commandId,idempotencyKey,requestHash,payload,meta}) {
      const aeId=ctx.entity.accounting_entity_id;
      try{return await withTenantAppTransaction(runner,aeId,async(tx)=>{
        const existing=await lookupE4Idem(tx,aeId,idempotencyKey);
        if(existing){assertIdempotencyActorMatches(existing.actorPrincipalId??extractActorPrincipalIdFromBody(existing.responseBody),ctx.actor.user_id);assertIdempotencyHashMatches({storedHash:existing.requestHash,incomingHash:requestHash,requestHashVersion:existing.requestHashVersion});return {statusCode:200,body:existing.responseBody};}
        if(payload.tax_rate_id){
          const tax=await tx.query<{id:string;is_active:boolean}>(`SELECT id,is_active FROM public.tax_rates WHERE accounting_entity_id=$1 AND id=$2`,[aeId,payload.tax_rate_id]);
          if(!tax.rows[0]||!tax.rows[0].is_active)throw new MizanApiError("VALIDATION_FAILED","tax_rate_id must identify an active tax rate in this entity.");
        }
        const id=randomUUID();
        const ins=await tx.query<Record<string,unknown>>(
          `INSERT INTO public.booking_resources(id,accounting_entity_id,resource_code,name,currency_code,slot_rate_minor,slot_minutes,tax_rate_id,tax_category,is_active)
           VALUES($1,$2,$3,$4,$5,$6::bigint,$7,$8,$9,true)
           RETURNING id,accounting_entity_id,resource_code,name,currency_code,slot_rate_minor::text AS slot_rate_minor,slot_minutes,tax_rate_id,tax_category,is_active,version::int AS version`,
          [id,aeId,payload.resource_code,payload.name,payload.currency_code,payload.slot_rate_minor,payload.slot_minutes,payload.tax_rate_id??null,payload.tax_rate_id?null:payload.tax_category??null]);
        await appendE4Audit(tx,{aeId,siteId:ctx.entity.site_id,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:"booking_resource.create",entityTable:"booking_resources",entityId:id,documentNumber:payload.resource_code,summary:`Created booking resource ${payload.resource_code}`,requestId:meta.request_id});
        const body={ok:true,command_id:commandId,resource_id:id,data:ins.rows[0]!,meta};
        await saveE4Idem(tx,{aeId,idempotencyKey,requestHash,resourceId:id,actorUserId:ctx.actor.user_id,responseBody:body});
        return {statusCode:201,body};
      },ctx.actor.user_id);}catch(err){mapE4PgError(err);}
    },

    async updateBookingResource({ctx,resourceId,commandId,idempotencyKey,requestHash,expectedVersion,payload,meta}) {
      const aeId=ctx.entity.accounting_entity_id;
      try{return await withTenantAppTransaction(runner,aeId,async(tx)=>{
        const existing=await lookupE4Idem(tx,aeId,idempotencyKey);
        if(existing){assertIdempotencyActorMatches(existing.actorPrincipalId??extractActorPrincipalIdFromBody(existing.responseBody),ctx.actor.user_id);assertIdempotencyHashMatches({storedHash:existing.requestHash,incomingHash:requestHash,requestHashVersion:existing.requestHashVersion});return {statusCode:200,body:existing.responseBody};}
        const cur=await tx.query<Record<string,unknown>>(`SELECT * FROM public.booking_resources WHERE accounting_entity_id=$1 AND id=$2 FOR UPDATE`,[aeId,resourceId]);
        const resource=cur.rows[0];if(!resource)throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","Booking resource not found.");
        if(Number(resource["version"])!==expectedVersion)throw new MizanApiError("CONFLICT","Booking resource version conflict.",{conflict_reason:"VERSION_CONFLICT"});
        if(payload.tax_rate_id){
          const tax=await tx.query<{id:string;is_active:boolean}>(`SELECT id,is_active FROM public.tax_rates WHERE accounting_entity_id=$1 AND id=$2`,[aeId,payload.tax_rate_id]);
          if(!tax.rows[0]||!tax.rows[0].is_active)throw new MizanApiError("VALIDATION_FAILED","tax_rate_id must identify an active tax rate in this entity.");
        }
        const taxChanged=payload.tax_rate_id!==undefined||payload.tax_category!==undefined;
        const taxRateId=taxChanged?(payload.tax_rate_id??null):resource["tax_rate_id"];
        const taxCategory=taxChanged?(payload.tax_category??null):resource["tax_category"];
        if((taxRateId!=null)===(taxCategory!=null))throw new MizanApiError("VALIDATION_FAILED","Exactly one of tax_rate_id or tax_category is required.");
        const upd=await tx.query<Record<string,unknown>>(
          `UPDATE public.booking_resources SET name=COALESCE($3,name),currency_code=COALESCE($4,currency_code),
           slot_rate_minor=COALESCE($5::bigint,slot_rate_minor),slot_minutes=COALESCE($6,slot_minutes),tax_rate_id=$7,tax_category=$8,version=version+1
           WHERE accounting_entity_id=$1 AND id=$2
           RETURNING id,accounting_entity_id,resource_code,name,currency_code,slot_rate_minor::text AS slot_rate_minor,slot_minutes,tax_rate_id,tax_category,is_active,version::int AS version`,
          [aeId,resourceId,payload.name??null,payload.currency_code??null,payload.slot_rate_minor??null,payload.slot_minutes??null,taxRateId,taxCategory]);
        await appendE4Audit(tx,{aeId,siteId:ctx.entity.site_id,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:"booking_resource.update",entityTable:"booking_resources",entityId:resourceId,documentNumber:String(resource["resource_code"]),summary:"Updated booking resource",requestId:meta.request_id});
        const body={ok:true,command_id:commandId,resource_id:resourceId,result_version:Number(upd.rows[0]!["version"]),data:upd.rows[0]!,meta};
        await saveE4Idem(tx,{aeId,idempotencyKey,requestHash,resourceId,actorUserId:ctx.actor.user_id,responseBody:body});return {statusCode:200,body};
      },ctx.actor.user_id);}catch(err){mapE4PgError(err);}
    },

    async deactivateBookingResource({ctx,resourceId,commandId,idempotencyKey,requestHash,expectedVersion,meta}) {
      const aeId=ctx.entity.accounting_entity_id;
      try{return await withTenantAppTransaction(runner,aeId,async(tx)=>{
        const existing=await lookupE4Idem(tx,aeId,idempotencyKey);
        if(existing){assertIdempotencyActorMatches(existing.actorPrincipalId??extractActorPrincipalIdFromBody(existing.responseBody),ctx.actor.user_id);assertIdempotencyHashMatches({storedHash:existing.requestHash,incomingHash:requestHash,requestHashVersion:existing.requestHashVersion});return {statusCode:200,body:existing.responseBody};}
        const cur=await tx.query<{resource_code:string;is_active:boolean;version:string}>(`SELECT resource_code,is_active,version FROM public.booking_resources WHERE accounting_entity_id=$1 AND id=$2 FOR UPDATE`,[aeId,resourceId]);
        if(!cur.rows[0])throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","Booking resource not found.");
        if(Number(cur.rows[0]["version"])!==expectedVersion)throw new MizanApiError("CONFLICT","Booking resource version conflict.",{conflict_reason:"VERSION_CONFLICT"});
        if(!cur.rows[0].is_active)throw new MizanApiError("CONFLICT","Booking resource is already inactive.");
        const upd=await tx.query<Record<string,unknown>>(`UPDATE public.booking_resources SET is_active=false,version=version+1 WHERE accounting_entity_id=$1 AND id=$2 RETURNING id,accounting_entity_id,resource_code,name,is_active,version::int AS version`,[aeId,resourceId]);
        await appendE4Audit(tx,{aeId,siteId:ctx.entity.site_id,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:"booking_resource.deactivate",entityTable:"booking_resources",entityId:resourceId,documentNumber:cur.rows[0].resource_code,summary:"Deactivated booking resource",requestId:meta.request_id});
        const body={ok:true,command_id:commandId,resource_id:resourceId,result_version:Number(upd.rows[0]!["version"]),data:upd.rows[0]!,meta};
        await saveE4Idem(tx,{aeId,idempotencyKey,requestHash,resourceId,actorUserId:ctx.actor.user_id,responseBody:body});return {statusCode:200,body};
      },ctx.actor.user_id);}catch(err){mapE4PgError(err);}
    },

    async listBookings({ctx,fromUtc,toUtc}) {
      const aeId=ctx.entity.accounting_entity_id;
      return withTenantAppTransaction(runner,aeId,async(tx)=>{
        const res=await tx.query<Record<string,unknown>>(
          `SELECT id,accounting_entity_id,booking_resource_id,party_link_id,starts_at_utc,ends_at_utc,status,version::int AS version,
             price_rate_minor::text AS price_rate_minor,price_currency_code,price_slot_minutes,billable_slots::text AS billable_slots,
             subtotal_minor::text AS subtotal_minor,tax_rate_id_snapshot,tax_category_snapshot,tax_rate_bps_snapshot,
             tax_amount_minor::text AS tax_amount_minor,total_minor::text AS total_minor,sales_invoice_id,created_at_utc,updated_at_utc
           FROM public.bookings WHERE accounting_entity_id=$1
             AND ($2::timestamptz IS NULL OR ends_at_utc>$2::timestamptz)
             AND ($3::timestamptz IS NULL OR starts_at_utc<$3::timestamptz)
           ORDER BY starts_at_utc`,[aeId,fromUtc??null,toUtc??null]);
        return res.rows;
      });
    },

    async createBooking({ctx,commandId,idempotencyKey,requestHash,payload,nowUtcIso,meta}) {
      const aeId=ctx.entity.accounting_entity_id;
      try{return await withTenantAppTransaction(runner,aeId,async(tx)=>{
        const existing=await lookupE4Idem(tx,aeId,idempotencyKey);
        if(existing){assertIdempotencyActorMatches(existing.actorPrincipalId??extractActorPrincipalIdFromBody(existing.responseBody),ctx.actor.user_id);assertIdempotencyHashMatches({storedHash:existing.requestHash,incomingHash:requestHash,requestHashVersion:existing.requestHashVersion});return {statusCode:200,body:existing.responseBody};}
        if(payload.party_link_id){
          const party=await tx.query<{id:string;party_kind:string;is_active:boolean}>(`SELECT id,party_kind,is_active FROM public.accounting_entity_party_links WHERE accounting_entity_id=$1 AND id=$2`,[aeId,payload.party_link_id]);
          if(!party.rows[0]||!party.rows[0].is_active||(party.rows[0].party_kind!=="customer"&&party.rows[0].party_kind!=="both"))throw new MizanApiError("CONFLICT","Booking party must be an active customer link in this entity.");
        }
        const resource=await loadBookingResourceSnapshot(tx,aeId,payload.booking_resource_id);
        const snap=calculateBookingSnapshot(resource,payload.starts_at_utc,payload.ends_at_utc);
        const id=randomUUID();
        const ins=await tx.query<Record<string,unknown>>(
          `INSERT INTO public.bookings(id,accounting_entity_id,booking_resource_id,party_link_id,starts_at_utc,ends_at_utc,status,
             version,created_by_user_id,updated_by_user_id,price_rate_minor,price_currency_code,price_slot_minutes,billable_slots,
             subtotal_minor,tax_rate_id_snapshot,tax_category_snapshot,tax_rate_bps_snapshot,tax_amount_minor,total_minor)
           VALUES($1,$2,$3,$4,$5::timestamptz,$6::timestamptz,$7,1,$8,$8,$9::bigint,$10,$11,$12::bigint,$13::bigint,$14,$15,$16,$17::bigint,$18::bigint)
           RETURNING id,accounting_entity_id,booking_resource_id,party_link_id,starts_at_utc,ends_at_utc,status,version::int AS version,
             price_rate_minor::text AS price_rate_minor,price_currency_code,price_slot_minutes,billable_slots::text AS billable_slots,
             subtotal_minor::text AS subtotal_minor,tax_rate_id_snapshot,tax_category_snapshot,tax_rate_bps_snapshot,
             tax_amount_minor::text AS tax_amount_minor,total_minor::text AS total_minor,sales_invoice_id,created_at_utc,updated_at_utc`,
          [id,aeId,payload.booking_resource_id,payload.party_link_id??null,payload.starts_at_utc,payload.ends_at_utc,payload.status,ctx.actor.user_id,
           snap.priceRateMinor,snap.priceCurrencyCode,snap.priceSlotMinutes,snap.billableSlots,snap.subtotalMinor,snap.taxRateIdSnapshot,snap.taxCategorySnapshot,snap.taxRateBpsSnapshot,snap.taxAmountMinor,snap.totalMinor]);
        await appendE4Audit(tx,{aeId,siteId:ctx.entity.site_id,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:"booking.create",entityTable:"bookings",entityId:id,documentNumber:id,summary:`Created ${payload.status} booking`,requestId:meta.request_id});
        const body={ok:true,command_id:commandId,resource_id:id,result_version:1,operation_state:"CLOUD_POSTED",data:ins.rows[0]!,meta};
        await saveE4Idem(tx,{aeId,idempotencyKey,requestHash,resourceId:id,actorUserId:ctx.actor.user_id,responseBody:body});return {statusCode:201,body};
      },ctx.actor.user_id);}catch(err){mapE4PgError(err);}
    },

    async updateBooking({ctx,bookingId,commandId,idempotencyKey,requestHash,expectedVersion,payload,nowUtcIso,meta}) {
      const aeId=ctx.entity.accounting_entity_id;
      try{return await withTenantAppTransaction(runner,aeId,async(tx)=>{
        const existing=await lookupE4Idem(tx,aeId,idempotencyKey);
        if(existing){assertIdempotencyActorMatches(existing.actorPrincipalId??extractActorPrincipalIdFromBody(existing.responseBody),ctx.actor.user_id);assertIdempotencyHashMatches({storedHash:existing.requestHash,incomingHash:requestHash,requestHashVersion:existing.requestHashVersion});return {statusCode:200,body:existing.responseBody};}
        const locked=await tx.query<Record<string,unknown>>(`SELECT * FROM public.bookings WHERE accounting_entity_id=$1 AND id=$2 FOR UPDATE`,[aeId,bookingId]);
        const cur=locked.rows[0];if(!cur)throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","Booking not found.");
        if(Number(cur["version"])!==expectedVersion)throw new MizanApiError("CONFLICT","Booking version conflict.",{conflict_reason:"VERSION_CONFLICT"});
        if(cur["status"]==="completed"||cur["status"]==="cancelled")throw new MizanApiError("CONFLICT","Finalized bookings cannot be changed.");
        const resourceId=payload.booking_resource_id??String(cur["booking_resource_id"]);
        if(payload.party_link_id){const party=await tx.query<{id:string;party_kind:string;is_active:boolean}>(`SELECT id,party_kind,is_active FROM public.accounting_entity_party_links WHERE accounting_entity_id=$1 AND id=$2`,[aeId,payload.party_link_id]);if(!party.rows[0]||!party.rows[0].is_active||(party.rows[0].party_kind!=="customer"&&party.rows[0].party_kind!=="both"))throw new MizanApiError("CONFLICT","Booking party must be an active customer link in this entity.");}
        const storedStarts=normalizeIsoTs(cur["starts_at_utc"]);
        const storedEnds=normalizeIsoTs(cur["ends_at_utc"]);
        const starts=payload.starts_at_utc??storedStarts;
        const ends=payload.ends_at_utc??storedEnds;
        // The price/tax snapshot is recaptured only when the resource actually changes. A time change recalculates
        // amounts from the stored snapshot; status/party edits leave it untouched. Instants compare as epoch ms.
        const resourceChanged=resourceId.toLowerCase()!==String(cur["booking_resource_id"]).toLowerCase();
        const timeChanged=Date.parse(starts)!==Date.parse(storedStarts)||Date.parse(ends)!==Date.parse(storedEnds);
        const hasSnapshot=cur["price_rate_minor"]!=null&&cur["price_slot_minutes"]!=null&&cur["price_currency_code"]!=null&&cur["tax_category_snapshot"]!=null&&cur["tax_rate_bps_snapshot"]!=null;
        const repriceNeeded=resourceChanged||timeChanged;
        let snap:ReturnType<typeof calculateBookingSnapshot>|null=null;
        if(repriceNeeded){
          const basis=resourceChanged||!hasSnapshot
            ? await loadBookingResourceSnapshot(tx,aeId,resourceId)
            : {
                taxRateId:cur["tax_rate_id_snapshot"] as string|null,
                taxCategorySnapshot:String(cur["tax_category_snapshot"]),
                taxRateBps:Number(cur["tax_rate_bps_snapshot"]),
                slotRateMinor:BigInt(String(cur["price_rate_minor"])),
                slotMinutes:BigInt(Number(cur["price_slot_minutes"])),
                currencyCode:String(cur["price_currency_code"]),
              };
          snap=calculateBookingSnapshot(basis,starts,ends);
        }
        const upd=await tx.query<Record<string,unknown>>(
          `UPDATE public.bookings SET booking_resource_id=$3,party_link_id=CASE WHEN $4::boolean THEN $5::uuid ELSE party_link_id END,
             starts_at_utc=$6::timestamptz,ends_at_utc=$7::timestamptz,status=COALESCE($20,status),version=version+1,updated_at_utc=$8,updated_by_user_id=$9,
             price_rate_minor=CASE WHEN $21::boolean THEN $10::bigint ELSE price_rate_minor END,price_currency_code=CASE WHEN $21::boolean THEN $11::text ELSE price_currency_code END,price_slot_minutes=CASE WHEN $21::boolean THEN $12::integer ELSE price_slot_minutes END,billable_slots=CASE WHEN $21::boolean THEN $13::bigint ELSE billable_slots END,
             subtotal_minor=CASE WHEN $21::boolean THEN $14::bigint ELSE subtotal_minor END,tax_rate_id_snapshot=CASE WHEN $21::boolean THEN $15::uuid ELSE tax_rate_id_snapshot END,tax_category_snapshot=CASE WHEN $21::boolean THEN $16::text ELSE tax_category_snapshot END,tax_rate_bps_snapshot=CASE WHEN $21::boolean THEN $17::integer ELSE tax_rate_bps_snapshot END,
             tax_amount_minor=CASE WHEN $21::boolean THEN $18::bigint ELSE tax_amount_minor END,total_minor=CASE WHEN $21::boolean THEN $19::bigint ELSE total_minor END
           WHERE accounting_entity_id=$1 AND id=$2
           RETURNING id,accounting_entity_id,booking_resource_id,party_link_id,starts_at_utc,ends_at_utc,status,version::int AS version,
             price_rate_minor::text AS price_rate_minor,price_currency_code,price_slot_minutes,billable_slots::text AS billable_slots,
             subtotal_minor::text AS subtotal_minor,tax_rate_id_snapshot,tax_category_snapshot,tax_rate_bps_snapshot,
             tax_amount_minor::text AS tax_amount_minor,total_minor::text AS total_minor,sales_invoice_id,created_at_utc,updated_at_utc`,
          [aeId,bookingId,resourceId,payload.party_link_id!==undefined,payload.party_link_id??null,starts,ends,nowUtcIso,ctx.actor.user_id,
           snap?.priceRateMinor??null,snap?.priceCurrencyCode??null,snap?.priceSlotMinutes??null,snap?.billableSlots??null,snap?.subtotalMinor??null,snap?.taxRateIdSnapshot??null,snap?.taxCategorySnapshot??null,snap?.taxRateBpsSnapshot??null,snap?.taxAmountMinor??null,snap?.totalMinor??null,payload.status??null,repriceNeeded]);
        await appendE4Audit(tx,{aeId,siteId:ctx.entity.site_id,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:"booking.update",entityTable:"bookings",entityId:bookingId,documentNumber:bookingId,summary:repriceNeeded?"Updated booking and recalculated amounts":"Updated booking",requestId:meta.request_id});
        const body={ok:true,command_id:commandId,resource_id:bookingId,result_version:Number(upd.rows[0]!["version"]),operation_state:"CLOUD_POSTED",data:upd.rows[0]!,meta};
        await saveE4Idem(tx,{aeId,idempotencyKey,requestHash,resourceId:bookingId,actorUserId:ctx.actor.user_id,responseBody:body});return {statusCode:200,body};
      },ctx.actor.user_id);}catch(err){mapE4PgError(err);}
    },

    async transitionBooking({ctx,bookingId,action,commandId,idempotencyKey,requestHash,expectedVersion,payload,nowUtcIso,meta}) {
      const aeId=ctx.entity.accounting_entity_id;
      try{return await withTenantAppTransaction(runner,aeId,async(tx)=>{
        const existing=await lookupE4Idem(tx,aeId,idempotencyKey);
        if(existing){assertIdempotencyActorMatches(existing.actorPrincipalId??extractActorPrincipalIdFromBody(existing.responseBody),ctx.actor.user_id);assertIdempotencyHashMatches({storedHash:existing.requestHash,incomingHash:requestHash,requestHashVersion:existing.requestHashVersion});return {statusCode:200,body:existing.responseBody};}
        const locked=await tx.query<Record<string,unknown>>(`SELECT id,status,version FROM public.bookings WHERE accounting_entity_id=$1 AND id=$2 FOR UPDATE`,[aeId,bookingId]);
        const cur=locked.rows[0];if(!cur)throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","Booking not found.");
        if(Number(cur["version"])!==expectedVersion)throw new MizanApiError("CONFLICT","Booking version conflict.",{conflict_reason:"VERSION_CONFLICT"});
        const from=String(cur["status"]);
        const to=action==="check_in"&&from==="confirmed"?"checked_in":action==="check_out"&&from==="checked_in"?"completed":action==="cancel"&&["tentative","confirmed","checked_in"].includes(from)?"cancelled":null;
        if(!to)throw new MizanApiError("CONFLICT",`Booking cannot ${action} from status '${from}'.`,{conflict_reason:"BOOKING_INVALID_TRANSITION"});
        const upd=await tx.query<Record<string,unknown>>(
          `UPDATE public.bookings SET status=$3,version=version+1,updated_at_utc=$4,updated_by_user_id=$5 WHERE accounting_entity_id=$1 AND id=$2
           RETURNING id,accounting_entity_id,booking_resource_id,party_link_id,starts_at_utc,ends_at_utc,status,version::int AS version,
             price_rate_minor::text AS price_rate_minor,price_currency_code,price_slot_minutes,billable_slots::text AS billable_slots,
             subtotal_minor::text AS subtotal_minor,tax_rate_id_snapshot,tax_category_snapshot,tax_rate_bps_snapshot,
             tax_amount_minor::text AS tax_amount_minor,total_minor::text AS total_minor,sales_invoice_id,created_at_utc,updated_at_utc`,
          [aeId,bookingId,to,nowUtcIso,ctx.actor.user_id]);
        await appendE4Audit(tx,{aeId,siteId:ctx.entity.site_id,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:`booking.${action}`,entityTable:"bookings",entityId:bookingId,documentNumber:bookingId,summary:payload.reason??`Booking status changed from ${from} to ${to}`,requestId:meta.request_id});
        const body={ok:true,command_id:commandId,resource_id:bookingId,result_version:Number(upd.rows[0]!["version"]),operation_state:"CLOUD_POSTED",data:upd.rows[0]!,meta};
        await saveE4Idem(tx,{aeId,idempotencyKey,requestHash,resourceId:bookingId,actorUserId:ctx.actor.user_id,responseBody:body});return {statusCode:200,body};
      },ctx.actor.user_id);}catch(err){mapE4PgError(err);}
    },

    async listDimensions({ ctx, includeInactive }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const res = await tx.query<Record<string, unknown>>(
            `SELECT id, accounting_entity_id, code, name, description, is_active,
                    version::int AS version, created_at_utc, updated_at_utc
             FROM public.analytical_dimensions
             WHERE accounting_entity_id = $1
               AND ($2::boolean = true OR is_active = true)
             ORDER BY code ASC`,
            [aeId, Boolean(includeInactive)]
          );
          return res.rows.map((r) => ({
            ...r,
            created_at_utc: normalizeIsoTs(r["created_at_utc"]),
            updated_at_utc: normalizeIsoTs(r["updated_at_utc"]),
          }));
        });
      } catch (err) {
        mapE4PgError(err);
      }
    },

    async createDimension({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const existing = await lookupE4Idem(tx, aeId, idempotencyKey);
          if (existing) {
            assertIdempotencyActorMatches(
              existing.actorPrincipalId ?? extractActorPrincipalIdFromBody(existing.responseBody),
              ctx.actor.user_id
            );
            assertIdempotencyHashMatches({
              storedHash: existing.requestHash,
              incomingHash: requestHash,
              requestHashVersion: existing.requestHashVersion,
            });
            return { statusCode: 200, body: existing.responseBody };
          }

          const id = randomUUID();
          const ins = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.analytical_dimensions (
               id, accounting_entity_id, code, name, description, is_active, version,
               created_by_user_id, created_by_name, created_by_role, created_at_utc,
               updated_by_user_id, updated_by_name, updated_at_utc
             ) VALUES ($1,$2,$3,$4,$5,true,1,$6,$7,$8,$9,$6,$7,$9)
             RETURNING id, accounting_entity_id, code, name, description, is_active,
                       version::int AS version, created_at_utc, updated_at_utc`,
            [
              id,
              aeId,
              payload.code,
              payload.name,
              payload.description ?? "",
              ctx.actor.user_id,
              ctx.actor.display_name,
              ctx.actor.role_code,
              nowUtcIso,
            ]
          );
          const row = ins.rows[0]!;
          const data = {
            ...row,
            created_at_utc: normalizeIsoTs(row["created_at_utc"]),
            updated_at_utc: normalizeIsoTs(row["updated_at_utc"]),
          };

          await appendE4Audit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "dimension.create",
            entityTable: "analytical_dimensions",
            entityId: id,
            documentNumber: payload.code,
            summary: `Created analytical dimension ${payload.code} (${payload.name})`,
            requestId: meta.request_id,
          });

          const responseBody = {
            ok: true,
            command_id: commandId,
            resource_id: id,
            result_version: 1,
            operation_state: "CLOUD_POSTED",
            data,
            meta,
          };
          await saveE4Idem(tx, {
            aeId,
            idempotencyKey,
            requestHash,
            resourceId: id,
            actorUserId: ctx.actor.user_id,
            responseBody,
          });
          return { statusCode: 201, body: responseBody };
        }, ctx.actor.user_id);
      } catch (err) {
        mapE4PgError(err);
      }
    },

    async updateDimension({ ctx, commandId, dimensionId, idempotencyKey, requestHash, expectedVersion, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const existing = await lookupE4Idem(tx, aeId, idempotencyKey);
          if (existing) {
            assertIdempotencyActorMatches(
              existing.actorPrincipalId ?? extractActorPrincipalIdFromBody(existing.responseBody),
              ctx.actor.user_id
            );
            assertIdempotencyHashMatches({
              storedHash: existing.requestHash,
              incomingHash: requestHash,
              requestHashVersion: existing.requestHashVersion,
            });
            return { statusCode: 200, body: existing.responseBody };
          }

          const curRes = await tx.query<{
            id: string;
            code: string;
            name: string;
            description: string;
            is_active: boolean;
            version: number;
          }>(
            `SELECT id, code, name, description, is_active, version::int AS version
             FROM public.analytical_dimensions
             WHERE accounting_entity_id = $1 AND id = $2
             FOR UPDATE`,
            [aeId, dimensionId]
          );
          const cur = curRes.rows[0];
          if (!cur) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Analytical dimension not found.");
          }
          if (expectedVersion !== undefined && cur.version !== expectedVersion) {
            throw new MizanApiError("STALE_VERSION", "Analytical dimension version mismatch.", {}, cur.version);
          }

          const nextName = payload.name ?? cur.name;
          const nextDesc = payload.description ?? cur.description;
          const nextActive = payload.is_active ?? cur.is_active;

          const upd = await tx.query<Record<string, unknown>>(
            `UPDATE public.analytical_dimensions
             SET name = $3,
                 description = $4,
                 is_active = $5,
                 version = version + 1,
                 updated_by_user_id = $6,
                 updated_by_name = $7,
                 updated_at_utc = $8
             WHERE accounting_entity_id = $1 AND id = $2
             RETURNING id, accounting_entity_id, code, name, description, is_active,
                       version::int AS version, created_at_utc, updated_at_utc`,
            [aeId, dimensionId, nextName, nextDesc, nextActive, ctx.actor.user_id, ctx.actor.display_name, nowUtcIso]
          );
          const row = upd.rows[0]!;
          const data = {
            ...row,
            created_at_utc: normalizeIsoTs(row["created_at_utc"]),
            updated_at_utc: normalizeIsoTs(row["updated_at_utc"]),
          };

          await appendE4Audit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "dimension.update",
            entityTable: "analytical_dimensions",
            entityId: dimensionId,
            documentNumber: cur.code,
            summary: `Updated analytical dimension ${cur.code}`,
            requestId: meta.request_id,
          });

          const responseBody = {
            ok: true,
            command_id: commandId,
            resource_id: dimensionId,
            result_version: Number(row["version"]),
            operation_state: "CLOUD_POSTED",
            data,
            meta,
          };
          await saveE4Idem(tx, {
            aeId,
            idempotencyKey,
            requestHash,
            resourceId: dimensionId,
            actorUserId: ctx.actor.user_id,
            responseBody,
          });
          return { statusCode: 200, body: responseBody };
        }, ctx.actor.user_id);
      } catch (err) {
        mapE4PgError(err);
      }
    },

    async listCostCenters({ ctx, includeInactive }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const res = await tx.query<Record<string, unknown>>(
            `SELECT cc.id, cc.accounting_entity_id, cc.code, cc.name, cc.parent_id,
                    cc.dimension_id, ad.code AS dimension_code, ad.name AS dimension_name,
                    cc.description, cc.is_active, cc.version::int AS version,
                    cc.created_at_utc, cc.updated_at_utc
             FROM public.cost_centers cc
             LEFT JOIN public.analytical_dimensions ad
               ON ad.accounting_entity_id = cc.accounting_entity_id
              AND ad.id = cc.dimension_id
             WHERE cc.accounting_entity_id = $1
               AND ($2::boolean = true OR cc.is_active = true)
             ORDER BY cc.code ASC`,
            [aeId, Boolean(includeInactive)]
          );
          return res.rows.map((r) => ({
            ...r,
            created_at_utc: normalizeIsoTs(r["created_at_utc"]),
            updated_at_utc: normalizeIsoTs(r["updated_at_utc"]),
          }));
        });
      } catch (err) {
        mapE4PgError(err);
      }
    },

    async getCostCenterSummary({ ctx, fiscalPeriodId }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const baseRes = await tx.query<{ code: string }>(
            `SELECT code FROM public.currencies WHERE accounting_entity_id = $1 AND is_base = true LIMIT 1`,
            [aeId]
          );
          const baseCurrencyCode = baseRes.rows[0]?.code ?? "SAR";

          if (fiscalPeriodId) {
            const pRes = await tx.query<{ id: string }>(
              `SELECT id FROM public.fiscal_periods WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
              [aeId, fiscalPeriodId]
            );
            if (!pRes.rows[0]) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Fiscal period not found in entity.");
            }
          }

          const res = await tx.query<{
            cost_center_id: string;
            code: string;
            name: string;
            parent_id: string | null;
            dimension_id: string | null;
            is_active: boolean;
            debit_base_minor: string;
            credit_base_minor: string;
            net_base_minor: string;
            posting_count: number;
          }>(
             `SELECT cc.id AS cost_center_id,
                    cc.code,
                    cc.name,
                    cc.parent_id,
                    cc.dimension_id,
                    cc.is_active,
                    COALESCE(SUM(CASE WHEN ($2::uuid IS NULL OR je.fiscal_period_id = $2::uuid) AND p.base_amount_minor > 0 THEN p.base_amount_minor ELSE 0 END), 0)::text AS debit_base_minor,
                    COALESCE(SUM(CASE WHEN ($2::uuid IS NULL OR je.fiscal_period_id = $2::uuid) AND p.base_amount_minor < 0 THEN -p.base_amount_minor ELSE 0 END), 0)::text AS credit_base_minor,
                    COALESCE(SUM(CASE WHEN ($2::uuid IS NULL OR je.fiscal_period_id = $2::uuid) THEN p.base_amount_minor ELSE 0 END), 0)::text AS net_base_minor,
                    COUNT(CASE WHEN ($2::uuid IS NULL OR je.fiscal_period_id = $2::uuid) THEN p.id ELSE NULL END)::int AS posting_count
             FROM public.cost_centers cc
             LEFT JOIN public.postings p
               ON p.accounting_entity_id = cc.accounting_entity_id
              AND p.cost_center_id = cc.id
             LEFT JOIN public.journal_entries je
               ON je.accounting_entity_id = p.accounting_entity_id
              AND je.id = p.journal_entry_id
             WHERE cc.accounting_entity_id = $1
             GROUP BY cc.id, cc.code, cc.name, cc.parent_id, cc.dimension_id, cc.is_active
             ORDER BY cc.code ASC`,
            [aeId, fiscalPeriodId ?? null]
          );

          return {
            accounting_entity_id: aeId,
            currency_code: baseCurrencyCode,
            fiscal_period_id: fiscalPeriodId ?? null,
            items: res.rows,
          };
        });
      } catch (err) {
        mapE4PgError(err);
      }
    },

    async createCostCenter({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const existing = await lookupE4Idem(tx, aeId, idempotencyKey);
          if (existing) {
            assertIdempotencyActorMatches(
              existing.actorPrincipalId ?? extractActorPrincipalIdFromBody(existing.responseBody),
              ctx.actor.user_id
            );
            assertIdempotencyHashMatches({
              storedHash: existing.requestHash,
              incomingHash: requestHash,
              requestHashVersion: existing.requestHashVersion,
            });
            return { statusCode: 200, body: existing.responseBody };
          }

          if (payload.parent_id) {
            const pRes = await tx.query<{ id: string }>(
              `SELECT id FROM public.cost_centers WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
              [aeId, payload.parent_id]
            );
            if (!pRes.rows[0]) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Parent cost center not found in accounting entity.");
            }
          }
          if (payload.dimension_id) {
            const dRes = await tx.query<{ id: string; is_active: boolean }>(
              `SELECT id, is_active FROM public.analytical_dimensions WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
              [aeId, payload.dimension_id]
            );
            if (!dRes.rows[0]) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Analytical dimension not found in accounting entity.");
            }
            if (!dRes.rows[0].is_active) {
              throw new MizanApiError("CONFLICT", "Cannot link cost center to an inactive dimension.", {
                conflict_reason: "DIMENSION_INACTIVE",
              });
            }
          }

          const id = randomUUID();
          const ins = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.cost_centers (
               id, accounting_entity_id, code, name, parent_id, dimension_id, description,
               is_active, version, created_by_user_id, created_by_name, created_by_role, created_at_utc,
               updated_by_user_id, updated_by_name, updated_at_utc
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,true,1,$8,$9,$10,$11,$8,$9,$11)
             RETURNING id, accounting_entity_id, code, name, parent_id, dimension_id, description,
                       is_active, version::int AS version, created_at_utc, updated_at_utc`,
            [
              id,
              aeId,
              payload.code,
              payload.name,
              payload.parent_id ?? null,
              payload.dimension_id ?? null,
              payload.description ?? "",
              ctx.actor.user_id,
              ctx.actor.display_name,
              ctx.actor.role_code,
              nowUtcIso,
            ]
          );
          const row = ins.rows[0]!;
          const data = {
            ...row,
            created_at_utc: normalizeIsoTs(row["created_at_utc"]),
            updated_at_utc: normalizeIsoTs(row["updated_at_utc"]),
          };

          await appendE4Audit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "cost_center.create",
            entityTable: "cost_centers",
            entityId: id,
            documentNumber: payload.code,
            summary: `Created cost center ${payload.code} (${payload.name})`,
            requestId: meta.request_id,
          });

          const responseBody = {
            ok: true,
            command_id: commandId,
            resource_id: id,
            result_version: 1,
            operation_state: "CLOUD_POSTED",
            data,
            meta,
          };
          await saveE4Idem(tx, {
            aeId,
            idempotencyKey,
            requestHash,
            resourceId: id,
            actorUserId: ctx.actor.user_id,
            responseBody,
          });
          return { statusCode: 201, body: responseBody };
        }, ctx.actor.user_id);
      } catch (err) {
        mapE4PgError(err);
      }
    },

    async updateCostCenter({ ctx, commandId, costCenterId, idempotencyKey, requestHash, expectedVersion, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const existing = await lookupE4Idem(tx, aeId, idempotencyKey);
          if (existing) {
            assertIdempotencyActorMatches(
              existing.actorPrincipalId ?? extractActorPrincipalIdFromBody(existing.responseBody),
              ctx.actor.user_id
            );
            assertIdempotencyHashMatches({
              storedHash: existing.requestHash,
              incomingHash: requestHash,
              requestHashVersion: existing.requestHashVersion,
            });
            return { statusCode: 200, body: existing.responseBody };
          }

          // Entity-scoped deterministic lock across cost center hierarchy rows to prevent concurrent cycle races (A->B vs B->A)
          await tx.query(`SELECT pg_advisory_xact_lock(hashtext('cc_tree:' || $1))`, [aeId]);
          const allRows = await tx.query<{
            id: string;
            code: string;
            name: string;
            parent_id: string | null;
            dimension_id: string | null;
            description: string;
            is_active: boolean;
            version: number;
          }>(
            `SELECT id, code, name, parent_id, dimension_id, description, is_active, version::int AS version
             FROM public.cost_centers
             WHERE accounting_entity_id = $1
             ORDER BY id ASC
             FOR UPDATE`,
            [aeId]
          );

          const byId = new Map(allRows.rows.map((r) => [r.id, r]));
          const cur = byId.get(costCenterId);
          if (!cur) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Cost center not found.");
          }
          if (expectedVersion !== undefined && cur.version !== expectedVersion) {
            throw new MizanApiError("STALE_VERSION", "Cost center version mismatch.", {}, cur.version);
          }

          let nextParentId = cur.parent_id;
          if (payload.parent_id !== undefined) {
            if (payload.parent_id === costCenterId) {
              throw new MizanApiError("CONFLICT", "Cost center cannot reference itself as parent.", {
                conflict_reason: "COST_CENTER_CYCLE_DETECTED",
              });
            }
            if (payload.parent_id !== null) {
              if (!byId.has(payload.parent_id)) {
                throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Parent cost center not found in accounting entity.");
              }
              let cursor: string | null = payload.parent_id;
              const visited = new Set<string>();
              while (cursor) {
                if (cursor === costCenterId) {
                  throw new MizanApiError("CONFLICT", "Cost center hierarchy cycle detected.", {
                    conflict_reason: "COST_CENTER_CYCLE_DETECTED",
                  });
                }
                if (visited.has(cursor)) break;
                visited.add(cursor);
                cursor = byId.get(cursor)?.parent_id ?? null;
              }
            }
            nextParentId = payload.parent_id;
          }

          let nextDimensionId = cur.dimension_id;
          if (payload.dimension_id !== undefined) {
            if (payload.dimension_id !== null) {
              const dRes = await tx.query<{ id: string }>(
                `SELECT id FROM public.analytical_dimensions WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
                [aeId, payload.dimension_id]
              );
              if (!dRes.rows[0]) {
                throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Analytical dimension not found in accounting entity.");
              }
            }
            nextDimensionId = payload.dimension_id;
          }

          const nextName = payload.name ?? cur.name;
          const nextDesc = payload.description ?? cur.description;
          const nextActive = payload.is_active ?? cur.is_active;

          const upd = await tx.query<Record<string, unknown>>(
            `UPDATE public.cost_centers
             SET name = $3,
                 parent_id = $4,
                 dimension_id = $5,
                 description = $6,
                 is_active = $7,
                 version = version + 1,
                 updated_by_user_id = $8,
                 updated_by_name = $9,
                 updated_at_utc = $10
             WHERE accounting_entity_id = $1 AND id = $2
             RETURNING id, accounting_entity_id, code, name, parent_id, dimension_id, description,
                       is_active, version::int AS version, created_at_utc, updated_at_utc`,
            [
              aeId,
              costCenterId,
              nextName,
              nextParentId,
              nextDimensionId,
              nextDesc,
              nextActive,
              ctx.actor.user_id,
              ctx.actor.display_name,
              nowUtcIso,
            ]
          );
          const row = upd.rows[0]!;
          const data = {
            ...row,
            created_at_utc: normalizeIsoTs(row["created_at_utc"]),
            updated_at_utc: normalizeIsoTs(row["updated_at_utc"]),
          };

          await appendE4Audit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "cost_center.update",
            entityTable: "cost_centers",
            entityId: costCenterId,
            documentNumber: cur.code,
            summary: `Updated cost center ${cur.code}`,
            requestId: meta.request_id,
          });

          const responseBody = {
            ok: true,
            command_id: commandId,
            resource_id: costCenterId,
            result_version: Number(row["version"]),
            operation_state: "CLOUD_POSTED",
            data,
            meta,
          };
          await saveE4Idem(tx, {
            aeId,
            idempotencyKey,
            requestHash,
            resourceId: costCenterId,
            actorUserId: ctx.actor.user_id,
            responseBody,
          });
          return { statusCode: 200, body: responseBody };
        }, ctx.actor.user_id);
      } catch (err) {
        mapE4PgError(err);
      }
    },

    async deactivateCostCenter({ ctx, commandId, costCenterId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const existing = await lookupE4Idem(tx, aeId, idempotencyKey);
          if (existing) {
            assertIdempotencyActorMatches(
              existing.actorPrincipalId ?? extractActorPrincipalIdFromBody(existing.responseBody),
              ctx.actor.user_id
            );
            assertIdempotencyHashMatches({
              storedHash: existing.requestHash,
              incomingHash: requestHash,
              requestHashVersion: existing.requestHashVersion,
            });
            return { statusCode: 200, body: existing.responseBody };
          }

          const upd = await tx.query<Record<string, unknown>>(
            `UPDATE public.cost_centers
             SET is_active = false,
                 version = version + 1,
                 updated_by_user_id = $3,
                 updated_by_name = $4,
                 updated_at_utc = $5
             WHERE accounting_entity_id = $1 AND id = $2
             RETURNING id, accounting_entity_id, code, name, parent_id, dimension_id, description,
                       is_active, version::int AS version, created_at_utc, updated_at_utc`,
            [aeId, costCenterId, ctx.actor.user_id, ctx.actor.display_name, nowUtcIso]
          );
          const row = upd.rows[0];
          if (!row) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Cost center not found.");
          }
          const data = {
            ...row,
            created_at_utc: normalizeIsoTs(row["created_at_utc"]),
            updated_at_utc: normalizeIsoTs(row["updated_at_utc"]),
          };

          await appendE4Audit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "cost_center.deactivate",
            entityTable: "cost_centers",
            entityId: costCenterId,
            documentNumber: String(row["code"]),
            summary: `Deactivated cost center ${String(row["code"])}${payload.reason ? `: ${payload.reason}` : ""}`,
            requestId: meta.request_id,
          });

          const responseBody = {
            ok: true,
            command_id: commandId,
            resource_id: costCenterId,
            result_version: Number(row["version"]),
            operation_state: "CLOUD_POSTED",
            data,
            meta,
          };
          await saveE4Idem(tx, {
            aeId,
            idempotencyKey,
            requestHash,
            resourceId: costCenterId,
            actorUserId: ctx.actor.user_id,
            responseBody,
          });
          return { statusCode: 200, body: responseBody };
        }, ctx.actor.user_id);
      } catch (err) {
        mapE4PgError(err);
      }
    },

    async activateCostCenter({ ctx, commandId, costCenterId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const existing = await lookupE4Idem(tx, aeId, idempotencyKey);
          if (existing) {
            assertIdempotencyActorMatches(
              existing.actorPrincipalId ?? extractActorPrincipalIdFromBody(existing.responseBody),
              ctx.actor.user_id
            );
            assertIdempotencyHashMatches({
              storedHash: existing.requestHash,
              incomingHash: requestHash,
              requestHashVersion: existing.requestHashVersion,
            });
            return { statusCode: 200, body: existing.responseBody };
          }

          const upd = await tx.query<Record<string, unknown>>(
            `UPDATE public.cost_centers
             SET is_active = true,
                 version = version + 1,
                 updated_by_user_id = $3,
                 updated_by_name = $4,
                 updated_at_utc = $5
             WHERE accounting_entity_id = $1 AND id = $2
             RETURNING id, accounting_entity_id, code, name, parent_id, dimension_id, description,
                       is_active, version::int AS version, created_at_utc, updated_at_utc`,
            [aeId, costCenterId, ctx.actor.user_id, ctx.actor.display_name, nowUtcIso]
          );
          const row = upd.rows[0];
          if (!row) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Cost center not found.");
          }
          const data = {
            ...row,
            created_at_utc: normalizeIsoTs(row["created_at_utc"]),
            updated_at_utc: normalizeIsoTs(row["updated_at_utc"]),
          };

          await appendE4Audit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "cost_center.activate",
            entityTable: "cost_centers",
            entityId: costCenterId,
            documentNumber: String(row["code"]),
            summary: `Activated cost center ${String(row["code"])}${payload.reason ? `: ${payload.reason}` : ""}`,
            requestId: meta.request_id,
          });

          const responseBody = {
            ok: true,
            command_id: commandId,
            resource_id: costCenterId,
            result_version: Number(row["version"]),
            operation_state: "CLOUD_POSTED",
            data,
            meta,
          };
          await saveE4Idem(tx, {
            aeId,
            idempotencyKey,
            requestHash,
            resourceId: costCenterId,
            actorUserId: ctx.actor.user_id,
            responseBody,
          });
          return { statusCode: 200, body: responseBody };
        }, ctx.actor.user_id);
      } catch (err) {
        mapE4PgError(err);
      }
    },

    async listBudgets({ ctx }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const res = await tx.query<Record<string, unknown>>(
            `SELECT b.id, b.accounting_entity_id, b.code, b.name, b.fiscal_year_label,
                    b.currency_code, b.version_no, b.status, b.enforcement_mode, b.notes,
                    b.version::int AS version, b.created_by_user_id, b.created_by_name,
                    b.created_at_utc, b.updated_at_utc,
                    b.approved_by_user_id, b.approved_by_name, b.approved_at_utc,
                    b.locked_by_user_id, b.locked_by_name, b.locked_at_utc,
                    COUNT(bl.id)::int AS line_count,
                    COALESCE(SUM(bl.budgeted_minor), 0)::text AS total_budgeted_minor
             FROM public.budgets b
             LEFT JOIN public.budget_lines bl
               ON bl.accounting_entity_id = b.accounting_entity_id
              AND bl.budget_id = b.id
             WHERE b.accounting_entity_id = $1
             GROUP BY b.id
             ORDER BY b.code ASC, b.version_no DESC`,
            [aeId]
          );
          return res.rows.map((r) => ({
            ...r,
            created_at_utc: normalizeIsoTs(r["created_at_utc"]),
            updated_at_utc: normalizeIsoTs(r["updated_at_utc"]),
            approved_at_utc: r["approved_at_utc"] ? normalizeIsoTs(r["approved_at_utc"]) : null,
            locked_at_utc: r["locked_at_utc"] ? normalizeIsoTs(r["locked_at_utc"]) : null,
          }));
        });
      } catch (err) {
        mapE4PgError(err);
      }
    },

    async getBudget({ ctx, budgetId }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const bRes = await tx.query<Record<string, unknown>>(
            `SELECT id, accounting_entity_id, code, name, fiscal_year_label,
                    currency_code, version_no, status, enforcement_mode, notes,
                    version::int AS version, created_by_user_id, created_by_name,
                    created_at_utc, updated_at_utc,
                    approved_by_user_id, approved_by_name, approved_at_utc,
                    locked_by_user_id, locked_by_name, locked_at_utc
             FROM public.budgets
             WHERE accounting_entity_id = $1 AND id = $2
             LIMIT 1`,
            [aeId, budgetId]
          );
          const b = bRes.rows[0];
          if (!b) return null;

          const linesRes = await tx.query<Record<string, unknown>>(
            `SELECT bl.id, bl.line_no, bl.fiscal_period_id, fp.code AS fiscal_period_code, fp.name AS fiscal_period_name,
                    bl.account_id, la.code AS account_code, la.name AS account_name, la.account_class, la.normal_side,
                    bl.cost_center_id, cc.code AS cost_center_code, cc.name AS cost_center_name,
                    bl.currency_code, bl.budgeted_minor::text, bl.notes
             FROM public.budget_lines bl
             JOIN public.fiscal_periods fp
               ON fp.accounting_entity_id = bl.accounting_entity_id AND fp.id = bl.fiscal_period_id
             JOIN public.ledger_accounts la
               ON la.accounting_entity_id = bl.accounting_entity_id AND la.id = bl.account_id
             LEFT JOIN public.cost_centers cc
               ON cc.accounting_entity_id = bl.accounting_entity_id AND cc.id = bl.cost_center_id
             WHERE bl.accounting_entity_id = $1 AND bl.budget_id = $2
             ORDER BY bl.line_no ASC`,
            [aeId, budgetId]
          );

          return {
            ...b,
            created_at_utc: normalizeIsoTs(b["created_at_utc"]),
            updated_at_utc: normalizeIsoTs(b["updated_at_utc"]),
            approved_at_utc: b["approved_at_utc"] ? normalizeIsoTs(b["approved_at_utc"]) : null,
            locked_at_utc: b["locked_at_utc"] ? normalizeIsoTs(b["locked_at_utc"]) : null,
            lines: linesRes.rows,
          };
        });
      } catch (err) {
        mapE4PgError(err);
      }
    },

    async getBudgetVariance({ ctx, budgetId }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const bRes = await tx.query<{
            id: string;
            code: string;
            name: string;
            fiscal_year_label: string;
            currency_code: string;
            version_no: number;
            status: string;
            enforcement_mode: string;
          }>(
            `SELECT id, code, name, fiscal_year_label, currency_code, version_no, status, enforcement_mode
             FROM public.budgets
             WHERE accounting_entity_id = $1 AND id = $2
             LIMIT 1`,
            [aeId, budgetId]
          );
          const b = bRes.rows[0];
          if (!b) return null;

          const linesRes = await tx.query<{
            id: string;
            line_no: number;
            fiscal_period_id: string;
            fiscal_period_code: string;
            account_id: string;
            account_code: string;
            account_name: string;
            account_class: string;
            normal_side: string;
            cost_center_id: string | null;
            cost_center_code: string | null;
            cost_center_name: string | null;
            budgeted_minor: string;
            raw_sum_base_minor: string;
          }>(
            `SELECT bl.id,
                    bl.line_no,
                    bl.fiscal_period_id,
                    fp.code AS fiscal_period_code,
                    bl.account_id,
                    la.code AS account_code,
                    la.name AS account_name,
                    la.account_class,
                    la.normal_side,
                    bl.cost_center_id,
                    cc.code AS cost_center_code,
                    cc.name AS cost_center_name,
                    bl.budgeted_minor::text,
                    COALESCE((
                      SELECT SUM(p.base_amount_minor)
                      FROM public.postings p
                      JOIN public.journal_entries je
                        ON je.accounting_entity_id = p.accounting_entity_id
                       AND je.id = p.journal_entry_id
                      WHERE p.accounting_entity_id = bl.accounting_entity_id
                        AND je.fiscal_period_id = bl.fiscal_period_id
                        AND p.account_id = bl.account_id
                        AND (bl.cost_center_id IS NULL OR p.cost_center_id = bl.cost_center_id)
                    ), 0)::text AS raw_sum_base_minor
             FROM public.budget_lines bl
             JOIN public.fiscal_periods fp
               ON fp.accounting_entity_id = bl.accounting_entity_id AND fp.id = bl.fiscal_period_id
             JOIN public.ledger_accounts la
               ON la.accounting_entity_id = bl.accounting_entity_id AND la.id = bl.account_id
             LEFT JOIN public.cost_centers cc
               ON cc.accounting_entity_id = bl.accounting_entity_id AND cc.id = bl.cost_center_id
             WHERE bl.accounting_entity_id = $1 AND bl.budget_id = $2
             ORDER BY bl.line_no ASC`,
            [aeId, budgetId]
          );

          let totalBudgeted = 0n;
          let totalActual = 0n;

          const lines = linesRes.rows.map((r) => {
            const budgetedMinor = BigInt(r.budgeted_minor);
            const sign = getAccountActualSign(r.account_class, r.normal_side);
            const actualAmountMinor = sign * BigInt(r.raw_sum_base_minor);
            totalBudgeted += budgetedMinor;
            totalActual += actualAmountMinor;
            const metrics = computeBudgetVarianceMetrics({ budgetedMinor, actualAmountMinor });
            return {
              id: r.id,
              line_no: r.line_no,
              fiscal_period_id: r.fiscal_period_id,
              fiscal_period_code: r.fiscal_period_code,
              account_id: r.account_id,
              account_code: r.account_code,
              account_name: r.account_name,
              account_class: r.account_class,
              normal_side: r.normal_side,
              cost_center_id: r.cost_center_id,
              cost_center_code: r.cost_center_code,
              cost_center_name: r.cost_center_name,
              ...metrics,
            };
          });

          return {
            budget: b,
            totals: computeBudgetVarianceMetrics({
              budgetedMinor: totalBudgeted,
              actualAmountMinor: totalActual,
            }),
            lines,
          };
        });
      } catch (err) {
        mapE4PgError(err);
      }
    },

    async createBudget({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const existing = await lookupE4Idem(tx, aeId, idempotencyKey);
          if (existing) {
            assertIdempotencyActorMatches(
              existing.actorPrincipalId ?? extractActorPrincipalIdFromBody(existing.responseBody),
              ctx.actor.user_id
            );
            assertIdempotencyHashMatches({
              storedHash: existing.requestHash,
              incomingHash: requestHash,
              requestHashVersion: existing.requestHashVersion,
            });
            return { statusCode: 200, body: existing.responseBody };
          }

          const baseCurrRes = await tx.query<{ code: string }>(
            `SELECT code FROM public.currencies WHERE accounting_entity_id = $1 AND is_base = true LIMIT 1`,
            [aeId]
          );
          const baseCurr = baseCurrRes.rows[0]?.code;
          if (!baseCurr) {
            throw new MizanApiError("CONFLICT", "Entity base currency is not configured.", {
              conflict_reason: "BASE_CURRENCY_UNSET",
            });
          }
          if (payload.currency_code !== baseCurr) {
            throw new MizanApiError(
              "VALIDATION_FAILED",
              `Budget currency (${payload.currency_code}) must match entity base currency (${baseCurr}).`
            );
          }

          // Validate all referenced periods, accounts, and cost centers within tenant boundary
          const seenScopes = new Set<string>();
          for (let i = 0; i < payload.lines.length; i++) {
            const l = payload.lines[i]!;
            const pRes = await tx.query<{ id: string }>(
              `SELECT id FROM public.fiscal_periods WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
              [aeId, l.fiscal_period_id]
            );
            if (!pRes.rows[0]) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `Line ${i + 1}: fiscal period not found in entity.`);
            }
            const aRes = await tx.query<{ id: string; is_postable: boolean }>(
              `SELECT id, is_postable FROM public.ledger_accounts WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
              [aeId, l.account_id]
            );
            if (!aRes.rows[0]) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `Line ${i + 1}: account not found in entity.`);
            }
            if (!aRes.rows[0].is_postable) {
              throw new MizanApiError("VALIDATION_FAILED", `Line ${i + 1}: account is not postable.`);
            }
            if (l.cost_center_id) {
              const ccRes = await tx.query<{ id: string; is_active: boolean }>(
                `SELECT id, is_active FROM public.cost_centers WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
                [aeId, l.cost_center_id]
              );
              if (!ccRes.rows[0]) {
                throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `Line ${i + 1}: cost center not found in entity.`);
              }
              if (!ccRes.rows[0].is_active) {
                throw new MizanApiError("CONFLICT", `Line ${i + 1}: cost center is inactive.`, {
                  conflict_reason: "COST_CENTER_INACTIVE",
                });
              }
            }
            const scopeKey = `${l.fiscal_period_id}|${l.account_id}|${l.cost_center_id ?? "ALL"}`;
            if (seenScopes.has(scopeKey)) {
              throw new MizanApiError(
                "VALIDATION_FAILED",
                `Line ${i + 1}: duplicate budget scope (fiscal_period_id, account_id, cost_center_id).`
              );
            }
            seenScopes.add(scopeKey);
          }

          const budgetId = randomUUID();
          await tx.query(
            `INSERT INTO public.budgets (
               id, accounting_entity_id, code, name, fiscal_year_label, currency_code,
               version_no, status, enforcement_mode, notes, version,
               created_by_user_id, created_by_name, created_by_role, created_at_utc,
               updated_by_user_id, updated_by_name, updated_at_utc
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,'draft',$8,$9,1,$10,$11,$12,$13,$10,$11,$13)`,
            [
              budgetId,
              aeId,
              payload.code,
              payload.name,
              payload.fiscal_year_label ?? "",
              payload.currency_code,
              payload.version_no ?? 1,
              payload.enforcement_mode,
              payload.notes ?? "",
              ctx.actor.user_id,
              ctx.actor.display_name,
              ctx.actor.role_code,
              nowUtcIso,
            ]
          );

          for (let i = 0; i < payload.lines.length; i++) {
            const l = payload.lines[i]!;
            await tx.query(
              `INSERT INTO public.budget_lines (
                 id, accounting_entity_id, budget_id, line_no, fiscal_period_id,
                 account_id, cost_center_id, currency_code, budgeted_minor, notes,
                 created_by_user_id, created_at_utc
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::bigint,$10,$11,$12)`,
              [
                randomUUID(),
                aeId,
                budgetId,
                i + 1,
                l.fiscal_period_id,
                l.account_id,
                l.cost_center_id ?? null,
                payload.currency_code,
                l.budgeted_minor,
                l.notes ?? "",
                ctx.actor.user_id,
                nowUtcIso,
              ]
            );
          }

          await appendE4Audit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "budget.create",
            entityTable: "budgets",
            entityId: budgetId,
            documentNumber: payload.code,
            summary: `Created draft budget ${payload.code} (${payload.name}) with ${payload.lines.length} line(s)`,
            requestId: meta.request_id,
          });

          const createdRes = await tx.query<Record<string, unknown>>(
            `SELECT id, accounting_entity_id, code, name, fiscal_year_label, currency_code,
                    version_no, status, enforcement_mode, notes, version::int AS version,
                    created_at_utc, updated_at_utc
             FROM public.budgets WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, budgetId]
          );
          const createdLinesRes = await tx.query<Record<string, unknown>>(
            `SELECT id, line_no, fiscal_period_id, account_id, cost_center_id, currency_code,
                    budgeted_minor::text, notes
             FROM public.budget_lines WHERE accounting_entity_id = $1 AND budget_id = $2 ORDER BY line_no ASC`,
            [aeId, budgetId]
          );
          const hdr = createdRes.rows[0]!;
          const data = {
            ...hdr,
            created_at_utc: normalizeIsoTs(hdr["created_at_utc"]),
            updated_at_utc: normalizeIsoTs(hdr["updated_at_utc"]),
            lines: createdLinesRes.rows,
          };

          const responseBody = {
            ok: true,
            command_id: commandId,
            resource_id: budgetId,
            result_version: 1,
            operation_state: "CLOUD_POSTED",
            data,
            meta,
          };
          await saveE4Idem(tx, {
            aeId,
            idempotencyKey,
            requestHash,
            resourceId: budgetId,
            actorUserId: ctx.actor.user_id,
            responseBody,
          });
          return { statusCode: 201, body: responseBody };
        }, ctx.actor.user_id);
      } catch (err) {
        mapE4PgError(err);
      }
    },

    async updateBudget({ ctx, commandId, budgetId, idempotencyKey, requestHash, expectedVersion, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const existing = await lookupE4Idem(tx, aeId, idempotencyKey);
          if (existing) {
            assertIdempotencyActorMatches(
              existing.actorPrincipalId ?? extractActorPrincipalIdFromBody(existing.responseBody),
              ctx.actor.user_id
            );
            assertIdempotencyHashMatches({
              storedHash: existing.requestHash,
              incomingHash: requestHash,
              requestHashVersion: existing.requestHashVersion,
            });
            return { statusCode: 200, body: existing.responseBody };
          }

          const bRes = await tx.query<{
            id: string;
            code: string;
            name: string;
            fiscal_year_label: string;
            currency_code: string;
            status: string;
            enforcement_mode: string;
            notes: string;
            version: number;
          }>(
            `SELECT id, code, name, fiscal_year_label, currency_code, status, enforcement_mode, notes, version::int AS version
             FROM public.budgets
             WHERE accounting_entity_id = $1 AND id = $2
             FOR UPDATE`,
            [aeId, budgetId]
          );
          const cur = bRes.rows[0];
          if (!cur) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Budget not found.");
          }
          if (cur.status !== "draft") {
            throw new MizanApiError("CONFLICT", `Cannot modify budget in status '${cur.status}'.`, {
              conflict_reason: "BUDGET_IMMUTABLE_AFTER_APPROVAL",
            });
          }
          if (expectedVersion !== undefined && cur.version !== expectedVersion) {
            throw new MizanApiError("STALE_VERSION", "Budget version mismatch.", {}, cur.version);
          }

          if (payload.lines !== undefined) {
            const seenScopes = new Set<string>();
            for (let i = 0; i < payload.lines.length; i++) {
              const l = payload.lines[i]!;
              const pRes = await tx.query<{ id: string }>(
                `SELECT id FROM public.fiscal_periods WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
                [aeId, l.fiscal_period_id]
              );
              if (!pRes.rows[0]) {
                throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `Line ${i + 1}: fiscal period not found.`);
              }
              const aRes = await tx.query<{ id: string; is_postable: boolean }>(
                `SELECT id, is_postable FROM public.ledger_accounts WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
                [aeId, l.account_id]
              );
              if (!aRes.rows[0] || !aRes.rows[0].is_postable) {
                throw new MizanApiError("VALIDATION_FAILED", `Line ${i + 1}: account must exist and be postable.`);
              }
              if (l.cost_center_id) {
                const ccRes = await tx.query<{ id: string; is_active: boolean }>(
                  `SELECT id, is_active FROM public.cost_centers WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
                  [aeId, l.cost_center_id]
                );
                if (!ccRes.rows[0]) {
                  throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `Line ${i + 1}: cost center not found.`);
                }
                if (!ccRes.rows[0].is_active) {
                  throw new MizanApiError("CONFLICT", `Line ${i + 1}: cost center is inactive.`, {
                    conflict_reason: "COST_CENTER_INACTIVE",
                  });
                }
              }
              const scopeKey = `${l.fiscal_period_id}|${l.account_id}|${l.cost_center_id ?? "ALL"}`;
              if (seenScopes.has(scopeKey)) {
                throw new MizanApiError("VALIDATION_FAILED", `Line ${i + 1}: duplicate budget scope.`);
              }
              seenScopes.add(scopeKey);
            }

            await tx.query(
              `DELETE FROM public.budget_lines WHERE accounting_entity_id = $1 AND budget_id = $2`,
              [aeId, budgetId]
            );
            for (let i = 0; i < payload.lines.length; i++) {
              const l = payload.lines[i]!;
              await tx.query(
                `INSERT INTO public.budget_lines (
                   id, accounting_entity_id, budget_id, line_no, fiscal_period_id,
                   account_id, cost_center_id, currency_code, budgeted_minor, notes,
                   created_by_user_id, created_at_utc
                 ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::bigint,$10,$11,$12)`,
                [
                  randomUUID(),
                  aeId,
                  budgetId,
                  i + 1,
                  l.fiscal_period_id,
                  l.account_id,
                  l.cost_center_id ?? null,
                  cur.currency_code,
                  l.budgeted_minor,
                  l.notes ?? "",
                  ctx.actor.user_id,
                  nowUtcIso,
                ]
              );
            }
          }

          const upd = await tx.query<Record<string, unknown>>(
            `UPDATE public.budgets
             SET name = $3,
                 fiscal_year_label = $4,
                 enforcement_mode = $5,
                 notes = $6,
                 version = version + 1,
                 updated_by_user_id = $7,
                 updated_by_name = $8,
                 updated_at_utc = $9
             WHERE accounting_entity_id = $1 AND id = $2
             RETURNING id, accounting_entity_id, code, name, fiscal_year_label, currency_code,
                       version_no, status, enforcement_mode, notes, version::int AS version,
                       created_at_utc, updated_at_utc`,
            [
              aeId,
              budgetId,
              payload.name ?? cur.name,
              payload.fiscal_year_label ?? cur.fiscal_year_label,
              payload.enforcement_mode ?? cur.enforcement_mode,
              payload.notes ?? cur.notes,
              ctx.actor.user_id,
              ctx.actor.display_name,
              nowUtcIso,
            ]
          );
          const hdr = upd.rows[0]!;
          const linesRes = await tx.query<Record<string, unknown>>(
            `SELECT id, line_no, fiscal_period_id, account_id, cost_center_id, currency_code,
                    budgeted_minor::text, notes
             FROM public.budget_lines WHERE accounting_entity_id = $1 AND budget_id = $2 ORDER BY line_no ASC`,
            [aeId, budgetId]
          );

          await appendE4Audit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "budget.update",
            entityTable: "budgets",
            entityId: budgetId,
            documentNumber: cur.code,
            summary: `Updated draft budget ${cur.code}`,
            requestId: meta.request_id,
          });

          const responseBody = {
            ok: true,
            command_id: commandId,
            resource_id: budgetId,
            result_version: Number(hdr["version"]),
            operation_state: "CLOUD_POSTED",
            data: {
              ...hdr,
              created_at_utc: normalizeIsoTs(hdr["created_at_utc"]),
              updated_at_utc: normalizeIsoTs(hdr["updated_at_utc"]),
              lines: linesRes.rows,
            },
            meta,
          };
          await saveE4Idem(tx, {
            aeId,
            idempotencyKey,
            requestHash,
            resourceId: budgetId,
            actorUserId: ctx.actor.user_id,
            responseBody,
          });
          return { statusCode: 200, body: responseBody };
        }, ctx.actor.user_id);
      } catch (err) {
        mapE4PgError(err);
      }
    },

    async approveBudget({ ctx, commandId, budgetId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const existing = await lookupE4Idem(tx, aeId, idempotencyKey);
          if (existing) {
            assertIdempotencyActorMatches(
              existing.actorPrincipalId ?? extractActorPrincipalIdFromBody(existing.responseBody),
              ctx.actor.user_id
            );
            assertIdempotencyHashMatches({
              storedHash: existing.requestHash,
              incomingHash: requestHash,
              requestHashVersion: existing.requestHashVersion,
            });
            return { statusCode: 200, body: existing.responseBody };
          }

          const bRes = await tx.query<{ id: string; code: string; status: string }>(
            `SELECT id, code, status
             FROM public.budgets
             WHERE accounting_entity_id = $1 AND id = $2
             FOR UPDATE`,
            [aeId, budgetId]
          );
          const cur = bRes.rows[0];
          if (!cur) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Budget not found.");
          }
          if (cur.status !== "draft") {
            throw new MizanApiError("CONFLICT", `Budget cannot be approved from status '${cur.status}'.`, {
              conflict_reason: cur.status === "locked" ? "BUDGET_LOCKED" : "BUDGET_ALREADY_APPROVED",
            });
          }

          await tx.query<{ id: string }>(
            `SELECT id
             FROM public.budget_lines
             WHERE accounting_entity_id = $1 AND budget_id = $2
             ORDER BY id ASC
             FOR UPDATE`,
            [aeId, budgetId]
          );

          const cntRes = await tx.query<{ cnt: number }>(
            `SELECT COUNT(*)::int AS cnt FROM public.budget_lines WHERE accounting_entity_id = $1 AND budget_id = $2`,
            [aeId, budgetId]
          );
          if ((cntRes.rows[0]?.cnt ?? 0) < 1) {
            throw new MizanApiError("VALIDATION_FAILED", "Budget must contain at least one line before approval.");
          }

          const upd = await tx.query<Record<string, unknown>>(
            `UPDATE public.budgets
             SET status = 'approved',
                 version = version + 1,
                 updated_by_user_id = $3,
                 updated_by_name = $4,
                 updated_at_utc = $5,
                 approved_by_user_id = $3,
                 approved_by_name = $4,
                 approved_at_utc = $5
             WHERE accounting_entity_id = $1 AND id = $2
             RETURNING id, accounting_entity_id, code, name, fiscal_year_label, currency_code,
                       version_no, status, enforcement_mode, notes, version::int AS version,
                       created_at_utc, updated_at_utc, approved_by_user_id, approved_by_name, approved_at_utc`,
            [aeId, budgetId, ctx.actor.user_id, ctx.actor.display_name, nowUtcIso]
          );
          const hdr = upd.rows[0]!;

          await appendE4Audit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "budget.approve",
            entityTable: "budgets",
            entityId: budgetId,
            documentNumber: cur.code,
            summary: `Approved budget ${cur.code}${payload.reason ? `: ${payload.reason}` : ""}`,
            requestId: meta.request_id,
          });

          const responseBody = {
            ok: true,
            command_id: commandId,
            resource_id: budgetId,
            result_version: Number(hdr["version"]),
            operation_state: "CLOUD_POSTED",
            data: {
              ...hdr,
              created_at_utc: normalizeIsoTs(hdr["created_at_utc"]),
              updated_at_utc: normalizeIsoTs(hdr["updated_at_utc"]),
              approved_at_utc: normalizeIsoTs(hdr["approved_at_utc"]),
            },
            meta,
          };
          await saveE4Idem(tx, {
            aeId,
            idempotencyKey,
            requestHash,
            resourceId: budgetId,
            actorUserId: ctx.actor.user_id,
            responseBody,
          });
          return { statusCode: 200, body: responseBody };
        }, ctx.actor.user_id);
      } catch (err) {
        mapE4PgError(err);
      }
    },

    async lockBudget({ ctx, commandId, budgetId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const existing = await lookupE4Idem(tx, aeId, idempotencyKey);
          if (existing) {
            assertIdempotencyActorMatches(
              existing.actorPrincipalId ?? extractActorPrincipalIdFromBody(existing.responseBody),
              ctx.actor.user_id
            );
            assertIdempotencyHashMatches({
              storedHash: existing.requestHash,
              incomingHash: requestHash,
              requestHashVersion: existing.requestHashVersion,
            });
            return { statusCode: 200, body: existing.responseBody };
          }

          const bRes = await tx.query<{ id: string; code: string; status: string }>(
            `SELECT id, code, status
             FROM public.budgets
             WHERE accounting_entity_id = $1 AND id = $2
             FOR UPDATE`,
            [aeId, budgetId]
          );
          const cur = bRes.rows[0];
          if (!cur) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Budget not found.");
          }
          if (cur.status !== "approved") {
            throw new MizanApiError("CONFLICT", `Budget must be approved before locking (current='${cur.status}').`, {
              conflict_reason: cur.status === "locked" ? "BUDGET_ALREADY_LOCKED" : "BUDGET_MUST_BE_APPROVED_BEFORE_LOCK",
            });
          }

          const upd = await tx.query<Record<string, unknown>>(
            `UPDATE public.budgets
             SET status = 'locked',
                 version = version + 1,
                 updated_by_user_id = $3,
                 updated_by_name = $4,
                 updated_at_utc = $5,
                 locked_by_user_id = $3,
                 locked_by_name = $4,
                 locked_at_utc = $5
             WHERE accounting_entity_id = $1 AND id = $2
             RETURNING id, accounting_entity_id, code, name, fiscal_year_label, currency_code,
                       version_no, status, enforcement_mode, notes, version::int AS version,
                       created_at_utc, updated_at_utc, approved_by_user_id, approved_by_name, approved_at_utc,
                       locked_by_user_id, locked_by_name, locked_at_utc`,
            [aeId, budgetId, ctx.actor.user_id, ctx.actor.display_name, nowUtcIso]
          );
          const hdr = upd.rows[0]!;

          await appendE4Audit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "budget.lock",
            entityTable: "budgets",
            entityId: budgetId,
            documentNumber: cur.code,
            summary: `Locked budget ${cur.code}${payload.reason ? `: ${payload.reason}` : ""}`,
            requestId: meta.request_id,
          });

          const responseBody = {
            ok: true,
            command_id: commandId,
            resource_id: budgetId,
            result_version: Number(hdr["version"]),
            operation_state: "CLOUD_POSTED",
            data: {
              ...hdr,
              created_at_utc: normalizeIsoTs(hdr["created_at_utc"]),
              updated_at_utc: normalizeIsoTs(hdr["updated_at_utc"]),
              approved_at_utc: hdr["approved_at_utc"] ? normalizeIsoTs(hdr["approved_at_utc"]) : null,
              locked_at_utc: normalizeIsoTs(hdr["locked_at_utc"]),
            },
            meta,
          };
          await saveE4Idem(tx, {
            aeId,
            idempotencyKey,
            requestHash,
            resourceId: budgetId,
            actorUserId: ctx.actor.user_id,
            responseBody,
          });
          return { statusCode: 200, body: responseBody };
        }, ctx.actor.user_id);
      } catch (err) {
        mapE4PgError(err);
      }
    },
  };
}
