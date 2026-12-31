-- M50 registry state is a forward-only overlay; historical migration 0023 remains immutable.
-- The registry has FORCE RLS with a SELECT-only policy, so a NOBYPASSRLS owner needs NO FORCE for this UPDATE.
ALTER TABLE public.universal_modules_registry NO FORCE ROW LEVEL SECURITY;
DO $$
DECLARE v_updated integer;
BEGIN
  UPDATE public.universal_modules_registry
     SET is_implemented = true
   WHERE module_code = 'M50' AND is_implemented = false;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 AND NOT EXISTS (
    SELECT 1 FROM public.universal_modules_registry WHERE module_code = 'M50' AND is_implemented = true
  ) THEN
    RAISE EXCEPTION 'M50_REGISTRY_IMPLEMENTATION_OVERLAY_FAILED: expected exactly one M50 registry row';
  END IF;
END $$;
ALTER TABLE public.universal_modules_registry FORCE ROW LEVEL SECURITY;

-- MIZAN ERP — Forward-only Migration 0041: M50 approval workflow hardening
-- Extends existing tenant tables only. No new public tables; FORCE RLS count remains 152.

ALTER TABLE public.approval_workflows
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS updated_at_utc timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_by_user_id uuid NULL REFERENCES public.principals(id);

ALTER TABLE public.approval_workflows ALTER COLUMN is_active SET DEFAULT false;
ALTER TABLE public.approval_workflows
  ADD CONSTRAINT uq_approval_workflows_ae_id UNIQUE (accounting_entity_id, id);

ALTER TABLE public.approval_workflows
  ADD CONSTRAINT chk_approval_workflows_version CHECK (version >= 1),
  ADD CONSTRAINT chk_approval_workflows_min_amount CHECK (min_amount_minor >= 0),
  ADD CONSTRAINT chk_approval_workflows_document_kind CHECK (
    document_kind IN (
      'supplier_invoice','supplier_payment','stock_transfer','expense_claim',
      'depreciation_run','fx_revaluation','remittance_change_request','exchange_rate_proposal'
    )
  );

CREATE UNIQUE INDEX uq_approval_workflows_active_threshold
  ON public.approval_workflows(accounting_entity_id, document_kind, min_amount_minor)
  WHERE is_active = true;

ALTER TABLE public.approval_steps
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS updated_at_utc timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_by_user_id uuid NULL REFERENCES public.principals(id);

ALTER TABLE public.approval_steps
  ADD CONSTRAINT fk_approval_steps_ae_workflow
  FOREIGN KEY (accounting_entity_id, workflow_id)
  REFERENCES public.approval_workflows(accounting_entity_id, id),
  ADD CONSTRAINT chk_approval_steps_required_role CHECK (required_role_code IN ('owner','admin')),
  ADD CONSTRAINT chk_approval_steps_version CHECK (version >= 1),
  ADD CONSTRAINT uq_approval_steps_ae_workflow_order UNIQUE (accounting_entity_id, workflow_id, step_order);

ALTER TABLE public.approval_instances
  ADD COLUMN IF NOT EXISTS workflow_id uuid NULL,
  ADD COLUMN IF NOT EXISTS chain_id uuid NULL,
  ADD COLUMN IF NOT EXISTS step_order integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS total_steps integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS required_role_code text NULL,
  ADD COLUMN IF NOT EXISTS snapshot_amount_base_minor bigint NULL,
  ADD COLUMN IF NOT EXISTS snapshot_document_version bigint NULL,
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

ALTER TABLE public.approval_instances
  ADD CONSTRAINT fk_approval_instances_ae_workflow
  FOREIGN KEY (accounting_entity_id, workflow_id)
  REFERENCES public.approval_workflows(accounting_entity_id, id),
  ADD CONSTRAINT chk_approval_instances_step_bounds
  CHECK (step_order >= 1 AND total_steps >= 1 AND step_order <= total_steps),
  ADD CONSTRAINT chk_approval_instances_version CHECK (version >= 1),
  ADD CONSTRAINT chk_approval_instances_workflow_chain
  CHECK (workflow_id IS NULL OR (chain_id IS NOT NULL AND required_role_code IS NOT NULL));

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.approval_instances
    WHERE status = 'pending'
    GROUP BY accounting_entity_id, entity_table, entity_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'M50 migration blocked: duplicate pending approval_instances exist';
  END IF;
END
$$;

