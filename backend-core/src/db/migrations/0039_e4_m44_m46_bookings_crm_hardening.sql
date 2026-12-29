-- =============================================================================
-- MIZAN ERP — Forward-only Migration 0039: E4 M44 Bookings + M46 CRM hardening
-- Existing tables only. No public table is created; FORCE RLS remains 152.
-- =============================================================================

-- Verify existing tenant links before replacing single-column references.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.bookings b
    LEFT JOIN public.booking_resources r
      ON r.accounting_entity_id = b.accounting_entity_id AND r.id = b.booking_resource_id
    WHERE r.id IS NULL
  ) THEN
    RAISE EXCEPTION 'M44_LEGACY_BOOKING_RESOURCE_TENANT_MISMATCH';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.bookings b
    LEFT JOIN public.accounting_entity_party_links p
      ON p.accounting_entity_id = b.accounting_entity_id AND p.id = b.party_link_id
    WHERE b.party_link_id IS NOT NULL AND p.id IS NULL
  ) THEN
    RAISE EXCEPTION 'M44_LEGACY_BOOKING_PARTY_TENANT_MISMATCH';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.crm_opportunities o
    LEFT JOIN public.crm_leads l
      ON l.accounting_entity_id = o.accounting_entity_id AND l.id = o.lead_id
    WHERE o.lead_id IS NOT NULL AND l.id IS NULL
  ) THEN
    RAISE EXCEPTION 'M46_LEGACY_OPPORTUNITY_LEAD_TENANT_MISMATCH';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.crm_opportunities o
    LEFT JOIN public.accounting_entity_party_links p
      ON p.accounting_entity_id = o.accounting_entity_id AND p.id = o.party_link_id
    WHERE o.party_link_id IS NOT NULL AND p.id IS NULL
  ) THEN
    RAISE EXCEPTION 'M46_LEGACY_OPPORTUNITY_PARTY_TENANT_MISMATCH';
  END IF;
END $$;

