import { sql } from "drizzle-orm";

import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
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
    entityProfileMode: text("entity_profile_mode").notNull().default("ENTERPRISE"),
    featureFlags: jsonb("feature_flags").notNull().default({}),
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

export const workspacePartyIdentities = pgTable(
  "workspace_party_identities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull(),
    displayName: text("display_name").notNull(),
    taxIdentifier: text("tax_identifier"),
    phone: text("phone"),
    email: text("email"),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("workspace_party_identities_workspace_id_id_key").on(t.workspaceId, t.id),
    foreignKey({
      name: "workspace_party_identities_workspace_id_fkey",
      columns: [t.workspaceId],
      foreignColumns: [workspaces.id],
    }),
  ]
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
  (t) => [
    unique("uq_acc_code").on(t.accountingEntityId, t.code),
    unique("ledger_accounts_accounting_entity_id_id_key").on(t.accountingEntityId, t.id),
  ]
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

export const journals = pgTable(
  "journals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    code: text("code").notNull(),
    name: text("name").notNull(),
    journalType: text("journal_type").notNull(),
    isActive: boolean("is_active").notNull().default(true),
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
  (t) => [
    unique("uq_journals_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_journals_ae_code").on(t.accountingEntityId, t.code),
  ]
);

export const journalEntries = pgTable(
  "journal_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    siteId: uuid("site_id"),
    journalId: uuid("journal_id"),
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
    costCenterId: uuid("cost_center_id"),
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
    baseAmountMinor: bigint("base_amount_minor", { mode: "bigint" }),
    totalCostMinor: bigint("total_cost_minor", { mode: "bigint" }).notNull().default(0n),
    journalEntryId: uuid("journal_entry_id"),
    reversalOfId: uuid("reversal_of_id"),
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

// --- Phase 2-D: V1.0 Module Tables (Migration 0008 — ZERO FLOAT / REAL / DOUBLE) ---

export const postingMaps = pgTable(
  "posting_maps",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    mappingKey: text("mapping_key").notNull(),
    accountId: uuid("account_id").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    updatedByUserId: uuid("updated_by_user_id")
      .notNull()
      .references(() => principals.id),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_posting_map_key").on(t.accountingEntityId, t.mappingKey)]
);

export const taxRates = pgTable(
  "tax_rates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    code: text("code").notNull(),
    name: text("name").notNull(),
    rateBps: integer("rate_bps").notNull(),
    countryCode: text("country_code"),
    isZatcaApplicable: boolean("is_zatca_applicable").notNull().default(false),
    taxCategory: text("tax_category"),
    isActive: boolean("is_active").notNull().default(true),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_tax_rate_code").on(t.accountingEntityId, t.code)]
);

export const supplierInvoices = pgTable(
  "supplier_invoices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    siteId: uuid("site_id"),
    documentNumber: text("document_number").notNull(),
    supplierReference: text("supplier_reference"),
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
    baseAmountMinor: bigint("base_amount_minor", { mode: "bigint" }),
    journalEntryId: uuid("journal_entry_id"),
    reversalOfId: uuid("reversal_of_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    requestHash: text("request_hash").notNull(),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => principals.id),
    createdByName: text("created_by_name").notNull(),
    createdByRole: text("created_by_role").notNull(),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_supinv_doc_num").on(t.accountingEntityId, t.documentNumber),
    unique("uq_supinv_idem").on(t.accountingEntityId, t.idempotencyKey),
  ]
);

// Pure Financial Debit Note (AP Reduction — STRICTLY NO item_id column!)
export const debitNotes = pgTable(
  "debit_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    siteId: uuid("site_id"),
    documentNumber: text("document_number").notNull(),
    partyLinkId: uuid("party_link_id").notNull(),
    supplierInvoiceId: uuid("supplier_invoice_id"),
    fiscalPeriodId: uuid("fiscal_period_id").notNull(),
    issueDate: date("issue_date").notNull(),
    currencyCode: text("currency_code").notNull(),
    exchangeRate: numeric("exchange_rate", { precision: 18, scale: 6 }).notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    baseAmountMinor: bigint("base_amount_minor", { mode: "bigint" }).notNull(),
    status: text("status").notNull().default("posted"),
    reason: text("reason").notNull(),
    journalEntryId: uuid("journal_entry_id").notNull(),
    reversalOfId: uuid("reversal_of_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    requestHash: text("request_hash").notNull(),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => principals.id),
    createdByName: text("created_by_name").notNull(),
    createdByRole: text("created_by_role").notNull(),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_dn_doc_num").on(t.accountingEntityId, t.documentNumber),
    unique("uq_dn_idem").on(t.accountingEntityId, t.idempotencyKey),
  ]
);

export const warehouses = pgTable(
  "warehouses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id").notNull(),
    siteId: uuid("site_id"),
    code: text("code").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull().default("draft"),
    allowNegativeStock: boolean("allow_negative_stock").notNull().default(false),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
    createdByUserId: uuid("created_by_user_id").notNull().references(() => principals.id),
    createdByName: text("created_by_name").notNull(),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedByUserId: uuid("updated_by_user_id").notNull().references(() => principals.id),
    updatedByName: text("updated_by_name").notNull(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("warehouses_accounting_entity_id_id_key").on(t.accountingEntityId, t.id),
    unique("warehouses_accounting_entity_id_code_key").on(t.accountingEntityId, t.code),
    foreignKey({ columns: [t.accountingEntityId, t.siteId], foreignColumns: [sites.accountingEntityId, sites.id] }),
  ]
);

export const productionOrders = pgTable(
  "production_orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id").notNull(),
    orderNumber: text("order_number").notNull(),
    bomHeaderId: uuid("bom_header_id").notNull(),
    warehouseId: uuid("warehouse_id").notNull(),
    plannedQtyScaled: bigint("planned_qty_scaled", { mode: "bigint" }).notNull(),
    completedQtyScaled: bigint("completed_qty_scaled", { mode: "bigint" }).notNull().default(0n),
    unitScale: smallint("unit_scale").notNull().default(2),
    status: text("status").notNull().default("planned"),
    createdByUserId: uuid("created_by_user_id").notNull().references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    releasedAtUtc: timestamp("released_at_utc", { withTimezone: true }),
    releasedByUserId: uuid("released_by_user_id").references(() => principals.id),
    completedAtUtc: timestamp("completed_at_utc", { withTimezone: true }),
    completedByUserId: uuid("completed_by_user_id").references(() => principals.id),
    cancelledAtUtc: timestamp("cancelled_at_utc", { withTimezone: true }),
    cancelledByUserId: uuid("cancelled_by_user_id").references(() => principals.id),
    cancelReason: text("cancel_reason"),
    totalMaterialCostMinor: bigint("total_material_cost_minor", { mode: "bigint" }),
    currencyCode: text("currency_code"),
    journalEntryId: uuid("journal_entry_id").references(() => journalEntries.id),
    updatedByUserId: uuid("updated_by_user_id").references(() => principals.id),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    unique("production_orders_accounting_entity_id_order_number_key").on(t.accountingEntityId, t.orderNumber),
    foreignKey({
      name: "fk_production_orders_ae_bom",
      columns: [t.accountingEntityId, t.bomHeaderId],
      foreignColumns: [bomHeaders.accountingEntityId, bomHeaders.id],
    }),
    foreignKey({
      name: "fk_production_orders_ae_warehouse",
      columns: [t.accountingEntityId, t.warehouseId],
      foreignColumns: [warehouses.accountingEntityId, warehouses.id],
    }),
  ]
);

export const inventoryFifoLayers = pgTable("inventory_fifo_layers", {
  id: uuid("id").defaultRandom().primaryKey(),
  accountingEntityId: uuid("accounting_entity_id")
    .notNull()
    .references(() => accountingEntities.id),
  warehouseId: uuid("warehouse_id").notNull(),
  itemId: uuid("item_id").notNull(),
  receivedAtUtc: timestamp("received_at_utc", { withTimezone: true }).notNull().defaultNow(),
  initialQtyScaled: bigint("initial_qty_scaled", { mode: "bigint" }).notNull(),
  remainingQtyScaled: bigint("remaining_qty_scaled", { mode: "bigint" }).notNull(),
  unitScale: smallint("unit_scale").notNull().default(2),
  unitCostMinor: bigint("unit_cost_minor", { mode: "bigint" }).notNull(),
});

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    documentNumber: text("document_number").notNull(),
    partyLinkId: uuid("party_link_id"),
    paymentDate: date("payment_date").notNull(),
    currencyCode: text("currency_code").notNull(),
    exchangeRate: numeric("exchange_rate", { precision: 18, scale: 6 }).notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    baseAmountMinor: bigint("base_amount_minor", { mode: "bigint" }),
    status: text("status").notNull().default("posted"),
    journalEntryId: uuid("journal_entry_id"),
    reversalOfId: uuid("reversal_of_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    requestHash: text("request_hash").notNull(),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_payment_doc_num").on(t.accountingEntityId, t.documentNumber),
    unique("uq_payment_idem").on(t.accountingEntityId, t.idempotencyKey),
  ]
);

export const fixedAssets = pgTable(
  "fixed_assets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    assetCode: text("asset_code").notNull(),
    name: text("name").notNull(),
    acquisitionDate: date("acquisition_date").notNull(),
    currencyCode: text("currency_code").notNull(),
    acquisitionCostMinor: bigint("acquisition_cost_minor", { mode: "bigint" }).notNull(),
    salvageValueMinor: bigint("salvage_value_minor", { mode: "bigint" }).notNull().default(0n),
    usefulLifeMonths: integer("useful_life_months").notNull(),
    status: text("status").notNull().default("active"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_fixed_assets_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_fa_code").on(t.accountingEntityId, t.assetCode),
  ]
);

