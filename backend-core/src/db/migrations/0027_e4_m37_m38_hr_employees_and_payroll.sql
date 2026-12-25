-- =============================================================================
-- MIZAN ERP — Forward-Only Migration 0027
-- Wave E4 Slice 2: M37 Employees + M38 Payroll Runs / M28 Disbursement
--
-- Preserves Migration 0012 posted-document immutability:
--   * posted payroll_runs / payroll_lines are never updated or deleted.
--   * payroll_lines legacy arithmetic checks are NOT VALID for historical rows.
--   * disbursement facts are append-only and do not mutate posted payroll rows.
-- Zero floating-point types; all money is BIGINT minor units and FX is NUMERIC(18,6).
-- Three new tenant tables receive ENABLE + FORCE RLS (146 -> 149).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. M37 Employees — additive, tenant-safe upgrade
-- -----------------------------------------------------------------------------
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS allowances_minor BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS deductions_minor BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS job_title TEXT NULL,
  ADD COLUMN IF NOT EXISTS department TEXT NULL;

ALTER TABLE public.employees
  DROP CONSTRAINT IF EXISTS employees_status_check;
ALTER TABLE public.employees
  ADD CONSTRAINT employees_status_check
  CHECK (status IN ('active', 'on_leave', 'suspended', 'terminated'));

ALTER TABLE public.employees
  ADD CONSTRAINT chk_employees_allowances_nonnegative CHECK (allowances_minor >= 0),
  ADD CONSTRAINT chk_employees_deductions_nonnegative CHECK (deductions_minor >= 0),
  ADD CONSTRAINT uq_employees_ae_id UNIQUE (accounting_entity_id, id);

-- Clean legacy cross-entity cost-center references before adding the composite FK.
-- employee identity and time_entries foreign keys are deliberately untouched.
UPDATE public.employees e
SET cost_center_id = NULL
WHERE e.cost_center_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.cost_centers cc
    WHERE cc.accounting_entity_id = e.accounting_entity_id
      AND cc.id = e.cost_center_id
  );

ALTER TABLE public.employees
  ADD CONSTRAINT fk_employees_ae_cost_center
    FOREIGN KEY (accounting_entity_id, cost_center_id)
    REFERENCES public.cost_centers (accounting_entity_id, id),
  ADD CONSTRAINT fk_employees_ae_currency
    FOREIGN KEY (accounting_entity_id, currency_code)
    REFERENCES public.currencies (accounting_entity_id, code);

-- -----------------------------------------------------------------------------
-- 2. M38 Payroll headers — preserve 0012 lifecycle and add server snapshots
-- -----------------------------------------------------------------------------
ALTER TABLE public.payroll_runs
  DROP CONSTRAINT IF EXISTS payroll_runs_status_check;
ALTER TABLE public.payroll_runs
  ADD CONSTRAINT payroll_runs_status_check
  CHECK (status IN ('draft', 'approved', 'posted', 'cancelled', 'reversed'));

ALTER TABLE public.payroll_runs
  ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC(18,6) NULL,
  ADD COLUMN IF NOT EXISTS salary_expense_account_id UUID NULL,
  ADD COLUMN IF NOT EXISTS payroll_payable_account_id UUID NULL,
  ADD COLUMN IF NOT EXISTS deductions_payable_account_id UUID NULL,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT NULL,
  ADD COLUMN IF NOT EXISTS approved_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS approved_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS posted_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS posted_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS cancelled_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS cancelled_at_utc TIMESTAMPTZ NULL;

