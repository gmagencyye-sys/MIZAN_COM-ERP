-- Migration 0025: M07 quotation revisions, M14 purchase-order lines and receipt linkage.
-- Forward-only. M13 recurring and installment structures are added in the next logical slice.
-- All monetary values use integer minor units; quantities use scaled integers.

ALTER TABLE public.quotations
  ADD COLUMN IF NOT EXISTS current_revision_no INTEGER NOT NULL DEFAULT 1
    CHECK (current_revision_no >= 1);

CREATE TABLE public.quotation_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  quotation_id UUID NOT NULL,
  revision_no INTEGER NOT NULL CHECK (revision_no >= 1),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'sent', 'accepted', 'expired', 'converted', 'superseded')),
  issue_date DATE NOT NULL,
  valid_until DATE NOT NULL,
  currency_code TEXT NOT NULL,
  grand_total_minor BIGINT NOT NULL CHECK (grand_total_minor >= 0),
  supersedes_revision_id UUID NULL,
  created_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at_utc TIMESTAMPTZ NULL,
  UNIQUE (accounting_entity_id, id),
  UNIQUE (accounting_entity_id, quotation_id, revision_no),
  FOREIGN KEY (accounting_entity_id, quotation_id)
    REFERENCES public.quotations (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, supersedes_revision_id)
    REFERENCES public.quotation_revisions (accounting_entity_id, id),
  CHECK (valid_until >= issue_date),
  CHECK ((status IN ('draft', 'expired') AND sent_at_utc IS NULL) OR sent_at_utc IS NOT NULL)
);

INSERT INTO public.quotation_revisions (
  accounting_entity_id, quotation_id, revision_no, status, issue_date, valid_until,
  currency_code, grand_total_minor, created_by_user_id, created_at_utc,
  sent_at_utc
)
SELECT accounting_entity_id, id, 1, status, issue_date, valid_until,
       currency_code, grand_total_minor, created_by_user_id, created_at_utc,
       CASE WHEN status IN ('sent', 'accepted', 'converted', 'expired') THEN created_at_utc ELSE NULL END
FROM public.quotations
ON CONFLICT (accounting_entity_id, quotation_id, revision_no) DO NOTHING;

CREATE TABLE public.quotation_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  quotation_revision_id UUID NOT NULL,
  line_no INTEGER NOT NULL CHECK (line_no >= 1),
  item_id UUID NOT NULL,
  warehouse_id UUID NOT NULL,
  uom_id UUID NOT NULL,
  qty_scaled BIGINT NOT NULL CHECK (qty_scaled > 0),
  unit_scale SMALLINT NOT NULL CHECK (unit_scale BETWEEN 0 AND 6),
  currency_code TEXT NOT NULL,
  unit_price_minor BIGINT NOT NULL CHECK (unit_price_minor >= 0),
  line_subtotal_minor BIGINT NOT NULL CHECK (line_subtotal_minor >= 0),
  tax_rate_id UUID NULL,
  tax_code_snapshot TEXT NOT NULL,
  tax_name_snapshot TEXT NOT NULL,
  tax_category_snapshot TEXT NOT NULL
    CHECK (tax_category_snapshot IN ('standard', 'zero_rated', 'exempt', 'out_of_scope')),
  tax_rate_bps_snapshot INTEGER NOT NULL CHECK (tax_rate_bps_snapshot BETWEEN 0 AND 100000),
  tax_calculation_mode_snapshot TEXT NOT NULL
    CHECK (tax_calculation_mode_snapshot IN ('exclusive', 'inclusive')),
  taxable_base_minor BIGINT NOT NULL CHECK (taxable_base_minor >= 0),
  tax_minor BIGINT NOT NULL CHECK (tax_minor >= 0),
  line_total_minor BIGINT NOT NULL CHECK (line_total_minor >= 0),
  created_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (taxable_base_minor + tax_minor = line_total_minor),
  CHECK (tax_rate_id IS NOT NULL OR
    (tax_category_snapshot IN ('exempt', 'zero_rated', 'out_of_scope') AND tax_rate_bps_snapshot = 0)),
  UNIQUE (accounting_entity_id, id),
  UNIQUE (accounting_entity_id, quotation_revision_id, line_no),
  FOREIGN KEY (accounting_entity_id, quotation_revision_id)
    REFERENCES public.quotation_revisions (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, item_id)
    REFERENCES public.items (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, warehouse_id)
    REFERENCES public.warehouses (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, uom_id)
    REFERENCES public.units_of_measure (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, currency_code)
    REFERENCES public.currencies (accounting_entity_id, code),
  FOREIGN KEY (accounting_entity_id, tax_rate_id)
    REFERENCES public.tax_rates (accounting_entity_id, id)
);