export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    documentNumber: text("document_number").notNull(),
    fiscalPeriodId: uuid("fiscal_period_id").notNull(),
    expenseDate: date("expense_date").notNull(),
    expenseAccountId: uuid("expense_account_id").notNull(),
    currencyCode: text("currency_code").notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    taxMinor: bigint("tax_minor", { mode: "bigint" }).notNull().default(0n),
    status: text("status").notNull().default("draft"),
    description: text("description").notNull(),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_exp_doc_num").on(t.accountingEntityId, t.documentNumber)]
);

// --- Phase 2-I & 2-J: V1.1 -> V1.2 -> V2.0 Enterprise Tables (Migration 0009 — ZERO FLOAT) ---

export const posSessions = pgTable(
  "pos_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    siteId: uuid("site_id"),
    cashAccountId: uuid("cash_account_id").notNull(),
    sessionCode: text("session_code").notNull(),
    currencyCode: text("currency_code").notNull(),
    openingFloatMinor: bigint("opening_float_minor", { mode: "bigint" }).notNull().default(0n),
    closingCountedMinor: bigint("closing_counted_minor", { mode: "bigint" }),
    varianceMinor: bigint("variance_minor", { mode: "bigint" }),
    status: text("status").notNull().default("open"),
    openedByUserId: uuid("opened_by_user_id")
      .notNull()
      .references(() => principals.id),
    openedAtUtc: timestamp("opened_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_pos_session_code").on(t.accountingEntityId, t.sessionCode)]
);

export const rentalAssets = pgTable(
  "rental_assets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    assetCode: text("asset_code").notNull(),
    name: text("name").notNull(),
    assetCategory: text("asset_category").notNull(),
    currencyCode: text("currency_code").notNull(),
    standardRateMinor: bigint("standard_rate_minor", { mode: "bigint" }).notNull(),
    status: text("status").notNull().default("available"),
    description: text("description"),
    location: text("location"),
    costCenterId: uuid("cost_center_id"),
    fixedAssetId: uuid("fixed_asset_id"),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_rental_assets_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_rental_assets_ae_code").on(t.accountingEntityId, t.assetCode),
  ]
);

export const rentalContracts = pgTable(
  "rental_contracts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    rentalAssetId: uuid("rental_asset_id").notNull(),
    partyLinkId: uuid("party_link_id").notNull(),
    contractNumber: text("contract_number").notNull(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    currencyCode: text("currency_code").notNull(),
    periodicRentMinor: bigint("periodic_rent_minor", { mode: "bigint" }).notNull(),
    securityDepositMinor: bigint("security_deposit_minor", { mode: "bigint" }).notNull().default(0n),
    status: text("status").notNull().default("draft"),
    leaseType: text("lease_type").notNull().default("operating"),
    billingFrequency: text("billing_frequency").notNull().default("monthly"),
    firstDueDate: date("first_due_date"),
    installmentCount: integer("installment_count"),
    downPaymentMinor: bigint("down_payment_minor", { mode: "bigint" }).notNull().default(0n),
    balloonPaymentMinor: bigint("balloon_payment_minor", { mode: "bigint" }).notNull().default(0n),
    guarantorName: text("guarantor_name"),
    guarantorPhone: text("guarantor_phone"),
    exchangeRate: numeric("exchange_rate", { precision: 18, scale: 6 }),
    costCenterId: uuid("cost_center_id"),
    rentalReceivableAccountId: uuid("rental_receivable_account_id"),
    rentalRevenueAccountId: uuid("rental_revenue_account_id"),
    securityDepositLiabilityAccountId: uuid("security_deposit_liability_account_id"),
    depositForfeitureIncomeAccountId: uuid("deposit_forfeiture_income_account_id"),
    idempotencyKey: text("idempotency_key"),
    customScheduleJson: jsonb("custom_schedule_json"),
    notes: text("notes"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    activatedByUserId: uuid("activated_by_user_id").references(() => principals.id),
    activatedAtUtc: timestamp("activated_at_utc", { withTimezone: true }),
    closedByUserId: uuid("closed_by_user_id").references(() => principals.id),
    closedAtUtc: timestamp("closed_at_utc", { withTimezone: true }),
    terminatedByUserId: uuid("terminated_by_user_id").references(() => principals.id),
    terminatedAtUtc: timestamp("terminated_at_utc", { withTimezone: true }),
    terminationReason: text("termination_reason"),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_rental_contracts_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_rental_contract_num").on(t.accountingEntityId, t.contractNumber),
  ]
);

export const rentalInstallments = pgTable(
  "rental_installments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    rentalContractId: uuid("rental_contract_id").notNull(),
    installmentNo: integer("installment_no").notNull(),
    dueDate: date("due_date").notNull(),
    amountDueMinor: bigint("amount_due_minor", { mode: "bigint" }).notNull(),
    amountCollectedMinor: bigint("amount_collected_minor", { mode: "bigint" }).notNull().default(0n),
    status: text("status").notNull().default("due"),
    journalEntryId: uuid("journal_entry_id"),
    currencyCode: text("currency_code"),
    accrualExchangeRate: numeric("accrual_exchange_rate", { precision: 18, scale: 6 }),
    accruedAtUtc: timestamp("accrued_at_utc", { withTimezone: true }),
    waivedAtUtc: timestamp("waived_at_utc", { withTimezone: true }),
    waivedReason: text("waived_reason"),
  },
  (t) => [
    unique("uq_rental_installments_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_rental_installments_contract_no").on(t.accountingEntityId, t.rentalContractId, t.installmentNo),
  ]
);

export const rentalInstallmentCollections = pgTable(
  "rental_installment_collections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    rentalContractId: uuid("rental_contract_id").notNull(),
    rentalInstallmentId: uuid("rental_installment_id").notNull(),
    cashReceiptId: uuid("cash_receipt_id").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    currencyCode: text("currency_code").notNull(),
    exchangeRate: numeric("exchange_rate", { precision: 18, scale: 6 }).notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    baseAmountMinor: bigint("base_amount_minor", { mode: "bigint" }).notNull(),
    journalEntryId: uuid("journal_entry_id").notNull(),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_rental_installment_collections_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_rental_installment_collections_ae_idem").on(t.accountingEntityId, t.idempotencyKey),
    unique("uq_rental_installment_collections_ae_receipt").on(t.accountingEntityId, t.cashReceiptId),
  ]
);

export const rentalDepositTransactions = pgTable(
  "rental_deposit_transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    rentalContractId: uuid("rental_contract_id").notNull(),
    kind: text("kind").notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    baseAmountMinor: bigint("base_amount_minor", { mode: "bigint" }).notNull(),
    liabilityBaseAmountMinor: bigint("liability_base_amount_minor", { mode: "bigint" }).notNull(),
    currencyCode: text("currency_code").notNull(),
    exchangeRate: numeric("exchange_rate", { precision: 18, scale: 6 }).notNull(),
    cashReceiptId: uuid("cash_receipt_id"),
    paymentId: uuid("payment_id"),
    journalEntryId: uuid("journal_entry_id").notNull(),
    notes: text("notes"),
    idempotencyKey: text("idempotency_key").notNull(),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_rental_deposit_transactions_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_rental_deposit_transactions_ae_idem").on(t.accountingEntityId, t.idempotencyKey),
  ]
);

export const rentalMaintenanceRecords = pgTable(
  "rental_maintenance_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id").notNull().references(() => accountingEntities.id),
    rentalContractId: uuid("rental_contract_id").notNull(),
    recordCode: text("record_code").notNull(),
    maintenanceType: text("maintenance_type").notNull(),
    status: text("status").notNull().default("planned"),
    title: text("title").notNull(),
    maintenanceDate: date("maintenance_date").notNull(),
    description: text("description"),
    vendorName: text("vendor_name"),
    expenseAmountMinor: bigint("expense_amount_minor", { mode: "bigint" }).notNull().default(0n),
    currencyCode: text("currency_code").notNull(),
    completionNotes: text("completion_notes"),
    idempotencyKey: text("idempotency_key").notNull(),
    createdByUserId: uuid("created_by_user_id").notNull().references(() => principals.id),
    updatedByUserId: uuid("updated_by_user_id").notNull().references(() => principals.id),
    completedByUserId: uuid("completed_by_user_id").references(() => principals.id),
    completedAtUtc: timestamp("completed_at_utc", { withTimezone: true }),
    cancelledByUserId: uuid("cancelled_by_user_id").references(() => principals.id),
    cancelledAtUtc: timestamp("cancelled_at_utc", { withTimezone: true }),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_rental_maintenance_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_rental_maintenance_ae_record_code").on(t.accountingEntityId, t.recordCode),
    unique("uq_rental_maintenance_ae_idempotency").on(t.accountingEntityId, t.idempotencyKey),
    index("idx_rental_maintenance_ae_contract_date").on(t.accountingEntityId, t.rentalContractId, t.maintenanceDate.desc(), t.createdAtUtc.desc()),
    foreignKey({
      name: "fk_rental_maintenance_ae_contract",
      columns: [t.accountingEntityId, t.rentalContractId],
      foreignColumns: [rentalContracts.accountingEntityId, rentalContracts.id],
    }),
    foreignKey({
      name: "fk_rental_maintenance_ae_currency",
      columns: [t.accountingEntityId, t.currencyCode],
      foreignColumns: [currencies.accountingEntityId, currencies.code],
    }),
  ]
);

