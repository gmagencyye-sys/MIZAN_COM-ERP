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
      assert.equal(applied.length, 35);
      assert.equal(applied.filter((entry) => entry.newlyApplied).length, 35);
      const replay = await runForwardOnlyMigrations(
        db.adminExec,
        DEFAULT_MIGRATIONS_DIR
      );
      assert.equal(replay.length, 35);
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
