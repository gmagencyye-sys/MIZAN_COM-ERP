import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MizanWebApiClient, type EntityContextData } from "../src/api/mizanApiClient";
import { BomView } from "../src/components/e4/BomView";
import { getDictionary } from "../src/domain/i18n";
import { createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";
const dir=dirname(fileURLToPath(import.meta.url));
const AE="11111111-1111-4111-8111-111111111111";
const tenant={...createEmptyTenantContext(),accountingEntityId:AE};
function entity(permissions:readonly string[]):EntityContextData{return{
 accounting_entity_id:AE,accounting_entity_name:"M42 Test",workspace_id:"22222222-2222-4222-8222-222222222222",
 legal_entity_id:null,legal_entity_name:null,country_code:null,base_currency:null,currencies:[],sites:[],fiscal_periods:[],tax_rates:[],ledger_accounts:[],cash_accounts:[],bank_accounts:[],uoms:[],posting_maps:{},
 actor:{user_id:"77777777-7777-4777-8777-777777777777",username:"m42-test",display_name:"M42 Test",role_code:"owner",permissions}
};}
const client=new MizanWebApiClient({baseUrl:"https://api.test.mizancom.example",windowOrigin:"https://app.test.mizancom.example",allowedOrigins:["https://api.test.mizancom.example"],bearerToken:"test-token",isOnline:()=>true,fetchImpl:async()=>new Response(JSON.stringify({ok:true,data:{items:[]}}),{status:200})});
test("M42 Web remains isolated, Online-Only and uses BigInt string quantities",()=>{
 const src=readFileSync(resolve(dir,"../src/components/e4/BomView.tsx"),"utf8");
 assert.equal(src.includes("backend-core"),false);
 assert.equal(/\bNumber\s*\(/.test(src),false,"BOM quantities must never pass through Number()");
 assert.ok(src.includes("BigInt("));
 assert.ok(src.includes("isOnline"));
 assert.ok(src.includes("bom.read"));
});
test("M42 hides view without bom.read and renders bilingual RTL controls for authorized roles",()=>{
 const denied=renderToStaticMarkup(React.createElement(BomView,{locale:"ar",dict:getDictionary("ar"),isOnline:true,tenantContext:tenant,entityContext:entity(["item.read"]),apiClient:client}));
 assert.equal(denied.includes('data-testid="m42-bom-view"'),false);
 const owner=renderToStaticMarkup(React.createElement(BomView,{locale:"ar",dict:getDictionary("ar"),isOnline:false,tenantContext:tenant,entityContext:entity(["bom.read","bom.create","bom.update","bom.deactivate"]),apiClient:client}));
 assert.match(owner,/dir="rtl"/);
 assert.match(owner,/data-testid="m42-bom-view"/);
 assert.match(owner,/data-testid="m42-offline"/);
 for(const id of ["m42-search","m42-active-filter","m42-code","m42-finished-item","m42-output-qty","m42-unit-scale","m42-supersedes","m42-notes","m42-add-line","m42-component-0","m42-component-qty-0","m42-save"]) assert.ok(owner.includes(`data-testid="${id}"`),`Missing ${id}`);
});

test("M42 bom.read-only renders browse controls but no create, edit or deactivate actions", () => {
 const markup=renderToStaticMarkup(React.createElement(BomView,{
  locale:"en",dict:getDictionary("en"),isOnline:true,tenantContext:tenant,
  entityContext:entity(["bom.read"]),apiClient:client
 }));
 assert.match(markup,/data-testid="m42-bom-view"/);
 assert.match(markup,/data-testid="m42-search"/);
 assert.equal(markup.includes('data-testid="m42-code"'),false);
 assert.equal(markup.includes('data-testid="m42-save"'),false);
 assert.equal(markup.includes("Create BOM"),false);
 const src=readFileSync(resolve(dir,"../src/components/e4/BomView.tsx"),"utf8");
 assert.ok(src.includes("{bom.is_active && canUpdate &&"),"edit action must require bom.update");
 assert.ok(src.includes("{bom.is_active && canDeactivate &&"),"deactivate action must require bom.deactivate");
 assert.ok(src.includes("(canCreate || canUpdate) &&"),"create/edit form must require a write permission");
});
