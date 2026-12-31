import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient } from "../src/api/mizanApiClient";
import { ApprovalWorkflowsView } from "../src/components/governance/ApprovalWorkflowsView";
import { computeCanonicalRequestHashV1, createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";

const AE_ID="11111111-1111-4111-8111-111111111111";
const ownerContext={...createEmptyTenantContext(),accountingEntityId:AE_ID,actorRoleCode:"owner" as const,
  actorPermissions:["approval_workflow.read","approval_workflow.create","approval_workflow.update","approval_workflow.activate","approval_workflow.deactivate"]};
const viewerContext={...ownerContext,actorRoleCode:"viewer" as const,actorPermissions:["approval_workflow.read"]};
const client=new MizanWebApiClient({baseUrl:"https://api.mizan.test",bearerToken:"m50-token",
  allowedOrigins:["https://api.mizan.test"],isOnline:()=>true,
  fetchImpl:async()=>new Response(JSON.stringify({ok:true,data:{accounting_entity_id:AE_ID,items:[]}}),
    {status:200,headers:{"content-type":"application/json"}})});

test("M50 workflow management renders real bilingual Online-Only Light/Dark UI and permission-gated creation",()=>{
  const en=renderToStaticMarkup(React.createElement(ApprovalWorkflowsView,{locale:"en",isOnline:true,tenantContext:ownerContext,apiClient:client}));
  assert.match(en,/data-testid="approval-workflows-view"/);
  assert.match(en,/Multi-stage approval workflows/);
  assert.match(en,/data-testid="approval-workflow-save"/);
  assert.match(en,/dark:bg-slate-900/);
  assert.match(en,/bg-white/);
  const ar=renderToStaticMarkup(React.createElement(ApprovalWorkflowsView,{locale:"ar",isOnline:true,tenantContext:ownerContext,apiClient:client}));
  assert.match(ar,/إدارة سلاسل الاعتماد متعددة المراحل/);
  assert.match(ar,/إضافة مرحلة/);
  const viewer=renderToStaticMarkup(React.createElement(ApprovalWorkflowsView,{locale:"en",isOnline:true,tenantContext:viewerContext,apiClient:client}));
  assert.match(viewer,/data-testid="approval-workflows-view"/);
  assert.equal(viewer.includes('data-testid="approval-workflow-save"'),false);
  const offline=renderToStaticMarkup(React.createElement(ApprovalWorkflowsView,{locale:"en",isOnline:false,tenantContext:ownerContext,apiClient:client}));
  const save=offline.match(/<button[^>]*data-testid="approval-workflow-save"[^>]*>/)?.[0]??"";
  assert.match(save,/disabled/);
  assert.equal(offline.includes("localStorage"),false);
  assert.equal(offline.includes("indexedDB"),false);
});

test("M50 API client sends tenant-scoped workflow routes, idempotency and mandatory expected_version",async()=>{
  const calls:Array<{url:string;method:string;headers:Headers;body:string}>=[];
  const fetchImpl:typeof fetch=async(input,init)=>{
    calls.push({url:typeof input==="string"?input:input.toString(),method:init?.method??"GET",headers:new Headers(init?.headers),body:typeof init?.body==="string"?init.body:""});
    return new Response(JSON.stringify({ok:true,data:{id:"workflow-id",version:2,is_active:true,steps:[]}}),
      {status:200,headers:{"content-type":"application/json"}});
  };
  const api=new MizanWebApiClient({baseUrl:"https://api.mizan.test",bearerToken:"token",
    allowedOrigins:["https://api.mizan.test"],isOnline:()=>true,fetchImpl});
  await api.listApprovalWorkflows(AE_ID);
  await api.createApprovalWorkflow(AE_ID,{workflow_code:"WF-01",document_type:"expense_claim",min_amount_minor:"0",steps:[{required_role_code:"owner"}]});
  await api.updateApprovalWorkflow(AE_ID,"workflow-id",{expected_version:1,workflow_code:"WF-01",document_type:"expense_claim",min_amount_minor:"0",steps:[{required_role_code:"admin"}]});
  await api.setApprovalWorkflowActive(AE_ID,"workflow-id",2,true);
  await api.setApprovalWorkflowActive(AE_ID,"workflow-id",3,false);
  assert.equal(calls.length,5);
  assert.ok(calls[0]!.url.endsWith(`/api/v1/entities/${AE_ID}/approval-workflows`));
  assert.equal(calls[1]!.method,"POST");
  assert.equal(calls[2]!.method,"PATCH");
  assert.equal(calls[3]!.url.endsWith("/activate"),true);
  assert.equal(calls[4]!.url.endsWith("/deactivate"),true);
  for(const call of calls.slice(1))assert.ok(call.headers.get("Idempotency-Key"));
  assert.equal(JSON.parse(calls[2]!.body).expected_version,1);
  assert.equal(JSON.parse(calls[3]!.body).expected_version,2);
  assert.equal(JSON.parse(calls[4]!.body).expected_version,3);
  // The server hashes expected_version on update/activate/deactivate; a mismatch is HTTP 422.
  for(const call of calls.slice(2)){
    const body=JSON.parse(call.body);
    assert.equal(call.headers.get("X-Request-Hash"),await computeCanonicalRequestHashV1({
      method:call.method,path:new URL(call.url).pathname,accountingEntityId:AE_ID,payload:body,expectedVersion:body.expected_version}));
  }
});