export const entityQuotas = pgTable(
  "entity_quotas",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    planCode: text("plan_code").notNull(),
    maxUsers: integer("max_users").notNull(),
    maxSites: integer("max_sites").notNull(),
    maxMonthlyJournalEntries: integer("max_monthly_journal_entries").notNull(),
    maxStorageBytes: bigint("max_storage_bytes", { mode: "bigint" }).notNull(),
    usedStorageBytes: bigint("used_storage_bytes", { mode: "bigint" }).notNull().default(0n),
    billingCycleStart: date("billing_cycle_start").notNull(),
    billingCycleEnd: date("billing_cycle_end").notNull(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_entity_quotas_ae").on(t.accountingEntityId)]
);

export const bomHeaders = pgTable(
  "bom_headers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    bomCode: text("bom_code").notNull(),
    finishedItemId: uuid("finished_item_id").notNull(),
    outputQtyScaled: bigint("output_qty_scaled", { mode: "bigint" }).notNull(),
    unitScale: smallint("unit_scale").notNull().default(2),
    isActive: boolean("is_active").notNull().default(true),
    versionNumber: integer("version_number").notNull().default(1),
    supersedesBomHeaderId: uuid("supersedes_bom_header_id"),
    effectiveFrom: date("effective_from"),
    effectiveTo: date("effective_to"),
    notes: text("notes"),
    deactivationReason: text("deactivation_reason"),
    deactivatedByUserId: uuid("deactivated_by_user_id").references(() => principals.id),
    deactivatedAtUtc: timestamp("deactivated_at_utc", { withTimezone: true }),
    idempotencyKey: text("idempotency_key"),
    createdByUserId: uuid("created_by_user_id").references(() => principals.id),
    updatedByUserId: uuid("updated_by_user_id").references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_bom_code").on(t.accountingEntityId, t.bomCode),
    unique("uq_bom_headers_ae_id").on(t.accountingEntityId, t.id),
    uniqueIndex("uq_bom_headers_ae_idempotency")
      .on(t.accountingEntityId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    foreignKey({
      name: "fk_bom_headers_ae_finished_item",
      columns: [t.accountingEntityId, t.finishedItemId],
      foreignColumns: [items.accountingEntityId, items.id],
    }),
    foreignKey({
      name: "fk_bom_headers_ae_supersedes",
      columns: [t.accountingEntityId, t.supersedesBomHeaderId],
      foreignColumns: [t.accountingEntityId, t.id],
    }),
  ]
);

export const bomLines = pgTable(
  "bom_lines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    bomHeaderId: uuid("bom_header_id").notNull(),
    componentItemId: uuid("component_item_id").notNull(),
    lineNo: integer("line_no").notNull(),
    requiredQtyScaled: bigint("required_qty_scaled", { mode: "bigint" }).notNull(),
    unitScale: smallint("unit_scale").notNull().default(2),
  },
  (t) => [
    unique("uq_bom_lines_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_bom_lines_ae_component").on(t.accountingEntityId, t.bomHeaderId, t.componentItemId),
    unique("uq_bom_lines_ae_line_no").on(t.accountingEntityId, t.bomHeaderId, t.lineNo),
    foreignKey({
      name: "fk_bom_lines_ae_header",
      columns: [t.accountingEntityId, t.bomHeaderId],
      foreignColumns: [bomHeaders.accountingEntityId, bomHeaders.id],
    }),
    foreignKey({
      name: "fk_bom_lines_ae_component_item",
      columns: [t.accountingEntityId, t.componentItemId],
      foreignColumns: [items.accountingEntityId, items.id],
    }),
  ]
);

export const crmLeads = pgTable(
  "crm_leads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    leadCode: text("lead_code").notNull(),
    contactName: text("contact_name").notNull(),
    organizationName: text("organization_name"),
    stage: text("stage").notNull().default("new"),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => principals.id),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedByUserId: uuid("updated_by_user_id").references(() => principals.id),
    convertedAtUtc: timestamp("converted_at_utc", { withTimezone: true }),
    convertedByUserId: uuid("converted_by_user_id").references(() => principals.id),
    convertedPartyLinkId: uuid("converted_party_link_id"),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_crm_lead_code").on(t.accountingEntityId, t.leadCode),
    unique("uq_crm_leads_ae_id").on(t.accountingEntityId, t.id),
    foreignKey({
      name: "fk_crm_leads_ae_converted_party",
      columns: [t.accountingEntityId, t.convertedPartyLinkId],
      foreignColumns: [accountingEntityPartyLinks.accountingEntityId, accountingEntityPartyLinks.id],
    }),
  ]
);

export const crmOpportunities = pgTable(
  "crm_opportunities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    leadId: uuid("lead_id"),
    partyLinkId: uuid("party_link_id"),
    title: text("title").notNull(),
    currencyCode: text("currency_code").notNull(),
    expectedValueMinor: bigint("expected_value_minor", { mode: "bigint" }).notNull().default(0n),
    probabilityBps: integer("probability_bps").notNull().default(5000),
    stage: text("stage").notNull().default("proposal"),
    ownerUserId: uuid("owner_user_id").notNull().references(() => principals.id),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedByUserId: uuid("updated_by_user_id").references(() => principals.id),
    closedAtUtc: timestamp("closed_at_utc", { withTimezone: true }),
    closedByUserId: uuid("closed_by_user_id").references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_crm_opportunities_ae_id").on(t.accountingEntityId, t.id),
    foreignKey({
      name: "fk_crm_opportunities_ae_lead",
      columns: [t.accountingEntityId, t.leadId],
      foreignColumns: [crmLeads.accountingEntityId, crmLeads.id],
    }),
    foreignKey({
      name: "fk_crm_opportunities_ae_party",
      columns: [t.accountingEntityId, t.partyLinkId],
      foreignColumns: [accountingEntityPartyLinks.accountingEntityId, accountingEntityPartyLinks.id],
    }),
  ]
);

export const bookingResources = pgTable(
  "booking_resources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id").notNull().references(() => accountingEntities.id),
    resourceCode: text("resource_code").notNull(),
    name: text("name").notNull(),
    currencyCode: text("currency_code").notNull(),
    slotRateMinor: bigint("slot_rate_minor", { mode: "bigint" }).notNull().default(0n),
    slotMinutes: integer("slot_minutes").notNull().default(60),
    taxRateId: uuid("tax_rate_id"),
    taxCategory: text("tax_category").default("exempt"),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
    isActive: boolean("is_active").notNull().default(true),
  },
  (t) => [
    unique("uq_booking_resources_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_booking_resources_code").on(t.accountingEntityId, t.resourceCode),
    foreignKey({
      name: "fk_booking_resources_ae_currency",
      columns: [t.accountingEntityId, t.currencyCode],
      foreignColumns: [currencies.accountingEntityId, currencies.code],
    }),
    foreignKey({
      name: "fk_booking_resources_ae_tax_rate",
      columns: [t.accountingEntityId, t.taxRateId],
      foreignColumns: [taxRates.accountingEntityId, taxRates.id],
    }),
    check("chk_booking_resources_slot_minutes", sql`${t.slotMinutes} > 0`),
    check("chk_booking_resources_tax_source", sql`(${t.taxRateId} IS NOT NULL) <> (${t.taxCategory} IS NOT NULL)`),
  ]
);

export const bookings = pgTable(
  "bookings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id").notNull().references(() => accountingEntities.id),
    bookingResourceId: uuid("booking_resource_id").notNull(),
    partyLinkId: uuid("party_link_id"),
    startsAtUtc: timestamp("starts_at_utc", { withTimezone: true }).notNull(),
    endsAtUtc: timestamp("ends_at_utc", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("confirmed"),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    createdByUserId: uuid("created_by_user_id").references(() => principals.id),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedByUserId: uuid("updated_by_user_id").references(() => principals.id),
    priceRateMinor: bigint("price_rate_minor", { mode: "bigint" }),
    priceCurrencyCode: text("price_currency_code"),
    priceSlotMinutes: integer("price_slot_minutes"),
    billableSlots: bigint("billable_slots", { mode: "bigint" }),
    subtotalMinor: bigint("subtotal_minor", { mode: "bigint" }),
    taxRateIdSnapshot: uuid("tax_rate_id_snapshot"),
    taxCategorySnapshot: text("tax_category_snapshot"),
    taxRateBpsSnapshot: integer("tax_rate_bps_snapshot"),
    taxAmountMinor: bigint("tax_amount_minor", { mode: "bigint" }),
    totalMinor: bigint("total_minor", { mode: "bigint" }),
    salesInvoiceId: uuid("sales_invoice_id"),
  },
  (t) => [
    unique("uq_bookings_ae_id").on(t.accountingEntityId, t.id),
    uniqueIndex("uq_bookings_sales_invoice").on(t.accountingEntityId, t.salesInvoiceId).where(sql`${t.salesInvoiceId} IS NOT NULL`),
    foreignKey({
      name: "fk_bookings_ae_resource",
      columns: [t.accountingEntityId, t.bookingResourceId],
      foreignColumns: [bookingResources.accountingEntityId, bookingResources.id],
    }),
    foreignKey({
      name: "fk_bookings_ae_party",
      columns: [t.accountingEntityId, t.partyLinkId],
      foreignColumns: [accountingEntityPartyLinks.accountingEntityId, accountingEntityPartyLinks.id],
    }),
    foreignKey({
      name: "fk_bookings_ae_sales_invoice",
      columns: [t.accountingEntityId, t.salesInvoiceId],
      foreignColumns: [salesInvoices.accountingEntityId, salesInvoices.id],
    }),
    check("chk_bookings_status", sql`${t.status} IN ('tentative','confirmed','checked_in','completed','cancelled')`),
    check("chk_bookings_whole_minute", sql`date_trunc('minute', ${t.startsAtUtc}) = ${t.startsAtUtc} AND date_trunc('minute', ${t.endsAtUtc}) = ${t.endsAtUtc} AND ${t.endsAtUtc} > ${t.startsAtUtc}`),
    check("chk_bookings_price_snapshot", sql`(${t.priceRateMinor} IS NULL OR ${t.priceRateMinor} >= 0) AND (${t.priceSlotMinutes} IS NULL OR ${t.priceSlotMinutes} > 0) AND (${t.billableSlots} IS NULL OR ${t.billableSlots} > 0) AND (${t.subtotalMinor} IS NULL OR ${t.subtotalMinor} >= 0) AND (${t.taxAmountMinor} IS NULL OR ${t.taxAmountMinor} >= 0) AND (${t.totalMinor} IS NULL OR ${t.totalMinor} >= 0)`),
    check("chk_bookings_tax_snapshot", sql`(${t.taxRateIdSnapshot} IS NULL AND ${t.taxCategorySnapshot} IS NULL) OR (${t.taxCategorySnapshot} IS NOT NULL AND ${t.taxCategorySnapshot} IN ('standard','zero_rated','exempt','out_of_scope'))`),
  ]
);

