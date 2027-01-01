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
