/**
 * M55 fail-closed CSV export: the file is downloaded only after the server
 * has recorded the export (2xx). A refusal or an error downloads nothing.
 */
export async function runGatedAuditExport(params: {
  readonly canExport: boolean;
  readonly record: () => Promise<boolean>;
  readonly download: () => void;
}): Promise<boolean> {
  if (!params.canExport) return false;
  let allowed = false;
  try {
    allowed = (await params.record()) === true;
  } catch {
    allowed = false;
  }
  if (!allowed) return false;
  params.download();
  return true;
}

const AUDIT_FILTER_KEYS = ["action", "entity_table", "actor", "date_from", "date_to"] as const;
type AuditFilterValues = Partial<Record<(typeof AUDIT_FILTER_KEYS)[number], string | undefined>>;

/** True when the loaded rows were fetched with exactly the filters now selected. */
export function auditFiltersMatch(selected: AuditFilterValues, loaded: AuditFilterValues): boolean {
  return AUDIT_FILTER_KEYS.every((k) => (selected[k] ?? "").trim() === (loaded[k] ?? "").trim());
}
