-- =============================================================================
-- MIZAN ERP — Forward-Only Migration 0022:
--   Wave E1: Universal Foundation (Registry, Configuration Studio, Quotas,
--            Custom Fields, Rule Engine, Compliance Packs, Device Trust)
--
-- Strictly Additive & Idempotent over 0001..0021 (0001..0021 remain 100% immutable).
-- ZERO floating-point SQL types (BIGINT / SMALLINT / INTEGER / TEXT / UUID / DATE / TIMESTAMPTZ / JSONB only).
-- ENABLE + FORCE ROW LEVEL SECURITY on ALL 12 new tables (122 -> 134 tables).
-- =============================================================================

-- =============================================================================
-- 1. Universal Modules Canonical Registry (Table 123) & Entitlements (Table 124)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.universal_modules_registry (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  functional_module_id INTEGER NOT NULL UNIQUE CHECK (functional_module_id BETWEEN 1 AND 60),
  module_code TEXT NOT NULL UNIQUE CHECK (module_code ~ '^M(0[1-9]|[1-5][0-9]|60)$'),
  name_en TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  execution_wave TEXT NOT NULL CHECK (execution_wave IN ('E1', 'E2', 'E3', 'E4', 'E5')),
  release_target TEXT NOT NULL DEFAULT 'V1.0 Universal',
  canonical_path TEXT NOT NULL,
  required_read_permission TEXT NOT NULL,
  dependencies JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_implemented BOOLEAN NOT NULL DEFAULT false,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.universal_modules_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.universal_modules_registry FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'universal_modules_registry' AND policyname = 'p_rls_universal_modules_registry_select'
  ) THEN
    CREATE POLICY p_rls_universal_modules_registry_select
      ON public.universal_modules_registry FOR SELECT
      USING (true);
  END IF;
END $$;

REVOKE ALL ON TABLE public.universal_modules_registry FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.universal_modules_registry FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT ON TABLE public.universal_modules_registry TO mizan_app, mizan_internal;


CREATE TABLE IF NOT EXISTS public.entity_module_entitlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  module_code TEXT NOT NULL REFERENCES public.universal_modules_registry(module_code),
  status TEXT NOT NULL DEFAULT 'ENABLED' CHECK (status IN ('ENABLED', 'DISABLED', 'SUSPENDED')),
  effective_from_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  effective_until_utc TIMESTAMPTZ NULL,
  configured_by_principal_id UUID NOT NULL REFERENCES public.principals(id),
  notes TEXT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, module_code),
  CHECK (effective_until_utc IS NULL OR effective_until_utc > effective_from_utc)
);

ALTER TABLE public.entity_module_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_module_entitlements FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'entity_module_entitlements' AND policyname = 'p_rls_entity_module_entitlements'
  ) THEN
    CREATE POLICY p_rls_entity_module_entitlements
      ON public.entity_module_entitlements
      USING (accounting_entity_id = public.fn_current_ae_id())
      WITH CHECK (accounting_entity_id = public.fn_current_ae_id());
  END IF;
END $$;

REVOKE ALL ON TABLE public.entity_module_entitlements FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.entity_module_entitlements FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_module_entitlements TO mizan_app, mizan_internal;


