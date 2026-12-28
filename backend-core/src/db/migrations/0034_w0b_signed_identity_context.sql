-- W0-B: signed identity context. Forward-only. Contains no keys or secrets.
CREATE SCHEMA IF NOT EXISTS mizan_auth;
REVOKE ALL ON SCHEMA mizan_auth FROM PUBLIC, mizan_app, mizan_internal;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA mizan_auth;

DO $$
BEGIN
  IF (SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
       WHERE e.extname = 'pgcrypto') IS DISTINCT FROM 'mizan_auth' THEN
    RAISE EXCEPTION 'PGCRYPTO_NOT_IN_PROTECTED_SCHEMA';
  END IF;
END $$;

CREATE TABLE mizan_auth.signing_keys (
  kid        TEXT PRIMARY KEY CHECK (kid ~ '^[A-Za-z0-9._-]{1,64}$'),
  key        BYTEA NOT NULL CHECK (octet_length(key) = 32),
  not_before TIMESTAMPTZ NOT NULL DEFAULT now(),
  not_after  TIMESTAMPTZ NOT NULL,
  CHECK (not_after > not_before)
);
REVOKE ALL ON mizan_auth.signing_keys FROM PUBLIC, mizan_app, mizan_internal;

-- Verifies the exact transmitted text, then parses it. Returns NULL on any fault.
CREATE OR REPLACE FUNCTION mizan_auth.fn_verify_envelope(p_payload TEXT, p_sig TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE PARALLEL RESTRICTED SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE k RECORD; c JSONB; v_now NUMERIC;
BEGIN
  IF p_payload IS NULL OR p_sig IS NULL OR length(p_payload) > 4096 OR p_sig !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
  FOR k IN SELECT s.kid, s.key FROM mizan_auth.signing_keys s
            WHERE clock_timestamp() >= s.not_before AND clock_timestamp() < s.not_after
  LOOP
    IF mizan_auth.digest(mizan_auth.hmac(convert_to(p_payload, 'UTF8'), k.key, 'sha256'), 'sha256')
       = mizan_auth.digest(decode(p_sig, 'hex'), 'sha256') THEN
      BEGIN
        c := p_payload::jsonb; v_now := extract(epoch FROM clock_timestamp());
        IF c->>'v' IS DISTINCT FROM '1' OR c->>'kid' IS DISTINCT FROM k.kid
           OR NOT (c ? 'pid') OR NOT (c ? 'txs') OR NOT (c ? 'iat') OR NOT (c ? 'exp')
           OR (c->>'pid')::int <> pg_backend_pid()
           OR (c->>'txs')::numeric <> extract(epoch FROM transaction_timestamp()) * 1000000
           OR (c->>'exp')::numeric <= v_now
           OR (c->>'exp')::numeric - (c->>'iat')::numeric NOT BETWEEN 1 AND 60
           OR (c->>'iat')::numeric > v_now + 5 OR NULLIF(c->>'sub', '') IS NULL THEN RETURN NULL; END IF;
        IF (CASE c->>'scope'
          WHEN 'BOOTSTRAP' THEN c->>'principal' IS NULL AND c->>'ae' IS NULL AND c->>'ws' IS NULL
          WHEN 'PRINCIPAL' THEN c->>'principal' IS NOT NULL AND c->>'ae' IS NULL
            AND EXISTS (SELECT 1 FROM public.principals p WHERE p.id=(c->>'principal')::uuid AND p.firebase_uid=c->>'sub' AND p.status='active')
          WHEN 'ENTITY' THEN c->>'principal' IS NOT NULL AND c->>'ae' IS NOT NULL AND c->>'ws' IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.principals p
              JOIN public.accounting_entity_memberships m ON m.principal_id=p.id
              JOIN public.accounting_entities ae ON ae.id=m.accounting_entity_id
              JOIN public.workspaces w ON w.id=ae.workspace_id
              WHERE p.id=(c->>'principal')::uuid AND p.firebase_uid=c->>'sub' AND p.status='active'
                AND m.accounting_entity_id=(c->>'ae')::uuid AND m.status='active'
                AND ae.id=(c->>'ae')::uuid AND ae.workspace_id=(c->>'ws')::uuid
                AND ae.status='active' AND w.status='active'
            )
          WHEN 'ENTITY_BOOTSTRAP' THEN c->>'principal' IS NOT NULL AND c->>'ae' IS NOT NULL AND c->>'ws' IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.principals p
              JOIN public.workspaces w ON w.id=(c->>'ws')::uuid
              JOIN public.workspace_memberships wm ON wm.workspace_id=w.id AND wm.principal_id=p.id
              JOIN public.accounting_entities ae ON ae.id=(c->>'ae')::uuid AND ae.workspace_id=w.id
              WHERE p.id=(c->>'principal')::uuid AND p.firebase_uid=c->>'sub' AND p.status='active'
                AND w.status='active' AND wm.membership_status='active'
                AND wm.role_code IN ('owner','admin','workspace_admin')
                AND ae.status='active' AND ae.created_by_user_id=p.id
                AND NOT EXISTS (SELECT 1 FROM public.accounting_entity_memberships em WHERE em.accounting_entity_id=ae.id)
            )
          ELSE false
        END) IS NOT TRUE THEN RETURN NULL; END IF;
        RETURN c;
      EXCEPTION WHEN OTHERS THEN RETURN NULL;
      END;
    END IF;
  END LOOP;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION mizan_auth.fn_verify_envelope(TEXT, TEXT) FROM PUBLIC, mizan_app, mizan_internal;

