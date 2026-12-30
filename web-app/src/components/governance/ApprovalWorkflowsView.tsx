import React, { useCallback, useEffect, useState } from "react";
import type { LocaleCode } from "../../domain/i18n";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type { ApprovalWorkflowRecord, MizanWebApiClient } from "../../api/mizanApiClient";
import { Batch3FeedbackBanner, formatApiError, hasPerm, type Batch3Feedback } from "../batch3/Batch3Shared";

interface Props {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly apiClient: MizanWebApiClient;
}
const DOC_TYPES = ["supplier_invoice","supplier_payment","stock_transfer","expense_claim","depreciation_run","fx_revaluation","remittance_change_request","exchange_rate_proposal"] as const;

export const ApprovalWorkflowsView: React.FC<Props> = ({locale,isOnline,tenantContext,apiClient}) => {
  const isAr=locale==="ar"; const aeId=tenantContext.accountingEntityId.trim();
  const [items,setItems]=useState<ApprovalWorkflowRecord[]>([]);
  const [loading,setLoading]=useState(false); const [busy,setBusy]=useState(false);
  const [feedback,setFeedback]=useState<Batch3Feedback|null>(null);
  const [editing,setEditing]=useState<ApprovalWorkflowRecord|null>(null);
  const [code,setCode]=useState(""); const [docType,setDocType]=useState<string>(DOC_TYPES[0]);
  const [amount,setAmount]=useState("0"); const [roles,setRoles]=useState<Array<"owner"|"admin">>(["owner","admin"]);

  const load=useCallback(async()=>{
    if(!aeId||!isOnline)return; setLoading(true);
    try{const res=await apiClient.listApprovalWorkflows(aeId); if(res.ok&&res.data)setItems([...res.data.items]); else setFeedback({kind:"error",text:formatApiError(res,locale)});}
    finally{setLoading(false);}
  },[aeId,isOnline,apiClient,locale]);
  useEffect(()=>{void load();},[load]);

  const reset=()=>{setEditing(null);setCode("");setDocType(DOC_TYPES[0]);setAmount("0");setRoles(["owner","admin"]);};
  const startEdit=(item:ApprovalWorkflowRecord)=>{setEditing(item);setCode(item.workflow_code);setDocType(item.document_type??item.document_kind??DOC_TYPES[0]);setAmount(item.min_amount_minor);setRoles(item.steps.map(s=>s.required_role_code));};
  const save=async()=>{
    if(!aeId||!isOnline||busy)return;
    if(!code.trim()||! /^(0|[1-9][0-9]*)$/.test(amount)||roles.length===0)return;
    setBusy(true);setFeedback(null);
    try{
      const payload={workflow_code:code.trim(),document_type:docType,min_amount_minor:amount,steps:roles.map(required_role_code=>({required_role_code}))};
      const res=editing
        ? await apiClient.updateApprovalWorkflow(aeId,editing.id,{...payload,expected_version:editing.version})
        : await apiClient.createApprovalWorkflow(aeId,payload);
      if(res.ok){setFeedback({kind:"success",text:isAr?"تم حفظ سلسلة الاعتماد.":"Approval workflow saved."});reset();await load();}
      else setFeedback({kind:"error",text:formatApiError(res,locale)});
    }finally{setBusy(false);}
  };
  const toggle=async(item:ApprovalWorkflowRecord,active:boolean)=>{
    if(!aeId||!isOnline||busy)return;
    const confirmText=active
      ? (isAr?"تأكيد تفعيل سلسلة الاعتماد؟":"Activate this approval workflow?")
      : (isAr?"تأكيد تعطيل السلسلة للطلبات الجديدة؟ ستبقى السلاسل الجارية كما هي.":"Deactivate for new requests? In-flight chains remain unchanged.");
    if(!window.confirm(confirmText))return;
    setBusy(true);setFeedback(null);
    try{const res=await apiClient.setApprovalWorkflowActive(aeId,item.id,item.version,active);
      if(res.ok){setFeedback({kind:"success",text:active?(isAr?"تم تفعيل السلسلة.":"Workflow activated."):(isAr?"تم تعطيل السلسلة للطلبات الجديدة.":"Workflow deactivated for new requests.")});await load();}
      else setFeedback({kind:"error",text:formatApiError(res,locale)});
    }finally{setBusy(false);}
  };
  const canEdit=hasPerm(tenantContext,"approval_workflow.update");
  return <div className="space-y-5" data-testid="approval-workflows-view">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
      <div><h2 className="text-lg font-bold">{isAr?"إدارة سلاسل الاعتماد متعددة المراحل":"Multi-stage approval workflows"}</h2>
      <p className="text-xs text-slate-500">{isAr?"تسري على أنواع مستندات M45 الثمانية. التغييرات لا تؤثر في السلاسل الجارية.":"Applies to the eight M45 document types. Changes do not alter in-flight chains."}</p></div>
      <button type="button" onClick={()=>void load()} disabled={!isOnline||loading} className="rounded border px-3 py-2 text-xs">{isAr?"تحديث":"Refresh"}</button>
    </header>
    <Batch3FeedbackBanner feedback={feedback}/>
    {hasPerm(tenantContext,"approval_workflow.create") && (
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <h3 className="font-semibold">{editing?(isAr?"تعديل سلسلة غير مفعّلة":"Edit inactive workflow"):(isAr?"إنشاء سلسلة جديدة":"Create workflow")}</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="text-xs space-y-1"><span>{isAr?"رمز السلسلة":"Workflow code"}</span><input data-testid="approval-workflow-code" value={code} onChange={e=>setCode(e.target.value)} className="w-full rounded border bg-transparent p-2"/></label>
          <label className="text-xs space-y-1"><span>{isAr?"نوع المستند":"Document type"}</span><select value={docType} onChange={e=>setDocType(e.target.value)} className="w-full rounded border bg-transparent p-2">{DOC_TYPES.map(t=><option key={t} value={t}>{t}</option>)}</select></label>
          <label className="text-xs space-y-1"><span>{isAr?"الحد الأدنى (بوحدات العملة الأساسية)":"Minimum amount (base-currency minor units)"}</span><input inputMode="numeric" value={amount} onChange={e=>setAmount(e.target.value)} className="w-full rounded border bg-transparent p-2"/></label>
        </div>
        <div className="space-y-2"><div className="text-xs font-semibold">{isAr?"مراحل الاعتماد":"Approval stages"}</div>
          {roles.map((role,index)=><div key={index} className="flex items-center gap-2">
            <span className="text-xs w-20">{isAr?"المرحلة":"Stage"} {index+1}</span>
            <select aria-label={`Stage ${index+1} role`} value={role} onChange={e=>setRoles(old=>old.map((v,i)=>i===index?e.target.value as "owner"|"admin":v))} className="rounded border bg-transparent p-2 text-xs"><option value="owner">owner</option><option value="admin">admin</option></select>
            <button type="button" onClick={()=>setRoles(old=>old.filter((_,i)=>i!==index))} disabled={roles.length===1} className="text-xs text-rose-600">{isAr?"حذف":"Remove"}</button>
          </div>)}
          <button type="button" onClick={()=>setRoles(old=>[...old,"admin"])} disabled={roles.length>=20} className="rounded border px-3 py-1.5 text-xs">{isAr?"إضافة مرحلة":"Add stage"}</button>
        </div>
        <div className="flex gap-2"><button type="button" data-testid="approval-workflow-save" onClick={()=>void save()} disabled={!isOnline||busy||!code.trim()||roles.length===0} className="rounded bg-[#155E59] text-white px-4 py-2 text-xs font-semibold">{busy?(isAr?"جارٍ الحفظ...":"Saving…"):(isAr?"حفظ":"Save workflow")}</button>
          {editing&&<button type="button" onClick={reset} className="rounded border px-4 py-2 text-xs">{isAr?"إلغاء":"Cancel"}</button>}</div>
      </section>
    )}
    <section className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-x-auto bg-white dark:bg-slate-900">
      {items.length===0?<div className="p-8 text-center text-xs text-slate-500">{loading?(isAr?"جارٍ التحميل...":"Loading…"):(isAr?"لا توجد سلاسل معرّفة.":"No workflows defined.")}</div>:
      <table className="w-full text-xs"><thead><tr className="bg-slate-50 dark:bg-slate-950 text-start"><th className="p-3">{isAr?"الرمز":"Code"}</th><th className="p-3">{isAr?"نوع المستند":"Document"}</th><th className="p-3">{isAr?"الحد الأدنى":"Threshold"}</th><th className="p-3">{isAr?"المراحل":"Stages"}</th><th className="p-3">{isAr?"الحالة / الإصدار":"State / Version"}</th><th className="p-3">{isAr?"الإجراءات":"Actions"}</th></tr></thead>
      <tbody>{items.map(item=><tr key={item.id} data-testid={`approval-workflow-row-${item.id}`} className="border-t border-slate-100 dark:border-slate-800"><td className="p-3 font-semibold">{item.workflow_code}</td><td className="p-3">{item.document_type??item.document_kind}</td><td className="p-3 tabular-nums">{item.min_amount_minor}</td><td className="p-3">{item.steps.map(s=>s.required_role_code).join(" → ")}</td><td className="p-3">{item.is_active?(isAr?"مفعّلة":"Active"):(isAr?"غير مفعّلة":"Inactive")} · v{item.version}</td><td className="p-3"><div className="flex flex-wrap gap-1">
        {!item.is_active&&canEdit&&<button type="button" onClick={()=>startEdit(item)} className="rounded border px-2 py-1">{isAr?"تعديل":"Edit"}</button>}
        {item.is_active&&hasPerm(tenantContext,"approval_workflow.deactivate")&&<button type="button" data-testid="approval-workflow-deactivate" onClick={()=>void toggle(item,false)} disabled={!isOnline||busy} className="rounded border px-2 py-1">{isAr?"تعطيل":"Deactivate"}</button>}
        {!item.is_active&&hasPerm(tenantContext,"approval_workflow.activate")&&<button type="button" data-testid="approval-workflow-activate" onClick={()=>void toggle(item,true)} disabled={!isOnline||busy} className="rounded bg-[#155E59] text-white px-2 py-1">{isAr?"تفعيل":"Activate"}</button>}
      </div></td></tr>)}</tbody></table>}
    </section>
  </div>;
};
