-- =============================================================================
-- MIZAN ERP — Forward-Only Migration 0021:
--   Batch B0: Atomic FEFO / item_batches Transactional Integration
--
-- Strictly Additive & Idempotent over 0001..0020 (0001..0020 remain 100% immutable).
-- ZERO floating-point SQL types (BIGINT / SMALLINT / NUMERIC / JSONB / TEXT / DATE / TIMESTAMPTZ only).
-- ENABLE + FORCE ROW LEVEL SECURITY on ALL tenant/identity-scoped tables (121 -> 122 tables).
-- =============================================================================

-- 1. Harden public.item_batches against DELETE and add deterministic FEFO index
REVOKE DELETE ON TABLE public.item_batches FROM PUBLIC, mizan_app, mizan_internal;
REVOKE TRUNCATE ON TABLE public.item_batches FROM PUBLIC, mizan_app, mizan_internal;

CREATE INDEX IF NOT EXISTS idx_item_batches_ae_wh_item_fefo
  ON public.item_batches (
    accounting_entity_id,
    warehouse_id,
    item_id,
    status,
    expiry_date ASC NULLS LAST,
    received_date ASC,
    id ASC
  );

-- 2. Immutable Append-Only Item Batch Movements Audit Trail (Table 122)
CREATE TABLE IF NOT EXISTS public.item_batch_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  item_batch_id UUID NOT NULL,
  item_id UUID NOT NULL,
  warehouse_id UUID NOT NULL,
  stock_movement_id UUID NULL,
  document_type TEXT NOT NULL CHECK (document_type IN (
    'GOODS_RECEIPT',
    'GOODS_RECEIPT_REVERSAL',
    'SALES_INVOICE',
    'SALES_RETURN',
    'PURCHASE_RETURN',
    'STOCK_TRANSFER_OUT',
    'STOCK_TRANSFER_IN',
    'STOCK_COUNT',
    'STOCK_ADJUSTMENT'
  )),
  document_id UUID NOT NULL,
  document_line_id UUID NULL,
  movement_direction TEXT NOT NULL CHECK (movement_direction IN ('IN', 'OUT')),
  quantity_scaled BIGINT NOT NULL CHECK (quantity_scaled > 0),
  unit_scale SMALLINT NOT NULL DEFAULT 2 CHECK (unit_scale BETWEEN 0 AND 6),
  batch_balance_after_scaled BIGINT NOT NULL CHECK (batch_balance_after_scaled >= 0),
  created_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, item_batch_id) REFERENCES public.item_batches (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, item_id) REFERENCES public.items (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, warehouse_id) REFERENCES public.warehouses (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, stock_movement_id) REFERENCES public.stock_movements (accounting_entity_id, id)
);

ALTER TABLE public.item_batch_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_batch_movements FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_rls_item_batch_movements ON public.item_batch_movements;
CREATE POLICY p_rls_item_batch_movements ON public.item_batch_movements
  USING (accounting_entity_id = public.fn_current_ae_id())
  WITH CHECK (accounting_entity_id = public.fn_current_ae_id());

REVOKE ALL ON TABLE public.item_batch_movements FROM PUBLIC;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.item_batch_movements FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT ON TABLE public.item_batch_movements TO mizan_app, mizan_internal;

DROP TRIGGER IF EXISTS trg_item_batch_movements_append_only ON public.item_batch_movements;
CREATE TRIGGER trg_item_batch_movements_append_only
  BEFORE UPDATE OR DELETE ON public.item_batch_movements
  FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_append_only();

DROP TRIGGER IF EXISTS trg_item_batch_movements_no_truncate ON public.item_batch_movements;
CREATE TRIGGER trg_item_batch_movements_no_truncate
  BEFORE TRUNCATE ON public.item_batch_movements
  FOR EACH STATEMENT EXECUTE FUNCTION public.fn_enforce_append_only();