-- Composite (accounting_entity_id, id) uniqueness was already established in Migration 0012.
ALTER TABLE public.payroll_runs
  ADD CONSTRAINT chk_payroll_runs_exchange_rate_positive
    CHECK (exchange_rate IS NULL OR exchange_rate > 0),
  ADD CONSTRAINT chk_payroll_runs_approved_maker_checker
    CHECK (approved_by_user_id IS NULL OR approved_by_user_id <> created_by_user_id),
  ADD CONSTRAINT fk_payroll_runs_ae_period
    FOREIGN KEY (accounting_entity_id, fiscal_period_id)
    REFERENCES public.fiscal_periods (accounting_entity_id, id),
  ADD CONSTRAINT fk_payroll_runs_ae_currency
    FOREIGN KEY (accounting_entity_id, currency_code)
    REFERENCES public.currencies (accounting_entity_id, code),
  ADD CONSTRAINT fk_payroll_runs_ae_salary_expense_account
    FOREIGN KEY (accounting_entity_id, salary_expense_account_id)
    REFERENCES public.ledger_accounts (accounting_entity_id, id),
  ADD CONSTRAINT fk_payroll_runs_ae_payroll_payable_account
    FOREIGN KEY (accounting_entity_id, payroll_payable_account_id)
    REFERENCES public.ledger_accounts (accounting_entity_id, id),
  ADD CONSTRAINT fk_payroll_runs_ae_deductions_payable_account
    FOREIGN KEY (accounting_entity_id, deductions_payable_account_id)
    REFERENCES public.ledger_accounts (accounting_entity_id, id);

CREATE UNIQUE INDEX uq_payroll_runs_ae_idempotency
  ON public.payroll_runs (accounting_entity_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 3. M38 Payroll lines — no UPDATE/DELETE on posted records
-- -----------------------------------------------------------------------------
ALTER TABLE public.payroll_lines
  ADD COLUMN IF NOT EXISTS base_salary_minor BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS allowances_minor BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cost_center_id UUID NULL,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;

-- Only mutable legacy rows may be normalized. Posted rows are never touched:
-- Migration 0012's parent/child triggers remain enabled and authoritative.
UPDATE public.payroll_lines pl
SET base_salary_minor = pl.gross_minor,
    allowances_minor = 0,
    deductions_minor = LEAST(pl.deductions_minor, pl.gross_minor),
    net_minor = pl.gross_minor - LEAST(pl.deductions_minor, pl.gross_minor)
FROM public.payroll_runs pr
WHERE pr.accounting_entity_id = pl.accounting_entity_id
  AND pr.id = pl.payroll_run_id
  AND pr.status IN ('draft', 'approved');

-- Copy only tenant-valid cost-center attribution onto mutable legacy lines.
UPDATE public.payroll_lines pl
SET cost_center_id = e.cost_center_id
FROM public.payroll_runs pr, public.employees e
WHERE pr.accounting_entity_id = pl.accounting_entity_id
  AND pr.id = pl.payroll_run_id
  AND e.accounting_entity_id = pl.accounting_entity_id
  AND e.id = pl.employee_id
  AND pr.status IN ('draft', 'approved')
  AND e.cost_center_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.cost_centers cc
    WHERE cc.accounting_entity_id = pl.accounting_entity_id
      AND cc.id = e.cost_center_id
  );

UPDATE public.payroll_lines pl
SET cost_center_id = NULL
FROM public.payroll_runs pr
WHERE pr.accounting_entity_id = pl.accounting_entity_id
  AND pr.id = pl.payroll_run_id
  AND pr.status IN ('draft', 'approved')
  AND pl.cost_center_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.cost_centers cc
    WHERE cc.accounting_entity_id = pl.accounting_entity_id
      AND cc.id = pl.cost_center_id
  );

