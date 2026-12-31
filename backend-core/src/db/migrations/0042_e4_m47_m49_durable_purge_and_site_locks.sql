-- =============================================================================
-- MIZAN ERP — Forward-only Migration 0042: E4 M47 Site Locks + M49 Durable Purge
-- Existing tables only. No public table is created; FORCE RLS remains 152.
-- No existing row is updated or deleted.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- M49: Durable crash-recoverable purge lifecycle + D2 target finalization guard
-- -----------------------------------------------------------------------------
DO $m49_drop_status_chk$
DECLARE
  v_conname TEXT;
BEGIN
  SELECT c.conname INTO v_conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
   WHERE n.nspname = 'public'
     AND t.relname = 'document_attachments'
     AND c.contype = 'c'
     AND pg_get_constraintdef(c.oid) LIKE '%status%'
     AND pg_get_constraintdef(c.oid) LIKE '%archived%'
   LIMIT 1;
  IF v_conname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.document_attachments DROP CONSTRAINT %I', v_conname);
  END IF;
END
$m49_drop_status_chk$;

ALTER TABLE public.document_attachments
  ADD COLUMN purge_stage TEXT NULL,
  ADD COLUMN purge_token UUID NULL,
  ADD COLUMN purge_lease_expires_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN purge_requested_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN purge_requested_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN purge_request_idempotency_key TEXT NULL,
  ADD COLUMN purge_request_hash TEXT NULL,
  ADD CONSTRAINT chk_document_attachments_status
    CHECK (status IN ('active', 'archived', 'purge_pending', 'purged')),
  ADD CONSTRAINT chk_document_attachments_purge_stage
    CHECK (purge_stage IS NULL OR purge_stage IN ('requested', 'deleting')),
  ADD CONSTRAINT chk_document_attachments_purge_pending_fields
    CHECK (
      (status = 'purge_pending'
       AND purge_stage IS NOT NULL
       AND purge_token IS NOT NULL
       AND purge_lease_expires_at_utc IS NOT NULL
       AND purge_requested_at_utc IS NOT NULL
       AND purge_requested_by_user_id IS NOT NULL)
      OR
      (status <> 'purge_pending'
       AND purge_stage IS NULL
       AND purge_token IS NULL
       AND purge_lease_expires_at_utc IS NULL)
    );

