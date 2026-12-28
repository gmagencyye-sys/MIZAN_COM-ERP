-- W0-B: identity calls wrapped as InitPlans; central-table policies scoped to runtime roles;
-- audit and membership-sync functions hardened. Generated from the live 0001..0033 catalog.

ALTER POLICY p_rls_accounting_entities ON public.accounting_entities TO mizan_app, mizan_internal
  USING (((id = (SELECT public.fn_current_ae_id())) OR (((SELECT public.fn_current_workspace_id()) IS NOT NULL) AND (workspace_id = (SELECT public.fn_current_workspace_id())))))
  WITH CHECK (((id = (SELECT public.fn_current_ae_id())) OR (((SELECT public.fn_current_workspace_id()) IS NOT NULL) AND (workspace_id = (SELECT public.fn_current_workspace_id())))));
ALTER POLICY p_tenant_isolation ON public.accounting_entity_legal_entity_links
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.accounting_entity_memberships TO mizan_app, mizan_internal
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.accounting_entity_party_links
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_analytical_dimensions ON public.analytical_dimensions
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.approval_instances
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_approval_steps ON public.approval_steps
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_approval_workflows ON public.approval_workflows
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.audit_logs
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.backup_jobs
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.bank_accounts
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_bank_reconciliation_adjustments ON public.bank_reconciliation_adjustments
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_bank_reconciliation_matches ON public.bank_reconciliation_matches
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_bank_reconciliation_sessions ON public.bank_reconciliation_sessions
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.bank_reconciliations
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_bank_statement_imports ON public.bank_statement_imports
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_bank_statement_lines ON public.bank_statement_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_bom_headers ON public.bom_headers
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_bom_lines ON public.bom_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_booking_resources ON public.booking_resources
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_bookings ON public.bookings
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_budget_lines ON public.budget_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_budgets ON public.budgets
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.cash_accounts
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.cash_receipt_drafts
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.cash_receipts
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_configuration_entries_insert ON public.configuration_entries
  WITH CHECK (((scope_type <> 'PLATFORM'::text) AND (((scope_type = 'WORKSPACE'::text) AND (workspace_id = (SELECT public.fn_current_workspace_id()))) OR ((scope_type = ANY (ARRAY['ACCOUNTING_ENTITY'::text, 'SITE'::text])) AND (accounting_entity_id = (SELECT public.fn_current_ae_id()))))));
ALTER POLICY p_rls_configuration_entries_select ON public.configuration_entries
  USING (((scope_type = 'PLATFORM'::text) OR ((scope_type = 'WORKSPACE'::text) AND (workspace_id = (SELECT public.fn_current_workspace_id()))) OR ((scope_type = ANY (ARRAY['ACCOUNTING_ENTITY'::text, 'SITE'::text])) AND (accounting_entity_id = (SELECT public.fn_current_ae_id())))));
ALTER POLICY p_rls_configuration_entries_update ON public.configuration_entries
  USING (((scope_type <> 'PLATFORM'::text) AND (((scope_type = 'WORKSPACE'::text) AND (workspace_id = (SELECT public.fn_current_workspace_id()))) OR ((scope_type = ANY (ARRAY['ACCOUNTING_ENTITY'::text, 'SITE'::text])) AND (accounting_entity_id = (SELECT public.fn_current_ae_id()))))))
  WITH CHECK (((scope_type <> 'PLATFORM'::text) AND (((scope_type = 'WORKSPACE'::text) AND (workspace_id = (SELECT public.fn_current_workspace_id()))) OR ((scope_type = ANY (ARRAY['ACCOUNTING_ENTITY'::text, 'SITE'::text])) AND (accounting_entity_id = (SELECT public.fn_current_ae_id()))))));
ALTER POLICY p_rls_cost_centers ON public.cost_centers
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_crm_leads ON public.crm_leads
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_crm_opportunities ON public.crm_opportunities
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.currencies
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_custom_field_definitions ON public.custom_field_definitions
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_custom_field_values ON public.custom_field_values
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_custom_report_definitions ON public.custom_report_definitions
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.debit_notes
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_declarative_rules ON public.declarative_rules
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_depreciation_run_lines ON public.depreciation_run_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.depreciation_runs
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_device_auth_challenges ON public.device_auth_challenges
  USING ((device_id IN ( SELECT d.id
   FROM public.registered_devices d
  WHERE ((((SELECT public.fn_current_firebase_uid()) IS NOT NULL) AND (d.user_uid = (SELECT public.fn_current_firebase_uid()))) OR (((SELECT public.fn_current_ae_id()) IS NOT NULL) AND (d.accounting_entity_id = (SELECT public.fn_current_ae_id())))))))
  WITH CHECK ((device_id IN ( SELECT d.id
   FROM public.registered_devices d
  WHERE ((((SELECT public.fn_current_firebase_uid()) IS NOT NULL) AND (d.user_uid = (SELECT public.fn_current_firebase_uid()))) OR (((SELECT public.fn_current_ae_id()) IS NOT NULL) AND (d.accounting_entity_id = (SELECT public.fn_current_ae_id())))))));