// --- Batch 3 Final V1.0 Tables (Migration 0015 — ZERO FLOAT) ---

export const treasuryTransfers = pgTable(
  "treasury_transfers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    documentNumber: text("document_number").notNull(),
    fiscalPeriodId: uuid("fiscal_period_id").notNull(),
    transferDate: date("transfer_date").notNull(),
    status: text("status").notNull().default("draft"),
    fromAccountType: text("from_account_type").notNull(),
    fromCurrencyCode: text("from_currency_code").notNull(),
    fromAmountMinor: bigint("from_amount_minor", { mode: "bigint" }).notNull(),
    fromExchangeRate: numeric("from_exchange_rate", { precision: 18, scale: 6 }).notNull(),
    fromBaseAmountMinor: bigint("from_base_amount_minor", { mode: "bigint" }).notNull(),
    toAccountType: text("to_account_type").notNull(),
    toCurrencyCode: text("to_currency_code").notNull(),
    toAmountMinor: bigint("to_amount_minor", { mode: "bigint" }).notNull(),
    toExchangeRate: numeric("to_exchange_rate", { precision: 18, scale: 6 }).notNull(),
    toBaseAmountMinor: bigint("to_base_amount_minor", { mode: "bigint" }).notNull(),
    fxGainLossBaseMinor: bigint("fx_gain_loss_base_minor", { mode: "bigint" }).notNull().default(0n),
    journalEntryId: uuid("journal_entry_id"),
    reversalOfId: uuid("reversal_of_id"),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_tt_doc_num").on(t.accountingEntityId, t.documentNumber)]
);

export const bankReconciliationSessions = pgTable(
  "bank_reconciliation_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    documentNumber: text("document_number").notNull(),
    bankAccountId: uuid("bank_account_id").notNull(),
    fiscalPeriodId: uuid("fiscal_period_id").notNull(),
    statementStartDate: date("statement_start_date").notNull(),
    statementEndDate: date("statement_end_date").notNull(),
    openingStatementBalanceMinor: bigint("opening_statement_balance_minor", { mode: "bigint" }).notNull(),
    closingStatementBalanceMinor: bigint("closing_statement_balance_minor", { mode: "bigint" }).notNull(),
    ledgerBalanceMinor: bigint("ledger_balance_minor", { mode: "bigint" }).notNull().default(0n),
    varianceMinor: bigint("variance_minor", { mode: "bigint" }).notNull().default(0n),
    status: text("status").notNull().default("open"),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_brs_doc_num").on(t.accountingEntityId, t.documentNumber)]
);

export const fxRevaluationBatches = pgTable(
  "fx_revaluation_batches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    documentNumber: text("document_number").notNull(),
    fiscalPeriodId: uuid("fiscal_period_id").notNull(),
    revaluationDate: date("revaluation_date").notNull(),
    exchangeRateDate: date("exchange_rate_date").notNull(),
    status: text("status").notNull().default("calculated"),
    totalGainLossBaseMinor: bigint("total_gain_loss_base_minor", { mode: "bigint" }).notNull().default(0n),
    journalEntryId: uuid("journal_entry_id"),
    reversalOfId: uuid("reversal_of_id"),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_fx_batch_doc_num").on(t.accountingEntityId, t.documentNumber)]
);

export const fiscalPeriodCloseRuns = pgTable(
  "fiscal_period_close_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    fiscalPeriodId: uuid("fiscal_period_id").notNull(),
    documentNumber: text("document_number").notNull(),
    closeType: text("close_type").notNull(),
    closeVersion: integer("close_version").notNull(),
    status: text("status").notNull(),
    closedAtUtc: timestamp("closed_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_fpc_doc_num").on(t.accountingEntityId, t.documentNumber)]
);

export const workspaceInvitations = pgTable(
  "workspace_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    invitedEmail: text("invited_email").notNull(),
    roleCode: text("role_code").notNull(),
    status: text("status").notNull().default("PENDING"),
    tokenHash: text("token_hash").notNull(),
    invitedByPrincipalId: uuid("invited_by_principal_id")
      .notNull()
      .references(() => principals.id),
    acceptedByPrincipalId: uuid("accepted_by_principal_id").references(() => principals.id),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_workspace_invitations_token_hash").on(t.tokenHash)]
);

export const onboardingIdempotencyRecords = pgTable(
  "onboarding_idempotency_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    firebaseUid: text("firebase_uid").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    requestHash: text("request_hash").notNull(),
    requestHashVersion: smallint("request_hash_version").notNull().default(1),
    responseStatus: smallint("response_status").notNull(),
    responseBody: jsonb("response_body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_onboarding_idem_uid_key").on(t.firebaseUid, t.idempotencyKey)]
);

export const items = pgTable(
  "items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    sku: text("sku").notNull(),
    name: text("name").notNull(),
    uomId: uuid("uom_id").notNull(),
    valuationMethod: text("valuation_method").notNull(),
    inventoryAccountId: uuid("inventory_account_id").notNull(),
    cogsAccountId: uuid("cogs_account_id").notNull(),
    revenueAccountId: uuid("revenue_account_id").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    trackBatches: boolean("track_batches").notNull().default(false),
    trackExpiry: boolean("track_expiry").notNull().default(false),
    expiryPolicy: text("expiry_policy").notNull().default("WARN"),
    minStockScaled: bigint("min_stock_scaled", { mode: "bigint" }).notNull().default(0n),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
  },
  (t) => [
    unique("uq_items_sku").on(t.accountingEntityId, t.sku),
    unique("uq_items_id").on(t.accountingEntityId, t.id),
  ]
);

export const itemBarcodes = pgTable(
  "item_barcodes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id),
    barcode: text("barcode").notNull(),
    barcodeFormat: text("barcode_format").notNull().default("EAN13"),
    isPrimary: boolean("is_primary").notNull().default(false),
    packageName: text("package_name"),
    uomId: uuid("uom_id"),
    conversionNumerator: bigint("conversion_numerator", { mode: "bigint" }).notNull().default(1n),
    conversionDenominator: bigint("conversion_denominator", { mode: "bigint" }).notNull().default(1n),
    unitPriceMinor: bigint("unit_price_minor", { mode: "bigint" }),
    unitCostMinor: bigint("unit_cost_minor", { mode: "bigint" }),
    isActive: boolean("is_active").notNull().default(true),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_item_barcodes_ae_barcode").on(t.accountingEntityId, t.barcode)]
);

export const itemBatches = pgTable(
  "item_batches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id),
    warehouseId: uuid("warehouse_id").notNull(),
    lotNumber: text("lot_number").notNull(),
    status: text("status").notNull().default("ACTIVE"),
    quantityOnHandScaled: bigint("quantity_on_hand_scaled", { mode: "bigint" }).notNull().default(0n),
    reservedQuantityScaled: bigint("reserved_quantity_scaled", { mode: "bigint" }).notNull().default(0n),
    unitScale: smallint("unit_scale").notNull().default(2),
    productionDate: date("production_date"),
    receivedDate: date("received_date").notNull(),
    expiryDate: date("expiry_date"),
    supplierPartyId: uuid("supplier_party_id"),
    sourceDocumentType: text("source_document_type"),
    sourceDocumentId: uuid("source_document_id"),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_item_batches_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_item_batches_ae_item_wh_lot").on(
      t.accountingEntityId,
      t.itemId,
      t.warehouseId,
      t.lotNumber
    ),
  ]
);

export const notificationPreferences = pgTable("notification_preferences", {
  id: uuid("id").defaultRandom().primaryKey(),
  principalId: uuid("principal_id")
    .notNull()
    .references(() => principals.id),
  accountingEntityId: uuid("accounting_entity_id").references(() => accountingEntities.id),
  globalEnabled: boolean("global_enabled").notNull().default(true),
  expiryAlertsEnabled: boolean("expiry_alerts_enabled").notNull().default(true),
  expiryLeadDays: integer("expiry_lead_days").array().notNull(),
  leadDaysJson: jsonb("lead_days_json").notNull(),
  reminderTimeLocal: text("reminder_time_local").notNull().default("09:00"),
  timezone: text("timezone").notNull().default("UTC"),
  quietHoursStart: text("quiet_hours_start"),
  quietHoursEnd: text("quiet_hours_end"),
  categoriesJson: jsonb("categories_json").notNull(),
  channelsJson: jsonb("channels_json").notNull(),
  createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
});

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    principalId: uuid("principal_id")
      .notNull()
      .references(() => principals.id),
    accountingEntityId: uuid("accounting_entity_id").references(() => accountingEntities.id),
    category: text("category").notNull(),
    severity: text("severity").notNull().default("INFO"),
    title: text("title").notNull(),
    body: text("body").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    status: text("status").notNull().default("unread"),
    readAtUtc: timestamp("read_at_utc", { withTimezone: true }),
    dismissedAtUtc: timestamp("dismissed_at_utc", { withTimezone: true }),
    metadataJson: jsonb("metadata_json").notNull(),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_notifications_principal_dedupe").on(t.principalId, t.dedupeKey)]
);

