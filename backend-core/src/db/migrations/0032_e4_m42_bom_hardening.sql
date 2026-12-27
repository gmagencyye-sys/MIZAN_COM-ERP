-- =============================================================================
-- MIZAN ERP — Forward-Only Migration 0032
-- Wave E4 Slice 6: M42 Bill of Materials (BOM)
--
-- Additive upgrade of existing bom_headers / bom_lines only.
-- No new tables; FORCE RLS remains 151. No production_orders changes.
-- Quantities remain BIGINT minor-scaled integers; no money/currency fields.
-- =============================================================================

-- 0. Fail-Closed legacy-data and registry preconditions.
DO $$
DECLARE
  v_registry_count INTEGER;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.bom_headers h
    LEFT JOIN public.items i
      ON i.accounting_entity_id = h.accounting_entity_id AND i.id = h.finished_item_id
    WHERE i.id IS NULL OR h.output_qty_scaled <= 0 OR h.unit_scale NOT BETWEEN 0 AND 6
       OR length(btrim(h.bom_code)) = 0
  ) THEN
    RAISE EXCEPTION 'M42_LEGACY_BOM_HEADER_INTEGRITY_INVALID: reconcile headers before Migration 0032';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.bom_lines l
    LEFT JOIN public.bom_headers h
      ON h.accounting_entity_id = l.accounting_entity_id AND h.id = l.bom_header_id
    LEFT JOIN public.items i
      ON i.accounting_entity_id = l.accounting_entity_id AND i.id = l.component_item_id
    WHERE h.id IS NULL OR i.id IS NULL OR l.required_qty_scaled <= 0
       OR l.unit_scale NOT BETWEEN 0 AND 6
       OR i.id = h.finished_item_id
  ) THEN
    RAISE EXCEPTION 'M42_LEGACY_BOM_LINE_INTEGRITY_INVALID: reconcile lines before Migration 0032';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.bom_lines
    GROUP BY accounting_entity_id, bom_header_id, component_item_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'M42_LEGACY_DUPLICATE_COMPONENTS: reconcile duplicate components before Migration 0032';
  END IF;

  SELECT count(*) INTO v_registry_count
  FROM public.universal_modules_registry WHERE module_code = 'M42';
  IF v_registry_count <> 1 THEN
    RAISE EXCEPTION 'M42_REGISTRY_PRECONDITION_FAILED: expected exactly one M42 row, found %', v_registry_count;
  END IF;
END $$;

-- 1. Additive header and line attributes. Backfill stable line numbers.
ALTER TABLE public.bom_headers
  ADD COLUMN IF NOT EXISTS version_number INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS supersedes_bom_header_id UUID NULL,
  ADD COLUMN IF NOT EXISTS effective_from DATE NULL,
  ADD COLUMN IF NOT EXISTS effective_to DATE NULL,
  ADD COLUMN IF NOT EXISTS notes TEXT NULL,
  ADD COLUMN IF NOT EXISTS deactivation_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS deactivated_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS deactivated_at_utc TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT NULL,
  ADD COLUMN IF NOT EXISTS created_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS updated_by_user_id UUID NULL REFERENCES public.principals(id),
  ADD COLUMN IF NOT EXISTS created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE public.bom_lines
  ADD COLUMN IF NOT EXISTS line_no INTEGER;

WITH numbered AS (
  SELECT id, row_number() OVER (
    PARTITION BY accounting_entity_id, bom_header_id ORDER BY id
  )::INTEGER AS line_no
  FROM public.bom_lines
)
UPDATE public.bom_lines l
SET line_no = numbered.line_no
FROM numbered
WHERE numbered.id = l.id AND l.line_no IS NULL;

ALTER TABLE public.bom_lines
  ALTER COLUMN line_no SET NOT NULL;

