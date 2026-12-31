import { randomUUID } from "node:crypto";
import { MizanApiError } from "../contracts/error-catalog.js";
import { ATTACHMENT_RETENTION_DAYS } from "../contracts/m47-m49-schemas.js";
import type { TrustedRequestContext } from "../security/trusted-context.js";
import {
  appendAudit,
  lookupIdempotencyInTx,
  mapP2pPgError,
  normalizeIsoTs,
  saveIdempotencyInTx,
  type PgTxClient,
} from "./pg-p2p-helpers.js";
import { withTenantAppTransaction, type PgSessionRunner } from "./pg-repository.js";
import type {
  AttachmentRecord,
  M47M49WriteContext,
  MizanSitesAttachmentsPort,
  SiteRecord,
} from "./m47-m49-port.js";

function conflict(message: string, reason: string): MizanApiError {
  return new MizanApiError("CONFLICT", message, { conflict_reason: reason });
}

function notFound(resource: string): MizanApiError {
  return new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `${resource} not found.`, { resource_type: resource });
}

import { mapSitePgError } from "./pg-site-error.js";

const DB_CONFLICTS: ReadonlyArray<readonly [string, string, string]> = [
  ["SITE_HIERARCHY_CYCLE", "Parent site would create a hierarchy cycle.", "SITE_HIERARCHY_CYCLE"],
  ["chk_sites_parent_not_self", "A site cannot be its own parent.", "SITE_HIERARCHY_CYCLE"],
  ["uq_sites_one_main_per_entity", "This entity already has a main site.", "SITE_MAIN_ALREADY_EXISTS"],
  ["uq_sites_ae_code", "Site code already exists.", "SITE_CODE_EXISTS"],
  ["sites_accounting_entity_id_code_key", "Site code already exists.", "SITE_CODE_EXISTS"],
  ["ATTACHMENT_TARGET_FINAL", "Attachments of a posted or final document cannot be changed.", "ATTACHMENT_TARGET_FINAL"],
  ["ATTACHMENT_NOT_RECLAIMABLE", "Attachment is not reclaimable.", "ATTACHMENT_NOT_RECLAIMABLE"],
  ["ATTACHMENT_PURGE_LEASE_MISMATCH", "Attachment purge lease token mismatch.", "ATTACHMENT_PURGE_LEASE_MISMATCH"],
  ["ATTACHMENT_PURGE_LEASE_EXPIRED", "Attachment purge lease has expired.", "ATTACHMENT_PURGE_LEASE_EXPIRED"],
  ["ATTACHMENT_PURGED_IMMUTABLE", "A purged attachment cannot be modified.", "ATTACHMENT_PURGED"],
  ["QUOTA_LIMIT_EXCEEDED", "Storage quota exceeded.", "STORAGE_QUOTA_EXCEEDED"],
];

function mapPgError(err: unknown): never {
  if (err instanceof MizanApiError) throw err;
  const siteErr = mapSitePgError(err);
  if (siteErr) throw siteErr;
  const e = err as { message?: string; constraint?: string };
  const text = `${e?.message ?? ""} ${e?.constraint ?? ""}`;
  for (const [needle, message, reason] of DB_CONFLICTS) {
    if (text.includes(needle)) throw conflict(message, reason);
  }
  if (text.includes("ATTACHMENT_TARGET_NOT_FOUND")) throw notFound("attachment_target");
  mapP2pPgError(err);
}

interface SiteRow {
  id: string;
  code: string;
  display_name: string;
  parent_site_id: string | null;
  is_main: boolean;
  is_active: boolean;
  version: number;
  created_at_utc: unknown;
  updated_at_utc: unknown;
}

const SITE_COLUMNS = "id, code, display_name, parent_site_id, is_main, is_active, version, created_at_utc, updated_at_utc";

function mapSite(r: SiteRow): SiteRecord {
  return {
    id: r.id,
    code: r.code,
    display_name: r.display_name,
    parent_site_id: r.parent_site_id,
    is_main: r.is_main,
    is_active: r.is_active,
    version: Number(r.version),
    created_at_utc: normalizeIsoTs(r.created_at_utc),
    updated_at_utc: normalizeIsoTs(r.updated_at_utc),
  };
}

