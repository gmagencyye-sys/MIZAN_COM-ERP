import type { Context, Hono } from "hono";
import { computeCanonicalRequestHash, verifyOptionalClientRequestHash } from "../contracts/canonical-hash.js";
import { createCommandEnvelopeSchema } from "../contracts/command-envelope.js";
import { MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";
import { CreateBomPayloadSchema, DeactivateBomPayloadSchema, UpdateBomPayloadSchema } from "../contracts/bom-schemas.js";
import type { MizanPersistencePort } from "../db/persistence-port.js";
import type { MizanBomPersistencePort } from "../db/bom-port.js";
import { assertPermission, hasPermission } from "../security/permissions.js";
import { authenticateAndResolveContext, type MembershipStore, type TokenVerifier } from "../security/trusted-context.js";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function uuid(v:string,n:string):string { if(!UUID.test(v)) throw new MizanApiError("VALIDATION_FAILED",`Invalid ${n} UUID.`); return v; }
function portOf(p:MizanPersistencePort):MizanBomPersistencePort { if(!p.bom) throw new MizanApiError("DEPENDENCY_UNAVAILABLE","BOM PostgreSQL persistence is not configured."); return p.bom; }
async function command(c:Context,schema:typeof CreateBomPayloadSchema|typeof UpdateBomPayloadSchema|typeof DeactivateBomPayloadSchema,method:"POST"|"PATCH",path:string,aeId:string,key:(c:Context)=>string){
  const idempotencyKey=key(c); const raw:unknown=await c.req.json().catch(()=>null);
  const parsed=createCommandEnvelopeSchema(schema).safeParse(raw);
  if(!parsed.success) throw new MizanApiError("VALIDATION_FAILED","Invalid BOM command envelope.",{field_errors:parsed.error.issues.map(i=>({path:i.path.map(String).join("."),code:i.code,message:i.message}))});
  if(parsed.data.execution_mode!=="CLOUD_LINKED_ONLINE_CENTRAL") throw new MizanApiError("CONFLICT","M42 BOM is online-only.",{conflict_reason:"OFFLINE_DRAFT_FORBIDDEN"});
  const payload=parsed.data.payload;
  const {requestHash}=computeCanonicalRequestHash({method,path,accountingEntityId:aeId,payload});
  verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"),requestHash);
  return {idempotencyKey,requestHash,payload,commandId:parsed.data.command_id};
}
export function registerBomRoutes(deps:{app:Hono;tokenVerifier:TokenVerifier;membershipStore:MembershipStore;persistence:MizanPersistencePort;buildMeta:(c:Context)=>ResponseMeta;requireIdempotencyKeyHeader:(c:Context)=>string}):void{
  const {app,tokenVerifier,membershipStore,persistence,buildMeta,requireIdempotencyKeyHeader}=deps;
  async function auth(c:Context){const aeId=uuid(c.req.param("aeId")??"","aeId");const ctx=await authenticateAndResolveContext({authorizationHeader:c.req.header("Authorization"),accountingEntityId:aeId,tokenVerifier,membershipStore});return {aeId,ctx,port:portOf(persistence)};}
  app.get("/api/v1/entities/:aeId/boms/lookup-options",async c=>{const meta=buildMeta(c);const {aeId,ctx,port}=await auth(c);if(!hasPermission(ctx.actor.role_code,"bom.create")&&!hasPermission(ctx.actor.role_code,"bom.update"))throw new MizanApiError("FORBIDDEN","BOM lookup options require bom.create or bom.update.");return c.json({ok:true,data:await port.lookupOptions(aeId),meta},200);});
  app.get("/api/v1/entities/:aeId/boms",async c=>{const meta=buildMeta(c);const {aeId,ctx,port}=await auth(c);assertPermission(ctx.actor.role_code,"bom.read");const active=c.req.query("is_active");if(active!==undefined&&active!=="true"&&active!=="false")throw new MizanApiError("VALIDATION_FAILED","is_active must be true or false.");const finished=c.req.query("finished_item_id");if(finished)uuid(finished,"finished_item_id");return c.json({ok:true,data:{items:await port.list(aeId,{is_active:active===undefined?undefined:active==="true",finished_item_id:finished,search:c.req.query("search")})},meta},200);});
  app.get("/api/v1/entities/:aeId/boms/:bomId",async c=>{const meta=buildMeta(c);const {aeId,ctx,port}=await auth(c);assertPermission(ctx.actor.role_code,"bom.read");const bom=await port.get(aeId,uuid(c.req.param("bomId")??"","bomId"));if(!bom)throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","BOM not found.");return c.json({ok:true,data:{bom},meta},200);});
  app.post("/api/v1/entities/:aeId/boms",async c=>{const meta=buildMeta(c);const {aeId,ctx,port}=await auth(c);assertPermission(ctx.actor.role_code,"bom.create");const cmd=await command(c,CreateBomPayloadSchema,"POST",`/api/v1/entities/${aeId}/boms`,aeId,requireIdempotencyKeyHeader);const result=await port.create({ctx,requestId:meta.request_id,idempotencyKey:cmd.idempotencyKey,requestHash:cmd.requestHash,payload:cmd.payload});return c.json({ok:true,data:{bom:result.bom},meta},result.created?201:200);});
  app.patch("/api/v1/entities/:aeId/boms/:bomId",async c=>{const meta=buildMeta(c);const {aeId,ctx,port}=await auth(c);assertPermission(ctx.actor.role_code,"bom.update");const bomId=uuid(c.req.param("bomId")??"","bomId");const cmd=await command(c,UpdateBomPayloadSchema,"PATCH",`/api/v1/entities/${aeId}/boms/${bomId}`,aeId,requireIdempotencyKeyHeader);const bom=await port.update({ctx,requestId:meta.request_id,idempotencyKey:cmd.idempotencyKey,requestHash:cmd.requestHash,bomId,payload:cmd.payload});return c.json({ok:true,data:{bom},meta},200);});
  app.post("/api/v1/entities/:aeId/boms/:bomId/deactivate",async c=>{const meta=buildMeta(c);const {aeId,ctx,port}=await auth(c);assertPermission(ctx.actor.role_code,"bom.deactivate");const bomId=uuid(c.req.param("bomId")??"","bomId");const cmd=await command(c,DeactivateBomPayloadSchema,"POST",`/api/v1/entities/${aeId}/boms/${bomId}/deactivate`,aeId,requireIdempotencyKeyHeader);const bom=await port.deactivate({ctx,requestId:meta.request_id,idempotencyKey:cmd.idempotencyKey,requestHash:cmd.requestHash,bomId,reason:cmd.payload.deactivation_reason});return c.json({ok:true,data:{bom},meta},200);});
}