CREATE FUNCTION public.fn_ctx_claims()
RETURNS JSONB LANGUAGE sql STABLE PARALLEL RESTRICTED SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
  SELECT mizan_auth.fn_verify_envelope(current_setting('app.ctx', true), current_setting('app.ctx_sig', true));
$$;

CREATE OR REPLACE FUNCTION public.fn_current_principal_id() RETURNS UUID
LANGUAGE sql STABLE PARALLEL RESTRICTED SET search_path = pg_catalog, pg_temp AS $$
  SELECT (public.fn_ctx_claims()->>'principal')::uuid;
$$;
CREATE OR REPLACE FUNCTION public.fn_current_ae_id() RETURNS UUID
LANGUAGE sql STABLE PARALLEL RESTRICTED SET search_path = pg_catalog, pg_temp AS $$
  SELECT (public.fn_ctx_claims()->>'ae')::uuid;
$$;
CREATE OR REPLACE FUNCTION public.fn_current_workspace_id() RETURNS UUID
LANGUAGE sql STABLE PARALLEL RESTRICTED SET search_path = pg_catalog, pg_temp AS $$
  SELECT (public.fn_ctx_claims()->>'ws')::uuid;
$$;
-- Under BOOTSTRAP the runtime roles get NULL (no table access through RLS).
-- Approved definer functions run as their owner and see the value.
CREATE OR REPLACE FUNCTION public.fn_current_firebase_uid() RETURNS TEXT
LANGUAGE sql STABLE PARALLEL RESTRICTED SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE WHEN c->>'scope' IN ('BOOTSTRAP', 'ENTITY_BOOTSTRAP') AND current_user IN ('mizan_app', 'mizan_internal')
              THEN NULL ELSE c->>'sub' END
  FROM (SELECT public.fn_ctx_claims() AS c) s;
$$;
CREATE OR REPLACE FUNCTION public.fn_current_verified_email() RETURNS TEXT
LANGUAGE sql STABLE PARALLEL RESTRICTED SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE WHEN c->>'scope' IN ('BOOTSTRAP', 'ENTITY_BOOTSTRAP') AND current_user IN ('mizan_app', 'mizan_internal')
              THEN NULL ELSE NULLIF(lower(trim(c->>'email')), '') END
  FROM (SELECT public.fn_ctx_claims() AS c) s;
$$;

-- Narrow lookups (owner-approved). Each takes a signed BOOTSTRAP envelope as an
-- argument, so no context is installed, and returns only the signer's own rows.
CREATE FUNCTION mizan_auth.fn_bootstrap_sub(p_payload TEXT, p_sig TEXT)
RETURNS TEXT LANGUAGE plpgsql STABLE PARALLEL RESTRICTED SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE c JSONB := mizan_auth.fn_verify_envelope(p_payload, p_sig);
BEGIN
  IF c IS NULL OR c->>'scope' <> 'BOOTSTRAP' THEN
    RAISE EXCEPTION 'INVALID_BOOTSTRAP_CONTEXT' USING ERRCODE = '42501';
  END IF;
  RETURN c->>'sub';
END $$;
REVOKE ALL ON FUNCTION mizan_auth.fn_bootstrap_sub(TEXT, TEXT) FROM PUBLIC, mizan_app, mizan_internal;

CREATE OR REPLACE FUNCTION public.fn_ctx_resolve_principal(p_payload TEXT, p_sig TEXT)
RETURNS TABLE (id UUID, username TEXT, display_name TEXT, status TEXT)
LANGUAGE sql PARALLEL RESTRICTED SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT p.id, p.username::text, p.display_name::text, p.status::text
    FROM public.principals p
   WHERE p.firebase_uid = mizan_auth.fn_bootstrap_sub(p_payload, p_sig)
     AND p.status = 'active';
$$;


-- FOR SHARE (owner-approved instead of FOR KEY SHARE): blocks a concurrent status change.
CREATE OR REPLACE FUNCTION public.fn_ctx_resolve_entity(p_payload TEXT, p_sig TEXT, p_ae_id UUID)
RETURNS TABLE (principal_id UUID, workspace_id UUID, role_code TEXT, principal_status TEXT, membership_status TEXT)
LANGUAGE sql PARALLEL RESTRICTED SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT p.id, ae.workspace_id, m.role_code::text, p.status::text, m.status::text
    FROM public.principals p
    JOIN public.accounting_entity_memberships m ON m.principal_id = p.id AND m.accounting_entity_id = p_ae_id
    JOIN public.accounting_entities ae ON ae.id = m.accounting_entity_id
    JOIN public.workspaces w ON w.id = ae.workspace_id AND w.status = 'active'
   WHERE p.firebase_uid = mizan_auth.fn_bootstrap_sub(p_payload, p_sig)
     AND p.status = 'active' AND m.status = 'active' AND ae.status = 'active'
     FOR SHARE OF p, m, ae;
