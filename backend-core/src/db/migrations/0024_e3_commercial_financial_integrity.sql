-- Migration 0024: E3 Commercial Financial Integrity (Owner-Approved Scope)
-- Scope:
--   1. Composite (accounting_entity_id, id) parent keys + composite AE FKs on 0009 tables
--   2. Additive tax_rates classification (tax_category, calculation_mode)
--   3. Durable append-only pos_order_lines, sales_order_lines, sales_deliveries, sales_delivery_lines
--   4. Additive sales_invoices / sales_invoice_lines delivery links to prevent duplicate COGS/stock decrement
--   5. ENABLE + FORCE RLS, REVOKE TRUNCATE, least-privilege mizan_app/mizan_internal grants

-- =============================================================================
-- SECTION 1: Pre-check for Cross-AE Violations (Fail-Closed)
-- =============================================================================
DO $$
DECLARE
  v_bad BIGINT;
BEGIN
  SELECT COUNT(*) INTO v_bad
  FROM public.pos_sessions ps
  JOIN public.cash_accounts ca ON ca.id = ps.cash_account_id
  WHERE ca.accounting_entity_id <> ps.accounting_entity_id;
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'MIGRATION_0024_CROSS_AE_VIOLATION: pos_sessions.cash_account_id crosses AE boundary (% rows)', v_bad;
  END IF;

  SELECT COUNT(*) INTO v_bad
  FROM public.pos_orders po
  JOIN public.pos_sessions ps ON ps.id = po.pos_session_id
  WHERE ps.accounting_entity_id <> po.accounting_entity_id;
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'MIGRATION_0024_CROSS_AE_VIOLATION: pos_orders.pos_session_id crosses AE boundary (% rows)', v_bad;
  END IF;

  SELECT COUNT(*) INTO v_bad
  FROM public.sales_orders so
  JOIN public.quotations q ON q.id = so.quotation_id
  WHERE so.quotation_id IS NOT NULL AND q.accounting_entity_id <> so.accounting_entity_id;
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'MIGRATION_0024_CROSS_AE_VIOLATION: sales_orders.quotation_id crosses AE boundary (% rows)', v_bad;
  END IF;

  SELECT COUNT(*) INTO v_bad
  FROM public.price_tiers pt
  JOIN public.items i ON i.id = pt.item_id
  WHERE i.accounting_entity_id <> pt.accounting_entity_id;
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'MIGRATION_0024_CROSS_AE_VIOLATION: price_tiers.item_id crosses AE boundary (% rows)', v_bad;
  END IF;

  SELECT COUNT(*) INTO v_bad
  FROM public.crm_opportunities co
  JOIN public.crm_leads cl ON cl.id = co.lead_id
  WHERE co.lead_id IS NOT NULL AND cl.accounting_entity_id <> co.accounting_entity_id;
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'MIGRATION_0024_CROSS_AE_VIOLATION: crm_opportunities.lead_id crosses AE boundary (% rows)', v_bad;
  END IF;
END $$;