-- =============================================================================
-- 2. Global Configuration Studio (Table 125)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.configuration_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_type TEXT NOT NULL CHECK (scope_type IN ('PLATFORM', 'WORKSPACE', 'ACCOUNTING_ENTITY', 'SITE')),
  workspace_id UUID NULL REFERENCES public.workspaces(id),
  accounting_entity_id UUID NULL REFERENCES public.accounting_entities(id),
  site_id UUID NULL REFERENCES public.sites(id),
  config_namespace TEXT NOT NULL CHECK (config_namespace ~ '^[a-z0-9_]{2,64}$'),
  config_key TEXT NOT NULL CHECK (config_key ~ '^[a-z0-9_\.]{2,128}$'),
  config_value JSONB NOT NULL,
  value_type TEXT NOT NULL CHECK (value_type IN ('string', 'integer', 'bigint', 'boolean', 'json', 'currency_code')),
  is_secret BOOLEAN NOT NULL DEFAULT false,
  effective_from_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by_principal_id UUID NULL REFERENCES public.principals(id),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_config_scope_integrity CHECK (
    (scope_type = 'PLATFORM' AND workspace_id IS NULL AND accounting_entity_id IS NULL AND site_id IS NULL) OR
    (scope_type = 'WORKSPACE' AND workspace_id IS NOT NULL AND accounting_entity_id IS NULL AND site_id IS NULL) OR
    (scope_type = 'ACCOUNTING_ENTITY' AND accounting_entity_id IS NOT NULL AND site_id IS NULL) OR
    (scope_type = 'SITE' AND accounting_entity_id IS NOT NULL AND site_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_configuration_entries_platform
  ON public.configuration_entries (config_namespace, config_key)
  WHERE scope_type = 'PLATFORM';

CREATE UNIQUE INDEX IF NOT EXISTS uq_configuration_entries_workspace
  ON public.configuration_entries (workspace_id, config_namespace, config_key)
  WHERE scope_type = 'WORKSPACE';

CREATE UNIQUE INDEX IF NOT EXISTS uq_configuration_entries_entity
  ON public.configuration_entries (accounting_entity_id, config_namespace, config_key)
  WHERE scope_type = 'ACCOUNTING_ENTITY';

CREATE UNIQUE INDEX IF NOT EXISTS uq_configuration_entries_site
  ON public.configuration_entries (site_id, config_namespace, config_key)
  WHERE scope_type = 'SITE';

ALTER TABLE public.configuration_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuration_entries FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'configuration_entries' AND policyname = 'p_rls_configuration_entries_select'
  ) THEN
    CREATE POLICY p_rls_configuration_entries_select
      ON public.configuration_entries FOR SELECT
      USING (
        scope_type = 'PLATFORM'
        OR (scope_type = 'WORKSPACE' AND workspace_id = public.fn_current_workspace_id())
        OR (scope_type IN ('ACCOUNTING_ENTITY', 'SITE') AND accounting_entity_id = public.fn_current_ae_id())
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'configuration_entries' AND policyname = 'p_rls_configuration_entries_insert'
  ) THEN
    CREATE POLICY p_rls_configuration_entries_insert
      ON public.configuration_entries FOR INSERT
      WITH CHECK (
        scope_type != 'PLATFORM'
        AND (
          (scope_type = 'WORKSPACE' AND workspace_id = public.fn_current_workspace_id())
          OR (scope_type IN ('ACCOUNTING_ENTITY', 'SITE') AND accounting_entity_id = public.fn_current_ae_id())
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'configuration_entries' AND policyname = 'p_rls_configuration_entries_update'
  ) THEN
    CREATE POLICY p_rls_configuration_entries_update
      ON public.configuration_entries FOR UPDATE
      USING (
        scope_type != 'PLATFORM'
        AND (
          (scope_type = 'WORKSPACE' AND workspace_id = public.fn_current_workspace_id())
          OR (scope_type IN ('ACCOUNTING_ENTITY', 'SITE') AND accounting_entity_id = public.fn_current_ae_id())
        )
      )
      WITH CHECK (
        scope_type != 'PLATFORM'
        AND (
          (scope_type = 'WORKSPACE' AND workspace_id = public.fn_current_workspace_id())
          OR (scope_type IN ('ACCOUNTING_ENTITY', 'SITE') AND accounting_entity_id = public.fn_current_ae_id())
        )
      );
  END IF;
END $$;

REVOKE ALL ON TABLE public.configuration_entries FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.configuration_entries FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.configuration_entries TO mizan_app, mizan_internal;


-- =============================================================================
-- 3. Atomic Quota Usage Ledger (Table 126) & Quota Reservations (Table 127)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.quota_usage_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  resource_type TEXT NOT NULL CHECK (resource_type IN ('JOURNAL_ENTRY', 'STORAGE_BYTES', 'USER_SEAT', 'SITE_SEAT', 'API_CALL')),
  delta_amount BIGINT NOT NULL,
  balance_after BIGINT NOT NULL CHECK (balance_after >= 0),
  operation_type TEXT NOT NULL CHECK (operation_type IN ('CONSUME', 'RELEASE', 'RESET', 'MANUAL_ADJUSTMENT')),
  idempotency_key TEXT NOT NULL,
  actor_principal_id UUID NOT NULL REFERENCES public.principals(id),
  reference_document_type TEXT NULL,
  reference_document_id UUID NULL,
  recorded_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_quota_usage_ledger_ae_res
  ON public.quota_usage_ledger (accounting_entity_id, resource_type, recorded_at_utc DESC);

ALTER TABLE public.quota_usage_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quota_usage_ledger FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'quota_usage_ledger' AND policyname = 'p_rls_quota_usage_ledger'
  ) THEN
    CREATE POLICY p_rls_quota_usage_ledger
      ON public.quota_usage_ledger
      USING (accounting_entity_id = public.fn_current_ae_id())
      WITH CHECK (accounting_entity_id = public.fn_current_ae_id());
  END IF;
END $$;

REVOKE ALL ON TABLE public.quota_usage_ledger FROM PUBLIC;
REVOKE DELETE, TRUNCATE ON TABLE public.quota_usage_ledger FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT ON TABLE public.quota_usage_ledger TO mizan_app, mizan_internal;


CREATE TABLE IF NOT EXISTS public.quota_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  resource_type TEXT NOT NULL CHECK (resource_type IN ('JOURNAL_ENTRY', 'STORAGE_BYTES', 'USER_SEAT', 'SITE_SEAT', 'API_CALL')),
  reserved_amount BIGINT NOT NULL CHECK (reserved_amount > 0),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CONSUMED', 'RELEASED', 'EXPIRED')),
  idempotency_key TEXT NOT NULL,
  actor_principal_id UUID NOT NULL REFERENCES public.principals(id),
  expires_at_utc TIMESTAMPTZ NOT NULL,
  consumed_at_utc TIMESTAMPTZ NULL,
  released_at_utc TIMESTAMPTZ NULL,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_quota_reservations_ae_status_exp
  ON public.quota_reservations (accounting_entity_id, status, expires_at_utc);

ALTER TABLE public.quota_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quota_reservations FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'quota_reservations' AND policyname = 'p_rls_quota_reservations'
  ) THEN
    CREATE POLICY p_rls_quota_reservations
      ON public.quota_reservations
      USING (accounting_entity_id = public.fn_current_ae_id())
      WITH CHECK (accounting_entity_id = public.fn_current_ae_id());
  END IF;
