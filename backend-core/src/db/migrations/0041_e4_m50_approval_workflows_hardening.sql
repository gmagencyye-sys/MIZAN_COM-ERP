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