ALTER POLICY p_rls_document_attachments ON public.document_attachments
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.document_sequence_counters
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.document_state_events
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_employees ON public.employees
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_entity_compliance_subscriptions ON public.entity_compliance_subscriptions
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_entity_module_entitlements ON public.entity_module_entitlements
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_entity_quotas ON public.entity_quotas
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_exchange_rate_proposals ON public.exchange_rate_proposals
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.exchange_rates
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_expense_claim_lines ON public.expense_claim_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_expense_reimbursements ON public.expense_reimbursements
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.expenses
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_fiscal_period_close_runs ON public.fiscal_period_close_runs
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_fiscal_period_reopen_logs ON public.fiscal_period_reopen_logs
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_fiscal_period_reopen_requests ON public.fiscal_period_reopen_requests
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.fiscal_periods
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_fixed_asset_categories ON public.fixed_asset_categories
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_fixed_asset_components ON public.fixed_asset_components
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_fixed_asset_disposals ON public.fixed_asset_disposals
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.fixed_assets
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_fx_revaluation_batches ON public.fx_revaluation_batches
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_fx_revaluation_lines ON public.fx_revaluation_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.fx_revaluation_runs
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_goods_receipt_lines ON public.goods_receipt_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.goods_receipts
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.idempotency_records
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY tenant_isolation ON public.installment_m28_links
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_installment_schedules ON public.installment_schedules
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.inventory_fifo_layers
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.invoice_payment_allocations
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_item_barcodes ON public.item_barcodes
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_item_batch_movements ON public.item_batch_movements
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_item_batches ON public.item_batches
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.items
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.journal_draft_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.journal_drafts
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.journal_entries
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_journals ON public.journals
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.ledger_accounts
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_legal_entities ON public.legal_entities
  USING (((EXISTS ( SELECT 1
   FROM public.accounting_entity_legal_entity_links ael
  WHERE ((ael.legal_entity_id = legal_entities.id) AND (ael.accounting_entity_id = (SELECT public.fn_current_ae_id()))))) OR (((SELECT public.fn_current_workspace_id()) IS NOT NULL) AND (workspace_id = (SELECT public.fn_current_workspace_id())))))
  WITH CHECK (((EXISTS ( SELECT 1
   FROM public.accounting_entity_legal_entity_links ael
  WHERE ((ael.legal_entity_id = legal_entities.id) AND (ael.accounting_entity_id = (SELECT public.fn_current_ae_id()))))) OR (((SELECT public.fn_current_workspace_id()) IS NOT NULL) AND (workspace_id = (SELECT public.fn_current_workspace_id())))));
ALTER POLICY p_rls_media_assets ON public.media_assets
  USING ((((scope_type = 'user_avatar'::text) AND (owner_principal_id = (SELECT public.fn_current_principal_id()))) OR ((scope_type <> 'user_avatar'::text) AND (accounting_entity_id = (SELECT public.fn_current_ae_id())))))
  WITH CHECK ((((scope_type = 'user_avatar'::text) AND (owner_principal_id = (SELECT public.fn_current_principal_id()))) OR ((scope_type <> 'user_avatar'::text) AND (accounting_entity_id = (SELECT public.fn_current_ae_id())))));
ALTER POLICY p_rls_notification_preferences ON public.notification_preferences
  USING ((principal_id = (SELECT public.fn_current_principal_id())))
  WITH CHECK ((principal_id = (SELECT public.fn_current_principal_id())));
ALTER POLICY p_rls_notifications ON public.notifications
  USING ((principal_id = (SELECT public.fn_current_principal_id())))
  WITH CHECK ((principal_id = (SELECT public.fn_current_principal_id())));
