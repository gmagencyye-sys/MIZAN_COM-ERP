import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { E3BackupJob, EntityContextData, MizanWebApiClient, P2pGoodsReceipt, P2pSupplierInvoice } from "../../api/mizanApiClient";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type { LocaleCode } from "../../domain/i18n";

type E3Module = "M07" | "M08" | "M09" | "M11" | "M14" | "M56";
type ApiResult = { readonly ok: boolean; readonly status?: number; readonly data?: unknown; readonly errorMessage?: string };
type JsonRecord = Record<string, unknown>;

interface Props {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
}

const MODULES: readonly { code: E3Module; ar: string; en: string }[] = [
  { code: "M07", ar: "عروض الأسعار", en: "Quotations" },
  { code: "M08", ar: "أوامر البيع", en: "Sales orders" },
  { code: "M09", ar: "نقطة البيع", en: "POS" },
  { code: "M11", ar: "التسليم", en: "Sales delivery" },
  { code: "M14", ar: "أوامر الشراء", en: "Purchase orders" },
  { code: "M56", ar: "النسخ الاحتياطي المشفر", en: "Encrypted backups" },
];

const DEFAULT_PAYLOADS: Record<Exclude<E3Module, "M56">, string> = {
  M07: JSON.stringify({
    party_link_id: "", issue_date: "YYYY-MM-DD", valid_until: "YYYY-MM-DD",
    currency_code: "", grand_total_minor: "0",
    lines: [{ item_id: "", warehouse_id: "", qty_scaled: "100", unit_price_minor: "100", tax_category: "exempt" }],
  }, null, 2),
  M08: JSON.stringify({
    party_link_id: "", order_date: "YYYY-MM-DD", currency_code: "",
    lines: [{ item_id: "", warehouse_id: "", qty_ordered_scaled: "100", unit_price_minor: "100", tax_category: "exempt" }],
  }, null, 2),
  M09: JSON.stringify({
    cash_account_id: "", currency_code: "", opening_float_minor: "0",
  }, null, 2),
  M11: JSON.stringify({
    sales_order_id: "", movement_date: "YYYY-MM-DD",
    lines: [{ sales_order_line_id: "", qty_delivered_scaled: "100" }],
  }, null, 2),
  M14: JSON.stringify({
    party_link_id: "", order_date: "YYYY-MM-DD", currency_code: "", grand_total_minor: "0",
    lines: [{ line_kind: "stock", description: "Item", item_id: "", warehouse_id: "", uom_id: "", qty_ordered_scaled: "100", unit_cost_minor: "100" }],
  }, null, 2),
};

function recordOf(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}
function textOf(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}
function errorText(result: ApiResult, fallback: string): string {
  return result.errorMessage || fallback;
}
function responseItems(result: ApiResult): readonly unknown[] {
  const data = recordOf(result.data);
  return Array.isArray(data.items) ? data.items : [];
}