export const itemBatchMovements = pgTable(
  "item_batch_movements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    itemBatchId: uuid("item_batch_id")
      .notNull()
      .references(() => itemBatches.id),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id),
    warehouseId: uuid("warehouse_id").notNull(),
    stockMovementId: uuid("stock_movement_id"),
    documentType: text("document_type").notNull(),
    documentId: uuid("document_id").notNull(),
    documentLineId: uuid("document_line_id"),
    movementDirection: text("movement_direction").notNull(),
    quantityScaled: bigint("quantity_scaled", { mode: "bigint" }).notNull(),
    unitScale: smallint("unit_scale").notNull().default(2),
    batchBalanceAfterScaled: bigint("batch_balance_after_scaled", { mode: "bigint" }).notNull(),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_item_batch_movements_ae_id").on(t.accountingEntityId, t.id)]
);

// =============================================================================
// Wave E1: Universal Foundation Tables (122 -> 134 tables)
// =============================================================================

export const universalModulesRegistry = pgTable(
  "universal_modules_registry",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    functionalModuleId: integer("functional_module_id").notNull().unique(),
    moduleCode: text("module_code").notNull().unique(),
    nameEn: text("name_en").notNull(),
    nameAr: text("name_ar").notNull(),
    executionWave: text("execution_wave").notNull(),
    releaseTarget: text("release_target").notNull().default("V1.0 Universal"),
    canonicalPath: text("canonical_path").notNull(),
    requiredReadPermission: text("required_read_permission").notNull(),
    dependencies: jsonb("dependencies").notNull().default([]),
    isImplemented: boolean("is_implemented").notNull().default(false),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  }
);

export const entityModuleEntitlements = pgTable(
  "entity_module_entitlements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    moduleCode: text("module_code").notNull().references(() => universalModulesRegistry.moduleCode),
    status: text("status").notNull().default("ENABLED"),
    effectiveFromUtc: timestamp("effective_from_utc", { withTimezone: true }).notNull().defaultNow(),
    effectiveUntilUtc: timestamp("effective_until_utc", { withTimezone: true }),
    configuredByPrincipalId: uuid("configured_by_principal_id")
      .notNull()
      .references(() => principals.id),
    notes: text("notes"),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_entity_module_entitlements").on(t.accountingEntityId, t.moduleCode)]
);

export const configurationEntries = pgTable(
  "configuration_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    scopeType: text("scope_type").notNull(),
    workspaceId: uuid("workspace_id").references(() => workspaces.id),
    accountingEntityId: uuid("accounting_entity_id").references(() => accountingEntities.id),
    siteId: uuid("site_id"),
    configNamespace: text("config_namespace").notNull(),
    configKey: text("config_key").notNull(),
    configValue: jsonb("config_value").notNull(),
    valueType: text("value_type").notNull(),
    isSecret: boolean("is_secret").notNull().default(false),
    effectiveFromUtc: timestamp("effective_from_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedByPrincipalId: uuid("updated_by_principal_id").references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  }
);

export const quotaUsageLedger = pgTable(
  "quota_usage_ledger",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    resourceType: text("resource_type").notNull(),
    deltaAmount: bigint("delta_amount", { mode: "bigint" }).notNull(),
    balanceAfter: bigint("balance_after", { mode: "bigint" }).notNull(),
    operationType: text("operation_type").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    actorPrincipalId: uuid("actor_principal_id")
      .notNull()
      .references(() => principals.id),
    referenceDocumentType: text("reference_document_type"),
    referenceDocumentId: uuid("reference_document_id"),
    recordedAtUtc: timestamp("recorded_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_quota_usage_ledger_key").on(t.accountingEntityId, t.idempotencyKey)]
);

export const quotaReservations = pgTable(
  "quota_reservations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    resourceType: text("resource_type").notNull(),
    reservedAmount: bigint("reserved_amount", { mode: "bigint" }).notNull(),
    status: text("status").notNull().default("ACTIVE"),
    idempotencyKey: text("idempotency_key").notNull(),
    actorPrincipalId: uuid("actor_principal_id")
      .notNull()
      .references(() => principals.id),
    expiresAtUtc: timestamp("expires_at_utc", { withTimezone: true }).notNull(),
    consumedAtUtc: timestamp("consumed_at_utc", { withTimezone: true }),
    releasedAtUtc: timestamp("released_at_utc", { withTimezone: true }),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_quota_reservations_key").on(t.accountingEntityId, t.idempotencyKey)]
);

export const customFieldDefinitions = pgTable(
  "custom_field_definitions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    targetEntityType: text("target_entity_type").notNull(),
    fieldKey: text("field_key").notNull(),
    fieldLabelEn: text("field_label_en").notNull(),
    fieldLabelAr: text("field_label_ar").notNull(),
    dataType: text("data_type").notNull(),
    enumOptions: jsonb("enum_options").notNull().default([]),
    isRequired: boolean("is_required").notNull().default(false),
    piiClassification: text("pii_classification").notNull().default("NONE"),
    version: integer("version").notNull().default(1),
    isActive: boolean("is_active").notNull().default(true),
    createdByPrincipalId: uuid("created_by_principal_id")
      .notNull()
      .references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_custom_field_definitions").on(t.accountingEntityId, t.targetEntityType, t.fieldKey)]
);

export const customFieldValues = pgTable(
  "custom_field_values",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    fieldDefinitionId: uuid("field_definition_id")
      .notNull()
      .references(() => customFieldDefinitions.id),
    targetEntityId: uuid("target_entity_id").notNull(),
    textValue: text("text_value"),
    integerValue: integer("integer_value"),
    bigintValue: bigint("bigint_value", { mode: "bigint" }),
    booleanValue: boolean("boolean_value"),
    dateValue: date("date_value"),
    timestampValue: timestamp("timestamp_value", { withTimezone: true }),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_custom_field_values").on(t.accountingEntityId, t.fieldDefinitionId, t.targetEntityId)]
);

export const declarativeRules = pgTable(
  "declarative_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    ruleCode: text("rule_code").notNull(),
    ruleNameEn: text("rule_name_en").notNull(),
    ruleNameAr: text("rule_name_ar").notNull(),
    targetEvent: text("target_event").notNull(),
    astExpression: jsonb("ast_expression").notNull(),
    actionType: text("action_type").notNull(),
    actionPayload: jsonb("action_payload").notNull().default({}),
    isEnabled: boolean("is_enabled").notNull().default(true),
    version: integer("version").notNull().default(1),
    createdByPrincipalId: uuid("created_by_principal_id")
      .notNull()
      .references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_declarative_rules_code").on(t.accountingEntityId, t.ruleCode)]
);

export const compliancePacksRegistry = pgTable(
  "compliance_packs_registry",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    packCode: text("pack_code").notNull().unique(),
    nameEn: text("name_en").notNull(),
    nameAr: text("name_ar").notNull(),
    countryCode: text("country_code").notNull(),
    version: text("version").notNull(),
    configSchema: jsonb("config_schema").notNull().default({}),
    defaultEnabled: boolean("default_enabled").notNull().default(false),
    documentationUrl: text("documentation_url"),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  }
);

export const entityComplianceSubscriptions = pgTable(
  "entity_compliance_subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    packCode: text("pack_code").notNull().references(() => compliancePacksRegistry.packCode),
    status: text("status").notNull().default("INACTIVE"),
    configurationData: jsonb("configuration_data").notNull().default({}),
    activatedAtUtc: timestamp("activated_at_utc", { withTimezone: true }),
    configuredByPrincipalId: uuid("configured_by_principal_id")
      .notNull()
      .references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_entity_compliance_subscriptions").on(t.accountingEntityId, t.packCode)]
);

export const registeredDevices = pgTable(
  "registered_devices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    userUid: text("user_uid").notNull(),
    enrolledByPrincipalId: uuid("enrolled_by_principal_id")
      .notNull()
      .references(() => principals.id),
    deviceName: text("device_name").notNull(),
    platform: text("platform").notNull(),
    publicKeySpkiBase64: text("public_key_spki_base64").notNull(),
    publicKeyFingerprint: text("public_key_fingerprint").notNull(),
    status: text("status").notNull().default("ACTIVE"),
    lastSeenAtUtc: timestamp("last_seen_at_utc", { withTimezone: true }),
    enrolledAtUtc: timestamp("enrolled_at_utc", { withTimezone: true }).notNull().defaultNow(),
    revokedAtUtc: timestamp("revoked_at_utc", { withTimezone: true }),
    revocationReason: text("revocation_reason"),
  },
  (t) => [unique("uq_registered_devices_fingerprint").on(t.accountingEntityId, t.publicKeyFingerprint)]
);

export const deviceAuthChallenges = pgTable(
  "device_auth_challenges",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    deviceId: uuid("device_id")
      .notNull()
      .references(() => registeredDevices.id),
    challengeNonce: text("challenge_nonce").notNull().unique(),
    clientTimestamp: timestamp("client_timestamp", { withTimezone: true }).notNull(),
    expiresAtUtc: timestamp("expires_at_utc", { withTimezone: true }).notNull(),
    consumedAtUtc: timestamp("consumed_at_utc", { withTimezone: true }),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  }
);

export const analyticalDimensions = pgTable(
  "analytical_dimensions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    code: text("code").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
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
  },
  (t) => [
    unique("uq_analytical_dimensions_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_analytical_dimensions_ae_code").on(t.accountingEntityId, t.code),
  ]
);

export const costCenters = pgTable(
  "cost_centers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    code: text("code").notNull(),
    name: text("name").notNull(),
    parentId: uuid("parent_id"),
    dimensionId: uuid("dimension_id"),
    description: text("description").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
    createdByUserId: uuid("created_by_user_id").references(() => principals.id),
    createdByName: text("created_by_name"),
    createdByRole: text("created_by_role"),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedByUserId: uuid("updated_by_user_id").references(() => principals.id),
    updatedByName: text("updated_by_name"),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_cost_centers_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_cost_centers_ae_code").on(t.accountingEntityId, t.code),
  ]
);