CREATE INDEX idx_quotation_revisions_ae_quote
  ON public.quotation_revisions (accounting_entity_id, quotation_id, revision_no DESC);
CREATE INDEX idx_quotation_lines_ae_revision
  ON public.quotation_lines (accounting_entity_id, quotation_revision_id, line_no);

ALTER TABLE public.sales_order_lines
  ADD COLUMN IF NOT EXISTS source_quotation_line_id UUID NULL;

ALTER TABLE public.sales_order_lines
  ADD CONSTRAINT fk_sales_order_lines_ae_quotation_line
  FOREIGN KEY (accounting_entity_id, source_quotation_line_id)
  REFERENCES public.quotation_lines (accounting_entity_id, id) NOT VALID;

ALTER TABLE public.sales_order_lines
  VALIDATE CONSTRAINT fk_sales_order_lines_ae_quotation_line;

CREATE UNIQUE INDEX uq_sales_order_lines_ae_source_quotation_line
  ON public.sales_order_lines (accounting_entity_id, source_quotation_line_id)
  WHERE source_quotation_line_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.fn_guard_quotation_revision_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'QUOTATION_REVISION_IMMUTABLE' USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.accounting_entity_id <> OLD.accounting_entity_id
     OR NEW.quotation_id <> OLD.quotation_id
     OR NEW.revision_no <> OLD.revision_no THEN
    RAISE EXCEPTION 'QUOTATION_REVISION_IDENTITY_IMMUTABLE' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> 'draft'
     AND (to_jsonb(NEW) - 'status' - 'sent_at_utc')
         IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'sent_at_utc') THEN
    RAISE EXCEPTION 'QUOTATION_REVISION_IMMUTABLE' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> 'draft' AND NOT (
       (OLD.status = 'sent' AND NEW.status IN ('accepted', 'expired', 'superseded'))
       OR (OLD.status = 'accepted' AND NEW.status IN ('converted', 'expired', 'superseded'))
       OR (OLD.status = 'expired' AND NEW.status = 'superseded')
     ) THEN
    RAISE EXCEPTION 'QUOTATION_REVISION_INVALID_TRANSITION' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'sent' AND NEW.sent_at_utc IS NULL THEN
    NEW.sent_at_utc := now();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_quotation_revisions_immutable
BEFORE UPDATE OR DELETE ON public.quotation_revisions
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_quotation_revision_immutable();

CREATE OR REPLACE FUNCTION public.fn_guard_quotation_document_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $m07_doc$
DECLARE
  v_valid_new_revision BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'QUOTATION_DOCUMENT_IMMUTABLE' USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'draft' THEN
    RETURN NEW;
  END IF;

  IF NEW.current_revision_no = OLD.current_revision_no
     AND (to_jsonb(NEW) - 'status') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'status')
     AND (
       (OLD.status = 'sent' AND NEW.status IN ('accepted', 'expired'))
       OR (OLD.status = 'accepted' AND NEW.status IN ('expired', 'converted'))
     ) THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'draft'
     AND NEW.current_revision_no = OLD.current_revision_no + 1
     AND (to_jsonb(NEW) - ARRAY['status', 'current_revision_no', 'issue_date', 'valid_until', 'currency_code', 'grand_total_minor'])
         IS NOT DISTINCT FROM
         (to_jsonb(OLD) - ARRAY['status', 'current_revision_no', 'issue_date', 'valid_until', 'currency_code', 'grand_total_minor']) THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.quotation_revisions next_revision
      JOIN public.quotation_revisions prior_revision
        ON prior_revision.accounting_entity_id = next_revision.accounting_entity_id
       AND prior_revision.id = next_revision.supersedes_revision_id
      WHERE next_revision.accounting_entity_id = OLD.accounting_entity_id
        AND next_revision.quotation_id = OLD.id
        AND next_revision.revision_no = NEW.current_revision_no
        AND next_revision.status = 'draft'
        AND next_revision.issue_date = NEW.issue_date
        AND next_revision.valid_until = NEW.valid_until
        AND next_revision.currency_code = NEW.currency_code
        AND next_revision.grand_total_minor = NEW.grand_total_minor
        AND prior_revision.revision_no = OLD.current_revision_no
        AND prior_revision.status = 'superseded'
    ) INTO v_valid_new_revision;
    IF v_valid_new_revision THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'QUOTATION_DOCUMENT_IMMUTABLE' USING ERRCODE = '23514';
END;
$m07_doc$;

CREATE TRIGGER trg_quotations_immutable_after_issue
BEFORE UPDATE OR DELETE ON public.quotations
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_quotation_document_immutable();