-- Composite candidate keys required by tenant-scoped foreign keys.
CREATE UNIQUE INDEX IF NOT EXISTS uq_booking_resources_ae_id
  ON public.booking_resources (accounting_entity_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_ae_id
  ON public.bookings (accounting_entity_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_leads_ae_id
  ON public.crm_leads (accounting_entity_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_opportunities_ae_id
  ON public.crm_opportunities (accounting_entity_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_party_links_ae_id
  ON public.accounting_entity_party_links (accounting_entity_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sales_invoices_ae_id
  ON public.sales_invoices (accounting_entity_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_tax_rates_ae_id
  ON public.tax_rates (accounting_entity_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_currencies_ae_code
  ON public.currencies (accounting_entity_id, code);

-- D9: existing slot_rate_minor and currency_code are reused; add duration only.
-- D10: legacy resources receive a safe exempt tax default. Exactly one tax source
-- is required for every resource, and API writes apply the same invariant.
ALTER TABLE public.booking_resources
  ADD COLUMN IF NOT EXISTS slot_minutes INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS tax_rate_id UUID NULL,
  ADD COLUMN IF NOT EXISTS tax_category TEXT NULL DEFAULT 'exempt',
  ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 1;

ALTER TABLE public.booking_resources
  DROP CONSTRAINT IF EXISTS chk_booking_resources_slot_minutes,
  DROP CONSTRAINT IF EXISTS chk_booking_resources_tax_source;
ALTER TABLE public.booking_resources
  ADD CONSTRAINT chk_booking_resources_slot_minutes CHECK (slot_minutes > 0),
  ADD CONSTRAINT chk_booking_resources_tax_source CHECK (
    (tax_rate_id IS NOT NULL) <> (tax_category IS NOT NULL)
    AND (tax_category IS NULL OR tax_category IN ('exempt', 'zero_rated', 'out_of_scope'))
  );

-- Booking lifecycle snapshots and one-time invoice link. No booking rows are
-- rewritten here; legacy rows remain readable while all new API writes snapshot.
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS created_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS price_rate_minor BIGINT NULL,
  ADD COLUMN IF NOT EXISTS price_currency_code TEXT NULL,
  ADD COLUMN IF NOT EXISTS price_slot_minutes INTEGER NULL,
  ADD COLUMN IF NOT EXISTS billable_slots BIGINT NULL,
  ADD COLUMN IF NOT EXISTS subtotal_minor BIGINT NULL,
  ADD COLUMN IF NOT EXISTS tax_rate_id_snapshot UUID NULL,
  ADD COLUMN IF NOT EXISTS tax_category_snapshot TEXT NULL,
  ADD COLUMN IF NOT EXISTS tax_rate_bps_snapshot INTEGER NULL,
  ADD COLUMN IF NOT EXISTS tax_amount_minor BIGINT NULL,
  ADD COLUMN IF NOT EXISTS total_minor BIGINT NULL,
  ADD COLUMN IF NOT EXISTS sales_invoice_id UUID NULL;

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_status_check,
  DROP CONSTRAINT IF EXISTS chk_bookings_whole_minute,
  DROP CONSTRAINT IF EXISTS chk_bookings_price_snapshot,
  DROP CONSTRAINT IF EXISTS chk_bookings_tax_snapshot;
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_status_check
    CHECK (status IN ('tentative', 'confirmed', 'checked_in', 'completed', 'cancelled')),
  ADD CONSTRAINT chk_bookings_whole_minute
    CHECK (
      date_trunc('minute', starts_at_utc) = starts_at_utc
      AND date_trunc('minute', ends_at_utc) = ends_at_utc
      AND ends_at_utc > starts_at_utc
    ) NOT VALID,
  ADD CONSTRAINT chk_bookings_price_snapshot
    CHECK (
      (price_rate_minor IS NULL OR price_rate_minor >= 0)
      AND (price_slot_minutes IS NULL OR price_slot_minutes > 0)
      AND (billable_slots IS NULL OR billable_slots > 0)
      AND (subtotal_minor IS NULL OR subtotal_minor >= 0)
      AND (tax_amount_minor IS NULL OR tax_amount_minor >= 0)
      AND (total_minor IS NULL OR total_minor >= 0)
    ),
  ADD CONSTRAINT chk_bookings_tax_snapshot
    CHECK (
      (tax_rate_id_snapshot IS NULL AND tax_category_snapshot IS NULL)
      OR (tax_category_snapshot IS NOT NULL AND tax_category_snapshot IN ('standard', 'zero_rated', 'exempt', 'out_of_scope'))
    );

-- CRM lifecycle/version/audit fields on the two existing tables.
ALTER TABLE public.crm_leads
  ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS converted_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS converted_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS converted_party_link_id UUID NULL;

ALTER TABLE public.crm_opportunities
  ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS closed_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS closed_by_user_id UUID NULL REFERENCES public.principals(id);

-- Tenant-composite foreign keys. The existing scalar constraints are removed
-- only where they would permit cross-accounting-entity references.
ALTER TABLE public.booking_resources
  DROP CONSTRAINT IF EXISTS booking_resources_tax_rate_id_fkey;
ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_booking_resource_id_fkey,
  DROP CONSTRAINT IF EXISTS bookings_party_link_id_fkey;
ALTER TABLE public.crm_opportunities
  DROP CONSTRAINT IF EXISTS crm_opportunities_lead_id_fkey,
  DROP CONSTRAINT IF EXISTS crm_opportunities_party_link_id_fkey;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.booking_resources'::regclass AND conname='fk_booking_resources_ae_currency') THEN
    ALTER TABLE public.booking_resources ADD CONSTRAINT fk_booking_resources_ae_currency
      FOREIGN KEY (accounting_entity_id, currency_code)
      REFERENCES public.currencies (accounting_entity_id, code);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.booking_resources'::regclass AND conname='fk_booking_resources_ae_tax_rate') THEN
    ALTER TABLE public.booking_resources ADD CONSTRAINT fk_booking_resources_ae_tax_rate
      FOREIGN KEY (accounting_entity_id, tax_rate_id)
      REFERENCES public.tax_rates (accounting_entity_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.bookings'::regclass AND conname='fk_bookings_ae_resource') THEN
    ALTER TABLE public.bookings ADD CONSTRAINT fk_bookings_ae_resource
      FOREIGN KEY (accounting_entity_id, booking_resource_id)
      REFERENCES public.booking_resources (accounting_entity_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.bookings'::regclass AND conname='fk_bookings_ae_party') THEN
    ALTER TABLE public.bookings ADD CONSTRAINT fk_bookings_ae_party
      FOREIGN KEY (accounting_entity_id, party_link_id)
      REFERENCES public.accounting_entity_party_links (accounting_entity_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.bookings'::regclass AND conname='fk_bookings_ae_sales_invoice') THEN
    ALTER TABLE public.bookings ADD CONSTRAINT fk_bookings_ae_sales_invoice
      FOREIGN KEY (accounting_entity_id, sales_invoice_id)
      REFERENCES public.sales_invoices (accounting_entity_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.crm_leads'::regclass AND conname='fk_crm_leads_ae_converted_party') THEN
    ALTER TABLE public.crm_leads ADD CONSTRAINT fk_crm_leads_ae_converted_party
      FOREIGN KEY (accounting_entity_id, converted_party_link_id)
      REFERENCES public.accounting_entity_party_links (accounting_entity_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.crm_opportunities'::regclass AND conname='fk_crm_opportunities_ae_lead') THEN
    ALTER TABLE public.crm_opportunities ADD CONSTRAINT fk_crm_opportunities_ae_lead
      FOREIGN KEY (accounting_entity_id, lead_id)
      REFERENCES public.crm_leads (accounting_entity_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.crm_opportunities'::regclass AND conname='fk_crm_opportunities_ae_party') THEN
    ALTER TABLE public.crm_opportunities ADD CONSTRAINT fk_crm_opportunities_ae_party
      FOREIGN KEY (accounting_entity_id, party_link_id)
      REFERENCES public.accounting_entity_party_links (accounting_entity_id, id);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_sales_invoice
  ON public.bookings (accounting_entity_id, sales_invoice_id)
  WHERE sales_invoice_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bookings_ae_resource_start
  ON public.bookings (accounting_entity_id, booking_resource_id, starts_at_utc);
CREATE INDEX IF NOT EXISTS idx_crm_opportunities_ae_lead
  ON public.crm_opportunities (accounting_entity_id, lead_id);

-- btree_gist is already installed by 0001 and used by 0002. Do not create it again.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.bookings'::regclass AND conname='ex_bookings_resource_time_overlap') THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT ex_bookings_resource_time_overlap
      EXCLUDE USING gist (
        accounting_entity_id WITH =,
        booking_resource_id WITH =,
        tstzrange(starts_at_utc, ends_at_utc, '[)') WITH &&
      ) WHERE (status <> 'cancelled');
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.fn_guard_booking_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'BOOKING_DELETE_FORBIDDEN' USING ERRCODE = '55000';
  END IF;

  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'BOOKING_VERSION_MUST_INCREMENT' USING ERRCODE = '23514';
  END IF;

  IF OLD.status IN ('completed', 'cancelled') THEN
    IF OLD.status = 'completed'
       AND OLD.sales_invoice_id IS NULL
       AND NEW.sales_invoice_id IS NOT NULL
       AND (to_jsonb(NEW) - ARRAY['sales_invoice_id','version','updated_at_utc','updated_by_user_id'])
           = (to_jsonb(OLD) - ARRAY['sales_invoice_id','version','updated_at_utc','updated_by_user_id']) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'BOOKING_FINALIZED_IMMUTABLE' USING ERRCODE = '55000';
  END IF;

  IF NEW.sales_invoice_id IS DISTINCT FROM OLD.sales_invoice_id THEN
    RAISE EXCEPTION 'BOOKING_INVOICE_LINK_ONLY_AFTER_COMPLETION' USING ERRCODE = '55000';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
    (OLD.status = 'tentative' AND NEW.status IN ('confirmed', 'cancelled'))
    OR (OLD.status = 'confirmed' AND NEW.status IN ('checked_in', 'cancelled'))
    OR (OLD.status = 'checked_in' AND NEW.status IN ('completed', 'cancelled'))
  ) THEN
    RAISE EXCEPTION 'BOOKING_INVALID_STATUS_TRANSITION' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_guard_booking_immutability() FROM PUBLIC;
DROP TRIGGER IF EXISTS trg_bookings_immutability ON public.bookings;
CREATE TRIGGER trg_bookings_immutability
  BEFORE UPDATE OR DELETE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.fn_guard_booking_immutability();

CREATE OR REPLACE FUNCTION public.fn_guard_crm_lead_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'CRM_LEAD_DELETE_FORBIDDEN' USING ERRCODE = '55000';
  END IF;
  IF OLD.stage IN ('converted', 'disqualified') THEN
    RAISE EXCEPTION 'CRM_LEAD_FINALIZED_IMMUTABLE' USING ERRCODE = '55000';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'CRM_LEAD_VERSION_MUST_INCREMENT' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_guard_crm_lead_immutability() FROM PUBLIC;
DROP TRIGGER IF EXISTS trg_crm_leads_immutability ON public.crm_leads;
CREATE TRIGGER trg_crm_leads_immutability
  BEFORE UPDATE OR DELETE ON public.crm_leads
  FOR EACH ROW EXECUTE FUNCTION public.fn_guard_crm_lead_immutability();

CREATE OR REPLACE FUNCTION public.fn_guard_crm_opportunity_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'CRM_OPPORTUNITY_DELETE_FORBIDDEN' USING ERRCODE = '55000';
  END IF;
  IF OLD.stage IN ('won', 'lost') THEN
    RAISE EXCEPTION 'CRM_OPPORTUNITY_FINALIZED_IMMUTABLE' USING ERRCODE = '55000';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'CRM_OPPORTUNITY_VERSION_MUST_INCREMENT' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_guard_crm_opportunity_immutability() FROM PUBLIC;
DROP TRIGGER IF EXISTS trg_crm_opportunities_immutability ON public.crm_opportunities;
CREATE TRIGGER trg_crm_opportunities_immutability
  BEFORE UPDATE OR DELETE ON public.crm_opportunities
  FOR EACH ROW EXECUTE FUNCTION public.fn_guard_crm_opportunity_immutability();

REVOKE DELETE, TRUNCATE ON TABLE public.booking_resources, public.bookings, public.crm_leads, public.crm_opportunities
  FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.booking_resources, public.bookings, public.crm_leads, public.crm_opportunities
  TO mizan_app;

-- 0016's workspace-bound RLS policy remains the row-level boundary for new CRM parties.
-- mizan_app receives INSERT only; no direct UPDATE/DELETE privilege is added.
GRANT INSERT ON TABLE public.workspace_party_identities TO mizan_app;

COMMENT ON COLUMN public.booking_resources.slot_minutes IS
  'M44: duration of one billable booking slot; positive integer, defaults to 60.';
COMMENT ON COLUMN public.booking_resources.tax_rate_id IS
  'M44: configured tax rate; mutually exclusive with tax_category.';
COMMENT ON COLUMN public.bookings.total_minor IS
  'M44: immutable-at-completion BigInt booking total snapshot in minor currency units.';
COMMENT ON COLUMN public.bookings.sales_invoice_id IS
  'M44: one-time link to the Draft O2C invoice created after booking completion.';
