-- =============================================================================
-- MIZAN ERP — Forward-Only Migration 0026
-- Wave E4 Slice 1: M35 (Cost Centers & Analytical Dimensions) + M36 (Budgets & Variance Control)
--
-- Hard Accounting & Security Invariants:
--   1. ZERO FLOAT / REAL / DOUBLE PRECISION columns (BIGINT minor units only).
--   2. Safe upgrade of existing 0009 tables (`cost_centers`, `budget_lines`) without
--      breaking `employees` / `projects` foreign keys.
--   3. Composite tenant-scoped foreign keys on `(accounting_entity_id, ...)` to prevent
--      cross-entity linkage at SQL level (including `postings.cost_center_id`).
--   4. ENABLE + FORCE ROW LEVEL SECURITY, tenant isolation policies & REVOKE TRUNCATE.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. M35: Analytical Dimensions
-- -----------------------------------------------------------------------------
CREATE TABLE public.analytical_dimensions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  code TEXT NOT NULL CHECK (length(btrim(code)) BETWEEN 1 AND 64),
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
  description TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT true,
  version BIGINT NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  created_by_name TEXT NOT NULL,
  created_by_role TEXT NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  updated_by_name TEXT NOT NULL,
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, id),
  UNIQUE (accounting_entity_id, code)
);

-- -----------------------------------------------------------------------------
-- 2. M35: Safe Upgrade of 0009 `cost_centers` + Composite Tenant Isolation FKs
-- -----------------------------------------------------------------------------
ALTER TABLE public.cost_centers
  ADD COLUMN IF NOT EXISTS dimension_id UUID NULL,
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS created_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS created_by_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS created_by_role TEXT NULL,
  ADD COLUMN IF NOT EXISTS created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS updated_by_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now();

-- Sanitize legacy self-parent and cross-entity parent links BEFORE adding CHECK/FK constraints.
-- Migration 0009 allowed self-referencing parent_id values.
UPDATE public.cost_centers c
SET parent_id = NULL
WHERE c.parent_id IS NOT NULL
  AND (
    c.parent_id = c.id
    OR NOT EXISTS (
      SELECT 1
      FROM public.cost_centers p
      WHERE p.id = c.parent_id
        AND p.accounting_entity_id = c.accounting_entity_id
    )
  );

ALTER TABLE public.cost_centers
  ADD CONSTRAINT chk_cost_centers_version_positive CHECK (version > 0),
  ADD CONSTRAINT chk_cost_centers_no_self_parent CHECK (parent_id IS NULL OR parent_id <> id),
  ADD CONSTRAINT uq_cost_centers_ae_id UNIQUE (accounting_entity_id, id);

ALTER TABLE public.cost_centers
  ADD CONSTRAINT fk_cost_centers_ae_parent
    FOREIGN KEY (accounting_entity_id, parent_id)
    REFERENCES public.cost_centers (accounting_entity_id, id),
  ADD CONSTRAINT fk_cost_centers_ae_dimension
    FOREIGN KEY (accounting_entity_id, dimension_id)
    REFERENCES public.analytical_dimensions (accounting_entity_id, id);

CREATE INDEX IF NOT EXISTS idx_cost_centers_ae_parent
  ON public.cost_centers (accounting_entity_id, parent_id);

CREATE INDEX IF NOT EXISTS idx_cost_centers_ae_dimension
  ON public.cost_centers (accounting_entity_id, dimension_id)
  WHERE dimension_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 3. M35: Optional Cost Center Attribution on `postings` (Composite Tenant FK)
-- -----------------------------------------------------------------------------
ALTER TABLE public.postings
  ADD COLUMN IF NOT EXISTS cost_center_id UUID NULL;

ALTER TABLE public.postings
  ADD CONSTRAINT fk_postings_ae_cost_center
    FOREIGN KEY (accounting_entity_id, cost_center_id)
    REFERENCES public.cost_centers (accounting_entity_id, id);

CREATE INDEX IF NOT EXISTS idx_postings_ae_cost_center
  ON public.postings (accounting_entity_id, cost_center_id)
  WHERE cost_center_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_postings_ae_account_je
  ON public.postings (accounting_entity_id, account_id, journal_entry_id);