CREATE OR REPLACE FUNCTION public.fn_guard_quotation_line_revision_state()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $m07_line$
DECLARE
  v_status TEXT;
BEGIN
  SELECT status INTO v_status
  FROM public.quotation_revisions
  WHERE accounting_entity_id = COALESCE(NEW.accounting_entity_id, OLD.accounting_entity_id)
    AND id = COALESCE(NEW.quotation_revision_id, OLD.quotation_revision_id)
  FOR UPDATE;
  IF v_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'QUOTATION_LINES_FROZEN_AFTER_SENT' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.accounting_entity_id <> OLD.accounting_entity_id
       OR NEW.quotation_revision_id <> OLD.quotation_revision_id
       OR NEW.id <> OLD.id THEN
      RAISE EXCEPTION 'QUOTATION_LINE_IDENTITY_IMMUTABLE' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$m07_line$;

CREATE TRIGGER trg_quotation_lines_revision_state
BEFORE INSERT OR UPDATE OR DELETE ON public.quotation_lines
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_quotation_line_revision_state();

DO $$
DECLARE
  v_tbl TEXT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['quotation_revisions', 'quotation_lines'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON public.%I', v_tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON public.%I FOR ALL USING (accounting_entity_id = public.fn_current_ae_id()) WITH CHECK (accounting_entity_id = public.fn_current_ae_id())',
      v_tbl
    );
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', v_tbl);
    EXECUTE format('REVOKE TRUNCATE ON TABLE public.%I FROM PUBLIC, mizan_app, mizan_internal', v_tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.%I TO mizan_app, mizan_internal', v_tbl);
  END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION public.fn_guard_quotation_document_immutable() TO mizan_app, mizan_internal;
GRANT EXECUTE ON FUNCTION public.fn_guard_quotation_revision_immutable() TO mizan_app, mizan_internal;
GRANT EXECUTE ON FUNCTION public.fn_guard_quotation_line_revision_state() TO mizan_app, mizan_internal;


-- =============================================================================
-- M14: Purchase-order lines and immutable PO -> goods-receipt linkage
-- =============================================================================

ALTER TABLE public.purchase_orders
  ADD CONSTRAINT uq_purchase_orders_ae_id UNIQUE (accounting_entity_id, id);

CREATE TABLE public.purchase_order_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  purchase_order_id UUID NOT NULL,
  line_no INTEGER NOT NULL CHECK (line_no >= 1),
  line_kind TEXT NOT NULL CHECK (line_kind IN ('stock', 'service', 'expense', 'asset')),
  description TEXT NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 400),
  item_id UUID NULL,
  warehouse_id UUID NULL,
  uom_id UUID NOT NULL,
  unit_scale SMALLINT NOT NULL CHECK (unit_scale BETWEEN 0 AND 6),
  currency_code TEXT NOT NULL,
  qty_ordered_scaled BIGINT NOT NULL CHECK (qty_ordered_scaled > 0),
  qty_received_scaled BIGINT NOT NULL DEFAULT 0 CHECK (qty_received_scaled >= 0),
  qty_invoiced_scaled BIGINT NOT NULL DEFAULT 0 CHECK (qty_invoiced_scaled >= 0),
  unit_cost_minor BIGINT NOT NULL CHECK (unit_cost_minor >= 0),
  line_total_minor BIGINT NOT NULL CHECK (line_total_minor >= 0),
  posting_account_id UUID NULL,
  created_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, id),
  UNIQUE (accounting_entity_id, purchase_order_id, id),
  UNIQUE (accounting_entity_id, purchase_order_id, line_no),
  FOREIGN KEY (accounting_entity_id, purchase_order_id)
    REFERENCES public.purchase_orders (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, item_id)
    REFERENCES public.items (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, warehouse_id)
    REFERENCES public.warehouses (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, uom_id)
    REFERENCES public.units_of_measure (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, currency_code)
    REFERENCES public.currencies (accounting_entity_id, code),
  FOREIGN KEY (accounting_entity_id, posting_account_id)
    REFERENCES public.ledger_accounts (accounting_entity_id, id),
  CHECK (qty_received_scaled <= qty_ordered_scaled),
  CHECK (qty_invoiced_scaled <= qty_ordered_scaled),
  CHECK (
    (line_kind = 'stock' AND item_id IS NOT NULL AND warehouse_id IS NOT NULL AND posting_account_id IS NULL)
    OR
    (line_kind IN ('service', 'expense', 'asset') AND warehouse_id IS NULL AND posting_account_id IS NOT NULL)
  )
);