-- =============================================================================
-- SECTION 2: Composite Unique Parent Keys on Existing 0009 Tables
-- =============================================================================
DO $$
DECLARE
  v_tbl TEXT;
  v_con TEXT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'pos_sessions',
    'pos_orders',
    'quotations',
    'sales_orders',
    'crm_leads',
    'crm_opportunities',
    'price_tiers'
  ] LOOP
    v_con := 'uq_' || v_tbl || '_ae_id';
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public' AND t.relname = v_tbl AND c.conname = v_con
    ) AND NOT EXISTS (
      SELECT 1 FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public' AND t.relname = v_tbl AND c.contype = 'u'
        AND (
          SELECT array_agg(a.attname::text ORDER BY k.ord)
          FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
        ) = ARRAY['accounting_entity_id', 'id']
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I UNIQUE (accounting_entity_id, id)', v_tbl, v_con);
    END IF;
  END LOOP;
END $$;

-- =============================================================================
-- SECTION 3: Composite AE Foreign Keys on Existing 0009 Tables (Staged Validate)
-- =============================================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_pos_sessions_ae_cash_account') THEN
    ALTER TABLE public.pos_sessions ADD CONSTRAINT fk_pos_sessions_ae_cash_account
      FOREIGN KEY (accounting_entity_id, cash_account_id) REFERENCES public.cash_accounts (accounting_entity_id, id) NOT VALID;
    ALTER TABLE public.pos_sessions VALIDATE CONSTRAINT fk_pos_sessions_ae_cash_account;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_pos_sessions_ae_site') THEN
    ALTER TABLE public.pos_sessions ADD CONSTRAINT fk_pos_sessions_ae_site
      FOREIGN KEY (accounting_entity_id, site_id) REFERENCES public.sites (accounting_entity_id, id) NOT VALID;
    ALTER TABLE public.pos_sessions VALIDATE CONSTRAINT fk_pos_sessions_ae_site;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_pos_sessions_ae_currency') THEN
    ALTER TABLE public.pos_sessions ADD CONSTRAINT fk_pos_sessions_ae_currency
      FOREIGN KEY (accounting_entity_id, currency_code) REFERENCES public.currencies (accounting_entity_id, code) NOT VALID;
    ALTER TABLE public.pos_sessions VALIDATE CONSTRAINT fk_pos_sessions_ae_currency;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_pos_orders_ae_session') THEN
    ALTER TABLE public.pos_orders ADD CONSTRAINT fk_pos_orders_ae_session
      FOREIGN KEY (accounting_entity_id, pos_session_id) REFERENCES public.pos_sessions (accounting_entity_id, id) NOT VALID;
    ALTER TABLE public.pos_orders VALIDATE CONSTRAINT fk_pos_orders_ae_session;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_pos_orders_ae_party') THEN
    ALTER TABLE public.pos_orders ADD CONSTRAINT fk_pos_orders_ae_party
      FOREIGN KEY (accounting_entity_id, party_link_id) REFERENCES public.accounting_entity_party_links (accounting_entity_id, id) NOT VALID;
    ALTER TABLE public.pos_orders VALIDATE CONSTRAINT fk_pos_orders_ae_party;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_pos_orders_ae_currency') THEN
    ALTER TABLE public.pos_orders ADD CONSTRAINT fk_pos_orders_ae_currency
      FOREIGN KEY (accounting_entity_id, currency_code) REFERENCES public.currencies (accounting_entity_id, code) NOT VALID;
    ALTER TABLE public.pos_orders VALIDATE CONSTRAINT fk_pos_orders_ae_currency;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_pos_orders_ae_journal') THEN
    ALTER TABLE public.pos_orders ADD CONSTRAINT fk_pos_orders_ae_journal
      FOREIGN KEY (accounting_entity_id, journal_entry_id) REFERENCES public.journal_entries (accounting_entity_id, id) NOT VALID;
    ALTER TABLE public.pos_orders VALIDATE CONSTRAINT fk_pos_orders_ae_journal;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_quotations_ae_party') THEN
    ALTER TABLE public.quotations ADD CONSTRAINT fk_quotations_ae_party
      FOREIGN KEY (accounting_entity_id, party_link_id) REFERENCES public.accounting_entity_party_links (accounting_entity_id, id) NOT VALID;
    ALTER TABLE public.quotations VALIDATE CONSTRAINT fk_quotations_ae_party;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_quotations_ae_currency') THEN
    ALTER TABLE public.quotations ADD CONSTRAINT fk_quotations_ae_currency
      FOREIGN KEY (accounting_entity_id, currency_code) REFERENCES public.currencies (accounting_entity_id, code) NOT VALID;
    ALTER TABLE public.quotations VALIDATE CONSTRAINT fk_quotations_ae_currency;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_sales_orders_ae_quotation') THEN
    ALTER TABLE public.sales_orders ADD CONSTRAINT fk_sales_orders_ae_quotation
      FOREIGN KEY (accounting_entity_id, quotation_id) REFERENCES public.quotations (accounting_entity_id, id) NOT VALID;
    ALTER TABLE public.sales_orders VALIDATE CONSTRAINT fk_sales_orders_ae_quotation;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_sales_orders_ae_party') THEN
    ALTER TABLE public.sales_orders ADD CONSTRAINT fk_sales_orders_ae_party
      FOREIGN KEY (accounting_entity_id, party_link_id) REFERENCES public.accounting_entity_party_links (accounting_entity_id, id) NOT VALID;
    ALTER TABLE public.sales_orders VALIDATE CONSTRAINT fk_sales_orders_ae_party;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_sales_orders_ae_currency') THEN
    ALTER TABLE public.sales_orders ADD CONSTRAINT fk_sales_orders_ae_currency
      FOREIGN KEY (accounting_entity_id, currency_code) REFERENCES public.currencies (accounting_entity_id, code) NOT VALID;
    ALTER TABLE public.sales_orders VALIDATE CONSTRAINT fk_sales_orders_ae_currency;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_crm_opportunities_ae_lead') THEN
    ALTER TABLE public.crm_opportunities ADD CONSTRAINT fk_crm_opportunities_ae_lead
      FOREIGN KEY (accounting_entity_id, lead_id) REFERENCES public.crm_leads (accounting_entity_id, id) NOT VALID;
    ALTER TABLE public.crm_opportunities VALIDATE CONSTRAINT fk_crm_opportunities_ae_lead;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_crm_opportunities_ae_party') THEN
    ALTER TABLE public.crm_opportunities ADD CONSTRAINT fk_crm_opportunities_ae_party
      FOREIGN KEY (accounting_entity_id, party_link_id) REFERENCES public.accounting_entity_party_links (accounting_entity_id, id) NOT VALID;
    ALTER TABLE public.crm_opportunities VALIDATE CONSTRAINT fk_crm_opportunities_ae_party;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_crm_opportunities_ae_currency') THEN
    ALTER TABLE public.crm_opportunities ADD CONSTRAINT fk_crm_opportunities_ae_currency
      FOREIGN KEY (accounting_entity_id, currency_code) REFERENCES public.currencies (accounting_entity_id, code) NOT VALID;
    ALTER TABLE public.crm_opportunities VALIDATE CONSTRAINT fk_crm_opportunities_ae_currency;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_price_tiers_ae_item') THEN
    ALTER TABLE public.price_tiers ADD CONSTRAINT fk_price_tiers_ae_item
      FOREIGN KEY (accounting_entity_id, item_id) REFERENCES public.items (accounting_entity_id, id) NOT VALID;
    ALTER TABLE public.price_tiers VALIDATE CONSTRAINT fk_price_tiers_ae_item;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_price_tiers_ae_currency') THEN
    ALTER TABLE public.price_tiers ADD CONSTRAINT fk_price_tiers_ae_currency
      FOREIGN KEY (accounting_entity_id, currency_code) REFERENCES public.currencies (accounting_entity_id, code) NOT VALID;
    ALTER TABLE public.price_tiers VALIDATE CONSTRAINT fk_price_tiers_ae_currency;
  END IF;
END $$;

-- =============================================================================
-- SECTION 4: Additive Tax Rate Classification (Fail-Closed for New Lines)
-- =============================================================================
ALTER TABLE public.tax_rates
  ADD COLUMN IF NOT EXISTS tax_category TEXT NULL
    CHECK (tax_category IS NULL OR tax_category IN ('standard', 'zero_rated', 'exempt', 'out_of_scope')),
  ADD COLUMN IF NOT EXISTS calculation_mode TEXT NULL
    CHECK (calculation_mode IS NULL OR calculation_mode IN ('exclusive', 'inclusive'));

-- =============================================================================
-- SECTION 5: Durable POS Order Lines (Append-Only, Immutable Tax & Valuation)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.pos_order_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  pos_order_id UUID NOT NULL,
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
  tax_category_snapshot TEXT NOT NULL CHECK (tax_category_snapshot IN ('standard', 'zero_rated', 'exempt', 'out_of_scope')),
  tax_rate_bps_snapshot INTEGER NOT NULL CHECK (tax_rate_bps_snapshot BETWEEN 0 AND 100000),
  tax_calculation_mode_snapshot TEXT NOT NULL CHECK (tax_calculation_mode_snapshot IN ('exclusive', 'inclusive')),
  taxable_base_minor BIGINT NOT NULL CHECK (taxable_base_minor >= 0),
  tax_minor BIGINT NOT NULL CHECK (tax_minor >= 0),
  line_total_minor BIGINT NOT NULL CHECK (line_total_minor >= 0),
  valuation_method TEXT NOT NULL CHECK (valuation_method IN ('fifo', 'wavg')),
  unit_cost_minor BIGINT NOT NULL CHECK (unit_cost_minor >= 0),
  total_cost_minor BIGINT NOT NULL CHECK (total_cost_minor >= 0),
  created_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (taxable_base_minor + tax_minor = line_total_minor),
  CHECK (tax_rate_id IS NOT NULL OR (tax_category_snapshot IN ('exempt', 'zero_rated', 'out_of_scope') AND tax_rate_bps_snapshot = 0)),
  UNIQUE (accounting_entity_id, id),
  UNIQUE (accounting_entity_id, pos_order_id, line_no),
  FOREIGN KEY (accounting_entity_id, pos_order_id) REFERENCES public.pos_orders (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, item_id) REFERENCES public.items (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, warehouse_id) REFERENCES public.warehouses (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, uom_id) REFERENCES public.units_of_measure (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, currency_code) REFERENCES public.currencies (accounting_entity_id, code),
  FOREIGN KEY (accounting_entity_id, tax_rate_id) REFERENCES public.tax_rates (accounting_entity_id, id)
);

