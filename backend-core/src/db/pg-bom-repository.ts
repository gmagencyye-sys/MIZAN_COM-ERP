import { randomUUID } from "node:crypto";
import { assertInt64Range } from "../accounting/money-engine.js";
import { MizanApiError } from "../contracts/error-catalog.js";
import { appendAudit, lookupIdempotencyInTx, saveIdempotencyInTx, type PgTxClient } from "./pg-p2p-helpers.js";
import { withTenantAppTransaction, type PgSessionRunner } from "./pg-repository.js";
import type { BomCreateInput, BomLookupOptions, BomRecord, BomUpdateInput, MizanBomPersistencePort } from "./bom-port.js";

interface HeaderRow {
  id: string; accounting_entity_id: string; bom_code: string; finished_item_id: string;
  output_qty_scaled: string; unit_scale: number; is_active: boolean; version_number: number;
  supersedes_bom_header_id: string | null; effective_from: string | null; effective_to: string | null;
  notes: string | null; deactivation_reason: string | null; deactivated_at_utc: unknown;
  created_at_utc: unknown; updated_at_utc: unknown;
}
interface LineRow { component_item_id: string; line_no: number; required_qty_scaled: string; unit_scale: number; }
function mapDate(v: unknown): string | null { if (v == null) return null; return v instanceof Date ? v.toISOString().slice(0,10) : String(v).slice(0,10); }
function mapTs(v: unknown): string { return v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString(); }
function mapHeader(row: HeaderRow, lines: readonly LineRow[]): BomRecord {
  return {
    id: row.id, accounting_entity_id: row.accounting_entity_id, bom_code: row.bom_code,
    finished_item_id: row.finished_item_id, output_qty_scaled: assertInt64Range(BigInt(row.output_qty_scaled)).toString(),
    unit_scale: row.unit_scale, is_active: row.is_active, version_number: row.version_number,
    supersedes_bom_header_id: row.supersedes_bom_header_id, effective_from: mapDate(row.effective_from),
    effective_to: mapDate(row.effective_to), notes: row.notes, deactivation_reason: row.deactivation_reason,
    deactivated_at_utc: row.deactivated_at_utc ? mapTs(row.deactivated_at_utc) : null,
    created_at_utc: mapTs(row.created_at_utc), updated_at_utc: mapTs(row.updated_at_utc),
    lines: lines.map((l) => ({ component_item_id: l.component_item_id, line_no: l.line_no,
      required_qty_scaled: assertInt64Range(BigInt(l.required_qty_scaled)).toString(), unit_scale: l.unit_scale })),
  };
}
async function loadBom(tx: PgTxClient, aeId: string, id: string): Promise<BomRecord | null> {
  const h = await tx.query<HeaderRow>("SELECT * FROM public.bom_headers WHERE accounting_entity_id=$1 AND id=$2", [aeId,id]);
  const row = h.rows[0]; if (!row) return null;
  const l = await tx.query<LineRow>("SELECT component_item_id,line_no,required_qty_scaled::text,unit_scale FROM public.bom_lines WHERE accounting_entity_id=$1 AND bom_header_id=$2 ORDER BY line_no", [aeId,id]);
  return mapHeader(row,l.rows);
}
function conflict(message: string, reason: string): MizanApiError { return new MizanApiError("CONFLICT",message,{conflict_reason:reason}); }
function checkQuantities(payload: { output_qty_scaled?: string; lines?: readonly {required_qty_scaled:string}[] }): void {
  if (payload.output_qty_scaled !== undefined) assertInt64Range(BigInt(payload.output_qty_scaled));
  for (const line of payload.lines ?? []) assertInt64Range(BigInt(line.required_qty_scaled));
}
async function assertNoBomCycle(tx: PgTxClient, aeId: string, finishedItemId: string, componentIds: readonly string[], currentBomId?: string): Promise<void> {
  for (const componentId of componentIds) {
    if (componentId === finishedItemId) throw new MizanApiError("VALIDATION_FAILED","A BOM cannot contain its own finished item.",{conflict_reason:"BOM_SELF_COMPONENT"});
    const r = await tx.query<{cycle:boolean}>(`WITH RECURSIVE walk(node,path) AS (
      SELECT $2::uuid, ARRAY[$2::uuid]
      UNION ALL
      SELECT l.component_item_id, w.path || l.component_item_id
      FROM walk w
      JOIN public.bom_headers h ON h.accounting_entity_id=$1 AND h.finished_item_id=w.node AND h.is_active=true
      JOIN public.bom_lines l ON l.accounting_entity_id=h.accounting_entity_id AND l.bom_header_id=h.id
      WHERE ($3::uuid IS NULL OR h.id <> $3::uuid)
        AND NOT l.component_item_id = ANY(w.path)
    )
    SELECT EXISTS(SELECT 1 FROM walk WHERE node=$4::uuid) AS cycle`,[aeId,componentId,currentBomId ?? null,finishedItemId]);
    if (r.rows[0]?.cycle) throw new MizanApiError("VALIDATION_FAILED","BOM component graph contains a cycle.",{conflict_reason:"BOM_CYCLE"});
  }
}
export function createPgBomPersistencePort(runner: PgSessionRunner): MizanBomPersistencePort {
  return {
    async lookupOptions(aeId): Promise<BomLookupOptions> {
      return withTenantAppTransaction(runner,aeId,async tx=>{
        const [items,boms]=await Promise.all([
          tx.query<{id:string;sku:string;name:string;uom_id:string}>("SELECT id,sku,name,uom_id FROM public.items WHERE accounting_entity_id=$1 AND is_active=true ORDER BY sku LIMIT 1000",[aeId]),
          tx.query<{id:string;bom_code:string;version_number:number;finished_item_id:string}>("SELECT id,bom_code,version_number,finished_item_id FROM public.bom_headers WHERE accounting_entity_id=$1 ORDER BY bom_code,version_number DESC LIMIT 1000",[aeId])
        ]);
        return {items:items.rows,boms:boms.rows};
      });
    },
    async list(aeId,filters) {
      return withTenantAppTransaction(runner,aeId,async tx=>{
        const h=await tx.query<HeaderRow>(`SELECT * FROM public.bom_headers
          WHERE accounting_entity_id=$1 AND ($2::boolean IS NULL OR is_active=$2)
          AND ($3::uuid IS NULL OR finished_item_id=$3)
          AND ($4::text IS NULL OR bom_code ILIKE '%' || $4 || '%')
          ORDER BY bom_code,version_number DESC LIMIT 500`,[aeId,filters.is_active ?? null,filters.finished_item_id ?? null,filters.search ?? null]);
        const out: BomRecord[]=[];
        for(const row of h.rows){ const l=await tx.query<LineRow>("SELECT component_item_id,line_no,required_qty_scaled::text,unit_scale FROM public.bom_lines WHERE accounting_entity_id=$1 AND bom_header_id=$2 ORDER BY line_no",[aeId,row.id]); out.push(mapHeader(row,l.rows)); }
        return out;
      });
    },
    async get(aeId,bomId) { return withTenantAppTransaction(runner,aeId,tx=>loadBom(tx,aeId,bomId)); },
    async create(params) {
      const {ctx,requestId,idempotencyKey,requestHash,payload}=params; checkQuantities(payload);
      return withTenantAppTransaction(runner,ctx.entity.accounting_entity_id,async tx=>{
        const replay=await lookupIdempotencyInTx(tx,ctx.entity.accounting_entity_id,idempotencyKey,requestHash,ctx.actor.user_id);
        if(replay){ const data=replay.body["data"] as {bom?:BomRecord}|undefined; if(data?.bom) return {created:false,bom:data.bom}; }
        const id=randomUUID();
        let version=1;
        if(payload.supersedes_bom_header_id){
          const prior=await tx.query<{version_number:number;finished_item_id:string;is_active:boolean}>(`SELECT version_number,finished_item_id,is_active FROM public.bom_headers WHERE accounting_entity_id=$1 AND id=$2 FOR UPDATE`,[ctx.entity.accounting_entity_id,payload.supersedes_bom_header_id]);
          if(!prior.rows[0] || prior.rows[0].finished_item_id!==payload.finished_item_id) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","Superseded BOM not found for this finished item.");
          version=prior.rows[0].version_number+1;
        }
        await assertNoBomCycle(tx,ctx.entity.accounting_entity_id,payload.finished_item_id,payload.lines.map(l=>l.component_item_id));
        await tx.query(`INSERT INTO public.bom_headers
          (id,accounting_entity_id,bom_code,finished_item_id,output_qty_scaled,unit_scale,is_active,version_number,supersedes_bom_header_id,effective_from,effective_to,notes,idempotency_key,created_by_user_id,updated_by_user_id)
          VALUES($1,$2,$3,$4,$5::bigint,$6,true,$7,$8,$9,$10,$11,$12,$13,$13)`,
          [id,ctx.entity.accounting_entity_id,payload.bom_code,payload.finished_item_id,payload.output_qty_scaled,payload.unit_scale,version,payload.supersedes_bom_header_id ?? null,payload.effective_from ?? null,payload.effective_to ?? null,payload.notes ?? null,idempotencyKey,ctx.actor.user_id]);
        for(const line of payload.lines) await tx.query(`INSERT INTO public.bom_lines(accounting_entity_id,bom_header_id,component_item_id,line_no,required_qty_scaled,unit_scale)
          VALUES($1,$2,$3,$4,$5::bigint,$6)`,[ctx.entity.accounting_entity_id,id,line.component_item_id,line.line_no,line.required_qty_scaled,line.unit_scale]);
        const bom=await loadBom(tx,ctx.entity.accounting_entity_id,id); if(!bom) throw new Error("BOM_CREATE_READBACK_FAILED");
        await appendAudit(tx,{aeId:ctx.entity.accounting_entity_id,siteId:null,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:"bom.create",entityTable:"bom_headers",entityId:id,documentNumber:bom.bom_code,summary:"Created BOM structure",requestId});
        await saveIdempotencyInTx(tx,ctx.entity.accounting_entity_id,idempotencyKey,requestHash,id,{ok:true,data:{bom}},ctx.actor.user_id);
        return {created:true,bom};
      },ctx.actor.user_id);
    },
    async update(params) {
      const {ctx,requestId,idempotencyKey,requestHash,bomId,payload}=params; checkQuantities(payload);
      return withTenantAppTransaction(runner,ctx.entity.accounting_entity_id,async tx=>{
        const replay=await lookupIdempotencyInTx(tx,ctx.entity.accounting_entity_id,idempotencyKey,requestHash,ctx.actor.user_id);
        if(replay){ const data=replay.body["data"] as {bom?:BomRecord}|undefined; if(data?.bom) return data.bom; }
        const current=await tx.query<HeaderRow>("SELECT * FROM public.bom_headers WHERE accounting_entity_id=$1 AND id=$2 FOR UPDATE",[ctx.entity.accounting_entity_id,bomId]);
        const row=current.rows[0]; if(!row) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","BOM not found.");
        if(!row.is_active) throw conflict("Inactive BOM versions are frozen; create a superseding version.","BOM_FROZEN");
        const production=await tx.query("SELECT 1 FROM public.production_orders WHERE accounting_entity_id=$1 AND bom_header_id=$2 LIMIT 1",[ctx.entity.accounting_entity_id,bomId]);
        if(production.rows.length) throw conflict("BOM referenced by a production order is frozen; create a superseding version.","BOM_IN_USE");
        const lines=payload.lines ?? (await tx.query<LineRow>("SELECT component_item_id,line_no,required_qty_scaled::text,unit_scale FROM public.bom_lines WHERE accounting_entity_id=$1 AND bom_header_id=$2 ORDER BY line_no",[ctx.entity.accounting_entity_id,bomId])).rows;
        await assertNoBomCycle(tx,ctx.entity.accounting_entity_id,row.finished_item_id,lines.map(l=>l.component_item_id),bomId);
        await tx.query(`UPDATE public.bom_headers SET bom_code=COALESCE($3,bom_code),output_qty_scaled=COALESCE($4::bigint,output_qty_scaled),unit_scale=COALESCE($5,unit_scale),effective_from=$6,effective_to=$7,notes=$8,updated_by_user_id=$9,updated_at_utc=now() WHERE accounting_entity_id=$1 AND id=$2`,
          [ctx.entity.accounting_entity_id,bomId,payload.bom_code ?? null,payload.output_qty_scaled ?? null,payload.unit_scale ?? null,payload.effective_from ?? row.effective_from,payload.effective_to ?? row.effective_to,payload.notes ?? row.notes,ctx.actor.user_id]);
        if(payload.lines){ await tx.query("DELETE FROM public.bom_lines WHERE accounting_entity_id=$1 AND bom_header_id=$2",[ctx.entity.accounting_entity_id,bomId]); for(const line of payload.lines) await tx.query("INSERT INTO public.bom_lines(accounting_entity_id,bom_header_id,component_item_id,line_no,required_qty_scaled,unit_scale) VALUES($1,$2,$3,$4,$5::bigint,$6)",[ctx.entity.accounting_entity_id,bomId,line.component_item_id,line.line_no,line.required_qty_scaled,line.unit_scale]); }
        const bom=await loadBom(tx,ctx.entity.accounting_entity_id,bomId); if(!bom) throw new Error("BOM_UPDATE_READBACK_FAILED");
        await appendAudit(tx,{aeId:ctx.entity.accounting_entity_id,siteId:null,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:"bom.update",entityTable:"bom_headers",entityId:bomId,documentNumber:bom.bom_code,summary:"Updated BOM structure",requestId});
        await saveIdempotencyInTx(tx,ctx.entity.accounting_entity_id,idempotencyKey,requestHash,bomId,{ok:true,data:{bom}},ctx.actor.user_id);
        return bom;
      },ctx.actor.user_id);
    },
    async deactivate(params) {
      const {ctx,requestId,idempotencyKey,requestHash,bomId,reason}=params;
      return withTenantAppTransaction(runner,ctx.entity.accounting_entity_id,async tx=>{
        const replay=await lookupIdempotencyInTx(tx,ctx.entity.accounting_entity_id,idempotencyKey,requestHash,ctx.actor.user_id);
        if(replay){ const data=replay.body["data"] as {bom?:BomRecord}|undefined; if(data?.bom) return data.bom; }
        const row=await tx.query<HeaderRow>("SELECT * FROM public.bom_headers WHERE accounting_entity_id=$1 AND id=$2 FOR UPDATE",[ctx.entity.accounting_entity_id,bomId]);
        if(!row.rows[0]) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","BOM not found.");
        if(!row.rows[0].is_active) throw conflict("BOM is already inactive.","BOM_ALREADY_INACTIVE");
        await tx.query("UPDATE public.bom_headers SET is_active=false,deactivation_reason=$3,deactivated_by_user_id=$4,deactivated_at_utc=now(),updated_by_user_id=$4,updated_at_utc=now() WHERE accounting_entity_id=$1 AND id=$2",[ctx.entity.accounting_entity_id,bomId,reason,ctx.actor.user_id]);
        const bom=await loadBom(tx,ctx.entity.accounting_entity_id,bomId); if(!bom) throw new Error("BOM_DEACTIVATE_READBACK_FAILED");
        await appendAudit(tx,{aeId:ctx.entity.accounting_entity_id,siteId:null,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:"bom.deactivate",entityTable:"bom_headers",entityId:bomId,documentNumber:bom.bom_code,summary:"Deactivated BOM: "+reason,requestId});
        await saveIdempotencyInTx(tx,ctx.entity.accounting_entity_id,idempotencyKey,requestHash,bomId,{ok:true,data:{bom}},ctx.actor.user_id);
        return bom;
      },ctx.actor.user_id);
    }
  };
}