CREATE INDEX idx_purchase_order_lines_ae_po_line
  ON public.purchase_order_lines (accounting_entity_id, purchase_order_id, line_no);
CREATE INDEX idx_purchase_order_lines_ae_open_qty
  ON public.purchase_order_lines (accounting_entity_id, purchase_order_id, line_kind, qty_received_scaled, qty_invoiced_scaled);

ALTER TABLE public.goods_receipts
  ADD COLUMN IF NOT EXISTS purchase_order_id UUID NULL;
ALTER TABLE public.goods_receipt_lines
  ADD COLUMN IF NOT EXISTS purchase_order_id UUID NULL,
  ADD COLUMN IF NOT EXISTS purchase_order_line_id UUID NULL;
ALTER TABLE public.supplier_invoice_lines
  ADD COLUMN IF NOT EXISTS purchase_order_line_id UUID NULL;

ALTER TABLE public.goods_receipts
  ADD CONSTRAINT uq_goods_receipts_ae_id_po UNIQUE (accounting_entity_id, id, purchase_order_id);
ALTER TABLE public.goods_receipt_lines
  ADD CONSTRAINT chk_gr_line_po_link_pair
    CHECK ((purchase_order_id IS NULL AND purchase_order_line_id IS NULL)
        OR (purchase_order_id IS NOT NULL AND purchase_order_line_id IS NOT NULL)),
  ADD CONSTRAINT fk_gr_lines_ae_po_header
    FOREIGN KEY (accounting_entity_id, goods_receipt_id, purchase_order_id)
    REFERENCES public.goods_receipts (accounting_entity_id, id, purchase_order_id),
  ADD CONSTRAINT fk_gr_lines_ae_po_line
    FOREIGN KEY (accounting_entity_id, purchase_order_id, purchase_order_line_id)
    REFERENCES public.purchase_order_lines (accounting_entity_id, purchase_order_id, id);
ALTER TABLE public.goods_receipts
  ADD CONSTRAINT fk_goods_receipts_ae_purchase_order
    FOREIGN KEY (accounting_entity_id, purchase_order_id)
    REFERENCES public.purchase_orders (accounting_entity_id, id);
ALTER TABLE public.supplier_invoice_lines
  ADD CONSTRAINT fk_supplier_invoice_lines_ae_purchase_order_line
    FOREIGN KEY (accounting_entity_id, purchase_order_line_id)
    REFERENCES public.purchase_order_lines (accounting_entity_id, id);

CREATE OR REPLACE FUNCTION public.fn_guard_purchase_order_line_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $m14_po_line$
DECLARE
  v_status TEXT;
BEGIN
  SELECT status INTO v_status
  FROM public.purchase_orders
  WHERE accounting_entity_id = COALESCE(NEW.accounting_entity_id, OLD.accounting_entity_id)
    AND id = COALESCE(NEW.purchase_order_id, OLD.purchase_order_id)
  FOR UPDATE;

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'PURCHASE_ORDER_NOT_FOUND' USING ERRCODE = '23503';
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF v_status <> 'draft' THEN
      RAISE EXCEPTION 'PURCHASE_ORDER_LINES_IMMUTABLE_AFTER_APPROVAL' USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF v_status <> 'draft' THEN
      RAISE EXCEPTION 'PURCHASE_ORDER_LINES_IMMUTABLE_AFTER_APPROVAL' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.accounting_entity_id <> OLD.accounting_entity_id
     OR NEW.purchase_order_id <> OLD.purchase_order_id
     OR NEW.id <> OLD.id THEN
    RAISE EXCEPTION 'PURCHASE_ORDER_LINE_IDENTITY_IMMUTABLE' USING ERRCODE = '23514';
  END IF;

  IF v_status = 'draft' THEN
    RETURN NEW;
  END IF;

  IF v_status IN ('approved', 'open', 'received')
     AND (to_jsonb(NEW) - ARRAY['qty_received_scaled', 'qty_invoiced_scaled', 'updated_at_utc'])
         IS NOT DISTINCT FROM
         (to_jsonb(OLD) - ARRAY['qty_received_scaled', 'qty_invoiced_scaled', 'updated_at_utc']) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'PURCHASE_ORDER_LINES_IMMUTABLE_AFTER_APPROVAL' USING ERRCODE = '23514';
END;
$m14_po_line$;

CREATE TRIGGER trg_purchase_order_lines_mutation_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.purchase_order_lines
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_purchase_order_line_mutation();

ALTER TABLE public.purchase_order_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_order_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public.purchase_order_lines
  FOR ALL
  USING (accounting_entity_id = public.fn_current_ae_id())
  WITH CHECK (accounting_entity_id = public.fn_current_ae_id());
