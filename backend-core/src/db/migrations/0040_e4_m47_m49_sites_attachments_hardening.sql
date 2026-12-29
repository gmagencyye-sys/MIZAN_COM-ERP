-- =============================================================================
-- MIZAN ERP — Forward-only Migration 0040: E4 M47 Sites + M49 Attachments
-- Existing tables only. No public table is created; FORCE RLS remains 152.
-- No existing row is updated or deleted.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- M47: sites
-- -----------------------------------------------------------------------------
ALTER TABLE public.sites
  ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  ADD COLUMN updated_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN deactivated_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN deactivated_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD CONSTRAINT chk_sites_parent_not_self CHECK (parent_site_id IS NULL OR parent_site_id <> id),
  ADD CONSTRAINT chk_sites_main_is_active CHECK (NOT is_main OR is_active);

-- The composite (accounting_entity_id, parent_site_id) FK already exists since 0001.
CREATE UNIQUE INDEX uq_sites_one_main_per_entity
  ON public.sites (accounting_entity_id) WHERE is_main;

CREATE FUNCTION public.fn_m47_guard_site()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'SITE_DELETE_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF NEW.parent_site_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.parent_site_id IS DISTINCT FROM OLD.parent_site_id) THEN
    -- serialize re-parenting per entity so two writers cannot close a cycle together
    PERFORM pg_advisory_xact_lock(hashtextextended('m47_site_tree:' || NEW.accounting_entity_id::text, 0));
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

CREATE TRIGGER trg_m47_guard_site
  BEFORE INSERT OR UPDATE OR DELETE ON public.sites
  FOR EACH ROW EXECUTE FUNCTION public.fn_m47_guard_site();

REVOKE DELETE, TRUNCATE ON TABLE public.sites FROM PUBLIC, mizan_app, mizan_internal;

