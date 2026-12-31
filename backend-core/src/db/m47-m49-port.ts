import type {
  CreateSitePayloadSchema,
  UpdateSitePayloadSchema,
  AttachmentTargetTable,
} from "../contracts/m47-m49-schemas.js";
import type { z } from "zod";
import type { TrustedRequestContext } from "../security/trusted-context.js";
import type { StoredMediaMimeType } from "../security/media-validator.js";

export interface SiteRecord {
  readonly id: string;
  readonly code: string;
  readonly display_name: string;
  readonly parent_site_id: string | null;
  readonly is_main: boolean;
  readonly is_active: boolean;
  readonly version: number;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}

export type AttachmentStatus = "active" | "archived" | "purge_pending" | "purged";
export type AttachmentPurgeStage = "requested" | "deleting";

export interface AttachmentRecord {
  readonly id: string;
  readonly target_table: AttachmentTargetTable;
  readonly target_id: string;
  readonly file_name: string;
  readonly mime_type: StoredMediaMimeType;
  /** int64 as string */
  readonly size_bytes: string;
  readonly sha256_hex: string;
  readonly status: AttachmentStatus;
  readonly purge_stage?: AttachmentPurgeStage | null;
  readonly version: number;
  readonly uploaded_at_utc: string;
  readonly archived_at_utc: string | null;
  readonly purge_after_utc: string | null;
  readonly purged_at_utc: string | null;
}

export interface StorageUsage {
  readonly used_storage_bytes: string;
  readonly max_storage_bytes: string;
}

export interface M47M49WriteContext {
  readonly ctx: TrustedRequestContext;
  readonly requestId: string;
  readonly idempotencyKey: string;
  readonly requestHash: string;
}

export interface MizanSitesAttachmentsPort {
  listSites(ctx: TrustedRequestContext): Promise<readonly SiteRecord[]>;
  createSite(p: M47M49WriteContext & { readonly payload: z.infer<typeof CreateSitePayloadSchema> }): Promise<{ created: boolean; site: SiteRecord }>;
  updateSite(p: M47M49WriteContext & {
    readonly siteId: string;
    readonly expectedVersion: number;
    readonly payload: z.infer<typeof UpdateSitePayloadSchema>;
  }): Promise<SiteRecord>;
  deactivateSite(p: M47M49WriteContext & { readonly siteId: string; readonly expectedVersion: number }): Promise<SiteRecord>;

  listAttachments(p: {
    readonly ctx: TrustedRequestContext;
    readonly readableTables: readonly AttachmentTargetTable[];
    readonly targetId?: string;
    readonly status?: AttachmentStatus;
  }): Promise<{ readonly attachments: readonly AttachmentRecord[]; readonly storage: StorageUsage }>;
  getAttachment(ctx: TrustedRequestContext, attachmentId: string): Promise<(AttachmentRecord & { readonly storage_key: string }) | null>;
  uploadAttachment(p: M47M49WriteContext & {
    readonly targetTable: AttachmentTargetTable;
    readonly targetId: string;
    readonly fileName: string;
    readonly attachmentId: string;
    readonly storageKey: string;
    readonly mimeType: StoredMediaMimeType;
    readonly sizeBytes: number;
    readonly sha256Hex: string;
    readonly writeFile: () => Promise<void>;
    readonly removeFile: () => Promise<void>;
  }): Promise<{ created: boolean; attachment: AttachmentRecord }>;
  archiveAttachment(p: M47M49WriteContext & { readonly attachmentId: string; readonly expectedVersion: number }): Promise<AttachmentRecord>;
  purgeAttachment(p: M47M49WriteContext & {
    readonly attachmentId: string;
    readonly expectedVersion: number;
    readonly immediate: boolean;
    readonly removeFile: (storageKey: string) => Promise<void>;
    readonly afterTx1?: () => Promise<void>;
    readonly afterTx1b?: () => Promise<void>;
    readonly afterRemoveFile?: () => Promise<void>;
  }): Promise<{ readonly attachment: AttachmentRecord; readonly reclaimed_bytes: string }>;
  cancelAttachmentPurge(p: M47M49WriteContext & { readonly attachmentId: string; readonly expectedVersion: number }): Promise<AttachmentRecord>;
}