REVOKE ALL ON TABLE public.purchase_order_lines FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.purchase_order_lines FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.purchase_order_lines TO mizan_app, mizan_internal;
GRANT EXECUTE ON FUNCTION public.fn_guard_purchase_order_line_mutation() TO mizan_app, mizan_internal;


-- =============================================================================
-- M13: Recurring document payload snapshots and idempotent run ledger
-- =============================================================================

ALTER TABLE public.recurring_templates
  ADD COLUMN document_payload JSONB NULL,
  ADD CONSTRAINT uq_recurring_templates_ae_id UNIQUE (accounting_entity_id, id),
  ADD CONSTRAINT chk_recurring_templates_invoice_only
    CHECK (document_kind IN ('sales_invoice', 'supplier_invoice')),
  ADD CONSTRAINT chk_recurring_templates_payload_object
    CHECK (document_payload IS NULL OR jsonb_typeof(document_payload) = 'object');

-- Legacy amount-only templates are disabled rather than generating incomplete invoices.
UPDATE public.recurring_templates
SET is_active = false
WHERE document_payload IS NULL;

CREATE TABLE public.recurring_template_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  template_id UUID NOT NULL,
  scheduled_date DATE NOT NULL,
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 128),
  status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'created', 'failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  generated_document_table TEXT NULL CHECK (generated_document_table IN ('sales_invoices', 'supplier_invoices')),
  generated_document_id UUID NULL,
  last_error_code TEXT NULL CHECK (last_error_code IS NULL OR length(last_error_code) <= 64),
  last_attempt_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  lease_until_utc TIMESTAMPTZ NULL,
  completed_at_utc TIMESTAMPTZ NULL,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, id),
  UNIQUE (accounting_entity_id, template_id, scheduled_date),
  UNIQUE (accounting_entity_id, idempotency_key),
  FOREIGN KEY (accounting_entity_id, template_id)
    REFERENCES public.recurring_templates (accounting_entity_id, id),
  CHECK (
    (status = 'created' AND generated_document_table IS NOT NULL AND generated_document_id IS NOT NULL AND completed_at_utc IS NOT NULL)
    OR status IN ('processing', 'failed')
  )
);

CREATE INDEX idx_recurring_template_runs_ae_status
  ON public.recurring_template_runs (accounting_entity_id, status, scheduled_date, created_at_utc);

ALTER TABLE public.recurring_template_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_template_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public.recurring_template_runs
  FOR ALL
  USING (accounting_entity_id = public.fn_current_ae_id())
  WITH CHECK (accounting_entity_id = public.fn_current_ae_id());
REVOKE ALL ON TABLE public.recurring_template_runs FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.recurring_template_runs FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.recurring_template_runs TO mizan_app, mizan_internal;


-- M13: Link installment schedules to real M28 receipts/payments and allocations.
ALTER TABLE public.installment_schedules
  ADD CONSTRAINT uq_installment_schedules_ae_id UNIQUE (accounting_entity_id, id);

CREATE TABLE public.installment_m28_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  schedule_id UUID NOT NULL,
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 128),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  m28_document_table TEXT NULL CHECK (m28_document_table IN ('cash_receipts', 'supplier_payments')),
  m28_document_id UUID NULL,
  status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'awaiting_approval', 'allocated', 'failed')),
  last_error_code TEXT NULL CHECK (last_error_code IS NULL OR length(last_error_code) <= 64),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  allocated_at_utc TIMESTAMPTZ NULL,
  UNIQUE (accounting_entity_id, id),
  UNIQUE (accounting_entity_id, schedule_id, idempotency_key),
  UNIQUE (accounting_entity_id, m28_document_table, m28_document_id),
  FOREIGN KEY (accounting_entity_id, schedule_id)
    REFERENCES public.installment_schedules (accounting_entity_id, id),
  CHECK (
    (status = 'processing' AND m28_document_table IS NULL AND m28_document_id IS NULL)
    OR
    (status IN ('awaiting_approval', 'allocated') AND m28_document_table IS NOT NULL AND m28_document_id IS NOT NULL)
    OR status = 'failed'
  )
);

CREATE INDEX idx_installment_m28_links_ae_schedule_status
  ON public.installment_m28_links (accounting_entity_id, schedule_id, status, created_at_utc);

CREATE INDEX idx_installment_m28_links_ae_document
  ON public.installment_m28_links (accounting_entity_id, m28_document_table, m28_document_id);

ALTER TABLE public.installment_m28_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.installment_m28_links FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public.installment_m28_links
  FOR ALL
  USING (accounting_entity_id = public.fn_current_ae_id())
  WITH CHECK (accounting_entity_id = public.fn_current_ae_id());
