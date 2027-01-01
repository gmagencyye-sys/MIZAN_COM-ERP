import assert from "node:assert/strict";
import { createDecipheriv, createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { computeCanonicalRequestHash } from "../src/contracts/canonical-hash.js";
import {
  DEFAULT_MIGRATIONS_DIR,
  listMigrationFiles,
  runForwardOnlyMigrations,
  type SqlExecutor,
} from "../src/db/pg-migrator.js";
import {
  createPgMembershipStore,
  createPgPersistencePort,
  withTenantAppTransaction,
} from "../src/db/pg-repository.js";
import { createMizanBackendApp } from "../src/http/app.js";
import {
  ALL_ROLE_CODES,
  type RoleCode,
} from "../src/security/permissions.js";
import type {
  TokenVerifier,
  VerifiedTokenClaims,
} from "../src/security/trusted-context.js";
import {
  canRunTwoConnectionPgTests,
  createIsolatedDb,
  type IsolatedDb,
} from "./isolated-db.js";
import { assertRecoveryClassification, assertRecoveryContract } from "./idempotency-recovery-helper.js";

const ITEM_A = "11111111-1111-4111-8111-111111111111";
const ITEM_B = "22222222-2222-4222-8222-222222222222";
const ITEM_C = "33333333-3333-4333-8333-333333333333";
const ITEM_TENANT_B = "44444444-4444-4444-8444-444444444444";

interface SeededWorld {
  readonly aeA: string;
  readonly aeB: string;
  readonly ownerId: string;
  readonly warehouseA: string;
  readonly itemA: string;
  readonly itemB: string;
  readonly itemC: string;
  readonly itemTenantB: string;
  readonly tokenByRole: Readonly<Record<RoleCode | "owner_b", string>>;
  readonly tokenVerifier: TokenVerifier;
}

interface ApiResult {
  readonly status: number;
  readonly json: Record<string, unknown>;
}

function pgErrorCode(error: unknown): string | null {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }
  return null;
}

function createMapTokenVerifier(
  claimsByToken: Readonly<Record<string, VerifiedTokenClaims>>
): TokenVerifier {
  return {
    async verifyBearerToken(token: string) {
      const claims = claimsByToken[token];
      if (!claims) throw new Error("UNKNOWN_M42_TEST_TOKEN");
      return claims;
    },
  };
}

async function seedM42World(db: IsolatedDb): Promise<SeededWorld> {
  const principalIds: Record<RoleCode | "owner_b", string> = {
    owner: randomUUID(),
    admin: randomUUID(),
    accountant: randomUUID(),
    operator: randomUUID(),
    viewer: randomUUID(),
    owner_b: randomUUID(),
  };
  const tokenByRole: Record<RoleCode | "owner_b", string> = {
    owner: "tok-m42-owner-a",
    admin: "tok-m42-admin-a",
    accountant: "tok-m42-accountant-a",
    operator: "tok-m42-operator-a",
    viewer: "tok-m42-viewer-a",
    owner_b: "tok-m42-owner-b",
  };
  const workspaceA = randomUUID();
  const workspaceB = randomUUID();
  const aeA = randomUUID();
  const aeB = randomUUID();
  const siteA = randomUUID();
  const siteB = randomUUID();
  const uomA = randomUUID();
  const uomB = randomUUID();
  const warehouseA = randomUUID();
  const warehouseB = randomUUID();
  const accountIdsA = [
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
  ];
  const accountIdsB = [
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
  ];

  const roleEntries: readonly {
    readonly role: RoleCode | "owner_b";
    readonly displayName: string;
    readonly username: string;
    readonly email: string;
    readonly firebaseUid: string;
  }[] = [
    {
      role: "owner",
      displayName: "M42 Owner A",
      username: "m42_owner_a",
      email: "m42.owner.a@test.invalid",
      firebaseUid: "fb-m42-owner-a",
    },
    {
      role: "admin",
      displayName: "M42 Admin A",
      username: "m42_admin_a",
      email: "m42.admin.a@test.invalid",
      firebaseUid: "fb-m42-admin-a",
    },
    {
      role: "accountant",
      displayName: "M42 Accountant A",
      username: "m42_accountant_a",
      email: "m42.accountant.a@test.invalid",
      firebaseUid: "fb-m42-accountant-a",
    },
    {
      role: "operator",
      displayName: "M42 Operator A",
      username: "m42_operator_a",
      email: "m42.operator.a@test.invalid",
      firebaseUid: "fb-m42-operator-a",
    },
    {
      role: "viewer",
      displayName: "M42 Viewer A",
      username: "m42_viewer_a",
      email: "m42.viewer.a@test.invalid",
      firebaseUid: "fb-m42-viewer-a",
    },
    {
      role: "owner_b",
      displayName: "M42 Owner B",
      username: "m42_owner_b",
      email: "m42.owner.b@test.invalid",
      firebaseUid: "fb-m42-owner-b",
    },
  ];

  for (const entry of roleEntries) {
    await db.adminExec.query(
      `INSERT INTO public.principals (
         id, firebase_uid, username, display_name, email, status
       ) VALUES ($1, $2, $3, $4, $5, 'active')`,
      [
        principalIds[entry.role],
        entry.firebaseUid,
        entry.username,
        entry.displayName,
        entry.email,
      ]
    );
  }

  await db.adminExec.query(
    `INSERT INTO public.workspaces (
       id, workspace_type, display_name,
       created_by_user_id, created_by_name,
       updated_by_user_id, updated_by_name
     ) VALUES
       ($1, 'organization', 'M42 Workspace A', $3, 'M42 Owner A', $3, 'M42 Owner A'),
       ($2, 'organization', 'M42 Workspace B', $4, 'M42 Owner B', $4, 'M42 Owner B')`,
    [workspaceA, workspaceB, principalIds.owner, principalIds.owner_b]
  );

  await db.adminExec.query(
    `INSERT INTO public.accounting_entities (
       id, workspace_id, entity_type, display_name, setup_state,
       base_currency_code, entity_timezone,
       created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
     ) VALUES
       ($1, $3, 'business', 'M42 Entity A', 'configured', 'SAR', 'UTC', $5, 'M42 Owner A', $5, 'M42 Owner A'),
       ($2, $4, 'business', 'M42 Entity B', 'configured', 'SAR', 'UTC', $6, 'M42 Owner B', $6, 'M42 Owner B')`,
    [aeA, aeB, workspaceA, workspaceB, principalIds.owner, principalIds.owner_b]
  );

  for (const role of ALL_ROLE_CODES) {
    await db.adminExec.query(
      `INSERT INTO public.accounting_entity_memberships (
         accounting_entity_id, principal_id, role_code, status
       ) VALUES ($1, $2, $3, 'active')`,
      [aeA, principalIds[role], role]
    );
  }
  await db.adminExec.query(
    `INSERT INTO public.accounting_entity_memberships (
       accounting_entity_id, principal_id, role_code, status
     ) VALUES ($1, $2, 'owner', 'active')`,
    [aeB, principalIds.owner_b]
  );

  await db.adminExec.query(
    `INSERT INTO public.currencies (
       accounting_entity_id, code, name, symbol,
       minor_unit_scale, display_scale, is_base
     ) VALUES
       ($1, 'SAR', 'Saudi Riyal', 'SAR', 2, 2, true),
       ($2, 'SAR', 'Saudi Riyal', 'SAR', 2, 2, true)`,
    [aeA, aeB]
  );

  await db.adminExec.query(
    `INSERT INTO public.sites (
       id, accounting_entity_id, code, display_name, is_active
     ) VALUES
       ($1, $3, 'M42-A', 'M42 Site A', true),
       ($2, $4, 'M42-B', 'M42 Site B', true)`,
    [siteA, siteB, aeA, aeB]
  );

  await db.adminExec.query(
    `INSERT INTO public.units_of_measure (
       id, accounting_entity_id, code, name, unit_scale
     ) VALUES
       ($1, $3, 'PCS', 'Pieces A', 0),
       ($2, $4, 'PCS', 'Pieces B', 0)`,
    [uomA, uomB, aeA, aeB]
  );

  for (const [index, accountId] of accountIdsA.entries()) {
    await db.adminExec.query(
      `INSERT INTO public.ledger_accounts (
         id, accounting_entity_id, code, name, account_class,
         normal_side, currency_code, is_postable, is_active
       ) VALUES ($1, $2, $3, $4, $5, $6, 'SAR', true, true)`,
      [
        accountId,
        aeA,
        `M42-A-${index + 1}`,
        `M42 A account ${index + 1}`,
        index === 1
          ? "liability"
          : index === 2
            ? "expense"
            : index === 3
              ? "revenue"
              : "asset",
        index === 1 || index === 3 || index === 4 ? "credit" : "debit",
      ]
    );
  }
  for (const [index, accountId] of accountIdsB.entries()) {
    await db.adminExec.query(
      `INSERT INTO public.ledger_accounts (
         id, accounting_entity_id, code, name, account_class,
         normal_side, currency_code, is_postable, is_active
       ) VALUES ($1, $2, $3, $4, $5, $6, 'SAR', true, true)`,
      [
        accountId,
        aeB,
        `M42-B-${index + 1}`,
        `M42 B account ${index + 1}`,
        index === 1 ? "liability" : index === 2 ? "expense" : index === 3 ? "revenue" : "asset",
        index === 1 || index === 3 ? "credit" : "debit",
      ]
    );
  }

  const m42PostingMaps = [
    ["ar_control", accountIdsA[0]!],
    ["ap_control", accountIdsA[1]!],
    ["inventory_control", accountIdsA[0]!],
    ["cash_control", accountIdsA[0]!],
    ["bank_control", accountIdsA[0]!],
    ["fixed_asset_control", accountIdsA[0]!],
    ["accumulated_depreciation", accountIdsA[4]!],
  ] as const;
  for (const [mappingKey, accountId] of m42PostingMaps) {
    await db.adminExec.query(
      `INSERT INTO public.posting_maps (
         accounting_entity_id, mapping_key, account_id,
         is_active, updated_by_user_id
       ) VALUES ($1, $2, $3, true, $4)`,
      [aeA, mappingKey, accountId, principalIds.owner]
    );
  }

  const insertItem = async (params: {
    readonly id: string;
    readonly aeId: string;
    readonly sku: string;
    readonly name: string;
    readonly uomId: string;
    readonly accountIds: readonly string[];
  }) => {
    await db.adminExec.query(
      `INSERT INTO public.items (
         id, accounting_entity_id, sku, name, uom_id, valuation_method,
         inventory_account_id, cogs_account_id, revenue_account_id, is_active
       ) VALUES ($1, $2, $3, $4, $5, 'wavg', $6, $7, $8, true)`,
      [
        params.id,
        params.aeId,
        params.sku,
        params.name,
        params.uomId,
        params.accountIds[0],
        params.accountIds[1],
        params.accountIds[2],
      ]
    );
  };

  await insertItem({
    id: ITEM_A,
    aeId: aeA,
    sku: "M42-FG-A",
    name: "Finished Good A",
    uomId: uomA,
    accountIds: [accountIdsA[0]!, accountIdsA[2]!, accountIdsA[3]!],
  });
  await insertItem({
    id: ITEM_B,
    aeId: aeA,
    sku: "M42-COMP-B",
    name: "Component B",
    uomId: uomA,
    accountIds: [accountIdsA[0]!, accountIdsA[2]!, accountIdsA[3]!],
  });
  await insertItem({
    id: ITEM_C,
    aeId: aeA,
    sku: "M42-COMP-C",
    name: "Component C",
    uomId: uomA,
    accountIds: [accountIdsA[0]!, accountIdsA[2]!, accountIdsA[3]!],
  });
  await insertItem({
    id: ITEM_TENANT_B,
    aeId: aeB,
    sku: "M42-B-TENANT",
    name: "Tenant B Item",
    uomId: uomB,
    accountIds: accountIdsB,
  });

  await db.adminExec.query(
    `INSERT INTO public.warehouses (
       id, accounting_entity_id, site_id, code, name, status,
       created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
     ) VALUES
       ($1, $3, $5, 'M42-WH-A', 'M42 Warehouse A', 'active', $7, 'M42 Owner A', $7, 'M42 Owner A'),
       ($2, $4, $6, 'M42-WH-B', 'M42 Warehouse B', 'active', $8, 'M42 Owner B', $8, 'M42 Owner B')`,
    [
      warehouseA,
      warehouseB,
      aeA,
      aeB,
      siteA,
      siteB,
      principalIds.owner,
      principalIds.owner_b,
    ]
  );

  const claimsByToken: Record<string, VerifiedTokenClaims> = {};
  for (const entry of roleEntries) {
    const token = tokenByRole[entry.role];
    claimsByToken[token] = {
      firebaseUid: entry.firebaseUid,
      email: entry.email,
      emailVerified: true,
      signInProvider: "password",
    };
  }

  return {
    aeA,
    aeB,
    ownerId: principalIds.owner,
    warehouseA,
    itemA: ITEM_A,
    itemB: ITEM_B,
    itemC: ITEM_C,
    itemTenantB: ITEM_TENANT_B,
    tokenByRole,
    tokenVerifier: createMapTokenVerifier(claimsByToken),
  };
}