CREATE UNIQUE INDEX uq_approval_instances_one_pending_document
  ON public.approval_instances(accounting_entity_id, entity_table, entity_id)
  WHERE status = 'pending';

CREATE UNIQUE INDEX uq_approval_instances_chain_step
  ON public.approval_instances(accounting_entity_id, chain_id, step_order)
  WHERE chain_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.fn_m50_guard_workflow_step_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_ids uuid[];
BEGIN
  -- UPDATE checks both the old and the new parent, so a step cannot be re-parented out of a frozen workflow.
  IF TG_OP = 'INSERT' THEN v_ids := ARRAY[NEW.workflow_id];
  ELSIF TG_OP = 'DELETE' THEN v_ids := ARRAY[OLD.workflow_id];
  ELSE v_ids := ARRAY[OLD.workflow_id, NEW.workflow_id];
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.approval_workflows w WHERE w.id = ANY(v_ids) AND w.is_active = true
  ) OR EXISTS (
    SELECT 1 FROM public.approval_instances ai WHERE ai.workflow_id = ANY(v_ids)
  ) THEN
    RAISE EXCEPTION 'M50 workflow steps are immutable after activation or first use'
      USING ERRCODE = '55000';
  END IF;
  -- Same authority as workflow definitions: signed principal with an active owner/admin membership.
  IF EXISTS (
    SELECT 1 FROM unnest(CASE TG_OP
        WHEN 'INSERT' THEN ARRAY[NEW.accounting_entity_id]
        WHEN 'DELETE' THEN ARRAY[OLD.accounting_entity_id]
        ELSE ARRAY[OLD.accounting_entity_id, NEW.accounting_entity_id] END) AS t(ae_id)
    WHERE NOT EXISTS (SELECT 1 FROM public.accounting_entity_memberships m
      WHERE m.accounting_entity_id = t.ae_id AND m.principal_id = public.fn_current_principal_id()
        AND m.status = 'active' AND m.role_code IN ('owner','admin'))
  ) THEN
    RAISE EXCEPTION 'M50 workflow step changes require an authenticated owner or admin' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_m50_freeze_approval_steps
BEFORE INSERT OR UPDATE OR DELETE ON public.approval_steps
FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_workflow_step_mutation();

CREATE OR REPLACE FUNCTION public.fn_m50_reject_workflow_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'M50 approval workflows cannot be deleted'
    USING ERRCODE = '55000';
END
$$;

CREATE TRIGGER trg_m50_reject_approval_workflow_delete
BEFORE DELETE ON public.approval_workflows
FOR EACH ROW EXECUTE FUNCTION public.fn_m50_reject_workflow_delete();