-- -----------------------------------------------------------------------------
-- 4. M36: Budgets Header + Safe Upgrade of 0009 `budget_lines`
-- -----------------------------------------------------------------------------
CREATE TABLE public.budgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  code TEXT NOT NULL CHECK (length(btrim(code)) BETWEEN 1 AND 64),
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
  fiscal_year_label TEXT NOT NULL DEFAULT '',
  currency_code TEXT NOT NULL,
  version_no INTEGER NOT NULL DEFAULT 1 CHECK (version_no >= 1),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'locked')),
  enforcement_mode TEXT NOT NULL DEFAULT 'advisory' CHECK (enforcement_mode IN ('advisory', 'block_over_budget')),
  notes TEXT NOT NULL DEFAULT '',
  version BIGINT NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  created_by_name TEXT NOT NULL,
  created_by_role TEXT NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  updated_by_name TEXT NOT NULL,
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_by_user_id UUID NULL REFERENCES public.principals(id),
  approved_by_name TEXT NULL,
  approved_at_utc TIMESTAMPTZ NULL,
  locked_by_user_id UUID NULL REFERENCES public.principals(id),
  locked_by_name TEXT NULL,
  locked_at_utc TIMESTAMPTZ NULL,
  UNIQUE (accounting_entity_id, id),
  UNIQUE (accounting_entity_id, code, version_no),
  FOREIGN KEY (accounting_entity_id, currency_code)
    REFERENCES public.currencies (accounting_entity_id, code),
  CHECK ((status = 'draft' AND approved_at_utc IS NULL) OR (status IN ('approved', 'locked') AND approved_at_utc IS NOT NULL)),
  CHECK ((status <> 'locked' AND locked_at_utc IS NULL) OR (status = 'locked' AND locked_at_utc IS NOT NULL))
);

ALTER TABLE public.budget_lines
  ADD COLUMN IF NOT EXISTS budget_id UUID NULL,
  ADD COLUMN IF NOT EXISTS line_no INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';

ALTER TABLE public.budget_lines
  ADD CONSTRAINT chk_budget_lines_line_no_positive CHECK (line_no >= 1),
  ADD CONSTRAINT uq_budget_lines_ae_id UNIQUE (accounting_entity_id, id);

-- Backfill any pre-existing 0009 orphan budget_lines into a draft legacy budget header
DO $$
DECLARE
  v_grp RECORD;
  v_budget_id UUID;
  v_line RECORD;
  v_seq INTEGER;
BEGIN
  FOR v_grp IN
    SELECT DISTINCT ON (bl.accounting_entity_id, bl.currency_code)
      bl.accounting_entity_id,
      bl.currency_code,
      bl.created_by_user_id
    FROM public.budget_lines bl
    WHERE bl.budget_id IS NULL
    ORDER BY bl.accounting_entity_id, bl.currency_code, bl.created_at_utc ASC
  LOOP
    v_budget_id := gen_random_uuid();
    INSERT INTO public.budgets (
      id, accounting_entity_id, code, name, fiscal_year_label, currency_code,
      version_no, status, enforcement_mode, notes,
      created_by_user_id, created_by_name, created_by_role,
      updated_by_user_id, updated_by_name
    ) VALUES (
      v_budget_id,
      v_grp.accounting_entity_id,
      'LEGACY-' || v_grp.currency_code,
      'Migrated Budget (' || v_grp.currency_code || ')',
      'LEGACY',
      v_grp.currency_code,
      1,
      'draft',
      'advisory',
      'Backfilled from 0009 budget_lines',
      v_grp.created_by_user_id,
      'Migration 0026',
      'owner',
      v_grp.created_by_user_id,
      'Migration 0026'
    );
    v_seq := 0;
    FOR v_line IN
      SELECT id
      FROM public.budget_lines
      WHERE accounting_entity_id = v_grp.accounting_entity_id
        AND currency_code = v_grp.currency_code
        AND budget_id IS NULL
      ORDER BY created_at_utc ASC, id ASC
    LOOP
      v_seq := v_seq + 1;
      UPDATE public.budget_lines
      SET budget_id = v_budget_id,
          line_no = v_seq
      WHERE id = v_line.id;
    END LOOP;
  END LOOP;
END $$;

ALTER TABLE public.budget_lines
  ALTER COLUMN budget_id SET NOT NULL;

ALTER TABLE public.budget_lines
  ADD CONSTRAINT fk_budget_lines_ae_budget
    FOREIGN KEY (accounting_entity_id, budget_id)
    REFERENCES public.budgets (accounting_entity_id, id),
  ADD CONSTRAINT fk_budget_lines_ae_period
    FOREIGN KEY (accounting_entity_id, fiscal_period_id)
    REFERENCES public.fiscal_periods (accounting_entity_id, id),
  ADD CONSTRAINT fk_budget_lines_ae_account
    FOREIGN KEY (accounting_entity_id, account_id)
    REFERENCES public.ledger_accounts (accounting_entity_id, id),
  ADD CONSTRAINT fk_budget_lines_ae_cost_center
    FOREIGN KEY (accounting_entity_id, cost_center_id)
    REFERENCES public.cost_centers (accounting_entity_id, id),
  ADD CONSTRAINT fk_budget_lines_ae_currency
    FOREIGN KEY (accounting_entity_id, currency_code)
    REFERENCES public.currencies (accounting_entity_id, code);

CREATE UNIQUE INDEX uq_budget_lines_ae_budget_line_no
  ON public.budget_lines (accounting_entity_id, budget_id, line_no);

