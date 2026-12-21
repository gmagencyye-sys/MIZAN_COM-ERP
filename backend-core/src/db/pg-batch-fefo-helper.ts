import { randomUUID } from "node:crypto";
import { MizanApiError } from "../contracts/error-catalog.js";
import { normalizeDate, type PgTxClient } from "./pg-p2p-helpers.js";

export type BatchDocumentType =
  | "GOODS_RECEIPT"
  | "GOODS_RECEIPT_REVERSAL"
  | "SALES_INVOICE"
  | "SALES_RETURN"
  | "PURCHASE_RETURN"
  | "STOCK_TRANSFER_OUT"
  | "STOCK_TRANSFER_IN"
  | "STOCK_COUNT"
  | "STOCK_ADJUSTMENT";

export type ExpiryPolicyMode = "ALLOW" | "WARN" | "BLOCK";

export interface DispatchedBatchSlice {
  readonly batch_id: string;
  readonly lot_number: string;
  readonly production_date: string | null;
  readonly received_date: string;
  readonly expiry_date: string | null;
  readonly supplier_party_id: string | null;
  readonly unit_scale: number;
  readonly quantity_scaled: string;
}

export interface ExpiryWarningEffect {
  readonly type: "batch.expiry_warning";
  readonly item_id: string;
  readonly batch_id: string;
  readonly lot_number: string;
  readonly expiry_date: string;
  readonly quantity_scaled: string;
}

export interface ConsumedBatchSlice {
  readonly batch_id: string;
  readonly lot_number: string;
  readonly production_date: string | null;
  readonly received_date: string;
  readonly expiry_date: string | null;
  readonly supplier_party_id: string | null;
  readonly unit_scale: number;
  readonly quantity_scaled: string;
  readonly balance_after_scaled: string;
  readonly is_expired: boolean;
}

export interface ConsumedBatchResult {
  readonly primaryBatchId: string | null;
  readonly primaryLotNumber: string | null;
  readonly slices: readonly ConsumedBatchSlice[];
  readonly expiryWarnings: readonly ExpiryWarningEffect[];
}

export interface ReceivedBatchResult {
  readonly batchId: string;
  readonly lotNumber: string;
  readonly quantityAfterScaled: bigint;
  readonly status: "ACTIVE" | "EXPIRED" | "DEPLETED" | "QUARANTINED";
}

interface LockedBatchRow {
  readonly id: string;
  readonly lot_number: string;
  readonly status: "ACTIVE" | "EXPIRED" | "DEPLETED" | "QUARANTINED";
  readonly quantity_on_hand_scaled: string;
  readonly reserved_quantity_scaled: string;
  readonly unit_scale: number;
  readonly production_date: unknown;
  readonly received_date: unknown;
  readonly expiry_date: unknown;
  readonly supplier_party_id: string | null;
}

export async function getItemBatchPolicyInTx(
  tx: PgTxClient,
  aeId: string,
  itemId: string
): Promise<{
  readonly trackBatches: boolean;
  readonly trackExpiry: boolean;
  readonly expiryPolicy: ExpiryPolicyMode;
}> {
  const res = await tx.query<{
    track_batches: boolean;
    track_expiry: boolean;
    expiry_policy: string;
  }>(
    `SELECT track_batches, track_expiry, expiry_policy
     FROM public.items
     WHERE accounting_entity_id = $1 AND id = $2
     LIMIT 1`,
    [aeId, itemId]
  );
  const row = res.rows[0];
  if (!row) {
    throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `Item ${itemId} not found in accounting entity.`);
  }
  const policy = (row.expiry_policy ?? "WARN").toUpperCase();
  return {
    trackBatches: Boolean(row.track_batches),
    trackExpiry: Boolean(row.track_expiry),
    expiryPolicy: policy === "ALLOW" || policy === "BLOCK" ? policy : "WARN",
  };
}

