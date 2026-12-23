-- =============================================================================
-- MIZANCOM ERP360 — Forward-Only Migration 0023:
--   1. E1 Registry Semantic Sync (11 wave corrections, M59 A4 Printing restoration,
--      factual is_implemented alignment across 60 modules)
--   2. E2 Completion: M03 Named Journals (public.journals + journal_entries.journal_id)
-- Fully idempotent & non-destructive (0001..0022 remain immutable).
-- =============================================================================

-- 1. Synchronize universal_modules_registry (E1:2, E2:17, E3:16, E4:17, E5:8 = 60)
INSERT INTO public.universal_modules_registry (
  functional_module_id,
  module_code,
  name_en,
  name_ar,
  execution_wave,
  release_target,
  canonical_path,
  required_read_permission,
  dependencies,
  is_implemented
) VALUES
  (1, 'M01', 'General Ledger', 'الأستاذ العام والقيود', 'E2', 'V1.0 Universal', '/journal-entries', 'ledger.read', '[]'::jsonb, true),
  (2, 'M02', 'Chart of Accounts & Posting Maps', 'شجرة الحسابات وخرائط الترحيل', 'E2', 'V1.0 Universal', '/accounts', 'account.read', '["M01"]'::jsonb, true),
  (3, 'M03', 'Journals & Fiscal Periods', 'اليوميات والفترات المالية', 'E2', 'V1.0 Universal', '/journals', 'fiscal_period.read', '["M01"]'::jsonb, true),
  (4, 'M04', 'Customers', 'العملاء', 'E2', 'V1.0 Universal', '/parties?role=customer', 'party_link.read', '["M02"]'::jsonb, true),
  (5, 'M05', 'Suppliers', 'الموردون', 'E2', 'V1.0 Universal', '/parties?role=supplier', 'party_link.read', '["M02"]'::jsonb, true),
  (6, 'M06', 'Unified Parties', 'دليل الأطراف الموحّد', 'E2', 'V1.0 Universal', '/parties', 'party_identity.read', '[]'::jsonb, true),
  (7, 'M07', 'Quotations & Price Lists', 'عروض الأسعار وقوائم التسعير', 'E3', 'V1.0 Universal', '/quotations', 'sales_invoice.read', '["M04"]'::jsonb, false),
  (8, 'M08', 'Sales Orders', 'أوامر البيع', 'E3', 'V1.0 Universal', '/sales-orders', 'sales_invoice.read', '["M04","M07"]'::jsonb, false),
  (9, 'M09', 'POS Sessions & Retail Checkout', 'نقاط البيع وجلسات الصندوق', 'E3', 'V1.0 Universal', '/pos/sessions', 'sales_invoice.read', '["M10","M25"]'::jsonb, false),
  (10, 'M10', 'Sales Invoices', 'فواتير المبيعات', 'E2', 'V1.0 Universal', '/sales-invoices', 'sales_invoice.read', '["M01","M02","M04"]'::jsonb, true),
  (11, 'M11', 'Sales Delivery', 'تسليم المبيعات', 'E3', 'V1.0 Universal', '/stock-movements', 'stock_movement.read', '["M10","M18"]'::jsonb, false),
  (12, 'M12', 'Sales Returns', 'مرتجعات المبيعات', 'E2', 'V1.0 Universal', '/sales-returns', 'sales_return.read', '["M10"]'::jsonb, true),
  (13, 'M13', 'Recurring Billing & Installments', 'الفوترة الدورية والأقساط', 'E3', 'V1.0 Universal', '/recurring-templates', 'sales_invoice.read', '["M10"]'::jsonb, false),
  (14, 'M14', 'Purchase Orders', 'أوامر الشراء', 'E3', 'V1.0 Universal', '/purchase-orders', 'supplier_invoice.read', '["M05"]'::jsonb, false),
  (15, 'M15', 'Goods Receiving', 'استلام المشتريات', 'E3', 'V1.0 Universal', '/goods-receipts', 'stock_movement.read', '["M14","M16","M18"]'::jsonb, true),
  (16, 'M16', 'Supplier Invoices', 'فواتير المشتريات', 'E3', 'V1.0 Universal', '/supplier-invoices', 'supplier_invoice.read', '["M01","M02","M05"]'::jsonb, true),
  (17, 'M17', 'Purchase Returns & Debit Notes', 'مرتجعات المشتريات وإشعارات المدين', 'E3', 'V1.0 Universal', '/debit-notes', 'purchase_return.read', '["M16"]'::jsonb, true),
  (18, 'M18', 'Inventory & Items', 'المخزون والأصناف', 'E3', 'V1.0 Universal', '/items', 'item.read', '["M02"]'::jsonb, true),
  (19, 'M19', 'Warehouses (CON-05)', 'المستودعات (حراس CON-05)', 'E3', 'V1.0 Universal', '/warehouses', 'warehouse.read', '[]'::jsonb, true),
  (20, 'M20', 'Stock Transfers', 'التحويلات المخزنية', 'E3', 'V1.0 Universal', '/stock-transfers', 'stock_transfer.read', '["M18","M19"]'::jsonb, true),
  (21, 'M21', 'Stock Counts & Adjustments', 'الجرد والتسويات المخزنية', 'E3', 'V1.0 Universal', '/stock-counts', 'stock_count.read', '["M18","M19"]'::jsonb, true),
  (22, 'M22', 'Units of Measure', 'وحدات القياس', 'E3', 'V1.0 Universal', '/units-of-measure', 'uom.read', '[]'::jsonb, true),
  (23, 'M23', 'Inventory Valuation (FIFO)', 'تقييم المخزون FIFO', 'E3', 'V1.0 Universal', '/fifo-layers', 'fifo_layer.read', '["M18"]'::jsonb, true),
  (24, 'M24', 'Barcodes & Multi-Tier Pricing', 'الباركود وشرائح التسعير', 'E3', 'V1.0 Universal', '/items/barcodes', 'item.read', '["M18"]'::jsonb, true),
  (25, 'M25', 'Cash Management', 'إدارة النقدية', 'E2', 'V1.0 Universal', '/cash-accounts', 'cash_account.read', '["M02"]'::jsonb, true),
  (26, 'M26', 'Treasury Transfers', 'تحويلات الخزينة', 'E2', 'V1.0 Universal', '/treasury-transfers', 'treasury_transfer.read', '["M25"]'::jsonb, true),
  (27, 'M27', 'Bank Accounts', 'الحسابات البنكية', 'E2', 'V1.0 Universal', '/bank-accounts', 'bank_account.read', '["M02"]'::jsonb, true),
  (28, 'M28', 'Cash Receipts & Payments', 'سندات القبض والصرف', 'E2', 'V1.0 Universal', '/cash-receipts', 'cash_receipt.read', '["M25","M27"]'::jsonb, true),
  (29, 'M29', 'Bank Reconciliation & Control', 'التسوية البنكية ومطابقة الذمم', 'E2', 'V1.0 Universal', '/reconciliation/subledger-to-gl', 'bank_reconciliation.read', '["M27"]'::jsonb, true),
  (30, 'M30', 'AR/AP Allocations & Aging', 'تخصيص الدفعات وأعمار الذمم', 'E2', 'V1.0 Universal', '/allocations', 'allocation.read', '["M10","M16","M28"]'::jsonb, true),
  (31, 'M31', 'Multi-Currency FX Revaluation', 'إعادة تقييم فروقات العملات', 'E2', 'V1.0 Universal', '/fx-revaluation', 'exchange_rate.read', '["M01"]'::jsonb, true),
  (32, 'M32', 'Fixed Assets', 'الأصول الثابتة', 'E4', 'V1.0 Universal', '/fixed-assets', 'fixed_asset.read', '["M02"]'::jsonb, true),
  (33, 'M33', 'Depreciation Runs', 'الإهلاك الدوري', 'E4', 'V1.0 Universal', '/depreciation-runs', 'depreciation.read', '["M32"]'::jsonb, true),
  (34, 'M34', 'Operational Expenses', 'المصروفات التشغيلية', 'E4', 'V1.0 Universal', '/expenses', 'expense_claim.read', '["M02"]'::jsonb, true),
  (35, 'M35', 'Cost Centers & Dimensions', 'مراكز التكلفة والأبعاد التحليلية', 'E4', 'V1.0 Universal', '/cost-centers', 'account.read', '["M01"]'::jsonb, false),
  (36, 'M36', 'Budgets & Variance Control', 'الموازنات التقديرية والانحرافات', 'E4', 'V1.0 Universal', '/budgets', 'report.financial.read', '["M35"]'::jsonb, false),
  (37, 'M37', 'Employees & HR Directory', 'الموظفون وشؤون العاملين', 'E4', 'V1.0 Universal', '/employees', 'entity.members.read', '[]'::jsonb, false),
  (38, 'M38', 'Payroll Runs & Disbursement', 'مسيرات الرواتب والأجور', 'E4', 'V1.0 Universal', '/payroll-runs', 'expense_claim.read', '["M37","M25"]'::jsonb, false),
  (39, 'M39', 'Asset & Property Rental Leases', 'إدارة الإيجارات وعقود الأصول', 'E4', 'V1.0 Universal', '/rentals/contracts', 'fixed_asset.read', '["M32"]'::jsonb, false),
  (40, 'M40', 'Projects & Time Tracking', 'المشاريع وسجل ساعات العمل', 'E4', 'V1.0 Universal', '/projects', 'entity.read', '["M35"]'::jsonb, false),
  (41, 'M41', 'Work Orders & Maintenance', 'أوامر العمل والصيانة', 'E4', 'V1.0 Universal', '/work-orders', 'entity.read', '["M32"]'::jsonb, false),
  (42, 'M42', 'Bill of Materials (BOM)', 'قوائم مكونات التصنيع (BOM)', 'E4', 'V1.0 Universal', '/boms', 'item.read', '["M18"]'::jsonb, false),
  (43, 'M43', 'Production & Manufacturing Orders', 'أوامر الإنتاج والتصنيع', 'E4', 'V1.0 Universal', '/production-orders', 'item.read', '["M42","M18"]'::jsonb, false),
  (44, 'M44', 'Resource Bookings & Rentals', 'حجوزات الموارد والتأجير', 'E4', 'V1.0 Universal', '/bookings', 'entity.read', '[]'::jsonb, false),
  (45, 'M45', 'Maker-Checker Approvals', 'الاعتمادات والموافقات', 'E2', 'V1.0 Universal', '/approvals', 'approval.read', '[]'::jsonb, true),
  (46, 'M46', 'CRM Leads & Opportunities', 'علاقات العملاء والفرص البيعية', 'E4', 'V1.0 Universal', '/crm/leads', 'party_identity.read', '["M04"]'::jsonb, false),
  (47, 'M47', 'Multi-Branch & Site Operations', 'إدارة الفروع والمواقع', 'E4', 'V1.0 Universal', '/sites', 'site.read', '[]'::jsonb, false),
  (48, 'M48', 'Roles & 187 Permissions', 'الأدوار والصلاحيات (187)', 'E1', 'V1.0 Universal', '/rbac/catalog', 'role.read', '[]'::jsonb, true),
  (49, 'M49', 'Document Attachments & Private Media', 'المرفقات ومخزن الوسائط الخاص', 'E4', 'V1.0 Universal', '/attachments', 'attachment.read', '[]'::jsonb, false),
  (50, 'M50', 'Multi-Step Approval Workflows', 'سلاسل الاعتماد متعددة المراحل', 'E4', 'V1.0 Universal', '/approval-workflows', 'approval.read', '["M45"]'::jsonb, false),
  (51, 'M51', 'Notifications & Escalations', 'التنبيهات والتصعيد الإداري', 'E5', 'V1.0 Universal', '/notifications', 'entity.read', '[]'::jsonb, true),
  (52, 'M52', 'Core Financial Reports', 'التقارير المالية والمطابقة', 'E2', 'V1.0 Universal', '/reports/trial-balance', 'report.financial.read', '["M01"]'::jsonb, true),
  (53, 'M53', 'Custom Financial Report Builder', 'منشئ التقارير المالية المخصصة', 'E5', 'V1.0 Universal', '/custom-reports', 'report.financial.read', '["M52"]'::jsonb, false),
  (54, 'M54', 'Regional E-Invoicing & Compliance', 'إضافات الفوترة الإلكترونية والامتثال', 'E5', 'V1.0 Universal', '/tax-plugins', 'tax_policy.read', '["M10"]'::jsonb, false),
  (55, 'M55', 'Audit & Compliance Log', 'سجل التدقيق والامتثال', 'E1', 'V1.0 Universal', '/audit-events', 'audit_event.read', '[]'::jsonb, true),
  (56, 'M56', 'Encrypted Backup & Restore', 'النسخ الاحتياطي والاستعادة', 'E5', 'V1.0 Universal', '/backup-jobs', 'export.backup.export', '[]'::jsonb, false),
  (57, 'M57', 'Offline Sync & Device Trust', 'المزامنة والأجهزة الموثوقة', 'E5', 'V1.0 Universal', '/idempotency', 'entity.read', '[]'::jsonb, true),
  (58, 'M58', 'Safe CSV/PDF Export', 'التصدير الآمن CSV/PDF', 'E5', 'V1.0 Universal', '/exports', 'export.csv', '[]'::jsonb, true),
  (59, 'M59', 'A4 Printing & Stationery Layouts', 'الطباعة المكتبية A4 وتنسيقات المستندات', 'E5', 'V1.0 Universal', '/printing/a4', 'export.pdf', '["M58"]'::jsonb, false),
  (60, 'M60', 'Thermal Printing 80mm & Hardware', 'الطباعة الحرارية 80mm والتجهيزات', 'E5', 'V1.0 Universal', '/hardware/printers', 'entity.read', '["M09"]'::jsonb, false)