END $$;

REVOKE ALL ON TABLE public.quota_reservations FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.quota_reservations FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.quota_reservations TO mizan_app, mizan_internal;


-- =============================================================================
-- 4. Custom Fields Engine (Table 128 & Table 129)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.custom_field_definitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  target_entity_type TEXT NOT NULL CHECK (target_entity_type IN ('CUSTOMER', 'SUPPLIER', 'ITEM', 'SALES_INVOICE', 'SUPPLIER_INVOICE', 'STOCK_MOVEMENT')),
  field_key TEXT NOT NULL CHECK (field_key ~ '^[a-z0-9_]{2,64}$'),
  field_label_en TEXT NOT NULL,
  field_label_ar TEXT NOT NULL,
  data_type TEXT NOT NULL CHECK (data_type IN ('text', 'integer', 'bigint', 'boolean', 'date', 'timestamp', 'enum')),
  enum_options JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_required BOOLEAN NOT NULL DEFAULT false,
  pii_classification TEXT NOT NULL DEFAULT 'NONE' CHECK (pii_classification IN ('NONE', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED_PII')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by_principal_id UUID NOT NULL REFERENCES public.principals(id),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, target_entity_type, field_key)
);

ALTER TABLE public.custom_field_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_field_definitions FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'custom_field_definitions' AND policyname = 'p_rls_custom_field_definitions'
  ) THEN
    CREATE POLICY p_rls_custom_field_definitions
      ON public.custom_field_definitions
      USING (accounting_entity_id = public.fn_current_ae_id())
      WITH CHECK (accounting_entity_id = public.fn_current_ae_id());
  END IF;
END $$;

REVOKE ALL ON TABLE public.custom_field_definitions FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.custom_field_definitions FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.custom_field_definitions TO mizan_app, mizan_internal;


CREATE TABLE IF NOT EXISTS public.custom_field_values (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  field_definition_id UUID NOT NULL REFERENCES public.custom_field_definitions(id),
  target_entity_id UUID NOT NULL,
  text_value TEXT NULL,
  integer_value INTEGER NULL,
  bigint_value BIGINT NULL,
  boolean_value BOOLEAN NULL,
  date_value DATE NULL,
  timestamp_value TIMESTAMPTZ NULL,
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, field_definition_id, target_entity_id)
);

CREATE INDEX IF NOT EXISTS idx_custom_field_values_target
  ON public.custom_field_values (accounting_entity_id, target_entity_id);

ALTER TABLE public.custom_field_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_field_values FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'custom_field_values' AND policyname = 'p_rls_custom_field_values'
  ) THEN
    CREATE POLICY p_rls_custom_field_values
      ON public.custom_field_values
      USING (accounting_entity_id = public.fn_current_ae_id())
      WITH CHECK (accounting_entity_id = public.fn_current_ae_id());
  END IF;
END $$;

REVOKE ALL ON TABLE public.custom_field_values FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.custom_field_values FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.custom_field_values TO mizan_app, mizan_internal;


