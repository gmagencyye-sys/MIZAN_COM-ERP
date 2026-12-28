-- M39 P2 closure: tenant-scoped rental maintenance log and operational expenses.
-- Operational record only: it deliberately creates no journal, cash, or inventory posting.

CREATE TABLE public.rental_maintenance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id uuid NOT NULL REFERENCES public.accounting_entities(id),
  rental_contract_id uuid NOT NULL,
  record_code text NOT NULL,
  maintenance_type text NOT NULL CHECK (maintenance_type IN ('preventive','corrective','inspection','repair','other')),
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','in_progress','completed','cancelled')),
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  maintenance_date date NOT NULL,
  description text,
  vendor_name text,
  expense_amount_minor bigint NOT NULL DEFAULT 0 CHECK (expense_amount_minor >= 0),
  currency_code text NOT NULL,
  completion_notes text,
  idempotency_key text NOT NULL,
  created_by_user_id uuid NOT NULL REFERENCES public.principals(id),
  updated_by_user_id uuid NOT NULL REFERENCES public.principals(id),
  completed_by_user_id uuid REFERENCES public.principals(id),
  completed_at_utc timestamptz,
  cancelled_by_user_id uuid REFERENCES public.principals(id),
  cancelled_at_utc timestamptz,
  created_at_utc timestamptz NOT NULL DEFAULT now(),
  updated_at_utc timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_rental_maintenance_ae_id UNIQUE (accounting_entity_id, id),
  CONSTRAINT uq_rental_maintenance_ae_record_code UNIQUE (accounting_entity_id, record_code),
  CONSTRAINT uq_rental_maintenance_ae_idempotency UNIQUE (accounting_entity_id, idempotency_key),
  CONSTRAINT fk_rental_maintenance_ae_contract
    FOREIGN KEY (accounting_entity_id, rental_contract_id)
    REFERENCES public.rental_contracts (accounting_entity_id, id),
  CONSTRAINT fk_rental_maintenance_ae_currency
    FOREIGN KEY (accounting_entity_id, currency_code)
    REFERENCES public.currencies (accounting_entity_id, code)
);

CREATE INDEX idx_rental_maintenance_ae_contract_date
  ON public.rental_maintenance_records (accounting_entity_id, rental_contract_id, maintenance_date DESC, created_at_utc DESC);

ALTER TABLE public.rental_maintenance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rental_maintenance_records FORCE ROW LEVEL SECURITY;
CREATE POLICY p_rental_maintenance_records_tenant
  ON public.rental_maintenance_records
  USING (accounting_entity_id = public.fn_current_ae_id())
  WITH CHECK (accounting_entity_id = public.fn_current_ae_id());

REVOKE ALL ON TABLE public.rental_maintenance_records FROM PUBLIC;
REVOKE DELETE, TRUNCATE ON TABLE public.rental_maintenance_records FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.rental_maintenance_records TO mizan_app, mizan_internal;

CREATE OR REPLACE FUNCTION public.fn_guard_rental_maintenance_records()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RENTAL_MAINTENANCE_DELETE_FORBIDDEN: maintenance history is retained';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.accounting_entity_id IS DISTINCT FROM OLD.accounting_entity_id
     OR NEW.rental_contract_id IS DISTINCT FROM OLD.rental_contract_id
     OR NEW.record_code IS DISTINCT FROM OLD.record_code
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id
     OR NEW.created_at_utc IS DISTINCT FROM OLD.created_at_utc THEN
    RAISE EXCEPTION 'RENTAL_MAINTENANCE_IDENTITY_IMMUTABLE: audit identity fields cannot change';
  END IF;

  IF OLD.status IN ('completed','cancelled') THEN
    RAISE EXCEPTION 'RENTAL_MAINTENANCE_FINALIZED: terminal maintenance records are immutable';
  END IF;
  IF NEW.status <> OLD.status
     AND NOT (
       (OLD.status = 'planned' AND NEW.status IN ('in_progress','cancelled'))
       OR (OLD.status = 'in_progress' AND NEW.status IN ('completed','cancelled'))
     ) THEN
    RAISE EXCEPTION 'RENTAL_MAINTENANCE_TRANSITION_INVALID: % -> %', OLD.status, NEW.status;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_guard_rental_maintenance_records() FROM PUBLIC;
CREATE TRIGGER trg_rental_maintenance_records_immutability
BEFORE UPDATE OR DELETE ON public.rental_maintenance_records
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_rental_maintenance_records();