async function sendSignedCommand(params: {
  readonly app: ReturnType<typeof createMizanBackendApp>;
  readonly method: "POST" | "PATCH";
  readonly aeId: string;
  readonly subPath: string;
  readonly token: string;
  readonly payload: unknown;
  readonly idempotencyKey?: string;
  readonly requestHashOverride?: string;
}): Promise<ApiResult> {
  const path = `/api/v1/entities/${params.aeId}${params.subPath}`;
  const { requestHash } = computeCanonicalRequestHash({
    method: params.method,
    path,
    accountingEntityId: params.aeId,
    payload: params.payload,
  });
  const response = await params.app.request(path, {
    method: params.method,
    headers: {
      Authorization: `Bearer ${params.token}`,
      "Content-Type": "application/json",
      "Idempotency-Key": params.idempotencyKey ?? `idem-${randomUUID()}`,
      "X-Request-Hash": params.requestHashOverride ?? requestHash,
    },
    body: JSON.stringify({
      command_id: randomUUID(),
      execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
      schema_version: 1,
      payload: params.payload,
    }),
  });
  return {
    status: response.status,
    json: (await response.json()) as Record<string, unknown>,
  };
}

function bomFrom(result: ApiResult): Record<string, unknown> {
  const data = result.json["data"] as { bom?: Record<string, unknown> } | undefined;
  assert.ok(data?.bom);
  return data.bom;
}

function decryptM56BackupRow(
  aeId: string,
  row: {
    readonly iv_b64: string;
    readonly auth_tag_b64: string;
    readonly ciphertext_b64: string;
  }
): Record<string, unknown> {
  const configuredKey = process.env["MIZAN_BACKUP_ENC_KEY"]?.trim();
  const key = createHash("sha256")
    .update(
      configuredKey && configuredKey.length > 0
        ? configuredKey
        : "mizan-e3-isolated-test-backup-key-v1",
      "utf8"
    )
    .digest();
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(row.iv_b64, "base64")
  );
  decipher.setAAD(Buffer.from(aeId, "utf8"));
  decipher.setAuthTag(Buffer.from(row.auth_tag_b64, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(row.ciphertext_b64, "base64")),
    decipher.final(),
  ]).toString("utf8");
  return JSON.parse(plaintext) as Record<string, unknown>;
}