-- =============================================================================
-- 5. Safe Declarative Rule Engine (Table 130)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.declarative_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  rule_code TEXT NOT NULL CHECK (rule_code ~ '^[A-Z0-9_]{3,64}$'),
  rule_name_en TEXT NOT NULL,
  rule_name_ar TEXT NOT NULL,
  target_event TEXT NOT NULL CHECK (target_event IN ('ON_INVOICE_SUBMIT', 'ON_PAYMENT_SUBMIT', 'ON_STOCK_MOVEMENT', 'ON_APPROVAL_REQUEST')),
  ast_expression JSONB NOT NULL,
  action_type TEXT NOT NULL CHECK (action_type IN ('VALIDATE', 'ROUTE_APPROVAL', 'SET_FIELD_VISIBILITY', 'ALERT')),
  action_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by_principal_id UUID NOT NULL REFERENCES public.principals(id),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, rule_code)
);

ALTER TABLE public.declarative_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.declarative_rules FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'declarative_rules' AND policyname = 'p_rls_declarative_rules'
  ) THEN
    CREATE POLICY p_rls_declarative_rules
      ON public.declarative_rules
      USING (accounting_entity_id = public.fn_current_ae_id())
      WITH CHECK (accounting_entity_id = public.fn_current_ae_id());
  END IF;
END $$;

REVOKE ALL ON TABLE public.declarative_rules FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.declarative_rules FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.declarative_rules TO mizan_app, mizan_internal;


-- =============================================================================
-- 6. Optional Compliance Packs Registry (Table 131 & Table 132)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.compliance_packs_registry (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pack_code TEXT NOT NULL UNIQUE CHECK (pack_code ~ '^[A-Z0-9_]{3,64}$'),
  name_en TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  country_code TEXT NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
  version TEXT NOT NULL,
  config_schema JSONB NOT NULL DEFAULT '{}'::jsonb,
  default_enabled BOOLEAN NOT NULL DEFAULT false,
  documentation_url TEXT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.compliance_packs_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compliance_packs_registry FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'compliance_packs_registry' AND policyname = 'p_rls_compliance_packs_registry_select'
  ) THEN
    CREATE POLICY p_rls_compliance_packs_registry_select
      ON public.compliance_packs_registry FOR SELECT
      USING (true);
  END IF;
END $$;

REVOKE ALL ON TABLE public.compliance_packs_registry FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.compliance_packs_registry FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT ON TABLE public.compliance_packs_registry TO mizan_app, mizan_internal;


CREATE TABLE IF NOT EXISTS public.entity_compliance_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  pack_code TEXT NOT NULL REFERENCES public.compliance_packs_registry(pack_code),
  status TEXT NOT NULL DEFAULT 'INACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE', 'SUSPENDED')),
  configuration_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  activated_at_utc TIMESTAMPTZ NULL,
  configured_by_principal_id UUID NOT NULL REFERENCES public.principals(id),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, pack_code)
);

ALTER TABLE public.entity_compliance_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_compliance_subscriptions FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'entity_compliance_subscriptions' AND policyname = 'p_rls_entity_compliance_subscriptions'
  ) THEN
    CREATE POLICY p_rls_entity_compliance_subscriptions
      ON public.entity_compliance_subscriptions
      USING (accounting_entity_id = public.fn_current_ae_id())
      WITH CHECK (accounting_entity_id = public.fn_current_ae_id());
  END IF;
END $$;

REVOKE ALL ON TABLE public.entity_compliance_subscriptions FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.entity_compliance_subscriptions FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.entity_compliance_subscriptions TO mizan_app, mizan_internal;


-- =============================================================================
-- 7. Device Trust Foundation (Table 133 & Table 134)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.registered_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  user_uid TEXT NOT NULL,
  enrolled_by_principal_id UUID NOT NULL REFERENCES public.principals(id),
  device_name TEXT NOT NULL CHECK (length(device_name) BETWEEN 2 AND 120),
  platform TEXT NOT NULL CHECK (platform IN ('android', 'web', 'desktop')),
  public_key_spki_base64 TEXT NOT NULL CHECK (length(public_key_spki_base64) >= 64),
  public_key_fingerprint TEXT NOT NULL CHECK (length(public_key_fingerprint) = 64),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'REVOKED')),
  last_seen_at_utc TIMESTAMPTZ NULL,
  enrolled_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at_utc TIMESTAMPTZ NULL,
  revocation_reason TEXT NULL,
  UNIQUE (accounting_entity_id, public_key_fingerprint)
);

CREATE INDEX IF NOT EXISTS idx_registered_devices_ae_user
  ON public.registered_devices (accounting_entity_id, user_uid);

