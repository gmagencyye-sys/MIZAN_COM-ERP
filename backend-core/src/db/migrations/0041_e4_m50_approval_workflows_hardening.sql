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
  ADD CONSTRAINT chk_approval_instances_version CHECK (version >= 1);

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
  v_workflow_id uuid;
BEGIN
  v_workflow_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.workflow_id ELSE NEW.workflow_id END;
  IF EXISTS (
    SELECT 1 FROM public.approval_workflows w
    WHERE w.id = v_workflow_id AND w.accounting_entity_id =
      CASE WHEN TG_OP = 'DELETE' THEN OLD.accounting_entity_id ELSE NEW.accounting_entity_id END
      AND w.is_active = true
  ) OR EXISTS (
    SELECT 1 FROM public.approval_instances ai
    WHERE ai.workflow_id = v_workflow_id
  ) THEN
    RAISE EXCEPTION 'M50 workflow steps are immutable after activation or first use'
      USING ERRCODE = '55000';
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

CREATE OR REPLACE FUNCTION public.fn_m50_guard_resolved_approval_instance()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'M50 resolved approval instances are immutable'
      USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_m50_immutable_resolved_approval_instance
BEFORE UPDATE OR DELETE ON public.approval_instances
FOR EACH ROW EXECUTE FUNCTION public.fn_m50_guard_resolved_approval_instance();

REVOKE DELETE ON public.approval_workflows, public.approval_steps FROM mizan_app;

-- P0-1 defense in depth: pending M50 chains cannot transition domain documents directly.
CREATE OR REPLACE FUNCTION public.fn_m50_guard_domain_finalization()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_chain_id uuid; v_marker text; v_target_status text;
BEGIN
  v_target_status := COALESCE(to_jsonb(NEW)->>'workflow_status',to_jsonb(NEW)->>'status');
  IF v_target_status NOT IN ('approved','posted','dispatched','rejected','voided','cancelled') THEN RETURN NEW; END IF;
  SELECT ai.chain_id INTO v_chain_id FROM public.approval_instances ai
   WHERE ai.accounting_entity_id=NEW.accounting_entity_id AND ai.entity_table=TG_TABLE_NAME
     AND ai.entity_id=NEW.id AND ai.workflow_id IS NOT NULL AND ai.status='pending' LIMIT 1;
  IF v_chain_id IS NULL THEN RETURN NEW; END IF;
  -- A rejection ends the chain at any stage; only the unified inbox transaction sets this local marker.
  IF v_target_status='rejected' AND current_setting('mizan.m50_rejection_chain_id',true)=v_chain_id::text THEN RETURN NEW; END IF;
  v_marker:=current_setting('mizan.m50_finalization_chain_id',true);
  IF v_marker IS NULL OR v_marker<>v_chain_id::text OR NOT EXISTS(
    SELECT 1 FROM public.approval_instances cur
     WHERE cur.accounting_entity_id=NEW.accounting_entity_id AND cur.entity_table=TG_TABLE_NAME
       AND cur.entity_id=NEW.id AND cur.chain_id=v_chain_id AND cur.status='pending'
       AND cur.step_order=cur.total_steps
       AND NOT EXISTS(SELECT 1 FROM public.approval_instances prior WHERE prior.accounting_entity_id=cur.accounting_entity_id
         AND prior.chain_id=cur.chain_id AND prior.step_order<cur.step_order AND prior.status<>'approved')
  ) THEN RAISE EXCEPTION 'M50 approval chain must complete every stage before document finalization' USING ERRCODE='23514'; END IF;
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