CREATE INDEX IF NOT EXISTS idx_item_batch_movements_ae_batch_created
  ON public.item_batch_movements (accounting_entity_id, item_batch_id, created_at_utc ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_item_batch_movements_ae_doc
  ON public.item_batch_movements (accounting_entity_id, document_type, document_id, document_line_id);

-- 3. Extend Operational Document Lines with Nullable Batch/Lot Links (100% Backward Compatible)

-- 3a. public.goods_receipt_lines
ALTER TABLE public.goods_receipt_lines
  ADD COLUMN IF NOT EXISTS lot_number TEXT NULL,
  ADD COLUMN IF NOT EXISTS production_date DATE NULL,
  ADD COLUMN IF NOT EXISTS expiry_date DATE NULL,
  ADD COLUMN IF NOT EXISTS item_batch_id UUID NULL;

-- 3b. public.sales_invoice_lines
ALTER TABLE public.sales_invoice_lines
  ADD COLUMN IF NOT EXISTS item_batch_id UUID NULL,
  ADD COLUMN IF NOT EXISTS lot_number TEXT NULL;

-- 3c. public.sales_return_lines
ALTER TABLE public.sales_return_lines
  ADD COLUMN IF NOT EXISTS item_batch_id UUID NULL,
  ADD COLUMN IF NOT EXISTS lot_number TEXT NULL;

-- 3d. public.purchase_return_lines
ALTER TABLE public.purchase_return_lines
  ADD COLUMN IF NOT EXISTS item_batch_id UUID NULL,
  ADD COLUMN IF NOT EXISTS lot_number TEXT NULL;

-- 3e. public.stock_transfer_lines
ALTER TABLE public.stock_transfer_lines
  ADD COLUMN IF NOT EXISTS item_batch_id UUID NULL,
  ADD COLUMN IF NOT EXISTS lot_number TEXT NULL,
  ADD COLUMN IF NOT EXISTS dispatched_batches_json JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 3f. public.stock_adjustment_lines
ALTER TABLE public.stock_adjustment_lines
  ADD COLUMN IF NOT EXISTS item_batch_id UUID NULL,
  ADD COLUMN IF NOT EXISTS lot_number TEXT NULL,
  ADD COLUMN IF NOT EXISTS production_date DATE NULL,
  ADD COLUMN IF NOT EXISTS expiry_date DATE NULL;

-- 4. Idempotent Composite Foreign Keys & Check Constraints on Line Batch Columns
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.goods_receipt_lines'::regclass AND conname = 'chk_grl_lot_number'
  ) THEN
    ALTER TABLE public.goods_receipt_lines
      ADD CONSTRAINT chk_grl_lot_number
      CHECK (lot_number IS NULL OR char_length(trim(lot_number)) BETWEEN 1 AND 128);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.goods_receipt_lines'::regclass AND conname = 'chk_grl_prod_expiry_dates'
  ) THEN
    ALTER TABLE public.goods_receipt_lines
      ADD CONSTRAINT chk_grl_prod_expiry_dates
      CHECK (production_date IS NULL OR expiry_date IS NULL OR expiry_date >= production_date);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.goods_receipt_lines'::regclass AND conname = 'fk_grl_ae_item_batch'
  ) THEN
    ALTER TABLE public.goods_receipt_lines
      ADD CONSTRAINT fk_grl_ae_item_batch
      FOREIGN KEY (accounting_entity_id, item_batch_id)
      REFERENCES public.item_batches (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.sales_invoice_lines'::regclass AND conname = 'chk_sil_lot_number'
  ) THEN
    ALTER TABLE public.sales_invoice_lines
      ADD CONSTRAINT chk_sil_lot_number
      CHECK (lot_number IS NULL OR char_length(trim(lot_number)) BETWEEN 1 AND 128);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.sales_invoice_lines'::regclass AND conname = 'fk_sil_ae_item_batch'
  ) THEN
    ALTER TABLE public.sales_invoice_lines
      ADD CONSTRAINT fk_sil_ae_item_batch
      FOREIGN KEY (accounting_entity_id, item_batch_id)
      REFERENCES public.item_batches (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.sales_return_lines'::regclass AND conname = 'chk_srl_lot_number'
  ) THEN
    ALTER TABLE public.sales_return_lines
      ADD CONSTRAINT chk_srl_lot_number
      CHECK (lot_number IS NULL OR char_length(trim(lot_number)) BETWEEN 1 AND 128);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.sales_return_lines'::regclass AND conname = 'fk_srl_ae_item_batch'
  ) THEN
    ALTER TABLE public.sales_return_lines
      ADD CONSTRAINT fk_srl_ae_item_batch
      FOREIGN KEY (accounting_entity_id, item_batch_id)
      REFERENCES public.item_batches (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.purchase_return_lines'::regclass AND conname = 'chk_prl_lot_number'
  ) THEN
    ALTER TABLE public.purchase_return_lines
      ADD CONSTRAINT chk_prl_lot_number
      CHECK (lot_number IS NULL OR char_length(trim(lot_number)) BETWEEN 1 AND 128);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.purchase_return_lines'::regclass AND conname = 'fk_prl_ae_item_batch'
  ) THEN
    ALTER TABLE public.purchase_return_lines
      ADD CONSTRAINT fk_prl_ae_item_batch
      FOREIGN KEY (accounting_entity_id, item_batch_id)
      REFERENCES public.item_batches (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.stock_transfer_lines'::regclass AND conname = 'chk_stl_lot_number'
  ) THEN
    ALTER TABLE public.stock_transfer_lines
      ADD CONSTRAINT chk_stl_lot_number
      CHECK (lot_number IS NULL OR char_length(trim(lot_number)) BETWEEN 1 AND 128);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.stock_transfer_lines'::regclass AND conname = 'fk_stl_ae_item_batch'
  ) THEN
    ALTER TABLE public.stock_transfer_lines
      ADD CONSTRAINT fk_stl_ae_item_batch
      FOREIGN KEY (accounting_entity_id, item_batch_id)
      REFERENCES public.item_batches (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.stock_adjustment_lines'::regclass AND conname = 'chk_sal_lot_number'
  ) THEN
    ALTER TABLE public.stock_adjustment_lines
      ADD CONSTRAINT chk_sal_lot_number
      CHECK (lot_number IS NULL OR char_length(trim(lot_number)) BETWEEN 1 AND 128);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.stock_adjustment_lines'::regclass AND conname = 'chk_sal_prod_expiry_dates'
  ) THEN
    ALTER TABLE public.stock_adjustment_lines
      ADD CONSTRAINT chk_sal_prod_expiry_dates
      CHECK (production_date IS NULL OR expiry_date IS NULL OR expiry_date >= production_date);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.stock_adjustment_lines'::regclass AND conname = 'fk_sal_ae_item_batch'
  ) THEN
    ALTER TABLE public.stock_adjustment_lines
      ADD CONSTRAINT fk_sal_ae_item_batch
      FOREIGN KEY (accounting_entity_id, item_batch_id)
      REFERENCES public.item_batches (accounting_entity_id, id);
  END IF;
END $$;