CREATE OR REPLACE FUNCTION public.fn_m49_guard_attachment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ATTACHMENT_DELETE_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'active'
       OR NEW.quota_reclaimed_at_utc IS NOT NULL
       OR NEW.purged_at_utc IS NOT NULL
       OR NEW.purge_stage IS NOT NULL
       OR NEW.purge_token IS NOT NULL
       OR NEW.purge_lease_expires_at_utc IS NOT NULL THEN
      RAISE EXCEPTION 'ATTACHMENT_INVALID_INITIAL_STATE' USING ERRCODE = '23514';
    END IF;
    IF public.fn_m49_target_is_final(NEW.accounting_entity_id, NEW.target_table, NEW.target_id) IS DISTINCT FROM FALSE THEN
      RAISE EXCEPTION 'ATTACHMENT_TARGET_FINAL' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'purged' THEN
    RAISE EXCEPTION 'ATTACHMENT_PURGED_IMMUTABLE' USING ERRCODE = '42501';
  END IF;

  IF (NEW.id, NEW.accounting_entity_id, NEW.target_table, NEW.target_id, NEW.storage_key, NEW.mime_type,
      NEW.size_bytes, NEW.sha256_hex, NEW.file_name, NEW.uploaded_by_user_id, NEW.uploaded_at_utc)
     IS DISTINCT FROM
     (OLD.id, OLD.accounting_entity_id, OLD.target_table, OLD.target_id, OLD.storage_key, OLD.mime_type,
      OLD.size_bytes, OLD.sha256_hex, OLD.file_name, OLD.uploaded_by_user_id, OLD.uploaded_at_utc) THEN
    RAISE EXCEPTION 'ATTACHMENT_CONTENT_IMMUTABLE' USING ERRCODE = '42501';
  END IF;

  IF NOT (
       (OLD.status = 'active' AND NEW.status = 'archived')
    OR (OLD.status = 'archived' AND NEW.status = 'purge_pending' AND NEW.purge_stage = 'requested')
    OR (OLD.status = 'purge_pending' AND NEW.status = 'purge_pending')
    OR (OLD.status = 'purge_pending' AND NEW.status = 'archived' AND OLD.purge_stage = 'requested')
    OR (OLD.status = 'purge_pending' AND OLD.purge_stage = 'deleting' AND NEW.status = 'purged')
  ) THEN
    RAISE EXCEPTION 'ATTACHMENT_INVALID_TRANSITION' USING ERRCODE = '23514';
  END IF;

  -- purged/reclaimed may only be written by fn_m49_reclaim_attachment* (runs as mizan_owner)
  IF current_user IN ('mizan_app', 'mizan_internal')
     AND (NEW.status = 'purged' OR NEW.quota_reclaimed_at_utc IS NOT NULL
          OR NEW.purged_at_utc IS NOT NULL OR NEW.purged_by_user_id IS NOT NULL) THEN
    RAISE EXCEPTION 'ATTACHMENT_PURGE_REQUIRES_RECLAIM_FUNCTION' USING ERRCODE = '42501';
  END IF;

  IF (OLD.status = 'purge_pending' AND NEW.status = 'purge_pending') THEN
    IF NEW.version < OLD.version THEN
      RAISE EXCEPTION 'ATTACHMENT_INVALID_TRANSITION' USING ERRCODE = '23514';
    END IF;
    IF OLD.purge_stage = 'deleting' AND NEW.purge_stage IS DISTINCT FROM 'deleting' THEN
      RAISE EXCEPTION 'ATTACHMENT_INVALID_TRANSITION' USING ERRCODE = '23514';
    END IF;
    IF NEW.purge_requested_at_utc IS DISTINCT FROM OLD.purge_requested_at_utc
       OR NEW.purge_requested_by_user_id IS DISTINCT FROM OLD.purge_requested_by_user_id THEN
      RAISE EXCEPTION 'ATTACHMENT_INVALID_TRANSITION' USING ERRCODE = '23514';
    END IF;
    IF NEW.purge_token IS DISTINCT FROM OLD.purge_token THEN
      IF OLD.purge_lease_expires_at_utc IS NOT NULL AND OLD.purge_lease_expires_at_utc > now() THEN
        RAISE EXCEPTION 'ATTACHMENT_PURGE_IN_PROGRESS' USING ERRCODE = '23514';
      END IF;
    ELSIF OLD.purge_stage = 'requested' AND NEW.purge_stage = 'deleting' THEN
      IF NEW.purge_token IS NULL
         OR OLD.purge_lease_expires_at_utc IS NULL
         OR OLD.purge_lease_expires_at_utc <= now() THEN
        RAISE EXCEPTION 'ATTACHMENT_PURGE_LEASE_MISMATCH' USING ERRCODE = '23514';
      END IF;
    ELSIF NEW.purge_stage IS DISTINCT FROM OLD.purge_stage THEN
      RAISE EXCEPTION 'ATTACHMENT_INVALID_TRANSITION' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF (OLD.status = 'active' AND NEW.status = 'archived')
     OR (OLD.status = 'archived' AND NEW.status = 'purge_pending')
     OR (OLD.status = 'purge_pending' AND NEW.status = 'archived') THEN
    IF public.fn_m49_target_is_final(OLD.accounting_entity_id, OLD.target_table, OLD.target_id) IS DISTINCT FROM FALSE THEN
      RAISE EXCEPTION 'ATTACHMENT_TARGET_FINAL' USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE UPDATE ON TABLE public.document_attachments FROM mizan_app;
GRANT UPDATE (
  status,
  version,
  archived_at_utc,
  archived_by_user_id,
  purge_after_utc,
  purge_stage,
  purge_requested_at_utc,
  purge_requested_by_user_id,
  purge_request_idempotency_key,
  purge_request_hash,
  purge_token,
  purge_lease_expires_at_utc
) ON TABLE public.document_attachments TO mizan_app;

