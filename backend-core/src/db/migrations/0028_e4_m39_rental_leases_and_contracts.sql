-- =============================================================================
-- MIZAN ERP — Forward-Only Migration 0028
-- Wave E4 Slice 3: M39 Asset & Property Rental Leases, Contracts, Security
-- Deposits, Installment Schedule, M28 Collections/Refunds & Multi-Currency FX
--
-- Preserves Migration 0012 posted-document immutability:
--   * rental_installments allows UPDATE only when status IN ('due', 'partial').
--   * No UPDATE is executed against rental_installments in Migration 0028.
--   * All new constraints are validated after fail-closed pre-checks.
-- Zero floating-point types; all money is BIGINT minor units and FX is NUMERIC(18,6).
-- Two new append-only tenant tables receive ENABLE + FORCE RLS (149 -> 151).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Fail-Closed Legacy Integrity Pre-Checks (never delete or silently mutate)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.rental_assets ra
    WHERE NOT EXISTS (
      SELECT 1 FROM public.currencies c
      WHERE c.accounting_entity_id = ra.accounting_entity_id
        AND c.code = ra.currency_code
    )
  ) THEN
    RAISE EXCEPTION 'M39_LEGACY_RENTAL_ASSET_CURRENCY_INVALID: reconcile rental_assets currency_code before Migration 0028';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.rental_contracts rc
    LEFT JOIN public.rental_assets ra ON ra.id = rc.rental_asset_id
    LEFT JOIN public.accounting_entity_party_links pl ON pl.id = rc.party_link_id
    LEFT JOIN public.currencies c ON c.accounting_entity_id = rc.accounting_entity_id AND c.code = rc.currency_code
    WHERE ra.id IS NULL OR ra.accounting_entity_id <> rc.accounting_entity_id
       OR pl.id IS NULL OR pl.accounting_entity_id <> rc.accounting_entity_id
       OR c.code IS NULL
  ) THEN
    RAISE EXCEPTION 'M39_LEGACY_RENTAL_CONTRACT_SCOPE_INVALID: reconcile cross-entity asset/party/currency references before Migration 0028';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.rental_contracts rc
    WHERE rc.status = 'active'
    GROUP BY rc.accounting_entity_id, rc.rental_asset_id
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'M39_LEGACY_DUPLICATE_ACTIVE_LEASE: duplicate active rental_contracts exist for the same rental_asset_id; reconcile before Migration 0028';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.rental_installments ri
    LEFT JOIN public.rental_contracts rc ON rc.id = ri.rental_contract_id
    WHERE rc.id IS NULL
       OR rc.accounting_entity_id <> ri.accounting_entity_id
       OR ri.amount_collected_minor > ri.amount_due_minor
       OR (
         ri.journal_entry_id IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM public.journal_entries je
           WHERE je.accounting_entity_id = ri.accounting_entity_id
             AND je.id = ri.journal_entry_id
         )
       )
  ) THEN
    RAISE EXCEPTION 'M39_LEGACY_INSTALLMENT_INTEGRITY_INVALID: reconcile rental_installments contract/collection/JE invariants before Migration 0028';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 1. M39 Rental Assets — tenant-safe additive upgrade
-- -----------------------------------------------------------------------------
ALTER TABLE public.rental_assets
  ADD COLUMN IF NOT EXISTS description TEXT NULL,
  ADD COLUMN IF NOT EXISTS location TEXT NULL,
  ADD COLUMN IF NOT EXISTS cost_center_id UUID NULL,
  ADD COLUMN IF NOT EXISTS fixed_asset_id UUID NULL,
  ADD COLUMN IF NOT EXISTS updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE public.rental_assets
  ADD CONSTRAINT uq_rental_assets_ae_id UNIQUE (accounting_entity_id, id),
  ADD CONSTRAINT fk_rental_assets_ae_currency
    FOREIGN KEY (accounting_entity_id, currency_code)
    REFERENCES public.currencies (accounting_entity_id, code),
  ADD CONSTRAINT fk_rental_assets_ae_cost_center
    FOREIGN KEY (accounting_entity_id, cost_center_id)
    REFERENCES public.cost_centers (accounting_entity_id, id),
  ADD CONSTRAINT fk_rental_assets_ae_fixed_asset
    FOREIGN KEY (accounting_entity_id, fixed_asset_id)
    REFERENCES public.fixed_assets (accounting_entity_id, id);