async function readProtectedEffectCounts(
  db: IsolatedDb,
  aeId: string
): Promise<Record<string, bigint>> {
  const tableNames = [
    "journal_entries",
    "postings",
    "item_batch_movements",
    "payments",
    "production_orders",
  ] as const;
  const counts: Record<string, bigint> = {};
  for (const tableName of tableNames) {
    const result = await db.adminExec.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM public.${tableName}
        WHERE accounting_entity_id = $1`,
      [aeId]
    );
    counts[tableName] = BigInt(result.rows[0]?.count ?? "0");
  }
  return counts;
}

function assertZeroReconciliations(rows: readonly { variance_minor: string }[]) {
  for (const row of rows) {
    assert.match(row.variance_minor, /^0(?:\.0+)?$/);
  }
}

describe("M42 PostgreSQL / REST vertical contract", () => {
  it("applies 0032 fail-closed, covers BOM lifecycle/RBAC/freeze/tenant isolation/M56 and proves zero side effects", async () => {
    const previousBackupEncryptionKey = process.env["MIZAN_BACKUP_ENC_KEY"];
    const db = await createIsolatedDb("e4_m42", "full-cycle", {
      ensureRolesOnPglite: true,
      maxPoolSize: 10,
    });
    try {
      const applied = await runForwardOnlyMigrations(
        db.adminExec,
        DEFAULT_MIGRATIONS_DIR
      );
      assert.equal(applied.length, 42);
      assert.equal(applied.filter((entry) => entry.newlyApplied).length, 42);
      const replay = await runForwardOnlyMigrations(
        db.adminExec,
        DEFAULT_MIGRATIONS_DIR
      );
      assert.equal(replay.length, 42);
      assert.ok(replay.every((entry) => !entry.newlyApplied));

      const migration0032 = readFileSync(
        resolve(DEFAULT_MIGRATIONS_DIR, "0032_e4_m42_bom_hardening.sql"),
        "utf8"
      );
      assert.match(migration0032, /M42_LEGACY_BOM_HEADER_INTEGRITY_INVALID/);
      assert.match(migration0032, /M42_LEGACY_BOM_LINE_INTEGRITY_INVALID/);
      assert.match(migration0032, /M42_REGISTRY_PRECONDITION_FAILED/);
      assert.match(migration0032, /SET search_path = pg_catalog, pg_temp/g);

      const world = await seedM42World(db);
      const app = createMizanBackendApp({
        tokenVerifier: world.tokenVerifier,
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
      });
      const ownerToken = world.tokenByRole.owner;

      // Establish one production-linked BOM before the zero-side-effect baseline.
      const productionBomResult = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/boms",
        token: ownerToken,
        payload: {
          bom_code: "BOM-M42-IN-PRODUCTION",
          finished_item_id: world.itemA,
          output_qty_scaled: "1000",
          unit_scale: 3,
          lines: [
            {
              component_item_id: world.itemB,
              line_no: 1,
              required_qty_scaled: "1000",
              unit_scale: 3,
            },
          ],
        },
      });
      assert.equal(productionBomResult.status, 201);
      const productionBom = bomFrom(productionBomResult);
      const productionBomId = String(productionBom["id"]);
      await db.adminExec.query(
        `INSERT INTO public.production_orders (
           id, accounting_entity_id, order_number, bom_header_id,
           warehouse_id, planned_qty_scaled, completed_qty_scaled,
           unit_scale, status, created_by_user_id
         ) VALUES ($1, $2, 'M42-PO-001', $3, $4, 1000, 0, 3, 'planned', $5)`,
        [
          randomUUID(),
          world.aeA,
          productionBomId,
          world.warehouseA,
          world.ownerId,
        ]
      );
      const beforeEffects = await readProtectedEffectCounts(db, world.aeA);

      // Create a BOM with multiple component lines and read the persisted lifecycle.
      const createPayload = {
        bom_code: "BOM-M42-A-V1",
        finished_item_id: world.itemA,
        output_qty_scaled: "1000",
        unit_scale: 3,
        lines: [
          {
            component_item_id: world.itemB,
            line_no: 1,
            required_qty_scaled: "600",
            unit_scale: 3,
          },
          {
            component_item_id: world.itemC,
            line_no: 2,
            required_qty_scaled: "400",
            unit_scale: 3,
          },
        ],
      };
      const createResult = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/boms",
        token: ownerToken,
        payload: createPayload,
      });
      assert.equal(createResult.status, 201);
      const firstBom = bomFrom(createResult);
      const firstBomId = String(firstBom["id"]);
      assert.equal(firstBom["version_number"], 1);
      assert.equal((firstBom["lines"] as unknown[]).length, 2);

      const getResult = await app.request(
        `/api/v1/entities/${world.aeA}/boms/${firstBomId}`,
        { headers: { Authorization: `Bearer ${ownerToken}` } }
      );
      assert.equal(getResult.status, 200);
      const getBody = (await getResult.json()) as {
        data: { bom: { lines: readonly { required_qty_scaled: string }[] } };
      };
      assert.deepEqual(
        getBody.data.bom.lines.map((line) => line.required_qty_scaled),
        ["600", "400"]
      );

      // Entity B cannot observe Entity A's BOM through the REST list endpoint.
      const tenantBList = await app.request(
        `/api/v1/entities/${world.aeB}/boms`,
        {
          headers: {
            Authorization: `Bearer ${world.tokenByRole.owner_b}`,
          },
        }
      );
      assert.equal(tenantBList.status, 200);
      const tenantBBody = (await tenantBList.json()) as {
        data: { items: readonly Record<string, unknown>[] };
      };
      assert.equal(tenantBBody.data.items.length, 0);

      // A superseding revision is a new immutable business version.
      const secondVersionResult = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/boms",
        token: ownerToken,
        payload: {
          ...createPayload,
          bom_code: "BOM-M42-A-V2",
          output_qty_scaled: "1200",
          supersedes_bom_header_id: firstBomId,
        },
      });
      assert.equal(secondVersionResult.status, 201);
      const secondVersion = bomFrom(secondVersionResult);
      assert.equal(secondVersion["version_number"], 2);
      assert.equal(secondVersion["supersedes_bom_header_id"], firstBomId);

      const patchResult = await sendSignedCommand({
        app,
        method: "PATCH",
        aeId: world.aeA,
        subPath: `/boms/${String(secondVersion["id"])}`,
        token: ownerToken,
        payload: {
          bom_code: "BOM-M42-A-V2-REV",
          output_qty_scaled: "1300",
          expected_updated_at_utc: String(secondVersion["updated_at_utc"]),
        },
      });
      assert.equal(patchResult.status, 200);
      assert.equal(bomFrom(patchResult)["output_qty_scaled"], "1300");

      // Self-reference and A -> B -> A cycle are rejected by the PG transaction.
      const selfReference = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/boms",
        token: ownerToken,
        payload: {
          ...createPayload,
          bom_code: "BOM-M42-SELF",
          lines: [
            {
              component_item_id: world.itemA,
              line_no: 1,
              required_qty_scaled: "1",
              unit_scale: 0,
            },
          ],
        },
      });
      assert.equal(selfReference.status, 422);

      const cycle = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/boms",
        token: ownerToken,
        payload: {
          bom_code: "BOM-M42-CYCLE",
          finished_item_id: world.itemB,
          output_qty_scaled: "1",
          unit_scale: 0,
          lines: [
            {
              component_item_id: world.itemA,
              line_no: 1,
              required_qty_scaled: "1",
              unit_scale: 0,
            },
          ],
        },
      });
      assert.equal(cycle.status, 422);

      const duplicateComponent = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/boms",
        token: ownerToken,
        payload: {
          ...createPayload,
          bom_code: "BOM-M42-DUP-COMP",
          lines: [
            createPayload.lines[0],
            { ...createPayload.lines[0], line_no: 2 },
          ],
        },
      });
      assert.equal(duplicateComponent.status, 422);

      const duplicateLineNo = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/boms",
        token: ownerToken,
        payload: {
          ...createPayload,
          bom_code: "BOM-M42-DUP-LINE",
          lines: [
            createPayload.lines[0],
            { ...createPayload.lines[1], line_no: 1 },
          ],
        },
      });
      assert.equal(duplicateLineNo.status, 422);

      // The HTTP role matrix is read for all five roles and write-only for owner/admin.
      for (const role of ALL_ROLE_CODES) {
        const token = world.tokenByRole[role];
        const listResult = await app.request(
          `/api/v1/entities/${world.aeA}/boms`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        assert.equal(listResult.status, 200, `bom.read role ${role}`);

        const createAttempt = await sendSignedCommand({
          app,
          method: "POST",
          aeId: world.aeA,
          subPath: "/boms",
          token,
          payload: {
            ...createPayload,
            bom_code: `BOM-RBAC-CREATE-${role.toUpperCase()}`,
          },
        });
        assert.equal(
          createAttempt.status,
          role === "owner" || role === "admin" ? 201 : 403,
          `bom.create role ${role}`
        );
      }

      for (const role of ["accountant", "operator", "viewer"] as const) {
        const lookup = await app.request(
          `/api/v1/entities/${world.aeA}/boms/lookup-options`,
          { headers: { Authorization: `Bearer ${world.tokenByRole[role]}` } }
        );
        assert.equal(lookup.status, 403, `lookup-options role ${role}`);
      }
      for (const role of ["owner", "admin"] as const) {
        const lookup = await app.request(
          `/api/v1/entities/${world.aeA}/boms/lookup-options`,
          { headers: { Authorization: `Bearer ${world.tokenByRole[role]}` } }
        );
        assert.equal(lookup.status, 200);
        const body = (await lookup.json()) as {
          data: {
            items: readonly Record<string, unknown>[];
            boms: readonly Record<string, unknown>[];
          };
        };
        for (const item of body.data.items) {
          assert.deepEqual(
            Object.keys(item).sort(),
            ["id", "name", "sku", "uom_id"].sort()
          );
        }
        for (const bom of body.data.boms) {
          assert.deepEqual(
            Object.keys(bom).sort(),
            ["id", "bom_code", "version_number", "finished_item_id"].sort()
          );
        }
        const serialized = JSON.stringify(body.data).toLowerCase();
        assert.equal(serialized.includes("unit_cost"), false);
        assert.equal(serialized.includes("unit_price"), false);
        assert.equal(serialized.includes("cost_minor"), false);
        assert.equal(serialized.includes("price_minor"), false);
      }

      // RBAC update/deactivate is exercised for every role on isolated BOM records.
      for (const role of ALL_ROLE_CODES) {
        const fixture = await sendSignedCommand({
          app,
          method: "POST",
          aeId: world.aeA,
          subPath: "/boms",
          token: ownerToken,
          payload: {
            ...createPayload,
            bom_code: `BOM-RBAC-UPDATE-${role.toUpperCase()}`,
          },
        });
        assert.equal(fixture.status, 201);
        const fixtureBom = bomFrom(fixture);
        const updateAttempt = await sendSignedCommand({
          app,
          method: "PATCH",
          aeId: world.aeA,
          subPath: `/boms/${String(fixtureBom["id"])}`,
          token: world.tokenByRole[role],
          payload: {
            bom_code: `BOM-RBAC-UPDATED-${role.toUpperCase()}`,
            expected_updated_at_utc: String(fixtureBom["updated_at_utc"]),
          },
        });
        assert.equal(
          updateAttempt.status,
          role === "owner" || role === "admin" ? 200 : 403,
          `bom.update role ${role}`
        );
      }

      for (const role of ALL_ROLE_CODES) {
        const fixture = await sendSignedCommand({
          app,
          method: "POST",
          aeId: world.aeA,
          subPath: "/boms",
          token: ownerToken,
          payload: {
            ...createPayload,
            bom_code: `BOM-RBAC-DEACTIVATE-${role.toUpperCase()}`,
          },
        });
        assert.equal(fixture.status, 201);
        const fixtureBom = bomFrom(fixture);
        const deactivateAttempt = await sendSignedCommand({
          app,
          method: "POST",
          aeId: world.aeA,
          subPath: `/boms/${String(fixtureBom["id"])}/deactivate`,
          token: world.tokenByRole[role],
          payload: {
            deactivation_reason: "Role matrix deactivation test.",
            expected_updated_at_utc: String(fixtureBom["updated_at_utc"]),
          },
        });
        assert.equal(
          deactivateAttempt.status,
          role === "owner" || role === "admin" ? 200 : 403,
          `bom.deactivate role ${role}`
        );
      }

      // Reuse of one idempotency key with a different body and bad request hash is 409.
      const idempotencyKey = "m42-idempotency-key-0001";
      const firstIdempotent = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/boms",
        token: ownerToken,
        idempotencyKey,
        payload: { ...createPayload, bom_code: "BOM-M42-IDEM-ONE" },
      });
      assert.equal(firstIdempotent.status, 201);
      const reusedKey = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/boms",
        token: ownerToken,
        idempotencyKey,
        payload: {
          ...createPayload,
          bom_code: "BOM-M42-IDEM-TWO",
          output_qty_scaled: "999",
        },
      });
      assert.equal(reusedKey.status, 409);

      const badHash = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/boms",
        token: ownerToken,
        requestHashOverride: "0".repeat(64),
        payload: { ...createPayload, bom_code: "BOM-M42-BAD-HASH" },
      });
      assert.equal(badHash.status, 409);

      // Composite tenant FKs reject references into the other accounting entity.
      await assert.rejects(
        () =>
          db.adminExec.query(
            `INSERT INTO public.bom_headers (
               id, accounting_entity_id, bom_code, finished_item_id,
               output_qty_scaled, unit_scale, is_active, version_number,
               created_by_user_id, updated_by_user_id
             ) VALUES ($1, $2, 'BOM-CROSS-AE', $3, 1, 0, true, 1, $4, $4)`,
            [randomUUID(), world.aeA, world.itemTenantB, world.ownerId]
          ),
        (error: unknown) => pgErrorCode(error) === "23503"
      );
      await assert.rejects(
        () =>
          db.adminExec.query(
            `INSERT INTO public.bom_lines (
               accounting_entity_id, bom_header_id, component_item_id,
               line_no, required_qty_scaled, unit_scale
             ) VALUES ($1, $2, $3, 501, 1, 0)`,
            [world.aeA, firstBomId, world.itemTenantB]
          ),
        (error: unknown) => pgErrorCode(error) === "23503"
      );

      // The pre-seeded production-linked BOM must remain frozen at REST and SQL layers.
      const prodPatch = await sendSignedCommand({
        app,
        method: "PATCH",
        aeId: world.aeA,
        subPath: `/boms/${productionBomId}`,
        token: ownerToken,
        payload: {
          bom_code: "BOM-M42-IN-PRODUCTION-EDIT",
          expected_updated_at_utc: String(productionBom["updated_at_utc"]),
        },
      });
      assert.equal(prodPatch.status, 409);

      const prodDeactivate = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/boms/${productionBomId}/deactivate`,
        token: ownerToken,
        payload: {
          deactivation_reason: "Referenced by a production order.",
          expected_updated_at_utc: String(productionBom["updated_at_utc"]),
        },
      });
      assert.equal(prodDeactivate.status, 409);

      await assert.rejects(
        () =>
          db.adminExec.query(
            "UPDATE public.bom_headers SET notes = 'tamper' WHERE id = $1",
            [productionBomId]
          ),
        /BOM_HEADER_IMMUTABLE/
      );
      await assert.rejects(
        () =>
          db.adminExec.query(
            "DELETE FROM public.bom_headers WHERE id = $1",
            [productionBomId]
          ),
        /BOM_HEADER_DELETE_FORBIDDEN/
      );
      await assert.rejects(
        () =>
          db.adminExec.query(
            "UPDATE public.bom_lines SET required_qty_scaled = 9 WHERE accounting_entity_id = $1 AND bom_header_id = $2",
            [world.aeA, productionBomId]
          ),
        /BOM_LINES_IMMUTABLE/
      );
      await assert.rejects(
        () =>
          db.adminExec.query(
            "DELETE FROM public.bom_lines WHERE accounting_entity_id = $1 AND bom_header_id = $2",
            [world.aeA, productionBomId]
          ),
        /BOM_LINES_IMMUTABLE/
      );

      // Deactivation itself succeeds for an unused BOM; afterward the row and lines freeze.
      const inactiveResult = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/boms",
        token: ownerToken,
        payload: {
          ...createPayload,
          bom_code: "BOM-M42-INACTIVE-FROZEN",
        },
      });
      assert.equal(inactiveResult.status, 201);
      const inactiveBom = bomFrom(inactiveResult);
      const inactiveBomId = String(inactiveBom["id"]);
      const deactivateInactive = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/boms/${inactiveBomId}/deactivate`,
        token: ownerToken,
        payload: {
          deactivation_reason: "Superseded by an approved later revision.",
          expected_updated_at_utc: String(inactiveBom["updated_at_utc"]),
        },
      });
      assert.equal(deactivateInactive.status, 200);
      assert.equal(bomFrom(deactivateInactive)["is_active"], false);

      await assert.rejects(
        () =>
          db.adminExec.query(
            "UPDATE public.bom_headers SET notes = 'tamper' WHERE id = $1",
            [inactiveBomId]
          ),
        /BOM_HEADER_IMMUTABLE/
      );
      await assert.rejects(
        () =>
          db.adminExec.query(
            "DELETE FROM public.bom_headers WHERE id = $1",
            [inactiveBomId]
          ),
        /BOM_HEADER_DELETE_FORBIDDEN/
      );
      await assert.rejects(
        () =>
          db.adminExec.query(
            "UPDATE public.bom_lines SET required_qty_scaled = 9 WHERE accounting_entity_id = $1 AND bom_header_id = $2",
            [world.aeA, inactiveBomId]
          ),
        /BOM_LINES_IMMUTABLE/
      );
      await assert.rejects(
        () =>
          db.adminExec.query(
            "DELETE FROM public.bom_lines WHERE accounting_entity_id = $1 AND bom_header_id = $2",
            [world.aeA, inactiveBomId]
          ),
        /BOM_LINES_IMMUTABLE/
      );

      const triggerSettings = await db.adminExec.query<{
        proname: string;
        proconfig: string[] | null;
      }>(
        `SELECT procedure.proname, procedure.proconfig
           FROM pg_catalog.pg_proc AS procedure
           JOIN pg_catalog.pg_namespace AS namespace
             ON namespace.oid = procedure.pronamespace
          WHERE namespace.nspname = 'public'
            AND procedure.proname IN (
              'fn_guard_bom_header_immutability',
              'fn_guard_bom_line_immutability'
            )
          ORDER BY procedure.proname`
      );
      assert.equal(triggerSettings.rows.length, 2);
      for (const trigger of triggerSettings.rows) {
        assert.ok(
          trigger.proconfig?.includes("search_path=pg_catalog, pg_temp"),
          `${trigger.proname} must pin pg_catalog, pg_temp`
        );
      }

      // M56 derives its table list from pg_catalog: both BOM tables must be included.
      process.env["MIZAN_BACKUP_ENC_KEY"] = "m42-isolated-test-encryption-key";
      const backupResult = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/backup-jobs",
        token: ownerToken,
        payload: { notes: "M42 dynamic snapshot verification" },
      });
      assert.equal(backupResult.status, 201);
      const backupId = String(backupResult.json["resource_id"]);
      const backupRow = await db.adminExec.query<{
        iv_b64: string;
        auth_tag_b64: string;
        ciphertext_b64: string;
      }>(
        `SELECT iv_b64, auth_tag_b64, ciphertext_b64
           FROM public.backup_jobs
          WHERE accounting_entity_id = $1
            AND id = $2`,
        [world.aeA, backupId]
      );
      assert.equal(backupRow.rows.length, 1);
      const snapshot = decryptM56BackupRow(world.aeA, backupRow.rows[0]!);
      const snapshotTables = snapshot["tables"] as Record<string, unknown[]>;
      assert.ok(Array.isArray(snapshotTables["bom_headers"]));
      assert.ok(Array.isArray(snapshotTables["bom_lines"]));
      assert.ok(
        snapshotTables["bom_headers"].some(
          (header) =>
            (header as Record<string, unknown>)["id"] === firstBomId
        )
      );

      const afterEffects = await readProtectedEffectCounts(db, world.aeA);
      for (const key of Object.keys(beforeEffects)) {
        assert.equal(
          afterEffects[key] - beforeEffects[key],
          0n,
          `M42 must not change ${key}`
        );
      }

      const reconciliations = await withTenantAppTransaction(
        db.runner,
        world.aeA,
        async (tx) => {
          const views = [
            "v_reconciliation_ar",
            "v_reconciliation_ap",
            "v_reconciliation_inventory",
            "v_reconciliation_cash",
            "v_reconciliation_fixed_assets",
          ] as const;
          const results: {
            readonly view: string;
            readonly rows: readonly {
              readonly variance_minor: string;
              readonly reconciled: boolean;
            }[];
          }[] = [];
          for (const view of views) {
            const result = await tx.query<{
              variance_minor: string;
              reconciled: boolean;
            }>(
              `SELECT variance_minor::text, reconciled
                 FROM public.${view}
                WHERE accounting_entity_id = $1`,
              [world.aeA]
            );
            results.push({ view, rows: result.rows });
          }
          return results;
        }
      );
      for (const reconciliation of reconciliations) {
        assert.equal(
          reconciliation.rows.length,
          1,
          `${reconciliation.view} must return exactly one AE-scoped row`
        );
        assertZeroReconciliations(reconciliation.rows);
        assert.equal(
          reconciliation.rows[0]?.reconciled,
          true,
          `${reconciliation.view} must be reconciled`
        );
      }

      // PR-A: idempotency recovery (a BOM carries no cost fields).
      await assertRecoveryContract({
        db, verifier: world.tokenVerifier, tokens: Object.values(world.tokenByRole), aeId: world.aeA,
        kind: "bom", table: "bom_headers", actorRole: "owner", record: "bom", costFields: [],
      });
      await assertRecoveryClassification(db, world.aeA, ["bom"]);
    } finally {
      if (typeof previousBackupEncryptionKey === "string") {
        process.env["MIZAN_BACKUP_ENC_KEY"] = previousBackupEncryptionKey;
      } else {
        delete process.env["MIZAN_BACKUP_ENC_KEY"];
      }
      await db.close();
    }
  });

  it("fails closed when Migration 0032 preconditions are not satisfied", async () => {
    const db = await createIsolatedDb("e4_m42", "fail-closed-0032", {
      ensureRolesOnPglite: true,
      maxPoolSize: 10,
    });
    try {
      const execSql = db.adminExec.exec;
      if (!execSql) throw new Error("SqlExecutor.exec is required");
      const priorMigrations = listMigrationFiles(DEFAULT_MIGRATIONS_DIR).filter(
        (filename) => filename !== "0032_e4_m42_bom_hardening.sql" && filename < "0034"
      );
      assert.equal(priorMigrations.length, 32);
      for (const filename of priorMigrations) {
        await execSql(
          readFileSync(resolve(DEFAULT_MIGRATIONS_DIR, filename), "utf8")
        );
      }

      await db.adminExec.query(
        "DELETE FROM public.universal_modules_registry WHERE module_code = 'M42'"
      );
      const migration0032 = readFileSync(
        resolve(DEFAULT_MIGRATIONS_DIR, "0032_e4_m42_bom_hardening.sql"),
        "utf8"
      );
      await assert.rejects(
        () => execSql(migration0032),
        /M42_REGISTRY_PRECONDITION_FAILED/
      );
    } finally {
      await db.close();
    }
  });

  it("serializes PATCH versus deactivate with two independent PostgreSQL clients (one 200, one 409)", async (t) => {
    if (!canRunTwoConnectionPgTests()) {
      t.skip("NOT_VERIFIED — a real two-connection PostgreSQL endpoint is unavailable");
      return;
    }

    const db = await createIsolatedDb("e4_m42", "two-client-race", {
      ensureRolesOnPglite: true,
      maxPoolSize: 10,
    });
    try {
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      const world = await seedM42World(db);
      const app = createMizanBackendApp({
        tokenVerifier: world.tokenVerifier,
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
      });

      const createResult = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/boms",
        token: world.tokenByRole.owner,
        payload: {
          bom_code: "BOM-M42-RACE",
          finished_item_id: world.itemA,
          output_qty_scaled: "1000",
          unit_scale: 3,
          lines: [
            {
              component_item_id: world.itemB,
              line_no: 1,
              required_qty_scaled: "1000",
              unit_scale: 3,
            },
          ],
        },
      });
      assert.equal(createResult.status, 201);
      const raceBom = bomFrom(createResult);
      const raceBomId = String(raceBom["id"]);
      const versionToken = String(raceBom["updated_at_utc"]);

      const [patchResult, deactivateResult] = await Promise.all([
        sendSignedCommand({
          app,
          method: "PATCH",
          aeId: world.aeA,
          subPath: `/boms/${raceBomId}`,
          token: world.tokenByRole.owner,
          payload: {
            bom_code: "BOM-M42-RACE-PATCH",
            expected_updated_at_utc: versionToken,
          },
        }),
        sendSignedCommand({
          app,
          method: "POST",
          aeId: world.aeA,
          subPath: `/boms/${raceBomId}/deactivate`,
          token: world.tokenByRole.admin,
          payload: {
            deactivation_reason: "Concurrent deactivation request.",
            expected_updated_at_utc: versionToken,
          },
        }),
      ]);

      assert.deepEqual(
        [patchResult.status, deactivateResult.status].sort(),
        [200, 409]
      );
    } finally {
      await db.close();
    }
  });
});


describe("M43 Production & Manufacturing Orders — PostgreSQL / REST vertical contract", () => {
  it("proves lifecycle, exact FIFO layers, zero-cost behavior, atomic failures, RBAC, idempotency, RLS and reconciliation", async () => {
    const db = await createIsolatedDb("e4_m43", "production-orders-vertical", { ensureRolesOnPglite: true, maxPoolSize: 10 });
    try {
      const applied = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(applied.length, 42);
      const world = await seedM42World(db);
      const m43Scale3Uom = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.units_of_measure (id, accounting_entity_id, code, name, unit_scale)
         VALUES ($1, $2, $3, 'M43 Scale 3 Unit', 3)`,
        [m43Scale3Uom, world.aeA, `M43-UOM-${randomUUID().slice(0, 6)}`]
      );
      await db.adminExec.query(
        `UPDATE public.items SET uom_id = $1
          WHERE accounting_entity_id = $2 AND id = ANY($3::uuid[])`,
        [m43Scale3Uom, world.aeA, [world.itemA, world.itemB, world.itemC]]
      );
      const app = createMizanBackendApp({
        tokenVerifier: world.tokenVerifier,
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
      });
      const owner = world.tokenByRole.owner;
      const admin = world.tokenByRole.admin;
      const accountant = world.tokenByRole.accountant;
      const operator = world.tokenByRole.operator;
      const viewer = world.tokenByRole.viewer;

      const forceRls = await db.adminExec.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM pg_class
          WHERE relnamespace='public'::regnamespace AND relkind='r' AND relforcerowsecurity=true`
      );
      assert.equal(forceRls.rows[0]?.count, 152);
      const grants = await db.adminExec.query<Record<string, boolean>>(
        `SELECT
          has_table_privilege('mizan_app','public.production_orders','SELECT') AS read_ok,
          has_table_privilege('mizan_app','public.production_orders','INSERT') AS insert_ok,
          has_table_privilege('mizan_app','public.production_orders','UPDATE') AS update_ok,
          has_table_privilege('mizan_app','public.production_orders','DELETE') AS delete_ok,
          has_table_privilege('mizan_app','public.stock_movements','SELECT') AS movements_select_ok,
          has_table_privilege('mizan_app','public.stock_movements','INSERT') AS movements_insert_ok,
          has_table_privilege('mizan_app','public.inventory_fifo_layers','SELECT') AS fifo_select_ok,
          has_table_privilege('mizan_app','public.inventory_fifo_layers','INSERT') AS fifo_insert_ok,
          has_table_privilege('mizan_app','public.inventory_fifo_layers','UPDATE') AS fifo_update_ok,
          has_table_privilege('mizan_app','public.warehouse_stock','SELECT') AS stock_select_ok,
          has_table_privilege('mizan_app','public.warehouse_stock','INSERT') AS stock_insert_ok,
          has_table_privilege('mizan_app','public.warehouse_stock','UPDATE') AS stock_update_ok,
          has_table_privilege('mizan_app','public.journal_entries','SELECT') AS journal_select_ok,
          has_table_privilege('mizan_app','public.journal_entries','INSERT') AS journal_insert_ok,
          has_table_privilege('mizan_app','public.postings','SELECT') AS postings_select_ok,
          has_table_privilege('mizan_app','public.postings','INSERT') AS postings_insert_ok,
          has_table_privilege('mizan_app','public.fiscal_periods','SELECT') AS period_select_ok,
          has_table_privilege('mizan_app','public.items','SELECT') AS items_select_ok,
          has_table_privilege('mizan_app','public.units_of_measure','SELECT') AS uom_select_ok,
          has_table_privilege('mizan_app','public.bom_headers','SELECT') AS bom_headers_select_ok,
          has_table_privilege('mizan_app','public.bom_lines','SELECT') AS bom_lines_select_ok,
          has_table_privilege('mizan_app','public.warehouses','SELECT') AS warehouses_select_ok,
          has_table_privilege('mizan_app','public.posting_maps','SELECT') AS posting_maps_select_ok,
          has_table_privilege('mizan_app','public.ledger_accounts','SELECT') AS ledger_accounts_select_ok,
          has_table_privilege('mizan_app','public.document_state_events','INSERT') AS state_event_insert_ok,
          has_function_privilege('mizan_app','public.fn_append_audit_log(uuid,uuid,uuid,text,text,text,text,uuid,text,text,text)','EXECUTE') AS audit_execute_ok`
      );
      assert.deepEqual(grants.rows[0], {
        read_ok:true,insert_ok:true,update_ok:true,delete_ok:false,
        movements_select_ok:true,movements_insert_ok:true,
        fifo_select_ok:true,fifo_insert_ok:true,fifo_update_ok:true,
        stock_select_ok:true,stock_insert_ok:true,stock_update_ok:true,
        journal_select_ok:true,journal_insert_ok:true,postings_select_ok:true,postings_insert_ok:true,
        period_select_ok:true,items_select_ok:true,uom_select_ok:true,bom_headers_select_ok:true,bom_lines_select_ok:true,warehouses_select_ok:true,posting_maps_select_ok:true,ledger_accounts_select_ok:true,state_event_insert_ok:true,audit_execute_ok:true,
      });

      const inventoryMap = await db.adminExec.query<{ account_id: string }>(
        `SELECT account_id FROM public.posting_maps WHERE accounting_entity_id=$1 AND mapping_key='inventory_control'`,
        [world.aeA]
      );
      const offsetAccount = await db.adminExec.query<{ id: string }>(
        `SELECT id FROM public.ledger_accounts WHERE accounting_entity_id=$1 AND code='M42-A-3'`,
        [world.aeA]
      );
      const neutralControl = await db.adminExec.query<{ id: string }>(
        `SELECT id FROM public.ledger_accounts WHERE accounting_entity_id=$1 AND code='M42-A-5'`,
        [world.aeA]
      );
      assert.ok(inventoryMap.rows[0]?.account_id && offsetAccount.rows[0]?.id && neutralControl.rows[0]?.id);
      await db.adminExec.query(
        `UPDATE public.posting_maps SET account_id=$2
          WHERE accounting_entity_id=$1 AND mapping_key IN ('ar_control','cash_control','bank_control','fixed_asset_control','accumulated_depreciation')`,
        [world.aeA, neutralControl.rows[0]!.id]
      );

      const periodId = randomUUID();
      const today = new Date().toISOString().slice(0, 10);
      await db.adminExec.query(
        `INSERT INTO public.fiscal_periods (id,accounting_entity_id,code,name,start_date,end_date,status)
         VALUES ($1,$2,$3,'M43 test open period',$4,'2030-12-31','open')`,
        [periodId, world.aeA, `M43-${randomUUID().slice(0, 8)}`, today]
      );
      const site = await db.adminExec.query<{ id: string }>(
        `SELECT id FROM public.sites WHERE accounting_entity_id=$1 ORDER BY code LIMIT 1`,
        [world.aeA]
      );
      assert.ok(site.rows[0]?.id);

      const seedOpeningJournal = async (minor: bigint, suffix: string): Promise<string | null> => {
        if (minor === 0n) return null;
        const journalId = randomUUID();
        const docNo = `M43-OPEN-${suffix}`;
        return withTenantAppTransaction(db.runner,world.aeA,async(tx)=>{
          const allocated=await tx.query<{seq:string}>(
            `SELECT public.fn_allocate_document_sequence($1::uuid,'GLOBAL'::text,'JE_ENTRY_NUM'::text)::text AS seq`,
            [world.aeA]
          );
          await tx.query(
            `INSERT INTO public.journal_entries (
               id,accounting_entity_id,site_id,document_number,entry_number,fiscal_period_id,
               entry_date,description,idempotency_key,request_hash,entity_name_snapshot,
               created_by_user_id,created_by_name,created_by_role,updated_by_user_id,updated_by_name
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,'M43 opening inventory',$8,repeat('a',64),'M42 Entity A',
                       $9,'M42 Owner A','owner',$9,'M42 Owner A')`,
            [journalId,world.aeA,site.rows[0]!.id,docNo,allocated.rows[0]!.seq,periodId,today,`m43-open-${suffix}`,world.ownerId]
          );
          await tx.query(
            `INSERT INTO public.postings (
               accounting_entity_id,journal_entry_id,line_no,account_id,currency_code,
               amount_minor,exchange_rate,base_amount_minor,memo
             ) VALUES
               ($1,$2,1,$3,'SAR',$5::bigint,1.000000,$5::bigint,'M43 opening inventory'),
               ($1,$2,2,$4,'SAR',-$5::bigint,1.000000,-$5::bigint,'M43 opening offset')`,
            [world.aeA,journalId,inventoryMap.rows[0]!.account_id,offsetAccount.rows[0]!.id,minor.toString()]
          );
          return journalId;
        },world.ownerId);
      };

      const seedStock = async (
        itemId: string,
        specs: readonly { readonly qty: bigint; readonly unitCost: bigint; readonly totalCost: bigint; readonly scale: number }[],
        journalEntryId: string | null,
        suffix: string
      ): Promise<void> => {
        let totalQty = 0n;
        for (const [index,spec] of specs.entries()) {
          const movementId = randomUUID();
          const docNo = `M43-SEED-${suffix}-${index+1}`;
          const occurred = new Date(Date.parse(today+`T00:00:00.000Z`)+index*1000).toISOString();
          await db.adminExec.query(
            `INSERT INTO public.stock_movements (
               id,accounting_entity_id,document_number,item_id,warehouse_id,movement_type,
               quantity_scaled,unit_scale,unit_cost_minor,total_cost_minor,journal_entry_id,
               created_by_user_id,created_by_name,created_at_utc
             ) VALUES ($1,$2,$3,$4,$5,'receipt',$6::bigint,$7,$8::bigint,$9::bigint,$10,$11,'M42 Owner A',$12)`,
            [movementId,world.aeA,docNo,itemId,world.warehouseA,spec.qty.toString(),spec.scale,spec.unitCost.toString(),spec.totalCost.toString(),journalEntryId,world.ownerId,occurred]
          );
          await db.adminExec.query(
            `INSERT INTO public.inventory_fifo_layers (
               accounting_entity_id,item_id,warehouse_id,source_movement_id,received_at_utc,
               initial_qty_scaled,remaining_qty_scaled,unit_scale,unit_cost_minor
             ) VALUES ($1,$2,$3,$4,$5,$6::bigint,$6::bigint,$7,$8::bigint)`,
            [world.aeA,itemId,world.warehouseA,movementId,occurred,spec.qty.toString(),spec.scale,spec.unitCost.toString()]
          );
          totalQty += spec.qty;
        }
        await db.adminExec.query(
          `INSERT INTO public.warehouse_stock (accounting_entity_id,warehouse_id,item_id,on_hand_qty_scaled,reserved_qty_scaled)
           VALUES ($1,$2,$3,$4::bigint,0)
           ON CONFLICT (accounting_entity_id,warehouse_id,item_id)
           DO UPDATE SET on_hand_qty_scaled=public.warehouse_stock.on_hand_qty_scaled+EXCLUDED.on_hand_qty_scaled`,
          [world.aeA,world.warehouseA,itemId,totalQty.toString()]
        );
      };

      const createBom = async (params: { code: string; finished: string; component: string; output: string; required: string; scale: number; lineScale?: number }): Promise<string> => {
        const result = await sendSignedCommand({
          app,method:"POST",aeId:world.aeA,subPath:"/boms",token:owner,
          payload:{bom_code:params.code,finished_item_id:params.finished,output_qty_scaled:params.output,unit_scale:params.scale,
            lines:[{component_item_id:params.component,line_no:1,required_qty_scaled:params.required,unit_scale:params.lineScale??params.scale}]},
        });
        assert.equal(result.status,201,JSON.stringify(result.json));
        return String(bomFrom(result)["id"]);
      };
      type M43Result = Awaited<ReturnType<typeof sendSignedCommand>>;
      const createOrder = async (params: { number: string; bom: string; qty: string; scale: number; token?: string; key?: string }): Promise<M43Result> =>
        sendSignedCommand({
          app,method:"POST",aeId:world.aeA,subPath:"/production-orders",token:params.token??owner,...(params.key?{idempotencyKey:params.key}:{}),
          payload:{order_number:params.number,bom_header_id:params.bom,warehouse_id:world.warehouseA,planned_qty_scaled:params.qty,unit_scale:params.scale},
        });
      const orderFrom = (result: M43Result): Record<string,unknown> => {
        const data=result.json["data"] as {production_order?:Record<string,unknown>}|undefined;
        assert.ok(data?.production_order,JSON.stringify(result.json));
        return data.production_order;
      };
      const action = (token:string,id:string,verb:"release"|"complete"|"cancel",key:string,payload:unknown={}) =>
        sendSignedCommand({app,method:"POST",aeId:world.aeA,subPath:`/production-orders/${id}/${verb}`,token,idempotencyKey:key,payload});
      const readOrder = async (token:string,entityId:string,id:string) => {
        const response=await app.request(`/api/v1/entities/${entityId}/production-orders/${id}`,{headers:{Authorization:`Bearer ${token}`}});
        return {status:response.status,json:await response.json() as Record<string,unknown>};
      };

      // Integer 3 units with 100 minor units: exact 34 + 66 FIFO layer split.
      const opening100=await seedOpeningJournal(100n,"INTEGER");
      await seedStock(world.itemB,[{qty:1000n,unitCost:34n,totalCost:34n,scale:3},{qty:2000n,unitCost:33n,totalCost:66n,scale:3}],opening100,"INTEGER");
      const integerBom=await createBom({code:"M43-BOM-INTEGER",finished:world.itemA,component:world.itemB,output:"3000",required:"3000",scale:3});
      const first=await createOrder({number:"M43-PO-INTEGER",bom:integerBom,qty:"3000",scale:3,key:"m43-create-integer-001"});
      assert.equal(first.status,201,JSON.stringify(first.json));
      const orderId=String(orderFrom(first)["id"]);
      assert.equal((await createOrder({number:"M43-PO-INTEGER",bom:integerBom,qty:"3000",scale:3,key:"m43-create-integer-001"})).status,200);
      assert.equal((await createOrder({number:"M43-PO-CHANGED",bom:integerBom,qty:"3000",scale:3,key:"m43-create-integer-001"})).status,409);

      const rawBefore=await db.adminExec.query<{qty:string;reserved:string}>(`SELECT on_hand_qty_scaled::text AS qty,reserved_qty_scaled::text AS reserved FROM public.warehouse_stock WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=$3`,[world.aeA,world.warehouseA,world.itemB]);
      assert.equal((await action(operator,orderId,"release","m43-release-integer-001")).status,200);
      const rawAfter=await db.adminExec.query<{qty:string;reserved:string}>(`SELECT on_hand_qty_scaled::text AS qty,reserved_qty_scaled::text AS reserved FROM public.warehouse_stock WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=$3`,[world.aeA,world.warehouseA,world.itemB]);
      assert.equal(rawAfter.rows[0]?.qty,rawBefore.rows[0]?.qty,"release must not consume stock");
      assert.equal(rawAfter.rows[0]?.reserved,"0","release must not reserve stock");

      const completed=await action(operator,orderId,"complete","m43-complete-integer-001");
      assert.equal(completed.status,200,JSON.stringify(completed.json));
      const operatorResponse=orderFrom(completed);
      assert.equal(operatorResponse["status"],"completed");
      assert.equal(operatorResponse["total_material_cost_minor"],null);
      assert.equal(operatorResponse["currency_code"],null);
      assert.equal(operatorResponse["journal_entry_id"],null);
      assert.equal((await action(operator,orderId,"complete","m43-complete-integer-001")).status,200,"completion replay is idempotent");

      const ownerRead=await readOrder(owner,world.aeA,orderId);
      const ownerOrder=(ownerRead.json["data"] as {production_order:Record<string,unknown>}).production_order;
      assert.equal(ownerOrder["total_material_cost_minor"],"100");
      assert.equal(ownerOrder["currency_code"],"SAR");
      assert.ok(ownerOrder["journal_entry_id"]);
      for(const token of [admin,accountant]){
        const row=(await readOrder(token,world.aeA,orderId)).json["data"] as {production_order:Record<string,unknown>};
        assert.equal(row.production_order["total_material_cost_minor"],"100");
      }
      for(const token of [operator,viewer]){
        const row=(await readOrder(token,world.aeA,orderId)).json["data"] as {production_order:Record<string,unknown>};
        assert.equal(row.production_order["total_material_cost_minor"],null);
        assert.equal(row.production_order["currency_code"],null);
        assert.equal(row.production_order["journal_entry_id"],null);
      }
      const viewerList=await app.request(`/api/v1/entities/${world.aeA}/production-orders`,{headers:{Authorization:`Bearer ${viewer}`}});
      assert.equal(viewerList.status,200);
      const viewerData=await viewerList.json() as {data:{items:readonly Record<string,unknown>[]} };
      assert.equal(viewerData.data.items.find((row)=>row["id"]===orderId)?.["total_material_cost_minor"],null);
      assert.equal((await createOrder({number:"M43-VIEWER-DENIED",bom:integerBom,qty:"3000",scale:3,token:viewer})).status,403);
      assert.equal((await action(owner,orderId,"cancel","m43-cancel-completed-001",{cancel_reason:"cannot reverse"})).status,409);

      const finishedLayers=await db.adminExec.query<{count:number;total_cost:string}>(
        `SELECT count(*)::int AS count,sum(round(remaining_qty_scaled::numeric*unit_cost_minor::numeric/power(10::numeric,unit_scale)))::text AS total_cost
           FROM public.inventory_fifo_layers WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=$3 AND remaining_qty_scaled>0`,
        [world.aeA,world.warehouseA,world.itemA]
      );
      assert.equal(finishedLayers.rows[0]?.count,2);
      assert.equal(finishedLayers.rows[0]?.total_cost,"100");
      const journal=await db.adminExec.query<{net:string;lines:number}>(
        `SELECT sum(amount_minor)::text AS net,count(*)::int AS lines FROM public.postings WHERE accounting_entity_id=$1 AND journal_entry_id=$2`,
        [world.aeA,String(ownerOrder["journal_entry_id"])]
      );
      assert.equal(journal.rows[0]?.net,"0");
      assert.equal(journal.rows[0]?.lines,2);
      const events=await db.adminExec.query<{from_state:string;to_state:string}>(
        `SELECT from_state,to_state FROM public.document_state_events WHERE accounting_entity_id=$1 AND entity_table='production_orders' AND entity_id=$2 ORDER BY occurred_at_utc`,
        [world.aeA,orderId]
      );
      assert.deepEqual(events.rows.map((x)=>[x.from_state,x.to_state]),[["planned","released"],["released","completed"]]);
      await assert.rejects(()=>db.adminExec.query(`UPDATE public.production_orders SET order_number='M43-ILLEGAL' WHERE accounting_entity_id=$1 AND id=$2`,[world.aeA,orderId]));
      await assert.rejects(()=>db.adminExec.query(`DELETE FROM public.production_orders WHERE accounting_entity_id=$1 AND id=$2`,[world.aeA,orderId]));

      // Operator may create/update/release/complete but cannot cancel; owner/admin can cancel.
      const operatorDraft=await createOrder({number:"M43-OP-DRAFT",bom:integerBom,qty:"3000",scale:3,token:operator});
      assert.equal(operatorDraft.status,201);
      const operatorDraftId=String(orderFrom(operatorDraft)["id"]);
      const updated=await sendSignedCommand({app,method:"PATCH",aeId:world.aeA,subPath:`/production-orders/${operatorDraftId}`,token:operator,payload:{order_number:"M43-OP-UPDATED",planned_qty_scaled:"3"}});
      assert.equal(updated.status,200);
      assert.equal((await action(operator,operatorDraftId,"cancel","m43-op-cancel-001",{cancel_reason:"denied"})).status,403);
      assert.equal((await action(operator,operatorDraftId,"release","m43-op-release-001")).status,200);
      assert.equal((await action(admin,operatorDraftId,"cancel","m43-admin-cancel-001",{cancel_reason:"admin cancellation"})).status,200);
      const cancelled=(await readOrder(owner,world.aeA,operatorDraftId)).json["data"] as {production_order:Record<string,unknown>};
      assert.equal(cancelled.production_order["status"],"cancelled");
      await assert.rejects(()=>db.adminExec.query(`UPDATE public.production_orders SET order_number='M43-CLOSED-UPDATE' WHERE accounting_entity_id=$1 AND id=$2`,[world.aeA,operatorDraftId]));
      await assert.rejects(()=>db.adminExec.query(`DELETE FROM public.production_orders WHERE accounting_entity_id=$1 AND id=$2`,[world.aeA,operatorDraftId]));
      const plannedCancel=await createOrder({number:"M43-OWNER-PLANNED-CANCEL",bom:integerBom,qty:"3000",scale:3});
      const plannedCancelId=String(orderFrom(plannedCancel)["id"]);
      assert.equal((await action(owner,plannedCancelId,"cancel","m43-owner-cancel-001",{cancel_reason:"planned cancellation"})).status,200);

      // Exact component formula rejects a fractional tick instead of rounding.
      const inexactBom=await createBom({code:"M43-BOM-INEXACT",finished:world.itemA,component:world.itemC,output:"3000",required:"2000",scale:3});
      assert.equal((await createOrder({number:"M43-INEXACT",bom:inexactBom,qty:"1000",scale:3})).status,409);

      // Batch-tracked raw and finished items are rejected before inventory can be touched.
      const template=await db.adminExec.query<{uom_id:string;inventory_account_id:string;cogs_account_id:string;revenue_account_id:string}>(
        `SELECT uom_id,inventory_account_id,cogs_account_id,revenue_account_id FROM public.items WHERE accounting_entity_id=$1 AND id=$2`,
        [world.aeA,world.itemA]
      );
      const batchRaw=randomUUID(),batchFinished=randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.items (id,accounting_entity_id,sku,name,uom_id,valuation_method,inventory_account_id,cogs_account_id,revenue_account_id,is_active,track_batches,track_expiry)
         VALUES ($1,$3,$4,'M43 Batch Raw',$5,'wavg',$6,$7,$8,true,true,false),
                ($2,$3,$9,'M43 Batch Finished',$5,'wavg',$6,$7,$8,true,false,true)`,
        [batchRaw,batchFinished,world.aeA,`M43-BATCH-RAW-${randomUUID().slice(0,6)}`,template.rows[0]!.uom_id,template.rows[0]!.inventory_account_id,template.rows[0]!.cogs_account_id,template.rows[0]!.revenue_account_id,`M43-BATCH-FG-${randomUUID().slice(0,6)}`]
      );
      const batchRawBom=await createBom({code:"M43-BOM-BATCH-RAW",finished:world.itemA,component:batchRaw,output:"1000",required:"1000",scale:3});
      assert.equal((await createOrder({number:"M43-BATCH-RAW",bom:batchRawBom,qty:"1000",scale:3})).status,409);
      const batchFinishedBom=await createBom({code:"M43-BOM-BATCH-FG",finished:batchFinished,component:world.itemB,output:"1000",required:"1000",scale:3});
      assert.equal((await createOrder({number:"M43-BATCH-FG",bom:batchFinishedBom,qty:"1000",scale:3})).status,409);

      // Zero-cost material completes successfully without a zero-value journal entry.
      await seedStock(world.itemC,[{qty:2000n,unitCost:0n,totalCost:0n,scale:3}],null,"ZERO");
      const zeroBom=await createBom({code:"M43-BOM-ZERO",finished:world.itemA,component:world.itemC,output:"2000",required:"2000",scale:3});
      const zeroOrder=await createOrder({number:"M43-ZERO-COST",bom:zeroBom,qty:"2000",scale:3});
      const zeroId=String(orderFrom(zeroOrder)["id"]);
      assert.equal((await action(operator,zeroId,"release","m43-zero-release-001")).status,200);
      assert.equal((await action(operator,zeroId,"complete","m43-zero-complete-001")).status,200);
      const zeroRead=(await readOrder(owner,world.aeA,zeroId)).json["data"] as {production_order:Record<string,unknown>};
      assert.equal(zeroRead.production_order["total_material_cost_minor"],"0");
      assert.equal(zeroRead.production_order["journal_entry_id"],null);

      // Insufficient stock and FIFO scale mismatch fail with 409 and leave the order uncompleted.
      const shortBom=await createBom({code:"M43-BOM-SHORT",finished:world.itemA,component:world.itemC,output:"1000",required:"1000",scale:3});
      const shortOrder=await createOrder({number:"M43-SHORT-STOCK",bom:shortBom,qty:"1000",scale:3});
      const shortId=String(orderFrom(shortOrder)["id"]);
      assert.equal((await action(operator,shortId,"release","m43-short-release-001")).status,200);
      const shortBefore=await db.adminExec.query<{qty:string}>(
        `SELECT on_hand_qty_scaled::text AS qty FROM public.warehouse_stock WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=$3`,
        [world.aeA,world.warehouseA,world.itemC]
      );
      assert.equal((await action(operator,shortId,"complete","m43-short-complete-001")).status,409);
      const shortAfter=await db.adminExec.query<{qty:string}>(
        `SELECT on_hand_qty_scaled::text AS qty FROM public.warehouse_stock WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=$3`,
        [world.aeA,world.warehouseA,world.itemC]
      );
      assert.equal(shortAfter.rows[0]?.qty,shortBefore.rows[0]?.qty,"insufficient stock must roll back every inventory write");
      const shortRead=(await readOrder(owner,world.aeA,shortId)).json["data"] as {production_order:Record<string,unknown>};
      assert.equal(shortRead.production_order["status"],"released");
      await seedStock(world.itemC,[{qty:1000n,unitCost:0n,totalCost:0n,scale:2}],null,"SCALE-MISMATCH");
      const scaleOrder=await createOrder({number:"M43-SCALE-MISMATCH",bom:shortBom,qty:"1000",scale:3});
      const scaleId=String(orderFrom(scaleOrder)["id"]);
      assert.equal((await action(operator,scaleId,"release","m43-scale-release-001")).status,200);
      assert.equal((await action(operator,scaleId,"complete","m43-scale-complete-001")).status,409);
      const scaleAfter=await db.adminExec.query<{qty:string}>(
        `SELECT on_hand_qty_scaled::text AS qty FROM public.warehouse_stock WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=$3`,
        [world.aeA,world.warehouseA,world.itemC]
      );
      assert.equal(scaleAfter.rows[0]?.qty,"1000","unit_scale mismatch must not change warehouse stock");

      // Fractional 1.500 units and a non-divisible 100-minor material cost still split exactly.
      const fractionalUom=randomUUID(),fractionalFinished=randomUUID(),fractionalRaw=randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.units_of_measure (id,accounting_entity_id,code,name,unit_scale) VALUES ($1,$2,$3,'M43 Fractional Unit',3)`,
        [fractionalUom,world.aeA,`M43-UOM-${randomUUID().slice(0,6)}`]
      );
      await db.adminExec.query(
        `INSERT INTO public.items (id,accounting_entity_id,sku,name,uom_id,valuation_method,inventory_account_id,cogs_account_id,revenue_account_id,is_active)
         VALUES ($1,$3,$4,'M43 Fractional Finished',$5,'wavg',$6,$7,$8,true),
                ($2,$3,$9,'M43 Fractional Raw',$5,'wavg',$6,$7,$8,true)`,
        [fractionalFinished,fractionalRaw,world.aeA,`M43-FG-${randomUUID().slice(0,6)}`,fractionalUom,template.rows[0]!.inventory_account_id,template.rows[0]!.cogs_account_id,template.rows[0]!.revenue_account_id,`M43-RAW-${randomUUID().slice(0,6)}`]
      );
      const fractionalOpening=await seedOpeningJournal(100n,"FRACTIONAL");
      await seedStock(fractionalRaw,[{qty:500n,unitCost:34n,totalCost:17n,scale:3},{qty:1000n,unitCost:83n,totalCost:83n,scale:3}],fractionalOpening,"FRACTIONAL");
      const fractionalBom=await createBom({code:"M43-BOM-FRACTIONAL",finished:fractionalFinished,component:fractionalRaw,output:"1500",required:"1500",scale:3});
      const fractionalOrder=await createOrder({number:"M43-FRACTIONAL-1500",bom:fractionalBom,qty:"1500",scale:3});
      const fractionalId=String(orderFrom(fractionalOrder)["id"]);
      assert.equal((await action(operator,fractionalId,"release","m43-frac-release-001")).status,200);
      assert.equal((await action(operator,fractionalId,"complete","m43-frac-complete-001")).status,200);
      const fractionalRead=(await readOrder(owner,world.aeA,fractionalId)).json["data"] as {production_order:Record<string,unknown>};
      assert.equal(fractionalRead.production_order["total_material_cost_minor"],"100");
      assert.ok(fractionalRead.production_order["journal_entry_id"]);
      const fractionalLayers=await db.adminExec.query<{count:number;total_cost:string}>(
        `SELECT count(*)::int AS count,sum(round(remaining_qty_scaled::numeric*unit_cost_minor::numeric/power(10::numeric,unit_scale)))::text AS total_cost
           FROM public.inventory_fifo_layers WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=$3 AND remaining_qty_scaled>0`,
        [world.aeA,world.warehouseA,fractionalFinished]
      );
      assert.equal(fractionalLayers.rows[0]?.count,2);
      assert.equal(fractionalLayers.rows[0]?.total_cost,"100");
      const fractionalInexactBom=await createBom({code:"M43-BOM-FRACTIONAL-INEXACT",finished:fractionalFinished,component:fractionalRaw,output:"1500",required:"500",scale:3});
      assert.equal((await createOrder({number:"M43-FRACTIONAL-INEXACT",bom:fractionalInexactBom,qty:"1000",scale:3})).status,409);

      // A nonzero raw cost larger than two finished-unit precision ticks can represent must fail atomically.
      const splitUom=randomUUID(),splitRaw=randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.units_of_measure (id,accounting_entity_id,code,name,unit_scale) VALUES ($1,$2,$3,'M43 Whole Unit',0)`,
        [splitUom,world.aeA,`M43-UOM-${randomUUID().slice(0,6)}`]
      );
      await db.adminExec.query(
        `INSERT INTO public.items (id,accounting_entity_id,sku,name,uom_id,valuation_method,inventory_account_id,cogs_account_id,revenue_account_id,is_active)
         VALUES ($1,$2,$3,'M43 Split Raw', $4,'fifo',$5,$6,$7,true)`,
        [splitRaw,world.aeA,`M43-RAW-${randomUUID().slice(0,6)}`,splitUom,template.rows[0]!.inventory_account_id,template.rows[0]!.cogs_account_id,template.rows[0]!.revenue_account_id]
      );
      const splitCost=9223372036854775607n;
      const splitOpening=await seedOpeningJournal(splitCost,"SPLIT");
      await seedStock(splitRaw,[{qty:1n,unitCost:splitCost,totalCost:splitCost,scale:0}],splitOpening,"SPLIT-ROLLBACK");
      const splitBom=await createBom({code:"M43-BOM-SPLIT-ROLLBACK",finished:fractionalFinished,component:splitRaw,output:"2",required:"1",scale:3,lineScale:0});
      const splitOrder=await createOrder({number:"M43-SPLIT-ROLLBACK",bom:splitBom,qty:"2",scale:3});
      const splitId=String(orderFrom(splitOrder)["id"]);
      assert.equal((await action(operator,splitId,"release","m43-split-release-001")).status,200);
      assert.equal((await action(operator,splitId,"complete","m43-split-complete-001")).status,409);
      const splitStock=await db.adminExec.query<{qty:string}>(
        `SELECT on_hand_qty_scaled::text AS qty FROM public.warehouse_stock WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=$3`,
        [world.aeA,world.warehouseA,splitRaw]
      );
      assert.equal(splitStock.rows[0]?.qty,"1");
      const splitLayer=await db.adminExec.query<{qty:string;unit_cost:string}>(
        `SELECT remaining_qty_scaled::text AS qty,unit_cost_minor::text AS unit_cost FROM public.inventory_fifo_layers
          WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=$3 AND remaining_qty_scaled>0`,
        [world.aeA,world.warehouseA,splitRaw]
      );
      assert.equal(splitLayer.rows[0]?.qty,"1");
      assert.equal(splitLayer.rows[0]?.unit_cost,splitCost.toString());
      const splitIssue=await db.adminExec.query<{count:number}>(
        `SELECT count(*)::int AS count FROM public.stock_movements
          WHERE accounting_entity_id=$1 AND document_number='M43-SPLIT-ROLLBACK' AND movement_type='issue'`,
        [world.aeA]
      );
      assert.equal(splitIssue.rows[0]?.count,0,"impossible finished FIFO split must roll back issue movements");
      const splitRead=(await readOrder(owner,world.aeA,splitId)).json["data"] as {production_order:Record<string,unknown>};
      assert.equal(splitRead.production_order["status"],"released");
      assert.equal(splitRead.production_order["journal_entry_id"],null);

      // Reserved stock is unavailable to production even when on-hand alone covers the issue.
      const reservedRaw=randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.items (id,accounting_entity_id,sku,name,uom_id,valuation_method,inventory_account_id,cogs_account_id,revenue_account_id,is_active)
         VALUES ($1,$2,$3,'M43 Reserved Raw',$4,'fifo',$5,$6,$7,true)`,
        [reservedRaw,world.aeA,`M43-RESERVED-${randomUUID().slice(0,6)}`,template.rows[0]!.uom_id,template.rows[0]!.inventory_account_id,template.rows[0]!.cogs_account_id,template.rows[0]!.revenue_account_id]
      );
      await seedStock(reservedRaw,[{qty:3000n,unitCost:0n,totalCost:0n,scale:3}],null,"RESERVED");
      const reservedBom=await createBom({code:"M43-BOM-RESERVED",finished:world.itemA,component:reservedRaw,output:"3000",required:"3000",scale:3});
      const reservedOrder=await createOrder({number:"M43-RESERVED-STOCK",bom:reservedBom,qty:"3000",scale:3});
      const reservedId=String(orderFrom(reservedOrder)["id"]);
      assert.equal((await action(operator,reservedId,"release","m43-reserved-release-001")).status,200);
      await db.adminExec.query(
        `UPDATE public.warehouse_stock SET reserved_qty_scaled=1000
          WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=$3`,
        [world.aeA,world.warehouseA,reservedRaw]
      );
      const reservedStockBefore=await db.adminExec.query<{on_hand:string;reserved:string}>(
        `SELECT on_hand_qty_scaled::text AS on_hand,reserved_qty_scaled::text AS reserved FROM public.warehouse_stock
          WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=$3`,[world.aeA,world.warehouseA,reservedRaw]
      );
      assert.equal(reservedStockBefore.rows[0]?.on_hand,"3000");
      assert.equal(reservedStockBefore.rows[0]?.reserved,"1000");
      assert.ok(BigInt(reservedStockBefore.rows[0]!.on_hand)-BigInt(reservedStockBefore.rows[0]!.reserved)<3000n);
      const reservedFifoBefore=await db.adminExec.query<{id:string;remaining:string;unit_cost:string}>(
        `SELECT id::text,remaining_qty_scaled::text AS remaining,unit_cost_minor::text AS unit_cost FROM public.inventory_fifo_layers
          WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=$3 ORDER BY id`,[world.aeA,world.warehouseA,reservedRaw]
      );
      const reservedMovementsBefore=await db.adminExec.query<{id:string;type:string;quantity:string;cost:string}>(
        `SELECT id::text,movement_type AS type,quantity_scaled::text AS quantity,total_cost_minor::text AS cost FROM public.stock_movements
          WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=$3 ORDER BY id`,[world.aeA,world.warehouseA,reservedRaw]
      );
      const reservedJournalsBefore=await db.adminExec.query<{id:string;document_number:string;entry_number:string;description:string}>(
        `SELECT id::text,document_number,entry_number,description FROM public.journal_entries WHERE accounting_entity_id=$1 ORDER BY id`,[world.aeA]
      );
      const reservedPostingsBefore=await db.adminExec.query<{journal_entry_id:string;line_no:number;account_id:string;amount:string;base_amount:string;memo:string}>(
        `SELECT journal_entry_id::text,line_no,account_id::text,amount_minor::text AS amount,base_amount_minor::text AS base_amount,memo
           FROM public.postings WHERE accounting_entity_id=$1 ORDER BY journal_entry_id,line_no`,[world.aeA]
      );
      const reservedComplete=await action(operator,reservedId,"complete","m43-reserved-complete-001");
      assert.equal(reservedComplete.status,409,JSON.stringify(reservedComplete.json));
      const reservedStockAfter=await db.adminExec.query<{on_hand:string;reserved:string}>(
        `SELECT on_hand_qty_scaled::text AS on_hand,reserved_qty_scaled::text AS reserved FROM public.warehouse_stock
          WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=$3`,[world.aeA,world.warehouseA,reservedRaw]
      );
      const reservedFifoAfter=await db.adminExec.query<{id:string;remaining:string;unit_cost:string}>(
        `SELECT id::text,remaining_qty_scaled::text AS remaining,unit_cost_minor::text AS unit_cost FROM public.inventory_fifo_layers
          WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=$3 ORDER BY id`,[world.aeA,world.warehouseA,reservedRaw]
      );
      const reservedMovementsAfter=await db.adminExec.query<{id:string;type:string;quantity:string;cost:string}>(
        `SELECT id::text,movement_type AS type,quantity_scaled::text AS quantity,total_cost_minor::text AS cost FROM public.stock_movements
          WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=$3 ORDER BY id`,[world.aeA,world.warehouseA,reservedRaw]
      );
      const reservedJournalsAfter=await db.adminExec.query<{id:string;document_number:string;entry_number:string;description:string}>(
        `SELECT id::text,document_number,entry_number,description FROM public.journal_entries WHERE accounting_entity_id=$1 ORDER BY id`,[world.aeA]
      );
      const reservedPostingsAfter=await db.adminExec.query<{journal_entry_id:string;line_no:number;account_id:string;amount:string;base_amount:string;memo:string}>(
        `SELECT journal_entry_id::text,line_no,account_id::text,amount_minor::text AS amount,base_amount_minor::text AS base_amount,memo
           FROM public.postings WHERE accounting_entity_id=$1 ORDER BY journal_entry_id,line_no`,[world.aeA]
      );
      assert.deepEqual(reservedStockAfter.rows,reservedStockBefore.rows,"reserved-stock rejection must preserve warehouse_stock");
      assert.deepEqual(reservedFifoAfter.rows,reservedFifoBefore.rows,"reserved-stock rejection must preserve FIFO layers");
      assert.deepEqual(reservedMovementsAfter.rows,reservedMovementsBefore.rows,"reserved-stock rejection must preserve stock movements");
      assert.deepEqual(reservedJournalsAfter.rows,reservedJournalsBefore.rows,"reserved-stock rejection must not alter journal entries");
      assert.deepEqual(reservedPostingsAfter.rows,reservedPostingsBefore.rows,"reserved-stock rejection must not alter postings");
      const reservedRead=(await readOrder(owner,world.aeA,reservedId)).json["data"] as {production_order:Record<string,unknown>};
      assert.equal(reservedRead.production_order["status"],"released");

      // Disabled BOMs and items reject create/update/release; previously released orders remain completable.
      const seedM43Item=async(label:string,skuPrefix:string):Promise<string>=>{
        const id=randomUUID();
        await db.adminExec.query(
          `INSERT INTO public.items (id,accounting_entity_id,sku,name,uom_id,valuation_method,inventory_account_id,cogs_account_id,revenue_account_id,is_active)
           VALUES ($1,$2,$3,$4,$5,'wavg',$6,$7,$8,true)`,
          [id,world.aeA,`${skuPrefix}-${randomUUID().slice(0,6)}`,label,template.rows[0]!.uom_id,template.rows[0]!.inventory_account_id,template.rows[0]!.cogs_account_id,template.rows[0]!.revenue_account_id]
        );
        return id;
      };
      const exerciseInactiveSetup=async(params:{bom:string;component:string;suffix:string;deactivate:()=>Promise<void>})=>{
        await seedStock(params.component,[{qty:5000n,unitCost:0n,totalCost:0n,scale:3}],null,params.suffix);
        const planned=await createOrder({number:`M43-${params.suffix}-PLAN`,bom:params.bom,qty:"1000",scale:3});
        const plannedId=String(orderFrom(planned)["id"]);
        const released=await createOrder({number:`M43-${params.suffix}-RELEASED`,bom:params.bom,qty:"1000",scale:3});
        const releasedId=String(orderFrom(released)["id"]);
        assert.equal((await action(operator,releasedId,"release",`m43-${params.suffix.toLowerCase()}-release-001`)).status,200);
        await params.deactivate();
        assert.equal((await createOrder({number:`M43-${params.suffix}-CREATE`,bom:params.bom,qty:"1000",scale:3})).status,409);
        const update=await sendSignedCommand({app,method:"PATCH",aeId:world.aeA,subPath:`/production-orders/${plannedId}`,token:operator,payload:{planned_qty_scaled:"2000"}});
        assert.equal(update.status,409);
        assert.equal((await action(operator,plannedId,"release",`m43-${params.suffix.toLowerCase()}-plan-release-001`)).status,409);
        assert.equal((await action(operator,releasedId,"complete",`m43-${params.suffix.toLowerCase()}-complete-001`)).status,200);
      };
      const inactiveBomRaw=await seedM43Item("M43 Inactive BOM Raw","M43-INACTIVE-BOM-RAW");
      const inactiveBom=await createBom({code:"M43-BOM-DEACTIVATED",finished:world.itemA,component:inactiveBomRaw,output:"1000",required:"1000",scale:3});
      await exerciseInactiveSetup({
        bom:inactiveBom,component:inactiveBomRaw,suffix:"INACTIVE-BOM",
        deactivate:async()=>{
          await db.adminExec.query("ALTER TABLE public.bom_headers DISABLE TRIGGER trg_bom_headers_immutability");
          try {
            await db.adminExec.query(`UPDATE public.bom_headers SET is_active=false WHERE accounting_entity_id=$1 AND id=$2`,[world.aeA,inactiveBom]);
          } finally {
            await db.adminExec.query("ALTER TABLE public.bom_headers ENABLE TRIGGER trg_bom_headers_immutability");
          }
        },
      });
      const inactiveComponent=await seedM43Item("M43 Inactive Component","M43-INACTIVE-COMP");
      const inactiveComponentBom=await createBom({code:"M43-BOM-INACTIVE-COMP",finished:world.itemA,component:inactiveComponent,output:"1000",required:"1000",scale:3});
      await exerciseInactiveSetup({
        bom:inactiveComponentBom,component:inactiveComponent,suffix:"INACTIVE-COMP",
        deactivate:async()=>{await db.adminExec.query(`UPDATE public.items SET is_active=false WHERE accounting_entity_id=$1 AND id=$2`,[world.aeA,inactiveComponent]);},
      });
      const inactiveFinished=await seedM43Item("M43 Inactive Finished","M43-INACTIVE-FG");
      const inactiveFinishedRaw=await seedM43Item("M43 Inactive Finished Raw","M43-INACTIVE-FG-RAW");
      const inactiveFinishedBom=await createBom({code:"M43-BOM-INACTIVE-FG",finished:inactiveFinished,component:inactiveFinishedRaw,output:"1000",required:"1000",scale:3});
      await exerciseInactiveSetup({
        bom:inactiveFinishedBom,component:inactiveFinishedRaw,suffix:"INACTIVE-FG",
        deactivate:async()=>{await db.adminExec.query(`UPDATE public.items SET is_active=false WHERE accounting_entity_id=$1 AND id=$2`,[world.aeA,inactiveFinished]);},
      });

      const auditRows=await db.adminExec.query<{action:string;entity_id:string}>(
        `SELECT action,entity_id FROM public.audit_logs
          WHERE accounting_entity_id=$1 AND entity_table='production_orders'
            AND entity_id=ANY($2::uuid[])`,
        [world.aeA,[orderId,operatorDraftId,plannedCancelId]]
      );
      const auditActions=new Set(auditRows.rows.map((row)=>row.action));
      for(const expected of ["production_order.created","production_order.released","production_order.completed","production_order.updated","production_order.cancelled"]) {
        assert.ok(auditActions.has(expected),`missing M43 audit action ${expected}`);
      }

      const tenantBList=await app.request(`/api/v1/entities/${world.aeB}/production-orders`,{headers:{Authorization:`Bearer ${world.tokenByRole.owner_b}`}});
      assert.equal(tenantBList.status,200);
      const tenantBData=await tenantBList.json() as {data:{items:readonly unknown[]} };
      assert.equal(tenantBData.data.items.length,0);

      const reconciliations=await withTenantAppTransaction(db.runner,world.aeA,async(tx)=>{
        const views=["v_reconciliation_ar","v_reconciliation_ap","v_reconciliation_inventory","v_reconciliation_cash","v_reconciliation_fixed_assets"] as const;
        const results:{view:string;rows:readonly {variance_minor:string;reconciled:boolean}[]}[]=[];
        for(const view of views){
          const result=await tx.query<{variance_minor:string;reconciled:boolean}>(`SELECT variance_minor::text,reconciled FROM public.${view} WHERE accounting_entity_id=$1`,[world.aeA]);
          results.push({view,rows:result.rows});
        }
        return results;
      });
      for(const result of reconciliations){
        assert.equal(result.rows.length,1);
        assertZeroReconciliations(result.rows);
        assert.equal(result.rows[0]?.reconciled,true);
      }

      // PR-A: idempotency recovery.
      await assertRecoveryContract({
        db, verifier: world.tokenVerifier, tokens: Object.values(world.tokenByRole), aeId: world.aeA,
        kind: "production_order", table: "production_orders", actorRole: "operator", record: "production_order",
        costFields: ["total_material_cost_minor"], authorizedRole: "accountant", downgradeTo: "operator",
      });
      await assertRecoveryClassification(db, world.aeA, ["production_order"]);
    } finally {
      await db.close();
    }
  });
});
