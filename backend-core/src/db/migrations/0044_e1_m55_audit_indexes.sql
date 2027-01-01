-- M55 Audit & Compliance Log Read/Export Performance Indexes
-- Verified against live main schema:
--   audit_logs uses created_at_utc (0001)
--   document_state_events uses occurred_at_utc (0004)

CREATE INDEX IF NOT EXISTS idx_audit_logs_ae_created_id_desc
  ON public.audit_logs (accounting_entity_id, created_at_utc DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_ae_action_created_desc
  ON public.audit_logs (accounting_entity_id, action, created_at_utc DESC);

CREATE INDEX IF NOT EXISTS idx_doc_state_events_ae_occurred_id_desc
  ON public.document_state_events (accounting_entity_id, occurred_at_utc DESC, id DESC);
