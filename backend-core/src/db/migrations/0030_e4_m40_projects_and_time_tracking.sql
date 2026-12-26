-- =============================================================================
-- MIZAN ERP — Forward-Only Migration 0030
-- Wave E4 Slice 4: M40 Projects & Time Tracking
--
-- Strictly additive & idempotent over 0001..0029 (0001..0029 remain immutable).
-- Zero new tables (FORCE RLS count remains 151).
-- Zero floating-point types (BIGINT / INTEGER / TEXT / UUID / DATE / TIMESTAMPTZ).
-- Enforces AE-scoped composite FKs, approved time_entry immutability triggers,
-- and Fail-Closed legacy data pre-checks.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Fail-Closed Legacy Integrity Pre-Checks (never delete or silently mutate)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_m40_count INTEGER;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.projects p
    LEFT JOIN public.currencies c
      ON c.accounting_entity_id = p.accounting_entity_id AND c.code = p.currency_code
    LEFT JOIN public.cost_centers cc
      ON cc.id = p.cost_center_id
    LEFT JOIN public.accounting_entity_party_links pl
      ON pl.id = p.party_link_id
    WHERE length(btrim(p.project_code)) = 0
       OR length(btrim(p.name)) = 0
       OR c.code IS NULL
       OR (p.cost_center_id IS NOT NULL AND (cc.id IS NULL OR cc.accounting_entity_id <> p.accounting_entity_id))
       OR (p.party_link_id IS NOT NULL AND (pl.id IS NULL OR pl.accounting_entity_id <> p.accounting_entity_id))
  ) THEN
    RAISE EXCEPTION 'M40_LEGACY_PROJECT_INTEGRITY_INVALID: reconcile projects code/name/currency/cost_center/party_link before Migration 0030';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.time_entries te
    LEFT JOIN public.projects p
      ON p.id = te.project_id
    LEFT JOIN public.employees e
      ON e.id = te.employee_id
    LEFT JOIN public.currencies c
      ON c.accounting_entity_id = te.accounting_entity_id AND c.code = te.currency_code
    WHERE p.id IS NULL
       OR p.accounting_entity_id <> te.accounting_entity_id
       OR e.id IS NULL
       OR e.accounting_entity_id <> te.accounting_entity_id
       OR c.code IS NULL
       OR te.currency_code <> p.currency_code
  ) THEN
    RAISE EXCEPTION 'M40_LEGACY_TIME_ENTRY_INTEGRITY_INVALID: reconcile time_entries project/employee/currency scope before Migration 0030';
  END IF;

  SELECT count(*) INTO v_m40_count
  FROM public.universal_modules_registry
  WHERE module_code = 'M40';

  IF v_m40_count <> 1 THEN
    RAISE EXCEPTION 'M40_REGISTRY_PRECONDITION_FAILED: expected M40 row in universal_modules_registry, found %', v_m40_count;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 1. Upgrade public.projects