CREATE INDEX IF NOT EXISTS idx_pos_order_lines_ae_order
  ON public.pos_order_lines (accounting_entity_id, pos_order_id);
CREATE INDEX IF NOT EXISTS idx_pos_order_lines_ae_item_wh
  ON public.pos_order_lines (accounting_entity_id, item_id, warehouse_id);

DROP TRIGGER IF EXISTS trg_pos_order_lines_append_only ON public.pos_order_lines;
CREATE TRIGGER trg_pos_order_lines_append_only
BEFORE UPDATE OR DELETE ON public.pos_order_lines
FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_append_only();

-- =============================================================================
-- SECTION 6: Durable Sales Order Lines (Immutable Ordered Qty & Tax Snapshot)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.sales_order_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  sales_order_id UUID NOT NULL,
  line_no INTEGER NOT NULL CHECK (line_no >= 1),
  item_id UUID NOT NULL,
  warehouse_id UUID NOT NULL,
  uom_id UUID NOT NULL,
  qty_ordered_scaled BIGINT NOT NULL CHECK (qty_ordered_scaled > 0),
  unit_scale SMALLINT NOT NULL CHECK (unit_scale BETWEEN 0 AND 6),
  currency_code TEXT NOT NULL,
  unit_price_minor BIGINT NOT NULL CHECK (unit_price_minor >= 0),
  line_subtotal_minor BIGINT NOT NULL CHECK (line_subtotal_minor >= 0),
  tax_rate_id UUID NULL,
  tax_code_snapshot TEXT NOT NULL,
  tax_name_snapshot TEXT NOT NULL,
  tax_category_snapshot TEXT NOT NULL CHECK (tax_category_snapshot IN ('standard', 'zero_rated', 'exempt', 'out_of_scope')),
  tax_rate_bps_snapshot INTEGER NOT NULL CHECK (tax_rate_bps_snapshot BETWEEN 0 AND 100000),
  tax_calculation_mode_snapshot TEXT NOT NULL CHECK (tax_calculation_mode_snapshot IN ('exclusive', 'inclusive')),
  taxable_base_minor BIGINT NOT NULL CHECK (taxable_base_minor >= 0),
  tax_minor BIGINT NOT NULL CHECK (tax_minor >= 0),
  line_total_minor BIGINT NOT NULL CHECK (line_total_minor >= 0),
  created_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (taxable_base_minor + tax_minor = line_total_minor),
  CHECK (tax_rate_id IS NOT NULL OR (tax_category_snapshot IN ('exempt', 'zero_rated', 'out_of_scope') AND tax_rate_bps_snapshot = 0)),
  UNIQUE (accounting_entity_id, id),
  UNIQUE (accounting_entity_id, sales_order_id, line_no),
  FOREIGN KEY (accounting_entity_id, sales_order_id) REFERENCES public.sales_orders (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, item_id) REFERENCES public.items (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, warehouse_id) REFERENCES public.warehouses (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, uom_id) REFERENCES public.units_of_measure (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, currency_code) REFERENCES public.currencies (accounting_entity_id, code),
  FOREIGN KEY (accounting_entity_id, tax_rate_id) REFERENCES public.tax_rates (accounting_entity_id, id)
);

