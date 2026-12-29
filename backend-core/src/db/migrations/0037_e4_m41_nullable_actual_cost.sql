-- =============================================================================
-- MIZAN ERP — Forward-only Migration 0037
-- M41: separate field completion from financial actual-cost pricing.
-- Preserve all existing rows; only zero actuals on open/in-progress rows
-- are reclassified as unknown (NULL). Finalized legacy values are untouched.
-- =============================================================================

ALTER TABLE public.work_orders
  ALTER COLUMN actual_cost_minor DROP DEFAULT,
  ALTER COLUMN actual_cost_minor DROP NOT NULL;

ALTER TABLE public.work_orders
  DROP CONSTRAINT IF EXISTS chk_work_orders_actual_cost_nonnegative;

ALTER TABLE public.work_orders
  ADD CONSTRAINT chk_work_orders_actual_cost_nonnegative
  CHECK (actual_cost_minor IS NULL OR actual_cost_minor >= 0);

-- A zero on a non-finalized work order was the old schema's synthetic default,
-- not evidence of incurred spend. Do not rewrite completed/cancelled history.
-- Disable FORCE only for this context-free migration rewrite. A non-BYPASSRLS
-- table owner would otherwise have the UPDATE silently filtered by FORCE RLS.
ALTER TABLE public.work_orders NO FORCE ROW LEVEL SECURITY;
UPDATE public.work_orders
SET actual_cost_minor = NULL
WHERE status IN ('open', 'in_progress')
  AND actual_cost_minor = 0;
ALTER TABLE public.work_orders FORCE ROW LEVEL SECURITY;

-- Keep the existing trigger installed. Finalized rows remain immutable except
-- for one transition: NULL actual cost -> one non-NULL value, with only the
-- updater identity and update timestamp allowed to change alongside it.
CREATE OR REPLACE FUNCTION public.fn_guard_work_order_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'WORK_ORDER_DELETE_FORBIDDEN: work_orders rows cannot be deleted'
      USING ERRCODE = '55000';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status IN ('completed', 'cancelled') THEN
    IF OLD.actual_cost_minor IS NULL
       AND NEW.actual_cost_minor IS NOT NULL
       AND (to_jsonb(NEW) - 'actual_cost_minor' - 'updated_by_user_id' - 'updated_at_utc')
           = (to_jsonb(OLD) - 'actual_cost_minor' - 'updated_by_user_id' - 'updated_at_utc') THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'WORK_ORDER_FINALIZED_IMMUTABLE: finalized work order % (status=%) is permanently frozen except for one-time actual-cost pricing', OLD.id, OLD.status
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;