-- -----------------------------------------------------------------------------
ALTER TABLE public.projects
  ALTER COLUMN status SET DEFAULT 'planned';

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS description TEXT NULL,
  ADD COLUMN IF NOT EXISTS start_date DATE NULL,
  ADD COLUMN IF NOT EXISTS target_end_date DATE NULL,
  ADD COLUMN IF NOT EXISTS actual_end_date DATE NULL,
  ADD COLUMN IF NOT EXISTS manager_employee_id UUID NULL,
  ADD COLUMN IF NOT EXISTS billing_type TEXT NOT NULL DEFAULT 'time_and_materials',
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT NULL,
  ADD COLUMN IF NOT EXISTS created_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS updated_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS completed_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS completed_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS cancelled_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS cancelled_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'uq_projects_ae_id' AND conrelid = 'public.projects'::regclass
  ) THEN
    ALTER TABLE public.projects
      ADD CONSTRAINT uq_projects_ae_id UNIQUE (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_projects_code_nonblank' AND conrelid = 'public.projects'::regclass
  ) THEN
    ALTER TABLE public.projects
      ADD CONSTRAINT chk_projects_code_nonblank CHECK (length(btrim(project_code)) > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_projects_name_nonblank' AND conrelid = 'public.projects'::regclass
  ) THEN
    ALTER TABLE public.projects
      ADD CONSTRAINT chk_projects_name_nonblank CHECK (length(btrim(name)) > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_projects_billing_type' AND conrelid = 'public.projects'::regclass
  ) THEN
    ALTER TABLE public.projects
      ADD CONSTRAINT chk_projects_billing_type CHECK (billing_type IN ('time_and_materials', 'fixed_fee', 'internal'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_projects_dates_order' AND conrelid = 'public.projects'::regclass
  ) THEN
    ALTER TABLE public.projects
      ADD CONSTRAINT chk_projects_dates_order CHECK (
        target_end_date IS NULL OR start_date IS NULL OR target_end_date >= start_date
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_projects_ae_cost_center' AND conrelid = 'public.projects'::regclass
  ) THEN
    ALTER TABLE public.projects
      ADD CONSTRAINT fk_projects_ae_cost_center
      FOREIGN KEY (accounting_entity_id, cost_center_id)
      REFERENCES public.cost_centers (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_projects_ae_party_link' AND conrelid = 'public.projects'::regclass
  ) THEN
    ALTER TABLE public.projects
      ADD CONSTRAINT fk_projects_ae_party_link
      FOREIGN KEY (accounting_entity_id, party_link_id)
      REFERENCES public.accounting_entity_party_links (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_projects_ae_manager_employee' AND conrelid = 'public.projects'::regclass
  ) THEN
    ALTER TABLE public.projects
      ADD CONSTRAINT fk_projects_ae_manager_employee
      FOREIGN KEY (accounting_entity_id, manager_employee_id)
      REFERENCES public.employees (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_projects_ae_currency' AND conrelid = 'public.projects'::regclass
  ) THEN
    ALTER TABLE public.projects
      ADD CONSTRAINT fk_projects_ae_currency
      FOREIGN KEY (accounting_entity_id, currency_code)
      REFERENCES public.currencies (accounting_entity_id, code);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_projects_ae_idempotency
  ON public.projects (accounting_entity_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_projects_ae_status
  ON public.projects (accounting_entity_id, status, project_code);

-- -----------------------------------------------------------------------------
-- 2. Upgrade public.time_entries
-- -----------------------------------------------------------------------------
ALTER TABLE public.time_entries
  ADD COLUMN IF NOT EXISTS task_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS description TEXT NULL,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS computed_amount_minor BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT NULL,
  ADD COLUMN IF NOT EXISTS created_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS updated_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS submitted_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS submitted_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS approved_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS approved_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS rejected_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS rejected_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'uq_time_entries_ae_id' AND conrelid = 'public.time_entries'::regclass
  ) THEN
    ALTER TABLE public.time_entries
      ADD CONSTRAINT uq_time_entries_ae_id UNIQUE (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_time_entries_status' AND conrelid = 'public.time_entries'::regclass
  ) THEN
    ALTER TABLE public.time_entries
      ADD CONSTRAINT chk_time_entries_status CHECK (status IN ('draft', 'submitted', 'approved', 'rejected'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_time_entries_computed_amount_nonnegative' AND conrelid = 'public.time_entries'::regclass
  ) THEN
    ALTER TABLE public.time_entries
      ADD CONSTRAINT chk_time_entries_computed_amount_nonnegative CHECK (computed_amount_minor >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_time_entries_ae_project' AND conrelid = 'public.time_entries'::regclass
  ) THEN
    ALTER TABLE public.time_entries
      ADD CONSTRAINT fk_time_entries_ae_project
      FOREIGN KEY (accounting_entity_id, project_id)
      REFERENCES public.projects (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_time_entries_ae_employee' AND conrelid = 'public.time_entries'::regclass
  ) THEN
    ALTER TABLE public.time_entries
      ADD CONSTRAINT fk_time_entries_ae_employee
      FOREIGN KEY (accounting_entity_id, employee_id)
      REFERENCES public.employees (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_time_entries_ae_currency' AND conrelid = 'public.time_entries'::regclass
  ) THEN
    ALTER TABLE public.time_entries
      ADD CONSTRAINT fk_time_entries_ae_currency
      FOREIGN KEY (accounting_entity_id, currency_code)
      REFERENCES public.currencies (accounting_entity_id, code);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_time_entries_ae_idempotency
  ON public.time_entries (accounting_entity_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_time_entries_ae_project_status_date
  ON public.time_entries (accounting_entity_id, project_id, status, work_date);

CREATE INDEX IF NOT EXISTS idx_time_entries_ae_employee_date
  ON public.time_entries (accounting_entity_id, employee_id, work_date);

-- -----------------------------------------------------------------------------
-- 3. Audit Trail Freeze & Immutability Triggers for M40
-- -----------------------------------------------------------------------------
REVOKE DELETE, TRUNCATE ON TABLE public.time_entries FROM PUBLIC, mizan_app, mizan_internal;
REVOKE TRUNCATE ON TABLE public.projects FROM PUBLIC, mizan_app, mizan_internal;

CREATE OR REPLACE FUNCTION public.fn_guard_time_entry_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'TIME_ENTRY_DELETE_FORBIDDEN: time_entries rows cannot be deleted'
      USING ERRCODE = '55000';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'approved' THEN
    RAISE EXCEPTION 'TIME_ENTRY_APPROVED_IMMUTABLE: approved time entry % is permanently frozen', OLD.id
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_time_entries_immutability ON public.time_entries;
CREATE TRIGGER trg_time_entries_immutability
BEFORE UPDATE OR DELETE ON public.time_entries
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_time_entry_immutability();

DROP TRIGGER IF EXISTS trg_time_entries_no_truncate ON public.time_entries;
CREATE TRIGGER trg_time_entries_no_truncate
BEFORE TRUNCATE ON public.time_entries
FOR EACH STATEMENT EXECUTE FUNCTION public.fn_enforce_append_only();

DROP TRIGGER IF EXISTS trg_projects_no_truncate ON public.projects;
CREATE TRIGGER trg_projects_no_truncate
BEFORE TRUNCATE ON public.projects
FOR EACH STATEMENT EXECUTE FUNCTION public.fn_enforce_append_only();

-- -----------------------------------------------------------------------------
-- 4. Synchronize M40 in universal_modules_registry (dependencies + implemented)
-- -----------------------------------------------------------------------------
UPDATE public.universal_modules_registry
SET dependencies = '["M35","M37"]'::jsonb,
    is_implemented = true,
    updated_at_utc = now()
WHERE module_code = 'M40';
