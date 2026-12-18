-- =============================================================================
-- MIZAN ERP — Forward-Only Migration 0020:
--   Wave 2B-1.1 Contract Alignment (item_batches, notification_preferences, notifications)
--
-- Strictly Additive & Idempotent over 0001..0019 (0001..0019 remain 100% immutable).
-- ZERO floating-point SQL types (BIGINT / SMALLINT / INTEGER[] / NUMERIC / JSONB / TEXT / DATE / TIMESTAMPTZ only).
-- Preserves ENABLE + FORCE ROW LEVEL SECURITY across all 121 protected tables.
-- =============================================================================

-- =============================================================================
-- 1. public.item_batches: production_date, supplier_party_id, source_document_*,
--    date invariant CHECK, and uppercase canonical batch statuses
-- =============================================================================
ALTER TABLE public.item_batches
  ADD COLUMN IF NOT EXISTS production_date DATE NULL,
  ADD COLUMN IF NOT EXISTS supplier_party_id UUID NULL,
  ADD COLUMN IF NOT EXISTS source_document_type TEXT NULL,
  ADD COLUMN IF NOT EXISTS source_document_id UUID NULL;

-- Drop legacy 0019 status CHECK constraints on public.item_batches BEFORE normalizing rows
DO $$
DECLARE
  v_conname TEXT;
BEGIN
  FOR v_conname IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.item_batches'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%status%'
      AND conname <> 'chk_item_batches_status_v2'
  LOOP
    EXECUTE format('ALTER TABLE public.item_batches DROP CONSTRAINT %I', v_conname);
  END LOOP;
END $$;

-- Normalize any pre-0020 lowercase/'exhausted' batch status rows safely without deleting data
UPDATE public.item_batches
SET status = CASE lower(status)
  WHEN 'active' THEN 'ACTIVE'
  WHEN 'expired' THEN 'EXPIRED'
  WHEN 'exhausted' THEN 'DEPLETED'
  WHEN 'depleted' THEN 'DEPLETED'
  WHEN 'quarantined' THEN 'QUARANTINED'
  ELSE upper(status)
END
WHERE status NOT IN ('ACTIVE', 'EXPIRED', 'DEPLETED', 'QUARANTINED');