-- -----------------------------------------------------------------------------
-- 2. M39 Rental Contracts — draft default, lease types, FX, accounts, active lock
-- -----------------------------------------------------------------------------
ALTER TABLE public.rental_contracts
  ALTER COLUMN status SET DEFAULT 'draft';

ALTER TABLE public.rental_contracts
  ADD COLUMN IF NOT EXISTS lease_type TEXT NOT NULL DEFAULT 'operating',
  ADD COLUMN IF NOT EXISTS billing_frequency TEXT NOT NULL DEFAULT 'monthly',
  ADD COLUMN IF NOT EXISTS first_due_date DATE NULL,
  ADD COLUMN IF NOT EXISTS installment_count INTEGER NULL,
  ADD COLUMN IF NOT EXISTS down_payment_minor BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS balloon_payment_minor BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS guarantor_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS guarantor_phone TEXT NULL,
  ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC(18,6) NULL,
  ADD COLUMN IF NOT EXISTS cost_center_id UUID NULL,
  ADD COLUMN IF NOT EXISTS rental_receivable_account_id UUID NULL,
  ADD COLUMN IF NOT EXISTS rental_revenue_account_id UUID NULL,
  ADD COLUMN IF NOT EXISTS security_deposit_liability_account_id UUID NULL,
  ADD COLUMN IF NOT EXISTS deposit_forfeiture_income_account_id UUID NULL,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT NULL,
  ADD COLUMN IF NOT EXISTS custom_schedule_json JSONB NULL,
  ADD COLUMN IF NOT EXISTS notes TEXT NULL,
  ADD COLUMN IF NOT EXISTS activated_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS activated_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS closed_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS closed_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS terminated_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS terminated_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS termination_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE public.rental_contracts
  ADD CONSTRAINT uq_rental_contracts_ae_id UNIQUE (accounting_entity_id, id),
  ADD CONSTRAINT chk_rental_contracts_lease_type
    CHECK (lease_type IN ('operating', 'lease_to_own')),
  ADD CONSTRAINT chk_rental_contracts_billing_frequency
    CHECK (billing_frequency IN ('monthly', 'quarterly', 'semiannual', 'annual', 'custom')),
  ADD CONSTRAINT chk_rental_contracts_custom_schedule_array
    CHECK (custom_schedule_json IS NULL OR jsonb_typeof(custom_schedule_json) = 'array'),
  ADD CONSTRAINT chk_rental_contracts_first_due_date
    CHECK (first_due_date IS NULL OR (first_due_date >= start_date AND first_due_date <= end_date)),
  ADD CONSTRAINT chk_rental_contracts_installment_count
    CHECK (installment_count IS NULL OR installment_count >= 1),
  ADD CONSTRAINT chk_rental_contracts_down_payment_nonnegative
    CHECK (down_payment_minor >= 0),
  ADD CONSTRAINT chk_rental_contracts_balloon_payment_nonnegative
    CHECK (balloon_payment_minor >= 0),
  ADD CONSTRAINT chk_rental_contracts_exchange_rate_positive
    CHECK (exchange_rate IS NULL OR exchange_rate > 0),
  ADD CONSTRAINT fk_rental_contracts_ae_asset
    FOREIGN KEY (accounting_entity_id, rental_asset_id)
    REFERENCES public.rental_assets (accounting_entity_id, id),
  ADD CONSTRAINT fk_rental_contracts_ae_party
    FOREIGN KEY (accounting_entity_id, party_link_id)
    REFERENCES public.accounting_entity_party_links (accounting_entity_id, id),
  ADD CONSTRAINT fk_rental_contracts_ae_currency
    FOREIGN KEY (accounting_entity_id, currency_code)
    REFERENCES public.currencies (accounting_entity_id, code),
  ADD CONSTRAINT fk_rental_contracts_ae_cost_center
    FOREIGN KEY (accounting_entity_id, cost_center_id)
    REFERENCES public.cost_centers (accounting_entity_id, id),
  ADD CONSTRAINT fk_rental_contracts_ae_receivable_acc
    FOREIGN KEY (accounting_entity_id, rental_receivable_account_id)
    REFERENCES public.ledger_accounts (accounting_entity_id, id),
  ADD CONSTRAINT fk_rental_contracts_ae_revenue_acc
    FOREIGN KEY (accounting_entity_id, rental_revenue_account_id)
    REFERENCES public.ledger_accounts (accounting_entity_id, id),
  ADD CONSTRAINT fk_rental_contracts_ae_deposit_liab_acc
    FOREIGN KEY (accounting_entity_id, security_deposit_liability_account_id)
    REFERENCES public.ledger_accounts (accounting_entity_id, id),
  ADD CONSTRAINT fk_rental_contracts_ae_forfeiture_acc
    FOREIGN KEY (accounting_entity_id, deposit_forfeiture_income_account_id)
    REFERENCES public.ledger_accounts (accounting_entity_id, id);

