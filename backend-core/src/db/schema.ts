import {
  bigint,
  boolean,
  date,
  integer,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * MIZAN ERP — Drizzle ORM PostgreSQL Schema (ADR-023 + CON-01..CON-15 + OD-2026-12-13)
 *
 * STRICT INVARIANTS:
 * - ZERO `real` / `doublePrecision` / floating-point columns anywhere.
 * - All monetary amounts use `bigint({ mode: "bigint" })`.
 * - All exchange rates use `numeric({ precision: 18, scale: 6 })`.
 * - All timestamps use `timestamp({ withTimezone: true })` (UTC).
 * - Mirrors Forward-Only SQL migrations 0001..0005 1:1.
 */

export const principals = pgTable("principals", {
  id: uuid("id").defaultRandom().primaryKey(),
  firebaseUid: text("firebase_uid").notNull().unique(),
  username: text("username").notNull(),
  displayName: text("display_name").notNull(),
  email: text("email").notNull(),
  status: text("status").notNull().default("active"),
  preferredTimezone: text("preferred_timezone").notNull().default("UTC"),
  createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
});

export const workspaces = pgTable("workspaces", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceType: text("workspace_type").notNull(),
  displayName: text("display_name").notNull(),
  status: text("status").notNull().default("active"),
  version: bigint("version", { mode: "bigint" }).notNull().default(1n),
  createdByUserId: uuid("created_by_user_id")
    .notNull()
    .references(() => principals.id),
  createdByName: text("created_by_name").notNull(),
  createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  updatedByUserId: uuid("updated_by_user_id")
    .notNull()
    .references(() => principals.id),
  updatedByName: text("updated_by_name").notNull(),
  updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
});

export const accountingEntities = pgTable(
  "accounting_entities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    entityType: text("entity_type").notNull(),
    displayName: text("display_name").notNull(),
    status: text("status").notNull().default("active"),
    setupState: text("setup_state").notNull().default("pending"),
    baseCurrencyCode: text("base_currency_code"),
    entityTimezone: text("entity_timezone").notNull().default("UTC"),
    firstPostedAtUtc: timestamp("first_posted_at_utc", { withTimezone: true }),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => principals.id),
    createdByName: text("created_by_name").notNull(),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedByUserId: uuid("updated_by_user_id")
      .notNull()
      .references(() => principals.id),
    updatedByName: text("updated_by_name").notNull(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_ae_workspace_id").on(t.workspaceId, t.id)]
);

export const currencies = pgTable(
  "currencies",
  {
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    code: text("code").notNull(),
    name: text("name").notNull(),
    symbol: text("symbol").notNull(),
    minorUnitScale: smallint("minor_unit_scale").notNull(),
    displayScale: smallint("display_scale").notNull(),
    isBase: boolean("is_base").notNull().default(false),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.accountingEntityId, t.code] })]
);

export const exchangeRates = pgTable(
  "exchange_rates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    documentNumber: text("document_number").notNull(),
    fromCurrency: text("from_currency").notNull(),
    toCurrency: text("to_currency").notNull(),
    effectiveDate: date("effective_date").notNull(),
    rate: numeric("rate", { precision: 18, scale: 6 }).notNull(),
    source: text("source").notNull(),
    revision: integer("revision").notNull(),
    supersedesId: uuid("supersedes_id"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => principals.id),
    createdByName: text("created_by_name").notNull(),
    createdByRole: text("created_by_role").notNull(),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_fx_doc_num").on(t.accountingEntityId, t.documentNumber),
    unique("uq_fx_revision").on(
      t.accountingEntityId,
      t.fromCurrency,
      t.toCurrency,
      t.effectiveDate,
      t.revision
    ),
  ]
);

export const ledgerAccounts = pgTable(
  "ledger_accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    code: text("code").notNull(),
    name: text("name").notNull(),
    accountClass: text("account_class").notNull(),
    normalSide: text("normal_side").notNull(),
    currencyCode: text("currency_code").notNull(),
    parentId: uuid("parent_id"),
    isPostable: boolean("is_postable").notNull().default(true),
    isFxPosition: boolean("is_fx_position").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_acc_code").on(t.accountingEntityId, t.code)]
);

export const fiscalPeriods = pgTable(
  "fiscal_periods",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    code: text("code").notNull(),
    name: text("name").notNull(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    status: text("status").notNull().default("open"),
    closedAtUtc: timestamp("closed_at_utc", { withTimezone: true }),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
  },
  (t) => [unique("uq_fp_code").on(t.accountingEntityId, t.code)]
);

