-- PR-E1-Gamma-1: JOURNAL_ENTRY and API_CALL headroom resets at the UTC month boundary;
-- STORAGE_BYTES, USER_SEAT and SITE_SEAT stay cumulative. balance_after (0034) is unchanged.
-- An API_CALL limit override applies only from its effective_from_utc.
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
       AND config_namespace = 'quotas' AND config_key = 'max_monthly_api_calls'
       AND effective_from_utc <= now();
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
   WHERE accounting_entity_id = p_ae AND resource_type = p_type
     AND (p_type NOT IN ('JOURNAL_ENTRY', 'API_CALL')
          OR recorded_at_utc >= (date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'));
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