-- Workflow rows are the trust source for document finalization. Identity comes only from the
-- HMAC-signed context (fn_current_principal_id), which mizan_app cannot forge via set_config.
CREATE OR REPLACE FUNCTION public.fn_m50_guard_resolved_approval_instance()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_actor uuid; v_doc_version bigint;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    IF OLD.status <> 'pending' THEN
      RAISE EXCEPTION 'M50 resolved approval instances are immutable' USING ERRCODE = '55000';
    END IF;
    IF TG_OP = 'DELETE' THEN
      IF OLD.workflow_id IS NOT NULL THEN
        RAISE EXCEPTION 'M50 pending approval stages cannot be deleted' USING ERRCODE = '55000';
      END IF;
      RETURN OLD;
    END IF;
    IF (OLD.workflow_id IS NOT NULL OR NEW.workflow_id IS NOT NULL) AND
       ROW(NEW.accounting_entity_id, NEW.entity_table, NEW.entity_id, NEW.maker_user_id, NEW.workflow_id,
           NEW.chain_id, NEW.step_order, NEW.total_steps, NEW.required_role_code,
           NEW.snapshot_amount_base_minor, NEW.snapshot_document_version)
       IS DISTINCT FROM
       ROW(OLD.accounting_entity_id, OLD.entity_table, OLD.entity_id, OLD.maker_user_id, OLD.workflow_id,
           OLD.chain_id, OLD.step_order, OLD.total_steps, OLD.required_role_code,
           OLD.snapshot_amount_base_minor, OLD.snapshot_document_version) THEN
      RAISE EXCEPTION 'M50 approval stage identity is immutable' USING ERRCODE = '55000';
    END IF;
  END IF;
  IF NEW.workflow_id IS NULL THEN RETURN NEW; END IF;
  v_actor := public.fn_current_principal_id();
  -- D7: the live document version, read by the database itself.
  EXECUTE format('SELECT (to_jsonb(d)->>''version'')::bigint FROM public.%I d WHERE d.accounting_entity_id = $1 AND d.id = $2', NEW.entity_table)
    INTO v_doc_version USING NEW.accounting_entity_id, NEW.entity_id;

  IF TG_OP = 'INSERT' THEN
    IF NEW.snapshot_document_version IS DISTINCT FROM v_doc_version THEN
      RAISE EXCEPTION 'M50 approval snapshot does not match the document version' USING ERRCODE = '23514';
    END IF;
    IF NEW.status <> 'pending' OR NEW.checker_user_id IS NOT NULL THEN
      RAISE EXCEPTION 'M50 approval stages must start pending' USING ERRCODE = '23514';
    END IF;
    IF NEW.total_steps <> (SELECT count(*) FROM public.approval_steps s
          WHERE s.accounting_entity_id = NEW.accounting_entity_id AND s.workflow_id = NEW.workflow_id)
       OR NOT EXISTS (SELECT 1 FROM public.approval_steps s
          WHERE s.accounting_entity_id = NEW.accounting_entity_id AND s.workflow_id = NEW.workflow_id
            AND s.step_order = NEW.step_order AND s.required_role_code = NEW.required_role_code)
       OR NOT EXISTS (SELECT 1 FROM public.approval_workflows w
          WHERE w.accounting_entity_id = NEW.accounting_entity_id AND w.id = NEW.workflow_id
            AND (NEW.step_order > 1 OR w.is_active)
            AND w.document_kind = CASE NEW.entity_table
              WHEN 'supplier_invoices' THEN 'supplier_invoice' WHEN 'payments' THEN 'supplier_payment'
              WHEN 'stock_transfers' THEN 'stock_transfer' WHEN 'expenses' THEN 'expense_claim'
              WHEN 'depreciation_runs' THEN 'depreciation_run' WHEN 'fx_revaluation_batches' THEN 'fx_revaluation'
              WHEN 'supplier_remittance_change_requests' THEN 'remittance_change_request'
              WHEN 'exchange_rate_proposals' THEN 'exchange_rate_proposal' END) THEN
      RAISE EXCEPTION 'M50 approval stage does not match its workflow' USING ERRCODE = '23514';
    END IF;
    IF NEW.step_order = 1 AND NEW.maker_user_id IS DISTINCT FROM v_actor THEN
      RAISE EXCEPTION 'M50 maker must be the authenticated submitter' USING ERRCODE = '23514';
    END IF;
    IF NEW.step_order > 1 AND NOT EXISTS (SELECT 1 FROM public.approval_instances p
         WHERE p.accounting_entity_id = NEW.accounting_entity_id AND p.chain_id = NEW.chain_id
           AND p.step_order = NEW.step_order - 1 AND p.status = 'approved' AND p.workflow_id = NEW.workflow_id
           AND p.entity_table = NEW.entity_table AND p.entity_id = NEW.entity_id
           AND p.maker_user_id = NEW.maker_user_id
           AND p.snapshot_document_version IS NOT DISTINCT FROM NEW.snapshot_document_version
           AND p.snapshot_amount_base_minor IS NOT DISTINCT FROM NEW.snapshot_amount_base_minor) THEN
      RAISE EXCEPTION 'M50 next stage requires the previous stage approval' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status = 'pending' THEN RETURN NEW; END IF;
  -- A stale stage can only be retired, which frees the document for a new chain from stage one.
  IF NEW.status = 'expired' THEN
    IF NEW.checker_user_id IS NOT NULL OR v_actor IS NULL
       OR OLD.snapshot_document_version IS NOT DISTINCT FROM v_doc_version THEN
      RAISE EXCEPTION 'M50 only stale approval stages can expire' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.snapshot_document_version IS DISTINCT FROM v_doc_version THEN
    RAISE EXCEPTION 'M50 approval snapshot is stale' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'rejected' AND NEW.entity_table NOT IN ('expenses','supplier_remittance_change_requests','exchange_rate_proposals') THEN
    RAISE EXCEPTION 'M50 rejection is not supported for this document type' USING ERRCODE = '23514';
  END IF;
  IF NEW.checker_user_id IS NULL OR NEW.checker_user_id = NEW.maker_user_id THEN
    RAISE EXCEPTION 'M50 resolution requires a checker distinct from the maker' USING ERRCODE = '23514';
  END IF;
  IF NEW.checker_user_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'M50 checker must be the authenticated principal' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.accounting_entity_memberships m
       WHERE m.accounting_entity_id = NEW.accounting_entity_id AND m.principal_id = v_actor
         AND m.status = 'active' AND m.role_code = NEW.required_role_code) THEN
    RAISE EXCEPTION 'M50 checker lacks the required stage role' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.approval_instances p
       WHERE p.accounting_entity_id = NEW.accounting_entity_id AND p.chain_id = NEW.chain_id
         AND p.id <> NEW.id AND p.checker_user_id = v_actor) THEN
    RAISE EXCEPTION 'M50 each stage requires a different approver' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_m50_immutable_resolved_approval_instance