-- Fail closed on legacy tenant-crossing references instead of rewriting posted financial rows.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.employees e
    WHERE NOT EXISTS (
      SELECT 1 FROM public.currencies c
      WHERE c.accounting_entity_id = e.accounting_entity_id AND c.code = e.currency_code
    )
  ) THEN
    RAISE EXCEPTION 'M37_LEGACY_EMPLOYEE_CURRENCY_SCOPE_INVALID: reconcile employee currencies before Migration 0027';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.payroll_runs pr
    LEFT JOIN public.fiscal_periods fp ON fp.id = pr.fiscal_period_id
    LEFT JOIN public.currencies c ON c.code = pr.currency_code AND c.accounting_entity_id = pr.accounting_entity_id
    WHERE fp.id IS NULL OR fp.accounting_entity_id <> pr.accounting_entity_id OR c.code IS NULL
  ) THEN
    RAISE EXCEPTION 'M38_LEGACY_PAYROLL_RUN_SCOPE_INVALID: reconcile fiscal period/currency scope before Migration 0027';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.payroll_lines pl
    LEFT JOIN public.payroll_runs pr ON pr.id = pl.payroll_run_id
    LEFT JOIN public.employees e ON e.id = pl.employee_id
    LEFT JOIN public.cost_centers cc ON cc.id = pl.cost_center_id
    WHERE pr.id IS NULL OR e.id IS NULL
       OR pr.accounting_entity_id <> pl.accounting_entity_id
       OR e.accounting_entity_id <> pl.accounting_entity_id
       OR (pl.cost_center_id IS NOT NULL AND cc.accounting_entity_id <> pl.accounting_entity_id)
  ) THEN
    RAISE EXCEPTION 'M38_LEGACY_PAYROLL_LINE_SCOPE_INVALID: cross-entity payroll line references cannot be changed if posted; reconcile before Migration 0027';
  END IF;
END $$;

ALTER TABLE public.payroll_lines
  ADD CONSTRAINT uq_payroll_lines_ae_id UNIQUE (accounting_entity_id, id),
  ADD CONSTRAINT chk_payroll_lines_base_salary_nonnegative
    CHECK (base_salary_minor >= 0) NOT VALID,
  ADD CONSTRAINT chk_payroll_lines_allowances_nonnegative
    CHECK (allowances_minor >= 0) NOT VALID,
  ADD CONSTRAINT chk_payroll_lines_gross_equals_salary_and_allowances
    CHECK (gross_minor = base_salary_minor + allowances_minor) NOT VALID,
  ADD CONSTRAINT chk_payroll_lines_net_equals_gross_less_deductions
    CHECK (net_minor = gross_minor - deductions_minor) NOT VALID,
  ADD CONSTRAINT fk_payroll_lines_ae_run
    FOREIGN KEY (accounting_entity_id, payroll_run_id)
    REFERENCES public.payroll_runs (accounting_entity_id, id),
  ADD CONSTRAINT fk_payroll_lines_ae_employee
    FOREIGN KEY (accounting_entity_id, employee_id)
    REFERENCES public.employees (accounting_entity_id, id),
  ADD CONSTRAINT fk_payroll_lines_ae_cost_center
    FOREIGN KEY (accounting_entity_id, cost_center_id)
    REFERENCES public.cost_centers (accounting_entity_id, id);

-- -----------------------------------------------------------------------------
-- 4. Concurrency-safe, releasable employee-period claims
-- -----------------------------------------------------------------------------
CREATE TABLE public.payroll_period_employee_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  fiscal_period_id UUID NOT NULL,
  employee_id UUID NOT NULL,
  payroll_run_id UUID NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  released_at_utc TIMESTAMPTZ NULL,
  UNIQUE (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, fiscal_period_id)
    REFERENCES public.fiscal_periods (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, employee_id)
    REFERENCES public.employees (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, payroll_run_id)
    REFERENCES public.payroll_runs (accounting_entity_id, id),
  CHECK ((is_active AND released_at_utc IS NULL) OR (NOT is_active AND released_at_utc IS NOT NULL))
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.payroll_lines pl
    JOIN public.payroll_runs pr
      ON pr.accounting_entity_id = pl.accounting_entity_id
     AND pr.id = pl.payroll_run_id
    WHERE pl.is_active = true
      AND pr.status <> 'cancelled'
    GROUP BY pl.accounting_entity_id, pr.fiscal_period_id, pl.employee_id
    HAVING COUNT(DISTINCT pr.id) > 1
  ) THEN
    RAISE EXCEPTION
      'PAYROLL_LEGACY_DUPLICATE_PERIOD_EMPLOYEE: existing non-cancelled payroll runs contain the same employee more than once in a fiscal period; reconcile legacy data before Migration 0027';
  END IF;
