-- =============================================================================
-- MIZAN ERP — Forward-Only Migration 0038: E4 M43 Production Orders
-- Existing production_orders only; no new table and no RLS-count change.
-- =============================================================================

-- Fail closed before replacing the legacy single-column tenant references.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public.production_orders po
      LEFT JOIN public.bom_headers h
        ON h.accounting_entity_id = po.accounting_entity_id AND h.id = po.bom_header_id
     WHERE h.id IS NULL
  ) THEN
    RAISE EXCEPTION 'M43_LEGACY_PRODUCTION_ORDER_BOM_TENANT_MISMATCH';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.production_orders po
      LEFT JOIN public.warehouses w
        ON w.accounting_entity_id = po.accounting_entity_id AND w.id = po.warehouse_id
     WHERE w.id IS NULL
  ) THEN
    RAISE EXCEPTION 'M43_LEGACY_PRODUCTION_ORDER_WAREHOUSE_TENANT_MISMATCH';
  END IF;
END $$;

-- All added columns are nullable or have defaults: direct M42 fixture inserts remain valid.
ALTER TABLE public.production_orders
  ADD COLUMN IF NOT EXISTS released_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS released_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS completed_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS completed_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS cancelled_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS cancelled_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS cancel_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS total_material_cost_minor BIGINT NULL,
  ADD COLUMN IF NOT EXISTS currency_code TEXT NULL,
  ADD COLUMN IF NOT EXISTS journal_entry_id UUID NULL REFERENCES public.journal_entries(id),
  ADD COLUMN IF NOT EXISTS updated_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS updated_at_utc TIMESTAMPTZ NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.production_orders'::regclass
       AND conname = 'chk_production_orders_material_cost_nonnegative'
  ) THEN
    ALTER TABLE public.production_orders
      ADD CONSTRAINT chk_production_orders_material_cost_nonnegative
      CHECK (total_material_cost_minor IS NULL OR total_material_cost_minor >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.production_orders'::regclass
       AND conname = 'chk_production_orders_cancel_reason'
  ) THEN
    ALTER TABLE public.production_orders
      ADD CONSTRAINT chk_production_orders_cancel_reason
      CHECK (cancel_reason IS NULL OR char_length(btrim(cancel_reason)) BETWEEN 3 AND 500);
  END IF;
END $$;

-- Remove only the original single-column references and replace them with tenant-composite FKs.
ALTER TABLE public.production_orders
  DROP CONSTRAINT IF EXISTS production_orders_bom_header_id_fkey,
  DROP CONSTRAINT IF EXISTS production_orders_warehouse_id_fkey;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.production_orders'::regclass
       AND conname = 'fk_production_orders_ae_bom'
  ) THEN
    ALTER TABLE public.production_orders
      ADD CONSTRAINT fk_production_orders_ae_bom
      FOREIGN KEY (accounting_entity_id, bom_header_id)
      REFERENCES public.bom_headers (accounting_entity_id, id);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.production_orders'::regclass
       AND conname = 'fk_production_orders_ae_warehouse'
  ) THEN
    ALTER TABLE public.production_orders
      ADD CONSTRAINT fk_production_orders_ae_warehouse
      FOREIGN KEY (accounting_entity_id, warehouse_id)
      REFERENCES public.warehouses (accounting_entity_id, id);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.fn_guard_production_order_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'PRODUCTION_ORDER_DELETE_FORBIDDEN: retain production history'
      USING ERRCODE = '55000';
  END IF;

  IF OLD.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'PRODUCTION_ORDER_FINALIZED: completed/cancelled orders are immutable'
      USING ERRCODE = '55000';
  END IF;

  IF NEW.status <> OLD.status AND NOT (
    (OLD.status = 'planned' AND NEW.status IN ('released', 'cancelled'))
    OR (OLD.status = 'released' AND NEW.status IN ('completed', 'cancelled'))
  ) THEN
    RAISE EXCEPTION 'PRODUCTION_ORDER_INVALID_TRANSITION: % -> %', OLD.status, NEW.status
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_guard_production_order_immutability() FROM PUBLIC;
DROP TRIGGER IF EXISTS trg_production_orders_immutability ON public.production_orders;
CREATE TRIGGER trg_production_orders_immutability
  BEFORE UPDATE OR DELETE ON public.production_orders
  FOR EACH ROW EXECUTE FUNCTION public.fn_guard_production_order_immutability();

-- M43 uses the existing tenant/RLS-protected tables only.
REVOKE DELETE, TRUNCATE ON TABLE public.production_orders FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.production_orders TO mizan_app, mizan_internal;
-- Existing grants confirmed in 0005/0008/0009: stock_movements SELECT/INSERT;
-- inventory_fifo_layers and warehouse_stock SELECT/INSERT/UPDATE; journal_entries/postings SELECT/INSERT.
-- Reassert only the privileges required by this transactional workflow.
GRANT SELECT, INSERT ON TABLE public.stock_movements TO mizan_app;
GRANT SELECT, INSERT, UPDATE ON TABLE public.inventory_fifo_layers, public.warehouse_stock TO mizan_app;
GRANT SELECT, INSERT ON TABLE public.journal_entries, public.postings TO mizan_app;
GRANT SELECT, INSERT ON TABLE public.document_state_events TO mizan_app;

COMMENT ON COLUMN public.production_orders.total_material_cost_minor IS
  'M43: BigInt minor-unit cost of BOM materials consumed at completion; NULL until completed.';
COMMENT ON COLUMN public.production_orders.journal_entry_id IS
  'M43: balanced inventory_control journal entry; NULL when material cost is zero.';