interface AttachmentRow {
  id: string;
  target_table: AttachmentRecord["target_table"];
  target_id: string;
  file_name: string;
  mime_type: AttachmentRecord["mime_type"];
  size_bytes: string;
  sha256_hex: string;
  status: AttachmentRecord["status"];
  purge_stage: AttachmentRecord["purge_stage"];
  version: number;
  storage_key: string;
  uploaded_at_utc: unknown;
  archived_at_utc: unknown;
  purge_after_utc: unknown;
  purged_at_utc: unknown;
}

const ATTACHMENT_COLUMNS = `id, target_table, target_id, file_name, mime_type, size_bytes::text AS size_bytes, sha256_hex,
  status, purge_stage, version, storage_key, uploaded_at_utc, archived_at_utc, purge_after_utc, purged_at_utc`;

const optionalTs = (v: unknown): string | null => (v ? normalizeIsoTs(v) : null);

function mapAttachment(r: AttachmentRow): AttachmentRecord {
  return {
    id: r.id,
    target_table: r.target_table,
    target_id: r.target_id,
    file_name: r.file_name,
    mime_type: r.mime_type,
    size_bytes: String(r.size_bytes),
    sha256_hex: r.sha256_hex,
    status: r.status,
    purge_stage: r.purge_stage ?? null,
    version: Number(r.version),
    uploaded_at_utc: normalizeIsoTs(r.uploaded_at_utc),
    archived_at_utc: optionalTs(r.archived_at_utc),
    purge_after_utc: optionalTs(r.purge_after_utc),
    purged_at_utc: optionalTs(r.purged_at_utc),
  };
}

/** Records that block deactivating a site: live warehouses, active children, open documents. */
const SITE_BLOCKERS: ReadonlyArray<readonly [string, string, string]> = [
  ["sites", "parent_site_id", "is_active"],
  ["warehouses", "site_id", "status = 'active'"],
  ["sales_invoices", "site_id", "status = 'draft'"],
  ["supplier_invoices", "site_id", "status = 'draft'"],
  ["sales_returns", "site_id", "status = 'draft'"],
  ["purchase_returns", "site_id", "status = 'draft'"],
  ["debit_notes", "site_id", "status = 'draft'"],
  ["payments", "site_id", "status = 'draft'"],
  ["journal_drafts", "site_id", "status IN ('draft', 'validated')"],
  ["cash_receipt_drafts", "site_id", "status = 'draft'"],
  ["goods_receipts", "site_id", "workflow_status NOT IN ('posted', 'reversed')"],
  ["stock_adjustments", "site_id", "status = 'draft'"],
  ["treasury_transfers", "site_id", "status = 'draft'"],
  ["expenses", "site_id", "status IN ('draft', 'submitted', 'approved')"],
  ["pos_sessions", "site_id", "status = 'open'"],
  ["bank_reconciliation_sessions", "site_id", "status <> 'closed'"],
  ["fixed_assets", "site_id", "status IN ('draft', 'proposed', 'capitalized', 'active', 'impaired', 'suspended')"],
  ["work_orders", "site_id", "status IN ('open', 'in_progress')"],
];

