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
  IF NEW.workflow_id IS NOT NULL AND NEW.status <> 'pending'
     AND (NEW.checker_user_id IS NULL OR NEW.checker_user_id = NEW.maker_user_id) THEN
    RAISE EXCEPTION 'M50 resolution requires a checker distinct from the maker'
      USING ERRCODE = '23514';
  END IF;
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
DECLARE v_target_status text; v_old_status text; v_new jsonb; v_old jsonb; v_pending boolean;
BEGIN
  -- No GUC is trusted here: authorization comes only from persisted approval_instances rows.
  v_new := to_jsonb(NEW);
  v_old := to_jsonb(OLD);
  v_target_status := COALESCE(v_new->>'workflow_status', v_new->>'status');
  v_old_status := COALESCE(v_old->>'workflow_status', v_old->>'status');
  SELECT EXISTS (SELECT 1 FROM public.approval_instances ai
    WHERE ai.accounting_entity_id=NEW.accounting_entity_id AND ai.entity_table=TG_TABLE_NAME
      AND ai.entity_id=NEW.id AND ai.workflow_id IS NOT NULL AND ai.status='pending') INTO v_pending;
  -- While a chain is pending, financial fields cannot change without a version bump.
  IF v_pending AND (v_new->>'version') IS NOT DISTINCT FROM (v_old->>'version') AND
     ROW(v_new->>'amount_minor', v_new->>'grand_total_minor', v_new->>'tax_minor', v_new->>'currency_code', v_new->>'exchange_rate')
     IS DISTINCT FROM
     ROW(v_old->>'amount_minor', v_old->>'grand_total_minor', v_old->>'tax_minor', v_old->>'currency_code', v_old->>'exchange_rate') THEN
    RAISE EXCEPTION 'M50 financial fields cannot change without a version bump while approval is pending' USING ERRCODE='23514';
  END IF;
  IF v_target_status NOT IN ('approved','posted','dispatched','rejected','voided','cancelled') THEN RETURN NEW; END IF;
  IF v_pending THEN
    RAISE EXCEPTION 'M50 approval chain must complete every stage before document finalization' USING ERRCODE='23514';
  END IF;
  IF v_target_status IN ('approved','posted','dispatched') AND v_target_status IS DISTINCT FROM v_old_status
     AND EXISTS (SELECT 1 FROM public.approval_instances ai
       WHERE ai.accounting_entity_id=NEW.accounting_entity_id AND ai.entity_table=TG_TABLE_NAME
         AND ai.entity_id=NEW.id AND ai.workflow_id IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM public.approval_instances ai
       WHERE ai.accounting_entity_id=NEW.accounting_entity_id AND ai.entity_table=TG_TABLE_NAME
         AND ai.entity_id=NEW.id AND ai.workflow_id IS NOT NULL
       GROUP BY ai.chain_id
       HAVING count(*) FILTER (WHERE ai.status='approved') = max(ai.total_steps)) THEN
    RAISE EXCEPTION 'M50 approval chain must complete every stage before document finalization' USING ERRCODE='23514';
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