ALTER POLICY p_rls_onboarding_idempotency ON public.onboarding_idempotency_records
  USING ((((SELECT public.fn_current_firebase_uid()) IS NOT NULL) AND (firebase_uid = (SELECT public.fn_current_firebase_uid()))))
  WITH CHECK ((((SELECT public.fn_current_firebase_uid()) IS NOT NULL) AND (firebase_uid = (SELECT public.fn_current_firebase_uid()))));
ALTER POLICY p_rls_p2p_matching_tolerances ON public.p2p_matching_tolerances
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.payments
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_payroll_disbursement_allocations ON public.payroll_disbursement_allocations
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_payroll_disbursements ON public.payroll_disbursements
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_payroll_lines ON public.payroll_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_payroll_period_employee_claims ON public.payroll_period_employee_claims
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_payroll_runs ON public.payroll_runs
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY tenant_isolation ON public.pos_order_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_pos_orders ON public.pos_orders
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_pos_sessions ON public.pos_sessions
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.posting_maps
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.postings
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_price_tiers ON public.price_tiers
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_principals_select ON public.principals TO mizan_app, mizan_internal
  USING (((((SELECT public.fn_current_principal_id()) IS NOT NULL) AND (id = (SELECT public.fn_current_principal_id()))) OR (((SELECT public.fn_current_firebase_uid()) IS NOT NULL) AND (firebase_uid = (SELECT public.fn_current_firebase_uid()))) OR (EXISTS ( SELECT 1
   FROM public.accounting_entity_memberships aem
  WHERE ((aem.principal_id = principals.id) AND (aem.accounting_entity_id = (SELECT public.fn_current_ae_id())))))));
ALTER POLICY p_rls_principals_update ON public.principals TO mizan_app, mizan_internal
  USING ((((SELECT public.fn_current_principal_id()) IS NOT NULL) AND (id = (SELECT public.fn_current_principal_id()))))
  WITH CHECK ((((SELECT public.fn_current_principal_id()) IS NOT NULL) AND (id = (SELECT public.fn_current_principal_id()))));
ALTER POLICY p_rls_production_orders ON public.production_orders
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_projects ON public.projects
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY tenant_isolation ON public.purchase_order_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_purchase_orders ON public.purchase_orders
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_purchase_return_lines ON public.purchase_return_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.purchase_returns
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_quota_reservations ON public.quota_reservations
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_quota_usage_ledger ON public.quota_usage_ledger
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY tenant_isolation ON public.quotation_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY tenant_isolation ON public.quotation_revisions
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_quotations ON public.quotations
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY tenant_isolation ON public.recurring_template_runs
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_recurring_templates ON public.recurring_templates
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_registered_devices_insert ON public.registered_devices
  WITH CHECK (((user_uid = (SELECT public.fn_current_firebase_uid())) AND (accounting_entity_id = (SELECT public.fn_current_ae_id()))));
ALTER POLICY p_rls_registered_devices_select ON public.registered_devices
  USING (((user_uid = (SELECT public.fn_current_firebase_uid())) OR (accounting_entity_id = (SELECT public.fn_current_ae_id()))));
ALTER POLICY p_rls_registered_devices_update ON public.registered_devices
  USING (((user_uid = (SELECT public.fn_current_firebase_uid())) OR (accounting_entity_id = (SELECT public.fn_current_ae_id()))))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_rental_assets ON public.rental_assets
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_rental_contracts ON public.rental_contracts
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_rental_deposit_transactions ON public.rental_deposit_transactions
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_rental_installment_collections ON public.rental_installment_collections
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_rental_installments ON public.rental_installments
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY tenant_isolation ON public.sales_deliveries
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY tenant_isolation ON public.sales_delivery_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.sales_invoice_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.sales_invoices
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY tenant_isolation ON public.sales_order_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_sales_orders ON public.sales_orders
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.sales_return_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.sales_returns
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.sites
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_stock_adjustment_lines ON public.stock_adjustment_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_stock_adjustments ON public.stock_adjustments
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.stock_count_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.stock_counts
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.stock_movements
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_stock_transfer_lines ON public.stock_transfer_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.stock_transfers
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_supplier_invoice_disputes ON public.supplier_invoice_disputes
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.supplier_invoice_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.supplier_invoices
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_supplier_payable_allocations ON public.supplier_payable_allocations
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_supplier_remittance_change_requests ON public.supplier_remittance_change_requests
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.tax_rates
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_time_entries ON public.time_entries
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_treasury_transfers ON public.treasury_transfers
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.units_of_measure
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.voucher_lines
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.warehouse_stock
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.warehouses
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_work_orders ON public.work_orders
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_tenant_isolation ON public.workspace_invitations
  USING ((accounting_entity_id = (SELECT public.fn_current_ae_id())))
  WITH CHECK ((accounting_entity_id = (SELECT public.fn_current_ae_id())));
