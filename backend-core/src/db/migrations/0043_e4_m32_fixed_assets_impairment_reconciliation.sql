-- =============================================================================
-- MIZAN ERP — Forward-Only Migration 0043
-- E4 PR-B (M32): Fixed Assets Impairment Base Minor & Reconciliation View Update
-- =============================================================================

ALTER TABLE public.fixed_assets
  ADD COLUMN IF NOT EXISTS impairment_base_minor BIGINT NOT NULL DEFAULT 0
    CHECK (impairment_base_minor >= 0);

CREATE OR REPLACE VIEW public.v_reconciliation_fixed_assets
WITH (security_invoker = true) AS
WITH scope AS (
  SELECT public.fn_current_ae_id() AS accounting_entity_id
  WHERE public.fn_current_ae_id() IS NOT NULL
),
base_cfg AS (
  SELECT COUNT(*)::INTEGER AS base_currency_count
  FROM public.currencies c
  JOIN scope s ON s.accounting_entity_id = c.accounting_entity_id
  WHERE c.is_base = true
),
asset_ctrl AS (
  SELECT pm.accounting_entity_id, pm.account_id
  FROM public.posting_maps pm
  JOIN scope s ON s.accounting_entity_id = pm.accounting_entity_id
  WHERE pm.mapping_key = 'fixed_asset_control' AND pm.is_active = true
),
accum_ctrl AS (
  SELECT pm.accounting_entity_id, pm.account_id
  FROM public.posting_maps pm
  JOIN scope s ON s.accounting_entity_id = pm.accounting_entity_id
  WHERE pm.mapping_key = 'accumulated_depreciation' AND pm.is_active = true
),
fa_accounts AS (
  SELECT DISTINCT accounting_entity_id, account_id FROM asset_ctrl
  UNION
  SELECT DISTINCT accounting_entity_id, account_id FROM accum_ctrl
),
subledger_agg AS (
  SELECT
    COALESCE(
      SUM(
        fa.acquisition_cost_base_minor::NUMERIC
        - fa.accumulated_depreciation_base_minor::NUMERIC
        - fa.impairment_base_minor::NUMERIC
      ),
      0::NUMERIC
    ) AS subledger_num,
    COALESCE(SUM(fa.acquisition_cost_base_minor::NUMERIC), 0::NUMERIC) AS gross_cost_num,
    COALESCE(SUM(fa.accumulated_depreciation_base_minor::NUMERIC), 0::NUMERIC) AS accum_depr_num
  FROM public.fixed_assets fa
  JOIN scope s ON s.accounting_entity_id = fa.accounting_entity_id
  WHERE fa.status IN ('capitalized', 'active', 'impaired', 'suspended')
    AND fa.capitalization_je_id IS NOT NULL
),
gl_agg AS (
  SELECT COALESCE(SUM(p.base_amount_minor::NUMERIC), 0::NUMERIC) AS gl_num
  FROM public.postings p
  JOIN fa_accounts a
    ON a.accounting_entity_id = p.accounting_entity_id
   AND a.account_id = p.account_id
),
calc AS (
  SELECT
    s.accounting_entity_id,
    (ac.account_id IS NOT NULL AND ad.account_id IS NOT NULL) AS control_account_mapped,
    bc.base_currency_count,
    sa.subledger_num,
    sa.gross_cost_num,
    sa.accum_depr_num,
    ga.gl_num
  FROM scope s
  CROSS JOIN base_cfg bc
  CROSS JOIN subledger_agg sa
  CROSS JOIN gl_agg ga
  LEFT JOIN asset_ctrl ac ON ac.accounting_entity_id = s.accounting_entity_id
  LEFT JOIN accum_ctrl ad ON ad.accounting_entity_id = s.accounting_entity_id
)
SELECT
  accounting_entity_id,
  'FIXED_ASSETS'::TEXT AS subledger_code,
  control_account_mapped,
  public.fn_checked_numeric_to_bigint(gross_cost_num, 'FA_GROSS_COST') AS gross_cost_minor,
  public.fn_checked_numeric_to_bigint(accum_depr_num, 'FA_ACCUM_DEPR') AS accum_depr_minor,
  public.fn_checked_numeric_to_bigint(subledger_num, 'FA_SUBLEDGER') AS subledger_minor,
  public.fn_checked_numeric_to_bigint(gl_num, 'FA_GL') AS gl_minor,
  public.fn_checked_numeric_to_bigint(subledger_num - gl_num, 'FA_VARIANCE') AS variance_minor,
  (
    control_account_mapped
    AND base_currency_count = 1
    AND subledger_num = gl_num
  ) AS reconciled,
  CASE
    WHEN NOT control_account_mapped THEN 'CONTROL_ACCOUNT_UNMAPPED'::TEXT
    WHEN base_currency_count <> 1 THEN 'BASE_CURRENCY_MISSING_OR_AMBIGUOUS'::TEXT
    WHEN subledger_num <> gl_num THEN 'SUBLEDGER_GL_VARIANCE_MISMATCH'::TEXT
    ELSE NULL::TEXT
  END AS fail_closed_reason
FROM calc;

GRANT SELECT ON public.v_reconciliation_fixed_assets TO mizan_app, mizan_internal;