ALTER TABLE public.item_batches
  ALTER COLUMN status SET DEFAULT 'ACTIVE';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.item_batches'::regclass
      AND conname = 'chk_item_batches_status_v2'
  ) THEN
    ALTER TABLE public.item_batches
      ADD CONSTRAINT chk_item_batches_status_v2
      CHECK (status IN ('ACTIVE', 'EXPIRED', 'DEPLETED', 'QUARANTINED'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.item_batches'::regclass
      AND conname = 'chk_item_batches_prod_expiry_dates'
  ) THEN
    ALTER TABLE public.item_batches
      ADD CONSTRAINT chk_item_batches_prod_expiry_dates
      CHECK (production_date IS NULL OR expiry_date IS NULL OR expiry_date >= production_date);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.item_batches'::regclass
      AND conname = 'chk_item_batches_source_doc_type'
  ) THEN
    ALTER TABLE public.item_batches
      ADD CONSTRAINT chk_item_batches_source_doc_type
      CHECK (source_document_type IS NULL OR char_length(trim(source_document_type)) BETWEEN 1 AND 64);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.item_batches'::regclass
      AND conname = 'fk_item_batches_ae_supplier_party'
  ) THEN
    ALTER TABLE public.item_batches
      ADD CONSTRAINT fk_item_batches_ae_supplier_party
      FOREIGN KEY (accounting_entity_id, supplier_party_id)
      REFERENCES public.accounting_entity_party_links (accounting_entity_id, id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_item_batches_ae_expiry_asc
  ON public.item_batches (accounting_entity_id, expiry_date ASC);

-- =============================================================================
-- 2. public.notification_preferences: per-user & per-entity support,
--    expiry_lead_days, 12 canonical categories, 4 channels, and SECURITY_ALERT in_app lock
-- =============================================================================
ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS accounting_entity_id UUID NULL REFERENCES public.accounting_entities(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS expiry_lead_days INTEGER[] NOT NULL DEFAULT ARRAY[30, 15, 7, 1];

-- Backfill expiry_lead_days from legacy lead_days_json for any pre-0020 rows
UPDATE public.notification_preferences
SET expiry_lead_days = COALESCE(
  (
    SELECT array_agg((elem)::int)
    FROM jsonb_array_elements_text(lead_days_json) AS elem
  ),
  ARRAY[30, 15, 7, 1]
)
WHERE jsonb_typeof(lead_days_json) = 'array'
  AND jsonb_array_length(lead_days_json) > 0;

-- Migrate existing categories_json and channels_json to the 12 canonical categories & 4 channels
UPDATE public.notification_preferences
SET
  categories_json = jsonb_build_object(
    'BATCH_EXPIRING', COALESCE((categories_json->>'BATCH_EXPIRING')::boolean, (categories_json->>'EXPIRY_SOON')::boolean, true),
    'BATCH_EXPIRED', COALESCE((categories_json->>'BATCH_EXPIRED')::boolean, (categories_json->>'EXPIRED_STOCK')::boolean, true),
    'STOCK_LOW', COALESCE((categories_json->>'STOCK_LOW')::boolean, (categories_json->>'LOW_STOCK')::boolean, true),
    'INSTALLMENT_DUE', COALESCE((categories_json->>'INSTALLMENT_DUE')::boolean, true),
    'AR_INVOICE_OVERDUE', COALESCE((categories_json->>'AR_INVOICE_OVERDUE')::boolean, true),
    'AP_BILL_DUE', COALESCE((categories_json->>'AP_BILL_DUE')::boolean, true),
    'APPROVAL_PENDING', COALESCE((categories_json->>'APPROVAL_PENDING')::boolean, true),
    'TEAM_INVITATION', COALESCE((categories_json->>'TEAM_INVITATION')::boolean, (categories_json->>'INVITATION')::boolean, true),
    'TEAM_ROLE_CHANGED', COALESCE((categories_json->>'TEAM_ROLE_CHANGED')::boolean, true),
    'FISCAL_PERIOD_CLOSING', COALESCE((categories_json->>'FISCAL_PERIOD_CLOSING')::boolean, (categories_json->>'PERIOD_CLOSE')::boolean, true),
    'SECURITY_ALERT', true,
    'SYSTEM_BACKUP', COALESCE((categories_json->>'SYSTEM_BACKUP')::boolean, (categories_json->>'SYSTEM')::boolean, true)
  ),
  channels_json = jsonb_build_object(
    'in_app', true,
    'email', COALESCE((channels_json->>'email')::boolean, false),
    'sms', COALESCE((channels_json->>'sms')::boolean, false),
    'browser_push', COALESCE((channels_json->>'browser_push')::boolean, (channels_json->>'push')::boolean, false)
  );

ALTER TABLE public.notification_preferences
  ALTER COLUMN categories_json SET DEFAULT '{"BATCH_EXPIRING":true,"BATCH_EXPIRED":true,"STOCK_LOW":true,"INSTALLMENT_DUE":true,"AR_INVOICE_OVERDUE":true,"AP_BILL_DUE":true,"APPROVAL_PENDING":true,"TEAM_INVITATION":true,"TEAM_ROLE_CHANGED":true,"FISCAL_PERIOD_CLOSING":true,"SECURITY_ALERT":true,"SYSTEM_BACKUP":true}'::jsonb,
  ALTER COLUMN channels_json SET DEFAULT '{"in_app":true,"email":false,"sms":false,"browser_push":false}'::jsonb;

-- Drop single-column UNIQUE (principal_id) and replace with partial unique indexes
DO $$
DECLARE
  v_conname TEXT;
BEGIN
  FOR v_conname IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'public.notification_preferences'::regclass
      AND c.contype = 'u'
    GROUP BY c.conname
    HAVING array_agg(a.attname::text ORDER BY a.attname::text) = ARRAY['principal_id']
  LOOP
    EXECUTE format('ALTER TABLE public.notification_preferences DROP CONSTRAINT %I', v_conname);
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_notification_prefs_principal_global
  ON public.notification_preferences (principal_id)
  WHERE accounting_entity_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_notification_prefs_principal_entity
  ON public.notification_preferences (principal_id, accounting_entity_id)
  WHERE accounting_entity_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.notification_preferences'::regclass
      AND conname = 'chk_notification_prefs_expiry_lead_days'
  ) THEN
    ALTER TABLE public.notification_preferences
      ADD CONSTRAINT chk_notification_prefs_expiry_lead_days
      CHECK (cardinality(expiry_lead_days) BETWEEN 1 AND 12);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.notification_preferences'::regclass
      AND conname = 'chk_notification_prefs_security_alert_in_app_locked'
  ) THEN
    ALTER TABLE public.notification_preferences
      ADD CONSTRAINT chk_notification_prefs_security_alert_in_app_locked
      CHECK (
        (categories_json->>'SECURITY_ALERT') = 'true'
        AND (channels_json->>'in_app') = 'true'
      );
  END IF;