ALTER POLICY p_rls_workspace_memberships_insert ON public.workspace_memberships TO mizan_app, mizan_internal
  WITH CHECK (((((SELECT public.fn_current_workspace_id()) IS NOT NULL) AND (workspace_id = (SELECT public.fn_current_workspace_id()))) OR (EXISTS ( SELECT 1
   FROM public.accounting_entities ae
  WHERE ((ae.id = (SELECT public.fn_current_ae_id())) AND (ae.workspace_id = workspace_memberships.workspace_id))))));
ALTER POLICY p_rls_workspace_memberships_select ON public.workspace_memberships TO mizan_app, mizan_internal
  USING (((((SELECT public.fn_current_principal_id()) IS NOT NULL) AND (principal_id = (SELECT public.fn_current_principal_id()))) OR (((SELECT public.fn_current_workspace_id()) IS NOT NULL) AND (workspace_id = (SELECT public.fn_current_workspace_id()))) OR (EXISTS ( SELECT 1
   FROM public.accounting_entities ae
  WHERE ((ae.id = (SELECT public.fn_current_ae_id())) AND (ae.workspace_id = workspace_memberships.workspace_id))))));
ALTER POLICY p_rls_workspace_memberships_update ON public.workspace_memberships TO mizan_app, mizan_internal
  USING (((((SELECT public.fn_current_workspace_id()) IS NOT NULL) AND (workspace_id = (SELECT public.fn_current_workspace_id()))) OR (EXISTS ( SELECT 1
   FROM public.accounting_entities ae
  WHERE ((ae.id = (SELECT public.fn_current_ae_id())) AND (ae.workspace_id = workspace_memberships.workspace_id))))))
  WITH CHECK (((((SELECT public.fn_current_workspace_id()) IS NOT NULL) AND (workspace_id = (SELECT public.fn_current_workspace_id()))) OR (EXISTS ( SELECT 1
   FROM public.accounting_entities ae
  WHERE ((ae.id = (SELECT public.fn_current_ae_id())) AND (ae.workspace_id = workspace_memberships.workspace_id))))));
ALTER POLICY p_rls_workspace_party_identities ON public.workspace_party_identities
  USING (((EXISTS ( SELECT 1
   FROM public.accounting_entities ae
  WHERE ((ae.id = (SELECT public.fn_current_ae_id())) AND (ae.workspace_id = workspace_party_identities.workspace_id)))) OR (((SELECT public.fn_current_workspace_id()) IS NOT NULL) AND (workspace_id = (SELECT public.fn_current_workspace_id())))))
  WITH CHECK (((EXISTS ( SELECT 1
   FROM public.accounting_entities ae
  WHERE ((ae.id = (SELECT public.fn_current_ae_id())) AND (ae.workspace_id = workspace_party_identities.workspace_id)))) OR (((SELECT public.fn_current_workspace_id()) IS NOT NULL) AND (workspace_id = (SELECT public.fn_current_workspace_id())))));
ALTER POLICY p_rls_workspaces_insert ON public.workspaces TO mizan_app, mizan_internal
  WITH CHECK (((((SELECT public.fn_current_workspace_id()) IS NOT NULL) AND (id = (SELECT public.fn_current_workspace_id()))) OR (EXISTS ( SELECT 1
   FROM public.accounting_entities ae
  WHERE ((ae.id = (SELECT public.fn_current_ae_id())) AND (ae.workspace_id = workspaces.id))))));
ALTER POLICY p_rls_workspaces_select ON public.workspaces TO mizan_app, mizan_internal
  USING (((((SELECT public.fn_current_workspace_id()) IS NOT NULL) AND (id = (SELECT public.fn_current_workspace_id()))) OR (EXISTS ( SELECT 1
   FROM public.accounting_entities ae
  WHERE ((ae.id = (SELECT public.fn_current_ae_id())) AND (ae.workspace_id = workspaces.id)))) OR (((SELECT public.fn_current_principal_id()) IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM public.workspace_memberships wm
  WHERE ((wm.workspace_id = workspaces.id) AND (wm.principal_id = (SELECT public.fn_current_principal_id())) AND (wm.membership_status = 'active'::text)))))));