$$;

CREATE FUNCTION mizan_auth.fn_ctx_entity_bootstrap_allowed(p_payload TEXT, p_sig TEXT, p_ae_id UUID, p_workspace_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE PARALLEL RESTRICTED SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.principals p
    JOIN public.workspaces w ON w.id = p_workspace_id
    JOIN public.workspace_memberships wm ON wm.workspace_id = w.id AND wm.principal_id = p.id
    JOIN public.accounting_entities ae ON ae.id = p_ae_id AND ae.workspace_id = w.id
    WHERE p.firebase_uid = mizan_auth.fn_bootstrap_sub(p_payload, p_sig)
      AND p.status = 'active' AND w.status = 'active' AND wm.membership_status = 'active'
      AND wm.role_code IN ('owner','admin','workspace_admin')
      AND ae.status = 'active' AND ae.created_by_user_id = p.id
      AND NOT EXISTS (SELECT 1 FROM public.accounting_entity_memberships em WHERE em.accounting_entity_id = ae.id)
  );
$$;


CREATE FUNCTION public.fn_ctx_resolve_device(p_payload TEXT, p_sig TEXT, p_device_id UUID)
RETURNS TABLE (id UUID, accounting_entity_id UUID, status TEXT)
LANGUAGE sql STABLE PARALLEL RESTRICTED SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT d.id, d.accounting_entity_id, d.status::text
    FROM public.registered_devices d
   WHERE d.id = p_device_id AND d.user_uid = mizan_auth.fn_bootstrap_sub(p_payload, p_sig);
$$;

CREATE FUNCTION public.fn_ctx_onboarding_idempotency(p_payload TEXT, p_sig TEXT, p_key TEXT)
RETURNS TABLE (request_hash TEXT, request_hash_version INT, response_body JSONB)
LANGUAGE sql STABLE PARALLEL RESTRICTED SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT r.request_hash::text, r.request_hash_version::int, r.response_body::jsonb
    FROM public.onboarding_idempotency_records r
   WHERE r.firebase_uid = mizan_auth.fn_bootstrap_sub(p_payload, p_sig) AND r.idempotency_key = p_key;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.fn_ctx_claims()',
    'public.fn_ctx_resolve_principal(text,text)',
    'public.fn_ctx_resolve_entity(text,text,uuid)',
    'public.fn_ctx_resolve_device(text,text,uuid)',
    'public.fn_ctx_onboarding_idempotency(text,text,text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO mizan_app, mizan_internal', f);
  END LOOP;
END $$;

-- 0033 quota guards: identical bodies, actor taken from the signed context.
CREATE OR REPLACE FUNCTION public.fn_w0a_guard_quota_ledger_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_prior numeric;
BEGIN
  IF current_user NOT IN ('mizan_app', 'mizan_internal') THEN
    RETURN NEW;
  END IF;
  IF NEW.actor_principal_id::text IS DISTINCT FROM public.fn_current_principal_id()::text THEN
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
$function$;

CREATE OR REPLACE FUNCTION public.fn_w0a_guard_quota_reservation()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF current_user NOT IN ('mizan_app', 'mizan_internal') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.actor_principal_id::text IS DISTINCT FROM public.fn_current_principal_id()::text THEN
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
$function$;


CREATE FUNCTION mizan_auth.fn_assert_signing_key(p_kid TEXT, p_key BYTEA)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM mizan_auth.signing_keys s
    WHERE s.kid=p_kid AND s.key=p_key
      AND clock_timestamp() >= s.not_before AND clock_timestamp() < s.not_after);
$$;
REVOKE ALL ON FUNCTION mizan_auth.fn_ctx_entity_bootstrap_allowed(TEXT,TEXT,UUID,UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION mizan_auth.fn_assert_signing_key(TEXT,BYTEA) FROM PUBLIC;
GRANT USAGE ON SCHEMA mizan_auth TO mizan_app, mizan_internal;
GRANT EXECUTE ON FUNCTION mizan_auth.fn_ctx_entity_bootstrap_allowed(TEXT,TEXT,UUID,UUID) TO mizan_app, mizan_internal;
GRANT EXECUTE ON FUNCTION mizan_auth.fn_assert_signing_key(TEXT,BYTEA) TO mizan_app, mizan_internal;
GRANT EXECUTE ON FUNCTION public.fn_ctx_resolve_principal(TEXT,TEXT) TO mizan_app, mizan_internal;
GRANT EXECUTE ON FUNCTION public.fn_ctx_resolve_entity(TEXT,TEXT,UUID) TO mizan_app, mizan_internal;