-- D2: Block finalizing any of the 7 target tables while an attachment is purge_pending
CREATE FUNCTION public.fn_m49_guard_target_finalization()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_final TEXT[];
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  v_final := CASE TG_TABLE_NAME
    WHEN 'sales_invoices' THEN ARRAY['posted', 'reversed']
    WHEN 'supplier_invoices' THEN ARRAY['posted', 'reversed']
    WHEN 'sales_orders' THEN ARRAY['fulfilled', 'cancelled']
    WHEN 'purchase_orders' THEN ARRAY['received', 'cancelled']
    WHEN 'expenses' THEN ARRAY['posted', 'rejected']
    WHEN 'work_orders' THEN ARRAY['completed', 'cancelled']
    WHEN 'projects' THEN ARRAY['completed', 'cancelled']
  END;

  IF v_final IS NOT NULL AND NEW.status::text = ANY (v_final) THEN
    IF EXISTS (
      SELECT 1
        FROM public.document_attachments a
       WHERE a.accounting_entity_id = NEW.accounting_entity_id
         AND a.target_table = TG_TABLE_NAME
         AND a.target_id = NEW.id
         AND a.status = 'purge_pending'
    ) THEN
      RAISE EXCEPTION 'ATTACHMENT_PURGE_PENDING' USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DO $m49_target_guards$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'sales_invoices', 'supplier_invoices', 'sales_orders',
    'purchase_orders', 'expenses', 'work_orders', 'projects'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER trg_m49_guard_target_finalization
         BEFORE UPDATE OF status ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.fn_m49_guard_target_finalization()',
      v_table
    );
  END LOOP;
END;
$m49_target_guards$;

-- Lease-token-verified reclaim function (runs as mizan_owner, NOSUPERUSER/NOBYPASSRLS)
CREATE FUNCTION public.fn_m49_reclaim_attachment_with_token(p_attachment_id UUID, p_purge_token UUID)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_ae UUID := public.fn_current_ae_id();
  v_actor UUID := public.fn_current_principal_id();
  a public.document_attachments%ROWTYPE;
  v_used BIGINT;
  v_after BIGINT;
  v_release BIGINT := 0;
BEGIN
  IF v_ae IS NULL OR v_actor IS NULL THEN
    RAISE EXCEPTION 'ATTACHMENT_CONTEXT_REQUIRED' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.accounting_entity_memberships m
     WHERE m.accounting_entity_id = v_ae AND m.principal_id = v_actor
       AND m.status = 'active' AND m.role_code IN ('owner', 'admin')
  ) THEN
    RAISE EXCEPTION 'ATTACHMENT_PURGE_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('w0a_quota:' || v_ae::text, 0));

  SELECT * INTO a FROM public.document_attachments
   WHERE accounting_entity_id = v_ae AND id = p_attachment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATTACHMENT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF a.status <> 'purge_pending' OR a.quota_reclaimed_at_utc IS NOT NULL THEN
    RAISE EXCEPTION 'ATTACHMENT_NOT_RECLAIMABLE' USING ERRCODE = '23514';
  END IF;
  IF p_purge_token IS NULL OR a.purge_token IS DISTINCT FROM p_purge_token THEN
    RAISE EXCEPTION 'ATTACHMENT_PURGE_LEASE_MISMATCH' USING ERRCODE = '23514';
  END IF;
  IF a.purge_lease_expires_at_utc IS NULL OR a.purge_lease_expires_at_utc <= now() THEN
    RAISE EXCEPTION 'ATTACHMENT_PURGE_LEASE_EXPIRED' USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.quota_usage_ledger l
     WHERE l.accounting_entity_id = v_ae AND l.resource_type = 'STORAGE_BYTES'
       AND l.operation_type = 'CONSUME' AND l.reference_document_type = 'document_attachment'
       AND l.reference_document_id = a.id AND l.delta_amount = a.size_bytes
  ) THEN
    SELECT q.used_storage_bytes INTO v_used FROM public.entity_quotas q
     WHERE q.accounting_entity_id = v_ae FOR UPDATE;
    v_release := LEAST(a.size_bytes, COALESCE(v_used, 0));
    IF v_release > 0 THEN
      v_after := v_used - v_release;
      INSERT INTO public.quota_usage_ledger (
        accounting_entity_id, resource_type, delta_amount, balance_after, operation_type,
        idempotency_key, actor_principal_id, reference_document_type, reference_document_id)
      VALUES (v_ae, 'STORAGE_BYTES', -v_release, v_after, 'RELEASE',
        'attachment-reclaim:' || a.id::text, v_actor, 'document_attachment', a.id);
      UPDATE public.entity_quotas
         SET used_storage_bytes = v_after, updated_at_utc = now()
       WHERE accounting_entity_id = v_ae;
    END IF;
  END IF;

  UPDATE public.document_attachments
     SET status = 'purged', version = version + 1, purged_at_utc = now(),
         purged_by_user_id = v_actor, quota_reclaimed_at_utc = now(),
         purge_stage = NULL, purge_token = NULL, purge_lease_expires_at_utc = NULL
   WHERE accounting_entity_id = v_ae AND id = a.id;

  RETURN v_release;
