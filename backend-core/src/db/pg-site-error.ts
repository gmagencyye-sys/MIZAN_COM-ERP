import { MizanApiError } from "../contracts/error-catalog.js";

/**
 * Normalizes PostgreSQL M47 site-guard and M49 purge-pending trigger errors
 * before generic SQLSTATE 23514 / P0002 fallbacks can turn them into 422.
 */
export function mapSitePgError(err: unknown): MizanApiError | null {
  if (err instanceof MizanApiError) return err;
  const pgErr = err as { code?: string; message?: string; constraint?: string };
  const text = `${pgErr?.message ?? ""} ${pgErr?.constraint ?? ""}`;

  if (text.includes("SITE_PARENT_INACTIVE")) {
    return new MizanApiError("CONFLICT", "Parent site is inactive.", {
      conflict_reason: "SITE_PARENT_INACTIVE",
    });
  }
  if (text.includes("SITE_INACTIVE")) {
    return new MizanApiError("CONFLICT", "Referenced site is inactive.", {
      conflict_reason: "SITE_INACTIVE",
    });
  }
  if (text.includes("SITE_PARENT_NOT_FOUND")) {
    return new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Parent site not found.", {
      resource_type: "site",
      reason: "SITE_PARENT_NOT_FOUND",
    });
  }
  if (text.includes("SITE_NOT_FOUND")) {
    return new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Referenced site not found in this accounting entity.", {
      resource_type: "site",
      reason: "SITE_NOT_FOUND",
    });
  }
  if (text.includes("ATTACHMENT_PURGE_PENDING")) {
    return new MizanApiError(
      "CONFLICT",
      "Document cannot be finalized while an attachment purge is pending.",
      { conflict_reason: "ATTACHMENT_PURGE_PENDING" }
    );
  }
  return null;
}