ALTER TABLE public.registered_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registered_devices FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'registered_devices' AND policyname = 'p_rls_registered_devices_select'
  ) THEN
    CREATE POLICY p_rls_registered_devices_select
      ON public.registered_devices FOR SELECT
      USING (
        user_uid = public.fn_current_firebase_uid()
        OR accounting_entity_id = public.fn_current_ae_id()
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'registered_devices' AND policyname = 'p_rls_registered_devices_insert'
  ) THEN
    CREATE POLICY p_rls_registered_devices_insert
      ON public.registered_devices FOR INSERT
      WITH CHECK (
        user_uid = public.fn_current_firebase_uid()
        AND accounting_entity_id = public.fn_current_ae_id()
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'registered_devices' AND policyname = 'p_rls_registered_devices_update'
  ) THEN
    CREATE POLICY p_rls_registered_devices_update
      ON public.registered_devices FOR UPDATE
      USING (
        user_uid = public.fn_current_firebase_uid()
        OR accounting_entity_id = public.fn_current_ae_id()
      )
      WITH CHECK (
        accounting_entity_id = public.fn_current_ae_id()
      );
  END IF;
END $$;

REVOKE ALL ON TABLE public.registered_devices FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.registered_devices FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.registered_devices TO mizan_app, mizan_internal;


CREATE TABLE IF NOT EXISTS public.device_auth_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES public.registered_devices(id) ON DELETE CASCADE,
  challenge_nonce TEXT NOT NULL UNIQUE CHECK (length(challenge_nonce) >= 32),
  client_timestamp TIMESTAMPTZ NOT NULL,
  expires_at_utc TIMESTAMPTZ NOT NULL,
  consumed_at_utc TIMESTAMPTZ NULL,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_device_auth_challenges_lookup
  ON public.device_auth_challenges (challenge_nonce, expires_at_utc);

ALTER TABLE public.device_auth_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_auth_challenges FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_rls_device_auth_challenges ON public.device_auth_challenges;
CREATE POLICY p_rls_device_auth_challenges
  ON public.device_auth_challenges
  USING (
    device_id IN (
      SELECT d.id FROM public.registered_devices d
      WHERE (public.fn_current_firebase_uid() IS NOT NULL AND d.user_uid = public.fn_current_firebase_uid())
         OR (public.fn_current_ae_id() IS NOT NULL AND d.accounting_entity_id = public.fn_current_ae_id())
    )
  )
  WITH CHECK (
    device_id IN (
      SELECT d.id FROM public.registered_devices d
      WHERE (public.fn_current_firebase_uid() IS NOT NULL AND d.user_uid = public.fn_current_firebase_uid())
         OR (public.fn_current_ae_id() IS NOT NULL AND d.accounting_entity_id = public.fn_current_ae_id())
    )
  );

REVOKE ALL ON TABLE public.device_auth_challenges FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.device_auth_challenges FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.device_auth_challenges TO mizan_app, mizan_internal;

-- =============================================================================
-- 8. Seed Initial Platform Data (Idempotent ON CONFLICT DO NOTHING)
-- =============================================================================

