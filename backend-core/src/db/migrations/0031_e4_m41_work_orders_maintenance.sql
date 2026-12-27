-- =============================================================================
-- MIZAN ERP — Forward-Only Migration 0031
-- Wave E4 Slice 5: M41 Work Orders & Maintenance
--
-- Strictly additive & idempotent over 0001..0030 (0001..0030 remain immutable).
-- Zero new tables (FORCE RLS count remains 151).
-- Zero floating-point types (BIGINT / INTEGER / TEXT / UUID / DATE / TIMESTAMPTZ).
-- Enforces AE-scoped composite FKs, completed/cancelled immutability triggers,
-- and Fail-Closed legacy data pre-checks.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Fail-Closed Legacy Integrity Pre-Checks (never delete or silently mutate)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_m41_count INTEGER;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.work_orders wo
    LEFT JOIN public.projects p
      ON p.id = wo.project_id
    LEFT JOIN public.currencies c
      ON c.accounting_entity_id = wo.accounting_entity_id AND c.code = wo.currency_code
    WHERE length(btrim(wo.work_order_number)) = 0
       OR length(btrim(wo.title)) = 0
       OR wo.estimated_cost_minor < 0
       OR wo.status NOT IN ('open', 'in_progress', 'completed', 'cancelled')
       OR c.code IS NULL
       OR (wo.project_id IS NOT NULL AND (p.id IS NULL OR p.accounting_entity_id <> wo.accounting_entity_id))
  ) THEN
    RAISE EXCEPTION 'M41_LEGACY_WORK_ORDER_INTEGRITY_INVALID: reconcile work_orders project/currency/number/title/status before Migration 0031';
  END IF;

  SELECT count(*) INTO v_m41_count
  FROM public.universal_modules_registry
  WHERE module_code = 'M41';

  IF v_m41_count <> 1 THEN
    RAISE EXCEPTION 'M41_REGISTRY_PRECONDITION_FAILED: expected M41 row in universal_modules_registry, found %', v_m41_count;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 1. Upgrade public.work_orders (zero new tables; preserve existing columns)
-- -----------------------------------------------------------------------------
ALTER TABLE public.work_orders
  ADD COLUMN IF NOT EXISTS work_order_type TEXT NOT NULL DEFAULT 'corrective',
  ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'medium',
  ADD COLUMN IF NOT EXISTS description TEXT NULL,
  ADD COLUMN IF NOT EXISTS fixed_asset_id UUID NULL,
  ADD COLUMN IF NOT EXISTS assigned_employee_id UUID NULL,
  ADD COLUMN IF NOT EXISTS cost_center_id UUID NULL,
  ADD COLUMN IF NOT EXISTS site_id UUID NULL,
  ADD COLUMN IF NOT EXISTS actual_cost_minor BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS completion_notes TEXT NULL,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT NULL,
  ADD COLUMN IF NOT EXISTS created_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS updated_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS assigned_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS assigned_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS started_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS started_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS completed_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS completed_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS cancelled_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS cancelled_at_utc TIMESTAMPTZ NULL;