BEFORE INSERT OR UPDATE OR DELETE ON public.approval_instances
FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_resolved_approval_instance();

-- approval_steps keeps DELETE: the service rewrites an inactive, unused definition; the freeze trigger covers the rest.
REVOKE DELETE ON public.approval_workflows FROM mizan_app;

-- Direct DML on workflow definitions obeys the same invariants as the service layer.
CREATE OR REPLACE FUNCTION public.fn_m50_guard_workflow_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_actor uuid; v_steps integer; v_owner_need integer; v_admin_need integer; v_owners integer; v_admins integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_active OR NEW.version <> 1 THEN
      RAISE EXCEPTION 'M50 workflows must be created inactive at version 1' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NEW.id <> OLD.id OR NEW.accounting_entity_id <> OLD.accounting_entity_id THEN
      RAISE EXCEPTION 'M50 workflow identity is immutable' USING ERRCODE = '55000';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'M50 workflow changes require the next version' USING ERRCODE = '23514';
    END IF;
    IF (OLD.is_active OR EXISTS (SELECT 1 FROM public.approval_instances ai
          WHERE ai.accounting_entity_id = OLD.accounting_entity_id AND ai.workflow_id = OLD.id))
       AND ROW(NEW.workflow_code, NEW.document_kind, NEW.min_amount_minor)
           IS DISTINCT FROM ROW(OLD.workflow_code, OLD.document_kind, OLD.min_amount_minor) THEN
      RAISE EXCEPTION 'M50 active or used workflow definitions are immutable' USING ERRCODE = '55000';
    END IF;
  END IF;

  v_actor := public.fn_current_principal_id();
  IF v_actor IS NULL OR NOT EXISTS (SELECT 1 FROM public.accounting_entity_memberships m
       WHERE m.accounting_entity_id = NEW.accounting_entity_id AND m.principal_id = v_actor
         AND m.status = 'active' AND m.role_code IN ('owner','admin')) THEN
    RAISE EXCEPTION 'M50 workflow changes require an authenticated owner or admin' USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.is_active AND NOT OLD.is_active THEN
    SELECT count(*), count(*) FILTER (WHERE s.required_role_code = 'owner'),
           count(*) FILTER (WHERE s.required_role_code = 'admin')
      INTO v_steps, v_owner_need, v_admin_need
      FROM public.approval_steps s
     WHERE s.accounting_entity_id = NEW.accounting_entity_id AND s.workflow_id = NEW.id;
    SELECT count(*) FILTER (WHERE m.role_code = 'owner'), count(*) FILTER (WHERE m.role_code = 'admin')
      INTO v_owners, v_admins
      FROM public.accounting_entity_memberships m JOIN public.principals p ON p.id = m.principal_id
     WHERE m.accounting_entity_id = NEW.accounting_entity_id AND m.status = 'active' AND p.status = 'active';
    IF v_steps = 0 OR v_owners < v_owner_need OR v_admins < v_admin_need OR v_owners + v_admins < v_steps THEN
      RAISE EXCEPTION 'M50 activation requires enough eligible approvers for every stage' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_m50_guard_approval_workflow
BEFORE INSERT OR UPDATE ON public.approval_workflows
FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_workflow_mutation();