INSERT INTO public.universal_modules_registry (
  functional_module_id, module_code, name_en, name_ar, execution_wave, release_target, canonical_path, required_read_permission, dependencies, is_implemented
) VALUES
  (1, 'M01', 'General Ledger', 'الأستاذ العام والقيود', 'E2', 'V1.0 Universal', '/journal-entries', 'ledger.read', '[]'::jsonb, true),
  (2, 'M02', 'Chart of Accounts & Posting Maps', 'شجرة الحسابات وخرائط الترحيل', 'E2', 'V1.0 Universal', '/accounts', 'account.read', '["M01"]'::jsonb, true),
  (3, 'M03', 'Journals & Fiscal Periods', 'اليوميات والفترات المالية', 'E2', 'V1.0 Universal', '/fiscal-periods', 'fiscal_period.read', '["M01"]'::jsonb, true),
  (4, 'M04', 'Customers', 'العملاء', 'E2', 'V1.0 Universal', '/parties?role=customer', 'party_link.read', '["M02"]'::jsonb, true),
  (5, 'M05', 'Suppliers', 'الموردون', 'E2', 'V1.0 Universal', '/parties?role=supplier', 'party_link.read', '["M02"]'::jsonb, true),
  (6, 'M06', 'Unified Parties', 'دليل الأطراف الموحّد', 'E2', 'V1.0 Universal', '/parties', 'party_identity.read', '[]'::jsonb, true),
  (7, 'M07', 'Quotations & Price Lists', 'عروض الأسعار وقوائم التسعير', 'E3', 'V1.0 Universal', '/quotations', 'sales_invoice.read', '["M04"]'::jsonb, false),
  (8, 'M08', 'Sales Orders', 'أوامر البيع', 'E3', 'V1.0 Universal', '/sales-orders', 'sales_invoice.read', '["M04", "M07"]'::jsonb, false),
  (9, 'M09', 'POS Sessions & Retail Checkout', 'نقاط البيع وجلسات الصندوق', 'E2', 'V1.0 Universal', '/pos/sessions', 'sales_invoice.read', '["M10", "M25"]'::jsonb, true),
  (10, 'M10', 'Sales Invoices', 'فواتير المبيعات', 'E2', 'V1.0 Universal', '/sales-invoices', 'sales_invoice.read', '["M01", "M02", "M04"]'::jsonb, true),
  (11, 'M11', 'Sales Delivery', 'تسليم المبيعات', 'E3', 'V1.0 Universal', '/stock-movements', 'stock_movement.read', '["M10", "M18"]'::jsonb, true),
  (12, 'M12', 'Sales Returns', 'مرتجعات المبيعات', 'E2', 'V1.0 Universal', '/sales-returns', 'sales_return.read', '["M10"]'::jsonb, true),
  (13, 'M13', 'Recurring Billing & Installments', 'الفوترة الدورية والأقساط', 'E2', 'V1.0 Universal', '/recurring-templates', 'sales_invoice.read', '["M10"]'::jsonb, true),
  (14, 'M14', 'Purchase Orders', 'أوامر الشراء', 'E3', 'V1.0 Universal', '/purchase-orders', 'supplier_invoice.read', '["M05"]'::jsonb, false),
  (15, 'M15', 'Goods Receiving', 'استلام المشتريات', 'E3', 'V1.0 Universal', '/goods-receipts', 'stock_movement.read', '["M14", "M16", "M18"]'::jsonb, true),
  (16, 'M16', 'Supplier Invoices', 'فواتير المشتريات', 'E2', 'V1.0 Universal', '/supplier-invoices', 'supplier_invoice.read', '["M01", "M02", "M05"]'::jsonb, true),
  (17, 'M17', 'Purchase Returns & Debit Notes', 'مرتجعات المشتريات وإشعارات المدين', 'E2', 'V1.0 Universal', '/debit-notes', 'purchase_return.read', '["M16"]'::jsonb, true),
  (18, 'M18', 'Inventory & Items', 'المخزون والأصناف', 'E3', 'V1.0 Universal', '/items', 'item.read', '["M02"]'::jsonb, true),
  (19, 'M19', 'Warehouses (CON-05)', 'المستودعات (حراس CON-05)', 'E3', 'V1.0 Universal', '/warehouses', 'warehouse.read', '[]'::jsonb, true),
  (20, 'M20', 'Stock Transfers', 'التحويلات المخزنية', 'E3', 'V1.0 Universal', '/stock-transfers', 'stock_transfer.read', '["M18", "M19"]'::jsonb, true),
  (21, 'M21', 'Stock Counts & Adjustments', 'الجرد والتسويات المخزنية', 'E3', 'V1.0 Universal', '/stock-counts', 'stock_count.read', '["M18", "M19"]'::jsonb, true),
  (22, 'M22', 'Units of Measure', 'وحدات القياس', 'E3', 'V1.0 Universal', '/units-of-measure', 'uom.read', '[]'::jsonb, true),
  (23, 'M23', 'Inventory Valuation (FIFO)', 'تقييم المخزون FIFO', 'E3', 'V1.0 Universal', '/fifo-layers', 'fifo_layer.read', '["M18"]'::jsonb, true),
  (24, 'M24', 'Barcodes & Multi-Tier Pricing', 'الباركود وشرائح التسعير', 'E3', 'V1.0 Universal', '/items/barcodes', 'item.read', '["M18"]'::jsonb, true),
  (25, 'M25', 'Cash Management', 'إدارة النقدية', 'E2', 'V1.0 Universal', '/cash-accounts', 'cash_account.read', '["M02"]'::jsonb, true),
  (26, 'M26', 'Treasury Transfers', 'تحويلات الخزينة', 'E2', 'V1.0 Universal', '/treasury-transfers', 'treasury_transfer.read', '["M25"]'::jsonb, true),
  (27, 'M27', 'Bank Accounts', 'الحسابات البنكية', 'E2', 'V1.0 Universal', '/bank-accounts', 'bank_account.read', '["M02"]'::jsonb, true),
  (28, 'M28', 'Cash Receipts & Payments', 'سندات القبض والصرف', 'E2', 'V1.0 Universal', '/cash-receipts', 'cash_receipt.read', '["M25", "M27"]'::jsonb, true),
  (29, 'M29', 'Bank Reconciliation & Control', 'التسوية البنكية ومطابقة الذمم', 'E3', 'V1.0 Universal', '/reconciliation/subledger-to-gl', 'bank_reconciliation.read', '["M27"]'::jsonb, true),
  (30, 'M30', 'AR/AP Allocations & Aging', 'تخصيص الدفعات وأعمار الذمم', 'E2', 'V1.0 Universal', '/allocations', 'allocation.read', '["M10", "M16", "M28"]'::jsonb, true),
  (31, 'M31', 'Multi-Currency FX Revaluation', 'إعادة تقييم فروقات العملات', 'E3', 'V1.0 Universal', '/fx-revaluation', 'exchange_rate.read', '["M01"]'::jsonb, true),
  (32, 'M32', 'Fixed Assets', 'الأصول الثابتة', 'E4', 'V1.0 Universal', '/fixed-assets', 'fixed_asset.read', '["M02"]'::jsonb, true),
  (33, 'M33', 'Depreciation Runs', 'الإهلاك الدوري', 'E4', 'V1.0 Universal', '/depreciation-runs', 'depreciation.read', '["M32"]'::jsonb, true),
  (34, 'M34', 'Operational Expenses', 'المصروفات التشغيلية', 'E3', 'V1.0 Universal', '/expenses', 'expense_claim.read', '["M02"]'::jsonb, true),
  (35, 'M35', 'Cost Centers & Dimensions', 'مراكز التكلفة والأبعاد التحليلية', 'E4', 'V1.0 Universal', '/cost-centers', 'account.read', '["M01"]'::jsonb, true),
  (36, 'M36', 'Budgets & Variance Control', 'الموازنات التقديرية والانحرافات', 'E4', 'V1.0 Universal', '/budgets', 'report.financial.read', '["M35"]'::jsonb, true),
  (37, 'M37', 'Employees & HR Directory', 'الموظفون وشؤون العاملين', 'E4', 'V1.0 Universal', '/employees', 'entity.members.read', '[]'::jsonb, true),
  (38, 'M38', 'Payroll Runs & Disbursement', 'مسيرات الرواتب والأجور', 'E4', 'V1.0 Universal', '/payroll-runs', 'expense_claim.read', '["M37", "M25"]'::jsonb, true),
  (39, 'M39', 'Asset & Property Rental Leases', 'إدارة الإيجارات وعقود الأصول', 'E4', 'V1.0 Universal', '/rentals/contracts', 'fixed_asset.read', '["M32"]'::jsonb, true),
  (40, 'M40', 'Projects & Time Tracking', 'المشاريع وسجل ساعات العمل', 'E4', 'V1.0 Universal', '/projects', 'entity.read', '["M35"]'::jsonb, true),
  (41, 'M41', 'Work Orders & Maintenance', 'أوامر العمل والصيانة', 'E4', 'V1.0 Universal', '/work-orders', 'entity.read', '["M32"]'::jsonb, true),
  (42, 'M42', 'Bill of Materials (BOM)', 'قوائم مكونات التصنيع (BOM)', 'E4', 'V1.0 Universal', '/boms', 'item.read', '["M18"]'::jsonb, true),
  (43, 'M43', 'Production & Manufacturing Orders', 'أوامر الإنتاج والتصنيع', 'E4', 'V1.0 Universal', '/production-orders', 'item.read', '["M42", "M18"]'::jsonb, true),
  (44, 'M44', 'Resource Bookings & Rentals', 'حجوزات الموارد والتأجير', 'E4', 'V1.0 Universal', '/bookings', 'entity.read', '[]'::jsonb, true),
  (45, 'M45', 'Maker-Checker Approvals', 'الاعتمادات والموافقات', 'E4', 'V1.0 Universal', '/approvals', 'approval.read', '[]'::jsonb, true),
  (46, 'M46', 'CRM Leads & Opportunities', 'علاقات العملاء والفرص البيعية', 'E3', 'V1.0 Universal', '/crm/leads', 'party_identity.read', '["M04"]'::jsonb, true),
  (47, 'M47', 'Multi-Branch & Site Operations', 'إدارة الفروع والمواقع', 'E4', 'V1.0 Universal', '/sites', 'site.read', '[]'::jsonb, true),
  (48, 'M48', 'Roles & 187 Permissions', 'الأدوار والصلاحيات (187)', 'E1', 'V1.0 Universal', '/rbac/catalog', 'role.read', '[]'::jsonb, true),
  (49, 'M49', 'Document Attachments & Private Media', 'المرفقات ومخزن الوسائط الخاص', 'E4', 'V1.0 Universal', '/attachments', 'attachment.read', '[]'::jsonb, true),
  (50, 'M50', 'Multi-Step Approval Workflows', 'سلاسل الاعتماد متعددة المراحل', 'E4', 'V1.0 Universal', '/approval-workflows', 'approval.read', '["M45"]'::jsonb, true),
  (51, 'M51', 'Notifications & Escalations', 'التنبيهات والتصعيد الإداري', 'E5', 'V1.0 Universal', '/notifications', 'entity.read', '[]'::jsonb, true),
  (52, 'M52', 'Core Financial Reports', 'التقارير المالية والمطابقة', 'E5', 'V1.0 Universal', '/reports/trial-balance', 'report.financial.read', '["M01"]'::jsonb, true),
  (53, 'M53', 'Custom Financial Report Builder', 'منشئ التقارير المالية المخصصة', 'E4', 'V1.0 Universal', '/custom-reports', 'report.financial.read', '["M52"]'::jsonb, true),
  (54, 'M54', 'Regional E-Invoicing & Compliance', 'إضافات الفوترة الإلكترونية والامتثال', 'E5', 'V1.0 Universal', '/tax-plugins', 'tax_policy.read', '["M10"]'::jsonb, true),
  (55, 'M55', 'Audit & Compliance Log', 'سجل التدقيق والامتثال', 'E1', 'V1.0 Universal', '/audit-events', 'audit_event.read', '[]'::jsonb, true),
  (56, 'M56', 'Encrypted Backup & Restore', 'النسخ الاحتياطي والاستعادة', 'E5', 'V1.0 Universal', '/backup-jobs', 'export.backup.export', '[]'::jsonb, true),
  (57, 'M57', 'Offline Sync & Device Trust', 'المزامنة والأجهزة الموثوقة', 'E5', 'V1.0 Universal', '/idempotency', 'entity.read', '[]'::jsonb, true),
  (58, 'M58', 'Safe CSV/PDF Export', 'التصدير الآمن CSV/PDF', 'E5', 'V1.0 Universal', '/exports', 'export.csv', '[]'::jsonb, true),
  (59, 'M59', 'Entity Quotas & Metering (CON-12)', 'حصص المنشأة والقياس (CON-12)', 'E5', 'V1.0 Universal', '/quotas/status', 'entity.settings.manage', '[]'::jsonb, true),
  (60, 'M60', 'Thermal Printing 80mm & Hardware', 'الطباعة الحرارية 80mm والتجهيزات', 'E5', 'V1.0 Universal', '/hardware/printers', 'entity.read', '["M09"]'::jsonb, false)
