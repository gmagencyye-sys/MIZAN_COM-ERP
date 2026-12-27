-- =============================================================================
-- 0033 — W0-A: Platform-owned security controls (forward-only)
-- Commercial entitlements, quota limits and release flags are platform-owned.
-- No trusted platform provisioning channel exists yet: tenant writes fail closed.
-- No existing data is modified or deleted.
-- =============================================================================

-- 1. Module entitlements: tenant runtime roles are read-only.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.entity_module_entitlements
  FROM PUBLIC, mizan_app, mizan_internal;

-- 2. Quota limits: tenant may only meter storage usage.
--    INSERT stays for the lazy default row, pinned to the STANDARD defaults.
REVOKE UPDATE, DELETE ON TABLE public.entity_quotas
  FROM PUBLIC, mizan_app, mizan_internal;
GRANT UPDATE (used_storage_bytes, updated_at_utc) ON TABLE public.entity_quotas TO mizan_app;

DROP POLICY IF EXISTS p_w0a_quota_default_only ON public.entity_quotas;
CREATE POLICY p_w0a_quota_default_only
  ON public.entity_quotas AS RESTRICTIVE FOR INSERT TO mizan_app, mizan_internal
  WITH CHECK (
    plan_code = 'STANDARD'
    AND max_users = 10
    AND max_sites = 5
    AND max_monthly_journal_entries = 10000
    AND max_storage_bytes = 1073741824
    AND used_storage_bytes = 0
    AND billing_cycle_start = date_trunc('month', now())::date
    AND billing_cycle_end = (date_trunc('month', now()) + interval '1 month - 1 day')::date
  );

-- 3. Release flags and API-call limit: no tenant write in any scope,
--    regardless of letter case, whitespace or namespace/key split.
CREATE OR REPLACE FUNCTION public.fn_is_platform_owned_config(p_namespace text, p_key text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT regexp_replace(lower(p_namespace || '.' || p_key), '\s', '', 'g')
         ~ '^(modules\.(m[0-9]{2}|e[0-9]+)\.released|quotas\.max_monthly_api_calls)$'
$$;

DROP POLICY IF EXISTS p_w0a_config_platform_keys_insert ON public.configuration_entries;
CREATE POLICY p_w0a_config_platform_keys_insert
  ON public.configuration_entries AS RESTRICTIVE FOR INSERT TO mizan_app, mizan_internal
  WITH CHECK (NOT public.fn_is_platform_owned_config(config_namespace, config_key));

DROP POLICY IF EXISTS p_w0a_config_platform_keys_update ON public.configuration_entries;
CREATE POLICY p_w0a_config_platform_keys_update
  ON public.configuration_entries AS RESTRICTIVE FOR UPDATE TO mizan_app, mizan_internal
  USING (NOT public.fn_is_platform_owned_config(config_namespace, config_key))
  WITH CHECK (NOT public.fn_is_platform_owned_config(config_namespace, config_key));

-- 4. Usage counters: a tenant may meter consumption but never lower or rewrite it.
DROP POLICY IF EXISTS p_w0a_ledger_consume_only ON public.quota_usage_ledger;
CREATE POLICY p_w0a_ledger_consume_only
  ON public.quota_usage_ledger AS RESTRICTIVE FOR INSERT TO mizan_app, mizan_internal
  WITH CHECK (operation_type = 'CONSUME' AND delta_amount > 0);

DROP POLICY IF EXISTS p_w0a_reservation_new_active ON public.quota_reservations;
CREATE POLICY p_w0a_reservation_new_active
  ON public.quota_reservations AS RESTRICTIVE FOR INSERT TO mizan_app, mizan_internal
  WITH CHECK (status = 'ACTIVE');

REVOKE UPDATE ON TABLE public.quota_reservations FROM mizan_app, mizan_internal;
GRANT UPDATE (status, consumed_at_utc, released_at_utc)
  ON public.quota_reservations TO mizan_app, mizan_internal;

CREATE OR REPLACE FUNCTION public.fn_w0a_guard_quota_counters()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF current_user IN ('mizan_app', 'mizan_internal') THEN
    IF TG_TABLE_NAME = 'entity_quotas' THEN
      IF NEW.used_storage_bytes < OLD.used_storage_bytes THEN
        RAISE EXCEPTION 'QUOTA_USAGE_CANNOT_DECREASE' USING ERRCODE = '42501';
      END IF;
    ELSIF OLD.status <> 'ACTIVE' THEN
      RAISE EXCEPTION 'QUOTA_RESERVATION_IS_FINAL' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_w0a_quota_usage_monotonic ON public.entity_quotas;
CREATE TRIGGER trg_w0a_quota_usage_monotonic
  BEFORE UPDATE ON public.entity_quotas
  FOR EACH ROW EXECUTE FUNCTION public.fn_w0a_guard_quota_counters();

DROP TRIGGER IF EXISTS trg_w0a_quota_reservation_final ON public.quota_reservations;
CREATE TRIGGER trg_w0a_quota_reservation_final
  BEFORE UPDATE ON public.quota_reservations
  FOR EACH ROW EXECUTE FUNCTION public.fn_w0a_guard_quota_counters();

-- 5. Ledger integrity: balance_after and actor are verified in the database,
--    serialized per accounting entity so concurrent writers cannot fork the balance.
CREATE OR REPLACE FUNCTION public.fn_w0a_guard_quota_ledger_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_prior numeric;
BEGIN
  IF current_user NOT IN ('mizan_app', 'mizan_internal') THEN
    RETURN NEW;
  END IF;

  IF NEW.actor_principal_id::text IS DISTINCT FROM current_setting('app.principal_id', true) THEN
    RAISE EXCEPTION 'QUOTA_ACTOR_MISMATCH' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('w0a_quota_ledger:' || NEW.accounting_entity_id::text, 0));

  SELECT GREATEST(0, COALESCE(SUM(l.delta_amount), 0)) INTO v_prior
    FROM public.quota_usage_ledger l
   WHERE l.accounting_entity_id = NEW.accounting_entity_id
     AND l.resource_type = NEW.resource_type;

  IF NEW.resource_type = 'STORAGE_BYTES' THEN
    SELECT GREATEST(v_prior, COALESCE(MAX(q.used_storage_bytes), 0)) INTO v_prior
      FROM public.entity_quotas q
     WHERE q.accounting_entity_id = NEW.accounting_entity_id;
  END IF;

  IF NEW.balance_after <> v_prior + NEW.delta_amount THEN
    RAISE EXCEPTION 'QUOTA_BALANCE_MISMATCH' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_w0a_quota_ledger_insert ON public.quota_usage_ledger;
CREATE TRIGGER trg_w0a_quota_ledger_insert
  BEFORE INSERT ON public.quota_usage_ledger
  FOR EACH ROW EXECUTE FUNCTION public.fn_w0a_guard_quota_ledger_insert();