export const E3OperationalWorkspaceView: React.FC<Props> = ({
  locale, isOnline, tenantContext, entityContext, apiClient,
}) => {
  const ar = locale === "ar";
  const aeId = tenantContext.accountingEntityId.trim();
  const perms = tenantContext.actorPermissions;
  const [moduleCode, setModuleCode] = useState<E3Module>("M07");
  const [payloads, setPayloads] = useState(DEFAULT_PAYLOADS);
  const [rows, setRows] = useState<readonly unknown[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [posOrders, setPosOrders] = useState<readonly unknown[]>([]);
  const [posCheckoutPayload, setPosCheckoutPayload] = useState(JSON.stringify({
    pos_session_id: "", currency_code: "",
    lines: [{ item_id: "", warehouse_id: "", qty_scaled: "100", unit_price_minor: "0", tax_category: "exempt" }],
  }, null, 2));
  const [targetStatus, setTargetStatus] = useState("sent");
  const [actionDate, setActionDate] = useState(() => entityContext?.fiscal_periods.find((period) => period.id === tenantContext.fiscalPeriodId)?.start_date ?? new Date().toISOString().slice(0, 10));
  const [closingCounted, setClosingCounted] = useState("");
  const [backupNotes, setBackupNotes] = useState("");
  const [selectedBackup, setSelectedBackup] = useState<E3BackupJob | null>(null);
  const [backupDetail, setBackupDetail] = useState<JsonRecord | null>(null);
  const [poReceipt, setPoReceipt] = useState<P2pGoodsReceipt | null>(null);
  const [poSupplierInvoice, setPoSupplierInvoice] = useState<P2pSupplierInvoice | null>(null);
  const [supplierInvoiceReference, setSupplierInvoiceReference] = useState("");
  const [receiptNotes, setReceiptNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resultText, setResultText] = useState("");

  const canRead = useMemo(() => {
    switch (moduleCode) {
      case "M07": case "M08": return perms.includes("sales_invoice.read");
      case "M09": return perms.includes("cash_account.read");
      case "M11": return perms.includes("sales_invoice.read");
      case "M14": return perms.includes("supplier_invoice.read");
      case "M56": return perms.includes("export.backup.export");
    }
  }, [moduleCode, perms]);
  const canRestoreBackup = perms.includes("export.backup.restore");
  const canReceiveGoods = ["stock_movement.read", "stock_adjustment.create", "approval.approve", "stock_adjustment.post"].every((permission) => perms.includes(permission));
  const canCreatePostSupplierInvoice = ["supplier_invoice.create", "supplier_invoice.match", "approval.approve", "supplier_invoice.post"].every((permission) => perms.includes(permission));

  const refresh = useCallback(async () => {
    if (!aeId || !isOnline || !canRead) {
      setRows([]);
      setLoading(false);
      return;
    }
    setLoading(true); setError(null);
    try {
      let result: ApiResult;
      switch (moduleCode) {
        case "M07": result = await apiClient.listQuotations(aeId); break;
        case "M08": result = await apiClient.listSalesOrders(aeId); break;
        case "M09": result = await apiClient.listPosSessions(aeId); break;
        case "M14": result = await apiClient.listPurchaseOrders(aeId); break;
        case "M56": result = await apiClient.listBackupJobs(aeId); break;
        case "M11": result = await apiClient.listSalesOrders(aeId); break;
      }
      if (!result.ok) throw new Error(errorText(result, ar ? "تعذر تحميل البيانات." : "Could not load module data."));
      const items = responseItems(result);
      setRows(items);
      if (moduleCode !== "M09") setPosOrders([]);
      if (moduleCode === "M56") {
        const first = items[0] ? recordOf(items[0]) as unknown as E3BackupJob : null;
        setSelectedBackup(first);
        setSelectedId(first?.id ?? "");
      } else {
        setSelectedBackup(null); setBackupDetail(null);
      }
    } catch (err) {
      setRows([]);
      setError(err instanceof Error ? err.message : (ar ? "تعذر تحميل بيانات الوحدة." : "Could not load module data."));
    } finally { setLoading(false); }
  }, [aeId, isOnline, canRead, moduleCode, apiClient, ar]);

  useEffect(() => { setSelectedId(""); setPosOrders([]); setError(null); setNotice(null); setResultText(""); setPoReceipt(null); setPoSupplierInvoice(null); void refresh(); }, [refresh]);
  useEffect(() => {
    const period = entityContext?.fiscal_periods.find((item) => item.id === tenantContext.fiscalPeriodId);
    if (period?.start_date) setActionDate(period.start_date);
  }, [entityContext, tenantContext.fiscalPeriodId]);

  const perform = async (label: string, call: () => Promise<ApiResult>) => {
    if (!isOnline || !aeId) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await call();
      if (!result.ok) throw new Error(errorText(result, ar ? "رفض الخادم العملية." : "The server rejected the operation."));
      setNotice(ar ? `نجحت عملية ${label} (HTTP ${result.status ?? "OK"}).` : `${label} succeeded (HTTP ${result.status ?? "OK"}).`);
      const responseData = recordOf(result.data);
      const safeBackupResult = {
        id: responseData.id ?? responseData.resource_id,
        status: responseData.status,
        encryption_alg: responseData.encryption_alg,
        checksum_sha256: responseData.checksum_sha256 ?? responseData.sha256_hex,
        verification_status: responseData.verification_status,
        verified_at_utc: responseData.verified_at_utc,
        row_counts_json: responseData.row_counts_json,
        ledger_fingerprint_json: responseData.ledger_fingerprint_json,
      };
      setResultText(moduleCode === "M56" ? JSON.stringify(safeBackupResult, null, 2) : JSON.stringify(result.data ?? {}, null, 2));
      await refresh();
      if (moduleCode === "M09" && selectedId) {
        const posResult = await apiClient.listPosOrders(aeId, selectedId);
        if (posResult.ok) setPosOrders(responseItems(posResult));
      }
      if (moduleCode === "M56" && result.data) {
        const data = recordOf(result.data);
        const item = recordOf(data.data);
        const id = textOf(data.resource_id) || textOf(item.id);
        if (id) setSelectedId(id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : (ar ? "فشلت العملية." : "Operation failed."));
    } finally { setBusy(false); }
  };

  const editableModule = moduleCode === "M56" ? "M07" : moduleCode;
  const parsePayload = (): JsonRecord | null => {
    try {
      const parsed: unknown = JSON.parse(payloads[editableModule]);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Payload must be a JSON object.");
      return parsed as JsonRecord;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid JSON payload.");
      return null;
    }
  };

  const parseJsonObject = (source: string): JsonRecord | null => {
    try {
      const parsed: unknown = JSON.parse(source);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Payload must be a JSON object.");
      return parsed as JsonRecord;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid JSON payload.");
      return null;
    }
  };

  const submitPayload = (action: "create" | "revision" | "checkout" | "delivery") => {
    const payload = moduleCode === "M09" && action === "checkout" ? parseJsonObject(posCheckoutPayload) : parsePayload();
    if (!payload) return;
    if (moduleCode === "M09" && action === "checkout") {
      if (!selectedId) { setError(ar ? "اختر جلسة POS مفتوحة قبل Checkout." : "Select an open POS session before checkout."); return; }
      payload["pos_session_id"] = selectedId;
    }
    if (moduleCode === "M07" && action === "create") {
      if (!perms.includes("sales_invoice.create")) return;
      void perform("M07 quotation.create", () => apiClient.createQuotation(aeId, payload));
    } else if (moduleCode === "M07" && action === "revision" && selectedId) {
      if (!perms.includes("sales_invoice.create")) return;
      void perform("M07 quotation.revision", () => apiClient.createQuotationRevision(aeId, selectedId, payload));
    } else if (moduleCode === "M08" && action === "create") {
      if (!perms.includes("sales_invoice.create")) return;
      void perform("M08 sales-order.create", () => apiClient.createSalesOrder(aeId, payload));
    } else if (moduleCode === "M09" && action === "create") {
      if (!perms.includes("cash_receipt.create")) return;
      void perform("M09 POS session.open", () => apiClient.openPosSession(aeId, payload));
    } else if (moduleCode === "M09" && action === "checkout") {
      if (!perms.includes("sales_invoice.create")) return;
      void perform("M09 POS checkout", () => apiClient.checkoutPosOrder(aeId, payload));
    } else if (moduleCode === "M11" && action === "delivery") {
      if (!perms.includes("sales_invoice.create")) return;
      void perform("M11 sales-delivery.create", () => apiClient.createSalesDelivery(aeId, payload));
    } else if (moduleCode === "M14" && action === "create") {
      if (!perms.includes("supplier_invoice.create")) return;
      void perform("M14 purchase-order.create", () => apiClient.createPurchaseOrder(aeId, payload));
    }
  };

  const transitionSelected = () => {
    if (!selectedId) { setError(ar ? "اختر مستنداً من الجدول أولاً." : "Select a document from the table first."); return; }
    if ((moduleCode === "M07" || moduleCode === "M08") && !perms.includes("sales_invoice.create")) return;
    if (moduleCode === "M14" && !perms.includes("supplier_invoice.create")) return;
    if (moduleCode === "M07") {
      const allowed = ["sent", "accepted", "expired"];
      if (!allowed.includes(targetStatus)) return;
      void perform("M07 quotation.transition", () => apiClient.transitionQuotation(aeId, selectedId, { target_status: targetStatus as "sent" | "accepted" | "expired" }));
    } else if (moduleCode === "M08") {
      if (targetStatus !== "open" && targetStatus !== "cancelled") return;
      void perform("M08 sales-order.transition", () => apiClient.transitionSalesOrder(aeId, selectedId, { target_status: targetStatus as "open" | "cancelled" }));
    } else if (moduleCode === "M14") {
      const allowed = ["approved", "open", "cancelled"];
      if (!allowed.includes(targetStatus)) return;
      void perform("M14 purchase-order.transition", () => apiClient.transitionPurchaseOrder(aeId, selectedId, { target_status: targetStatus as "approved" | "open" | "received" | "cancelled" }));
    }
  };

  const receiveSelectedPurchaseOrder = async () => {
    if (moduleCode !== "M14" || !selectedId || !canReceiveGoods || !isOnline || !aeId) return;
    const po = rows.map(recordOf).find((row) => row.id === selectedId);
    const lines = Array.isArray(po?.lines) ? po.lines.map(recordOf) : [];
    if (!po || lines.length === 0) {
      setError(ar ? "اختر أمر شراء يحتوي على بنود." : "Select a purchase order with at least one line.");
      return;
    }
    if (lines.some((line) => line.line_kind !== "stock")) {
      setError(ar ? "يجب تنفيذ استلام البنود غير المخزنية عبر مسار الخدمة/المصروف المعتمد؛ هذا المسار ينفذ استلام المخزون فقط." : "Non-stock PO lines must use their configured service/expense receipt path; this flow only posts stock receipts.");
      return;
    }
    const warehouseIds = [...new Set(lines.map((line) => textOf(line.warehouse_id)).filter(Boolean))];
    if (warehouseIds.length !== 1 || !tenantContext.fiscalPeriodId) {
      setError(ar ? "يلزم مستودع واحد وفترة مالية نشطة لأمر الشراء." : "A single warehouse and active fiscal period are required for this PO receipt.");
      return;
    }
    const currentStatus = textOf(po.status);
    setBusy(true); setError(null); setNotice(null); setPoReceipt(null); setPoSupplierInvoice(null);
    try {
      if (currentStatus === "draft") {
        const approved = await apiClient.transitionPurchaseOrder(aeId, selectedId, { target_status: "approved" });
        if (!approved.ok) throw new Error(errorText(approved, ar ? "تعذر اعتماد أمر الشراء." : "Could not approve the purchase order."));
      }
      if (currentStatus === "draft" || currentStatus === "approved") {
        const open = await apiClient.transitionPurchaseOrder(aeId, selectedId, { target_status: "open" });
        if (!open.ok) throw new Error(errorText(open, ar ? "تعذر فتح أمر الشراء." : "Could not open the purchase order."));
      }
      const created = await apiClient.createGoodsReceipt(aeId, {
        purchase_order_id: selectedId,
        party_link_id: textOf(po.party_link_id),
        warehouse_id: warehouseIds[0],
        fiscal_period_id: tenantContext.fiscalPeriodId,
        site_id: tenantContext.branchSiteId || null,
        receipt_date: actionDate,
        currency_code: textOf(po.currency_code),
        exchange_rate: "1.000000",
        notes: receiptNotes.trim() || null,
        lines: lines.map((line) => ({
          purchase_order_line_id: textOf(line.id),
          item_id: textOf(line.item_id),
          uom_id: textOf(line.uom_id),
          received_qty_scaled: textOf(line.qty_ordered_scaled),
          unit_cost_minor: textOf(line.unit_cost_minor),
        })),
      });
      if (!created.ok || !created.data?.id) throw new Error(errorText(created, ar ? "تعذر إنشاء سند الاستلام." : "Could not create goods receipt."));
      const receiptId = created.data.id;
      const receiptResult = await apiClient.getGoodsReceipt(aeId, receiptId);
      if (!receiptResult.ok || !receiptResult.data?.lines?.length) throw new Error(errorText(receiptResult, ar ? "تعذر تحميل بنود الاستلام." : "Could not load goods receipt lines."));
      const inspected = await apiClient.inspectGoodsReceipt(aeId, receiptId, {
        lines: receiptResult.data.lines.map((line) => ({
          line_id: line.id,
          accepted_qty_scaled: line.received_qty_scaled,
          rejected_qty_scaled: "0",
        })),
        notes: ar ? "فحص آلي من مساحة أمر الشراء بعد التحقق من بنود PO." : "PO-linked receipt inspection after validating the purchase-order lines.",
      });
      if (!inspected.ok) throw new Error(errorText(inspected, ar ? "فشل فحص الاستلام." : "Goods receipt inspection failed."));
      const accepted = await apiClient.decideGoodsReceipt(aeId, receiptId, {
        decision: "accept",
        notes: ar ? "قبول مطابق لأمر الشراء." : "Accepted against the purchase order.",
      });
      if (!accepted.ok) throw new Error(errorText(accepted, ar ? "تعذر قبول الاستلام." : "Could not accept goods receipt."));
      const posted = await apiClient.postGoodsReceipt(aeId, receiptId, { notes: receiptNotes.trim() || null });
      if (!posted.ok || !posted.data?.id) throw new Error(errorText(posted, ar ? "تعذر ترحيل الاستلام." : "Could not post goods receipt."));
      const finalReceipt = await apiClient.getGoodsReceipt(aeId, receiptId);
      if (!finalReceipt.ok || !finalReceipt.data) throw new Error(errorText(finalReceipt, ar ? "تعذر إعادة تحميل الاستلام." : "Could not reload goods receipt."));
      setPoReceipt(finalReceipt.data);
      setNotice(ar ? "تم اعتماد أمر الشراء وفتحُه، ثم إنشاء الاستلام وفحصه وقبوله وترحيله. المخزون وGRNI يُحدّثان في الخادم." : "PO approved/opened, then goods receipt created, inspected, accepted and posted. Stock and GRNI effects were applied server-side.");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : (ar ? "فشل مسار استلام أمر الشراء." : "Purchase-order receipt workflow failed."));
    } finally { setBusy(false); }
  };

  const createAndPostSupplierInvoiceFromReceipt = async () => {
    if (moduleCode !== "M14" || !selectedId || !poReceipt || !canCreatePostSupplierInvoice || !isOnline || !aeId) return;
    const po = rows.map(recordOf).find((row) => row.id === selectedId);
    const poLines = Array.isArray(po?.lines) ? po.lines.map(recordOf) : [];
    if (!po || !poLines.length || !poReceipt.lines?.length) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const lines = poReceipt.lines.map((receiptLine) => {
        const purchaseOrderLine = poLines.find((line) => line.id === receiptLine.purchase_order_line_id);
        const sourceLine = purchaseOrderLine ?? poLines[poReceipt.lines!.indexOf(receiptLine)];
        if (!sourceLine) throw new Error("Goods receipt line could not be mapped back to its PO line.");
        return {
          purchase_order_line_id: textOf(sourceLine.id),
          goods_receipt_line_id: receiptLine.id,
          line_kind: "stock",
          item_id: textOf(sourceLine.item_id),
          warehouse_id: textOf(sourceLine.warehouse_id),
          uom_id: textOf(sourceLine.uom_id),
          description: textOf(sourceLine.description),
          quantity_scaled: receiptLine.accepted_qty_scaled,
          unit_scale: Number(sourceLine.unit_scale ?? 2),
          unit_cost_minor: textOf(sourceLine.unit_cost_minor),
          tax_category: "exempt",
        };
      });
      const created = await apiClient.createSupplierInvoice(aeId, {
        party_link_id: textOf(po.party_link_id),
        fiscal_period_id: tenantContext.fiscalPeriodId,
        site_id: tenantContext.branchSiteId || null,
        supplier_reference: supplierInvoiceReference.trim() || ("PO-" + textOf(po.document_number)),
        supplier_invoice_date: actionDate,
        issue_date: actionDate,
        due_date: actionDate,
        payment_terms_days: 0,
        currency_code: textOf(po.currency_code),
        exchange_rate: "1.000000",
        discount_minor: "0",
        charges_minor: "0",
        lines,
      });
      if (!created.ok || !created.data?.id) throw new Error(errorText(created, ar ? "تعذر إنشاء فاتورة المورد." : "Could not create supplier invoice."));
      const invoiceId = created.data.id;
      const matched = await apiClient.matchSupplierInvoice(aeId, invoiceId, { notes: ar ? "مطابقة ثلاثية مع أمر الشراء وسند الاستلام." : "Three-way match against purchase order and posted goods receipt." });
      if (!matched.ok) throw new Error(errorText(matched, ar ? "فشلت المطابقة الثلاثية." : "Three-way match failed."));
      const approved = await apiClient.approveSupplierInvoice(aeId, invoiceId, { approval_note: ar ? "مطابقة ثلاثية سليمة." : "Three-way match completed without exception." });
      if (!approved.ok) throw new Error(errorText(approved, ar ? "تعذر اعتماد فاتورة المورد." : "Could not approve supplier invoice."));
      const posted = await apiClient.postSupplierInvoice(aeId, invoiceId, {});
      if (!posted.ok) throw new Error(errorText(posted, ar ? "تعذر ترحيل فاتورة المورد." : "Could not post supplier invoice."));
      const invoiceList = await apiClient.listSupplierInvoices(aeId);
      if (!invoiceList.ok) throw new Error(errorText(invoiceList, ar ? "تعذر إعادة تحميل فواتير المورد." : "Could not reload supplier invoices."));
      const invoice = invoiceList.data?.supplier_invoices?.find((item) => item.id === invoiceId) ?? created.data;
      setPoSupplierInvoice(invoice as P2pSupplierInvoice);
      setNotice(ar ? "اكتملت المطابقة الثلاثية واعتماد فاتورة المورد وترحيلها من الاستلام المرتبط بأمر الشراء." : "Three-way match, supplier-invoice approval and posting completed from the PO-linked goods receipt.");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : (ar ? "فشل إنشاء/ترحيل فاتورة المورد." : "Supplier-invoice workflow failed."));
    } finally { setBusy(false); }
  };

  const convertQuotation = () => {
    if (!selectedId || !perms.includes("sales_invoice.create")) return;
    void perform("M07 quotation.convert-to-order", () => apiClient.convertQuotationToOrder(aeId, selectedId, { order_date: actionDate }));
  };

  const selectPosSession = async (sessionId: string) => {
    setSelectedId(sessionId);
    setError(null); setNotice(null);
    setPosOrders([]);
    const session = rows.map(recordOf).find((row) => row.id === sessionId);
    setPosCheckoutPayload(JSON.stringify({
      pos_session_id: sessionId,
      currency_code: textOf(session?.currency_code),
      lines: [{ item_id: "", warehouse_id: "", qty_scaled: "100", unit_price_minor: "0", tax_category: "exempt" }],
    }, null, 2));
    setLoading(true);
    try {
      const result = await apiClient.listPosOrders(aeId, sessionId);
      if (!result.ok) throw new Error(errorText(result, ar ? "تعذر تحميل طلبات الجلسة." : "Could not load POS orders."));
      setPosOrders(responseItems(result));
    } catch (err) {
      setError(err instanceof Error ? err.message : (ar ? "تعذر تحميل طلبات الجلسة." : "Could not load POS orders."));
    } finally { setLoading(false); }
  };

  const closePosSession = () => {
    if (!selectedId || !perms.includes("cash_receipt.create")) return;
    if (!/^\d+$/.test(closingCounted)) { setError(ar ? "أدخل رصيد الإقفال بوحدة صغرى صحيحة." : "Enter an integer minor-unit closing count."); return; }
    void perform("M09 POS session.close", () => apiClient.closePosSession(aeId, selectedId, { closing_counted_minor: closingCounted }));
  };

  const createBackup = () => {
    if (!perms.includes("export.backup.export")) return;
    void perform("M56 backup.create", () => apiClient.createBackupJob(aeId, { notes: backupNotes.trim() || null }));
  };
  const selectBackup = async (id: string) => {
    setSelectedId(id);
    setError(null);
    setSelectedBackup((rows.map(recordOf).find((r) => r.id === id) ?? null) as unknown as E3BackupJob | null);
    setBusy(true);
    try {
      const result = await apiClient.getBackupJob(aeId, id);
      if (!result.ok) throw new Error(errorText(result, ar ? "تعذر تحميل تفاصيل النسخة." : "Could not load backup details."));
      setBackupDetail(recordOf(result.data));
      setSelectedBackup(recordOf(result.data) as unknown as E3BackupJob);
    } catch (err) { setError(err instanceof Error ? err.message : "Backup detail read failed."); }
    finally { setBusy(false); }
  };
  const verifyBackup = () => {
    if (!selectedId || !canRestoreBackup) return;
    void perform("M56 verify-restore (non-destructive)", () => apiClient.verifyBackupRestore(aeId, selectedId, { notes: ar ? "تحقق استعادة غير هدّام" : "Non-destructive restore verification" }));
  };

  const inputClass = "w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm";
  const buttonClass = "min-h-[44px] rounded-lg bg-[#881C2D] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
  const secondaryButton = "min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-semibold disabled:opacity-50";
  const selected = rows.map(recordOf).find((row) => row.id === selectedId);
  const displayFields = (row: JsonRecord) => [
    ["ID", row.id], ["Document", row.document_number], ["Status", row.status],
    ["Amount (minor)", row.grand_total_minor], ["Currency", row.currency_code],
    ["SHA-256", row.checksum_sha256 ?? row.sha256_hex], ["Encryption", row.encryption_alg],
    ["Verification", row.verification_status], ["Created", row.created_at_utc],
  ].filter((entry) => entry[1] !== undefined && entry[1] !== null && entry[1] !== "");

  return <section className="space-y-5" data-testid="e3-operational-workspace">
    <header className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-[#881C2D]">E3 · V1.0 CORE OPERATIONS</p>
      <h2 className="mt-1 text-xl font-bold text-slate-900 dark:text-white">{ar ? "مساحة عمليات E3" : "E3 operations workspace"}</h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{ar ? "عمليات متصلة بالخادم فقط، مع صلاحيات منفصلة وسجل خادمي. أدخل حمولة JSON مطابقة للعقد عند إنشاء المستندات." : "Online-only server-backed workflows with per-action permissions and server audit. Enter canonical contract JSON for document creation."}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {MODULES.map((item) => <button key={item.code} type="button" data-testid={"e3-tab-" + item.code} onClick={() => { setModuleCode(item.code); setSelectedId(""); setResultText(""); }} className={moduleCode === item.code ? buttonClass : secondaryButton}>{item.code} · {ar ? item.ar : item.en}</button>)}
      </div>
    </header>
    {error && <div role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/30 dark:text-rose-200">{error}</div>}
    {notice && <div role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">{notice}</div>}
    {!isOnline && <p className="text-sm text-amber-700 dark:text-amber-300">{ar ? "الاتصال المباشر مطلوب؛ لا توجد قاعدة مالية أو قائمة انتظار محلية." : "A live connection is required; there is no local financial ledger or offline outbox."}</p>}
    {!canRead && <p className="rounded-lg bg-slate-50 dark:bg-slate-900 p-3 text-sm text-slate-500">{ar ? "لا تملك إذن القراءة لهذا المسار. ستظل عمليات الإنشاء متاحة فقط عند امتلاك إذنها الصريح." : "Read access is not granted for this route. Create actions remain available only when their exact permission is present."}</p>}

    {moduleCode !== "M56" ? <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      <section className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">{ar ? "حمولة المستند المعيارية" : "Canonical document payload"}</h3>
          <span className="text-xs text-slate-500">{moduleCode} · REST</span>
        </div>
        {moduleCode !== "M09" && <textarea className={inputClass + " min-h-[300px] font-mono text-xs"} spellCheck={false} value={payloads[editableModule]} onChange={(e) => setPayloads((prev) => ({ ...prev, [editableModule]: e.target.value }))} disabled={!isOnline || busy} data-testid={"e3-payload-" + moduleCode}/>}
        {moduleCode === "M09" && <>
          <p className="text-xs text-slate-500">{ar ? "افتح الجلسة أولاً، ثم اخترها من السجل لتحميل طلباتها. يجب أن يحتوي Checkout على pos_session_id وبنود البيع وعقد ضريبة صريح." : "Open a session first, then select it from the register to load its orders. Checkout requires pos_session_id, sale lines and an explicit tax contract."}</p>
          <textarea className={inputClass + " min-h-[260px] font-mono text-xs"} spellCheck={false} value={payloads.M09} onChange={(e) => setPayloads((prev) => ({ ...prev, M09: e.target.value }))} disabled={!isOnline || busy} data-testid="e3-payload-M09-open"/>
          <textarea className={inputClass + " min-h-[260px] font-mono text-xs"} spellCheck={false} value={posCheckoutPayload} onChange={(e) => setPosCheckoutPayload(e.target.value)} disabled={!isOnline || busy || !selectedId} data-testid="e3-payload-M09-checkout"/>
        </>}
        <p className="text-xs text-slate-500">{ar ? "لا تُستخدم قيم افتراضية مالية. أكمل المعرّفات والتواريخ والمبالغ من سياق المنشأة الفعلي. جميع المبالغ أعداد صحيحة بوحدة العملة الصغرى." : "No financial defaults are inferred. Supply IDs, dates and amounts from the live entity context. All money values are integer minor units."}</p>
        <div className="flex flex-wrap gap-2">
          {moduleCode === "M07" && <>
            <button type="button" data-testid="e3-create-quotation" className={buttonClass} disabled={!isOnline || busy || !perms.includes("sales_invoice.create")} onClick={() => submitPayload("create")}>{ar ? "إنشاء عرض سعر" : "Create quotation"}</button>
            <button type="button" data-testid="e3-create-quotation-revision" className={secondaryButton} disabled={!isOnline || busy || !selectedId || !perms.includes("sales_invoice.create")} onClick={() => submitPayload("revision")}>{ar ? "إنشاء إصدار جديد" : "Create revision"}</button>
          </>}
          {moduleCode === "M08" && <button type="button" data-testid="e3-create-sales-order" className={buttonClass} disabled={!isOnline || busy || !perms.includes("sales_invoice.create")} onClick={() => submitPayload("create")}>{ar ? "إنشاء أمر بيع" : "Create sales order"}</button>}
          {moduleCode === "M09" && <>
            <button type="button" data-testid="e3-open-pos-session" className={buttonClass} disabled={!isOnline || busy || !perms.includes("cash_receipt.create")} onClick={() => submitPayload("create")}>{ar ? "فتح جلسة POS" : "Open POS session"}</button>
            <button type="button" data-testid="e3-pos-checkout" className={secondaryButton} disabled={!isOnline || busy || !selectedId || !perms.includes("sales_invoice.create")} onClick={() => submitPayload("checkout")}>{ar ? "تنفيذ Checkout" : "Checkout order"}</button>
          </>}
          {moduleCode === "M11" && <>
            <p className="text-xs text-slate-500">{ar ? "اختر أمر البيع من السجل ثم أدخل معرفات سطور الأمر والكميات المتبقية في حمولة التسليم." : "Select a sales order from the register, then enter its line IDs and undelivered quantities in the delivery payload."}</p>
            <button type="button" data-testid="e3-prepare-delivery" className={buttonClass} disabled={!isOnline || busy || !selectedId || !perms.includes("sales_invoice.create")} onClick={() => {
              const order = rows.map(recordOf).find((row) => row.id === selectedId);
              const orderLines = Array.isArray(order?.lines) ? order.lines.map(recordOf) : [];
              if (!order || orderLines.length === 0) {
                setError(ar
                  ? "واجهة القراءة الخلفية لا تعيد سطور أمر البيع. لن تُنشأ حمولة تسليم بمعرّفات أو كميات مخمّنة؛ يلزم تحديث عقد GET /sales-orders لإرجاع سطور الأمر."
                  : "The sales-order read API omitted its lines. No delivery payload will be fabricated; GET /sales-orders must return real line IDs and quantities.");
                return;
              }
              const partial = textOf(order.status) === "partially_delivered";
              const lines = orderLines.map((line) => {
                const remaining = textOf(line.qty_remaining_scaled ?? line.qty_open_scaled);
                const ordered = textOf(line.qty_ordered_scaled);
                return {
                  sales_order_line_id: textOf(line.id),
                  warehouse_id: textOf(line.warehouse_id),
                  qty_delivered_scaled: partial ? remaining : ordered,
                };
              });
              if (lines.some((line) => !line.sales_order_line_id || !line.warehouse_id || !/^\\d+$/.test(line.qty_delivered_scaled) || BigInt(line.qty_delivered_scaled) <= 0n)) {
                setError(ar
                  ? "بيانات سطور الأمر لا تتضمن معرّفات وكمية متبقية صحيحة من الخادم؛ أُوقفت التهيئة لمنع التسليم الزائد."
                  : "The server did not return valid line IDs and remaining quantities; preparation stopped to prevent over-delivery.");
                return;
              }
              setError(null);
              setPayloads((prev) => ({ ...prev, M11: JSON.stringify({
                sales_order_id: selectedId,
                movement_date: actionDate,
                reference_note: "Delivery against selected sales order",
                lines,
              }, null, 2) }));
            }}>{ar ? "تهيئة حمولة التسليم من الأمر المحدد" : "Prepare delivery payload from selected order"}</button>
            <button type="button" data-testid="e3-create-delivery" className={secondaryButton} disabled={!isOnline || busy || !selectedId || !perms.includes("sales_invoice.create")} onClick={() => submitPayload("delivery")}>{ar ? "إنشاء مستند تسليم" : "Create delivery"}</button>
          </>}
          {moduleCode === "M14" && <button type="button" data-testid="e3-create-purchase-order" className={buttonClass} disabled={!isOnline || busy || !perms.includes("supplier_invoice.create")} onClick={() => submitPayload("create")}>{ar ? "إنشاء أمر شراء" : "Create purchase order"}</button>}
        </div>
      </section>
      <section className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
        <h3 className="font-bold">{ar ? "الإجراءات على المستند المحدد" : "Actions on selected document"}</h3>
        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">{ar ? "معرّف المستند" : "Selected document ID"}
          <input className={inputClass + " mt-1 font-mono"} value={selectedId} onChange={(e) => setSelectedId(e.target.value)} placeholder="UUID" disabled={busy} data-testid="e3-selected-id-input"/>
        </label>
        {(moduleCode === "M07" || moduleCode === "M08" || moduleCode === "M14") && <>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">{ar ? "الحالة المستهدفة" : "Target status"}
            <select className={inputClass + " mt-1"} value={targetStatus} onChange={(e) => setTargetStatus(e.target.value)} data-testid="e3-target-status">
              {(moduleCode === "M07" ? ["sent", "accepted", "expired"] : moduleCode === "M08" ? ["open", "cancelled"] : ["approved", "open", "cancelled"]).map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </label>
          <button type="button" data-testid="e3-transition-selected" className={secondaryButton} onClick={transitionSelected} disabled={!isOnline || busy || !selectedId || (moduleCode === "M14" ? !perms.includes("supplier_invoice.create") : !perms.includes("sales_invoice.create"))}>{ar ? "تحديث الحالة" : "Transition status"}</button>
        </>}
        {moduleCode === "M07" && <>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">{ar ? "تاريخ أمر البيع الناتج" : "Converted sales-order date"}<input className={inputClass + " mt-1"} type="date" value={actionDate} onChange={(e) => setActionDate(e.target.value)} data-testid="e3-convert-order-date"/></label>
          <button type="button" data-testid="e3-convert-quotation" className={secondaryButton} onClick={convertQuotation} disabled={!isOnline || busy || !selectedId || !perms.includes("sales_invoice.create")}>{ar ? "تحويل العرض إلى أمر بيع" : "Convert to sales order"}</button>
        </>}
        {moduleCode === "M09" && <>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">{ar ? "الرصيد المعدود عند الإقفال (صغرى)" : "Counted closing amount (minor)"}<input className={inputClass + " mt-1"} inputMode="numeric" value={closingCounted} onChange={(e) => setClosingCounted(e.target.value)} data-testid="e3-pos-closing-counted"/></label>
          <button type="button" data-testid="e3-close-pos-session" className={secondaryButton} onClick={closePosSession} disabled={!isOnline || busy || !selectedId || !perms.includes("cash_receipt.create")}>{ar ? "إقفال جلسة POS" : "Close POS session"}</button>
        </>}
        {moduleCode === "M14" && <>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">{ar ? "تاريخ الاستلام/فاتورة المورد" : "Receipt / supplier invoice date"}<input className={inputClass + " mt-1"} type="date" value={actionDate} onChange={(e) => setActionDate(e.target.value)} disabled={busy} data-testid="e3-action-date"/></label>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">{ar ? "ملاحظات الاستلام" : "Goods receipt notes"}<input className={inputClass + " mt-1"} value={receiptNotes} onChange={(e) => setReceiptNotes(e.target.value)} maxLength={1000} disabled={busy}/></label>
          <button type="button" data-testid="m14-create-post-gr" className={secondaryButton} onClick={() => void receiveSelectedPurchaseOrder()} disabled={!isOnline || busy || !selectedId || !canReceiveGoods}>{ar ? "إنشاء وفحص وقبول وترحيل GR" : "Create, inspect, accept & post GR"}</button>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">{ar ? "مرجع فاتورة المورد" : "Supplier invoice reference"}<input className={inputClass + " mt-1"} value={supplierInvoiceReference} onChange={(e) => setSupplierInvoiceReference(e.target.value)} maxLength={120} disabled={busy} data-testid="m14-supplier-invoice-reference"/></label>
          <button type="button" data-testid="m14-create-post-supplier-invoice" className={secondaryButton} onClick={() => void createAndPostSupplierInvoiceFromReceipt()} disabled={!isOnline || busy || !selectedId || !poReceipt || !canCreatePostSupplierInvoice}>{ar ? "مطابقة وإنشاء واعتماد وترحيل فاتورة المورد" : "Match, create, approve & post supplier invoice"}</button>
          {poReceipt && <p data-testid="m14-gr-result" className="text-xs text-slate-600 dark:text-slate-300">{ar ? "سند الاستلام" : "Goods receipt"}: <span className="font-mono">{poReceipt.document_number}</span> · {poReceipt.status}</p>}
          {poSupplierInvoice && <p data-testid="m14-si-result" className="text-xs text-slate-600 dark:text-slate-300">{ar ? "فاتورة المورد" : "Supplier invoice"}: <span className="font-mono">{poSupplierInvoice.document_number}</span> · {poSupplierInvoice.status} · {poSupplierInvoice.match_status}</p>}
          {!canReceiveGoods && <p className="text-xs text-slate-500">{ar ? "يلزم stock_movement.read وstock_adjustment.create وapproval.approve وstock_adjustment.post." : "Requires stock_movement.read, stock_adjustment.create, approval.approve and stock_adjustment.post."}</p>}
          {!canCreatePostSupplierInvoice && <p className="text-xs text-slate-500">{ar ? "يلزم supplier_invoice.create/match وapproval.approve وsupplier_invoice.post." : "Requires supplier_invoice.create/match, approval.approve and supplier_invoice.post."}</p>}
        </>}
        <button type="button" className={secondaryButton} onClick={() => void refresh()} disabled={!isOnline || loading || busy}>{loading ? (ar ? "جارٍ التحميل..." : "Loading...") : (ar ? "تحديث السجل" : "Refresh records")}</button>
      </section>
    </div> : <section className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
      <h3 className="font-bold">{ar ? "إدارة النسخ الاحتياطي المشفر" : "Encrypted backup management"}</h3>
      <p className="text-sm text-slate-500">{ar ? "يُنشئ الخادم نسخة AES-256-GCM ويعرض SHA-256 وبصمة الدفتر. التحقق غير هدّام ولا ينفذ استعادة إنتاجية." : "The server creates an AES-256-GCM snapshot and exposes SHA-256 and ledger fingerprint. Verification is non-destructive; it does not perform a production restore."}</p>
      <label className="block text-xs font-semibold">{ar ? "ملاحظات المهمة" : "Backup notes"}
        <input className={inputClass + " mt-1"} value={backupNotes} onChange={(e) => setBackupNotes(e.target.value)} maxLength={500} disabled={busy}/>
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" data-testid="m56-create-backup" className={buttonClass} onClick={createBackup} disabled={!isOnline || busy || !perms.includes("export.backup.export")}>{ar ? "إنشاء نسخة احتياطية مشفرة" : "Create encrypted backup"}</button>
        <button type="button" className={secondaryButton} onClick={() => void refresh()} disabled={!isOnline || loading || busy}>{ar ? "تحديث السجل" : "Refresh history"}</button>
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-slate-50 dark:bg-slate-950"><tr><th className="p-3 text-start">ID</th><th className="p-3 text-start">{ar ? "التشفير" : "Encryption"}</th><th className="p-3 text-start">SHA-256</th><th className="p-3 text-start">{ar ? "التحقق" : "Verification"}</th><th className="p-3 text-start">{ar ? "التاريخ" : "Created"}</th></tr></thead>
          <tbody>{rows.map((raw) => { const row = recordOf(raw); return <tr key={textOf(row.id)} className="border-t border-slate-100 dark:border-slate-800"><td className="p-3"><button type="button" className="font-mono text-xs text-[#881C2D] underline" onClick={() => void selectBackup(textOf(row.id))}>{textOf(row.id)}</button></td><td className="p-3">{textOf(row.encryption_alg)}</td><td className="p-3 font-mono text-xs break-all">{textOf(row.checksum_sha256 ?? row.sha256_hex)}</td><td className="p-3">{textOf(row.verification_status)}</td><td className="p-3">{textOf(row.created_at_utc)}</td></tr>; })}</tbody>
        </table>
        {rows.length === 0 && <p className="p-4 text-sm text-slate-500">{ar ? "لا توجد مهام نسخ." : "No backup jobs found."}</p>}
      </div>
      {selectedBackup && <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3" data-testid="m56-backup-detail">
        <h4 className="font-semibold">{ar ? "تفاصيل النسخة المحددة" : "Selected backup details"}</h4>
        <dl className="grid grid-cols-1 md:grid-cols-2 gap-3">{displayFields(recordOf(backupDetail ?? selectedBackup)).map(([label, value]) => <div key={String(label)}><dt className="text-xs text-slate-500">{String(label)}</dt><dd className="break-all font-mono text-xs">{textOf(value)}</dd></div>)}</dl>
        <button type="button" data-testid="m56-verify-restore" className={buttonClass} onClick={verifyBackup} disabled={!isOnline || busy || !selectedId || !canRestoreBackup}>{ar ? "التحقق من SHA-256 واستعادة غير هدّامة" : "Verify checksum & non-destructive restore"}</button>
        {!canRestoreBackup && <p className="text-xs text-slate-500">{ar ? "يلزم export.backup.restore لإجراء التحقق." : "The export.backup.restore permission is required to run verification."}</p>}
      </div>}
    </section>}

    {canRead && moduleCode !== "M56" && <section className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
      <div className="flex items-center justify-between gap-2"><h3 className="font-bold">{ar ? "سجل المستندات" : "Document register"}</h3><span className="text-xs text-slate-500">{rows.length}</span></div>
      {loading ? <p className="text-sm text-slate-500">{ar ? "جارٍ التحميل..." : "Loading..."}</p> : rows.length === 0 ? <p className="text-sm text-slate-500">{ar ? "لا توجد سجلات." : "No records found."}</p> :
        <div className="overflow-x-auto"><table className="w-full min-w-[600px] text-sm"><thead className="bg-slate-50 dark:bg-slate-950"><tr><th className="p-3 text-start">ID</th><th className="p-3 text-start">{ar ? "رقم المستند" : "Document"}</th><th className="p-3 text-start">{ar ? "الحالة" : "Status"}</th><th className="p-3 text-end">{ar ? "الإجمالي (صغرى)" : "Total (minor)"}</th><th className="p-3 text-start">{ar ? "تحديد" : "Select"}</th></tr></thead><tbody>{rows.map((raw) => { const row = recordOf(raw); return <tr key={textOf(row.id)} className="border-t border-slate-100 dark:border-slate-800"><td className="p-3 font-mono text-xs">{textOf(row.id)}</td><td className="p-3">{textOf(row.document_number ?? row.template_code ?? row.session_code)}</td><td className="p-3">{textOf(row.status)}</td><td className="p-3 text-end tabular-nums">{textOf(row.grand_total_minor ?? row.opening_float_minor ?? row.currency_code)}</td><td className="p-3"><button type="button" data-testid={"e3-select-row-" + textOf(row.id)} className="text-[#881C2D] underline text-xs" onClick={() => moduleCode === "M09" ? void selectPosSession(textOf(row.id)) : setSelectedId(textOf(row.id))}>{ar ? "اختيار" : "Select"}</button></td></tr>; })}</tbody></table></div>}
      {selected && <p className="text-xs text-slate-500">{ar ? "المحدد" : "Selected"}: <span className="font-mono">{textOf(selected.id)}</span></p>}
      {moduleCode === "M09" && selectedId && <div data-testid="m09-pos-orders" className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2">
        <h4 className="font-semibold">{ar ? "طلبات جلسة POS المحددة" : "Orders in selected POS session"}</h4>
        {posOrders.length === 0 ? <p className="text-xs text-slate-500">{ar ? "لا توجد طلبات في الجلسة." : "No orders in this session."}</p> : posOrders.map((raw, index) => { const order = recordOf(raw); return <p key={textOf(order.id) || index} className="text-xs text-slate-500">{textOf(order.document_number ?? order.id)} · {textOf(order.status)} · {textOf(order.grand_total_minor)} {textOf(order.currency_code)}</p>; })}
      </div>}
      {moduleCode === "M14" && selected && Array.isArray(selected.lines) && <div data-testid="m14-selected-po-lines" className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
        <p className="text-xs font-semibold">{ar ? "بنود أمر الشراء" : "Purchase order lines"}</p>
        {(selected.lines as unknown[]).map((raw, index) => { const line = recordOf(raw); return <p key={textOf(line.id) || index} className="text-xs text-slate-500">{textOf(line.description)} · {textOf(line.qty_ordered_scaled)} · {textOf(line.unit_cost_minor)} · {textOf(line.line_kind)}</p>; })}
      </div>}
    </section>}
    {resultText && <details className="rounded-lg border border-slate-200 dark:border-slate-800 p-3"><summary className="cursor-pointer text-sm font-semibold">{ar ? "نتيجة آخر عملية" : "Last operation response"}</summary><pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">{resultText}</pre></details>}
    <p className="text-xs text-slate-500">{ar ? "يظل ربط أمر الشراء بسند الاستلام وفاتورة المورد عبر P2P، ولا تُنشأ قيود أو دفاتر مالية محلية في الويب." : "Purchase-order receipt and supplier-invoice linkage remains in the P2P workflow; the web client does not create local financial ledgers."}</p>
  </section>;
};