CREATE UNIQUE INDEX uq_budget_lines_ae_scope_no_cc
  ON public.budget_lines (accounting_entity_id, budget_id, fiscal_period_id, account_id)
  WHERE cost_center_id IS NULL;

CREATE UNIQUE INDEX uq_budget_lines_ae_scope_with_cc
  ON public.budget_lines (accounting_entity_id, budget_id, fiscal_period_id, account_id, cost_center_id)
  WHERE cost_center_id IS NOT NULL;

CREATE INDEX idx_budget_lines_ae_period_account
  ON public.budget_lines (accounting_entity_id, fiscal_period_id, account_id);

-- -----------------------------------------------------------------------------
-- 5. PostgreSQL Triggers: Immutability After Budget Approval & Lock
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_guard_budget_state_transitions()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $m36_hdr$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'BUDGET_DELETE_FORBIDDEN_AFTER_APPROVAL' USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.accounting_entity_id <> OLD.accounting_entity_id
     OR NEW.id <> OLD.id
     OR NEW.code <> OLD.code
     OR NEW.version_no <> OLD.version_no
     OR NEW.currency_code <> OLD.currency_code THEN
    RAISE EXCEPTION 'BUDGET_IDENTITY_IMMUTABLE' USING ERRCODE = '23514';
  END IF;

  IF OLD.status = 'locked' THEN
    RAISE EXCEPTION 'BUDGET_LOCKED_IMMUTABLE' USING ERRCODE = '23514';
  END IF;

  IF OLD.status = 'approved' THEN
    IF NEW.status <> 'locked' THEN
      RAISE EXCEPTION 'BUDGET_APPROVED_IMMUTABLE' USING ERRCODE = '23514';
    END IF;
    IF (to_jsonb(NEW) - ARRAY['status', 'version', 'updated_by_user_id', 'updated_by_name', 'updated_at_utc', 'locked_by_user_id', 'locked_by_name', 'locked_at_utc'])
       IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['status', 'version', 'updated_by_user_id', 'updated_by_name', 'updated_at_utc', 'locked_by_user_id', 'locked_by_name', 'locked_at_utc']) THEN
      RAISE EXCEPTION 'BUDGET_APPROVED_FIELDS_IMMUTABLE' USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$m36_hdr$;

CREATE TRIGGER trg_budgets_state_guard
BEFORE UPDATE OR DELETE ON public.budgets
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_budget_state_transitions();

CREATE OR REPLACE FUNCTION public.fn_guard_budget_lines_frozen()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $m36_line$
DECLARE
  v_status TEXT;
BEGIN
  SELECT status INTO v_status
  FROM public.budgets
  WHERE accounting_entity_id = COALESCE(NEW.accounting_entity_id, OLD.accounting_entity_id)
    AND id = COALESCE(NEW.budget_id, OLD.budget_id)
  FOR UPDATE;

  IF v_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'BUDGET_LINES_FROZEN_AFTER_APPROVAL' USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.accounting_entity_id <> OLD.accounting_entity_id
       OR NEW.budget_id <> OLD.budget_id
       OR NEW.id <> OLD.id THEN
      RAISE EXCEPTION 'BUDGET_LINE_IDENTITY_IMMUTABLE' USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$m36_line$;

CREATE TRIGGER trg_budget_lines_frozen_after_approval
BEFORE INSERT OR UPDATE OR DELETE ON public.budget_lines
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_budget_lines_frozen();

-- -----------------------------------------------------------------------------
-- 6. RLS, Least-Privilege Grants & REVOKE TRUNCATE (2 New Tables -> 146 FORCE RLS)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl TEXT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['analytical_dimensions', 'budgets'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_rls_%I ON public.%I', v_tbl, v_tbl);
    EXECUTE format(
      'CREATE POLICY p_rls_%I ON public.%I FOR ALL USING (accounting_entity_id = public.fn_current_ae_id()) WITH CHECK (accounting_entity_id = public.fn_current_ae_id())',
      v_tbl, v_tbl
    );
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', v_tbl);
    EXECUTE format('REVOKE TRUNCATE ON TABLE public.%I FROM PUBLIC, mizan_app, mizan_internal', v_tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.%I TO mizan_app, mizan_internal', v_tbl);
  END LOOP;
END $$;

ALTER TABLE public.cost_centers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cost_centers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.budget_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budget_lines FORCE ROW LEVEL SECURITY;

REVOKE TRUNCATE ON TABLE public.cost_centers, public.budget_lines FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.cost_centers TO mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.budget_lines TO mizan_app, mizan_internal;

GRANT EXECUTE ON FUNCTION public.fn_guard_budget_state_transitions() TO mizan_app, mizan_internal;
GRANT EXECUTE ON FUNCTION public.fn_guard_budget_lines_frozen() TO mizan_app, mizan_internal;