END;
$$;

GRANT CREATE ON SCHEMA public TO mizan_owner;
ALTER FUNCTION public.fn_m49_reclaim_attachment_with_token(UUID, UUID) OWNER TO mizan_owner;
REVOKE CREATE ON SCHEMA public FROM mizan_owner;
GRANT UPDATE (status, version, purged_at_utc, purged_by_user_id, quota_reclaimed_at_utc, purge_stage, purge_token, purge_lease_expires_at_utc)
  ON public.document_attachments TO mizan_owner;

DO $m49_token_acl$
DECLARE
  v_migration_role name := current_user;
BEGIN
  EXECUTE 'SET LOCAL ROLE mizan_owner';
  EXECUTE 'REVOKE ALL ON FUNCTION public.fn_m49_reclaim_attachment_with_token(UUID, UUID) FROM PUBLIC';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.fn_m49_reclaim_attachment_with_token(UUID, UUID) TO mizan_app';
  EXECUTE format('SET LOCAL ROLE %I', v_migration_role);
END
$m49_token_acl$;

-- Retire the 0040 reclaim channel: it bypassed the durable purge lifecycle and lease token.
DO $m49_legacy_reclaim_acl$
DECLARE
  v_migration_role name := current_user;
BEGIN
  EXECUTE 'SET LOCAL ROLE mizan_owner';
  EXECUTE 'REVOKE ALL ON FUNCTION public.fn_m49_reclaim_attachment(UUID) FROM mizan_app';
  EXECUTE format('SET LOCAL ROLE %I', v_migration_role);
END
$m49_legacy_reclaim_acl$;

-- -----------------------------------------------------------------------------
-- M47: Statement-level global tree lock + active parent guard + site_id guards
-- -----------------------------------------------------------------------------
-- Site trees never cross entities, so entity writers only share the global lock;
-- context-less maintenance takes it exclusively.
-- Lock order: w0a_quota -> m47_site_tree:global -> m47_site_tree:<entity> -> rows.
CREATE FUNCTION public.fn_m47_lock_site_tree()
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_ae UUID := public.fn_current_ae_id();
BEGIN
  IF v_ae IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('m47_site_tree:global', 0));
  ELSE
    PERFORM pg_advisory_xact_lock_shared(hashtextextended('m47_site_tree:global', 0));
    PERFORM pg_advisory_xact_lock(hashtextextended('m47_site_tree:' || v_ae::text, 0));
  END IF;
END;
$$;

CREATE FUNCTION public.fn_m47_lock_site_tree_statement()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM public.fn_m47_lock_site_tree();
  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_m47_lock_site_tree_stmt
  BEFORE INSERT OR UPDATE OR DELETE ON public.sites
  FOR EACH STATEMENT EXECUTE FUNCTION public.fn_m47_lock_site_tree_statement();