-- Every workflow definition change is audited in the same statement, whatever the write path.
CREATE OR REPLACE FUNCTION public.fn_m50_audit_workflow()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_action text; v_summary text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_action := 'approval_workflow.created'; v_summary := 'Created M50 approval workflow';
  ELSIF NEW.is_active AND NOT OLD.is_active THEN
    v_action := 'approval_workflow.activated'; v_summary := 'Activated M50 approval workflow';
  ELSIF OLD.is_active AND NOT NEW.is_active THEN
    v_action := 'approval_workflow.deactivated'; v_summary := 'Deactivated M50 approval workflow for new submissions';
  ELSE
    v_action := 'approval_workflow.updated'; v_summary := 'Updated M50 approval workflow';
  END IF;
  PERFORM public.fn_append_audit_log(NEW.accounting_entity_id, NULL, public.fn_current_principal_id(), '', '',
    v_action, 'approval_workflows', NEW.id, NEW.workflow_code, v_summary, 'db-trigger:m50');
  RETURN NULL;
END
$$;

CREATE TRIGGER trg_m50_audit_approval_workflow
AFTER INSERT OR UPDATE ON public.approval_workflows
FOR EACH ROW EXECUTE FUNCTION public.fn_m50_audit_workflow();

CREATE OR REPLACE FUNCTION public.fn_m50_audit_workflow_step()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_row public.approval_steps; v_actor uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN v_row := OLD; ELSE v_row := NEW; END IF;
  v_actor := public.fn_current_principal_id();
  IF v_actor IS NULL THEN
    IF current_user = 'mizan_app' THEN
      RAISE EXCEPTION 'M50 workflow step changes require an authenticated principal' USING ERRCODE = '42501';
    END IF;
    RETURN NULL; -- owner-level maintenance has no signed principal to attribute
  END IF;
  PERFORM public.fn_append_audit_log(v_row.accounting_entity_id, NULL, v_actor, '', '',
    'approval_workflow.step_' || lower(TG_OP), 'approval_steps', v_row.id,
    left(v_row.workflow_id::text, 8),
    'M50 workflow step ' || v_row.step_order || ' ' || lower(TG_OP) || ' (' || v_row.required_role_code || ')',
    'db-trigger:m50');
  RETURN NULL;
END
$$;

CREATE TRIGGER trg_m50_audit_approval_step
AFTER INSERT OR UPDATE OR DELETE ON public.approval_steps
FOR EACH ROW EXECUTE FUNCTION public.fn_m50_audit_workflow_step();

-- D8: every chain-stage outcome is audited in the same statement, whatever the write path.
CREATE OR REPLACE FUNCTION public.fn_m50_audit_stage_outcome()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_doc jsonb;
BEGIN
  EXECUTE format('SELECT to_jsonb(d) FROM public.%I d WHERE d.accounting_entity_id = $1 AND d.id = $2', NEW.entity_table)
    INTO v_doc USING NEW.accounting_entity_id, NEW.entity_id;
  -- actor name and role are resolved inside fn_append_audit_log from the signed principal
  PERFORM public.fn_append_audit_log(NEW.accounting_entity_id, NULL, public.fn_current_principal_id(), '', '',
    'approval.' || NEW.status, 'approval_instances', NEW.id,
    COALESCE(v_doc->>'document_number', left(NEW.entity_id::text, 8)),
    'Approval ' || NEW.status || ' for ' || NEW.entity_table || ' stage ' || NEW.step_order || '/' || NEW.total_steps
      || COALESCE(' amount_base_minor=' || NEW.snapshot_amount_base_minor, '')
      || COALESCE(': ' || NEW.decision_note, ''),
    'db-trigger:m50');
  RETURN NULL;
END
$$;

CREATE TRIGGER trg_m50_audit_approval_stage
AFTER UPDATE ON public.approval_instances
FOR EACH ROW WHEN (OLD.status = 'pending' AND NEW.status <> 'pending' AND NEW.workflow_id IS NOT NULL)
EXECUTE FUNCTION public.fn_m50_audit_stage_outcome();