export const budgets = pgTable(
  "budgets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    code: text("code").notNull(),
    name: text("name").notNull(),
    fiscalYearLabel: text("fiscal_year_label").notNull().default(""),
    currencyCode: text("currency_code").notNull(),
    versionNo: integer("version_no").notNull().default(1),
    status: text("status").notNull().default("draft"),
    enforcementMode: text("enforcement_mode").notNull().default("advisory"),
    notes: text("notes").notNull().default(""),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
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
    lockedByUserId: uuid("locked_by_user_id").references(() => principals.id),
    lockedByName: text("locked_by_name"),
    lockedAtUtc: timestamp("locked_at_utc", { withTimezone: true }),
  },
  (t) => [
    unique("uq_budgets_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_budgets_ae_code_version").on(t.accountingEntityId, t.code, t.versionNo),
  ]
);

export const budgetLines = pgTable(
  "budget_lines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    budgetId: uuid("budget_id").notNull(),
    lineNo: integer("line_no").notNull().default(1),
    fiscalPeriodId: uuid("fiscal_period_id").notNull(),
    accountId: uuid("account_id").notNull(),
    costCenterId: uuid("cost_center_id"),
    currencyCode: text("currency_code").notNull(),
    budgetedMinor: bigint("budgeted_minor", { mode: "bigint" }).notNull(),
    notes: text("notes").notNull().default(""),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("uq_budget_lines_ae_id").on(t.accountingEntityId, t.id)]
);



// --- Wave E4 Slice 2: M37 Employees + M38 Payroll / M28 Disbursement (Migration 0027) ---

export const employees = pgTable(
  "employees",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id").notNull(),
    employeeCode: text("employee_code").notNull(),
    fullName: text("full_name").notNull(),
    costCenterId: uuid("cost_center_id"),
    currencyCode: text("currency_code").notNull(),
    baseSalaryMinor: bigint("base_salary_minor", { mode: "bigint" }).notNull(),
    allowancesMinor: bigint("allowances_minor", { mode: "bigint" }).notNull().default(0n),
    deductionsMinor: bigint("deductions_minor", { mode: "bigint" }).notNull().default(0n),
    hireDate: date("hire_date").notNull(),
    status: text("status").notNull().default("active"),
    jobTitle: text("job_title"),
    department: text("department"),
  },
  (t) => [
    unique("uq_employees_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_employees_ae_code").on(t.accountingEntityId, t.employeeCode),
  ]
);

export const accountingEntityPartyLinks = pgTable(
  "accounting_entity_party_links",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id").notNull(),
    workspacePartyId: uuid("workspace_party_id").notNull(),
    partyKind: text("party_kind").notNull(),
    code: text("code").notNull(),
    creditLimitMinor: bigint("credit_limit_minor", { mode: "bigint" }).notNull().default(0n),
    currencyCode: text("currency_code").notNull(),
    controlAccountId: uuid("control_account_id").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
  },
  (t) => [
    unique("accounting_entity_party_links_accounting_entity_id_id_key").on(t.accountingEntityId, t.id),
    unique("accounting_entity_party_links_accounting_entity_id_workspace_pa").on(t.accountingEntityId, t.workspacePartyId),
    unique("accounting_entity_party_links_accounting_entity_id_code_key").on(t.accountingEntityId, t.code),
    foreignKey({
      name: "accounting_entity_party_links_accounting_entity_id_fkey",
      columns: [t.accountingEntityId],
      foreignColumns: [accountingEntities.id],
    }),
    foreignKey({
      name: "accounting_entity_party_links_workspace_party_id_fkey",
      columns: [t.workspacePartyId],
      foreignColumns: [workspacePartyIdentities.id],
    }),
    foreignKey({
      name: "accounting_entity_party_links_accounting_entity_id_currency_cod",
      columns: [t.accountingEntityId, t.currencyCode],
      foreignColumns: [currencies.accountingEntityId, currencies.code],
    }),
    foreignKey({
      name: "accounting_entity_party_links_accounting_entity_id_control_acco",
      columns: [t.accountingEntityId, t.controlAccountId],
      foreignColumns: [ledgerAccounts.accountingEntityId, ledgerAccounts.id],
    }),
  ]
);

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    projectCode: text("project_code").notNull(),
    name: text("name").notNull(),
    partyLinkId: uuid("party_link_id"),
    costCenterId: uuid("cost_center_id"),
    managerEmployeeId: uuid("manager_employee_id"),
    currencyCode: text("currency_code").notNull(),
    budgetMinor: bigint("budget_minor", { mode: "bigint" }).notNull().default(0n),
    status: text("status").notNull().default("planned"),
    billingType: text("billing_type").notNull().default("time_and_materials"),
    description: text("description"),
    startDate: date("start_date"),
    targetEndDate: date("target_end_date"),
    actualEndDate: date("actual_end_date"),
    idempotencyKey: text("idempotency_key"),
    createdByUserId: uuid("created_by_user_id").references(() => principals.id),
    updatedByUserId: uuid("updated_by_user_id").references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
    completedByUserId: uuid("completed_by_user_id").references(() => principals.id),
    completedAtUtc: timestamp("completed_at_utc", { withTimezone: true }),
    cancelledByUserId: uuid("cancelled_by_user_id").references(() => principals.id),
    cancelledAtUtc: timestamp("cancelled_at_utc", { withTimezone: true }),
    cancellationReason: text("cancellation_reason"),
  },
  (t) => [
    unique("uq_project_code").on(t.accountingEntityId, t.projectCode),
    unique("uq_projects_ae_id").on(t.accountingEntityId, t.id),
    foreignKey({
      name: "fk_projects_ae_cost_center",
      columns: [t.accountingEntityId, t.costCenterId],
      foreignColumns: [costCenters.accountingEntityId, costCenters.id],
    }),
    foreignKey({
      name: "fk_projects_ae_party_link",
      columns: [t.accountingEntityId, t.partyLinkId],
      foreignColumns: [accountingEntityPartyLinks.accountingEntityId, accountingEntityPartyLinks.id],
    }),
    foreignKey({
      name: "fk_projects_ae_manager_employee",
      columns: [t.accountingEntityId, t.managerEmployeeId],
      foreignColumns: [employees.accountingEntityId, employees.id],
    }),
    foreignKey({
      name: "fk_projects_ae_currency",
      columns: [t.accountingEntityId, t.currencyCode],
      foreignColumns: [currencies.accountingEntityId, currencies.code],
    }),
  ]
);

export const timeEntries = pgTable(
  "time_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    projectId: uuid("project_id").notNull(),
    employeeId: uuid("employee_id").notNull(),
    workDate: date("work_date").notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    billable: boolean("billable").notNull().default(true),
    hourlyRateMinor: bigint("hourly_rate_minor", { mode: "bigint" }).notNull().default(0n),
    currencyCode: text("currency_code").notNull(),
    taskName: text("task_name"),
    description: text("description"),
    status: text("status").notNull().default("draft"),
    computedAmountMinor: bigint("computed_amount_minor", { mode: "bigint" }).notNull().default(0n),
    idempotencyKey: text("idempotency_key"),
    createdByUserId: uuid("created_by_user_id").references(() => principals.id),
    updatedByUserId: uuid("updated_by_user_id").references(() => principals.id),
    submittedByUserId: uuid("submitted_by_user_id").references(() => principals.id),
    submittedAtUtc: timestamp("submitted_at_utc", { withTimezone: true }),
    approvedByUserId: uuid("approved_by_user_id").references(() => principals.id),
    approvedAtUtc: timestamp("approved_at_utc", { withTimezone: true }),
    rejectedByUserId: uuid("rejected_by_user_id").references(() => principals.id),
    rejectedAtUtc: timestamp("rejected_at_utc", { withTimezone: true }),
    rejectionReason: text("rejection_reason"),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_time_entries_ae_id").on(t.accountingEntityId, t.id),
    foreignKey({
      name: "fk_time_entries_ae_project",
      columns: [t.accountingEntityId, t.projectId],
      foreignColumns: [projects.accountingEntityId, projects.id],
    }),
    foreignKey({
      name: "fk_time_entries_ae_employee",
      columns: [t.accountingEntityId, t.employeeId],
      foreignColumns: [employees.accountingEntityId, employees.id],
    }),
    foreignKey({
      name: "fk_time_entries_ae_currency",
      columns: [t.accountingEntityId, t.currencyCode],
      foreignColumns: [currencies.accountingEntityId, currencies.code],
    }),
  ]
);

export const payrollRuns = pgTable(
  "payroll_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id").notNull(),
    fiscalPeriodId: uuid("fiscal_period_id").notNull(),
    runCode: text("run_code").notNull(),
    currencyCode: text("currency_code").notNull(),
    exchangeRate: numeric("exchange_rate", { precision: 18, scale: 6 }),
    grossTotalMinor: bigint("gross_total_minor", { mode: "bigint" }).notNull(),
    deductionsTotalMinor: bigint("deductions_total_minor", { mode: "bigint" }).notNull().default(0n),
    netTotalMinor: bigint("net_total_minor", { mode: "bigint" }).notNull(),
    status: text("status").notNull().default("draft"),
    journalEntryId: uuid("journal_entry_id"),
    salaryExpenseAccountId: uuid("salary_expense_account_id"),
    payrollPayableAccountId: uuid("payroll_payable_account_id"),
    deductionsPayableAccountId: uuid("deductions_payable_account_id"),
    idempotencyKey: text("idempotency_key"),
    createdByUserId: uuid("created_by_user_id").notNull(),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    approvedByUserId: uuid("approved_by_user_id"),
    approvedAtUtc: timestamp("approved_at_utc", { withTimezone: true }),
    postedByUserId: uuid("posted_by_user_id"),
    postedAtUtc: timestamp("posted_at_utc", { withTimezone: true }),
    cancelledByUserId: uuid("cancelled_by_user_id"),
    cancelledAtUtc: timestamp("cancelled_at_utc", { withTimezone: true }),
  },
  (t) => [
    unique("uq_payroll_runs_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_payroll_runs_ae_code").on(t.accountingEntityId, t.runCode),
  ]
);

