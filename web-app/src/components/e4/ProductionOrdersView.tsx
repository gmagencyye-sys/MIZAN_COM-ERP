import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { CreateProductionOrderPayload, EntityContextData, MizanWebApiClient, ProductionOrderLookupOptions, ProductionOrderRecord } from "../../api/mizanApiClient";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type { Dictionary, LocaleCode } from "../../domain/i18n";
interface Props { readonly locale: LocaleCode; readonly dict: Dictionary; readonly isOnline: boolean; readonly tenantContext: ActiveTenantContext; readonly entityContext?: EntityContextData | null; readonly apiClient: MizanWebApiClient; }
const MAX_INT64 = 9223372036854775807n;
const positiveInt64 = (v: string) => { try { return /^(0|[1-9]\d*)$/.test(v) && BigInt(v) > 0n && BigInt(v) <= MAX_INT64; } catch { return false; } };
const nextOrderNumber = () => `PO-${new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14)}`;
export const ProductionOrdersView: React.FC<Props> = ({ locale, dict: _dict, isOnline, tenantContext, entityContext, apiClient }) => {
  const ar = locale === "ar", aeId = tenantContext.accountingEntityId.trim();
  const permissions = useMemo(() => new Set(entityContext?.actor.permissions ?? []), [entityContext?.actor.permissions]);
  const canRead = permissions.has("production_order.read"), canCreate = permissions.has("production_order.create"), canUpdate = permissions.has("production_order.update");
  const canRelease = permissions.has("production_order.release"), canComplete = permissions.has("production_order.complete"), canCancel = permissions.has("production_order.cancel");
  const canReadCosts = permissions.has("report.cost_margin.read");
  const [items,setItems] = useState<readonly ProductionOrderRecord[]>([]), [lookup,setLookup] = useState<ProductionOrderLookupOptions>({boms:[],warehouses:[]});
  const [number,setNumber] = useState(nextOrderNumber), [bomId,setBomId] = useState(""), [warehouseId,setWarehouseId] = useState(""), [quantity,setQuantity] = useState("1");
  const [editing,setEditing] = useState<ProductionOrderRecord|null>(null), [cancelReason,setCancelReason] = useState(""), [search,setSearch] = useState("");
  const [loading,setLoading] = useState(false), [busy,setBusy] = useState(""), [error,setError] = useState<string|null>(null), [notice,setNotice] = useState<string|null>(null);
  const refresh = useCallback(async () => {
    if (!aeId || !isOnline || !canRead) return;
    setLoading(true); setError(null);
    try {
      const [list,options] = await Promise.all([apiClient.listProductionOrders(aeId,search.trim()?{search:search.trim()}:undefined),canCreate||canUpdate?apiClient.getProductionOrderLookupOptions(aeId):Promise.resolve(null)]);
      if(!list.ok||!list.data) throw new Error(list.errorMessage??"PRODUCTION_ORDERS_LOAD_FAILED");
      setItems(list.data.items);
      if(options){if(!options.ok||!options.data)throw new Error(options.errorMessage??"PRODUCTION_ORDERS_LOOKUP_FAILED");setLookup(options.data);}
    } catch(cause){setError(cause instanceof Error?cause.message:"PRODUCTION_ORDERS_LOAD_FAILED");}
    finally{setLoading(false);}
  },[aeId,isOnline,canRead,canCreate,canUpdate,search,apiClient]);
  useEffect(()=>{void refresh();},[refresh]);
  if(!canRead)return null;
  const reset=()=>{setEditing(null);setNumber(nextOrderNumber());setBomId("");setWarehouseId("");setQuantity("1");};
  const submit=async(event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault();const bom=lookup.boms.find(x=>x.id===bomId);
    if(!isOnline||!number.trim()||(!editing&&!bom)||!warehouseId||!positiveInt64(quantity)){setError(ar?"تحقق من الاتصال ورقم الأمر وBOM والمستودع والكمية الموجبة.":"Check connection, order number, BOM, warehouse and positive BIGINT quantity.");return;}
    setBusy("form");setError(null);setNotice(null);
    try{
      if(editing){const result=await apiClient.updateProductionOrder(aeId,editing.id,{order_number:number.trim(),warehouse_id:warehouseId,planned_qty_scaled:quantity});if(!result.ok)throw new Error(result.errorMessage??"PRODUCTION_ORDER_UPDATE_FAILED");}
      else{const payload:CreateProductionOrderPayload={order_number:number.trim(),bom_header_id:bomId,warehouse_id:warehouseId,planned_qty_scaled:quantity,unit_scale:bom!.unit_scale};const result=await apiClient.createProductionOrder(aeId,payload);if(!result.ok)throw new Error(result.errorMessage??"PRODUCTION_ORDER_CREATE_FAILED");}
      reset();setNotice(ar?"تم حفظ أمر الإنتاج.":"Production order saved.");await refresh();
    }catch(cause){setError(cause instanceof Error?cause.message:"PRODUCTION_ORDER_SAVE_FAILED");}finally{setBusy("");}
  };
  const act=async(row:ProductionOrderRecord,action:"release"|"complete"|"cancel")=>{
    if(!isOnline)return;setBusy(row.id);setError(null);setNotice(null);
    try{const result=action==="release"?await apiClient.releaseProductionOrder(aeId,row.id):action==="complete"?await apiClient.completeProductionOrder(aeId,row.id):await apiClient.cancelProductionOrder(aeId,row.id,cancelReason.trim());
      if(!result.ok)throw new Error(result.errorMessage??`PRODUCTION_ORDER_${action.toUpperCase()}_FAILED`);
      if(action==="cancel")setCancelReason("");setNotice(ar?"تم تنفيذ الإجراء.":"Action completed.");await refresh();
    }catch(cause){setError(cause instanceof Error?cause.message:"PRODUCTION_ORDER_ACTION_FAILED");}finally{setBusy("");}
  };
  const status=(s:ProductionOrderRecord["status"]) => (ar?{planned:"مخطط",released:"مُطلق",completed:"مكتمل",cancelled:"ملغى"}:{planned:"Planned",released:"Released",completed:"Completed",cancelled:"Cancelled"})[s];
  return <section className="space-y-5" data-testid="m43-production-orders-view">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">{ar?"أوامر الإنتاج والتصنيع (M43)":"Production & Manufacturing Orders (M43)"}</h2><p className="text-sm text-slate-500 dark:text-slate-400">{ar?"مخطط ← إطلاق ← إكمال؛ صرف المواد واستلام التام عند الإكمال فقط.":"Planned → Released → Completed; issue and receipt occur only on completion."}</p></div><button type="button" onClick={()=>void refresh()} disabled={!isOnline||loading} data-testid="m43-refresh" className="min-h-[40px] rounded-md border px-3 text-sm">{ar?"تحديث":"Refresh"}</button></header>
    {!isOnline&&<div role="status" data-testid="m43-offline" className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 text-sm">{ar?"الخدمة مركزية وتتطلب الاتصال؛ لا توجد مسودات دون اتصال.":"Central online service only; offline drafts are not supported."}</div>}
    {error&&<div role="alert" data-testid="m43-error" className="rounded-md border border-rose-300 bg-rose-50 dark:bg-rose-950/30 p-3 text-sm">{error}</div>}
    {notice&&<div role="status" data-testid="m43-notice" className="rounded-md border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-sm">{notice}</div>}
    {(canCreate||(editing&&canUpdate))&&<form onSubmit={e=>void submit(e)} data-testid="m43-order-form" className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 md:grid-cols-2 xl:grid-cols-5">
      <label className="space-y-1 text-sm"><span>{ar?"رقم الأمر":"Order number"}</span><input data-testid="m43-order-number" value={number} onChange={e=>setNumber(e.target.value)} required maxLength={64} className="w-full rounded-md border bg-transparent px-3 py-2"/></label>
      <label className="space-y-1 text-sm"><span>BOM</span><select data-testid="m43-bom" value={bomId} onChange={e=>setBomId(e.target.value)} required disabled={Boolean(editing)} className="w-full rounded-md border bg-transparent px-3 py-2"><option value="">{ar?"اختر BOM":"Select BOM"}</option>{lookup.boms.map(x=><option key={x.id} value={x.id}>{x.bom_code} — {x.finished_item_name}</option>)}</select></label>
      <label className="space-y-1 text-sm"><span>{ar?"المستودع":"Warehouse"}</span><select data-testid="m43-warehouse" value={warehouseId} onChange={e=>setWarehouseId(e.target.value)} required className="w-full rounded-md border bg-transparent px-3 py-2"><option value="">{ar?"اختر المستودع":"Select warehouse"}</option>{lookup.warehouses.map(x=><option key={x.id} value={x.id}>{x.code} — {x.name}</option>)}</select></label>
      <label className="space-y-1 text-sm"><span>{ar?"الكمية المخططة (BIGINT)":"Planned quantity (scaled BIGINT)"}</span><input data-testid="m43-planned-qty" inputMode="numeric" value={quantity} onChange={e=>setQuantity(e.target.value)} required className="w-full rounded-md border bg-transparent px-3 py-2"/></label>
      <div className="flex items-end gap-2"><button type="submit" disabled={!isOnline||busy==="form"||(!editing&&!canCreate)||(Boolean(editing)&&!canUpdate)} data-testid="m43-save" className="min-h-[40px] rounded-md bg-[#881C2D] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy==="form"?(ar?"جارٍ الحفظ…":"Saving…"):editing?(ar?"حفظ":"Save"):(ar?"إنشاء":"Create")}</button>{editing&&<button type="button" onClick={reset} className="min-h-[40px] rounded-md border px-3 text-sm">{ar?"إلغاء التعديل":"Discard"}</button>}</div>
    </form>}
    <div className="flex items-center gap-3"><input value={search} onChange={e=>setSearch(e.target.value)} placeholder={ar?"بحث برقم الأمر أو الصنف":"Search orders or items"} className="min-h-[40px] min-w-[220px] rounded-md border bg-transparent px-3 text-sm"/><span className="text-xs text-slate-500">{loading?(ar?"جارٍ التحميل…":"Loading…"):items.length}</span></div>
    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800"><table className="w-full min-w-[850px] text-sm"><thead className="bg-slate-50 dark:bg-slate-950"><tr><th className="p-3 text-start">{ar?"رقم الأمر":"Order"}</th><th className="p-3 text-start">{ar?"الصنف التام":"Finished item"}</th><th className="p-3 text-start">{ar?"المستودع":"Warehouse"}</th><th className="p-3 text-start">{ar?"الكمية":"Quantity"}</th><th className="p-3 text-start">{ar?"الحالة":"Status"}</th>{canReadCosts&&<th className="p-3 text-start">{ar?"كلفة المواد":"Material cost"}</th>}<th className="p-3 text-start">{ar?"الإجراءات":"Actions"}</th></tr></thead><tbody className="divide-y divide-slate-200 dark:divide-slate-800">
      {items.map(row=><tr key={row.id} data-testid={`m43-order-${row.order_number}`}><td className="p-3 font-semibold">{row.order_number}</td><td className="p-3">{row.finished_item_name}</td><td className="p-3">{row.warehouse_code}</td><td className="p-3 tabular-nums">{row.planned_qty_scaled} × 10⁻{row.unit_scale}</td><td className="p-3">{status(row.status)}</td>{canReadCosts&&<td className="p-3 tabular-nums" data-testid={`m43-cost-${row.order_number}`}>{row.total_material_cost_minor===null?"—":`${row.total_material_cost_minor} ${row.currency_code??""}`}</td>}<td className="p-3"><div className="flex flex-wrap gap-1">
        {row.status==="planned"&&canUpdate&&<button type="button" onClick={()=>{setEditing(row);setNumber(row.order_number);setBomId(row.bom_header_id);setWarehouseId(row.warehouse_id);setQuantity(row.planned_qty_scaled);}} className="rounded border px-2 py-1">{ar?"تعديل":"Edit"}</button>}
        {row.status==="planned"&&canRelease&&<button type="button" disabled={!isOnline||busy===row.id} onClick={()=>void act(row,"release")} data-testid={`m43-release-${row.order_number}`} className="rounded border px-2 py-1">{ar?"إطلاق":"Release"}</button>}
        {row.status==="released"&&canComplete&&<button type="button" disabled={!isOnline||busy===row.id} onClick={()=>void act(row,"complete")} data-testid={`m43-complete-${row.order_number}`} className="rounded border px-2 py-1">{ar?"إكمال":"Complete"}</button>}
        {(row.status==="planned"||row.status==="released")&&canCancel&&<button type="button" disabled={!isOnline||busy===row.id||cancelReason.trim().length<3} onClick={()=>void act(row,"cancel")} data-testid={`m43-cancel-${row.order_number}`} className="rounded border px-2 py-1">{ar?"إلغاء":"Cancel"}</button>}
      </div></td></tr>)}
      {items.length===0&&<tr><td colSpan={canReadCosts?7:6} className="p-6 text-center text-slate-500">{ar?"لا توجد أوامر إنتاج.":"No production orders found."}</td></tr>}
    </tbody></table></div>
    {canCancel&&<label className="block max-w-xl space-y-1 text-sm"><span>{ar?"سبب الإلغاء":"Cancellation reason"}</span><input value={cancelReason} onChange={e=>setCancelReason(e.target.value)} maxLength={500} className="w-full rounded-md border bg-transparent px-3 py-2"/></label>}
  </section>;
};