ON CONFLICT (functional_module_id) DO UPDATE SET
  module_code = EXCLUDED.module_code,
  name_en = EXCLUDED.name_en,
  name_ar = EXCLUDED.name_ar,
  execution_wave = EXCLUDED.execution_wave,
  release_target = EXCLUDED.release_target,
  canonical_path = EXCLUDED.canonical_path,
  required_read_permission = EXCLUDED.required_read_permission,
  dependencies = EXCLUDED.dependencies,
  is_implemented = EXCLUDED.is_implemented;

-- 2. M03 Named Journals Table (tenant-scoped, FORCE RLS, REVOKE TRUNCATE)
CREATE TABLE IF NOT EXISTS public.journals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  journal_type TEXT NOT NULL CHECK (journal_type IN ('general', 'sales', 'purchase', 'cash', 'bank', 'adjustment')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  version BIGINT NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  created_by_name TEXT NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  updated_by_name TEXT NOT NULL,
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, id),
  UNIQUE (accounting_entity_id, code)
);

CREATE INDEX IF NOT EXISTS idx_journals_ae_active
  ON public.journals (accounting_entity_id, is_active, code);

ALTER TABLE public.journals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journals FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.journals FROM PUBLIC;
REVOKE TRUNCATE ON TABLE public.journals FROM PUBLIC, mizan_app, mizan_internal;
GRANT SELECT, INSERT, UPDATE ON TABLE public.journals TO mizan_app, mizan_internal;

DROP POLICY IF EXISTS p_rls_journals ON public.journals;
CREATE POLICY p_rls_journals ON public.journals
  USING (accounting_entity_id = public.fn_current_ae_id())
  WITH CHECK (accounting_entity_id = public.fn_current_ae_id());

-- 3. Optional Named Journal Reference on journal_entries (backward-compatible)
ALTER TABLE public.journal_entries
  ADD COLUMN IF NOT EXISTS journal_id UUID NULL;

CREATE INDEX IF NOT EXISTS idx_journal_entries_ae_journal
  ON public.journal_entries (accounting_entity_id, journal_id)
  WHERE journal_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_journal_entries_journal'
  ) THEN
    ALTER TABLE public.journal_entries
      ADD CONSTRAINT fk_journal_entries_journal
      FOREIGN KEY (accounting_entity_id, journal_id)
      REFERENCES public.journals (accounting_entity_id, id);
  END IF;
END $$;