CREATE INDEX IF NOT EXISTS idx_sales_order_lines_ae_so
  ON public.sales_order_lines (accounting_entity_id, sales_order_id);

DROP TRIGGER IF EXISTS trg_sales_order_lines_append_only ON public.sales_order_lines;
CREATE TRIGGER trg_sales_order_lines_append_only
BEFORE UPDATE OR DELETE ON public.sales_order_lines
FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_append_only();

-- =============================================================================
-- SECTION 7: Durable M11 Sales Deliveries & Lines (Linked to GL + Stock)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.sales_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  sales_order_id UUID NOT NULL,
  document_number TEXT NOT NULL,
  movement_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted')),
  reversal_of_id UUID NULL,
  journal_entry_id UUID NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  reference_note TEXT NULL,
  created_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  created_by_name TEXT NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, id),
  UNIQUE (accounting_entity_id, document_number),
  UNIQUE (accounting_entity_id, idempotency_key),
  UNIQUE (accounting_entity_id, journal_entry_id),
  FOREIGN KEY (accounting_entity_id, sales_order_id) REFERENCES public.sales_orders (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, journal_entry_id) REFERENCES public.journal_entries (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, reversal_of_id) REFERENCES public.sales_deliveries (accounting_entity_id, id)
);

CREATE INDEX IF NOT EXISTS idx_sales_deliveries_ae_so
  ON public.sales_deliveries (accounting_entity_id, sales_order_id);