export const payrollLines = pgTable(
  "payroll_lines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id").notNull(),
    payrollRunId: uuid("payroll_run_id").notNull(),
    employeeId: uuid("employee_id").notNull(),
    baseSalaryMinor: bigint("base_salary_minor", { mode: "bigint" }).notNull().default(0n),
    allowancesMinor: bigint("allowances_minor", { mode: "bigint" }).notNull().default(0n),
    grossMinor: bigint("gross_minor", { mode: "bigint" }).notNull(),
    deductionsMinor: bigint("deductions_minor", { mode: "bigint" }).notNull().default(0n),
    netMinor: bigint("net_minor", { mode: "bigint" }).notNull(),
    costCenterId: uuid("cost_center_id"),
    isActive: boolean("is_active").notNull().default(true),
  },
  (t) => [
    unique("uq_payroll_lines_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_payroll_lines_ae_run_employee").on(t.accountingEntityId, t.payrollRunId, t.employeeId),
  ]
);

export const payrollPeriodEmployeeClaims = pgTable(
  "payroll_period_employee_claims",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id").notNull(),
    fiscalPeriodId: uuid("fiscal_period_id").notNull(),
    employeeId: uuid("employee_id").notNull(),
    payrollRunId: uuid("payroll_run_id").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    releasedAtUtc: timestamp("released_at_utc", { withTimezone: true }),
  },
  (t) => [unique("uq_payroll_period_employee_claims_ae_id").on(t.accountingEntityId, t.id)]
);

export const payrollDisbursements = pgTable(
  "payroll_disbursements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id").notNull(),
    payrollRunId: uuid("payroll_run_id").notNull(),
    paymentId: uuid("payment_id").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    currencyCode: text("currency_code").notNull(),
    exchangeRate: numeric("exchange_rate", { precision: 18, scale: 6 }).notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    baseAmountMinor: bigint("base_amount_minor", { mode: "bigint" }).notNull(),
    journalEntryId: uuid("journal_entry_id").notNull(),
    createdByUserId: uuid("created_by_user_id").notNull(),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_payroll_disbursements_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_payroll_disbursements_ae_idem").on(t.accountingEntityId, t.idempotencyKey),
    unique("uq_payroll_disbursements_ae_payment").on(t.accountingEntityId, t.paymentId),
  ]
);

export const payrollDisbursementAllocations = pgTable(
  "payroll_disbursement_allocations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id").notNull(),
    disbursementId: uuid("disbursement_id").notNull(),
    payrollRunId: uuid("payroll_run_id").notNull(),
    payrollLineId: uuid("payroll_line_id").notNull(),
    employeeId: uuid("employee_id").notNull(),
    allocatedMinor: bigint("allocated_minor", { mode: "bigint" }).notNull(),
    createdByUserId: uuid("created_by_user_id").notNull(),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_payroll_disbursement_allocations_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_payroll_disbursement_allocations_ae_disbursement_line").on(
      t.accountingEntityId,
      t.disbursementId,
      t.payrollLineId
    ),
  ]
);

// --- Sites (Migration 0001) & Wave E4 Slice 5: M41 Work Orders & Maintenance (Migration 0009 + 0031) ---

export const sites = pgTable(
  "sites",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    code: text("code").notNull(),
    displayName: text("display_name").notNull(),
    parentSiteId: uuid("parent_site_id"),
    isMain: boolean("is_main").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
    version: integer("version").notNull().default(1),
    updatedByUserId: uuid("updated_by_user_id").references(() => principals.id),
    deactivatedAtUtc: timestamp("deactivated_at_utc", { withTimezone: true }),
    deactivatedByUserId: uuid("deactivated_by_user_id").references(() => principals.id),
    logoAssetId: uuid("logo_asset_id"),
  },
  (t) => [
    unique("uq_sites_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_sites_ae_code").on(t.accountingEntityId, t.code),
    foreignKey({
      name: "sites_accounting_entity_id_parent_site_id_fkey",
      columns: [t.accountingEntityId, t.parentSiteId],
      foreignColumns: [t.accountingEntityId, t.id],
    }),
    uniqueIndex("uq_sites_one_main_per_entity").on(t.accountingEntityId).where(sql`${t.isMain}`),
    check("chk_sites_parent_not_self", sql`${t.parentSiteId} IS NULL OR ${t.parentSiteId} <> ${t.id}`),
    check("chk_sites_main_is_active", sql`NOT ${t.isMain} OR ${t.isActive}`),
  ]
);

export const documentAttachments = pgTable(
  "document_attachments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    targetTable: text("target_table").notNull(),
    targetId: uuid("target_id").notNull(),
    storageKey: text("storage_key").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "bigint" }).notNull(),
    sha256Hex: text("sha256_hex").notNull(),
    uploadedByUserId: uuid("uploaded_by_user_id").notNull().references(() => principals.id),
    uploadedAtUtc: timestamp("uploaded_at_utc", { withTimezone: true }).notNull().defaultNow(),
    fileName: text("file_name").notNull().default("attachment"),
    status: text("status").notNull().default("active"),
    version: integer("version").notNull().default(1),
    archivedAtUtc: timestamp("archived_at_utc", { withTimezone: true }),
    archivedByUserId: uuid("archived_by_user_id").references(() => principals.id),
    purgeAfterUtc: timestamp("purge_after_utc", { withTimezone: true }),
    purgedAtUtc: timestamp("purged_at_utc", { withTimezone: true }),
    purgedByUserId: uuid("purged_by_user_id").references(() => principals.id),
    quotaReclaimedAtUtc: timestamp("quota_reclaimed_at_utc", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_document_attachments_storage_key").on(t.storageKey),
    index("idx_document_attachments_target").on(t.accountingEntityId, t.targetTable, t.targetId, t.status),
    check("document_attachments_file_name_check", sql`char_length(${t.fileName}) BETWEEN 1 AND 200`),
    check("document_attachments_status_check", sql`${t.status} IN ('active', 'archived', 'purged')`),
    check("document_attachments_version_check", sql`${t.version} >= 1`),
    check("chk_attachment_target_table", sql`${t.targetTable} IN ('sales_invoices', 'supplier_invoices', 'sales_orders', 'purchase_orders', 'expenses', 'work_orders', 'projects')`),
    check("chk_attachment_size", sql`${t.sizeBytes} <= 10485760`),
    check("chk_attachment_mime", sql`${t.mimeType} IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')`),
    check("chk_attachment_sha256", sql`${t.sha256Hex} ~ '^[0-9a-f]{64}
);

export const workOrders = pgTable(
  "work_orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    projectId: uuid("project_id"),
    workOrderNumber: text("work_order_number").notNull(),
    title: text("title").notNull(),
    scheduledDate: date("scheduled_date").notNull(),
    estimatedCostMinor: bigint("estimated_cost_minor", { mode: "bigint" }).notNull().default(0n),
    currencyCode: text("currency_code").notNull(),
    status: text("status").notNull().default("open"),
    workOrderType: text("work_order_type").notNull().default("corrective"),
    priority: text("priority").notNull().default("medium"),
    description: text("description"),
    fixedAssetId: uuid("fixed_asset_id"),
    assignedEmployeeId: uuid("assigned_employee_id"),
    costCenterId: uuid("cost_center_id"),
    siteId: uuid("site_id"),
    actualCostMinor: bigint("actual_cost_minor", { mode: "bigint" }),
    completionNotes: text("completion_notes"),
    cancellationReason: text("cancellation_reason"),
    idempotencyKey: text("idempotency_key"),
    createdByUserId: uuid("created_by_user_id").references(() => principals.id),
    updatedByUserId: uuid("updated_by_user_id").references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
    assignedByUserId: uuid("assigned_by_user_id").references(() => principals.id),
    assignedAtUtc: timestamp("assigned_at_utc", { withTimezone: true }),
    startedByUserId: uuid("started_by_user_id").references(() => principals.id),
    startedAtUtc: timestamp("started_at_utc", { withTimezone: true }),
    completedByUserId: uuid("completed_by_user_id").references(() => principals.id),
    completedAtUtc: timestamp("completed_at_utc", { withTimezone: true }),
    cancelledByUserId: uuid("cancelled_by_user_id").references(() => principals.id),
    cancelledAtUtc: timestamp("cancelled_at_utc", { withTimezone: true }),
  },
  (t) => [
    unique("uq_work_orders_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_work_orders_ae_number").on(t.accountingEntityId, t.workOrderNumber),
    uniqueIndex("uq_work_orders_ae_idempotency")
      .on(t.accountingEntityId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    index("idx_work_orders_ae_status_scheduled").on(t.accountingEntityId, t.status, t.scheduledDate),
    foreignKey({
      name: "fk_work_orders_ae_project",
      columns: [t.accountingEntityId, t.projectId],
      foreignColumns: [projects.accountingEntityId, projects.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_fixed_asset",
      columns: [t.accountingEntityId, t.fixedAssetId],
      foreignColumns: [fixedAssets.accountingEntityId, fixedAssets.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_assigned_employee",
      columns: [t.accountingEntityId, t.assignedEmployeeId],
      foreignColumns: [employees.accountingEntityId, employees.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_cost_center",
      columns: [t.accountingEntityId, t.costCenterId],
      foreignColumns: [costCenters.accountingEntityId, costCenters.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_site",
      columns: [t.accountingEntityId, t.siteId],
      foreignColumns: [sites.accountingEntityId, sites.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_currency",
      columns: [t.accountingEntityId, t.currencyCode],
      foreignColumns: [currencies.accountingEntityId, currencies.code],
    }),
  ]
);
`),
    check("chk_attachment_storage_key", sql`${t.storageKey} LIKE 'private/%' AND ${t.storageKey} NOT LIKE '%..%'`),
  ]
);