ALTER POLICY p_rls_workspaces_update ON public.workspaces TO mizan_app, mizan_internal
  USING (((((SELECT public.fn_current_workspace_id()) IS NOT NULL) AND (id = (SELECT public.fn_current_workspace_id()))) OR (EXISTS ( SELECT 1
   FROM public.accounting_entities ae
  WHERE ((ae.id = (SELECT public.fn_current_ae_id())) AND (ae.workspace_id = workspaces.id))))))
  WITH CHECK (((((SELECT public.fn_current_workspace_id()) IS NOT NULL) AND (id = (SELECT public.fn_current_workspace_id()))) OR (EXISTS ( SELECT 1
   FROM public.accounting_entities ae
  WHERE ((ae.id = (SELECT public.fn_current_ae_id())) AND (ae.workspace_id = workspaces.id))))));

CREATE OR REPLACE FUNCTION public.fn_append_audit_log(p_ae_id uuid, p_site_id uuid, p_actor_user_id uuid, p_actor_name text, p_actor_role text, p_action text, p_entity_table text, p_entity_id uuid, p_document_number text, p_summary text, p_request_id text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_ctx_ae UUID;
  v_id UUID;
  v_actor UUID;
  v_name TEXT;
  v_role TEXT;
BEGIN
  v_ctx_ae := public.fn_current_ae_id();
  IF v_ctx_ae IS NULL OR v_ctx_ae <> p_ae_id THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_MISMATCH: audit log write requires matching app.accounting_entity_id'
      USING ERRCODE = '42501';
  END IF;

  v_actor := public.fn_current_principal_id();
  IF v_actor IS NULL OR p_actor_user_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'AUDIT_ACTOR_MISMATCH' USING ERRCODE = '42501';
  END IF;
  -- name and role come from the database; p_actor_name / p_actor_role are ignored
  SELECT p.display_name, m.role_code INTO v_name, v_role
    FROM public.principals p
    JOIN public.accounting_entity_memberships m
      ON m.principal_id = p.id AND m.accounting_entity_id = p_ae_id AND m.status = 'active'
   WHERE p.id = v_actor AND p.status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'AUDIT_ACTOR_NOT_ACTIVE_MEMBER' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.audit_logs (
    accounting_entity_id,
    site_id,
    actor_user_id,
    actor_name,
    actor_role,
    action,
    entity_table,
    entity_id,
    document_number,
    summary,
    request_id
  )
  VALUES (
    p_ae_id,
    p_site_id,
    v_actor,
    v_name,
    v_role,
    p_action,
    p_entity_table,
    p_entity_id,
    p_document_number,
    p_summary,
    p_request_id
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_wave2a_sync_workspace_membership(p_ae_id uuid, p_principal_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_ctx_ae UUID;
  v_ws_id UUID;
  v_best_active_role TEXT;
  v_has_suspended BOOLEAN := false;
  v_target_role TEXT;
  v_target_status TEXT;
BEGIN
  v_ctx_ae := public.fn_current_ae_id();
  IF v_ctx_ae IS NULL OR v_ctx_ae <> p_ae_id THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;

  SELECT workspace_id INTO v_ws_id
  FROM public.accounting_entities
  WHERE id = p_ae_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ENTITY_NOT_FOUND' USING ERRCODE = '23503';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.accounting_entity_memberships m
    JOIN public.accounting_entities e ON e.id = m.accounting_entity_id
    JOIN public.principals p ON p.id = m.principal_id AND p.status = 'active'
    WHERE e.workspace_id = v_ws_id
      AND m.principal_id = public.fn_current_principal_id()
      AND m.status = 'active'
      AND m.role_code IN ('owner', 'admin')
  ) THEN
    RAISE EXCEPTION 'MEMBERSHIP_SYNC_REQUIRES_OWNER_OR_ADMIN' USING ERRCODE = '42501';
  END IF;

  SELECT aem.role_code
  INTO v_best_active_role
  FROM public.accounting_entity_memberships aem
  JOIN public.accounting_entities ae ON ae.id = aem.accounting_entity_id
  WHERE ae.workspace_id = v_ws_id
    AND ae.status = 'active'
    AND aem.principal_id = p_principal_id
    AND aem.status = 'active'
  ORDER BY CASE aem.role_code
    WHEN 'owner' THEN 5
    WHEN 'admin' THEN 4
    WHEN 'accountant' THEN 3
    WHEN 'operator' THEN 2
    ELSE 1
  END DESC
  LIMIT 1;

  IF v_best_active_role IS NOT NULL THEN
    v_target_role := v_best_active_role;
    v_target_status := 'active';
  ELSE
    SELECT role_code
    INTO v_target_role
    FROM public.accounting_entity_memberships aem
    JOIN public.accounting_entities ae ON ae.id = aem.accounting_entity_id
    WHERE ae.workspace_id = v_ws_id
      AND aem.principal_id = p_principal_id
    ORDER BY CASE aem.role_code
      WHEN 'owner' THEN 5
      WHEN 'admin' THEN 4
      WHEN 'accountant' THEN 3
      WHEN 'operator' THEN 2
      ELSE 1
    END DESC
    LIMIT 1;

    SELECT EXISTS (
      SELECT 1
      FROM public.accounting_entity_memberships aem
      JOIN public.accounting_entities ae ON ae.id = aem.accounting_entity_id
      WHERE ae.workspace_id = v_ws_id
        AND aem.principal_id = p_principal_id
        AND aem.status = 'suspended'
    ) INTO v_has_suspended;

    v_target_role := COALESCE(v_target_role, 'viewer');
    v_target_status := CASE WHEN v_has_suspended THEN 'suspended' ELSE 'revoked' END;
  END IF;

  INSERT INTO public.workspace_memberships (
    workspace_id,
    principal_id,
    role_code,
    membership_status
  ) VALUES (
    v_ws_id,
    p_principal_id,
    v_target_role,
    v_target_status
  )
  ON CONFLICT (workspace_id, principal_id)
  DO UPDATE SET
    role_code = EXCLUDED.role_code,
    membership_status = EXCLUDED.membership_status,
    updated_at_utc = now();

  RETURN jsonb_build_object(
    'workspace_id', v_ws_id,
    'principal_id', p_principal_id,
    'role_code', v_target_role,
    'membership_status', v_target_status
  );
END;
$function$;

-- Membership-change alert for another principal, without impersonating them.
-- Fixed text; role/status are read from the row. The owner must bypass RLS, like
-- the other definer functions of W0-B; mizan_app gets no wider notifications policy.
CREATE FUNCTION public.fn_w0b_emit_member_security_alert(p_ae_id uuid, p_membership_id uuid, p_created_at timestamptz)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_actor UUID := public.fn_current_principal_id();
  m RECORD;
BEGIN
  IF v_actor IS NULL OR public.fn_current_ae_id() IS DISTINCT FROM p_ae_id THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;

  SELECT principal_id, role_code, status, updated_at_utc INTO m
    FROM public.accounting_entity_memberships
   WHERE id = p_membership_id AND accounting_entity_id = p_ae_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBER_ALERT_TARGET_NOT_FOUND' USING ERRCODE = '42501';
  END IF;

  IF m.principal_id <> v_actor AND NOT EXISTS (
    SELECT 1 FROM public.accounting_entity_memberships a
     WHERE a.accounting_entity_id = p_ae_id AND a.principal_id = v_actor
       AND a.status = 'active' AND a.role_code IN ('owner', 'admin')
  ) THEN
    RAISE EXCEPTION 'MEMBER_ALERT_REQUIRES_OWNER_OR_ADMIN' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.notifications (
    id, principal_id, accounting_entity_id, category, severity,
    title, body, dedupe_key, status, metadata_json, created_at_utc
  ) VALUES (
    gen_random_uuid(), m.principal_id, p_ae_id, 'SECURITY_ALERT', 'CRITICAL',
    'Security Alert: Membership Role or Status Changed',
    format('Your membership role or status was modified (role: %s, status: %s).', m.role_code, m.status),
    format('member_sec_%s_%s_%s_%s', p_membership_id, m.role_code, m.status,
           to_char(m.updated_at_utc AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
    'unread',
    jsonb_build_object('event', 'member.role_or_status_updated', 'membership_id', p_membership_id,
                       'role_code', m.role_code, 'status', m.status, 'actor_principal_id', v_actor),
    p_created_at
  )
  ON CONFLICT (principal_id, dedupe_key) DO NOTHING;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_w0b_emit_member_security_alert(uuid, uuid, timestamptz) FROM PUBLIC, mizan_internal;
GRANT EXECUTE ON FUNCTION public.fn_w0b_emit_member_security_alert(uuid, uuid, timestamptz) TO mizan_app;