-- 2. Composite tenant keys and checks, without duplicating existing constraints.
DO $$
DECLARE
  v_fk_name TEXT;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.bom_headers'::regclass AND contype = 'u'
      AND pg_get_constraintdef(oid) = 'UNIQUE (accounting_entity_id, id)'
  ) THEN
    ALTER TABLE public.bom_headers
      ADD CONSTRAINT uq_bom_headers_ae_id UNIQUE (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.bom_lines'::regclass AND contype = 'u'
      AND pg_get_constraintdef(oid) = 'UNIQUE (accounting_entity_id, id)'
  ) THEN
    ALTER TABLE public.bom_lines
      ADD CONSTRAINT uq_bom_lines_ae_id UNIQUE (accounting_entity_id, id);
  END IF;

  -- Remove only legacy single-column FKs on the four BOM reference columns.
  FOR v_fk_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
    WHERE con.contype = 'f'
      AND array_length(con.conkey, 1) = 1
      AND (
        (con.conrelid = 'public.bom_headers'::regclass AND att.attname = 'finished_item_id')
        OR (con.conrelid = 'public.bom_lines'::regclass AND att.attname IN ('bom_header_id', 'component_item_id'))
      )
  LOOP
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = v_fk_name AND conrelid = 'public.bom_headers'::regclass) THEN
      EXECUTE format('ALTER TABLE public.bom_headers DROP CONSTRAINT %I', v_fk_name);
    ELSE
      EXECUTE format('ALTER TABLE public.bom_lines DROP CONSTRAINT %I', v_fk_name);
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.bom_headers'::regclass AND conname='fk_bom_headers_ae_finished_item') THEN
    ALTER TABLE public.bom_headers ADD CONSTRAINT fk_bom_headers_ae_finished_item
      FOREIGN KEY (accounting_entity_id, finished_item_id)
      REFERENCES public.items (accounting_entity_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.bom_headers'::regclass AND conname='fk_bom_headers_ae_supersedes') THEN
    ALTER TABLE public.bom_headers ADD CONSTRAINT fk_bom_headers_ae_supersedes
      FOREIGN KEY (accounting_entity_id, supersedes_bom_header_id)
      REFERENCES public.bom_headers (accounting_entity_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.bom_lines'::regclass AND conname='fk_bom_lines_ae_header') THEN
    ALTER TABLE public.bom_lines ADD CONSTRAINT fk_bom_lines_ae_header
      FOREIGN KEY (accounting_entity_id, bom_header_id)
      REFERENCES public.bom_headers (accounting_entity_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.bom_lines'::regclass AND conname='fk_bom_lines_ae_component_item') THEN
    ALTER TABLE public.bom_lines ADD CONSTRAINT fk_bom_lines_ae_component_item
      FOREIGN KEY (accounting_entity_id, component_item_id)
      REFERENCES public.items (accounting_entity_id, id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.bom_headers'::regclass AND conname='chk_bom_headers_version_positive') THEN
    ALTER TABLE public.bom_headers ADD CONSTRAINT chk_bom_headers_version_positive CHECK (version_number >= 1);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.bom_headers'::regclass AND conname='chk_bom_headers_effective_range') THEN
    ALTER TABLE public.bom_headers ADD CONSTRAINT chk_bom_headers_effective_range
      CHECK (effective_to IS NULL OR effective_from IS NULL OR effective_to >= effective_from);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.bom_headers'::regclass AND conname='chk_bom_headers_not_self_superseded') THEN
    ALTER TABLE public.bom_headers ADD CONSTRAINT chk_bom_headers_not_self_superseded
      CHECK (supersedes_bom_header_id IS NULL OR supersedes_bom_header_id <> id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.bom_lines'::regclass AND conname='chk_bom_lines_positive_line_no') THEN
    ALTER TABLE public.bom_lines ADD CONSTRAINT chk_bom_lines_positive_line_no CHECK (line_no > 0);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_bom_lines_ae_component
  ON public.bom_lines (accounting_entity_id, bom_header_id, component_item_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bom_lines_ae_line_no
  ON public.bom_lines (accounting_entity_id, bom_header_id, line_no);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bom_headers_ae_idempotency
  ON public.bom_headers (accounting_entity_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 3. Prevent deletion and freeze inactive / production-referenced BOM history.
CREATE OR REPLACE FUNCTION public.fn_guard_bom_header_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'BOM_HEADER_DELETE_FORBIDDEN: deactivate the BOM instead'
      USING ERRCODE = '55000';
  END IF;

  IF OLD.is_active = false OR EXISTS (
    SELECT 1 FROM public.production_orders po
    WHERE po.accounting_entity_id = OLD.accounting_entity_id
      AND po.bom_header_id = OLD.id
  ) THEN
    RAISE EXCEPTION 'BOM_HEADER_IMMUTABLE: create a superseding BOM version instead'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_guard_bom_line_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_ae UUID;
  v_header UUID;
  v_finished_item UUID;
  v_active BOOLEAN;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF EXISTS (
      SELECT 1 FROM public.bom_headers h
      WHERE h.accounting_entity_id = OLD.accounting_entity_id
        AND h.id = OLD.bom_header_id
        AND (h.is_active = false OR EXISTS (
          SELECT 1 FROM public.production_orders po
          WHERE po.accounting_entity_id = h.accounting_entity_id AND po.bom_header_id = h.id
        ))
    ) THEN
      RAISE EXCEPTION 'BOM_LINES_IMMUTABLE: create a superseding BOM version instead'
        USING ERRCODE = '55000';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_ae := OLD.accounting_entity_id;
    v_header := OLD.bom_header_id;
  ELSE
    v_ae := NEW.accounting_entity_id;
    v_header := NEW.bom_header_id;
  END IF;

  SELECT h.finished_item_id, h.is_active
    INTO v_finished_item, v_active
  FROM public.bom_headers h
  WHERE h.accounting_entity_id = v_ae AND h.id = v_header
  FOR KEY SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BOM_HEADER_NOT_FOUND' USING ERRCODE = '23503';
  END IF;

  IF v_active = false OR EXISTS (
    SELECT 1 FROM public.production_orders po
    WHERE po.accounting_entity_id = v_ae AND po.bom_header_id = v_header
  ) THEN
    RAISE EXCEPTION 'BOM_LINES_IMMUTABLE: create a superseding BOM version instead'
      USING ERRCODE = '55000';
  END IF;

  IF TG_OP <> 'DELETE' AND NEW.component_item_id = v_finished_item THEN
    RAISE EXCEPTION 'BOM_SELF_COMPONENT_FORBIDDEN' USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bom_headers_immutability ON public.bom_headers;
CREATE TRIGGER trg_bom_headers_immutability
BEFORE UPDATE OR DELETE ON public.bom_headers
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_bom_header_immutability();

DROP TRIGGER IF EXISTS trg_bom_lines_immutability ON public.bom_lines;
CREATE TRIGGER trg_bom_lines_immutability
BEFORE INSERT OR UPDATE OR DELETE ON public.bom_lines
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_bom_line_immutability();

REVOKE DELETE ON TABLE public.bom_headers FROM mizan_app;
REVOKE TRUNCATE ON TABLE public.bom_headers, public.bom_lines FROM PUBLIC, mizan_app, mizan_internal;

-- 4. Synchronize M42 registry metadata; no permissions or M43 changes.
UPDATE public.universal_modules_registry
SET dependencies = '["M18"]'::jsonb,
    is_implemented = true,
    updated_at_utc = now()
WHERE module_code = 'M42';