CREATE UNIQUE INDEX uq_rental_contracts_active_asset
  ON public.rental_contracts (accounting_entity_id, rental_asset_id)
  WHERE status = 'active';

CREATE UNIQUE INDEX uq_rental_contracts_ae_idempotency
  ON public.rental_contracts (accounting_entity_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 3. M39 Rental Installments — currency, FX accrual, waive metadata & VALID checks
-- -----------------------------------------------------------------------------
ALTER TABLE public.rental_installments
  ADD COLUMN IF NOT EXISTS currency_code TEXT NULL,
  ADD COLUMN IF NOT EXISTS accrual_exchange_rate NUMERIC(18,6) NULL,
  ADD COLUMN IF NOT EXISTS accrued_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS waived_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS waived_reason TEXT NULL;

ALTER TABLE public.rental_installments
  ADD CONSTRAINT uq_rental_installments_ae_id UNIQUE (accounting_entity_id, id),
  ADD CONSTRAINT chk_rental_installments_accrual_fx_positive
    CHECK (accrual_exchange_rate IS NULL OR accrual_exchange_rate > 0),
  ADD CONSTRAINT chk_rental_installments_collected_le_due
    CHECK (amount_collected_minor <= amount_due_minor),
  ADD CONSTRAINT fk_rental_installments_ae_contract
    FOREIGN KEY (accounting_entity_id, rental_contract_id)
    REFERENCES public.rental_contracts (accounting_entity_id, id),
  ADD CONSTRAINT fk_rental_installments_ae_currency
    FOREIGN KEY (accounting_entity_id, currency_code)
    REFERENCES public.currencies (accounting_entity_id, code),
  ADD CONSTRAINT fk_rental_installments_ae_je
    FOREIGN KEY (accounting_entity_id, journal_entry_id)
    REFERENCES public.journal_entries (accounting_entity_id, id);

-- -----------------------------------------------------------------------------
-- 4. Append-only Installment Collections (M28 Cash Receipts Linkage)
-- -----------------------------------------------------------------------------
CREATE TABLE public.rental_installment_collections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  rental_contract_id UUID NOT NULL,
  rental_installment_id UUID NOT NULL,
  cash_receipt_id UUID NOT NULL,
  idempotency_key TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  exchange_rate NUMERIC(18,6) NOT NULL CHECK (exchange_rate > 0),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  base_amount_minor BIGINT NOT NULL CHECK (base_amount_minor > 0),
  journal_entry_id UUID NOT NULL,
  created_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, id),
  UNIQUE (accounting_entity_id, idempotency_key),
  UNIQUE (accounting_entity_id, cash_receipt_id),
  FOREIGN KEY (accounting_entity_id, rental_contract_id)
    REFERENCES public.rental_contracts (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, rental_installment_id)
    REFERENCES public.rental_installments (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, cash_receipt_id)
    REFERENCES public.cash_receipts (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, currency_code)
    REFERENCES public.currencies (accounting_entity_id, code),
  FOREIGN KEY (accounting_entity_id, journal_entry_id)
    REFERENCES public.journal_entries (accounting_entity_id, id)
);