-- Threshold amount only: FX revaluation compares the magnitude of the net gain or loss (Owner decision).
-- Stored amounts, snapshots and postings keep their sign. numeric avoids overflow at the bigint minimum.
CREATE OR REPLACE FUNCTION public.fn_m50_approval_amount(p_kind text, p_amount numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE WHEN p_kind = 'fx_revaluation' THEN abs(COALESCE(p_amount, 0)) ELSE COALESCE(p_amount, 0) END
$$;

-- Mirrors the service matching rule: feature flag, base-currency amount and active threshold.
CREATE OR REPLACE FUNCTION public.fn_m50_workflow_required(p_table text, p_row jsonb)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_ae uuid := (p_row->>'accounting_entity_id')::uuid; v_amount bigint; v_currency text; v_base text; v_enabled boolean;
BEGIN
  SELECT e.base_currency_code, COALESCE((e.feature_flags->>'approval_workflows_enabled')::boolean, true)
    INTO v_base, v_enabled FROM public.accounting_entities e WHERE e.id = v_ae;
  IF NOT COALESCE(v_enabled, true) THEN RETURN false; END IF;
  v_amount := CASE p_table
    WHEN 'supplier_invoices' THEN (p_row->>'grand_total_minor')::bigint
    WHEN 'payments' THEN (p_row->>'amount_minor')::bigint
    WHEN 'expenses' THEN COALESCE((p_row->>'amount_minor')::bigint,0) + COALESCE((p_row->>'tax_minor')::bigint,0)
    WHEN 'depreciation_runs' THEN (p_row->>'total_depreciation_minor')::bigint
    WHEN 'fx_revaluation_batches' THEN (p_row->>'total_gain_loss_base_minor')::bigint
  END;
  v_currency := p_row->>'currency_code';
  IF v_amount IS NOT NULL AND v_currency IS NOT NULL AND v_base IS NOT NULL AND v_currency <> v_base THEN
    v_amount := round(v_amount::numeric * (p_row->>'exchange_rate')::numeric)::bigint;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.approval_workflows w
    WHERE w.accounting_entity_id = v_ae AND w.is_active AND w.min_amount_minor <= public.fn_m50_approval_amount(w.document_kind, v_amount)
      AND w.document_kind = CASE p_table
        WHEN 'supplier_invoices' THEN 'supplier_invoice' WHEN 'payments' THEN 'supplier_payment'
        WHEN 'stock_transfers' THEN 'stock_transfer' WHEN 'expenses' THEN 'expense_claim'
        WHEN 'depreciation_runs' THEN 'depreciation_run' WHEN 'fx_revaluation_batches' THEN 'fx_revaluation'
        WHEN 'supplier_remittance_change_requests' THEN 'remittance_change_request'
        WHEN 'exchange_rate_proposals' THEN 'exchange_rate_proposal' END);
END $$;

-- P0-1 defense in depth: pending M50 chains cannot transition domain documents directly.
CREATE OR REPLACE FUNCTION public.fn_m50_guard_domain_finalization()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_old_status text; v_new jsonb; v_old jsonb; v_pending boolean; v_entered text[];
  v_forward constant text[] := ARRAY['approved','posted','dispatched','reserved','in_transit','partially_received','received','closed'];