REVOKE ALL ON TABLE public.installment_m28_links FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.installment_m28_links FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.installment_m28_links TO mizan_app, mizan_internal;


-- =============================================================================
-- M14 Non-Stock Receipt/Acceptance & O2C/P2P Tax Snapshot Columns
-- =============================================================================

ALTER TABLE public.goods_receipt_lines
  ALTER COLUMN item_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS line_kind TEXT NOT NULL DEFAULT 'stock'
    CHECK (line_kind IN ('stock', 'service', 'expense', 'asset')),
  ADD COLUMN IF NOT EXISTS posting_account_id UUID NULL;

ALTER TABLE public.goods_receipt_lines
  ADD CONSTRAINT fk_goods_receipt_lines_ae_posting_account
  FOREIGN KEY (accounting_entity_id, posting_account_id)
  REFERENCES public.ledger_accounts (accounting_entity_id, id);

ALTER TABLE public.sales_invoice_lines
  ADD COLUMN IF NOT EXISTS tax_rate_id UUID NULL,
  ADD COLUMN IF NOT EXISTS tax_category_snapshot TEXT NULL
    CHECK (tax_category_snapshot IS NULL OR tax_category_snapshot IN ('standard', 'zero_rated', 'exempt', 'out_of_scope'));

ALTER TABLE public.sales_invoice_lines
  ADD CONSTRAINT fk_sales_invoice_lines_ae_tax_rate
  FOREIGN KEY (accounting_entity_id, tax_rate_id)
  REFERENCES public.tax_rates (accounting_entity_id, id);

ALTER TABLE public.supplier_invoice_lines
  ADD COLUMN IF NOT EXISTS tax_category_snapshot TEXT NULL
    CHECK (tax_category_snapshot IS NULL OR tax_category_snapshot IN ('standard', 'zero_rated', 'exempt', 'out_of_scope'));


-- =============================================================================
-- M56: Encrypted Backup Jobs & Non-Destructive Restore Verification (Forward-Only)
-- Note: public.backup_jobs was created with ENABLE + FORCE RLS in Migration 0008.
-- =============================================================================

ALTER TABLE public.backup_jobs
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT NULL,
  ADD COLUMN IF NOT EXISTS checksum_sha256 TEXT NULL
    CHECK (checksum_sha256 IS NULL OR char_length(checksum_sha256) = 64),
  ADD COLUMN IF NOT EXISTS encryption_alg TEXT NOT NULL DEFAULT 'aes-256-gcm'
    CHECK (encryption_alg = 'aes-256-gcm'),
  ADD COLUMN IF NOT EXISTS iv_b64 TEXT NULL,
  ADD COLUMN IF NOT EXISTS auth_tag_b64 TEXT NULL,
  ADD COLUMN IF NOT EXISTS ciphertext_b64 TEXT NULL,
  ADD COLUMN IF NOT EXISTS row_counts_json JSONB NULL,
  ADD COLUMN IF NOT EXISTS ledger_fingerprint_json JSONB NULL,
  ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (verification_status IN ('unverified', 'verified', 'failed')),
  ADD COLUMN IF NOT EXISTS verified_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS verified_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS verification_error_code TEXT NULL;

