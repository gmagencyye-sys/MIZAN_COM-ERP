-- =============================================================================
-- MIZAN ERP — Forward-Only Migration 0029:
--   PR #13: Expand canonical RBAC catalog to 257 keys and align E4/E5 registry reads.
-- Strictly additive: no table/schema/RLS changes; migrations 0001..0028 remain immutable.
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_expected INTEGER;
  v_updated INTEGER;
BEGIN
  SELECT count(*) INTO v_expected
  FROM public.universal_modules_registry
  WHERE (module_code, required_read_permission) IN (
    ('M38', 'expense_claim.read'), ('M40', 'entity.read'),
    ('M41', 'entity.read'), ('M42', 'item.read'),
    ('M43', 'item.read'), ('M44', 'entity.read'),
    ('M46', 'party_identity.read'), ('M50', 'approval.read'),
    ('M53', 'report.financial.read'), ('M54', 'tax_policy.read'),
    ('M59', 'export.pdf'), ('M60', 'entity.read')
  );
  IF v_expected <> 12 THEN
    RAISE EXCEPTION 'PR13_RBAC_REGISTRY_PRECONDITION_FAILED: expected 12 legacy module mappings, found %', v_expected;
  END IF;

  SELECT count(*) INTO v_expected
  FROM public.universal_modules_registry
  WHERE module_code = 'M48'
    AND name_en = 'Roles & 187 Permissions'
    AND name_ar = 'الأدوار والصلاحيات (187)';
  IF v_expected <> 1 THEN
    RAISE EXCEPTION 'PR13_RBAC_M48_PRECONDITION_FAILED: expected exact legacy M48 label, found %', v_expected;
  END IF;

  UPDATE public.universal_modules_registry
  SET required_read_permission = CASE module_code
    WHEN 'M38' THEN 'payroll_run.read'
    WHEN 'M40' THEN 'project.read'
    WHEN 'M41' THEN 'work_order.read'
    WHEN 'M42' THEN 'bom.read'
    WHEN 'M43' THEN 'production_order.read'
    WHEN 'M44' THEN 'booking.read'
    WHEN 'M46' THEN 'crm_lead.read'
    WHEN 'M50' THEN 'approval_workflow.read'
    WHEN 'M53' THEN 'custom_report.read'
    WHEN 'M54' THEN 'e_invoice.read'
    WHEN 'M59' THEN 'print_layout.read'
    WHEN 'M60' THEN 'printer_profile.read'
  END,
  updated_at_utc = now()
  WHERE module_code IN ('M38','M40','M41','M42','M43','M44','M46','M50','M53','M54','M59','M60');
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 12 THEN
    RAISE EXCEPTION 'PR13_RBAC_REGISTRY_UPDATE_FAILED: expected 12 updated rows, found %', v_updated;
  END IF;

  UPDATE public.universal_modules_registry
  SET name_en = 'Roles & Permissions',
      name_ar = 'الأدوار والصلاحيات',
      updated_at_utc = now()
  WHERE module_code = 'M48'
    AND name_en = 'Roles & 187 Permissions'
    AND name_ar = 'الأدوار والصلاحيات (187)';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'PR13_RBAC_M48_UPDATE_FAILED: expected 1 updated row, found %', v_updated;
  END IF;
END $$;

COMMIT;