BEGIN
  -- No GUC is trusted here: authorization comes only from persisted approval_instances rows.
  v_new := to_jsonb(NEW);
  v_old := to_jsonb(OLD);
  -- Every state column that changes in this statement counts; neither column masks the other.
  v_entered := array_remove(ARRAY[
    CASE WHEN v_new->>'status' IS DISTINCT FROM v_old->>'status' THEN v_new->>'status' END,
    CASE WHEN v_new->>'workflow_status' IS DISTINCT FROM v_old->>'workflow_status' THEN v_new->>'workflow_status' END
  ], NULL);
  v_old_status := COALESCE(v_old->>'workflow_status', v_old->>'status');
  SELECT EXISTS (SELECT 1 FROM public.approval_instances ai
    WHERE ai.accounting_entity_id=NEW.accounting_entity_id AND ai.entity_table=TG_TABLE_NAME
      AND ai.entity_id=NEW.id AND ai.workflow_id IS NOT NULL AND ai.status='pending') INTO v_pending;
  -- While a chain is pending, financial fields cannot change without a version bump.
  IF v_pending AND (v_new->>'version') IS NOT DISTINCT FROM (v_old->>'version') AND EXISTS (
       SELECT 1 FROM jsonb_each(v_new) n
        WHERE (n.key LIKE '%\_minor' OR n.key LIKE '%\_scaled' OR n.key IN (
                'currency_code','from_currency','to_currency','exchange_rate','proposed_rate','party_link_id',
                'cash_account_id','bank_account_id','expense_account_id','from_warehouse_id','to_warehouse_id',
                'proposed_bank_name','proposed_account_masked','proposed_iban_protected','proposed_beneficiary_name'))
          AND n.value IS DISTINCT FROM v_old->n.key) THEN
    RAISE EXCEPTION 'M50 financial fields cannot change without a version bump while approval is pending' USING ERRCODE='23514';
  END IF;
  IF v_pending AND (v_new->>'version')::bigint < (v_old->>'version')::bigint THEN
    RAISE EXCEPTION 'M50 document version cannot go backwards while approval is pending' USING ERRCODE='23514';
  END IF;
  IF NOT v_entered && (v_forward || ARRAY['reversed','rejected','voided','cancelled']) THEN RETURN NEW; END IF;
  IF v_pending THEN
    RAISE EXCEPTION 'M50 approval chain must complete every stage before document finalization' USING ERRCODE='23514';
  END IF;
  IF v_entered && v_forward
     AND EXISTS (SELECT 1 FROM public.approval_instances ai
       WHERE ai.accounting_entity_id=NEW.accounting_entity_id AND ai.entity_table=TG_TABLE_NAME
         AND ai.entity_id=NEW.id AND ai.workflow_id IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM public.approval_instances ai
       WHERE ai.accounting_entity_id=NEW.accounting_entity_id AND ai.entity_table=TG_TABLE_NAME
         AND ai.entity_id=NEW.id AND ai.workflow_id IS NOT NULL
       GROUP BY ai.chain_id
       HAVING count(*) FILTER (WHERE ai.status='approved') = max(ai.total_steps)
          AND count(*) = max(ai.total_steps) AND min(ai.total_steps) = max(ai.total_steps)
          -- first transition out of review must match the version every stage approved
          AND (v_old_status = ANY(v_forward) OR (
                min(ai.snapshot_document_version) IS NOT DISTINCT FROM (v_old->>'version')::bigint
            AND max(ai.snapshot_document_version) IS NOT DISTINCT FROM (v_old->>'version')::bigint))) THEN
    RAISE EXCEPTION 'M50 approval chain must complete every stage before document finalization' USING ERRCODE='23514';
  END IF;
  -- No chain was ever submitted: the first forward transition still requires one when a workflow matches.
  IF v_entered && v_forward AND NOT COALESCE(v_old_status = ANY(v_forward), false)
     AND NOT EXISTS (SELECT 1 FROM public.approval_instances ai
       WHERE ai.accounting_entity_id=NEW.accounting_entity_id AND ai.entity_table=TG_TABLE_NAME
         AND ai.entity_id=NEW.id AND ai.workflow_id IS NOT NULL)
     AND public.fn_m50_workflow_required(TG_TABLE_NAME::text, v_new) THEN
    RAISE EXCEPTION 'M50 an active workflow matches this document; a completed approval chain is required' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_m50_guard_supplier_invoice_finalization BEFORE UPDATE ON public.supplier_invoices FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_domain_finalization();
CREATE TRIGGER trg_m50_guard_payment_finalization BEFORE UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_domain_finalization();
CREATE TRIGGER trg_m50_guard_stock_transfer_finalization BEFORE UPDATE ON public.stock_transfers FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_domain_finalization();
CREATE TRIGGER trg_m50_guard_expense_finalization BEFORE UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_domain_finalization();
CREATE TRIGGER trg_m50_guard_depreciation_finalization BEFORE UPDATE ON public.depreciation_runs FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_domain_finalization();
CREATE TRIGGER trg_m50_guard_fx_revaluation_finalization BEFORE UPDATE ON public.fx_revaluation_batches FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_domain_finalization();
CREATE TRIGGER trg_m50_guard_remittance_finalization BEFORE UPDATE ON public.supplier_remittance_change_requests FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_domain_finalization();
CREATE TRIGGER trg_m50_guard_exchange_rate_proposal_finalization BEFORE UPDATE ON public.exchange_rate_proposals FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_domain_finalization();

-- A new row cannot be born finalized. Initial states outside v_forward stay free; the only finalized
-- insert allowed under a matching workflow is the reversal of an existing posted document.
CREATE OR REPLACE FUNCTION public.fn_m50_guard_domain_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_new jsonb := to_jsonb(NEW); v_reversal boolean := false;
  v_forward constant text[] := ARRAY['approved','posted','dispatched','reserved','in_transit','partially_received','received','closed'];