DROP TRIGGER IF EXISTS trg_sales_deliveries_append_only ON public.sales_deliveries;
CREATE TRIGGER trg_sales_deliveries_append_only
BEFORE UPDATE OR DELETE ON public.sales_deliveries
FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_append_only();

CREATE TABLE IF NOT EXISTS public.sales_delivery_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  sales_delivery_id UUID NOT NULL,
  sales_order_line_id UUID NOT NULL,
  item_id UUID NOT NULL,
  warehouse_id UUID NOT NULL,
  uom_id UUID NOT NULL,
  qty_delivered_scaled BIGINT NOT NULL CHECK (qty_delivered_scaled > 0),
  unit_scale SMALLINT NOT NULL CHECK (unit_scale BETWEEN 0 AND 6),
  valuation_method TEXT NOT NULL CHECK (valuation_method IN ('fifo', 'wavg')),
  unit_cost_minor BIGINT NOT NULL CHECK (unit_cost_minor >= 0),
  total_cost_minor BIGINT NOT NULL CHECK (total_cost_minor >= 0),
  stock_movement_id UUID NOT NULL,
  created_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, id),
  UNIQUE (accounting_entity_id, sales_delivery_id, sales_order_line_id),
  FOREIGN KEY (accounting_entity_id, sales_delivery_id) REFERENCES public.sales_deliveries (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, sales_order_line_id) REFERENCES public.sales_order_lines (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, item_id) REFERENCES public.items (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, warehouse_id) REFERENCES public.warehouses (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, uom_id) REFERENCES public.units_of_measure (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, stock_movement_id) REFERENCES public.stock_movements (accounting_entity_id, id)
);