export async function shouldUseBatchEngineInTx(
  tx: PgTxClient,
  params: {
    readonly aeId: string;
    readonly itemId: string;
    readonly warehouseId?: string | null;
    readonly hasExplicitBatchHint: boolean;
  }
): Promise<{
  readonly enabled: boolean;
  readonly trackBatches: boolean;
  readonly trackExpiry: boolean;
  readonly expiryPolicy: ExpiryPolicyMode;
}> {
  const policy = await getItemBatchPolicyInTx(tx, params.aeId, params.itemId);
  if (params.hasExplicitBatchHint || policy.trackBatches || policy.trackExpiry) {
    return {
      enabled: true,
      ...policy,
    };
  }

  const existsRes = params.warehouseId
    ? await tx.query<{ has_batch: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM public.item_batches
           WHERE accounting_entity_id = $1 AND item_id = $2 AND warehouse_id = $3
         ) AS has_batch`,
        [params.aeId, params.itemId, params.warehouseId]
      )
    : await tx.query<{ has_batch: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM public.item_batches
           WHERE accounting_entity_id = $1 AND item_id = $2
         ) AS has_batch`,
        [params.aeId, params.itemId]
      );

  return {
    enabled: Boolean(existsRes.rows[0]?.has_batch),
    ...policy,
  };
}

export function buildAutoLotNumber(documentNumber: string, lineNo: number): string {
  const cleanDoc = documentNumber.trim().replace(/\s+/g, "-");
  return `AUTO-${cleanDoc}-L${lineNo}`.slice(0, 128);
}

export async function receiveBatchInTx(
  tx: PgTxClient,
  params: {
    readonly aeId: string;
    readonly itemId: string;
    readonly warehouseId: string;
    readonly lotNumber: string;
    readonly productionDate?: string | null;
    readonly expiryDate?: string | null;
    readonly receivedDate: string;
    readonly quantityScaled: bigint;
    readonly unitScale: number;
    readonly supplierPartyId?: string | null;
    readonly documentType: BatchDocumentType;
    readonly documentId: string;
    readonly documentLineId?: string | null;
    readonly stockMovementId?: string | null;
    readonly actorUserId: string;
    readonly nowUtcIso: string;
  }
): Promise<ReceivedBatchResult> {
  if (params.quantityScaled <= 0n) {
    throw new MizanApiError("VALIDATION_FAILED", "Batch receipt quantity must be strictly positive.");
  }
  const cleanLot = params.lotNumber.trim();
  if (cleanLot.length === 0 || cleanLot.length > 128) {
    throw new MizanApiError("VALIDATION_FAILED", "lot_number must be between 1 and 128 characters.");
  }
  if (params.productionDate && params.expiryDate && params.expiryDate < params.productionDate) {
    throw new MizanApiError("VALIDATION_FAILED", "expiry_date must be greater than or equal to production_date.");
  }

  const existingRes = await tx.query<LockedBatchRow>(
    `SELECT id, lot_number, status, quantity_on_hand_scaled::text, reserved_quantity_scaled::text,
            unit_scale, production_date, received_date, expiry_date, supplier_party_id
     FROM public.item_batches
     WHERE accounting_entity_id = $1
       AND item_id = $2
       AND warehouse_id = $3
       AND lot_number = $4
     FOR UPDATE`,
    [params.aeId, params.itemId, params.warehouseId, cleanLot]
  );

  const existing = existingRes.rows[0];
  let batchId: string;
  let nextQty: bigint;
  let nextStatus: "ACTIVE" | "EXPIRED" | "DEPLETED" | "QUARANTINED";

  if (existing) {
    if (existing.status === "QUARANTINED") {
      throw new MizanApiError(
        "CONFLICT",
        `Cannot receive stock into quarantined batch ${cleanLot}.`,
        {
          conflict_reason: "BATCH_QUARANTINED",
          batch_id: existing.id,
          lot_number: cleanLot,
        }
      );
    }
    const existingProd = existing.production_date ? normalizeDate(existing.production_date) : null;
    const existingExp = existing.expiry_date ? normalizeDate(existing.expiry_date) : null;
    const effectiveProd = existingProd ?? params.productionDate ?? null;
    const effectiveExp = existingExp ?? params.expiryDate ?? null;
    if (effectiveProd && effectiveExp && effectiveExp < effectiveProd) {
      throw new MizanApiError("VALIDATION_FAILED", "expiry_date must be greater than or equal to production_date.");
    }

    nextQty = BigInt(existing.quantity_on_hand_scaled) + params.quantityScaled;
    nextStatus = effectiveExp && effectiveExp < params.receivedDate ? "EXPIRED" : "ACTIVE";
    batchId = existing.id;

    await tx.query(
      `UPDATE public.item_batches
       SET status = $3,
           quantity_on_hand_scaled = $4::bigint,
           production_date = COALESCE(production_date, $5::date),
           expiry_date = COALESCE(expiry_date, $6::date),
           supplier_party_id = COALESCE(supplier_party_id, $7::uuid),
           updated_at_utc = $8
       WHERE accounting_entity_id = $1 AND id = $2`,
      [
        params.aeId,
        batchId,
        nextStatus,
        nextQty.toString(),
        params.productionDate ?? null,
        params.expiryDate ?? null,
        params.supplierPartyId ?? null,
        params.nowUtcIso,
      ]
    );
  } else {
    batchId = randomUUID();
    nextQty = params.quantityScaled;
    nextStatus = params.expiryDate && params.expiryDate < params.receivedDate ? "EXPIRED" : "ACTIVE";

    await tx.query(
      `INSERT INTO public.item_batches (
         id, accounting_entity_id, item_id, warehouse_id, lot_number, status,
         quantity_on_hand_scaled, reserved_quantity_scaled, unit_scale,
         production_date, received_date, expiry_date,
         supplier_party_id, source_document_type, source_document_id,
         created_at_utc, updated_at_utc
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7::bigint, 0, $8,
         $9::date, $10::date, $11::date,
         $12::uuid, $13::text, $14::uuid,
         $15, $15
       )`,
      [
        batchId,
        params.aeId,
        params.itemId,
        params.warehouseId,
        cleanLot,
        nextStatus,
        nextQty.toString(),
        params.unitScale,
        params.productionDate ?? null,
        params.receivedDate,
        params.expiryDate ?? null,
        params.supplierPartyId ?? null,
        params.documentType,
        params.documentId,
        params.nowUtcIso,
      ]
    );
  }

  await tx.query(
    `INSERT INTO public.item_batch_movements (
       accounting_entity_id, item_batch_id, item_id, warehouse_id, stock_movement_id,
       document_type, document_id, document_line_id, movement_direction,
       quantity_scaled, unit_scale, batch_balance_after_scaled,
       created_by_user_id, created_at_utc
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'IN',$9,$10,$11,$12,$13)`,
    [
      params.aeId,
      batchId,
      params.itemId,
      params.warehouseId,
      params.stockMovementId ?? null,
      params.documentType,
      params.documentId,
      params.documentLineId ?? null,
      params.quantityScaled.toString(),
      params.unitScale,
      nextQty.toString(),
      params.actorUserId,
      params.nowUtcIso,
    ]
  );

  return {
    batchId,
    lotNumber: cleanLot,
    quantityAfterScaled: nextQty,
    status: nextStatus,
  };
}