END $$;

CREATE UNIQUE INDEX uq_payroll_period_employee_active_claim
  ON public.payroll_period_employee_claims (accounting_entity_id, fiscal_period_id, employee_id)
  WHERE is_active = true;

INSERT INTO public.payroll_period_employee_claims (
  id, accounting_entity_id, fiscal_period_id, employee_id, payroll_run_id,
  is_active, created_at_utc, released_at_utc
)
SELECT gen_random_uuid(), pr.accounting_entity_id, pr.fiscal_period_id, pl.employee_id, pr.id,
       true, now(), NULL
FROM public.payroll_lines pl
JOIN public.payroll_runs pr
  ON pr.accounting_entity_id = pl.accounting_entity_id
 AND pr.id = pl.payroll_run_id
WHERE pl.is_active = true
  AND pr.status <> 'cancelled';

-- -----------------------------------------------------------------------------
-- 5. Append-only M28 payment linkage and line allocations
-- -----------------------------------------------------------------------------
CREATE TABLE public.payroll_disbursements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  payroll_run_id UUID NOT NULL,
  payment_id UUID NOT NULL,
  idempotency_key TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  exchange_rate NUMERIC(18,6) NOT NULL CHECK (exchange_rate > 0),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  base_amount_minor BIGINT NOT NULL CHECK (base_amount_minor > 0),
  journal_entry_id UUID NOT NULL,
  created_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, id),
  UNIQUE (accounting_entity_id, idempotency_key),
  UNIQUE (accounting_entity_id, payment_id),
  FOREIGN KEY (accounting_entity_id, payroll_run_id)
    REFERENCES public.payroll_runs (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, payment_id)
    REFERENCES public.payments (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, currency_code)
    REFERENCES public.currencies (accounting_entity_id, code),
  FOREIGN KEY (accounting_entity_id, journal_entry_id)
    REFERENCES public.journal_entries (accounting_entity_id, id)
);

CREATE TABLE public.payroll_disbursement_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  disbursement_id UUID NOT NULL,
  payroll_run_id UUID NOT NULL,
  payroll_line_id UUID NOT NULL,
  employee_id UUID NOT NULL,
  allocated_minor BIGINT NOT NULL CHECK (allocated_minor > 0),
  created_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, id),
  UNIQUE (accounting_entity_id, disbursement_id, payroll_line_id),
  FOREIGN KEY (accounting_entity_id, disbursement_id)
    REFERENCES public.payroll_disbursements (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, payroll_run_id)
    REFERENCES public.payroll_runs (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, payroll_line_id)
    REFERENCES public.payroll_lines (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, employee_id)
    REFERENCES public.employees (accounting_entity_id, id)
);

CREATE OR REPLACE FUNCTION public.fn_guard_payroll_disbursement_allocation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_run_id UUID;
  v_employee_id UUID;
  v_run_status TEXT;
  v_disbursement_run_id UUID;
BEGIN
  SELECT pr.status, pr.id
    INTO v_run_status, v_run_id
  FROM public.payroll_runs pr
  WHERE pr.accounting_entity_id = NEW.accounting_entity_id
    AND pr.id = NEW.payroll_run_id
  FOR SHARE;

  IF NOT FOUND OR v_run_status <> 'posted' THEN
    RAISE EXCEPTION 'PAYROLL_DISBURSEMENT_REQUIRES_POSTED_RUN'
      USING ERRCODE = '23514';
  END IF;

  SELECT pl.employee_id
    INTO v_employee_id
  FROM public.payroll_lines pl
  WHERE pl.accounting_entity_id = NEW.accounting_entity_id
    AND pl.id = NEW.payroll_line_id
    AND pl.payroll_run_id = NEW.payroll_run_id
    AND pl.is_active = true
  FOR SHARE;

  IF NOT FOUND OR v_employee_id IS DISTINCT FROM NEW.employee_id THEN
    RAISE EXCEPTION 'PAYROLL_DISBURSEMENT_LINE_EMPLOYEE_MISMATCH'
      USING ERRCODE = '23514';
  END IF;

  SELECT pd.payroll_run_id
    INTO v_disbursement_run_id
  FROM public.payroll_disbursements pd
  WHERE pd.accounting_entity_id = NEW.accounting_entity_id
    AND pd.id = NEW.disbursement_id
  FOR SHARE;

  IF NOT FOUND OR v_disbursement_run_id IS DISTINCT FROM NEW.payroll_run_id THEN
    RAISE EXCEPTION 'PAYROLL_DISBURSEMENT_RUN_MISMATCH'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_guard_payroll_disbursement_allocation() FROM PUBLIC;