ALTER TABLE public.backup_jobs
  ADD CONSTRAINT uq_backup_jobs_ae_id UNIQUE (accounting_entity_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_backup_jobs_ae_idem
  ON public.backup_jobs (accounting_entity_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- =============================================================================
-- M09 / M28: include POS cash sales in the CASH subledger reconciliation
-- (0015 definition unchanged apart from pos_agg).
-- =============================================================================
CREATE OR REPLACE VIEW public.v_reconciliation_cash
WITH (security_invoker = true) AS
WITH scope AS (
  SELECT public.fn_current_ae_id() AS accounting_entity_id
  WHERE public.fn_current_ae_id() IS NOT NULL
),
base_cfg AS (
  SELECT COUNT(*)::INTEGER AS base_currency_count
  FROM public.currencies c
  JOIN scope s ON s.accounting_entity_id = c.accounting_entity_id
  WHERE c.is_base = true
),
cash_ctrl AS (
  SELECT pm.accounting_entity_id, pm.account_id
  FROM public.posting_maps pm
  JOIN scope s ON s.accounting_entity_id = pm.accounting_entity_id
  WHERE pm.mapping_key = 'cash_control' AND pm.is_active = true
),
treasury_ctrl AS (
  SELECT DISTINCT pm.accounting_entity_id, pm.account_id
  FROM public.posting_maps pm
  JOIN scope s ON s.accounting_entity_id = pm.accounting_entity_id
  WHERE pm.mapping_key IN ('cash_control', 'bank_control') AND pm.is_active = true
  UNION
  SELECT DISTINCT ca.accounting_entity_id, ca.ledger_account_id AS account_id
  FROM public.cash_accounts ca
  JOIN scope s ON s.accounting_entity_id = ca.accounting_entity_id
  UNION
  SELECT DISTINCT ba.accounting_entity_id, ba.ledger_account_id AS account_id
  FROM public.bank_accounts ba
  JOIN scope s ON s.accounting_entity_id = ba.accounting_entity_id
),
rec_agg AS (
  SELECT
    COALESCE(SUM(
      CASE
        WHEN cr.base_amount_minor IS NULL OR tc.minor_unit_scale IS NULL THEN 0::NUMERIC
        WHEN cr.reversal_of_id IS NOT NULL THEN -(cr.base_amount_minor::NUMERIC)
        ELSE cr.base_amount_minor::NUMERIC
      END
    ), 0::NUMERIC) AS total_num,
    COUNT(*) FILTER (WHERE cr.base_amount_minor IS NULL OR tc.minor_unit_scale IS NULL) AS missing_cnt
  FROM public.cash_receipts cr
  JOIN scope s ON s.accounting_entity_id = cr.accounting_entity_id
  LEFT JOIN public.currencies tc
    ON tc.accounting_entity_id = cr.accounting_entity_id
   AND tc.code = cr.currency_code
),
pay_agg AS (
  SELECT
    COALESCE(SUM(
      CASE
        WHEN py.base_amount_minor IS NULL OR tc.minor_unit_scale IS NULL THEN 0::NUMERIC
        WHEN py.reversal_of_id IS NOT NULL THEN -(py.base_amount_minor::NUMERIC)
        ELSE py.base_amount_minor::NUMERIC
      END
    ), 0::NUMERIC) AS total_num,
    COUNT(*) FILTER (WHERE py.base_amount_minor IS NULL OR tc.minor_unit_scale IS NULL) AS missing_cnt
  FROM public.payments py
  JOIN scope s ON s.accounting_entity_id = py.accounting_entity_id
  LEFT JOIN public.currencies tc
    ON tc.accounting_entity_id = py.accounting_entity_id
   AND tc.code = py.currency_code
  WHERE py.status = 'posted'
),
xfer_agg AS (
  SELECT COALESCE(SUM(
    CASE
      WHEN tt.reversal_of_id IS NOT NULL THEN (tt.from_base_amount_minor::NUMERIC - tt.to_base_amount_minor::NUMERIC)
      ELSE (tt.to_base_amount_minor::NUMERIC - tt.from_base_amount_minor::NUMERIC)
    END
  ), 0::NUMERIC) AS net_num
  FROM public.treasury_transfers tt
  JOIN scope s ON s.accounting_entity_id = tt.accounting_entity_id
  WHERE tt.status = 'posted'
),
bank_adj_agg AS (
  SELECT COALESCE(SUM(
    CASE
      WHEN ba.adjustment_type = 'interest_income' THEN ba.base_amount_minor::NUMERIC
      ELSE -(ba.base_amount_minor::NUMERIC)
    END
  ), 0::NUMERIC) AS net_num
  FROM public.bank_reconciliation_adjustments ba
  JOIN scope s ON s.accounting_entity_id = ba.accounting_entity_id
  WHERE ba.status = 'posted'
),
exp_direct_agg AS (
  SELECT COALESCE(SUM(
    CASE
      WHEN ex.reversal_of_id IS NOT NULL THEN ex.total_base_minor::NUMERIC
      ELSE -(ex.total_base_minor::NUMERIC)
    END
  ), 0::NUMERIC) AS net_num
  FROM public.expenses ex
  JOIN scope s ON s.accounting_entity_id = ex.accounting_entity_id
  WHERE ex.status = 'posted'
    AND ex.payment_source_type IN ('cash', 'bank')
),
exp_reimb_agg AS (
  SELECT COALESCE(SUM(
    CASE
      WHEN er.reversal_of_id IS NOT NULL THEN er.base_amount_minor::NUMERIC
      ELSE -(er.base_amount_minor::NUMERIC)
    END
  ), 0::NUMERIC) AS net_num
  FROM public.expense_reimbursements er
  JOIN scope s ON s.accounting_entity_id = er.accounting_entity_id
  WHERE er.status = 'posted'
),
asset_cash_agg AS (
  SELECT COALESCE(SUM(-(fa.acquisition_cost_base_minor::NUMERIC)), 0::NUMERIC) AS net_num
  FROM public.fixed_assets fa
  JOIN scope s ON s.accounting_entity_id = fa.accounting_entity_id
  WHERE fa.capitalization_je_id IS NOT NULL
    AND fa.capitalization_payment_source IN ('cash', 'bank')
),
disposal_cash_agg AS (
  SELECT COALESCE(SUM(fd.proceeds_base_minor::NUMERIC), 0::NUMERIC) AS net_num
  FROM public.fixed_asset_disposals fd
  JOIN scope s ON s.accounting_entity_id = fd.accounting_entity_id
  WHERE fd.status = 'posted'
    AND fd.proceeds_account_type IN ('cash', 'bank')
    AND fd.proceeds_base_minor > 0
),
fx_cash_agg AS (
  SELECT COALESCE(SUM(
    CASE
      WHEN fb.reversal_of_id IS NOT NULL THEN -(fl.unrealized_delta_base_minor::NUMERIC)
      ELSE fl.unrealized_delta_base_minor::NUMERIC
    END
  ), 0::NUMERIC) AS net_num
  FROM public.fx_revaluation_lines fl
  JOIN public.fx_revaluation_batches fb
    ON fb.accounting_entity_id = fl.accounting_entity_id
   AND fb.id = fl.batch_id
  JOIN treasury_ctrl tc
    ON tc.accounting_entity_id = fl.accounting_entity_id
   AND tc.account_id = fl.account_id
  WHERE fb.status = 'posted'
),
pos_agg AS (
  -- POS checkout posts Dr cash directly (base currency only) without a cash_receipts row.
  SELECT COALESCE(SUM(po.grand_total_minor::NUMERIC), 0::NUMERIC) AS net_num
  FROM public.pos_orders po
  JOIN scope s ON s.accounting_entity_id = po.accounting_entity_id
  WHERE po.status = 'completed'
    AND po.journal_entry_id IS NOT NULL
),
gl_agg AS (
  SELECT COALESCE(SUM(p.base_amount_minor::NUMERIC), 0::NUMERIC) AS gl_num
  FROM public.postings p
  JOIN treasury_ctrl c
    ON c.accounting_entity_id = p.accounting_entity_id
   AND c.account_id = p.account_id
),
calc AS (
  SELECT
    s.accounting_entity_id,
    (cc.account_id IS NOT NULL) AS control_account_mapped,
    bc.base_currency_count,
    (ra.missing_cnt + pa.missing_cnt) AS missing_fx_count,
    (
      ra.total_num
      - pa.total_num
      + xa.net_num
      + baa.net_num
      + eda.net_num
      + era.net_num
      + aca.net_num
      + dca.net_num
      + fca.net_num
      + poa.net_num
    ) AS subledger_num,
    g.gl_num AS gl_num
  FROM scope s
  CROSS JOIN base_cfg bc
  CROSS JOIN rec_agg ra
  CROSS JOIN pay_agg pa
  CROSS JOIN xfer_agg xa
  CROSS JOIN bank_adj_agg baa
  CROSS JOIN exp_direct_agg eda
  CROSS JOIN exp_reimb_agg era
  CROSS JOIN asset_cash_agg aca
  CROSS JOIN disposal_cash_agg dca
  CROSS JOIN fx_cash_agg fca
  CROSS JOIN pos_agg poa
  CROSS JOIN gl_agg g
  LEFT JOIN cash_ctrl cc ON cc.accounting_entity_id = s.accounting_entity_id
)
SELECT
  accounting_entity_id,
  'CASH'::TEXT AS subledger_code,
  control_account_mapped,
  public.fn_checked_numeric_to_bigint(subledger_num, 'CASH_SUBLEDGER') AS subledger_minor,
  public.fn_checked_numeric_to_bigint(gl_num, 'CASH_GL') AS gl_minor,
  public.fn_checked_numeric_to_bigint(subledger_num - gl_num, 'CASH_VARIANCE') AS variance_minor,
  (
    control_account_mapped
    AND base_currency_count = 1
    AND missing_fx_count = 0
    AND subledger_num = gl_num
  ) AS reconciled,
  CASE
    WHEN NOT control_account_mapped THEN 'CONTROL_ACCOUNT_UNMAPPED'::TEXT
    WHEN base_currency_count <> 1 THEN 'BASE_CURRENCY_MISSING_OR_AMBIGUOUS'::TEXT
    WHEN missing_fx_count > 0 THEN 'MISSING_HISTORICAL_FX_OR_CURRENCY_SCALE'::TEXT
    WHEN subledger_num <> gl_num THEN 'SUBLEDGER_GL_VARIANCE_MISMATCH'::TEXT
    ELSE NULL::TEXT
  END AS fail_closed_reason
FROM calc;
