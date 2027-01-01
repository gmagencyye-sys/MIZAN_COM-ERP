-- Migration 0045: E1 M55 Audit & Document State Event Secondary Indexes
-- Adds composite descending indexes for paginated & filtered audit queries.
-- Forward-only, idempotent, zero DDL table/RLS changes, zero FLOAT/REAL/DOUBLE.

CREATE INDEX IF NOT EXISTS idx_audit_logs_ae_created_id_desc
  ON public.audit_logs (accounting_entity_id, created_at_utc DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_ae_action_created_desc
  ON public.audit_logs (accounting_entity_id, action, created_at_utc DESC);

CREATE INDEX IF NOT EXISTS idx_document_state_events_ae_occurred_id_desc
  ON public.document_state_events (accounting_entity_id, occurred_at_utc DESC, id DESC);