CREATE TRIGGER trg_a_payroll_disbursement_allocations_guard
BEFORE INSERT ON public.payroll_disbursement_allocations
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_payroll_disbursement_allocation();

CREATE TRIGGER trg_payroll_disbursements_append_only
BEFORE UPDATE OR DELETE ON public.payroll_disbursements
FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_append_only();

CREATE TRIGGER trg_payroll_disbursements_no_truncate
BEFORE TRUNCATE ON public.payroll_disbursements
FOR EACH STATEMENT EXECUTE FUNCTION public.fn_enforce_append_only();

CREATE TRIGGER trg_payroll_disbursement_allocations_append_only
BEFORE UPDATE OR DELETE ON public.payroll_disbursement_allocations
FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_append_only();

CREATE TRIGGER trg_payroll_disbursement_allocations_no_truncate
BEFORE TRUNCATE ON public.payroll_disbursement_allocations
FOR EACH STATEMENT EXECUTE FUNCTION public.fn_enforce_append_only();

REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.payroll_disbursements
  FROM PUBLIC, mizan_app, mizan_internal;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.payroll_disbursement_allocations
  FROM PUBLIC, mizan_app, mizan_internal;

-- -----------------------------------------------------------------------------
-- 6. ENABLE + FORCE RLS on exactly three new tenant-scoped tables (146 -> 149)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl TEXT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'payroll_period_employee_claims',
    'payroll_disbursements',
    'payroll_disbursement_allocations'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'p_rls_' || v_tbl, v_tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL USING (accounting_entity_id = public.fn_current_ae_id()) WITH CHECK (accounting_entity_id = public.fn_current_ae_id())',
      'p_rls_' || v_tbl, v_tbl
    );
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', v_tbl);
    EXECUTE format('REVOKE TRUNCATE ON TABLE public.%I FROM PUBLIC, mizan_app, mizan_internal', v_tbl);
  END LOOP;
END $$;

REVOKE DELETE, TRUNCATE ON TABLE public.payroll_period_employee_claims FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.payroll_period_employee_claims TO mizan_app, mizan_internal;
GRANT SELECT, INSERT ON TABLE public.payroll_disbursements TO mizan_app, mizan_internal;
GRANT SELECT, INSERT ON TABLE public.payroll_disbursement_allocations TO mizan_app, mizan_internal;

GRANT EXECUTE ON FUNCTION public.fn_guard_payroll_disbursement_allocation() TO mizan_app, mizan_internal;

-- -----------------------------------------------------------------------------
-- 7. Supporting indexes and grants
-- -----------------------------------------------------------------------------
CREATE INDEX idx_payroll_lines_ae_run_active
  ON public.payroll_lines (accounting_entity_id, payroll_run_id, is_active, employee_id);

CREATE INDEX idx_payroll_disbursement_allocations_ae_line
  ON public.payroll_disbursement_allocations (accounting_entity_id, payroll_line_id);

CREATE INDEX idx_payroll_period_employee_claims_ae_run
  ON public.payroll_period_employee_claims (accounting_entity_id, payroll_run_id);

REVOKE TRUNCATE ON TABLE public.employees, public.payroll_runs, public.payroll_lines
  FROM PUBLIC, mizan_app, mizan_internal;