CREATE OR REPLACE FUNCTION public.fn_m47_guard_site()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_parent_active BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'SITE_DELETE_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  -- A site with active children cannot be deactivated, whatever the SQL path.
  -- The statement-level tree lock serializes this check against child writes.
  IF TG_OP = 'UPDATE' AND OLD.is_active = TRUE AND NEW.is_active = FALSE
     AND EXISTS (
       SELECT 1 FROM public.sites c
        WHERE c.accounting_entity_id = OLD.accounting_entity_id
          AND c.parent_site_id = OLD.id
          AND c.is_active = TRUE
     ) THEN
    RAISE EXCEPTION 'SITE_HAS_ACTIVE_CHILDREN' USING ERRCODE = '23514';
  END IF;

  IF NEW.parent_site_id IS NOT NULL
     AND (TG_OP = 'INSERT'
          OR NEW.parent_site_id IS DISTINCT FROM OLD.parent_site_id
          OR (NEW.is_active = TRUE AND OLD.is_active = FALSE)) THEN
    SELECT s.is_active INTO v_parent_active
      FROM public.sites s
     WHERE s.accounting_entity_id = NEW.accounting_entity_id
       AND s.id = NEW.parent_site_id
     FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'SITE_PARENT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
    IF v_parent_active IS DISTINCT FROM TRUE THEN
      RAISE EXCEPTION 'SITE_PARENT_INACTIVE' USING ERRCODE = '23514';
    END IF;

    IF EXISTS (
      WITH RECURSIVE ancestors(id, parent_site_id) AS (
        SELECT s.id, s.parent_site_id FROM public.sites s
         WHERE s.accounting_entity_id = NEW.accounting_entity_id AND s.id = NEW.parent_site_id
        UNION
        SELECT s.id, s.parent_site_id FROM public.sites s
          JOIN ancestors a ON s.id = a.parent_site_id
         WHERE s.accounting_entity_id = NEW.accounting_entity_id
      )
      SELECT 1 FROM ancestors WHERE id = NEW.id
    ) THEN
      RAISE EXCEPTION 'SITE_HIERARCHY_CYCLE' USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE FUNCTION public.fn_m47_guard_active_site_assignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_active BOOLEAN;
BEGIN
  IF NEW.site_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.site_id IS NOT DISTINCT FROM OLD.site_id THEN
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'configuration_entries' AND NEW.accounting_entity_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT s.is_active INTO v_active
    FROM public.sites s
   WHERE s.accounting_entity_id = NEW.accounting_entity_id
     AND s.id = NEW.site_id
   FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SITE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_active IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'SITE_INACTIVE' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

GRANT CREATE ON SCHEMA public TO mizan_owner;
ALTER FUNCTION public.fn_m47_guard_site() OWNER TO mizan_owner;
ALTER FUNCTION public.fn_m47_guard_active_site_assignment() OWNER TO mizan_owner;
REVOKE CREATE ON SCHEMA public FROM mizan_owner;
GRANT SELECT, UPDATE (id) ON public.sites TO mizan_owner;

DO $m47_site_guard_acl$
DECLARE
  v_migration_role name := current_user;
BEGIN
  EXECUTE 'SET LOCAL ROLE mizan_owner';
  EXECUTE 'REVOKE ALL ON FUNCTION public.fn_m47_guard_site() FROM PUBLIC';
  EXECUTE 'REVOKE ALL ON FUNCTION public.fn_m47_guard_active_site_assignment() FROM PUBLIC';
  EXECUTE format('SET LOCAL ROLE %I', v_migration_role);
END
$m47_site_guard_acl$;

-- Guard triggers only read and row-lock sites (FOR SHARE needs an UPDATE policy);
-- mizan_owner can never write a site row through these policies.
CREATE POLICY p_m47_site_guard_owner_select ON public.sites
  FOR SELECT TO mizan_owner
  USING (accounting_entity_id = public.fn_current_ae_id() OR public.fn_current_ae_id() IS NULL);
CREATE POLICY p_m47_site_guard_owner_lock ON public.sites
  FOR UPDATE TO mizan_owner
  USING (accounting_entity_id = public.fn_current_ae_id() OR public.fn_current_ae_id() IS NULL)
  WITH CHECK (FALSE);

DO $m47_site_assignment_guards$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'bank_accounts',
    'bank_reconciliation_sessions',
    'cash_accounts',
    'cash_receipt_drafts',
    'cash_receipts',
    'configuration_entries',
    'debit_notes',
    'expenses',
    'fixed_assets',
    'goods_receipts',
    'journal_drafts',
    'journal_entries',
    'payments',
    'pos_sessions',
    'purchase_returns',
    'sales_invoices',
    'sales_returns',
    'stock_adjustments',
    'supplier_invoices',
    'treasury_transfers',
    'warehouses',
    'work_orders'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER trg_m47_guard_active_site_assignment
         BEFORE INSERT OR UPDATE OF site_id ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.fn_m47_guard_active_site_assignment()',
      v_table
    );
  END LOOP;
END;
$m47_site_assignment_guards$;