CREATE INDEX IF NOT EXISTS idx_sales_delivery_lines_ae_sol
  ON public.sales_delivery_lines (accounting_entity_id, sales_order_line_id);
CREATE INDEX IF NOT EXISTS idx_sales_delivery_lines_ae_item_wh
  ON public.sales_delivery_lines (accounting_entity_id, item_id, warehouse_id);

DROP TRIGGER IF EXISTS trg_sales_delivery_lines_append_only ON public.sales_delivery_lines;
CREATE TRIGGER trg_sales_delivery_lines_append_only
BEFORE UPDATE OR DELETE ON public.sales_delivery_lines
FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_append_only();

-- =============================================================================
-- SECTION 8: Additive Delivery Links on Sales Invoices (No Duplicate COGS)
-- =============================================================================
ALTER TABLE public.sales_invoices
  ADD COLUMN IF NOT EXISTS sales_order_id UUID NULL,
  ADD COLUMN IF NOT EXISTS sales_delivery_id UUID NULL;

ALTER TABLE public.sales_invoice_lines
  ADD COLUMN IF NOT EXISTS sales_delivery_line_id UUID NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_sales_invoices_ae_so') THEN
    ALTER TABLE public.sales_invoices ADD CONSTRAINT fk_sales_invoices_ae_so
      FOREIGN KEY (accounting_entity_id, sales_order_id) REFERENCES public.sales_orders (accounting_entity_id, id) NOT VALID;
    ALTER TABLE public.sales_invoices VALIDATE CONSTRAINT fk_sales_invoices_ae_so;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_sales_invoices_ae_delivery') THEN
    ALTER TABLE public.sales_invoices ADD CONSTRAINT fk_sales_invoices_ae_delivery
      FOREIGN KEY (accounting_entity_id, sales_delivery_id) REFERENCES public.sales_deliveries (accounting_entity_id, id) NOT VALID;
    ALTER TABLE public.sales_invoices VALIDATE CONSTRAINT fk_sales_invoices_ae_delivery;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_sales_invoice_lines_ae_delivery_line') THEN
    ALTER TABLE public.sales_invoice_lines ADD CONSTRAINT fk_sales_invoice_lines_ae_delivery_line
      FOREIGN KEY (accounting_entity_id, sales_delivery_line_id) REFERENCES public.sales_delivery_lines (accounting_entity_id, id) NOT VALID;
    ALTER TABLE public.sales_invoice_lines VALIDATE CONSTRAINT fk_sales_invoice_lines_ae_delivery_line;
  END IF;
END $$;

-- =============================================================================
-- SECTION 9: ENABLE + FORCE RLS, Policies & Least-Privilege Grants
-- =============================================================================
DO $$
DECLARE
  v_tbl TEXT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'pos_order_lines',
    'sales_order_lines',
    'sales_deliveries',
    'sales_delivery_lines'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON public.%I', v_tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON public.%I FOR ALL USING (accounting_entity_id = public.fn_current_ae_id()) WITH CHECK (accounting_entity_id = public.fn_current_ae_id())',
      v_tbl
    );
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', v_tbl);
    EXECUTE format('REVOKE TRUNCATE ON TABLE public.%I FROM PUBLIC, mizan_app, mizan_internal', v_tbl);
    EXECUTE format('GRANT SELECT, INSERT ON TABLE public.%I TO mizan_app, mizan_internal', v_tbl);
  END LOOP;
END $$;