export const workOrders = pgTable(
  "work_orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    projectId: uuid("project_id"),
    workOrderNumber: text("work_order_number").notNull(),
    title: text("title").notNull(),
    scheduledDate: date("scheduled_date").notNull(),
    estimatedCostMinor: bigint("estimated_cost_minor", { mode: "bigint" }).notNull().default(0n),
    currencyCode: text("currency_code").notNull(),
    status: text("status").notNull().default("open"),
    workOrderType: text("work_order_type").notNull().default("corrective"),
    priority: text("priority").notNull().default("medium"),
    description: text("description"),
    fixedAssetId: uuid("fixed_asset_id"),
    assignedEmployeeId: uuid("assigned_employee_id"),
    costCenterId: uuid("cost_center_id"),
    siteId: uuid("site_id"),
    actualCostMinor: bigint("actual_cost_minor", { mode: "bigint" }),
    completionNotes: text("completion_notes"),
    cancellationReason: text("cancellation_reason"),
    idempotencyKey: text("idempotency_key"),
    createdByUserId: uuid("created_by_user_id").references(() => principals.id),
    updatedByUserId: uuid("updated_by_user_id").references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
    assignedByUserId: uuid("assigned_by_user_id").references(() => principals.id),
    assignedAtUtc: timestamp("assigned_at_utc", { withTimezone: true }),
    startedByUserId: uuid("started_by_user_id").references(() => principals.id),
    startedAtUtc: timestamp("started_at_utc", { withTimezone: true }),
    completedByUserId: uuid("completed_by_user_id").references(() => principals.id),
    completedAtUtc: timestamp("completed_at_utc", { withTimezone: true }),
    cancelledByUserId: uuid("cancelled_by_user_id").references(() => principals.id),
    cancelledAtUtc: timestamp("cancelled_at_utc", { withTimezone: true }),
  },
  (t) => [
    unique("uq_work_orders_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_work_orders_ae_number").on(t.accountingEntityId, t.workOrderNumber),
    uniqueIndex("uq_work_orders_ae_idempotency")
      .on(t.accountingEntityId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    index("idx_work_orders_ae_status_scheduled").on(t.accountingEntityId, t.status, t.scheduledDate),
    foreignKey({
      name: "fk_work_orders_ae_project",
      columns: [t.accountingEntityId, t.projectId],
      foreignColumns: [projects.accountingEntityId, projects.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_fixed_asset",
      columns: [t.accountingEntityId, t.fixedAssetId],
      foreignColumns: [fixedAssets.accountingEntityId, fixedAssets.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_assigned_employee",
      columns: [t.accountingEntityId, t.assignedEmployeeId],
      foreignColumns: [employees.accountingEntityId, employees.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_cost_center",
      columns: [t.accountingEntityId, t.costCenterId],
      foreignColumns: [costCenters.accountingEntityId, costCenters.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_site",
      columns: [t.accountingEntityId, t.siteId],
      foreignColumns: [sites.accountingEntityId, sites.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_currency",
      columns: [t.accountingEntityId, t.currencyCode],
      foreignColumns: [currencies.accountingEntityId, currencies.code],
    }),
  ]
);
`),
    check("chk_attachment_storage_key", sql`${t.storageKey} LIKE 'private/%' AND ${t.storageKey} NOT LIKE '%..%'`),
  ]
);

export const workOrders = pgTable(
  "work_orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    projectId: uuid("project_id"),
    workOrderNumber: text("work_order_number").notNull(),
    title: text("title").notNull(),
    scheduledDate: date("scheduled_date").notNull(),
    estimatedCostMinor: bigint("estimated_cost_minor", { mode: "bigint" }).notNull().default(0n),
    currencyCode: text("currency_code").notNull(),
    status: text("status").notNull().default("open"),
    workOrderType: text("work_order_type").notNull().default("corrective"),
    priority: text("priority").notNull().default("medium"),
    description: text("description"),
    fixedAssetId: uuid("fixed_asset_id"),
    assignedEmployeeId: uuid("assigned_employee_id"),
    costCenterId: uuid("cost_center_id"),
    siteId: uuid("site_id"),
    actualCostMinor: bigint("actual_cost_minor", { mode: "bigint" }),
    completionNotes: text("completion_notes"),
    cancellationReason: text("cancellation_reason"),
    idempotencyKey: text("idempotency_key"),
    createdByUserId: uuid("created_by_user_id").references(() => principals.id),
    updatedByUserId: uuid("updated_by_user_id").references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
    assignedByUserId: uuid("assigned_by_user_id").references(() => principals.id),
    assignedAtUtc: timestamp("assigned_at_utc", { withTimezone: true }),
    startedByUserId: uuid("started_by_user_id").references(() => principals.id),
    startedAtUtc: timestamp("started_at_utc", { withTimezone: true }),
    completedByUserId: uuid("completed_by_user_id").references(() => principals.id),
    completedAtUtc: timestamp("completed_at_utc", { withTimezone: true }),
    cancelledByUserId: uuid("cancelled_by_user_id").references(() => principals.id),
    cancelledAtUtc: timestamp("cancelled_at_utc", { withTimezone: true }),
  },
  (t) => [
    unique("uq_work_orders_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_work_orders_ae_number").on(t.accountingEntityId, t.workOrderNumber),
    uniqueIndex("uq_work_orders_ae_idempotency")
      .on(t.accountingEntityId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    index("idx_work_orders_ae_status_scheduled").on(t.accountingEntityId, t.status, t.scheduledDate),
    foreignKey({
      name: "fk_work_orders_ae_project",
      columns: [t.accountingEntityId, t.projectId],
      foreignColumns: [projects.accountingEntityId, projects.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_fixed_asset",
      columns: [t.accountingEntityId, t.fixedAssetId],
      foreignColumns: [fixedAssets.accountingEntityId, fixedAssets.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_assigned_employee",
      columns: [t.accountingEntityId, t.assignedEmployeeId],
      foreignColumns: [employees.accountingEntityId, employees.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_cost_center",
      columns: [t.accountingEntityId, t.costCenterId],
      foreignColumns: [costCenters.accountingEntityId, costCenters.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_site",
      columns: [t.accountingEntityId, t.siteId],
      foreignColumns: [sites.accountingEntityId, sites.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_currency",
      columns: [t.accountingEntityId, t.currencyCode],
      foreignColumns: [currencies.accountingEntityId, currencies.code],
    }),
  ]
);
`),
    check("chk_attachment_storage_key", sql`${t.storageKey} LIKE 'private/%' AND ${t.storageKey} NOT LIKE '%..%'`),
  ]
);

export const workOrders = pgTable(
  "work_orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountingEntityId: uuid("accounting_entity_id")
      .notNull()
      .references(() => accountingEntities.id),
    projectId: uuid("project_id"),
    workOrderNumber: text("work_order_number").notNull(),
    title: text("title").notNull(),
    scheduledDate: date("scheduled_date").notNull(),
    estimatedCostMinor: bigint("estimated_cost_minor", { mode: "bigint" }).notNull().default(0n),
    currencyCode: text("currency_code").notNull(),
    status: text("status").notNull().default("open"),
    workOrderType: text("work_order_type").notNull().default("corrective"),
    priority: text("priority").notNull().default("medium"),
    description: text("description"),
    fixedAssetId: uuid("fixed_asset_id"),
    assignedEmployeeId: uuid("assigned_employee_id"),
    costCenterId: uuid("cost_center_id"),
    siteId: uuid("site_id"),
    actualCostMinor: bigint("actual_cost_minor", { mode: "bigint" }),
    completionNotes: text("completion_notes"),
    cancellationReason: text("cancellation_reason"),
    idempotencyKey: text("idempotency_key"),
    createdByUserId: uuid("created_by_user_id").references(() => principals.id),
    updatedByUserId: uuid("updated_by_user_id").references(() => principals.id),
    createdAtUtc: timestamp("created_at_utc", { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp("updated_at_utc", { withTimezone: true }).notNull().defaultNow(),
    assignedByUserId: uuid("assigned_by_user_id").references(() => principals.id),
    assignedAtUtc: timestamp("assigned_at_utc", { withTimezone: true }),
    startedByUserId: uuid("started_by_user_id").references(() => principals.id),
    startedAtUtc: timestamp("started_at_utc", { withTimezone: true }),
    completedByUserId: uuid("completed_by_user_id").references(() => principals.id),
    completedAtUtc: timestamp("completed_at_utc", { withTimezone: true }),
    cancelledByUserId: uuid("cancelled_by_user_id").references(() => principals.id),
    cancelledAtUtc: timestamp("cancelled_at_utc", { withTimezone: true }),
  },
  (t) => [
    unique("uq_work_orders_ae_id").on(t.accountingEntityId, t.id),
    unique("uq_work_orders_ae_number").on(t.accountingEntityId, t.workOrderNumber),
    uniqueIndex("uq_work_orders_ae_idempotency")
      .on(t.accountingEntityId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    index("idx_work_orders_ae_status_scheduled").on(t.accountingEntityId, t.status, t.scheduledDate),
    foreignKey({
      name: "fk_work_orders_ae_project",
      columns: [t.accountingEntityId, t.projectId],
      foreignColumns: [projects.accountingEntityId, projects.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_fixed_asset",
      columns: [t.accountingEntityId, t.fixedAssetId],
      foreignColumns: [fixedAssets.accountingEntityId, fixedAssets.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_assigned_employee",
      columns: [t.accountingEntityId, t.assignedEmployeeId],
      foreignColumns: [employees.accountingEntityId, employees.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_cost_center",
      columns: [t.accountingEntityId, t.costCenterId],
      foreignColumns: [costCenters.accountingEntityId, costCenters.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_site",
      columns: [t.accountingEntityId, t.siteId],
      foreignColumns: [sites.accountingEntityId, sites.id],
    }),
    foreignKey({
      name: "fk_work_orders_ae_currency",
      columns: [t.accountingEntityId, t.currencyCode],
      foreignColumns: [currencies.accountingEntityId, currencies.code],
    }),
  ]
);