END $$;

-- =============================================================================
-- 3. public.notifications: align category CHECK constraint with 12 canonical categories
-- =============================================================================
DO $$
DECLARE
  v_conname TEXT;
BEGIN
  FOR v_conname IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.notifications'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%category%'
      AND conname <> 'chk_notifications_category_v2'
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', v_conname);
  END LOOP;
END $$;

UPDATE public.notifications
SET category = CASE category
  WHEN 'EXPIRY_SOON' THEN 'BATCH_EXPIRING'
  WHEN 'EXPIRED_STOCK' THEN 'BATCH_EXPIRED'
  WHEN 'LOW_STOCK' THEN 'STOCK_LOW'
  WHEN 'INVITATION' THEN 'TEAM_INVITATION'
  WHEN 'PERIOD_CLOSE' THEN 'FISCAL_PERIOD_CLOSING'
  WHEN 'SYSTEM' THEN 'SYSTEM_BACKUP'
  WHEN 'RECONCILIATION_ALERT' THEN 'SYSTEM_BACKUP'
  ELSE category
END
WHERE category IN ('EXPIRY_SOON','EXPIRED_STOCK','LOW_STOCK','INVITATION','PERIOD_CLOSE','RECONCILIATION_ALERT','SYSTEM');

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.notifications'::regclass
      AND conname = 'chk_notifications_category_v2'
  ) THEN
    ALTER TABLE public.notifications
      ADD CONSTRAINT chk_notifications_category_v2
      CHECK (category IN (
        'BATCH_EXPIRING',
        'BATCH_EXPIRED',
        'STOCK_LOW',
        'INSTALLMENT_DUE',
        'AR_INVOICE_OVERDUE',
        'AP_BILL_DUE',
        'APPROVAL_PENDING',
        'TEAM_INVITATION',
        'TEAM_ROLE_CHANGED',
        'FISCAL_PERIOD_CLOSING',
        'SECURITY_ALERT',
        'SYSTEM_BACKUP'
      ));
  END IF;
END $$;

-- =============================================================================
-- 4. Re-assert ENABLE + FORCE RLS and strict mizan_app / PUBLIC privilege hygiene
-- =============================================================================
ALTER TABLE public.item_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_batches FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.item_batches FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.item_batches FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.item_batches TO mizan_app, mizan_internal;

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.notification_preferences FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.notification_preferences FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.notification_preferences TO mizan_app, mizan_internal;

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.notifications FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.notifications FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notifications TO mizan_app, mizan_internal;