export function createPgSitesAttachmentsPort(runner: PgSessionRunner): MizanSitesAttachmentsPort {
  async function inTx<T>(ctx: TrustedRequestContext, fn: (tx: PgTxClient, aeId: string) => Promise<T>): Promise<T> {
    const aeId = ctx.entity.accounting_entity_id;
    try {
      return await withTenantAppTransaction(runner, aeId, (tx) => fn(tx, aeId), ctx.actor.user_id);
    } catch (err) {
      mapPgError(err);
    }
  }

  /** Runs one idempotent write: replay the stored body, or execute and store it. */
  async function write<T extends Record<string, unknown>>(
    w: M47M49WriteContext,
    fn: (tx: PgTxClient, aeId: string) => Promise<{ resourceId: string; data: T }>
  ): Promise<{ replayed: boolean; data: T }> {
    return inTx(w.ctx, async (tx, aeId) => {
      // serialize identical keys so a concurrent retry replays instead of failing
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`idem:${aeId}:${w.idempotencyKey}`]);
      const cached = await lookupIdempotencyInTx(tx, aeId, w.idempotencyKey, w.requestHash, w.ctx.actor.user_id);
      if (cached) return { replayed: true, data: cached.body["data"] as T };
      const result = await fn(tx, aeId);
      await saveIdempotencyInTx(
        tx, aeId, w.idempotencyKey, w.requestHash, result.resourceId, { data: result.data }, w.ctx.actor.user_id
      );
      return { replayed: false, data: result.data };
    });
  }

  async function audit(
    tx: PgTxClient, w: M47M49WriteContext, aeId: string,
    action: string, table: string, id: string, documentNumber: string, summary: string, siteId: string | null = null
  ): Promise<void> {
    await appendAudit(tx, {
      aeId, siteId, actorUserId: w.ctx.actor.user_id, actorName: w.ctx.actor.display_name,
      actorRole: w.ctx.actor.role_code, action, entityTable: table, entityId: id,
      documentNumber, summary, requestId: w.requestId,
    });
  }

  async function lockSite(tx: PgTxClient, aeId: string, siteId: string, expectedVersion: number): Promise<SiteRow> {
    const r = await tx.query<SiteRow>(
      `SELECT ${SITE_COLUMNS} FROM public.sites WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
      [aeId, siteId]
    );
    const row = r.rows[0];
    if (!row) throw notFound("site");
    if (Number(row.version) !== expectedVersion) {
      throw new MizanApiError("CONFLICT", "Site was modified by another request.", { conflict_reason: "VERSION_CONFLICT" }, Number(row.version));
    }
    return row;
  }

  async function assertActiveParent(tx: PgTxClient, aeId: string, parentId: string): Promise<void> {
    const r = await tx.query<{ is_active: boolean }>(
      "SELECT is_active FROM public.sites WHERE accounting_entity_id = $1 AND id = $2 FOR SHARE",
      [aeId, parentId]
    );
    if (!r.rows[0]) throw notFound("parent_site");
    if (!r.rows[0].is_active) throw conflict("Parent site is inactive.", "SITE_PARENT_INACTIVE");
  }

  /** Same lock key as the 0033 quota ledger guard, so limits cannot be raced. */
  async function lockQuota(tx: PgTxClient, aeId: string): Promise<{ maxSites: number; maxStorage: bigint; used: bigint }> {
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`w0a_quota:${aeId}`]);
    await tx.query(
      `INSERT INTO public.entity_quotas (
         accounting_entity_id, plan_code, max_users, max_sites, max_monthly_journal_entries,
         max_storage_bytes, used_storage_bytes, billing_cycle_start, billing_cycle_end
       ) VALUES ($1, 'STANDARD', 10, 5, 10000, 1073741824, 0,
         date_trunc('month', now())::date, (date_trunc('month', now()) + interval '1 month - 1 day')::date)
       ON CONFLICT (accounting_entity_id) DO NOTHING`,
      [aeId]
    );
    const r = await tx.query<{ max_sites: number; max_storage_bytes: string; used: string }>(
      `SELECT q.max_sites, q.max_storage_bytes::text AS max_storage_bytes,
              GREATEST(q.used_storage_bytes, COALESCE((
                SELECT SUM(l.delta_amount) FROM public.quota_usage_ledger l
                 WHERE l.accounting_entity_id = q.accounting_entity_id AND l.resource_type = 'STORAGE_BYTES'), 0))::text AS used
         FROM public.entity_quotas q WHERE q.accounting_entity_id = $1`,
      [aeId]
    );
    const row = r.rows[0]!;
    return { maxSites: Number(row.max_sites), maxStorage: BigInt(row.max_storage_bytes), used: BigInt(row.used) };
  }

  async function lockAttachment(tx: PgTxClient, aeId: string, id: string, expectedVersion: number): Promise<AttachmentRow> {
    const r = await tx.query<AttachmentRow>(
      `SELECT ${ATTACHMENT_COLUMNS} FROM public.document_attachments WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
      [aeId, id]
    );
    const row = r.rows[0];
    if (!row) throw notFound("attachment");
    if (Number(row.version) !== expectedVersion) {
      throw new MizanApiError("CONFLICT", "Attachment was modified by another request.", { conflict_reason: "VERSION_CONFLICT" }, Number(row.version));
    }
    return row;
  }

  /** Also locks the target row, so it cannot be posted until this transaction ends. */
  async function assertTargetOpen(tx: PgTxClient, aeId: string, row: AttachmentRow): Promise<void> {
    const r = await tx.query<{ final: boolean | null }>(
      "SELECT public.fn_m49_target_is_final($1::uuid, $2::text, $3::uuid) AS final",
      [aeId, row.target_table, row.target_id]
    );
    if (r.rows[0]?.final !== false) {
      throw conflict("Attachments of a posted or final document cannot be changed.", "ATTACHMENT_TARGET_FINAL");
    }
  }

  return {
    async listSites(ctx) {
      return inTx(ctx, async (tx, aeId) => {
        const r = await tx.query<SiteRow>(
          `SELECT ${SITE_COLUMNS} FROM public.sites WHERE accounting_entity_id = $1 ORDER BY is_main DESC, code`,
          [aeId]
        );
        return r.rows.map(mapSite);
      });
    },

    async createSite(p) {
      const res = await write<{ site: SiteRecord }>(p, async (tx, aeId) => {
        const quota = await lockQuota(tx, aeId);
        await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["m47_site_tree:global"]);
        const count = await tx.query<{ n: string }>(
          "SELECT count(*)::text AS n FROM public.sites WHERE accounting_entity_id = $1 AND is_active",
          [aeId]
        );
        if (Number(count.rows[0]!.n) >= quota.maxSites) {
          throw conflict("Site limit (max_sites) reached.", "SITE_LIMIT_REACHED");
        }
        if (p.payload.parent_site_id) await assertActiveParent(tx, aeId, p.payload.parent_site_id);
        const ins = await tx.query<SiteRow>(
          `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, parent_site_id, is_main, updated_by_user_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${SITE_COLUMNS}`,
          [randomUUID(), aeId, p.payload.code, p.payload.display_name, p.payload.parent_site_id ?? null,
           p.payload.is_main ?? false, p.ctx.actor.user_id]
        );
        const site = mapSite(ins.rows[0]!);
        await audit(tx, p, aeId, "site.created", "sites", site.id, site.code, `Created site ${site.code}`, site.id);
        return { resourceId: site.id, data: { site } };
      });
      return { created: !res.replayed, site: res.data.site };
    },

    async updateSite(p) {
      const res = await write<{ site: SiteRecord }>(p, async (tx, aeId) => {
        // Strict lock order: w0a_quota -> m47_site_tree:global -> sites row locks.
        const quota = p.payload.is_active === true ? await lockQuota(tx, aeId) : null;
        await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["m47_site_tree:global"]);
        const current = await lockSite(tx, aeId, p.siteId, p.expectedVersion);
        if (!current.is_active && p.payload.is_active !== true) throw conflict("Inactive sites can only be reactivated explicitly.", "SITE_INACTIVE");
        const parent = p.payload.parent_site_id;
        const effectiveParentId = parent === undefined ? current.parent_site_id : parent;
        if (!current.is_active && p.payload.is_active === true) {
          const count = await tx.query<{ n: string }>(
            "SELECT count(*)::text AS n FROM public.sites WHERE accounting_entity_id = $1 AND is_active",
            [aeId]
          );
          if (Number(count.rows[0]!.n) >= quota!.maxSites) {
            throw conflict("Site limit (max_sites) reached.", "SITE_LIMIT_REACHED");
          }
          if (effectiveParentId) await assertActiveParent(tx, aeId, effectiveParentId);
        } else if (parent && parent !== current.parent_site_id) {
          await assertActiveParent(tx, aeId, parent);
        }
        if (p.payload.is_main && !current.is_main) {
          // unset first: the partial unique index is not deferrable
          await tx.query(
            `UPDATE public.sites SET is_main = false, version = version + 1, updated_at_utc = now(), updated_by_user_id = $2
              WHERE accounting_entity_id = $1 AND is_main`,
            [aeId, p.ctx.actor.user_id]
          );
        }
        const upd = await tx.query<SiteRow>(
          `UPDATE public.sites
              SET code = $3, display_name = $4, parent_site_id = $5, is_main = $6,
                  is_active = true, deactivated_at_utc = NULL, deactivated_by_user_id = NULL,
                  version = version + 1, updated_at_utc = now(), updated_by_user_id = $7
            WHERE accounting_entity_id = $1 AND id = $2 RETURNING ${SITE_COLUMNS}`,
          [aeId, p.siteId, p.payload.code ?? current.code, p.payload.display_name ?? current.display_name,
           parent === undefined ? current.parent_site_id : parent,
           p.payload.is_main ?? current.is_main, p.ctx.actor.user_id]
        );
        const site = mapSite(upd.rows[0]!);
        await audit(tx, p, aeId, "site.updated", "sites", site.id, site.code, `Updated site ${site.code}`, site.id);
        return { resourceId: site.id, data: { site } };
      });
      return res.data.site;
    },

    async deactivateSite(p) {
      const res = await write<{ site: SiteRecord }>(p, async (tx, aeId) => {
        await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["m47_site_tree:global"]);
        const current = await lockSite(tx, aeId, p.siteId, p.expectedVersion);
        if (!current.is_active) throw conflict("Site is already inactive.", "SITE_INACTIVE");
        if (current.is_main) throw conflict("The main site cannot be deactivated.", "SITE_IS_MAIN");
        for (const [table, column, predicate] of SITE_BLOCKERS) {
          const r = await tx.query(
            `SELECT 1 FROM public.${table} WHERE accounting_entity_id = $1 AND ${column} = $2 AND ${predicate} LIMIT 1`,
            [aeId, p.siteId]
          );
          if (r.rows.length > 0) {
            throw conflict(`Site still has open records in ${table}.`, "SITE_HAS_OPEN_DEPENDENCIES");
          }
        }
        const upd = await tx.query<SiteRow>(
          `UPDATE public.sites
              SET is_active = false, version = version + 1, updated_at_utc = now(), updated_by_user_id = $3,
                  deactivated_at_utc = now(), deactivated_by_user_id = $3
            WHERE accounting_entity_id = $1 AND id = $2 RETURNING ${SITE_COLUMNS}`,
          [aeId, p.siteId, p.ctx.actor.user_id]
        );
        const site = mapSite(upd.rows[0]!);
        await audit(tx, p, aeId, "site.deactivated", "sites", site.id, site.code, `Deactivated site ${site.code}`, site.id);
        return { resourceId: site.id, data: { site } };
      });
      return res.data.site;
    },

    async listAttachments({ ctx, readableTables, targetId, status }) {
      return inTx(ctx, async (tx, aeId) => {
        const r = await tx.query<AttachmentRow>(
          `SELECT ${ATTACHMENT_COLUMNS} FROM public.document_attachments
            WHERE accounting_entity_id = $1 AND target_table = ANY($2::text[])
              AND ($3::uuid IS NULL OR target_id = $3::uuid) AND ($4::text IS NULL OR status = $4::text)
            ORDER BY uploaded_at_utc DESC, id LIMIT 200`,
          [aeId, [...readableTables], targetId ?? null, status ?? null]
        );
        const q = await tx.query<{ used: string; max: string }>(
          `SELECT used_storage_bytes::text AS used, max_storage_bytes::text AS max
             FROM public.entity_quotas WHERE accounting_entity_id = $1`,
          [aeId]
        );
        return {
          attachments: r.rows.map(mapAttachment),
          storage: {
            used_storage_bytes: q.rows[0]?.used ?? "0",
            max_storage_bytes: q.rows[0]?.max ?? "1073741824",
          },
        };
      });
    },

    async getAttachment(ctx, attachmentId) {
      return inTx(ctx, async (tx, aeId) => {
        const r = await tx.query<AttachmentRow>(
          `SELECT ${ATTACHMENT_COLUMNS} FROM public.document_attachments WHERE accounting_entity_id = $1 AND id = $2`,
          [aeId, attachmentId]
        );
        const row = r.rows[0];
        return row ? { ...mapAttachment(row), storage_key: row.storage_key } : null;
      });
    },

    async uploadAttachment(p) {
      let wroteFile = false;
      try {
        const res = await write<{ attachment: AttachmentRecord }>(p, async (tx, aeId) => {
          const quota = await lockQuota(tx, aeId);
          const size = BigInt(p.sizeBytes);
          if (quota.used + size > quota.maxStorage) {
            throw conflict("Storage quota exceeded.", "STORAGE_QUOTA_EXCEEDED");
          }
          const target = await tx.query<{ final: boolean | null }>(
            "SELECT public.fn_m49_target_is_final($1::uuid, $2::text, $3::uuid) AS final",
            [aeId, p.targetTable, p.targetId]
          );
          const targetFinality = target.rows[0]?.final;
          if (targetFinality === null || targetFinality === undefined) throw notFound("attachment_target");
          if (targetFinality === true) throw conflict("Attachments can only be uploaded to an existing, open document.", "ATTACHMENT_TARGET_FINAL");

          wroteFile = true;
          await p.writeFile();

          const ins = await tx.query<AttachmentRow>(
            `INSERT INTO public.document_attachments (
               id, accounting_entity_id, target_table, target_id, storage_key, mime_type, size_bytes,
               sha256_hex, file_name, uploaded_by_user_id
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${ATTACHMENT_COLUMNS}`,
            [p.attachmentId, aeId, p.targetTable, p.targetId, p.storageKey, p.mimeType, size.toString(),
             p.sha256Hex, p.fileName, p.ctx.actor.user_id]
          );
          const balance = (quota.used + size).toString();
          await tx.query(
            `INSERT INTO public.quota_usage_ledger (
               accounting_entity_id, resource_type, delta_amount, balance_after, operation_type,
               idempotency_key, actor_principal_id, reference_document_type, reference_document_id
             ) VALUES ($1,'STORAGE_BYTES',$2,$3,'CONSUME',$4,$5,'document_attachment',$6)`,
            [aeId, size.toString(), balance, `attachment-upload:${p.attachmentId}`, p.ctx.actor.user_id, p.attachmentId]
          );
          await tx.query(
            "UPDATE public.entity_quotas SET used_storage_bytes = $2::bigint, updated_at_utc = now() WHERE accounting_entity_id = $1",
            [aeId, balance]
          );
          const attachment = mapAttachment(ins.rows[0]!);
          await audit(tx, p, aeId, "attachment.uploaded", "document_attachments", attachment.id, attachment.file_name,
            `Uploaded ${attachment.file_name} to ${p.targetTable}`);
          return { resourceId: attachment.id, data: { attachment } };
        });
        return { created: !res.replayed, attachment: res.data.attachment };
      } catch (err) {
        if (wroteFile) {
          // delete only when the row really did not commit (a lost COMMIT reply must not lose the file)
          const persisted = await this.getAttachment(p.ctx, p.attachmentId).catch(() => undefined);
          if (persisted === null) await p.removeFile();
        }
        throw err;
      }
    },

    async archiveAttachment(p) {
      const res = await write<{ attachment: AttachmentRecord }>(p, async (tx, aeId) => {
        const row = await lockAttachment(tx, aeId, p.attachmentId, p.expectedVersion);
        if (row.status !== "active") throw conflict("Only active attachments can be archived.", "ATTACHMENT_NOT_ACTIVE");
        await assertTargetOpen(tx, aeId, row);
        const upd = await tx.query<AttachmentRow>(
          `UPDATE public.document_attachments
              SET status = 'archived', version = version + 1, archived_at_utc = now(), archived_by_user_id = $3,
                  purge_after_utc = now() + make_interval(days => $4)
            WHERE accounting_entity_id = $1 AND id = $2 RETURNING ${ATTACHMENT_COLUMNS}`,
          [aeId, p.attachmentId, p.ctx.actor.user_id, ATTACHMENT_RETENTION_DAYS]
        );
        const attachment = mapAttachment(upd.rows[0]!);
        await audit(tx, p, aeId, "attachment.archived", "document_attachments", attachment.id, attachment.file_name,
          `Archived ${attachment.file_name}`);
        return { resourceId: attachment.id, data: { attachment } };
      });
      return res.data.attachment;
    },

    async purgeAttachment(p) {
      type Phase1Result =
        | { readonly kind: "replayed"; readonly data: { readonly attachment: AttachmentRecord; readonly reclaimed_bytes: string } }
        | { readonly kind: "proceed"; readonly storageKey: string; readonly purgeToken: string };

      const phase1 = await inTx(p.ctx, async (tx, aeId): Promise<Phase1Result> => {
        await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`idem:${aeId}:${p.idempotencyKey}`]);
        const cached = await lookupIdempotencyInTx(tx, aeId, p.idempotencyKey, p.requestHash, p.ctx.actor.user_id);
        if (cached) {
          return {
            kind: "replayed",
            data: cached.body["data"] as { attachment: AttachmentRecord; reclaimed_bytes: string },
          };
        }

        await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`m49_purge:${aeId}:${p.attachmentId}`]);
        await lockQuota(tx, aeId);

        const r = await tx.query<
          AttachmentRow & {
            purge_lease_expires_at_utc: unknown;
            purge_request_idempotency_key: string | null;
            purge_request_hash: string | null;
          }
        >(
          `SELECT ${ATTACHMENT_COLUMNS}, purge_lease_expires_at_utc, purge_request_idempotency_key, purge_request_hash
             FROM public.document_attachments
            WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
          [aeId, p.attachmentId]
        );
        const row = r.rows[0];
        if (!row) throw notFound("attachment");
        if (row.status === "purged") throw conflict("Attachment has already been purged.", "ATTACHMENT_PURGED");
        if (row.status === "active") throw conflict("Only archived attachments can be purged.", "ATTACHMENT_NOT_ARCHIVED");

        if (row.status === "archived") {
          if (Number(row.version) !== p.expectedVersion) {
            throw new MizanApiError("CONFLICT", "Attachment was modified by another request.", { conflict_reason: "VERSION_CONFLICT" }, Number(row.version));
          }
          await assertTargetOpen(tx, aeId, row);
          if (!p.immediate) {
            const due = await tx.query<{ due: boolean }>(
              "SELECT purge_after_utc <= now() AS due FROM public.document_attachments WHERE accounting_entity_id = $1 AND id = $2",
              [aeId, p.attachmentId]
            );
            if (!due.rows[0]?.due) throw conflict("Retention period has not ended.", "ATTACHMENT_RETENTION_ACTIVE");
          }
          const purgeToken = randomUUID();
          await tx.query(
            `UPDATE public.document_attachments
                SET status = 'purge_pending',
                    purge_stage = 'requested',
                    purge_token = $3::uuid,
                    purge_lease_expires_at_utc = now() + interval '30 seconds',
                    purge_requested_at_utc = now(),
                    purge_requested_by_user_id = $4::uuid,
                    purge_request_idempotency_key = $5,
                    purge_request_hash = $6,
                    version = version + 1
              WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, p.attachmentId, purgeToken, p.ctx.actor.user_id, p.idempotencyKey, p.requestHash]
          );
          await audit(
            tx, p, aeId, "attachment.purge_requested", "document_attachments", row.id, row.file_name,
            `Requested purge for ${row.file_name}`
          );
          return { kind: "proceed", storageKey: row.storage_key, purgeToken };
        }

        // status === "purge_pending": resume only if lease expired; otherwise fail with conflict
        const leaseActive = await tx.query<{ active: boolean }>(
          "SELECT (purge_lease_expires_at_utc IS NOT NULL AND purge_lease_expires_at_utc > now()) AS active FROM public.document_attachments WHERE accounting_entity_id = $1 AND id = $2",
          [aeId, p.attachmentId]
        );
        if (leaseActive.rows[0]?.active) {
          if (row.purge_request_idempotency_key === p.idempotencyKey && row.purge_request_hash !== p.requestHash) {
            throw new MizanApiError("IDEMPOTENCY_CONFLICT", "Idempotency-Key reused with different payload.");
          }
          throw conflict("Attachment purge is already in progress.", "ATTACHMENT_PURGE_IN_PROGRESS");
        }
        if (Number(row.version) !== p.expectedVersion) {
          throw new MizanApiError("CONFLICT", "Attachment was modified by another request.", { conflict_reason: "VERSION_CONFLICT" }, Number(row.version));
        }

        const purgeToken = randomUUID();
        await tx.query(
          `UPDATE public.document_attachments
              SET purge_token = $3::uuid,
                  purge_lease_expires_at_utc = now() + interval '30 seconds',
                  purge_request_idempotency_key = $4,
                  purge_request_hash = $5,
                  version = version + 1
            WHERE accounting_entity_id = $1 AND id = $2`,
          [aeId, p.attachmentId, purgeToken, p.idempotencyKey, p.requestHash]
        );
        await audit(
          tx, p, aeId, "attachment.purge_resumed", "document_attachments", row.id, row.file_name,
          `Resumed pending purge for ${row.file_name}`
        );
        return { kind: "proceed", storageKey: row.storage_key, purgeToken };
      });

      if (phase1.kind === "replayed") return phase1.data;
      if (p.afterTx1) await p.afterTx1();

      // TX1b: mark purge_stage = 'deleting' and renew lease before touching physical storage
      await inTx(p.ctx, async (tx, aeId) => {
        const upd = await tx.query(
          `UPDATE public.document_attachments
              SET purge_stage = 'deleting',
                  purge_lease_expires_at_utc = now() + interval '30 seconds'
            WHERE accounting_entity_id = $1 AND id = $2 AND status = 'purge_pending' AND purge_token = $3::uuid`,
          [aeId, p.attachmentId, phase1.purgeToken]
        );
        if ((upd.rowCount ?? 0) !== 1) {
          throw conflict("Attachment purge lease is no longer active.", "ATTACHMENT_PURGE_LEASE_MISMATCH");
        }
      });
      if (p.afterTx1b) await p.afterTx1b();

      // Phase 2: idempotent physical file deletion (missing file is treated as success)
      await p.removeFile(phase1.storageKey);
      if (p.afterRemoveFile) await p.afterRemoveFile();

      // TX2: reclaim quota and transition purge_pending -> purged
      const phase2 = await inTx(p.ctx, async (tx, aeId) => {
        await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`idem:${aeId}:${p.idempotencyKey}`]);
        const cached = await lookupIdempotencyInTx(tx, aeId, p.idempotencyKey, p.requestHash, p.ctx.actor.user_id);
        if (cached) {
          return cached.body["data"] as { attachment: AttachmentRecord; reclaimed_bytes: string };
        }
        const reclaim = await tx.query<{ released: string }>(
          "SELECT public.fn_m49_reclaim_attachment_with_token($1::uuid, $2::uuid)::text AS released",
          [p.attachmentId, phase1.purgeToken]
        );
        const after = await tx.query<AttachmentRow>(
          `SELECT ${ATTACHMENT_COLUMNS} FROM public.document_attachments WHERE accounting_entity_id = $1 AND id = $2`,
          [aeId, p.attachmentId]
        );
        const attachment = mapAttachment(after.rows[0]!);
        const released = reclaim.rows[0]!.released;
        await audit(
          tx, p, aeId, "attachment.purged", "document_attachments", attachment.id, attachment.file_name,
          `Purged ${attachment.file_name}; reclaimed ${released} bytes`
        );
        const data = { attachment, reclaimed_bytes: released };
        await saveIdempotencyInTx(tx, aeId, p.idempotencyKey, p.requestHash, attachment.id, { data }, p.ctx.actor.user_id);
        return data;
      });
      return phase2;
    },

    async cancelAttachmentPurge(p) {
      const res = await write<{ attachment: AttachmentRecord }>(p, async (tx, aeId) => {
        const row = await lockAttachment(tx, aeId, p.attachmentId, p.expectedVersion);
        if (row.status !== "purge_pending") {
          throw conflict("Only pending attachment purges can be cancelled.", "ATTACHMENT_NOT_PURGE_PENDING");
        }
        if (row.purge_stage !== "requested") {
          throw conflict("Cannot cancel purge after physical deletion has started.", "ATTACHMENT_PURGE_DELETING");
        }
        const upd = await tx.query<AttachmentRow>(
          `UPDATE public.document_attachments
              SET status = 'archived',
                  purge_stage = NULL,
                  purge_token = NULL,
                  purge_lease_expires_at_utc = NULL,
                  version = version + 1
            WHERE accounting_entity_id = $1 AND id = $2
            RETURNING ${ATTACHMENT_COLUMNS}`,
          [aeId, p.attachmentId]
        );
        const attachment = mapAttachment(upd.rows[0]!);
        await audit(
          tx, p, aeId, "attachment.purge_cancelled", "document_attachments", attachment.id, attachment.file_name,
          `Cancelled pending purge for ${attachment.file_name}`
        );
        return { resourceId: attachment.id, data: { attachment } };
      });
      return res.data.attachment;
    },
  };
}