export async function consumeBatchesFefoInTx(
  tx: PgTxClient,
  params: {
    readonly aeId: string;
    readonly itemId: string;
    readonly warehouseId: string;
    readonly quantityScaled: bigint;
    readonly unitScale: number;
    readonly asOfDate: string;
    readonly expiryPolicy: ExpiryPolicyMode;
    readonly enforceExpiryBlock: boolean;
    readonly preferredBatchId?: string | null;
    readonly preferredLotNumber?: string | null;
    readonly documentType: BatchDocumentType;
    readonly documentId: string;
    readonly documentLineId?: string | null;
    readonly stockMovementId?: string | null;
    readonly actorUserId: string;
    readonly nowUtcIso: string;
  }
): Promise<ConsumedBatchResult> {
  if (params.quantityScaled <= 0n) {
    throw new MizanApiError("VALIDATION_FAILED", "Batch consumption quantity must be strictly positive.");
  }

  const allRes = await tx.query<LockedBatchRow>(
    `SELECT id, lot_number, status, quantity_on_hand_scaled::text, reserved_quantity_scaled::text,
            unit_scale, production_date, received_date, expiry_date, supplier_party_id
     FROM public.item_batches
     WHERE accounting_entity_id = $1
       AND warehouse_id = $2
       AND item_id = $3
     ORDER BY expiry_date ASC NULLS LAST, created_at_utc ASC, id ASC
     FOR UPDATE`,
    [params.aeId, params.warehouseId, params.itemId]
  );

  const selectedPlan: {
    readonly row: LockedBatchRow;
    readonly take: bigint;
    readonly expDate: string | null;
    readonly isExpired: boolean;
  }[] = [];

  if (params.preferredBatchId || params.preferredLotNumber) {
    const cleanPrefLot = params.preferredLotNumber?.trim() || null;
    let targetRow: LockedBatchRow | undefined;

    if (params.preferredBatchId) {
      targetRow = allRes.rows.find((r) => r.id === params.preferredBatchId);
      if (!targetRow) {
        const existsOther = await tx.query<{ id: string }>(
          `SELECT id FROM public.item_batches WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
          [params.aeId, params.preferredBatchId]
        );
        if (!existsOther.rows[0]) {
          throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Specified item batch not found in entity.", {
            batch_id: params.preferredBatchId,
          });
        }
        throw new MizanApiError(
          "VALIDATION_FAILED",
          "Specified item_batch_id does not match the line item and warehouse.",
          { batch_id: params.preferredBatchId }
        );
      }
      if (cleanPrefLot && targetRow.lot_number !== cleanPrefLot) {
        throw new MizanApiError(
          "VALIDATION_FAILED",
          "Specified lot_number does not match the specified item_batch_id.",
          { batch_id: params.preferredBatchId, lot_number: cleanPrefLot }
        );
      }
    } else if (cleanPrefLot) {
      targetRow = allRes.rows.find((r) => r.lot_number === cleanPrefLot);
      if (!targetRow) {
        throw new MizanApiError(
          "CONFLICT",
          `Requested batch lot '${cleanPrefLot}' was not found in warehouse ${params.warehouseId}.`,
          { conflict_reason: "INSUFFICIENT_STOCK", item_id: params.itemId, lot_number: cleanPrefLot }
        );
      }
    }

    if (!targetRow) {
      throw new MizanApiError("CONFLICT", "Requested batch is unavailable.", { conflict_reason: "INSUFFICIENT_STOCK" });
    }
    if (targetRow.status === "QUARANTINED") {
      throw new MizanApiError("CONFLICT", `Batch ${targetRow.lot_number} is QUARANTINED and cannot be issued.`, {
        conflict_reason: "BATCH_QUARANTINED",
        batch_id: targetRow.id,
        lot_number: targetRow.lot_number,
      });
    }

    const available = BigInt(targetRow.quantity_on_hand_scaled) - BigInt(targetRow.reserved_quantity_scaled);
    const expDate = targetRow.expiry_date ? normalizeDate(targetRow.expiry_date) : null;
    const isExpired = Boolean(expDate && expDate < params.asOfDate);

    if (isExpired && params.enforceExpiryBlock && params.expiryPolicy === "BLOCK") {
      throw new MizanApiError(
        "STOCK_UNAVAILABLE",
        `Batch ${targetRow.lot_number} expired on ${expDate} and is blocked by expiry policy BLOCK.`,
        {
          conflict_reason: "BATCH_EXPIRED_BLOCKED",
          error_subcode: "BATCH_EXPIRED_BLOCKED",
          item_id: params.itemId,
          batch_id: targetRow.id,
          lot_number: targetRow.lot_number,
          expiry_date: expDate,
        }
      );
    }

    if (available < params.quantityScaled) {
      throw new MizanApiError(
        "CONFLICT",
        `Insufficient available quantity in batch ${targetRow.lot_number}: available=${available.toString()}, requested=${params.quantityScaled.toString()}.`,
        {
          conflict_reason: "INSUFFICIENT_STOCK",
          item_id: params.itemId,
          batch_id: targetRow.id,
          lot_number: targetRow.lot_number,
        }
      );
    }

    selectedPlan.push({
      row: targetRow,
      take: params.quantityScaled,
      expDate,
      isExpired,
    });
  } else {
    const validCandidates: { row: LockedBatchRow; available: bigint; expDate: string | null }[] = [];
    const expiredCandidates: { row: LockedBatchRow; available: bigint; expDate: string }[] = [];
    let validAvailableTotal = 0n;
    let expiredAvailableTotal = 0n;

    for (const row of allRes.rows) {
      if (row.status === "QUARANTINED" || row.status === "DEPLETED") continue;
      const available = BigInt(row.quantity_on_hand_scaled) - BigInt(row.reserved_quantity_scaled);
      if (available <= 0n) continue;
      const expDate = row.expiry_date ? normalizeDate(row.expiry_date) : null;
      const isExpired = Boolean(expDate && expDate < params.asOfDate);
      if (isExpired && expDate) {
        expiredCandidates.push({ row, available, expDate });
        expiredAvailableTotal += available;
      } else {
        validCandidates.push({ row, available, expDate });
        validAvailableTotal += available;
      }
    }

    if (params.enforceExpiryBlock && params.expiryPolicy === "BLOCK") {
      if (validAvailableTotal < params.quantityScaled) {
        const firstExp = expiredCandidates[0];
        if (firstExp && expiredAvailableTotal > 0n) {
          throw new MizanApiError(
            "STOCK_UNAVAILABLE",
            `Non-expired batch stock (${validAvailableTotal.toString()}) is insufficient for requested ${params.quantityScaled.toString()}; expired batch ${firstExp.row.lot_number} (expired ${firstExp.expDate}) is blocked by expiry policy BLOCK.`,
            {
              conflict_reason: "BATCH_EXPIRED_BLOCKED",
              error_subcode: "BATCH_EXPIRED_BLOCKED",
              item_id: params.itemId,
              batch_id: firstExp.row.id,
              lot_number: firstExp.row.lot_number,
              expiry_date: firstExp.expDate,
            }
          );
        }
        throw new MizanApiError(
          "CONFLICT",
          `Insufficient batch stock in warehouse ${params.warehouseId} for item ${params.itemId}: available=${validAvailableTotal.toString()}, requested=${params.quantityScaled.toString()}.`,
          { conflict_reason: "INSUFFICIENT_STOCK", item_id: params.itemId }
        );
      }

      let remaining = params.quantityScaled;
      for (const c of validCandidates) {
        if (remaining <= 0n) break;
        const take = c.available >= remaining ? remaining : c.available;
        selectedPlan.push({ row: c.row, take, expDate: c.expDate, isExpired: false });
        remaining -= take;
      }
    } else {
      const totalAvailable = validAvailableTotal + expiredAvailableTotal;
      if (totalAvailable < params.quantityScaled) {
        throw new MizanApiError(
          "CONFLICT",
          `Insufficient batch stock in warehouse ${params.warehouseId} for item ${params.itemId}: available=${totalAvailable.toString()}, requested=${params.quantityScaled.toString()}.`,
          { conflict_reason: "INSUFFICIENT_STOCK", item_id: params.itemId }
        );
      }

      let remaining = params.quantityScaled;
      for (const row of allRes.rows) {
        if (remaining <= 0n) break;
        if (row.status === "QUARANTINED" || row.status === "DEPLETED") continue;
        const available = BigInt(row.quantity_on_hand_scaled) - BigInt(row.reserved_quantity_scaled);
        if (available <= 0n) continue;
        const expDate = row.expiry_date ? normalizeDate(row.expiry_date) : null;
        const isExpired = Boolean(expDate && expDate < params.asOfDate);
        const take = available >= remaining ? remaining : available;
        selectedPlan.push({ row, take, expDate, isExpired });
        remaining -= take;
      }
    }
  }

  const slices: ConsumedBatchSlice[] = [];
  const expiryWarnings: ExpiryWarningEffect[] = [];

  for (const step of selectedPlan) {
    const curQty = BigInt(step.row.quantity_on_hand_scaled);
    const newQty = curQty - step.take;
    const nextStatus: "ACTIVE" | "EXPIRED" | "DEPLETED" =
      newQty === 0n ? "DEPLETED" : step.isExpired ? "EXPIRED" : "ACTIVE";

    await tx.query(
      `UPDATE public.item_batches
       SET quantity_on_hand_scaled = $3::bigint,
           status = $4,
           updated_at_utc = $5
       WHERE accounting_entity_id = $1 AND id = $2`,
      [params.aeId, step.row.id, newQty.toString(), nextStatus, params.nowUtcIso]
    );

    await tx.query(
      `INSERT INTO public.item_batch_movements (
         accounting_entity_id, item_batch_id, item_id, warehouse_id, stock_movement_id,
         document_type, document_id, document_line_id, movement_direction,
         quantity_scaled, unit_scale, batch_balance_after_scaled,
         created_by_user_id, created_at_utc
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'OUT',$9,$10,$11,$12,$13)`,
      [
        params.aeId,
        step.row.id,
        params.itemId,
        params.warehouseId,
        params.stockMovementId ?? null,
        params.documentType,
        params.documentId,
        params.documentLineId ?? null,
        step.take.toString(),
        params.unitScale,
        newQty.toString(),
        params.actorUserId,
        params.nowUtcIso,
      ]
    );

    const prodDate = step.row.production_date ? normalizeDate(step.row.production_date) : null;
    const recDate = normalizeDate(step.row.received_date);

    slices.push({
      batch_id: step.row.id,
      lot_number: step.row.lot_number,
      production_date: prodDate,
      received_date: recDate,
      expiry_date: step.expDate,
      supplier_party_id: step.row.supplier_party_id,
      unit_scale: Number(step.row.unit_scale),
      quantity_scaled: step.take.toString(),
      balance_after_scaled: newQty.toString(),
      is_expired: step.isExpired,
    });

    if (step.isExpired && params.expiryPolicy === "WARN" && step.expDate) {
      expiryWarnings.push({
        type: "batch.expiry_warning",
        item_id: params.itemId,
        batch_id: step.row.id,
        lot_number: step.row.lot_number,
        expiry_date: step.expDate,
        quantity_scaled: step.take.toString(),
      });
    }
  }

  return {
    primaryBatchId: slices.length === 1 ? slices[0]!.batch_id : null,
    primaryLotNumber: slices.length === 1 ? slices[0]!.lot_number : null,
    slices,
    expiryWarnings,
  };
}

export async function restoreSalesReturnBatchesInTx(
  tx: PgTxClient,
  params: {
    readonly aeId: string;
    readonly returnId: string;
    readonly returnLineId: string;
    readonly origInvoiceLineId: string;
    readonly itemId: string;
    readonly targetWarehouseId: string;
    readonly quantityScaled: bigint;
    readonly unitScale: number;
    readonly returnDate: string;
    readonly preferredBatchId?: string | null;
    readonly preferredLotNumber?: string | null;
    readonly stockMovementId: string;
    readonly actorUserId: string;
    readonly nowUtcIso: string;
  }
): Promise<{
  readonly primaryBatchId: string | null;
  readonly primaryLotNumber: string | null;
}> {
  if (params.preferredBatchId || params.preferredLotNumber) {
    let targetBatch: LockedBatchRow | undefined;
    if (params.preferredBatchId) {
      const bRes = await tx.query<LockedBatchRow>(
        `SELECT id, lot_number, status, quantity_on_hand_scaled::text, reserved_quantity_scaled::text,
                unit_scale, production_date, received_date, expiry_date, supplier_party_id
         FROM public.item_batches
         WHERE accounting_entity_id = $1 AND id = $2
         LIMIT 1`,
        [params.aeId, params.preferredBatchId]
      );
      targetBatch = bRes.rows[0];
      if (!targetBatch) {
        throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Specified return item_batch_id not found in entity.");
      }
      if (params.preferredLotNumber && targetBatch.lot_number !== params.preferredLotNumber.trim()) {
        throw new MizanApiError("VALIDATION_FAILED", "Specified lot_number does not match item_batch_id.");
      }
    } else if (params.preferredLotNumber) {
      const bRes = await tx.query<LockedBatchRow>(
        `SELECT id, lot_number, status, quantity_on_hand_scaled::text, reserved_quantity_scaled::text,
                unit_scale, production_date, received_date, expiry_date, supplier_party_id
         FROM public.item_batches
         WHERE accounting_entity_id = $1 AND item_id = $2 AND lot_number = $3
         ORDER BY CASE WHEN warehouse_id = $4 THEN 0 ELSE 1 END, created_at_utc ASC
         LIMIT 1`,
        [params.aeId, params.itemId, params.preferredLotNumber.trim(), params.targetWarehouseId]
      );
      targetBatch = bRes.rows[0];
    }

    const received = await receiveBatchInTx(tx, {
      aeId: params.aeId,
      itemId: params.itemId,
      warehouseId: params.targetWarehouseId,
      lotNumber: targetBatch?.lot_number ?? params.preferredLotNumber!.trim(),
      productionDate: targetBatch?.production_date ? normalizeDate(targetBatch.production_date) : null,
      expiryDate: targetBatch?.expiry_date ? normalizeDate(targetBatch.expiry_date) : null,
      receivedDate: targetBatch ? normalizeDate(targetBatch.received_date) : params.returnDate,
      quantityScaled: params.quantityScaled,
      unitScale: params.unitScale,
      supplierPartyId: targetBatch?.supplier_party_id ?? null,
      documentType: "SALES_RETURN",
      documentId: params.returnId,
      documentLineId: params.returnLineId,
      stockMovementId: params.stockMovementId,
      actorUserId: params.actorUserId,
      nowUtcIso: params.nowUtcIso,
    });
    return { primaryBatchId: received.batchId, primaryLotNumber: received.lotNumber };
  }

  // Restore exact batches consumed by the original sales invoice line
  const origMovRes = await tx.query<{
    item_batch_id: string;
    quantity_scaled: string;
    lot_number: string;
    production_date: unknown;
    received_date: unknown;
    expiry_date: unknown;
    supplier_party_id: string | null;
  }>(
    `SELECT ibm.item_batch_id,
            ibm.quantity_scaled::text,
            ib.lot_number,
            ib.production_date,
            ib.received_date,
            ib.expiry_date,
            ib.supplier_party_id
     FROM public.item_batch_movements ibm
     JOIN public.item_batches ib
       ON ib.accounting_entity_id = ibm.accounting_entity_id AND ib.id = ibm.item_batch_id
     WHERE ibm.accounting_entity_id = $1
       AND ibm.document_type = 'SALES_INVOICE'
       AND ibm.document_line_id = $2
       AND ibm.movement_direction = 'OUT'
     ORDER BY ib.expiry_date ASC NULLS LAST, ib.received_date ASC, ibm.created_at_utc ASC, ib.id ASC`,
    [params.aeId, params.origInvoiceLineId]
  );

  if (origMovRes.rows.length === 0) {
    const policyCheck = await shouldUseBatchEngineInTx(tx, {
      aeId: params.aeId,
      itemId: params.itemId,
      warehouseId: params.targetWarehouseId,
      hasExplicitBatchHint: false,
    });
    if (!policyCheck.trackBatches && !policyCheck.trackExpiry) {
      return { primaryBatchId: null, primaryLotNumber: null };
    }
    const received = await receiveBatchInTx(tx, {
      aeId: params.aeId,
      itemId: params.itemId,
      warehouseId: params.targetWarehouseId,
      lotNumber: `AUTO-RET-${params.returnId.slice(0, 8)}`,
      receivedDate: params.returnDate,
      quantityScaled: params.quantityScaled,
      unitScale: params.unitScale,
      documentType: "SALES_RETURN",
      documentId: params.returnId,
      documentLineId: params.returnLineId,
      stockMovementId: params.stockMovementId,
      actorUserId: params.actorUserId,
      nowUtcIso: params.nowUtcIso,
    });
    return { primaryBatchId: received.batchId, primaryLotNumber: received.lotNumber };
  }

  const prevRestoredRes = await tx.query<{ item_batch_id: string; lot_number: string; restored_qty: string }>(
    `SELECT ibm.item_batch_id, ib.lot_number, SUM(ibm.quantity_scaled)::text AS restored_qty
     FROM public.item_batch_movements ibm
     JOIN public.item_batches ib
       ON ib.accounting_entity_id = ibm.accounting_entity_id AND ib.id = ibm.item_batch_id
     JOIN public.sales_return_lines srl
       ON srl.accounting_entity_id = ibm.accounting_entity_id AND srl.id = ibm.document_line_id
     JOIN public.sales_returns sr
       ON sr.accounting_entity_id = srl.accounting_entity_id AND sr.id = srl.sales_return_id
     WHERE ibm.accounting_entity_id = $1
       AND ibm.document_type = 'SALES_RETURN'
       AND ibm.movement_direction = 'IN'
       AND srl.sales_invoice_line_id = $2
       AND sr.status = 'posted'
     GROUP BY ibm.item_batch_id, ib.lot_number`,
    [params.aeId, params.origInvoiceLineId]
  );

  const restoredByLot = new Map<string, bigint>();
  for (const r of prevRestoredRes.rows) {
    restoredByLot.set(r.lot_number, (restoredByLot.get(r.lot_number) ?? 0n) + BigInt(r.restored_qty));
  }

  let remainingToRestore = params.quantityScaled;
  const restoredResults: ReceivedBatchResult[] = [];

  for (const mov of origMovRes.rows) {
    if (remainingToRestore <= 0n) break;
    const issuedQty = BigInt(mov.quantity_scaled);
    const alreadyRestoredForLot = restoredByLot.get(mov.lot_number) ?? 0n;
    const absorb = alreadyRestoredForLot >= issuedQty ? issuedQty : alreadyRestoredForLot;
    if (absorb > 0n) {
      restoredByLot.set(mov.lot_number, alreadyRestoredForLot - absorb);
    }
    const eligibleForMov = issuedQty - absorb;
    if (eligibleForMov <= 0n) continue;

    const take = eligibleForMov >= remainingToRestore ? remainingToRestore : eligibleForMov;
    const rec = await receiveBatchInTx(tx, {
      aeId: params.aeId,
      itemId: params.itemId,
      warehouseId: params.targetWarehouseId,
      lotNumber: mov.lot_number,
      productionDate: mov.production_date ? normalizeDate(mov.production_date) : null,
      expiryDate: mov.expiry_date ? normalizeDate(mov.expiry_date) : null,
      receivedDate: normalizeDate(mov.received_date),
      quantityScaled: take,
      unitScale: params.unitScale,
      supplierPartyId: mov.supplier_party_id,
      documentType: "SALES_RETURN",
      documentId: params.returnId,
      documentLineId: params.returnLineId,
      stockMovementId: params.stockMovementId,
      actorUserId: params.actorUserId,
      nowUtcIso: params.nowUtcIso,
    });
    restoredResults.push(rec);
    remainingToRestore -= take;
  }

  return {
    primaryBatchId: restoredResults.length === 1 ? restoredResults[0]!.batchId : null,
    primaryLotNumber: restoredResults.length === 1 ? restoredResults[0]!.lotNumber : null,
  };
}

export async function reverseGoodsReceiptBatchInTx(
  tx: PgTxClient,
  params: {
    readonly aeId: string;
    readonly reversalId: string;
    readonly origReceiptLineId: string;
    readonly itemId: string;
    readonly warehouseId: string;
    readonly itemBatchId: string | null;
    readonly lotNumber: string | null;
    readonly acceptedQtyScaled: bigint;
    readonly unitScale: number;
    readonly stockMovementId: string | null;
    readonly actorUserId: string;
    readonly nowUtcIso: string;
  }
): Promise<void> {
  if (params.acceptedQtyScaled <= 0n) return;

  let targetId = params.itemBatchId;
  if (!targetId && params.lotNumber) {
    const findRes = await tx.query<{ id: string }>(
      `SELECT id FROM public.item_batches
       WHERE accounting_entity_id = $1 AND item_id = $2 AND warehouse_id = $3 AND lot_number = $4
       LIMIT 1`,
      [params.aeId, params.itemId, params.warehouseId, params.lotNumber]
    );
    targetId = findRes.rows[0]?.id ?? null;
  }
  if (!targetId) return;

  const batchRes = await tx.query<LockedBatchRow>(
    `SELECT id, lot_number, status, quantity_on_hand_scaled::text, reserved_quantity_scaled::text,
            unit_scale, production_date, received_date, expiry_date, supplier_party_id
     FROM public.item_batches
     WHERE accounting_entity_id = $1 AND id = $2
     FOR UPDATE`,
    [params.aeId, targetId]
  );
  const batch = batchRes.rows[0];
  if (!batch) return;

  const onHand = BigInt(batch.quantity_on_hand_scaled);
  const reserved = BigInt(batch.reserved_quantity_scaled);
  const available = onHand - reserved;
  if (available < params.acceptedQtyScaled) {
    throw new MizanApiError(
      "CONFLICT",
      `Cannot reverse goods receipt: batch ${batch.lot_number} has already been partially or fully consumed or reserved (available=${available.toString()}, required=${params.acceptedQtyScaled.toString()}).`,
      {
        conflict_reason: "BATCH_ALREADY_CONSUMED",
        batch_id: batch.id,
        lot_number: batch.lot_number,
      }
    );
  }

  const newQty = onHand - params.acceptedQtyScaled;
  const nextStatus = newQty === 0n ? "DEPLETED" : batch.status;

  await tx.query(
    `UPDATE public.item_batches
     SET quantity_on_hand_scaled = $3::bigint,
         status = $4,
         updated_at_utc = $5
     WHERE accounting_entity_id = $1 AND id = $2`,
    [params.aeId, batch.id, newQty.toString(), nextStatus, params.nowUtcIso]
  );

  await tx.query(
    `INSERT INTO public.item_batch_movements (
       accounting_entity_id, item_batch_id, item_id, warehouse_id, stock_movement_id,
       document_type, document_id, document_line_id, movement_direction,
       quantity_scaled, unit_scale, batch_balance_after_scaled,
       created_by_user_id, created_at_utc
     ) VALUES ($1,$2,$3,$4,$5,'GOODS_RECEIPT_REVERSAL',$6,$7,'OUT',$8,$9,$10,$11,$12)`,
    [
      params.aeId,
      batch.id,
      params.itemId,
      params.warehouseId,
      params.stockMovementId,
      params.reversalId,
      params.origReceiptLineId,
      params.acceptedQtyScaled.toString(),
      params.unitScale,
      newQty.toString(),
      params.actorUserId,
      params.nowUtcIso,
    ]
  );
}