BEGIN
  IF NOT COALESCE(v_new->>'status' = ANY(v_forward), false)
     AND NOT COALESCE(v_new->>'workflow_status' = ANY(v_forward), false) THEN
    RETURN NEW;
  END IF;
  -- mizan_internal: NOLOGIN maintenance role, not granted to mizan_app, with no access to approval tables.
  IF current_user = 'mizan_internal' THEN RETURN NEW; END IF;
  IF NOT public.fn_m50_workflow_required(TG_TABLE_NAME::text, v_new) THEN RETURN NEW; END IF;
  IF v_new->>'reversal_of_id' IS NOT NULL THEN
    EXECUTE format($q$SELECT EXISTS (SELECT 1 FROM public.%1$I o
        WHERE o.accounting_entity_id = $1 AND o.id = $2 AND o.status IN ('posted','reversed')
          AND COALESCE((to_jsonb(o)->>'amount_minor')::numeric, (to_jsonb(o)->>'total_depreciation_minor')::numeric,
                       -((to_jsonb(o)->>'total_gain_loss_base_minor')::numeric), (to_jsonb(o)->>'grand_total_minor')::numeric)
            = COALESCE(($3->>'amount_minor')::numeric, ($3->>'total_depreciation_minor')::numeric,
                       ($3->>'total_gain_loss_base_minor')::numeric, ($3->>'grand_total_minor')::numeric))
      AND NOT EXISTS (SELECT 1 FROM public.%1$I r WHERE r.accounting_entity_id = $1 AND r.reversal_of_id = $2)$q$, TG_TABLE_NAME)
      INTO v_reversal USING NEW.accounting_entity_id, (v_new->>'reversal_of_id')::uuid, v_new;
  END IF;
  IF v_reversal THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'M50 an active workflow matches this document; it cannot be inserted in a finalized state' USING ERRCODE = '23514';
END $$;
CREATE TRIGGER trg_m50_guard_insert_supplier_invoices BEFORE INSERT ON public.supplier_invoices FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_domain_insert();
CREATE TRIGGER trg_m50_guard_insert_payments BEFORE INSERT ON public.payments FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_domain_insert();
CREATE TRIGGER trg_m50_guard_insert_stock_transfers BEFORE INSERT ON public.stock_transfers FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_domain_insert();
CREATE TRIGGER trg_m50_guard_insert_expenses BEFORE INSERT ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_domain_insert();
CREATE TRIGGER trg_m50_guard_insert_depreciation_runs BEFORE INSERT ON public.depreciation_runs FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_domain_insert();
CREATE TRIGGER trg_m50_guard_insert_fx_revaluation_batches BEFORE INSERT ON public.fx_revaluation_batches FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_domain_insert();
CREATE TRIGGER trg_m50_guard_insert_supplier_remittance_change_requests BEFORE INSERT ON public.supplier_remittance_change_requests FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_domain_insert();
CREATE TRIGGER trg_m50_guard_insert_exchange_rate_proposals BEFORE INSERT ON public.exchange_rate_proposals FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_domain_insert();

-- The approval flag switches the guards off, so only an owner or admin may change it, and it is audited.
CREATE OR REPLACE FUNCTION public.fn_m50_guard_approval_flag()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_actor uuid;
BEGIN
  v_actor := public.fn_current_principal_id();
  IF v_actor IS NULL AND current_user <> 'mizan_app' THEN RETURN NEW; END IF; -- owner-level maintenance
  IF v_actor IS NULL OR NOT EXISTS (SELECT 1 FROM public.accounting_entity_memberships m
       WHERE m.accounting_entity_id = NEW.id AND m.principal_id = v_actor
         AND m.status = 'active' AND m.role_code IN ('owner','admin')) THEN
    RAISE EXCEPTION 'M50 approval flag changes require an authenticated owner or admin' USING ERRCODE = '42501';
  END IF;
  PERFORM public.fn_append_audit_log(NEW.id, NULL, v_actor, '', '', 'approval_workflow.flag_changed',
    'accounting_entities', NEW.id, 'approval_workflows_enabled',
    'approval_workflows_enabled=' || COALESCE(NEW.feature_flags->>'approval_workflows_enabled', 'true'), 'db-trigger:m50');
  RETURN NEW;
END $$;
CREATE TRIGGER trg_m50_guard_approval_flag BEFORE UPDATE OF feature_flags ON public.accounting_entities
FOR EACH ROW WHEN (COALESCE((OLD.feature_flags->>'approval_workflows_enabled')::boolean, true)
  IS DISTINCT FROM COALESCE((NEW.feature_flags->>'approval_workflows_enabled')::boolean, true))
EXECUTE FUNCTION public.fn_m50_guard_approval_flag();