-- -----------------------------------------------------------------------------
-- M49: document_attachments
-- -----------------------------------------------------------------------------
ALTER TABLE public.document_attachments
  ADD COLUMN file_name TEXT NOT NULL DEFAULT 'attachment'
    CHECK (char_length(file_name) BETWEEN 1 AND 200),
  ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived', 'purged')),
  ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  ADD COLUMN archived_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN archived_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN purge_after_utc TIMESTAMPTZ NULL,
  ADD COLUMN purged_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN purged_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN quota_reclaimed_at_utc TIMESTAMPTZ NULL,
  ADD CONSTRAINT chk_attachment_target_table CHECK (target_table IN (
    'sales_invoices', 'supplier_invoices', 'sales_orders', 'purchase_orders',
    'expenses', 'work_orders', 'projects')),
  ADD CONSTRAINT chk_attachment_size CHECK (size_bytes <= 10485760),
  ADD CONSTRAINT chk_attachment_mime CHECK (mime_type IN (
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  ADD CONSTRAINT chk_attachment_sha256 CHECK (sha256_hex ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT chk_attachment_storage_key CHECK (
    storage_key LIKE 'private/%' AND storage_key NOT LIKE '%..%');

CREATE UNIQUE INDEX uq_document_attachments_storage_key
  ON public.document_attachments (storage_key);
CREATE INDEX idx_document_attachments_target
  ON public.document_attachments (accounting_entity_id, target_table, target_id, status);

-- TRUE = posted/final, FALSE = still open, NULL = no such document in this entity.
-- Locks the target row (FOR SHARE) so it cannot be posted while the caller acts.
CREATE FUNCTION public.fn_m49_target_is_final(p_ae UUID, p_table TEXT, p_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_status TEXT;
  v_final TEXT[];
BEGIN
  v_final := CASE p_table
    WHEN 'sales_invoices' THEN ARRAY['posted', 'reversed']
    WHEN 'supplier_invoices' THEN ARRAY['posted', 'reversed']
    WHEN 'sales_orders' THEN ARRAY['fulfilled', 'cancelled']
    WHEN 'purchase_orders' THEN ARRAY['received', 'cancelled']
    WHEN 'expenses' THEN ARRAY['posted', 'rejected']
    WHEN 'work_orders' THEN ARRAY['completed', 'cancelled']
    WHEN 'projects' THEN ARRAY['completed', 'cancelled']
  END;
  IF v_final IS NULL THEN
    RETURN NULL;
  END IF;
  -- The app transaction locks the target in assertTargetOpen before file deletion.
  -- The NOBYPASSRLS definer owner only reads the already-locked row; FOR SHARE would
  -- require UPDATE privilege on every target table, which this owner must not have.
  IF current_user IN ('mizan_app', 'mizan_internal') THEN
    EXECUTE format(
      'SELECT status::text FROM public.%I WHERE accounting_entity_id = $1 AND id = $2 FOR SHARE', p_table)
      INTO v_status USING p_ae, p_id;
  ELSE
    EXECUTE format(
      'SELECT status::text FROM public.%I WHERE accounting_entity_id = $1 AND id = $2', p_table)
      INTO v_status USING p_ae, p_id;
  END IF;
  IF v_status IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN v_status = ANY (v_final);
END;
$$;

CREATE FUNCTION public.fn_m49_guard_attachment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ATTACHMENT_DELETE_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'active' OR NEW.quota_reclaimed_at_utc IS NOT NULL OR NEW.purged_at_utc IS NOT NULL THEN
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
  IF NOT ((OLD.status = 'active' AND NEW.status = 'archived')
       OR (OLD.status = 'archived' AND NEW.status = 'purged')) THEN
    RAISE EXCEPTION 'ATTACHMENT_INVALID_TRANSITION' USING ERRCODE = '23514';
  END IF;
  -- purged/reclaimed may only be written by fn_m49_reclaim_attachment (runs as owner)
  IF current_user IN ('mizan_app', 'mizan_internal')
     AND (NEW.status = 'purged' OR NEW.quota_reclaimed_at_utc IS NOT NULL
          OR NEW.purged_at_utc IS NOT NULL OR NEW.purged_by_user_id IS NOT NULL) THEN
    RAISE EXCEPTION 'ATTACHMENT_PURGE_REQUIRES_RECLAIM_FUNCTION' USING ERRCODE = '42501';
  END IF;
  IF public.fn_m49_target_is_final(OLD.accounting_entity_id, OLD.target_table, OLD.target_id) IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'ATTACHMENT_TARGET_FINAL' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_m49_guard_attachment
  BEFORE INSERT OR UPDATE OR DELETE ON public.document_attachments
  FOR EACH ROW EXECUTE FUNCTION public.fn_m49_guard_attachment();

REVOKE DELETE, TRUNCATE ON TABLE public.document_attachments FROM PUBLIC, mizan_app, mizan_internal;

-- The definer is deliberately the dedicated NOSUPERUSER/NOBYPASSRLS owner role.
-- Its membership visibility is limited to the active accounting entity only.
CREATE POLICY p_m49_owner_membership_read
  ON public.accounting_entity_memberships FOR SELECT TO mizan_owner
  USING (accounting_entity_id = (SELECT public.fn_current_ae_id()));
CREATE POLICY p_m49_owner_attachment_select
  ON public.document_attachments FOR SELECT TO mizan_owner
  USING (accounting_entity_id = (SELECT public.fn_current_ae_id()));
CREATE POLICY p_m49_owner_attachment_update
  ON public.document_attachments FOR UPDATE TO mizan_owner
  USING (accounting_entity_id = (SELECT public.fn_current_ae_id()))
  WITH CHECK (accounting_entity_id = (SELECT public.fn_current_ae_id()));

CREATE POLICY p_m49_owner_quota_select
  ON public.entity_quotas FOR SELECT TO mizan_owner
  USING (accounting_entity_id = (SELECT public.fn_current_ae_id()));
CREATE POLICY p_m49_owner_quota_update
  ON public.entity_quotas FOR UPDATE TO mizan_owner
  USING (accounting_entity_id = (SELECT public.fn_current_ae_id()))
  WITH CHECK (accounting_entity_id = (SELECT public.fn_current_ae_id()));

CREATE POLICY p_m49_owner_quota_ledger_select
  ON public.quota_usage_ledger FOR SELECT TO mizan_owner
  USING (accounting_entity_id = (SELECT public.fn_current_ae_id()));
CREATE POLICY p_m49_owner_quota_ledger_insert
  ON public.quota_usage_ledger FOR INSERT TO mizan_owner
  WITH CHECK (accounting_entity_id = (SELECT public.fn_current_ae_id()));

-- Final-state guards read only the target header; keep that visibility tenant-scoped.
DO $m49_owner_target_read$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'sales_invoices', 'supplier_invoices', 'sales_orders',
    'purchase_orders', 'expenses', 'work_orders', 'projects'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY p_m49_owner_target_read ON public.%I FOR SELECT TO mizan_owner
         USING (accounting_entity_id = (SELECT public.fn_current_ae_id()))',
      v_table
    );
  END LOOP;
END;
$m49_owner_target_read$;

-- Narrow reclaim channel above the 0033 monotonic/consume-only guards.
-- The caller must already have destroyed the physical file.
-- It releases only bytes that were charged for this attachment, exactly once.
CREATE FUNCTION public.fn_m49_reclaim_attachment(p_attachment_id UUID)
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
  IF a.status <> 'archived' OR a.quota_reclaimed_at_utc IS NOT NULL THEN
    RAISE EXCEPTION 'ATTACHMENT_NOT_RECLAIMABLE' USING ERRCODE = '23514';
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
         purged_by_user_id = v_actor, quota_reclaimed_at_utc = now()
   WHERE accounting_entity_id = v_ae AND id = a.id;

  RETURN v_release;
END;
$$;

-- Never leave the privileged quota-reclaim function owned by the migration superuser.
-- The dedicated owner is NOSUPERUSER + NOBYPASSRLS; FORCE RLS remains in force.
-- Grant CREATE only for the ownership transfer; mizan_owner remains non-schema-owner.
GRANT CREATE ON SCHEMA public TO mizan_owner;
ALTER FUNCTION public.fn_m49_reclaim_attachment(UUID) OWNER TO mizan_owner;
REVOKE CREATE ON SCHEMA public FROM mizan_owner;
GRANT EXECUTE ON FUNCTION public.fn_ctx_claims() TO mizan_owner;
GRANT EXECUTE ON FUNCTION public.fn_current_ae_id() TO mizan_owner;
GRANT EXECUTE ON FUNCTION public.fn_current_principal_id() TO mizan_owner;
GRANT SELECT ON public.accounting_entity_memberships,
                public.document_attachments,
                public.entity_quotas,
                public.quota_usage_ledger,
                public.sales_invoices,
                public.supplier_invoices,
                public.sales_orders,
                public.purchase_orders,
                public.expenses,
                public.work_orders,
                public.projects TO mizan_owner;
GRANT UPDATE (status, version, purged_at_utc, purged_by_user_id, quota_reclaimed_at_utc)
  ON public.document_attachments TO mizan_owner;
GRANT UPDATE (used_storage_bytes, updated_at_utc)
  ON public.entity_quotas TO mizan_owner;
GRANT INSERT ON public.quota_usage_ledger TO mizan_owner;

-- Apply the function ACL as its dedicated owner, then restore the exact
-- invoker role before pg-migrator records this migration in schema_migrations.
-- Leaving SET LOCAL ROLE mizan_owner active until COMMIT would make that
-- tracker INSERT run as mizan_owner and fail under least privilege.
DO $m49_function_acl$
DECLARE
  v_migration_role name := current_user;
BEGIN
  EXECUTE 'SET LOCAL ROLE mizan_owner';
  EXECUTE 'REVOKE ALL ON FUNCTION public.fn_m49_reclaim_attachment(UUID) FROM PUBLIC';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.fn_m49_reclaim_attachment(UUID) TO mizan_app';
  EXECUTE format('SET LOCAL ROLE %I', v_migration_role);
END
$m49_function_acl$;