-- -----------------------------------------------------------------------------
-- 2. Drop legacy single-column project_id FK & enforce AE-scoped Composite FKs
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_fk_name TEXT;
BEGIN
  -- Dynamically discover any single-column FK on public.work_orders(project_id)
  FOR v_fk_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_attribute att
      ON att.attrelid = con.conrelid
     AND att.attnum = con.conkey[1]
    WHERE con.conrelid = 'public.work_orders'::regclass
      AND con.contype = 'f'
      AND array_length(con.conkey, 1) = 1
      AND att.attname = 'project_id'
  LOOP
    EXECUTE format('ALTER TABLE public.work_orders DROP CONSTRAINT %I', v_fk_name);
  END LOOP;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint con
    WHERE con.conrelid = 'public.work_orders'::regclass
      AND con.contype = 'u'
      AND pg_get_constraintdef(con.oid) = 'UNIQUE (accounting_entity_id, id)'
  ) THEN
    ALTER TABLE public.work_orders
      ADD CONSTRAINT uq_work_orders_ae_id UNIQUE (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_work_orders_type' AND conrelid = 'public.work_orders'::regclass
  ) THEN
    ALTER TABLE public.work_orders
      ADD CONSTRAINT chk_work_orders_type
      CHECK (work_order_type IN ('preventive', 'corrective', 'inspection', 'calibration', 'general'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_work_orders_priority' AND conrelid = 'public.work_orders'::regclass
  ) THEN
    ALTER TABLE public.work_orders
      ADD CONSTRAINT chk_work_orders_priority
      CHECK (priority IN ('low', 'medium', 'high', 'critical'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_work_orders_actual_cost_nonnegative' AND conrelid = 'public.work_orders'::regclass
  ) THEN
    ALTER TABLE public.work_orders
      ADD CONSTRAINT chk_work_orders_actual_cost_nonnegative
      CHECK (actual_cost_minor >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_work_orders_number_nonblank' AND conrelid = 'public.work_orders'::regclass
  ) THEN
    ALTER TABLE public.work_orders
      ADD CONSTRAINT chk_work_orders_number_nonblank
      CHECK (length(btrim(work_order_number)) > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_work_orders_title_nonblank' AND conrelid = 'public.work_orders'::regclass
  ) THEN
    ALTER TABLE public.work_orders
      ADD CONSTRAINT chk_work_orders_title_nonblank
      CHECK (length(btrim(title)) > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_work_orders_ae_project' AND conrelid = 'public.work_orders'::regclass
  ) THEN
    ALTER TABLE public.work_orders
      ADD CONSTRAINT fk_work_orders_ae_project
      FOREIGN KEY (accounting_entity_id, project_id)
      REFERENCES public.projects (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_work_orders_ae_fixed_asset' AND conrelid = 'public.work_orders'::regclass
  ) THEN
    ALTER TABLE public.work_orders
      ADD CONSTRAINT fk_work_orders_ae_fixed_asset
      FOREIGN KEY (accounting_entity_id, fixed_asset_id)
      REFERENCES public.fixed_assets (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_work_orders_ae_assigned_employee' AND conrelid = 'public.work_orders'::regclass
  ) THEN
    ALTER TABLE public.work_orders
      ADD CONSTRAINT fk_work_orders_ae_assigned_employee
      FOREIGN KEY (accounting_entity_id, assigned_employee_id)
      REFERENCES public.employees (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_work_orders_ae_cost_center' AND conrelid = 'public.work_orders'::regclass
  ) THEN
    ALTER TABLE public.work_orders
      ADD CONSTRAINT fk_work_orders_ae_cost_center
      FOREIGN KEY (accounting_entity_id, cost_center_id)
      REFERENCES public.cost_centers (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_work_orders_ae_site' AND conrelid = 'public.work_orders'::regclass
  ) THEN
    ALTER TABLE public.work_orders
      ADD CONSTRAINT fk_work_orders_ae_site
      FOREIGN KEY (accounting_entity_id, site_id)
      REFERENCES public.sites (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_work_orders_ae_currency' AND conrelid = 'public.work_orders'::regclass
  ) THEN
    ALTER TABLE public.work_orders
      ADD CONSTRAINT fk_work_orders_ae_currency
      FOREIGN KEY (accounting_entity_id, currency_code)
      REFERENCES public.currencies (accounting_entity_id, code);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_work_orders_ae_idempotency
  ON public.work_orders (accounting_entity_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_work_orders_ae_status_scheduled
  ON public.work_orders (accounting_entity_id, status, scheduled_date);

-- -----------------------------------------------------------------------------
-- 3. Lifecycle Immutability & Audit Guardrails for M41
-- -----------------------------------------------------------------------------
REVOKE DELETE, TRUNCATE ON TABLE public.work_orders FROM PUBLIC, mizan_app, mizan_internal;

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
    RAISE EXCEPTION 'WORK_ORDER_FINALIZED_IMMUTABLE: finalized work order % (status=%) is permanently frozen', OLD.id, OLD.status
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_work_orders_immutability ON public.work_orders;
CREATE TRIGGER trg_work_orders_immutability
BEFORE UPDATE OR DELETE ON public.work_orders
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_work_order_immutability();

DROP TRIGGER IF EXISTS trg_work_orders_no_truncate ON public.work_orders;
CREATE TRIGGER trg_work_orders_no_truncate
BEFORE TRUNCATE ON public.work_orders
FOR EACH STATEMENT EXECUTE FUNCTION public.fn_enforce_append_only();

-- -----------------------------------------------------------------------------
-- 4. Synchronize M41 in universal_modules_registry (dependencies + implemented)
-- -----------------------------------------------------------------------------
UPDATE public.universal_modules_registry
SET dependencies = '["M32","M37"]'::jsonb,
    is_implemented = true,
    updated_at_utc = now()
WHERE module_code = 'M41';
