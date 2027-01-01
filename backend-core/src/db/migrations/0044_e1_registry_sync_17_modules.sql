-- Migration 0044: E1-P2 Universal Modules Registry Sync (17 modules)
-- Aligns public.universal_modules_registry.is_implemented with
-- backend-core/src/contracts/universal-registry-schemas.ts (UNIVERSAL_60_MODULE_DEFINITIONS).
-- Forward-only, idempotent, zero DDL/RLS/table changes, zero FLOAT/REAL/DOUBLE.

UPDATE public.universal_modules_registry
SET is_implemented = TRUE
WHERE module_code IN (
  'M07', 'M08', 'M09', 'M11', 'M13', 'M14',
  'M35', 'M36', 'M37', 'M38', 'M39', 'M43',
  'M44', 'M46', 'M47', 'M49', 'M56'
)
  AND is_implemented IS DISTINCT FROM TRUE;