ON CONFLICT (functional_module_id) DO UPDATE SET
  name_en = EXCLUDED.name_en,
  name_ar = EXCLUDED.name_ar,
  execution_wave = EXCLUDED.execution_wave,
  release_target = EXCLUDED.release_target,
  canonical_path = EXCLUDED.canonical_path,
  required_read_permission = EXCLUDED.required_read_permission,
  dependencies = EXCLUDED.dependencies,
  is_implemented = EXCLUDED.is_implemented,
  updated_at_utc = now();

INSERT INTO public.compliance_packs_registry (
  pack_code, name_en, name_ar, country_code, version, config_schema, default_enabled
) VALUES
  ('ZATCA_PHASE_2', 'Saudi ZATCA E-Invoicing Phase 2', 'هيئة الزكاة والضريبة والجمارك — الفوترة الإلكترونية المرحلة 2', 'SA', '2.0.0', '{"seller_id":{"type":"string"},"certificate":{"type":"string","format":"x509"}}'::jsonb, false),
  ('GCC_VAT_STANDARD', 'GCC Unified VAT 5% / 15%', 'الاتفاقية الموحدة لضريبة القيمة المضافة لدول مجلس التعاون', 'SA', '1.0.0', '{"tax_rates":{"type":"array","items":{"type":"number"}}}'::jsonb, false),
  ('EGYPT_ETA_E_INVOICE', 'Egyptian ETA E-Invoicing', 'مصلحة الضرائب المصرية — منظومة الفاتورة الإلكترونية', 'EG', '1.0.0', '{"issuer_id":{"type":"string"}}'::jsonb, false)
ON CONFLICT (pack_code) DO NOTHING;

INSERT INTO public.configuration_entries (
  scope_type, workspace_id, accounting_entity_id, site_id,
  config_namespace, config_key, config_value, value_type, is_secret
) VALUES
  ('PLATFORM', NULL, NULL, NULL, 'accounting', 'default_coa_mode', '"STANDARD"'::jsonb, 'string', false),
  ('PLATFORM', NULL, NULL, NULL, 'currency', 'zero_country_lock', 'true'::jsonb, 'boolean', false),
  ('PLATFORM', NULL, NULL, NULL, 'sync', 'conflict_policy', '"REJECT_NO_LWW"'::jsonb, 'string', false)
ON CONFLICT (config_namespace, config_key) WHERE scope_type = 'PLATFORM' DO NOTHING;