-- -----------------------------------------------------------------------------
-- 5. Append-only Security Deposit Ledger (M28 Cash Receipts & Payments Linkage)
-- -----------------------------------------------------------------------------
CREATE TABLE public.rental_deposit_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accounting_entity_id UUID NOT NULL REFERENCES public.accounting_entities(id),
  rental_contract_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('collect', 'refund', 'forfeit')),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  base_amount_minor BIGINT NOT NULL CHECK (base_amount_minor > 0),
  liability_base_amount_minor BIGINT NOT NULL CHECK (liability_base_amount_minor > 0),
  currency_code TEXT NOT NULL,
  exchange_rate NUMERIC(18,6) NOT NULL CHECK (exchange_rate > 0),
  cash_receipt_id UUID NULL,
  payment_id UUID NULL,
  journal_entry_id UUID NOT NULL,
  notes TEXT NULL,
  idempotency_key TEXT NOT NULL,
  created_by_user_id UUID NOT NULL REFERENCES public.principals(id),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (accounting_entity_id, id),
  UNIQUE (accounting_entity_id, idempotency_key),
  CHECK (
    (kind = 'collect' AND cash_receipt_id IS NOT NULL AND payment_id IS NULL) OR
    (kind = 'refund' AND payment_id IS NOT NULL AND cash_receipt_id IS NULL) OR
    (kind = 'forfeit' AND cash_receipt_id IS NULL AND payment_id IS NULL)
  ),
  FOREIGN KEY (accounting_entity_id, rental_contract_id)
    REFERENCES public.rental_contracts (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, currency_code)
    REFERENCES public.currencies (accounting_entity_id, code),
  FOREIGN KEY (accounting_entity_id, cash_receipt_id)
    REFERENCES public.cash_receipts (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, payment_id)
    REFERENCES public.payments (accounting_entity_id, id),
  FOREIGN KEY (accounting_entity_id, journal_entry_id)
    REFERENCES public.journal_entries (accounting_entity_id, id)
);

CREATE UNIQUE INDEX uq_rental_deposit_transactions_ae_receipt
  ON public.rental_deposit_transactions (accounting_entity_id, cash_receipt_id)
  WHERE cash_receipt_id IS NOT NULL;

CREATE UNIQUE INDEX uq_rental_deposit_transactions_ae_payment
  ON public.rental_deposit_transactions (accounting_entity_id, payment_id)
  WHERE payment_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 6. Append-Only Triggers + ENABLE/FORCE RLS on 2 new tables (149 -> 151)
-- -----------------------------------------------------------------------------
CREATE TRIGGER trg_rental_installment_collections_append_only
BEFORE UPDATE OR DELETE ON public.rental_installment_collections
FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_append_only();

CREATE TRIGGER trg_rental_installment_collections_no_truncate
BEFORE TRUNCATE ON public.rental_installment_collections
FOR EACH STATEMENT EXECUTE FUNCTION public.fn_enforce_append_only();

CREATE TRIGGER trg_rental_deposit_transactions_append_only
BEFORE UPDATE OR DELETE ON public.rental_deposit_transactions
FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_append_only();

CREATE TRIGGER trg_rental_deposit_transactions_no_truncate
BEFORE TRUNCATE ON public.rental_deposit_transactions
FOR EACH STATEMENT EXECUTE FUNCTION public.fn_enforce_append_only();

DO $$
DECLARE
  v_tbl TEXT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'rental_installment_collections',
    'rental_deposit_transactions'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'p_rls_' || v_tbl, v_tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL USING (accounting_entity_id = public.fn_current_ae_id()) WITH CHECK (accounting_entity_id = public.fn_current_ae_id())',
      'p_rls_' || v_tbl, v_tbl
    );
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', v_tbl);
    EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.%I FROM PUBLIC, mizan_app, mizan_internal', v_tbl);
    EXECUTE format('GRANT SELECT, INSERT ON TABLE public.%I TO mizan_app, mizan_internal', v_tbl);
  END LOOP;
END $$;

REVOKE TRUNCATE ON TABLE public.rental_assets, public.rental_contracts, public.rental_installments
  FROM PUBLIC, mizan_app, mizan_internal;

-- -----------------------------------------------------------------------------
-- 7. Supporting Indexes
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_rental_contracts_ae_status_end
  ON public.rental_contracts (accounting_entity_id, status, end_date);

CREATE INDEX IF NOT EXISTS idx_rental_installments_ae_status_due
  ON public.rental_installments (accounting_entity_id, rental_contract_id, status, due_date);

CREATE INDEX IF NOT EXISTS idx_rental_installment_collections_ae_inst
  ON public.rental_installment_collections (accounting_entity_id, rental_installment_id);

CREATE INDEX IF NOT EXISTS idx_rental_deposit_transactions_ae_contract
  ON public.rental_deposit_transactions (accounting_entity_id, rental_contract_id, kind);
