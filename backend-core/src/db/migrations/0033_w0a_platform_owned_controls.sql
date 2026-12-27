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

-- Note: app.principal_id / app.accounting_entity_id are session settings chosen
-- by the connected runtime role. The actor checks below catch application bugs;
-- they do NOT authenticate an end user against hostile SQL.

CREATE OR REPLACE FUNCTION public.fn_w0a_guard_quota_storage()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF current_user IN ('mizan_app', 'mizan_internal')
     AND (NEW.used_storage_bytes < OLD.used_storage_bytes
          OR (NEW.used_storage_bytes > OLD.used_storage_bytes
              AND NEW.used_storage_bytes > NEW.max_storage_bytes)) THEN
    RAISE EXCEPTION 'QUOTA_STORAGE_COUNTER_REJECTED' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_w0a_quota_usage_monotonic ON public.entity_quotas;
CREATE TRIGGER trg_w0a_quota_usage_monotonic
  BEFORE UPDATE ON public.entity_quotas
  FOR EACH ROW EXECUTE FUNCTION public.fn_w0a_guard_quota_storage();

-- 5. Remaining headroom = limit - used - active reservations (mirrors the API).
CREATE OR REPLACE FUNCTION public.fn_w0a_quota_headroom(p_ae uuid, p_type text)
RETURNS numeric
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  q public.entity_quotas%ROWTYPE;
  v_limit numeric;
  v_used numeric;
  v_reserved numeric;
  v_override text;
BEGIN
  SELECT * INTO q FROM public.entity_quotas WHERE accounting_entity_id = p_ae;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  IF p_type = 'API_CALL' THEN
    SELECT config_value #>> '{}' INTO v_override
      FROM public.configuration_entries
     WHERE accounting_entity_id = p_ae AND scope_type = 'ACCOUNTING_ENTITY'
       AND config_namespace = 'quotas' AND config_key = 'max_monthly_api_calls';
    v_limit := CASE
      WHEN v_override ~ '^[1-9][0-9]*$' THEN v_override::numeric
      WHEN upper(q.plan_code) = 'ENTERPRISE' THEN 1000000
      ELSE 100000
    END;
  ELSE
    v_limit := CASE p_type
      WHEN 'JOURNAL_ENTRY' THEN q.max_monthly_journal_entries
      WHEN 'STORAGE_BYTES' THEN q.max_storage_bytes
      WHEN 'USER_SEAT' THEN q.max_users
      WHEN 'SITE_SEAT' THEN q.max_sites
      ELSE 0
    END;
  END IF;

  SELECT GREATEST(0, COALESCE(SUM(delta_amount), 0)) INTO v_used
    FROM public.quota_usage_ledger
   WHERE accounting_entity_id = p_ae AND resource_type = p_type;
  IF p_type = 'STORAGE_BYTES' THEN
    v_used := GREATEST(v_used, q.used_storage_bytes);
  END IF;

  SELECT COALESCE(SUM(reserved_amount), 0) INTO v_reserved
    FROM public.quota_reservations
   WHERE accounting_entity_id = p_ae AND resource_type = p_type
     AND status = 'ACTIVE' AND expires_at_utc > now();

  RETURN v_limit - v_used - v_reserved;
END;
$$;

-- 6. Ledger integrity: actor, balance_after and limit, serialized per entity.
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

  PERFORM pg_advisory_xact_lock(hashtextextended('w0a_quota:' || NEW.accounting_entity_id::text, 0));

  SELECT GREATEST(0, COALESCE(SUM(delta_amount), 0)) INTO v_prior
    FROM public.quota_usage_ledger
   WHERE accounting_entity_id = NEW.accounting_entity_id AND resource_type = NEW.resource_type;
  IF NEW.resource_type = 'STORAGE_BYTES' THEN
    SELECT GREATEST(v_prior, COALESCE(MAX(used_storage_bytes), 0)) INTO v_prior
      FROM public.entity_quotas WHERE accounting_entity_id = NEW.accounting_entity_id;
  END IF;

  IF NEW.balance_after <> v_prior + NEW.delta_amount THEN
    RAISE EXCEPTION 'QUOTA_BALANCE_MISMATCH' USING ERRCODE = '42501';
  END IF;
  IF NEW.delta_amount > public.fn_w0a_quota_headroom(NEW.accounting_entity_id, NEW.resource_type) THEN
    RAISE EXCEPTION 'QUOTA_LIMIT_EXCEEDED' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_w0a_quota_ledger_insert ON public.quota_usage_ledger;
CREATE TRIGGER trg_w0a_quota_ledger_insert
  BEFORE INSERT ON public.quota_usage_ledger
  FOR EACH ROW EXECUTE FUNCTION public.fn_w0a_guard_quota_ledger_insert();

-- 7. Reservation state machine: ACTIVE -> CONSUMED | RELEASED | EXPIRED only.
CREATE OR REPLACE FUNCTION public.fn_w0a_guard_quota_reservation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF current_user NOT IN ('mizan_app', 'mizan_internal') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.actor_principal_id::text IS DISTINCT FROM current_setting('app.principal_id', true) THEN
      RAISE EXCEPTION 'QUOTA_ACTOR_MISMATCH' USING ERRCODE = '42501';
    END IF;
    IF NEW.status <> 'ACTIVE' OR NEW.consumed_at_utc IS NOT NULL OR NEW.released_at_utc IS NOT NULL
       OR NEW.created_at_utc <> now()
       OR NEW.expires_at_utc > now() + interval '86400 seconds' THEN
      RAISE EXCEPTION 'QUOTA_RESERVATION_INVALID' USING ERRCODE = '42501';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('w0a_quota:' || NEW.accounting_entity_id::text, 0));
    IF NEW.reserved_amount > public.fn_w0a_quota_headroom(NEW.accounting_entity_id, NEW.resource_type) THEN
      RAISE EXCEPTION 'QUOTA_LIMIT_EXCEEDED' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'QUOTA_RESERVATION_IS_FINAL' USING ERRCODE = '42501';
  END IF;
  IF NOT COALESCE(
       (NEW.status = 'CONSUMED' AND OLD.expires_at_utc > now()
          AND NEW.consumed_at_utc = now() AND NEW.released_at_utc IS NULL)
    OR (NEW.status = 'RELEASED'
          AND NEW.released_at_utc = now() AND NEW.consumed_at_utc IS NULL)
    OR (NEW.status = 'EXPIRED' AND OLD.expires_at_utc <= clock_timestamp()
          AND NEW.consumed_at_utc IS NULL AND NEW.released_at_utc IS NULL),
    false) THEN
    RAISE EXCEPTION 'QUOTA_RESERVATION_TRANSITION_REJECTED' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_w0a_quota_reservation_final ON public.quota_reservations;
CREATE TRIGGER trg_w0a_quota_reservation_final
  BEFORE INSERT OR UPDATE ON public.quota_reservations
  FOR EACH ROW EXECUTE FUNCTION public.fn_w0a_guard_quota_reservation();