export const journalEntries = pgTable(
  "journal_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    siteId: uuid("site_id"),
    documentNumber: text("document_number").notNull(),
    entryNumber: bigint("entry_number", { mode: "bigint" }).notNull(),
    fiscalPeriodId: uuid("fiscal_period_id").notNull(),
    entryDate: date("entry_date").notNull(),
    description: text("description").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    requestHash: text("request_hash").notNull(),
    requestHashVersion: smallint("request_hash_version").notNull().default(1),
    reversalOfId: uuid("reversal_of_id"),
    entityNameSnapshot: text("entity_name_snapshot").notNull(),
    legalEntityId: uuid("legal_entity_id"),
    legalEntityNameSnapshot: text("legal_entity_name_snapshot"),
    siteCodeSnapshot: text("site_code_snapshot"),
    siteNameSnapshot: text("site_name_snapshot"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => principals.id),
    createdByName: text("created_by_name").notNull(),
    createdByRole: text("created_by_role").notNull(),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedByUserId: uuid("updated_by_user_id")
      .notNull()
      .references(() => principals.id),
    updatedByName: text("updated_by_name").notNull(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
    approvedByUserId: uuid("approved_by_user_id").references(() => principals.id),
    approvedByName: text("approved_by_name"),
    approvedAtUtc: timestamp("approved_at_utc", { withTimezone: true }),
  },
  (t) => [
    unique("uq_je_doc_num").on(t.accountingEntityId, t.documentNumber),
    unique("uq_je_entry_num").on(t.accountingEntityId, t.entryNumber),
    unique("uq_je_idem").on(t.accountingEntityId, t.idempotencyKey),
    unique("uq_je_rev").on(t.accountingEntityId, t.reversalOfId),
  ]
);

export const postings = pgTable(
  "postings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    journalEntryId: uuid("journal_entry_id").notNull(),
    lineNo: integer("line_no").notNull(),
    accountId: uuid("account_id").notNull(),
    currencyCode: text("currency_code").notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    exchangeRate: numeric("exchange_rate", { precision: 18, scale: 6 }).notNull(),
    exchangeRateRevisionId: uuid("exchange_rate_revision_id"),
    baseAmountMinor: bigint("base_amount_minor", { mode: "bigint" }).notNull(),
    memo: text("memo").notNull().default(""),
  },
  (t) => [unique("uq_posting_line").on(t.accountingEntityId, t.journalEntryId, t.lineNo)]
);

export const salesInvoices = pgTable(
  "sales_invoices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    siteId: uuid("site_id"),
    documentNumber: text("document_number").notNull(),
    status: text("status").notNull().default("draft"),
    partyLinkId: uuid("party_link_id").notNull(),
    fiscalPeriodId: uuid("fiscal_period_id").notNull(),
    issueDate: date("issue_date").notNull(),
    dueDate: date("due_date").notNull(),
    currencyCode: text("currency_code").notNull(),
    exchangeRate: numeric("exchange_rate", { precision: 18, scale: 6 }).notNull(),
    subtotalMinor: bigint("subtotal_minor", { mode: "bigint" }).notNull(),
    taxTotalMinor: bigint("tax_total_minor", { mode: "bigint" }).notNull().default(0n),
    grandTotalMinor: bigint("grand_total_minor", { mode: "bigint" }).notNull(),
    totalCostMinor: bigint("total_cost_minor", { mode: "bigint" }).notNull().default(0n),
    journalEntryId: uuid("journal_entry_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    requestHash: text("request_hash").notNull(),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
    entityNameSnapshot: text("entity_name_snapshot").notNull(),
    legalEntityId: uuid("legal_entity_id"),
    legalEntityNameSnapshot: text("legal_entity_name_snapshot"),
    siteCodeSnapshot: text("site_code_snapshot"),
    siteNameSnapshot: text("site_name_snapshot"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => principals.id),
    createdByName: text("created_by_name").notNull(),
    createdByRole: text("created_by_role").notNull(),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedByUserId: uuid("updated_by_user_id")
      .notNull()
      .references(() => principals.id),
    updatedByName: text("updated_by_name").notNull(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
    approvedByUserId: uuid("approved_by_user_id").references(() => principals.id),
    approvedByName: text("approved_by_name"),
    approvedAtUtc: timestamp("approved_at_utc", { withTimezone: true }),
  },
  (t) => [
    unique("uq_sinv_doc_num").on(t.accountingEntityId, t.documentNumber),
    unique("uq_sinv_idem").on(t.accountingEntityId, t.idempotencyKey),
  ]
);

export const auditLogs = pgTable("audit_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  accountingEntityId: uuid("accounting_entity_id")
    .notNull()
    .references(() => accountingEntities.id),
  siteId: uuid("site_id"),
  actorUserId: uuid("actor_user_id")
    .notNull()
    .references(() => principals.id),
  actorName: text("actor_name").notNull(),
  actorRole: text("actor_role").notNull(),
  action: text("action").notNull(),
  entityTable: text("entity_table").notNull(),
  entityId: uuid("entity_id").notNull(),
  documentNumber: text("document_number"),
  summary: text("summary").notNull(),
  requestId: text("request_id").notNull(),
  createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
});
