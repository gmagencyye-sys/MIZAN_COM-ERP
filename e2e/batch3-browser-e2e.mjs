import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createSign, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer as createNetServer } from "node:net";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * MIZAN ERP — Real Browser Batch 3 Final V1.0 End-to-End Acceptance Runner
 * (Treasury, Bank Recon, Expenses, Fixed Assets & Depreciation, FX Revaluation,
 *  Fiscal Period Close/Annual Close/Reopen/Lock & Core Financial Reports)
 *
 * Architecture exercised end-to-end:
 *   Real Headless Chromium (Playwright — Dual Maker accountant + Checker owner Sessions)
 *     -> Real Vite Production Preview Server (web-app/dist)
 *     -> Real Firebase Auth Emulator (2 distinct volatile In-Memory ID Tokens)
 *     -> Real Node.js HTTP Server (node:http + Hono + strict CORS + Canonical Hash v1)
 *     -> Live PostgreSQL Database (Migrations 0001..0041 + 152 FORCE RLS tenant tables)
 *     -> REST JSON Response -> Real Browser UI Assertions + Direct PostgreSQL Assertions
 *
 * Fails honestly with explicit "STATUS: BLOCKED" exit code 2 if Chromium/Playwright,
 * PostgreSQL (DATABASE_URL), Firebase Auth Emulator, or built bundles are unavailable.
 */

const REPO_ROOT = resolve(dirname(new URL(import.meta.url).pathname), "..");
const BACKEND_DIST = resolve(REPO_ROOT, "backend-core", "dist");
const WEB_APP_DIR = resolve(REPO_ROOT, "web-app");
const MIGRATIONS_DIR = resolve(REPO_ROOT, "backend-core", "src", "db", "migrations");
const EMULATOR_API_KEY = process.env["VITE_FIREBASE_API_KEY"]?.trim() || "demo-mizan-api-key";

function requireBuiltAndEnvOrBlock() {
  const missing = [];
  const dbUrl = process.env["DATABASE_URL"]?.trim();
  const authEmulatorHost = process.env["FIREBASE_AUTH_EMULATOR_HOST"]?.trim();

  if (!dbUrl) {
    missing.push("DATABASE_URL (live PostgreSQL connection string)");
  }
  if (!authEmulatorHost) {
    missing.push("FIREBASE_AUTH_EMULATOR_HOST (Firebase Auth Emulator endpoint, e.g. 127.0.0.1:9099)");
  }
  if (!existsSync(join(BACKEND_DIST, "http", "app.js"))) {
    missing.push("backend-core/dist build artifacts (run `npm --prefix backend-core run build`)");
  }
  if (!existsSync(join(WEB_APP_DIR, "dist", "index.html"))) {
    missing.push("web-app/dist production bundle (run `npm --prefix web-app run build`)");
  }
  if (!existsSync(join(WEB_APP_DIR, "node_modules", ".bin", "vite"))) {
    missing.push("web-app/node_modules/.bin/vite");
  }

  let playwrightMod = null;
  try {
    const e2eRequire = createRequire(import.meta.url);
    playwrightMod = e2eRequire("playwright");
  } catch {
    missing.push("playwright npm package in e2e/node_modules");
  }

  if (playwrightMod && !existsSync(playwrightMod.chromium.executablePath())) {
    missing.push(`Chromium browser binary (${playwrightMod.chromium.executablePath()})`);
  }

  if (missing.length > 0) {
    console.error("STATUS: BLOCKED — Real Browser Batch 3 E2E prerequisites are not available in this environment:");
    for (const item of missing) {
      console.error(`  - MISSING: ${item}`);
    }
    process.exit(2);
  }

  return {
    dbUrl,
    authEmulatorHost,
    chromium: playwrightMod.chromium,
  };
}

async function getFreePort() {
  return await new Promise((resolvePort, rejectPort) => {
    const srv = createNetServer();
    srv.unref();
    srv.on("error", rejectPort);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolvePort(port));
    });
  });
}

async function createEmulatorUserAndVerify({ authEmulatorHost, email, password, displayName }) {
  const cleanHost = authEmulatorHost.replace(/^https?:\/\//, "");
  const signUpRes = await fetch(
    `http://${cleanHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(EMULATOR_API_KEY)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password,
        displayName,
        returnSecureToken: true,
      }),
    }
  );
  if (!signUpRes.ok) {
    const text = await signUpRes.text();
    throw new Error(`Failed to provision Firebase Auth Emulator user (${signUpRes.status}): ${text}`);
  }
  const json = await signUpRes.json();
  if (!json.localId || !json.idToken) {
    throw new Error("Firebase Auth Emulator signUp response missing localId/idToken");
  }
  return {
    firebaseUid: String(json.localId),
    email: String(json.email || email),
    idToken: String(json.idToken),
  };
}

function createFirebaseEmulatorTokenVerifier(authEmulatorHost) {
  const cleanHost = authEmulatorHost.replace(/^https?:\/\//, "");
  return {
    async verifyBearerToken(token) {
      const lookupRes = await fetch(
        `http://${cleanHost}/identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(EMULATOR_API_KEY)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken: token }),
        }
      );
      if (!lookupRes.ok) {
        throw new Error(`EMULATOR_TOKEN_VERIFICATION_FAILED_${lookupRes.status}`);
      }
      const data = await lookupRes.json();
      const user = Array.isArray(data.users) ? data.users[0] : null;
      if (!user || user.disabled === true || !user.localId) {
        throw new Error("EMULATOR_USER_NOT_FOUND_OR_DISABLED");
      }
      const providers = Array.isArray(user.providerUserInfo) ? user.providerUserInfo : [];
      const providerId = providers[0]?.providerId || (user.email ? "password" : "anonymous");
      return {
        firebaseUid: String(user.localId),
        email: String(user.email || ""),
        signInProvider: String(providerId),
      };
    },
  };
}

async function waitForHttpOk(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until timeout
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url} after ${timeoutMs}ms`);
}

async function drainPoolAndWaitSockets(targetPool, liveClients, timeoutMs = 4000) {
  let removeListener;
  const allRemoved = new Promise((resolveRemoved) => {
    if (liveClients.size === 0) {
      resolveRemoved();
      return;
    }
    const onRemove = () => {
      if (liveClients.size === 0) resolveRemoved();
    };
    removeListener = onRemove;
    targetPool.on("remove", onRemove);
  });

  await targetPool.end();
  if (liveClients.size > 0) {
    await Promise.race([allRemoved, new Promise((r) => setTimeout(r, timeoutMs))]);
  }
  if (removeListener) targetPool.removeListener("remove", removeListener);
}

async function main() {
  const { dbUrl, authEmulatorHost, chromium } = requireBuiltAndEnvOrBlock();

  const backendRequire = createRequire(join(REPO_ROOT, "backend-core", "package.json"));
  const { Pool } = backendRequire("pg");

  const pgMigrator = await import(pathToFileURL(join(BACKEND_DIST, "db", "pg-migrator.js")).href);
  const pgRepo = await import(pathToFileURL(join(BACKEND_DIST, "db", "pg-repository.js")).href);
  const appMod = await import(pathToFileURL(join(BACKEND_DIST, "http", "app.js")).href);
  const nodeServerMod = await import(pathToFileURL(join(BACKEND_DIST, "http", "node-server.js")).href);
  const hashMod = await import(pathToFileURL(join(BACKEND_DIST, "contracts", "canonical-hash.js")).href);
  const mediaMod = await import(pathToFileURL(join(BACKEND_DIST, "security", "media-validator.js")).href);
  const aiMod = await import(pathToFileURL(join(BACKEND_DIST, "security", "server-ai-gateway.js")).href);

  const parsedDb = new URL(dbUrl);
  const tempDbName = `mizan_b3_e2e_${randomBytes(4).toString("hex")}`.toLowerCase();
  const maintUrl = new URL(dbUrl);
  maintUrl.pathname = "/postgres";

  let isClosing = false;
  const unexpectedPoolErrors = [];
  const liveMaintClients = new Set();
  const livePoolClients = new Set();

  const maintPool = new Pool({ connectionString: maintUrl.toString(), max: 2 });
  maintPool.on("connect", (c) => liveMaintClients.add(c));
  maintPool.on("remove", (c) => liveMaintClients.delete(c));
  maintPool.on("error", (err) => {
    if (!(isClosing && err?.code === "57P01")) unexpectedPoolErrors.push(err);
  });

  await maintPool.query(`
    DO $$
    BEGIN
      BEGIN CREATE ROLE mizan_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
      EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END;
      BEGIN CREATE ROLE mizan_internal NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
      EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END;
      BEGIN CREATE ROLE mizan_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
      EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END;
    END $$;
  `);
  await maintPool.query(`CREATE DATABASE ${tempDbName}`);

  parsedDb.pathname = `/${tempDbName}`;
  const pool = new Pool({ connectionString: parsedDb.toString(), max: 10 });
  pool.on("connect", (c) => livePoolClients.add(c));
  pool.on("remove", (c) => livePoolClients.delete(c));
  pool.on("error", (err) => {
    if (!(isClosing && err?.code === "57P01")) unexpectedPoolErrors.push(err);
  });

  const tempMediaDir = mkdtempSync(join(tmpdir(), "mizan-b3-e2e-media-"));
  let httpServer = null;
  let viteProc = null;
  let browser = null;

  try {
    const adminExec = {
      async query(text, params) {
        const res = await pool.query(text, params ? [...params] : undefined);
        return { rows: res.rows, rowCount: res.rowCount };
      },
      async exec(sql) {
        await pool.query(sql);
      },
    };
    const runner = pgRepo.createNodePgRunner(pool);

    const appliedMigrations = await pgMigrator.runForwardOnlyMigrations(adminExec, MIGRATIONS_DIR);
    {
      const { randomBytes } = await import("node:crypto");
      const key = randomBytes(32);
      process.env.MIZAN_DB_CONTEXT_KEY = key.toString("hex");
      process.env.MIZAN_DB_CONTEXT_KEY_ID = "e2e-" + randomBytes(6).toString("hex");
      await pool.query("INSERT INTO mizan_auth.signing_keys (kid,key,not_after) VALUES ($1,$2,now()+interval '1 hour')",
        [process.env.MIZAN_DB_CONTEXT_KEY_ID, key]);
    }

    // verification reads run as the entity's real active owner
    const w0bIdentity = await import(pathToFileURL(join(BACKEND_DIST, "security", "identity-context.js")).href);
    const asOwner = async (aeId, ...args) => {
      const owner = await pool.query(
        `SELECT p.firebase_uid FROM public.accounting_entity_memberships m
           JOIN public.principals p ON p.id = m.principal_id
          WHERE m.accounting_entity_id = $1 AND m.role_code = 'owner'
            AND m.status = 'active' AND p.status = 'active' LIMIT 1`, [aeId]);
      assert.ok(owner.rows[0], "no active owner for entity");
      return w0bIdentity.runWithIdentity(() => {
        w0bIdentity.setVerifiedIdentity({ firebaseUid: owner.rows[0].firebase_uid });
        return pgRepo.withTenantAppTransaction(runner, aeId, ...args);
      });
    };
    assert.equal(appliedMigrations.length, 45, "Expected all 45 forward-only migrations (0001..0045)");
    assert.equal(appliedMigrations[38]?.filename, "0039_e4_m44_m46_bookings_crm_hardening.sql");
    assert.equal(appliedMigrations[39]?.filename, "0040_e4_m47_m49_sites_attachments_hardening.sql");
    assert.equal(appliedMigrations[40]?.filename, "0041_e4_m50_approval_workflows_hardening.sql");
    assert.equal(appliedMigrations[41]?.filename, "0042_e4_m47_m49_durable_purge_and_site_locks.sql");
    assert.equal(appliedMigrations[35]?.filename, "0036_e4_m39_rental_maintenance_records.sql");
    assert.equal(appliedMigrations[36]?.filename, "0037_e4_m41_nullable_actual_cost.sql");
    assert.equal(appliedMigrations[20]?.filename, "0021_batch_b0_fefo_inventory_integrity.sql");
    assert.equal(appliedMigrations[21]?.filename, "0022_e1_universal_foundation.sql");
    assert.equal(appliedMigrations[22]?.filename, "0023_e1_registry_sync_and_e2_completion.sql");
    assert.equal(appliedMigrations[23]?.filename, "0024_e3_commercial_financial_integrity.sql");
    assert.equal(appliedMigrations[24]?.filename, "0025_m07_m14_m13_e3_final_closure.sql");
    assert.equal(appliedMigrations[25]?.filename, "0026_e4_m35_m36_cost_centers_and_budgets.sql");
    assert.equal(appliedMigrations[26]?.filename, "0027_e4_m37_m38_hr_employees_and_payroll.sql");
    assert.equal(appliedMigrations[27]?.filename, "0028_e4_m39_rental_leases_and_contracts.sql");
    assert.equal(appliedMigrations[29]?.filename, "0030_e4_m40_projects_and_time_tracking.sql");
    assert.equal(appliedMigrations[30]?.filename, "0031_e4_m41_work_orders_maintenance.sql");
    assert.equal(appliedMigrations[31]?.filename, "0032_e4_m42_bom_hardening.sql");

    // Provision FOUR distinct Firebase Auth Emulator users:
    //   Maker        = accountant (creates/submits Batch 3 docs, lacks approval.approve -> 403 RBAC proof)
    //   Admin Maker  = admin      (has approval.approve, creates M45 approval -> 409 SELF_APPROVAL_FORBIDDEN proof)
    //   Checker      = owner      (creates bank/cash accounts, approves/reviews/reopens/locks/annual-closes)
    //   Operator    = operator  (completes M41 field work without financial-cost access)
    const suffix = randomBytes(3).toString("hex");
    const makerEmail = `maker.b3.${suffix}@mizan.test`;
    const adminMakerEmail = `adminmaker.b3.${suffix}@mizan.test`;
    const checkerEmail = `checker.b3.${suffix}@mizan.test`;
    const operatorEmail = `operator.b3.${suffix}@mizan.test`;
    const e2ePassword = "MizanB3E2e#2026!";

    const makerAuth = await createEmulatorUserAndVerify({
      authEmulatorHost,
      email: makerEmail,
      password: e2ePassword,
      displayName: "Tariq Batch3 Maker",
    });
    const adminMakerAuth = await createEmulatorUserAndVerify({
      authEmulatorHost,
      email: adminMakerEmail,
      password: e2ePassword,
      displayName: "Nadia Batch3 Admin Maker",
    });
    const checkerAuth = await createEmulatorUserAndVerify({
      authEmulatorHost,
      email: checkerEmail,
      password: e2ePassword,
      displayName: "Salma Batch3 Checker",
    });
    const operatorAuth = await createEmulatorUserAndVerify({
      authEmulatorHost,
      email: operatorEmail,
      password: e2ePassword,
      displayName: "Yousef Batch3 Operator",
    });

    // Seed authoritative SAR + EUR entity with April (2026-04) & May (2026-05) open fiscal periods
    const wsId = randomUUID();
    const aeId = randomUUID();
    const legalId = randomUUID();
    const siteId = randomUUID();
    const aprilPeriodId = randomUUID();
    const mayPeriodId = randomUUID();
    const makerId = randomUUID();
    const adminMakerId = randomUUID();
    const checkerId = randomUUID();
    const operatorId = randomUUID();

    const cashGlId = randomUUID();
    const bankSarGlId = randomUUID();
    const bankEurGlId = randomUUID();
    const fxClearingId = randomUUID();
    const arAccId = randomUUID();
    const invAccId = randomUUID();
    const taxInputAccId = randomUUID();
    const faCostAccId = randomUUID();
    const faAccumAccId = randomUUID();
    const apAccId = randomUUID();
    const grniAccId = randomUUID();
    const expPayableId = randomUUID();
    const taxOutAccId = randomUUID();
    const openingEquityId = randomUUID();
    const retainedEarningsId = randomUUID();
    const revAccId = randomUUID();
    const intIncomeId = randomUUID();
    const fxGainId = randomUUID();
    const cogsAccId = randomUUID();
    const expAccId = randomUUID();
    const bankFeeExpId = randomUUID();
    const faDeprExpId = randomUUID();
    const faDispGlId = randomUUID();
    const fxLossId = randomUUID();
    const rentalReceivableId = randomUUID();
    const rentalRevenueId = randomUUID();
    const rentalDepositLiabilityId = randomUUID();

    const recTaxRateId = randomUUID();
    const nonRecTaxRateId = randomUUID();

    await adminExec.query(
      `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status) VALUES
         ($1, $2, 'b3_maker', 'Tariq Batch3 Maker', $3, 'active'),
         ($4, $5, 'b3_admin_maker', 'Nadia Batch3 Admin Maker', $6, 'active'),
         ($7, $8, 'b3_checker', 'Salma Batch3 Checker', $9, 'active')`,
      [
        makerId,
        makerAuth.firebaseUid,
        makerEmail,
        adminMakerId,
        adminMakerAuth.firebaseUid,
        adminMakerEmail,
        checkerId,
        checkerAuth.firebaseUid,
        checkerEmail,
      ]
    );
    await adminExec.query(
      `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
       VALUES ($1, $2, 'b3_operator', 'Yousef Batch3 Operator', $3, 'active')`,
      [operatorId, operatorAuth.firebaseUid, operatorEmail]
    );
    await adminExec.query(
      `INSERT INTO public.workspaces (
         id, workspace_type, display_name,
         created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
       ) VALUES ($1, 'organization', 'Mizan Batch 3 Browser E2E Workspace', $2, 'Salma Batch3 Checker', $2, 'Salma Batch3 Checker')`,
      [wsId, checkerId]
    );
    await adminExec.query(
      `INSERT INTO public.accounting_entities (
         id, workspace_id, entity_type, display_name, setup_state, base_currency_code, entity_timezone,
         created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
       ) VALUES ($1, $2, 'business', 'Al-Mizan Batch 3 Holding SA', 'configured', 'SAR', 'Asia/Riyadh', $3, 'Salma Batch3 Checker', $3, 'Salma Batch3 Checker')`,
      [aeId, wsId, checkerId]
    );
    await adminExec.query(
      `INSERT INTO public.legal_entities (id, workspace_id, legal_name, country_code)
       VALUES ($1, $2, 'Al-Mizan Holding LLC', 'SA')`,
      [legalId, wsId]
    );
    await adminExec.query(
      `INSERT INTO public.accounting_entity_legal_entity_links (accounting_entity_id, legal_entity_id)
       VALUES ($1, $2)`,
      [aeId, legalId]
    );
    await adminExec.query(
      `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, is_main, is_active)
       VALUES ($1, $2, 'RUH', 'Riyadh HQ', true, true)`,
      [siteId, aeId]
    );
    await adminExec.query(
      `INSERT INTO public.accounting_entity_memberships (accounting_entity_id, principal_id, role_code, status) VALUES
         ($1, $2, 'accountant', 'active'),
         ($1, $3, 'admin', 'active'),
         ($1, $4, 'owner', 'active')`,
      [aeId, makerId, adminMakerId, checkerId]
    );
    await adminExec.query(
      `INSERT INTO public.accounting_entity_memberships (accounting_entity_id, principal_id, role_code, status)
       VALUES ($1, $2, 'operator', 'active')`,
      [aeId, operatorId]
    );
    await adminExec.query(
      `INSERT INTO public.currencies (accounting_entity_id, code, name, symbol, minor_unit_scale, display_scale, is_base) VALUES
         ($1, 'SAR', 'Saudi Riyal', 'ر.س', 2, 2, true),
         ($1, 'EUR', 'Euro', '€', 2, 2, false)`,
      [aeId]
    );
    await adminExec.query(
      `INSERT INTO public.fiscal_periods (id, accounting_entity_id, code, name, start_date, end_date, status) VALUES
         ($1, $3, '2026-04', 'April 2026', '2026-04-01', '2026-04-30', 'open'),
         ($2, $3, '2026-05', 'May 2026', '2026-05-01', '2026-05-31', 'open')`,
      [aprilPeriodId, mayPeriodId, aeId]
    );

    const e3RunDate = new Date().toISOString().slice(0, 10);
    const e3RunMonth = e3RunDate.slice(0, 7);
    const e3RunPeriodId =
      e3RunMonth === "2026-04" ? aprilPeriodId :
      e3RunMonth === "2026-05" ? mayPeriodId : randomUUID();
    if (e3RunMonth !== "2026-04" && e3RunMonth !== "2026-05") {
      const [runYear, runMonth] = e3RunMonth.split("-").map(Number);
      const runMonthStart = e3RunMonth + "-01";
      const runMonthEnd = new Date(Date.UTC(runYear, runMonth, 0)).toISOString().slice(0, 10);
      await adminExec.query(
        `INSERT INTO public.fiscal_periods (id, accounting_entity_id, code, name, start_date, end_date, status)
         VALUES ($1, $2, $3, $3, $4::date, $5::date, 'open')`,
        [e3RunPeriodId, aeId, e3RunMonth, runMonthStart, runMonthEnd]
      );
    }
    // M41 runs after the fixed April/May close scenarios, so it must use a still-open period.
    const m41PeriodId =
      e3RunMonth === "2026-04" || e3RunMonth === "2026-05" ? randomUUID() : e3RunPeriodId;
    const m41PeriodStartDate =
      e3RunMonth === "2026-04" || e3RunMonth === "2026-05" ? "2026-06-01" : e3RunMonth + "-01";
    const m41WorkOrderDate =
      e3RunMonth === "2026-04" || e3RunMonth === "2026-05" ? "2026-06-20" : e3RunDate;
    if (e3RunMonth === "2026-04" || e3RunMonth === "2026-05") {
      await adminExec.query(
        `INSERT INTO public.fiscal_periods (id, accounting_entity_id, code, name, start_date, end_date, status)
         VALUES ($1, $2, '2026-06', 'June 2026 (M41 E2E)', '2026-06-01', '2026-06-30', 'open')`,
        [m41PeriodId, aeId]
      );
    }

    const coaRows = [
      [cashGlId, "1010", "Main Safe Cash SAR", "asset", "debit", "SAR"],
      [bankSarGlId, "1020", "Operating Bank SAR", "asset", "debit", "SAR"],
      [bankEurGlId, "1025", "Operating Bank EUR", "asset", "debit", "EUR"],
      [fxClearingId, "1090", "FX Clearing Transit", "asset", "debit", "SAR"],
      [arAccId, "1200", "Accounts Receivable", "asset", "debit", "SAR"],
      [invAccId, "1300", "Inventory Control", "asset", "debit", "SAR"],
      [taxInputAccId, "1410", "Recoverable Input VAT", "asset", "debit", "SAR"],
      [faCostAccId, "1510", "IT Equipment Cost", "asset", "debit", "SAR"],
      [faAccumAccId, "1590", "Accumulated Depreciation IT", "asset", "credit", "SAR"],
      [apAccId, "2010", "Accounts Payable", "liability", "credit", "SAR"],
      [grniAccId, "2020", "GRNI Control", "liability", "credit", "SAR"],
      [expPayableId, "2030", "Staff Expense Payable", "liability", "credit", "SAR"],
      [taxOutAccId, "2200", "Output VAT Payable", "liability", "credit", "SAR"],
      [openingEquityId, "3010", "Opening Capital", "equity", "credit", "SAR"],
      [retainedEarningsId, "3100", "Retained Earnings", "equity", "credit", "SAR"],
      [revAccId, "4010", "Service Revenue", "revenue", "credit", "SAR"],
      [intIncomeId, "4200", "Bank Interest Income", "revenue", "credit", "SAR"],
      [fxGainId, "4300", "FX Revaluation & Realized Gain", "revenue", "credit", "SAR"],
      [cogsAccId, "5010", "COGS", "expense", "debit", "SAR"],
      [expAccId, "6010", "Operating & Courier Expense", "expense", "debit", "SAR"],
      [bankFeeExpId, "6050", "Bank Charges", "expense", "debit", "SAR"],
      [faDeprExpId, "6100", "Depreciation Expense", "expense", "debit", "SAR"],
      [faDispGlId, "6150", "Asset Disposal Gain/Loss", "expense", "debit", "SAR"],
      [fxLossId, "6300", "FX Loss", "expense", "debit", "SAR"],
      [rentalReceivableId, "1230", "Dedicated Rental Receivables", "asset", "debit", "SAR"],
      [rentalDepositLiabilityId, "2300", "Refundable Rental Deposits", "liability", "credit", "SAR"],
      [rentalRevenueId, "4050", "Rental Revenue", "revenue", "credit", "SAR"],
    ];
    for (const [id, code, name, cls, side, curr] of coaRows) {
      await adminExec.query(
        `INSERT INTO public.ledger_accounts (id, accounting_entity_id, code, name, account_class, normal_side, currency_code, is_postable, is_fx_position)
         VALUES ($1, $2, $3, $4, $5, $6, $7, true, false)`,
        [id, aeId, code, name, cls, side, curr]
      );
    }

    const postingMaps = [
      ["ar_control", arAccId],
      ["ap_control", apAccId],
      ["inventory_control", invAccId],
      ["grni_control", grniAccId],
      ["cash_control", cashGlId],
      ["bank_control", bankSarGlId],
      ["sales_revenue", revAccId],
      ["cogs", cogsAccId],
      ["tax_output", taxOutAccId],
      ["tax_input", taxInputAccId],
      ["fx_clearing", fxClearingId],
      ["realized_fx_gain_loss", fxGainId],
      ["unrealized_fx_gain_loss", fxGainId],
      ["fx_gain_loss", fxLossId],
      ["expense_payable", expPayableId],
      ["bank_charges", bankFeeExpId],
      ["interest_income", intIncomeId],
      ["retained_earnings", retainedEarningsId],
      ["fixed_asset_control", faCostAccId],
      ["accumulated_depreciation", faAccumAccId],
      ["depreciation_expense", faDeprExpId],
      ["asset_disposal_gain_loss", faDispGlId],
    ];
    for (const [k, accId] of postingMaps) {
      await adminExec.query(
        `INSERT INTO public.posting_maps (accounting_entity_id, mapping_key, account_id, is_active, updated_by_user_id)
         VALUES ($1, $2, $3, true, $4)`,
        [aeId, k, accId, checkerId]
      );
    }

    await adminExec.query(
      `INSERT INTO public.tax_rates (id, accounting_entity_id, code, name, rate_bps, country_code, is_input_recoverable, is_active, created_by_user_id) VALUES
         ($1, $3, 'VAT15-REC', 'VAT 15% Recoverable', 1500, 'SA', true, true, $4),
         ($2, $3, 'VAT15-NONREC', 'VAT 15% Non-Recoverable', 1500, 'SA', false, true, $4)`,
      [recTaxRateId, nonRecTaxRateId, aeId, checkerId]
    );

    await adminExec.query(
      `INSERT INTO public.exchange_rates (
         id, accounting_entity_id, document_number, from_currency, to_currency, effective_date, rate, source, revision,
         created_by_user_id, created_by_name, created_by_role
       ) VALUES ($1, $2, 'FXR-SEED-000001', 'EUR', 'SAR', '2026-04-01', 4.000000, 'SAMA Seed Rate', 1, $3, 'Salma Batch3 Checker', 'owner')`,
      [randomUUID(), aeId, checkerId]
    );

    const apiPort = await getFreePort();
    const vitePort = await getFreePort();
    const viteOrigin = `http://127.0.0.1:${vitePort}`;
    const apiBaseUrl = `http://127.0.0.1:${apiPort}`;

    const diagnosticLogs = [];
    const app = appMod.createMizanBackendApp({
      tokenVerifier: createFirebaseEmulatorTokenVerifier(authEmulatorHost),
      membershipStore: pgRepo.createPgMembershipStore(runner),
      persistence: pgRepo.createPgPersistencePort(runner),
      mediaStorage: mediaMod.createLocalFilesystemPrivateMediaStorage(tempMediaDir),
      aiGateway: aiMod.createServerAiGateway({ enabled: false }),
      allowedOrigins: [viteOrigin],
      strictProductionMode: true,
      onInternalErrorDiagnostic: (entry) => {
        diagnosticLogs.push(entry);
      },
    });

    httpServer = nodeServerMod.createMizanNodeHttpServer({
      app,
      maxBodyBytes: 1_048_576,
    });
    await new Promise((resolveListen, rejectListen) => {
      httpServer.once("error", rejectListen);
      httpServer.listen(apiPort, "127.0.0.1", resolveListen);
    });

    const viteBin = join(WEB_APP_DIR, "node_modules", ".bin", "vite");
    viteProc = spawn(viteBin, ["preview", "--host", "127.0.0.1", "--port", String(vitePort), "--strictPort"], {
      cwd: WEB_APP_DIR,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env },
    });
    let viteStderr = "";
    viteProc.stderr.on("data", (d) => {
      viteStderr += d.toString();
    });
    await waitForHttpOk(viteOrigin, 15000).catch((err) => {
      throw new Error(`${err.message}\nVite stderr: ${viteStderr}`);
    });

    browser = await chromium.launch({ headless: true });

    const sanitizeDiagnosticText = (raw) =>
      String(raw ?? "")
        .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
        .replace(/([?&](?:key|api_?key|token|access_token|id_token|password)=)[^&\s"'`]+/gi, "$1[REDACTED]")
        .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[REDACTED_EMAIL]")
        .slice(0, 400);

    const sanitizeDiagnosticUrl = (rawUrl) => {
      try {
        const u = new URL(String(rawUrl));
        return `${u.origin}${u.pathname}`;
      } catch {
        return "[UNPARSEABLE_URL]";
      }
    };

    const pageErrors = [];
    const consoleErrors = [];
    const failedRequests = [];
    const unexpectedServerErrors = [];

    const attachDiagnostics = (targetPage) => {
      targetPage.on("pageerror", (err) => {
        const msg = sanitizeDiagnosticText(err.message);
        const stackLines = String(err.stack ?? "")
          .split(/\r?\n/)
          .map((line) => sanitizeDiagnosticText(line.trim()))
          .filter((line) => line.length > 0 && !/^(cookie|authorization|x-api-key):/i.test(line))
          .slice(0, 8);
        pageErrors.push(msg);
        console.error(
          "SAFE_BATCH3_PAGEERROR:",
          JSON.stringify({ error: msg, stack: stackLines })
        );
      });
      targetPage.on("console", (msg) => {
        if (msg.type() === "error") {
          const text = sanitizeDiagnosticText(msg.text());
          consoleErrors.push(text);
          if (!/40[39]\b/.test(text)) {
            console.error("SAFE_BATCH3_CONSOLE_ERROR:", JSON.stringify({ text }));
          }
        }
      });
      targetPage.on("requestfailed", (req) => {
        const entry = {
          method: req.method(),
          url: sanitizeDiagnosticUrl(req.url()),
          error: sanitizeDiagnosticText(req.failure()?.errorText ?? "REQUEST_FAILED"),
        };
        failedRequests.push(entry);
        console.error("SAFE_BATCH3_REQUEST_FAILED:", JSON.stringify(entry));
      });
      targetPage.on("response", (res) => {
        if (res.status() >= 500) {
          const msg = `${res.status()} ${sanitizeDiagnosticUrl(res.url())}`;
          unexpectedServerErrors.push(msg);
          console.error("SAFE_BATCH3_HTTP_5XX:", JSON.stringify({ response: msg }));
        }
      });
    };

    const makerContext = await browser.newContext({ viewport: { width: 1440, height: 960 } });
    const checkerContext = await browser.newContext({ viewport: { width: 1440, height: 960 } });
    const operatorContext = await browser.newContext({ viewport: { width: 1440, height: 960 } });
    const makerPage = await makerContext.newPage();
    const checkerPage = await checkerContext.newPage();
    const operatorPage = await operatorContext.newPage();
    attachDiagnostics(makerPage);
    attachDiagnostics(checkerPage);
    attachDiagnostics(operatorPage);

    const emitSafeDiag = async (targetPage, stage, err) => {
      let domState = null;
      try {
        const rawFeedback = await targetPage.evaluate(() => document.querySelector('[data-testid="batch3-feedback"]')?.textContent ?? null);
        domState = {
          hasAuthEmailInput: Boolean(await targetPage.evaluate(() => document.querySelector('[data-testid="auth-email-input"]'))),
          hasAuthSignedIn: Boolean(await targetPage.evaluate(() => document.querySelector('[data-testid="auth-signed-in"]'))),
          feedbackText: rawFeedback ? sanitizeDiagnosticText(rawFeedback) : null,
        };
      } catch {
        domState = null;
      }
      console.error(
        "SAFE_BATCH3_DIAGNOSTICS:",
        JSON.stringify({
          event: "mizan.e2e.batch3_diagnostic",
          stage,
          error: sanitizeDiagnosticText(err?.message ?? err),
          dom: domState,
          pageErrors: pageErrors.slice(-10),
          consoleErrors: consoleErrors.slice(-10),
          failedRequests: failedRequests.slice(-10),
        })
      );
    };

    const signedApiRequest = async (idToken, method, subPath, payload, options = {}) => {
      const { expectedVersion } = options;
      const fullPath = `/api/v1/entities/${aeId}${subPath}`;
      const headers = {
        Authorization: `Bearer ${idToken}`,
      };
      let body;
      if (method !== "GET") {
        const { requestHash } = hashMod.computeCanonicalRequestHash({
          method,
          path: fullPath,
          accountingEntityId: aeId,
          ...(expectedVersion !== undefined ? { expectedVersion } : {}),
          payload,
        });
        headers["Content-Type"] = "application/json";
        headers["Idempotency-Key"] = `b3-e2e-${randomUUID()}`;
        headers["X-Request-Hash"] = requestHash;
        const envelope = {
          command_id: randomUUID(),
          execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
          schema_version: 1,
          ...(expectedVersion !== undefined ? { expected_version: expectedVersion } : {}),
          payload,
        };
        body = JSON.stringify(envelope);
      }
      const res = await fetch(`${apiBaseUrl}${fullPath}`, { method, headers, body });
      const json = await res.json().catch(() => ({}));
      return { status: res.status, json };
    };

    const pageLabels = new WeakMap([
      [makerPage, "maker"],
      [checkerPage, "checker"],
    ]);
    const configuredApiOriginByPage = new WeakMap();

    const waitBatch3Mutation = async (targetPage, urlFragment, expectedStatus, actionFn, options = {}) => {
      const { expectRefresh = expectedStatus < 400, extraGetFragment = null } = options;
      const entityApiPrefix = `/api/v1/entities/${aeId}/`;
      const pendingEntityApi = new Set();
      const mutationNetworkTrace = [];
      const cleanups = [];
      const recordTrace = (kind, pageLabel, req, extra = {}) => {
        if (mutationNetworkTrace.length >= 120) return;
        mutationNetworkTrace.push({
          kind,
          page: pageLabel,
          method: req.method(),
          url: sanitizeDiagnosticUrl(req.url()),
          ...extra,
        });
      };

      const allPages = browser.contexts().flatMap((ctx) => ctx.pages());
      for (const p of allPages) {
        const label = pageLabels.get(p) ?? "other";
        const onReq = (req) => {
          const url = req.url();
          if (url.includes("/api/v1/")) {
            recordTrace("request", label, req);
            if (p === targetPage && url.includes(entityApiPrefix)) {
              pendingEntityApi.add(req);
            }
          }
        };
        const onRes = (res) => {
          const req = res.request();
          if (req.url().includes("/api/v1/")) {
            recordTrace("response", label, req, { status: res.status() });
          }
        };
        const onReqDone = (req) => {
          if (p === targetPage) {
            pendingEntityApi.delete(req);
          }
        };
        const onReqFail = (req) => {
          if (p === targetPage) {
            pendingEntityApi.delete(req);
          }
          if (req.url().includes("/api/v1/")) {
            recordTrace("requestfailed", label, req, {
              error: sanitizeDiagnosticText(req.failure()?.errorText ?? "REQUEST_FAILED"),
            });
          }
        };
        p.on("request", onReq);
        p.on("response", onRes);
        p.on("requestfinished", onReqDone);
        p.on("requestfailed", onReqFail);
        cleanups.push(() => {
          p.off("request", onReq);
          p.off("response", onRes);
          p.off("requestfinished", onReqDone);
          p.off("requestfailed", onReqFail);
        });
      }

      const mutationWaiter = targetPage.waitForResponse(
        (r) =>
          r.url().includes("/api/v1/") &&
          r.url().includes(urlFragment) &&
          r.request().method() !== "GET" &&
          r.request().method() !== "OPTIONS"
      );
      const waiters = [mutationWaiter];
      let approvalsWaiter = null;
      if (expectRefresh) {
        waiters.push(
          targetPage.waitForResponse(
            (r) => r.url().includes(`/api/v1/entities/${aeId}/fiscal-periods`) && r.request().method() === "GET" && r.status() === 200
          )
        );
        // App.tsx handleSyncFromBackend dispatches /approvals as the final parallel GET in Promise.all
        // (accept any HTTP status in case accountant Maker receives 403).
        approvalsWaiter = targetPage.waitForResponse(
          (r) => r.url().includes(`/api/v1/entities/${aeId}/approvals`) && r.request().method() === "GET"
        );
        waiters.push(approvalsWaiter);
      }
      if (extraGetFragment) {
        waiters.push(
          targetPage.waitForResponse(
            (r) => r.url().includes(extraGetFragment) && r.request().method() === "GET" && r.status() === 200
          )
        );
      }

      try {
        const [res] = await Promise.all([...waiters, actionFn()]);
        if (res.status() !== expectedStatus) {
          let rawBody = "";
          let parsedBody = null;
          try {
            rawBody = await res.text();
            parsedBody = JSON.parse(rawBody);
          } catch {
            parsedBody = null;
          }
          const errObj = parsedBody && typeof parsedBody === "object" ? parsedBody.error : null;
          console.error(
            "SAFE_BATCH3_API_MISMATCH:",
            JSON.stringify({
              method: res.request().method(),
              url: sanitizeDiagnosticUrl(res.url()),
              expected_status: expectedStatus,
              actual_status: res.status(),
              error_code: errObj?.code ?? null,
              error_message: sanitizeDiagnosticText(errObj?.message ?? rawBody),
              conflict_reason: errObj?.conflict_reason ?? errObj?.details?.conflict_reason ?? null,
              field_errors: errObj?.field_errors ?? errObj?.details?.field_errors ?? null,
            })
          );
          assert.equal(res.status(), expectedStatus, `Expected HTTP ${expectedStatus} on ${urlFragment}, got ${res.status()}`);
        }
        await targetPage.waitForSelector('[data-testid="batch3-feedback"]');
        if (expectRefresh) {
          // Wait until every /api/v1/entities/${aeId}/ request from handleSyncFromBackend settles
          // so React finishes setBusy(false) and form-reset state updates before the next test step fills inputs.
          if (pendingEntityApi.size > 0 && !targetPage.isClosed()) {
            await new Promise((resolveDrain) => {
              const checkDrain = () => {
                if (pendingEntityApi.size === 0 || targetPage.isClosed()) {
                  targetPage.off("requestfinished", checkDrain);
                  targetPage.off("requestfailed", checkDrain);
                  clearTimeout(guardTimer);
                  resolveDrain();
                }
              };
              const guardTimer = setTimeout(() => {
                targetPage.off("requestfinished", checkDrain);
                targetPage.off("requestfailed", checkDrain);
                resolveDrain();
              }, 10000);
              targetPage.on("requestfinished", checkDrain);
              targetPage.on("requestfailed", checkDrain);
              checkDrain();
            });
          }
          await targetPage.evaluate(
            () => new Promise((resolveRaf) => requestAnimationFrame(() => requestAnimationFrame(resolveRaf)))
          );
        }
        return res;
      } catch (err) {
        const expectedOrigin = sanitizeDiagnosticUrl(apiBaseUrl);
        const configuredOrigin = configuredApiOriginByPage.get(targetPage) ?? null;
        const matchedAnyMutation = mutationNetworkTrace.filter(
          (e) => e.url.includes(urlFragment) && e.method !== "GET" && e.method !== "OPTIONS"
        );
        console.error(
          "SAFE_BATCH3_NETWORK_TRACE:",
          JSON.stringify({
            targetPage: pageLabels.get(targetPage) ?? "other",
            expectedOrigin,
            configuredApiOrigin: configuredOrigin,
            expectedUrlFragment: urlFragment,
            expectedStatus,
            matchedMutationEvents: matchedAnyMutation,
            pendingEntityApiCount: pendingEntityApi.size,
            recentEvents: mutationNetworkTrace.slice(-40),
          })
        );
        await emitSafeDiag(targetPage, `mutation:${urlFragment}`, err);
        throw err;
      } finally {
        for (const cleanup of cleanups) {
          cleanup();
        }
      }
    };

    const clickNavTestId = async (targetPage, testId) => {
      const selector = `[data-testid="${testId}"]`;
      if ((await targetPage.locator(selector).count()) === 0) {
        const collapsedGroups = targetPage.locator('nav button[aria-expanded="false"]');
        const count = await collapsedGroups.count();
        for (let i = 0; i < count; i += 1) {
          await collapsedGroups.first().click();
          if ((await targetPage.locator(selector).count()) > 0) break;
        }
      }
      await targetPage.waitForSelector(selector);
      await targetPage.click(selector);
    };

    const openDeveloperDiagnostics = async (targetPage) => {
      await clickNavTestId(targetPage, "nav-settings");
      await targetPage.waitForSelector('[data-testid="settings-tab-diagnostics"]');
      await targetPage.click('[data-testid="settings-tab-diagnostics"]');
      await targetPage.waitForSelector('[data-testid="config-api-url"]');
    };

    const signInAndSync = async (targetPage, email, options = {}) => {
      const expectedFiscalPeriodStatus = options.fiscalPeriodStatus ?? 200;
      try {
        await targetPage.waitForSelector('[data-testid="auth-email-input"]');
      } catch (err) {
        await emitSafeDiag(targetPage, "wait_auth_email_input", err);
        throw err;
      }
      await targetPage.fill('[data-testid="auth-email-input"]', email);
      await targetPage.fill('[data-testid="auth-password-input"]', e2ePassword);
      await targetPage.click('[data-testid="auth-submit-btn"]');
      await targetPage.waitForSelector('[data-testid="auth-signed-in"]');

      await openDeveloperDiagnostics(targetPage);
      await targetPage.fill('[data-testid="config-api-url"]', apiBaseUrl);
      configuredApiOriginByPage.set(
        targetPage,
        sanitizeDiagnosticUrl(await targetPage.inputValue('[data-testid="config-api-url"]'))
      );
      await targetPage.fill('[data-testid="config-entity-id"]', aeId);
      await targetPage.fill('[data-testid="config-period-id"]', aprilPeriodId);
      const [contextResponse, fiscalPeriodResponse] = await Promise.all([
        targetPage.waitForResponse((r) => r.url().includes(`/api/v1/entities/${aeId}/context`)),
        targetPage.waitForResponse((r) => r.url().includes(`/api/v1/entities/${aeId}/fiscal-periods`)),
        targetPage.click('[data-testid="connect-refresh-btn"]'),
      ]);
      const fiscalPeriodBody = await fiscalPeriodResponse.text();
      assert.equal(contextResponse.status(), 200, `context endpoint returned ${contextResponse.status()}`);
      assert.equal(fiscalPeriodResponse.status(), expectedFiscalPeriodStatus, `fiscal-period endpoint returned ${expectedFiscalPeriodStatus}; method=${fiscalPeriodResponse.request().method()}; body=${fiscalPeriodBody.slice(0, 300)}`);
      await targetPage.waitForSelector('[data-testid="connect-refresh-btn"]:not([disabled])');
      await targetPage.waitForFunction(
        () => document.querySelector('[data-testid="loaded-currency-summary"]')?.textContent?.includes("SAR (10^2)")
      );
      await targetPage.waitForFunction(
        () => document.querySelector('[data-testid="sync-status-msg"]')?.textContent?.includes("Al-Mizan Batch 3 Holding SA")
      );
    };

    const syncPageToTab = async (targetPage, navTabTestId) => {
      await openDeveloperDiagnostics(targetPage);
      await targetPage.waitForSelector('[data-testid="connect-refresh-btn"]:not([disabled])');
      await Promise.all([
        targetPage.waitForResponse((r) => r.url().includes(`/api/v1/entities/${aeId}/fiscal-periods`) && r.status() === 200),
        targetPage.click('[data-testid="connect-refresh-btn"]'),
      ]);
      await targetPage.waitForSelector('[data-testid="connect-refresh-btn"]:not([disabled])');
      await clickNavTestId(targetPage, navTabTestId);
    };

    // 1) Sign in Maker (accountant) & Checker (owner)
    await makerPage.goto(viteOrigin, { waitUntil: "networkidle" });
    await signInAndSync(makerPage, makerEmail);
    await checkerPage.goto(viteOrigin, { waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await operatorPage.goto(viteOrigin, { waitUntil: "networkidle" });
    await signInAndSync(operatorPage, operatorEmail, { fiscalPeriodStatus: 403 });

    const topbarEl = makerPage.locator('[data-testid="topbar-context"]');
    const topbarText = await topbarEl.textContent();
    const topbarEntityId = await topbarEl.getAttribute("data-entity-id");
    const topbarPeriodId = await topbarEl.getAttribute("data-period-id");
    assert.equal(topbarEntityId, aeId, "Topbar data-entity-id must match accounting entity ID");
    assert.equal(topbarPeriodId, aprilPeriodId, "Topbar data-period-id must match fiscal period ID");
    assert.ok(topbarText?.includes("Al-Mizan Batch 3 Holding SA"), "Topbar must show readable entity name");
    assert.ok(topbarText?.includes("SAR"), "Topbar must show SAR");

    // 2) Checker creates Cash & Bank accounts (CSH-SAR, BNK-SAR, BNK-EUR) in Treasury UI
    // Verify accountant Maker does NOT render cash/bank create forms (RBAC least-privilege)
    await clickNavTestId(makerPage, "nav-treasury");
    assert.equal(await makerPage.locator('[data-testid="create-cash-btn"]').count(), 0, "Accountant must not see create-cash-btn");

    await clickNavTestId(checkerPage, "nav-treasury");
    await checkerPage.fill('[data-testid="cash-code-input"]', "CSH-SAR");
    await checkerPage.fill('[data-testid="cash-name-input"]', "Main Safe Cash SAR");
    await checkerPage.selectOption('[data-testid="cash-ledger-select"]', cashGlId);
    await checkerPage.selectOption('[data-testid="cash-currency-select"]', "SAR");
    await waitBatch3Mutation(checkerPage, "/cash-accounts", 201, () =>
      checkerPage.click('[data-testid="create-cash-btn"]')
    );

    await checkerPage.fill('[data-testid="bank-code-input"]', "BNK-SAR");
    await checkerPage.fill('[data-testid="bank-name-input"]', "Operating Bank SAR");
    await checkerPage.fill('[data-testid="bank-institution-input"]', "Alinma Bank");
    await checkerPage.fill('[data-testid="bank-iban-input"]', "****4401");
    await checkerPage.selectOption('[data-testid="bank-ledger-select"]', bankSarGlId);
    await checkerPage.selectOption('[data-testid="bank-currency-select"]', "SAR");
    await waitBatch3Mutation(checkerPage, "/bank-accounts", 201, () =>
      checkerPage.click('[data-testid="create-bank-btn"]')
    );

    // Ensure previous submit's refresh + form-reset cycle completed before filling BNK-EUR
    await checkerPage.waitForSelector('[data-testid="create-bank-btn"]:not([disabled])');
    await checkerPage.waitForFunction(
      () => document.querySelector('[data-testid="bank-code-input"]')?.value === ""
    );

    await checkerPage.fill('[data-testid="bank-code-input"]', "BNK-EUR");
    await checkerPage.fill('[data-testid="bank-name-input"]', "Euro Operating Bank");
    await checkerPage.fill('[data-testid="bank-institution-input"]', "Deutsche Treasury");
    await checkerPage.fill('[data-testid="bank-iban-input"]', "****9920");
    await checkerPage.selectOption('[data-testid="bank-ledger-select"]', bankEurGlId);
    await checkerPage.selectOption('[data-testid="bank-currency-select"]', "EUR");
    assert.equal(
      await checkerPage.inputValue('[data-testid="bank-code-input"]'),
      "BNK-EUR",
      "bank-code-input must retain BNK-EUR before submit"
    );
    await waitBatch3Mutation(checkerPage, "/bank-accounts", 201, () =>
      checkerPage.click('[data-testid="create-bank-btn"]')
    );

    const accountsDb = await asOwner(aeId, async (tx) => {
      const ca = await tx.query(`SELECT id FROM public.cash_accounts WHERE accounting_entity_id = $1 AND code = 'CSH-SAR'`, [aeId]);
      const bs = await tx.query(`SELECT id FROM public.bank_accounts WHERE accounting_entity_id = $1 AND code = 'BNK-SAR'`, [aeId]);
      const be = await tx.query(`SELECT id FROM public.bank_accounts WHERE accounting_entity_id = $1 AND code = 'BNK-EUR'`, [aeId]);
      return {
        cshSarId: ca.rows[0].id,
        bnkSarId: bs.rows[0].id,
        bnkEurId: be.rows[0].id,
      };
    });

    // 3) Fund CSH-SAR cleanly via closed O2C flow (2,000,000 minor = 20,000.00 SAR, 0% tax) -> keeps AR = 0, CASH = 0
    const custRes = await signedApiRequest(checkerAuth.idToken, "POST", "/customers", {
      code: "CUST-B3-01",
      display_name: "Horizon Capital SA",
      party_role: "customer",
      credit_limit_minor: "5000000",
      payment_terms_days: 30,
    });
    assert.equal(custRes.status, 201, `Seed customer failed: ${JSON.stringify(custRes.json)}`);
    const customerId = custRes.json.resource_id;

    const uomRes = await signedApiRequest(checkerAuth.idToken, "POST", "/uoms", {
      code: "SRV",
      name: "Service Unit",
      unit_scale: 2,
    });
    assert.equal(uomRes.status, 201);
    const uomId = uomRes.json.resource_id;

    const itemRes = await signedApiRequest(checkerAuth.idToken, "POST", "/items", {
      sku: "SRV-CLOUD-01",
      name: "Annual Enterprise License",
      item_type: "service",
      uom_id: uomId,
      valuation_method: "fifo",
      default_unit_price_minor: "2000000",
      revenue_account_id: revAccId,
    });
    assert.equal(itemRes.status, 201);
    const svcItemId = itemRes.json.resource_id;

    // Real Chromium E2E — E3 CRM + Price Tiers (REST -> PostgreSQL -> reload persistence)
    // This scenario deliberately reuses the isolated PostgreSQL/Auth Emulator/Node/Hono/Vite
    // harness and seeded customer + item above; no mocked fetch or local financial cache.
    const e3LeadCode = `CRM-E3-${suffix}`;
    const e3LeadContact = `E3 Browser Contact ${suffix}`;
    const e3OpportunityTitle = `E3 Browser Opportunity ${suffix}`;
    const e3TierCode = `PT-E3-${suffix}`;

    await syncPageToTab(checkerPage, "nav-commercial");
    await checkerPage.waitForSelector('[data-testid="commercial-tab-crm"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/crm/leads`) && r.status() === 200),
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/crm/opportunities`) && r.status() === 200),
      checkerPage.click('[data-testid="commercial-tab-crm"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="crm-create-lead-form"]');
    await checkerPage.fill('[data-testid="crm-lead-code"]', e3LeadCode);
    await checkerPage.fill('[data-testid="crm-contact-name"]', e3LeadContact);
    await checkerPage.fill('[data-testid="crm-organization-name"]', `E3 Browser Org ${suffix}`);
    const [e3LeadResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/crm/leads`)),
      checkerPage.click('[data-testid="crm-create-lead-submit"]'),
    ]);
    assert.equal(e3LeadResponse.status(), 201, "CRM lead creation must reach REST and return 201");
    const e3LeadBody = await e3LeadResponse.json();
    const e3LeadId = e3LeadBody?.resource_id ?? e3LeadBody?.data?.id ?? e3LeadBody?.data?.lead?.id;
    assert.ok(e3LeadId, "CRM lead REST response must identify the created lead");
    await checkerPage.waitForFunction(
      (code) => [...document.querySelectorAll('[data-testid="crm-lead-row"]')].some((row) => row.textContent?.includes(code)),
      e3LeadCode
    );

    await checkerPage.waitForFunction(
      (customerId) => {
        const select = document.querySelector('[data-testid="crm-opportunity-customer"]');
        return select instanceof HTMLSelectElement && [...select.options].some((option) => option.value === customerId);
      },
      customerId
    );
    await checkerPage.selectOption('[data-testid="crm-opportunity-lead"]', e3LeadId);
    await checkerPage.selectOption('[data-testid="crm-opportunity-customer"]', customerId);
    await checkerPage.fill('[data-testid="crm-opportunity-title"]', e3OpportunityTitle);
    await checkerPage.selectOption('[data-testid="crm-opportunity-currency"]', "SAR");
    await checkerPage.fill('[data-testid="crm-opportunity-probability"]', "6500");
    await checkerPage.fill('[data-testid="crm-opportunity-expected-value"]', "125000");
    const [e3OpportunityResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/crm/opportunities`)),
      checkerPage.click('[data-testid="crm-create-opportunity-submit"]'),
    ]);
    assert.equal(e3OpportunityResponse.status(), 201, "CRM opportunity creation must reach REST and return 201");
    const e3OpportunityBody = await e3OpportunityResponse.json();
    const e3OpportunityId = e3OpportunityBody?.resource_id ?? e3OpportunityBody?.data?.id ?? e3OpportunityBody?.data?.opportunity?.id;
    assert.ok(e3OpportunityId, "CRM opportunity REST response must identify the created opportunity");
    await checkerPage.waitForFunction(
      (title) => [...document.querySelectorAll('[data-testid="crm-opportunity-row"]')].some((row) => row.textContent?.includes(title)),
      e3OpportunityTitle
    );

    const m46FinancialBefore = await asOwner(aeId, async (tx) => {
      const invoices = await tx.query("SELECT COUNT(*)::int AS count FROM public.sales_invoices WHERE accounting_entity_id=$1", [aeId]);
      const journals = await tx.query("SELECT COUNT(*)::int AS count FROM public.journal_entries WHERE accounting_entity_id=$1", [aeId]);
      return { invoices: invoices.rows[0]?.count ?? 0, journals: journals.rows[0]?.count ?? 0 };
    });
    await checkerPage.waitForFunction(() => document.querySelector('[data-testid="e3-crm-workspace"]')?.getAttribute("data-can-update-lead") === "true");
    const m46LeadRow = checkerPage.locator('[data-testid="crm-lead-row"]').filter({ hasText: e3LeadCode });
    await checkerPage.waitForFunction((code) => {
      const row = [...document.querySelectorAll('[data-testid="crm-lead-row"]')].find((x) => x.textContent?.includes(code));
      const button = row?.querySelector('[data-testid="crm-lead-update"]');
      return button instanceof HTMLButtonElement && !button.disabled;
    }, e3LeadCode);
    await m46LeadRow.locator('input[aria-label="Lead contact name"]').fill(`Updated ${e3LeadContact}`);
    await m46LeadRow.locator('select[aria-label="Lead stage"]').selectOption("qualified");
    const [m46LeadUpdateResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "PATCH" && r.url().includes(`/api/v1/entities/${aeId}/crm/leads/${e3LeadId}`)),
      m46LeadRow.locator('[data-testid="crm-lead-update"]').click(),
    ]);
    assert.equal(m46LeadUpdateResponse.status(), 200, "CRM lead update must enforce optimistic version and return 200");
    await checkerPage.waitForFunction((id) => {
      const row = [...document.querySelectorAll('[data-testid="crm-lead-row"]')].find((x) => x.textContent?.includes(id));
      return row?.textContent?.includes("qualified") ?? false;
    }, e3LeadCode);

    await checkerPage.reload({ waitUntil: "domcontentloaded" });
    await signInAndSync(checkerPage, checkerEmail);
    await clickNavTestId(checkerPage, "nav-commercial");
    await checkerPage.waitForSelector('[data-testid="commercial-tab-crm"]');
    const [reloadedLeadListResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/crm/leads`) && r.status() === 200),
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/crm/opportunities`) && r.status() === 200),
      checkerPage.click('[data-testid="commercial-tab-crm"]'),
    ]);
    const reloadedLeadList = await reloadedLeadListResponse.json();
    const persistedLeadVersion = reloadedLeadList?.data?.items?.find((item) => item.id === e3LeadId)?.version;
    assert.equal(persistedLeadVersion, 2, "CRM reload after update must return the new lead version before conversion.");
    await checkerPage.waitForSelector('[data-testid="crm-create-lead-form"]');

    const m46LeadRowAfterUpdate = checkerPage.locator('[data-testid="crm-lead-row"]').filter({ hasText: e3LeadCode });
    await checkerPage.waitForFunction((code) => {
      const row = [...document.querySelectorAll('[data-testid="crm-lead-row"]')].find((x) => x.textContent?.includes(code));
      const button = row?.querySelector('[data-testid="crm-lead-convert"]');
      return button instanceof HTMLButtonElement && !button.disabled;
    }, e3LeadCode);
    await m46LeadRowAfterUpdate.locator('select[aria-label="Existing customer for conversion"]').selectOption(customerId);
    const [m46ConvertResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/crm/leads/${e3LeadId}/convert`)),
      m46LeadRowAfterUpdate.locator('[data-testid="crm-lead-convert"]').click(),
    ]);
    assert.equal(m46ConvertResponse.status(), 200, "CRM lead conversion must be atomic and return 200");
    await checkerPage.waitForFunction((code) => [...document.querySelectorAll('[data-testid="crm-lead-row"]')].some((row) => row.textContent?.includes(code) && row.textContent?.includes("converted")), e3LeadCode);

    await checkerPage.waitForFunction(() => document.querySelector('[data-testid="e3-crm-workspace"]')?.getAttribute("data-can-update-opportunity") === "true");
    const m46OpportunityRow = checkerPage.locator('[data-testid="crm-opportunity-row"]').filter({ hasText: e3OpportunityTitle });
    await checkerPage.waitForFunction((title) => {
      const row = [...document.querySelectorAll('[data-testid="crm-opportunity-row"]')].find((x) => x.textContent?.includes(title));
      const button = row?.querySelector('[data-testid="crm-opportunity-update"]');
      return button instanceof HTMLButtonElement && !button.disabled;
    }, e3OpportunityTitle);
    await m46OpportunityRow.locator('input[aria-label="Opportunity title"]').fill(`Updated ${e3OpportunityTitle}`);
    await m46OpportunityRow.locator('select[aria-label="Opportunity stage"]').selectOption("negotiation");
    const [m46OpportunityUpdateResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "PATCH" && r.url().includes(`/api/v1/entities/${aeId}/crm/opportunities/${e3OpportunityId}`)),
      m46OpportunityRow.locator('[data-testid="crm-opportunity-update"]').click(),
    ]);
    assert.equal(m46OpportunityUpdateResponse.status(), 200, "CRM opportunity update must return 200");
    await checkerPage.waitForFunction((title) => {
      const row = [...document.querySelectorAll('[data-testid="crm-opportunity-row"]')].find((x) => x.textContent?.includes(title));
      return row?.querySelector('select[aria-label="Opportunity stage"]')?.value === "negotiation";
    }, `Updated ${e3OpportunityTitle}`);
    const m46OpportunityRowAfterUpdate = checkerPage.locator('[data-testid="crm-opportunity-row"]').filter({ hasText: `Updated ${e3OpportunityTitle}` });
    await checkerPage.waitForFunction((title) => {
      const row = [...document.querySelectorAll('[data-testid="crm-opportunity-row"]')].find((x) => x.textContent?.includes(title));
      const button = row?.querySelector('[data-testid="crm-opportunity-close-won"]');
      return button instanceof HTMLButtonElement && !button.disabled;
    }, `Updated ${e3OpportunityTitle}`);
    const [m46CloseResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/crm/opportunities/${e3OpportunityId}/close`)),
      m46OpportunityRowAfterUpdate.locator('[data-testid="crm-opportunity-close-won"]').click(),
    ]);
    assert.equal(m46CloseResponse.status(), 200, "CRM won/lost close must return 200 without creating an invoice");
    await checkerPage.waitForFunction((title) => {
      const row = [...document.querySelectorAll('[data-testid="crm-opportunity-row"]')].find((x) => x.textContent?.includes(title));
      return Boolean(row) && !row?.querySelector('[data-testid="crm-opportunity-close-won"]');
    }, `Updated ${e3OpportunityTitle}`);
    const m46FinancialAfter = await asOwner(aeId, async (tx) => {
      const invoices = await tx.query("SELECT COUNT(*)::int AS count FROM public.sales_invoices WHERE accounting_entity_id=$1", [aeId]);
      const journals = await tx.query("SELECT COUNT(*)::int AS count FROM public.journal_entries WHERE accounting_entity_id=$1", [aeId]);
      return { invoices: invoices.rows[0]?.count ?? 0, journals: journals.rows[0]?.count ?? 0 };
    });
    assert.deepEqual(m46FinancialAfter, m46FinancialBefore, "M46 lead conversion and won/lost close must have zero invoice and GL effect.");

    await checkerPage.click('[data-testid="commercial-tab-price-tiers"]');
    await checkerPage.waitForSelector('[data-testid="price-tier-create-form"]');
    await checkerPage.waitForFunction(
      (itemId) => {
        const select = document.querySelector('[data-testid="price-tier-item-select"]');
        return select instanceof HTMLSelectElement && [...select.options].some((option) => option.value === itemId);
      },
      svcItemId
    );
    await checkerPage.selectOption('[data-testid="price-tier-item-select"]', svcItemId);
    await checkerPage.fill('[data-testid="price-tier-code"]', e3TierCode);
    await checkerPage.selectOption('[data-testid="price-tier-currency"]', "SAR");
    await checkerPage.fill('[data-testid="price-tier-min-qty"]', "100");
    await checkerPage.fill('[data-testid="price-tier-unit-price"]', "12345");
    const [e3PriceTierResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/price-tiers`)),
      checkerPage.click('[data-testid="price-tier-create-submit"]'),
    ]);
    assert.equal(e3PriceTierResponse.status(), 201, "Price Tier creation must reach REST and return 201");
    await checkerPage.waitForFunction(
      (code) => [...document.querySelectorAll('[data-testid="price-tier-row"]')].some((row) => row.textContent?.includes(code)),
      e3TierCode
    );

    await checkerPage.fill('[data-testid="price-tier-resolve-qty"]', "200");
    await checkerPage.fill('[data-testid="price-tier-resolve-form"] input:not([data-testid])', e3TierCode);
    const [e3ResolveResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/price-tiers/resolve`) && r.status() === 200),
      checkerPage.click('[data-testid="price-tier-resolve-submit"]'),
    ]);
    assert.equal(e3ResolveResponse.status(), 200, "Price Tier resolve must reach REST and return 200");
    const e3ResolvedBody = await e3ResolveResponse.json();
    assert.equal(e3ResolvedBody?.data?.tier?.tier_code, e3TierCode, "Server must resolve the newly-created tier");
    assert.equal(e3ResolvedBody?.data?.tier?.unit_price_minor, "12345", "Server must return the persisted minor-unit price");
    await checkerPage.waitForFunction(
      (code) => document.querySelector('[data-testid="price-tier-resolved-value"]')?.textContent?.includes(code) ?? false,
      e3TierCode
    );

    // Reload the real browser, re-authenticate, and prove both CRM records + pricing survive.
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await clickNavTestId(checkerPage, "nav-commercial");
    await checkerPage.waitForSelector('[data-testid="commercial-tab-crm"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/crm/leads`) && r.status() === 200),
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/crm/opportunities`) && r.status() === 200),
      checkerPage.click('[data-testid="commercial-tab-crm"]'),
    ]);
    await checkerPage.waitForFunction(
      ({ code, title }) => {
        const leads = [...document.querySelectorAll('[data-testid="crm-lead-row"]')].some((row) => row.textContent?.includes(code));
        const opportunities = [...document.querySelectorAll('[data-testid="crm-opportunity-row"]')].some((row) => row.textContent?.includes(title));
        return leads && opportunities;
      },
      { code: e3LeadCode, title: e3OpportunityTitle }
    );
    await checkerPage.click('[data-testid="commercial-tab-price-tiers"]');
    await checkerPage.waitForSelector('[data-testid="price-tier-row"]');
    await checkerPage.waitForFunction(
      (code) => [...document.querySelectorAll('[data-testid="price-tier-row"]')].some((row) => row.textContent?.includes(code)),
      e3TierCode
    );
    await checkerPage.fill('[data-testid="price-tier-resolve-qty"]', "200");
    await checkerPage.fill('[data-testid="price-tier-resolve-form"] input:not([data-testid])', e3TierCode);
    const [e3ResolveAfterReload] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/price-tiers/resolve`) && r.status() === 200),
      checkerPage.click('[data-testid="price-tier-resolve-submit"]'),
    ]);
    assert.equal((await e3ResolveAfterReload.json())?.data?.tier?.tier_code, e3TierCode, "Price Tier resolve must still work after reload");

    const e3Persisted = await asOwner(aeId, async (tx) => {
      const lead = await tx.query(
        `SELECT id, lead_code, contact_name, stage FROM public.crm_leads WHERE accounting_entity_id = $1 AND id = $2::uuid`,
        [aeId, e3LeadId]
      );
      const opportunity = await tx.query(
        `SELECT id, lead_id, party_link_id, title, stage, expected_value_minor::text, probability_bps FROM public.crm_opportunities WHERE accounting_entity_id = $1 AND id = $2::uuid`,
        [aeId, e3OpportunityId]
      );
      const tier = await tx.query(
        `SELECT id, item_id, tier_code, currency_code, min_qty_scaled::text, unit_price_minor::text FROM public.price_tiers WHERE accounting_entity_id = $1 AND item_id = $2::uuid AND tier_code = $3`,
        [aeId, svcItemId, e3TierCode]
      );
      const leadAudit = await tx.query(
        `SELECT COUNT(*)::int AS count FROM public.audit_logs WHERE accounting_entity_id = $1 AND entity_id = $2::uuid`,
        [aeId, e3LeadId]
      );
      const opportunityAudit = await tx.query(
        `SELECT COUNT(*)::int AS count FROM public.audit_logs WHERE accounting_entity_id = $1 AND entity_id = $2::uuid`,
        [aeId, e3OpportunityId]
      );
      const tierAudit = await tx.query(
        `SELECT COUNT(*)::int AS count FROM public.audit_logs WHERE accounting_entity_id = $1 AND entity_id = $2::uuid`,
        [aeId, tier.rows[0]?.id ?? randomUUID()]
      );
      return {
        lead: lead.rows[0] ?? null,
        opportunity: opportunity.rows[0] ?? null,
        tier: tier.rows[0] ?? null,
        leadAuditCount: leadAudit.rows[0]?.count ?? 0,
        opportunityAuditCount: opportunityAudit.rows[0]?.count ?? 0,
        tierAuditCount: tierAudit.rows[0]?.count ?? 0,
      };
    });
    assert.equal(e3Persisted.lead?.id, e3LeadId, "CRM lead must persist in PostgreSQL");
    assert.equal(e3Persisted.lead?.contact_name, "Updated " + e3LeadContact);
    assert.equal(e3Persisted.lead?.stage, "converted");
    assert.equal(e3Persisted.opportunity?.id, e3OpportunityId, "CRM opportunity must persist in PostgreSQL");
    assert.equal(e3Persisted.opportunity?.title, "Updated " + e3OpportunityTitle);
    assert.equal(e3Persisted.opportunity?.stage, "won");
    assert.equal(e3Persisted.opportunity?.lead_id, e3LeadId, "CRM opportunity must retain its lead link");
    assert.equal(e3Persisted.opportunity?.party_link_id, customerId, "CRM opportunity must persist the exact accounting-entity party-link id");
    assert.equal(e3Persisted.opportunity?.expected_value_minor, "125000");
    assert.equal(e3Persisted.opportunity?.probability_bps, 6500);
    assert.equal(e3Persisted.tier?.tier_code, e3TierCode, "Price Tier must persist in PostgreSQL");
    assert.equal(e3Persisted.tier?.item_id, svcItemId);
    assert.equal(e3Persisted.tier?.unit_price_minor, "12345");
    assert.equal(e3Persisted.leadAuditCount, 3, "CRM lead create, update and conversion must each be audited.");
    assert.equal(e3Persisted.opportunityAuditCount, 3, "CRM opportunity create, update and close must each be audited.");
    assert.equal(e3Persisted.tierAuditCount, 1, "Price Tier must have one audit record");
    console.log("E3_CRM_PRICE_TIERS_BROWSER_E2E=PASS (Chromium UI CRUD, REST 201/200, PostgreSQL persistence, audit, reload)");
    console.log("M46_CRM_LIFECYCLE_BROWSER_E2E=PASS (lead update/convert, opportunity update/won close, zero invoice/GL)");

    // M44 — resource CRUD, booking create/update/check-in/check-out, and atomic draft invoice.
    await syncPageToTab(checkerPage, "nav-operations");
    await checkerPage.waitForSelector('[data-testid="operations-tab-bookings"]');
    const [m44ResourcesResponse, m44BookingsResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/booking-resources`) && r.status() === 200),
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/bookings`) && r.status() === 200),
      checkerPage.click('[data-testid="operations-tab-bookings"]'),
    ]);
    assert.equal(m44ResourcesResponse.status(), 200);
    assert.equal(m44BookingsResponse.status(), 200);
    await checkerPage.waitForSelector('[data-testid="m44-create-resource-form"]');
    const m44ResourceCode = `BOOK-${suffix}`;
    const m44ResourceName = `E4 Booking Room ${suffix}`;
    const m44BookingStart = new Date(Date.now() + 86400000);
    m44BookingStart.setUTCMinutes(0, 0, 0);
    const m44BookingEnd = new Date(m44BookingStart.getTime() + 60 * 60000);
    const m44DueDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const [m44ResourceResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/booking-resources`)),
      (async () => {
        await checkerPage.fill('[data-testid="m44-resource-code"]', m44ResourceCode);
        await checkerPage.fill('[data-testid="m44-resource-name"]', m44ResourceName);
        await checkerPage.fill('[data-testid="m44-resource-currency"]', "SAR");
        await checkerPage.fill('[data-testid="m44-resource-rate"]', "10000");
        await checkerPage.fill('[data-testid="m44-resource-slot-minutes"]', "60");
        await checkerPage.click('[data-testid="m44-create-resource-form"] button[type="submit"]');
      })(),
    ]);
    assert.equal(m44ResourceResponse.status(), 201, "M44 resource creation must reach REST and return 201");
    const m44ResourceBody = await m44ResourceResponse.json();
    const m44ResourceId = m44ResourceBody?.resource_id ?? m44ResourceBody?.data?.id;
    assert.ok(m44ResourceId, "M44 resource response must identify the resource");
    await checkerPage.waitForFunction((id) => {
      const select = document.querySelector('[data-testid="m44-booking-resource"]');
      return select instanceof HTMLSelectElement && [...select.options].some((option) => option.value === id);
    }, m44ResourceId);
    await checkerPage.waitForFunction((id) => {
      const select = document.querySelector('[data-testid="m44-booking-customer"]');
      return select instanceof HTMLSelectElement && [...select.options].some((option) => option.value === id);
    }, customerId);
    await checkerPage.selectOption('[data-testid="m44-booking-resource"]', m44ResourceId);
    await checkerPage.selectOption('[data-testid="m44-booking-customer"]', customerId);
    await checkerPage.fill('[data-testid="m44-booking-start"]', m44BookingStart.toISOString().slice(0, 16));
    await checkerPage.fill('[data-testid="m44-booking-end"]', m44BookingEnd.toISOString().slice(0, 16));
    const [m44BookingResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/bookings`) && !r.url().includes("booking-resources")),
      checkerPage.click('[data-testid="m44-create-booking-form"] button[type="submit"]'),
    ]);
    assert.equal(m44BookingResponse.status(), 201, "M44 booking creation must reach REST and return 201");
    const m44BookingBody = await m44BookingResponse.json();
    const m44BookingId = m44BookingBody?.resource_id ?? m44BookingBody?.data?.id;
    assert.ok(m44BookingId, "M44 booking response must identify the booking");
    const m44BookingRow = checkerPage.locator('[data-testid="m44-booking-row"]').filter({ hasText: m44ResourceName });
    await checkerPage.waitForFunction((resourceName) => [...document.querySelectorAll('[data-testid="m44-booking-row"]')].some((row) => row.textContent?.includes(resourceName) && (row.textContent?.includes("Confirmed") || row.textContent?.includes("مؤكد"))), m44ResourceName);
    const m44GlBefore = await asOwner(aeId, async (tx) => {
      const rows = await tx.query("SELECT COUNT(*)::int AS count FROM public.journal_entries WHERE accounting_entity_id=$1", [aeId]);
      return rows.rows[0]?.count ?? 0;
    });
    const [m44CheckInResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/bookings/${m44BookingId}/check-in`)),
      m44BookingRow.locator('[data-testid="m44-check-in"]').click(),
    ]);
    assert.equal(m44CheckInResponse.status(), 200);
    await checkerPage.waitForFunction((name) => [...document.querySelectorAll('[data-testid="m44-booking-row"]')].some((row) => row.textContent?.includes(name) && (row.textContent?.includes("Checked in") || row.textContent?.includes("تم تسجيل الدخول"))), m44ResourceName);
    const [m44CheckOutResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/bookings/${m44BookingId}/check-out`)),
      m44BookingRow.locator('[data-testid="m44-check-out"]').click(),
    ]);
    assert.equal(m44CheckOutResponse.status(), 200);
    await checkerPage.waitForFunction((name) => [...document.querySelectorAll('[data-testid="m44-booking-row"]')].some((row) => row.textContent?.includes(name) && (row.textContent?.includes("Completed") || row.textContent?.includes("مكتمل"))), m44ResourceName);
    const m44InvoiceDueInput = m44BookingRow.locator('[data-testid="m44-invoice-due-date"]');
    await m44InvoiceDueInput.fill(m44DueDate);
    const [m44InvoiceResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/bookings/${m44BookingId}/draft-invoice`)),
      m44BookingRow.locator('[data-testid="m44-draft-invoice"]').click(),
    ]);
    assert.equal(m44InvoiceResponse.status(), 201, "M44 draft invoice must be created and linked in one transaction.");
    const m44InvoiceBody = await m44InvoiceResponse.json();
    assert.equal(String(m44InvoiceBody?.data?.status).toLowerCase(), "draft");
    await checkerPage.waitForFunction((name) => [...document.querySelectorAll('[data-testid="m44-booking-row"]')].some((row) => row.textContent?.includes(name) && (row.textContent?.includes("Draft linked") || row.textContent?.includes("مسودة مرتبطة"))), m44ResourceName);
    const m44Persisted = await asOwner(aeId, async (tx) => {
      const booking = await tx.query(
        "SELECT status,sales_invoice_id,total_minor::text AS total_minor FROM public.bookings WHERE accounting_entity_id=$1 AND id=$2::uuid",
        [aeId,m44BookingId]
      );
      const invoice = await tx.query("SELECT status,grand_total_minor::text AS total_minor FROM public.sales_invoices WHERE accounting_entity_id=$1 AND id=$2::uuid", [aeId,m44InvoiceBody?.resource_id]);
      const journals = await tx.query("SELECT COUNT(*)::int AS count FROM public.journal_entries WHERE accounting_entity_id=$1", [aeId]);
      return { booking: booking.rows[0] ?? null, invoice: invoice.rows[0] ?? null, journalCount: journals.rows[0]?.count ?? 0 };
    });
    assert.equal(m44Persisted.booking?.status, "completed");
    assert.equal(m44Persisted.booking?.sales_invoice_id, m44InvoiceBody?.resource_id);
    assert.equal(String(m44Persisted.invoice?.status).toLowerCase(), "draft");
    assert.equal(m44Persisted.booking?.total_minor, "10000");
    assert.equal(m44Persisted.invoice?.total_minor, "10000");
    assert.equal(m44Persisted.journalCount, m44GlBefore, "M44 booking lifecycle and draft invoice must have zero GL effect.");
    console.log("M44_BOOKING_DRAFT_INVOICE_BROWSER_E2E=PASS (resource CRUD, full booking lifecycle, atomic draft invoice, zero GL)");

    // E3 M07/M08/M09/M11/M14 — real UI -> REST -> PostgreSQL workflows with reconciled stock/GL.
    const e3Suffix = randomUUID().slice(0, 8).toUpperCase();
    const e3UomRes = await signedApiRequest(checkerAuth.idToken, "POST", "/uoms", {
      code: "E3PCS-" + e3Suffix,
      name: "E3 Test Piece " + e3Suffix,
      unit_scale: 2,
    });
    assert.equal(e3UomRes.status, 201, "E3 stock UOM seed must return 201");
    const e3UomId = e3UomRes.json.resource_id;

    const e3WarehouseRes = await signedApiRequest(checkerAuth.idToken, "POST", "/warehouses", {
      code: "E3WH-" + e3Suffix,
      name: "E3 Browser Warehouse " + e3Suffix,
      site_id: siteId,
      status: "active",
      allow_negative_stock: false,
    });
    assert.equal(e3WarehouseRes.status, 201, "E3 warehouse seed must return 201");
    const e3WarehouseId = e3WarehouseRes.json.resource_id;

    const e3StockItemRes = await signedApiRequest(checkerAuth.idToken, "POST", "/items", {
      sku: "E3-STOCK-" + e3Suffix,
      name: "E3 Browser FIFO Item " + e3Suffix,
      item_type: "stock",
      uom_id: e3UomId,
      valuation_method: "fifo",
      default_unit_price_minor: "5000",
      inventory_account_id: invAccId,
      cogs_account_id: cogsAccId,
      revenue_account_id: revAccId,
    });
    assert.equal(e3StockItemRes.status, 201, "E3 stock item seed must return 201");
    const e3StockItemId = e3StockItemRes.json.resource_id;

    const e3SupplierRes = await signedApiRequest(checkerAuth.idToken, "POST", "/suppliers", {
      code: "E3-SUP-" + e3Suffix,
      display_name: "E3 Browser Supplier " + e3Suffix,
      party_role: "supplier",
      preferred_currency_code: "SAR",
      payment_terms_days: 0,
      ap_account_id: apAccId,
    });
    assert.equal(e3SupplierRes.status, 201, "E3 supplier seed must return 201");
    const e3SupplierId = e3SupplierRes.json.resource_id;

    const e3ToleranceRes = await signedApiRequest(checkerAuth.idToken, "PUT", "/matching-tolerances", {
      qty_tolerance_bps: 0,
      price_tolerance_bps: 0,
      tax_tolerance_minor: "0",
      require_maker_checker_above_minor: "100000000",
      block_payment_on_hold: true,
      allow_unallocated_supplier_advance: false,
    });
    assert.ok([200, 201].includes(e3ToleranceRes.status), "E3 P2P matching tolerances must be configured");

    // Opening inventory is a balanced GL journal plus the canonical stock movement, FIFO layer and warehouse balance.
    const e3Opening = await asOwner(aeId, async (tx) => {
      const openingJeId = randomUUID();
      const seq = await tx.query(
        "SELECT public.fn_allocate_document_sequence($1::uuid, 'GLOBAL', 'JE_ENTRY_NUM')::text AS seq",
        [aeId]
      );
      const docNo = "E3-OPEN-" + e3Suffix;
      const idem = "e3-opening-" + e3Suffix;
      await tx.query(
        `INSERT INTO public.journal_entries (
           id, accounting_entity_id, site_id, document_number, entry_number, fiscal_period_id,
           entry_date, description, idempotency_key, request_hash, entity_name_snapshot,
           created_by_user_id, created_by_name, created_by_role, updated_by_user_id, updated_by_name
         ) VALUES ($1,$2,$3,$4,$5,$6,'2026-04-01',$7,$8,repeat('e',64),
                   'Al-Mizan Batch 3 Holding SA',$9,'Salma Batch3 Checker','owner',$9,'Salma Batch3 Checker')`,
        [openingJeId, aeId, siteId, docNo, seq.rows[0].seq, aprilPeriodId, "E3 opening stock", idem, checkerId]
      );
      await tx.query(
        `INSERT INTO public.postings (
           accounting_entity_id, journal_entry_id, line_no, account_id, currency_code,
           amount_minor, exchange_rate, base_amount_minor, memo
         ) VALUES
           ($1,$2,1,$3,'SAR',10000,1.000000,10000,'E3 opening inventory'),
           ($1,$2,2,$4,'SAR',-10000,1.000000,-10000,'E3 opening equity')`,
        [aeId, openingJeId, invAccId, openingEquityId]
      );
      const movementId = randomUUID();
      await tx.query(
        `INSERT INTO public.stock_movements (
           id, accounting_entity_id, document_number, item_id, warehouse_id, movement_type,
           quantity_scaled, unit_scale, unit_cost_minor, total_cost_minor, journal_entry_id,
           created_by_user_id, created_by_name, created_at_utc
         ) VALUES ($1,$2,$3,$4,$5,'receipt',1000,2,1000,10000,$6,$7,'Salma Batch3 Checker','2026-04-01T00:00:00Z')`,
        [movementId, aeId, docNo, e3StockItemId, e3WarehouseId, openingJeId, checkerId]
      );
      await tx.query(
        `INSERT INTO public.inventory_fifo_layers (
           accounting_entity_id, item_id, warehouse_id, source_movement_id,
           received_at_utc, initial_qty_scaled, remaining_qty_scaled, unit_scale, unit_cost_minor
         ) VALUES ($1,$2,$3,$4,'2026-04-01T00:00:00Z',1000,1000,2,1000)`,
        [aeId, e3StockItemId, e3WarehouseId, movementId]
      );
      await tx.query(
        `INSERT INTO public.warehouse_stock (
           accounting_entity_id, warehouse_id, item_id, on_hand_qty_scaled, reserved_qty_scaled
         ) VALUES ($1,$2,$3,1000,0)`,
        [aeId, e3WarehouseId, e3StockItemId]
      );
      return { openingJeId, movementId };
    });

    await syncPageToTab(checkerPage, "nav-commercial");
    await checkerPage.waitForSelector('[data-testid="commercial-tab-e3-operations"]');
    await checkerPage.click('[data-testid="commercial-tab-e3-operations"]');
    await checkerPage.waitForSelector('[data-testid="e3-operational-workspace"]');

    // M07: create quotation -> send -> create revision -> send/accept -> atomically convert accepted lines into M08.
    await checkerPage.click('[data-testid="e3-tab-M07"]');
    const e3QuotationPayload = {
      party_link_id: customerId,
      issue_date: "2026-04-20",
      valid_until: "2026-04-30",
      currency_code: "SAR",
      grand_total_minor: "5000",
      lines: [{
        item_id: e3StockItemId,
        warehouse_id: e3WarehouseId,
        qty_scaled: "100",
        unit_price_minor: "5000",
        tax_category: "exempt",
      }],
    };
    await checkerPage.fill('[data-testid="e3-payload-M07"]', JSON.stringify(e3QuotationPayload));
    const [e3QuotationCreateResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/quotations")),
      checkerPage.click('[data-testid="e3-create-quotation"]'),
    ]);
    assert.equal(e3QuotationCreateResponse.status(), 201, "M07 quotation create must return 201");
    const e3QuotationCreateBody = await e3QuotationCreateResponse.json();
    const e3QuotationId = e3QuotationCreateBody.resource_id ?? e3QuotationCreateBody.data?.id;
    assert.ok(e3QuotationId, "M07 create must return a quotation ID");
    await checkerPage.waitForSelector('[data-testid="e3-select-row-' + e3QuotationId + '"]');
    await checkerPage.click('[data-testid="e3-select-row-' + e3QuotationId + '"]');

    const transitionE3Quotation = async (target) => {
      await checkerPage.selectOption('[data-testid="e3-target-status"]', target);
      const [response] = await Promise.all([
        checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/quotations/" + e3QuotationId + "/transition")),
        checkerPage.click('[data-testid="e3-transition-selected"]'),
      ]);
      assert.equal(response.status(), 200, "M07 quotation transition to " + target + " must return 200");
      await checkerPage.waitForFunction(() => {
        const b = document.querySelector('[data-testid="e3-transition-selected"]');
        return Boolean(b) && !b.disabled;
      });
    };
    await transitionE3Quotation("sent");
    const e3RevisionPayload = {
      issue_date: "2026-04-21",
      valid_until: "2026-04-30",
      currency_code: "SAR",
      grand_total_minor: "5500",
      lines: [{
        item_id: e3StockItemId,
        warehouse_id: e3WarehouseId,
        qty_scaled: "100",
        unit_price_minor: "5500",
        tax_category: "exempt",
      }],
    };
    await checkerPage.fill('[data-testid="e3-payload-M07"]', JSON.stringify(e3RevisionPayload));
    const [e3RevisionResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/quotations/" + e3QuotationId + "/revisions")),
      checkerPage.click('[data-testid="e3-create-quotation-revision"]'),
    ]);
    assert.equal(e3RevisionResponse.status(), 201, "M07 new revision must return 201");
    await checkerPage.waitForFunction(() => {
      const b = document.querySelector('[data-testid="e3-transition-selected"]');
      return Boolean(b) && !b.disabled;
    });
    await transitionE3Quotation("sent");
    await transitionE3Quotation("accepted");
    await checkerPage.fill('[data-testid="e3-convert-order-date"]', "2026-04-22");
    const [e3ConvertResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/quotations/" + e3QuotationId + "/convert-to-order")),
      checkerPage.click('[data-testid="e3-convert-quotation"]'),
    ]);
    assert.ok([200, 201].includes(e3ConvertResponse.status()), "M07 accepted quotation conversion must return 200/201");
    const e3ConvertBody = await e3ConvertResponse.json();
    const e3SalesOrderId = e3ConvertBody.resource_id ?? e3ConvertBody.data?.id;
    assert.ok(e3SalesOrderId, "M07 conversion must return the M08 sales-order ID");
    const e3QuotationProof = await asOwner(aeId, async (tx) => {
      const quote = await tx.query(
        `SELECT status, current_revision_no, grand_total_minor::text AS total
         FROM public.quotations WHERE accounting_entity_id = $1 AND id = $2::uuid`,
        [aeId, e3QuotationId]
      );
      const revisions = await tx.query(
        `SELECT revision_no, status, grand_total_minor::text AS total
         FROM public.quotation_revisions WHERE accounting_entity_id = $1 AND quotation_id = $2::uuid
         ORDER BY revision_no`,
        [aeId, e3QuotationId]
      );
      const order = await tx.query(
        `SELECT id, status, grand_total_minor::text AS total
         FROM public.sales_orders WHERE accounting_entity_id = $1 AND quotation_id = $2::uuid`,
        [aeId, e3QuotationId]
      );
      const lines = await tx.query(
        `SELECT COUNT(*)::int AS count, COALESCE(SUM(line_total_minor),0)::text AS total,
                COUNT(source_quotation_line_id)::int AS transferred
         FROM public.sales_order_lines WHERE accounting_entity_id = $1 AND sales_order_id = $2::uuid`,
        [aeId, e3SalesOrderId]
      );
      const audits = await tx.query(
        `SELECT COUNT(*)::int AS count FROM public.audit_logs
         WHERE accounting_entity_id = $1 AND entity_id IN ($2::uuid, $3::uuid)`,
        [aeId, e3QuotationId, e3SalesOrderId]
      );
      return { quote: quote.rows[0], revisions: revisions.rows, order: order.rows[0], lines: lines.rows[0], auditCount: audits.rows[0]?.count ?? 0 };
    });
    assert.equal(e3QuotationProof.quote?.status, "converted");
    assert.equal(e3QuotationProof.quote?.current_revision_no, 2);
    assert.equal(e3QuotationProof.quote?.total, "5500");
    assert.equal(e3QuotationProof.revisions.length, 2);
    assert.equal(e3QuotationProof.revisions[0]?.status, "superseded");
    assert.equal(e3QuotationProof.revisions[1]?.status, "converted", "Accepted revision is marked converted once its sales order is created");
    assert.equal(e3QuotationProof.order?.status, "open");
    assert.equal(e3QuotationProof.lines?.count, 1);
    assert.equal(e3QuotationProof.lines?.transferred, 1, "Accepted quotation line must be atomically sourced into M08");
    assert.equal(e3QuotationProof.lines?.total, "5500");
    assert.ok(e3QuotationProof.auditCount >= 4, "M07 revision/send/accept/conversion must be audited");

    // M08: the converted order must be visible and selectable in the sales-orders register.
    await checkerPage.click('[data-testid="e3-tab-M08"]');
    await checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes("/sales-orders") && r.status() === 200);
    await checkerPage.waitForSelector('[data-testid="e3-select-row-' + e3SalesOrderId + '"]');

    // POS checkout requires an active journal and an open fiscal period; seed a real tenant journal before the UI flow.
    const e3PosJournalCode = "E3POS-" + e3Suffix;
    const e3PosJournalRes = await signedApiRequest(checkerAuth.idToken, "POST", "/journals", {
      code: e3PosJournalCode,
      name: "E3 Browser POS General Journal " + e3Suffix,
      journal_type: "general",
      is_active: true,
    });
    assert.equal(e3PosJournalRes.status, 201, "M09 must have a real active journal before checkout");
    const e3PosPrerequisites = await asOwner(aeId, async (tx) => {
      const journals = await tx.query(
        `SELECT id, code, is_active FROM public.journals
         WHERE accounting_entity_id = $1 AND code = $2 AND is_active = true`,
        [aeId, e3PosJournalCode]
      );
      const periods = await tx.query(
        `SELECT id, code, status FROM public.fiscal_periods
         WHERE accounting_entity_id = $1 AND status = 'open'
         ORDER BY start_date DESC`,
        [aeId]
      );
      return { journals: journals.rows, periods: periods.rows };
    });
    assert.equal(e3PosPrerequisites.journals.length, 1, "M09 active journal must be visible under mizan_app");
    assert.ok(e3PosPrerequisites.periods.length > 0, "M09 requires at least one open fiscal period under mizan_app");

    // M09: open a cash-backed POS session, checkout one FIFO item, then close at the exact counted amount.
    await checkerPage.click('[data-testid="e3-tab-M09"]');
    const e3SessionCode = "E3-POS-" + e3Suffix;
    await checkerPage.fill('[data-testid="e3-payload-M09-open"]', JSON.stringify({
      cash_account_id: accountsDb.cshSarId,
      site_id: siteId,
      session_code: e3SessionCode,
      currency_code: "SAR",
      opening_float_minor: "0",
    }));
    const [e3SessionCreateResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/pos/sessions")),
      checkerPage.click('[data-testid="e3-open-pos-session"]'),
    ]);
    assert.equal(e3SessionCreateResponse.status(), 201, "M09 open session must return 201");
    const e3SessionCreateBody = await e3SessionCreateResponse.json();
    const e3PosSessionId = e3SessionCreateBody.resource_id ?? e3SessionCreateBody.data?.id;
    assert.ok(e3PosSessionId, "M09 session must return a session ID");
    await checkerPage.waitForSelector('[data-testid="e3-select-row-' + e3PosSessionId + '"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes("/pos/orders") && r.status() === 200),
      checkerPage.click('[data-testid="e3-select-row-' + e3PosSessionId + '"]'),
    ]);
    await checkerPage.fill('[data-testid="e3-payload-M09-checkout"]', JSON.stringify({
      pos_session_id: e3PosSessionId,
      party_link_id: customerId,
      currency_code: "SAR",
      lines: [{
        item_id: e3StockItemId,
        warehouse_id: e3WarehouseId,
        qty_scaled: "100",
        unit_price_minor: "5000",
        tax_category: "exempt",
      }],
    }));
    const [e3PosCheckoutResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/pos/checkout")),
      checkerPage.click('[data-testid="e3-pos-checkout"]'),
    ]);
    const e3PosCheckoutBody = await e3PosCheckoutResponse.json();
    assert.equal(
      e3PosCheckoutResponse.status(),
      201,
      "M09 checkout must return 201; server response: " + JSON.stringify(e3PosCheckoutBody)
    );
    const e3PosOrderId = e3PosCheckoutBody.resource_id ?? e3PosCheckoutBody.data?.id;
    assert.ok(e3PosOrderId, "M09 checkout must return a POS order ID");
    await checkerPage.fill('[data-testid="e3-pos-closing-counted"]', "5000");
    const [e3SessionCloseResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/pos/sessions/" + e3PosSessionId + "/close")),
      checkerPage.click('[data-testid="e3-close-pos-session"]'),
    ]);
    assert.equal(e3SessionCloseResponse.status(), 200, "M09 close must return 200");

    const e3PosProof = await asOwner(aeId, async (tx) => {
      const session = await tx.query(
        `SELECT status, opening_float_minor::text AS opening_float_minor,
                closing_counted_minor::text AS closing_counted_minor, variance_minor::text AS variance_minor
         FROM public.pos_sessions WHERE accounting_entity_id = $1 AND id = $2::uuid`,
        [aeId, e3PosSessionId]
      );
      const journal = await tx.query(
        `SELECT code, is_active FROM public.journals
         WHERE accounting_entity_id = $1 AND code = $2`,
        [aeId, e3PosJournalCode]
      );
      const order = await tx.query(
        `SELECT status, grand_total_minor::text AS grand_total_minor, journal_entry_id
         FROM public.pos_orders WHERE accounting_entity_id = $1 AND id = $2::uuid`,
        [aeId, e3PosOrderId]
      );
      const stock = await tx.query(
        `SELECT COALESCE(SUM(quantity_scaled),0)::text AS on_hand
         FROM public.stock_movements
         WHERE accounting_entity_id = $1 AND warehouse_id = $2::uuid AND item_id = $3::uuid`,
        [aeId, e3WarehouseId, e3StockItemId]
      );
      const fifo = await tx.query(
        `SELECT COALESCE(SUM(remaining_qty_scaled),0)::text AS remaining
         FROM public.inventory_fifo_layers
         WHERE accounting_entity_id = $1 AND warehouse_id = $2::uuid AND item_id = $3::uuid`,
        [aeId, e3WarehouseId, e3StockItemId]
      );
      const gl = await tx.query(
        `SELECT COALESCE(SUM(amount_minor),0)::text AS balance
         FROM public.postings WHERE accounting_entity_id = $1 AND journal_entry_id = $2::uuid`,
        [aeId, order.rows[0]?.journal_entry_id]
      );
      const audits = await tx.query(
        `SELECT COUNT(*)::int AS count FROM public.audit_logs
         WHERE accounting_entity_id = $1 AND entity_id IN ($2::uuid, $3::uuid)`,
        [aeId, e3PosSessionId, e3PosOrderId]
      );
      return { session: session.rows[0], journal: journal.rows[0], order: order.rows[0], stock: stock.rows[0], fifo: fifo.rows[0], gl: gl.rows[0], auditCount: audits.rows[0]?.count ?? 0 };
    });
    assert.equal(e3PosProof.journal?.code, e3PosJournalCode);
    assert.equal(e3PosProof.journal?.is_active, true);
    assert.equal(e3PosProof.session?.status, "closed");
    assert.equal(e3PosProof.session?.closing_counted_minor, "5000");
    assert.equal(e3PosProof.session?.variance_minor, "0");
    assert.equal(e3PosProof.order?.status, "completed");
    assert.equal(e3PosProof.order?.grand_total_minor, "5000");
    assert.equal(e3PosProof.stock?.on_hand, "900", "POS movement ledger must net one unit out");
    assert.equal(e3PosProof.fifo?.remaining, "900", "FIFO valuation layers must decrement exactly one unit");
    assert.equal(e3PosProof.gl?.balance, "0", "POS checkout journal must balance to zero");
    assert.ok(e3PosProof.auditCount >= 2, "POS open/checkout/close must have audit events");

    // M11: select the converted order, pass its actual persisted line key, create delivery and reconcile stock/COGS.
    await checkerPage.click('[data-testid="e3-tab-M11"]');
    await checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes("/sales-orders") && r.status() === 200);
    await checkerPage.waitForSelector('[data-testid="e3-select-row-' + e3SalesOrderId + '"]');
    await checkerPage.click('[data-testid="e3-select-row-' + e3SalesOrderId + '"]');
    const e3SourceLine = await asOwner(aeId, async (tx) => {
      const line = await tx.query(
        `SELECT id, warehouse_id, qty_ordered_scaled::text AS qty_ordered_scaled
         FROM public.sales_order_lines WHERE accounting_entity_id = $1 AND sales_order_id = $2::uuid
         ORDER BY line_no LIMIT 1`,
        [aeId, e3SalesOrderId]
      );
      return line.rows[0] ?? null;
    });
    assert.ok(e3SourceLine?.id, "M11 must use a real persisted sales-order line ID");
    await checkerPage.fill('[data-testid="e3-payload-M11"]', JSON.stringify({
      sales_order_id: e3SalesOrderId,
      movement_date: "2026-04-23",
      reference_note: "E3 browser delivery " + e3Suffix,
      lines: [{
        sales_order_line_id: e3SourceLine.id,
        warehouse_id: e3SourceLine.warehouse_id,
        qty_delivered_scaled: "100",
      }],
    }));
    const [e3DeliveryResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/sales-deliveries")),
      checkerPage.click('[data-testid="e3-create-delivery"]'),
    ]);
    assert.equal(e3DeliveryResponse.status(), 201, "M11 delivery must return 201");
    const e3DeliveryBody = await e3DeliveryResponse.json();
    const e3DeliveryId = e3DeliveryBody.resource_id ?? e3DeliveryBody.data?.id;
    assert.ok(e3DeliveryId, "M11 delivery must return a delivery ID");
    const e3DeliveryProof = await asOwner(aeId, async (tx) => {
      const delivery = await tx.query(
        `SELECT id, status, journal_entry_id FROM public.sales_deliveries
         WHERE accounting_entity_id = $1 AND id = $2::uuid`,
        [aeId, e3DeliveryId]
      );
      const line = await tx.query(
        `SELECT qty_delivered_scaled::text AS quantity, total_cost_minor::text AS cost
         FROM public.sales_delivery_lines WHERE accounting_entity_id = $1 AND sales_delivery_id = $2::uuid`,
        [aeId, e3DeliveryId]
      );
      const orderLine = await tx.query(
        `SELECT sol.qty_ordered_scaled::text AS ordered,
                COALESCE(SUM(sdl.qty_delivered_scaled),0)::text AS delivered
         FROM public.sales_order_lines sol
         LEFT JOIN public.sales_delivery_lines sdl
           ON sdl.accounting_entity_id = sol.accounting_entity_id
          AND sdl.sales_order_line_id = sol.id
         LEFT JOIN public.sales_deliveries sd
           ON sd.accounting_entity_id = sdl.accounting_entity_id
          AND sd.id = sdl.sales_delivery_id
          AND sd.status = 'posted'
         WHERE sol.accounting_entity_id = $1 AND sol.id = $2::uuid
         GROUP BY sol.id`,
        [aeId, e3SourceLine.id]
      );
      const stock = await tx.query(
        `SELECT COALESCE(SUM(quantity_scaled),0)::text AS on_hand
         FROM public.stock_movements
         WHERE accounting_entity_id = $1 AND warehouse_id = $2::uuid AND item_id = $3::uuid`,
        [aeId, e3WarehouseId, e3StockItemId]
      );
      const fifo = await tx.query(
        `SELECT COALESCE(SUM(remaining_qty_scaled),0)::text AS remaining
         FROM public.inventory_fifo_layers
         WHERE accounting_entity_id = $1 AND warehouse_id = $2::uuid AND item_id = $3::uuid`,
        [aeId, e3WarehouseId, e3StockItemId]
      );
      const gl = await tx.query(
        `SELECT COALESCE(SUM(amount_minor),0)::text AS balance
         FROM public.postings WHERE accounting_entity_id = $1 AND journal_entry_id = $2::uuid`,
        [aeId, delivery.rows[0]?.journal_entry_id]
      );
      const audit = await tx.query(
        `SELECT COUNT(*)::int AS count FROM public.audit_logs WHERE accounting_entity_id = $1 AND entity_id = $2::uuid`,
        [aeId, e3DeliveryId]
      );
      return { delivery: delivery.rows[0], line: line.rows[0], orderLine: orderLine.rows[0], stock: stock.rows[0], fifo: fifo.rows[0], gl: gl.rows[0], auditCount: audit.rows[0]?.count ?? 0 };
    });
    assert.equal(e3DeliveryProof.delivery?.status, "posted");
    assert.equal(e3DeliveryProof.line?.quantity, "100");
    assert.equal(e3DeliveryProof.line?.cost, "1000");
    assert.equal(e3DeliveryProof.orderLine?.delivered, "100");
    assert.equal(e3DeliveryProof.stock?.on_hand, "800", "M11 stock movement ledger must net the delivered unit out");
    assert.equal(e3DeliveryProof.fifo?.remaining, "800", "M11 must consume the linked FIFO layer");
    assert.equal(e3DeliveryProof.gl?.balance, "0", "M11 delivery COGS journal must balance");
    assert.ok(e3DeliveryProof.auditCount >= 1, "M11 delivery must append an audit event");

    // M14: PO -> linked goods receipt -> inspect/accept/post -> three-way match -> approve -> supplier invoice post.
    await checkerPage.click('[data-testid="e3-tab-M14"]');
    const e3PurchaseOrderPayload = {
      party_link_id: e3SupplierId,
      order_date: "2026-04-24",
      currency_code: "SAR",
      grand_total_minor: "2000",
      lines: [{
        line_kind: "stock",
        description: "E3 PO-linked FIFO receipt " + e3Suffix,
        item_id: e3StockItemId,
        warehouse_id: e3WarehouseId,
        uom_id: e3UomId,
        qty_ordered_scaled: "200",
        unit_cost_minor: "1000",
      }],
    };
    await checkerPage.fill('[data-testid="e3-payload-M14"]', JSON.stringify(e3PurchaseOrderPayload));
    const [e3PoCreateResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/purchase-orders")),
      checkerPage.click('[data-testid="e3-create-purchase-order"]'),
    ]);
    assert.equal(e3PoCreateResponse.status(), 201, "M14 PO create must return 201");
    const e3PoCreateBody = await e3PoCreateResponse.json();
    const e3PurchaseOrderId = e3PoCreateBody.resource_id ?? e3PoCreateBody.data?.id;
    assert.ok(e3PurchaseOrderId, "M14 PO create must return a purchase-order ID");
    await checkerPage.waitForSelector('[data-testid="e3-select-row-' + e3PurchaseOrderId + '"]');
    await checkerPage.click('[data-testid="e3-select-row-' + e3PurchaseOrderId + '"]');
    await checkerPage.fill('[data-testid="e3-action-date"]', "2026-04-25");
    await checkerPage.fill('[data-testid="m14-supplier-invoice-reference"]', "E3-SI-" + e3Suffix);
    const e3GrPostResponsePromise = checkerPage.waitForResponse((r) =>
      r.request().method() === "POST" && /\/goods-receipts\/[^/]+\/post$/.test(new URL(r.url()).pathname)
    );
    const [e3GrCreateResponse, e3GrPostResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/goods-receipts")),
      e3GrPostResponsePromise,
      checkerPage.click('[data-testid="m14-create-post-gr"]'),
    ]).then(([created, posted]) => [created, posted]);
    assert.equal(e3GrCreateResponse.status(), 201, "M14 linked GR create must return 201");
    const e3GrPostBody = await e3GrPostResponse.json();
    const e3GrPostError = e3GrPostBody?.error ?? {};
    assert.equal(
      e3GrPostResponse.status(),
      200,
      "M14 goods receipt post must return 200; safe server error: " + JSON.stringify({
        code: e3GrPostError.code ?? null,
        message: e3GrPostError.message ? sanitizeDiagnosticText(e3GrPostError.message) : null,
        conflict_reason: e3GrPostError.conflict_reason ?? e3GrPostError.details?.conflict_reason ?? null,
        request_id: e3GrPostBody?.meta?.request_id ?? null,
        internal_diagnostic: diagnosticLogs
          .filter((entry) => entry.request_id === e3GrPostBody?.meta?.request_id)
          .map((entry) => ({
            error_class: entry.error_class,
            sqlstate: entry.sqlstate ?? null,
            constraint_name: entry.constraint_name ?? null,
            error_code: entry.error_code,
            http_status: entry.http_status,
            method: entry.method,
            route_path: entry.route_path,
          })),
      })
    );
    await checkerPage.waitForSelector('[data-testid="m14-gr-result"]');
    const e3M14Responses = [];
    const e3M14ResponseListener = (response) => {
      const url = new URL(response.url());
      if (url.pathname.includes("/supplier-invoices")) {
        e3M14Responses.push({ method: response.request().method(), path: url.pathname, status: response.status() });
      }
    };
    checkerPage.on("response", e3M14ResponseListener);
    await checkerPage.click('[data-testid="m14-create-post-supplier-invoice"]');
    await checkerPage.waitForSelector('[data-testid="m14-si-result"]', { timeout: 30000 });
    checkerPage.off("response", e3M14ResponseListener);
    assert.ok(e3M14Responses.some((r) => r.method === "POST" && r.path.endsWith("/supplier-invoices") && r.status === 201), "M14 must create supplier invoice draft");
    assert.ok(e3M14Responses.some((r) => r.method === "POST" && r.path.endsWith("/match") && r.status === 200), "M14 supplier invoice must pass three-way match");
    assert.ok(e3M14Responses.some((r) => r.method === "POST" && r.path.endsWith("/approve") && r.status === 200), "M14 supplier invoice must be approved");
    assert.ok(e3M14Responses.some((r) => r.method === "POST" && r.path.endsWith("/post") && r.status === 200), "M14 supplier invoice must post");

    const e3M14Proof = await asOwner(aeId, async (tx) => {
      const po = await tx.query(
        `SELECT status FROM public.purchase_orders WHERE accounting_entity_id = $1 AND id = $2::uuid`,
        [aeId, e3PurchaseOrderId]
      );
      const gr = await tx.query(
        `SELECT id, status, journal_entry_id FROM public.goods_receipts
         WHERE accounting_entity_id = $1 AND purchase_order_id = $2::uuid`,
        [aeId, e3PurchaseOrderId]
      );
      const si = await tx.query(
        `SELECT id, status, match_status, grand_total_minor::text AS total, journal_entry_id
         FROM public.supplier_invoices WHERE accounting_entity_id = $1 AND supplier_reference = $2`,
        [aeId, "E3-SI-" + e3Suffix]
      );
      const grni = await tx.query(
        `SELECT COALESCE(SUM(amount_minor),0)::text AS balance
         FROM public.postings
         WHERE accounting_entity_id = $1 AND account_id = $2::uuid
           AND journal_entry_id = ANY($3::uuid[])`,
        [aeId, grniAccId, [gr.rows[0]?.journal_entry_id, si.rows[0]?.journal_entry_id].filter(Boolean)]
      );
      const stock = await tx.query(
        `SELECT COALESCE(SUM(quantity_scaled),0)::text AS on_hand
         FROM public.stock_movements
         WHERE accounting_entity_id = $1 AND warehouse_id = $2::uuid AND item_id = $3::uuid`,
        [aeId, e3WarehouseId, e3StockItemId]
      );
      const fifo = await tx.query(
        `SELECT COALESCE(SUM(remaining_qty_scaled),0)::text AS remaining
         FROM public.inventory_fifo_layers
         WHERE accounting_entity_id = $1 AND warehouse_id = $2::uuid AND item_id = $3::uuid`,
        [aeId, e3WarehouseId, e3StockItemId]
      );
      const audits = await tx.query(
        `SELECT COUNT(*)::int AS count FROM public.audit_logs
         WHERE accounting_entity_id = $1 AND entity_id IN ($2::uuid, $3::uuid, $4::uuid)`,
        [aeId, e3PurchaseOrderId, gr.rows[0]?.id, si.rows[0]?.id]
      );
      return { po: po.rows[0], gr: gr.rows[0] ?? null, si: si.rows[0] ?? null, grni: grni.rows[0], stock: stock.rows[0], fifo: fifo.rows[0], auditCount: audits.rows[0]?.count ?? 0 };
    });
    assert.ok(["received", "partially_received"].includes(e3M14Proof.po?.status), "M14 PO must advance only after linked receipt");
    assert.equal(e3M14Proof.gr?.status, "posted");
    assert.equal(e3M14Proof.si?.status, "posted");
    assert.equal(e3M14Proof.si?.match_status, "matched");
    assert.equal(e3M14Proof.si?.total, "2000");
    assert.equal(e3M14Proof.grni?.balance, "0", "GRNI must reconcile to zero after matched supplier invoice posting");
    assert.equal(e3M14Proof.stock?.on_hand, "1000", "M14 receipt must restore the two units issued by POS and delivery");
    assert.equal(e3M14Proof.fifo?.remaining, "1000", "M14 posted GR must create a FIFO layer for the received quantity");
    assert.ok(e3M14Proof.auditCount >= 5, "M14 PO/GR/match/approve/post must be audited");
    console.log("E3_M07_M08_M09_M11_M14_BROWSER_E2E=PASS (Chromium quotations/revisions/conversion, POS session checkout/close, sales delivery, PO->GR->supplier invoice, balanced GL, inventory reconciliation, audit)");

    const sinvRes = await signedApiRequest(makerAuth.idToken, "POST", "/sales-invoices", {
      party_id: customerId,
      fiscal_period_id: aprilPeriodId,
      site_id: siteId,
      issue_date: "2026-04-01",
      due_date: "2026-04-30",
      currency_code: "SAR",
      exchange_rate: "1.000000",
      lines: [
        {
          item_id: svcItemId,
          description: "Annual Enterprise License",
          quantity_scaled: "100",
          unit_scale: 2,
          unit_price_minor: "2000000",
          tax_category: "exempt",
        },
      ],
    });
    assert.equal(sinvRes.status, 201, `M13 source sales invoice rejected: HTTP ${sinvRes.status} ${JSON.stringify(sinvRes.json)}`);
    const sinvDraftId = sinvRes.json.resource_id;
    const sinvPostRes = await signedApiRequest(
      makerAuth.idToken,
      "POST",
      `/sales-invoices/${sinvDraftId}/post`,
      { confirm_post: true }
    );
    assert.equal(sinvPostRes.status, 200);
    const sinvId = sinvPostRes.json.resource_id;

    // E3 M13 — real Chromium -> REST -> PostgreSQL: canonical recurring payload, run-due draft creation and M28 installment settlement.
    const m13TemplateCode = "E3-REC-" + randomUUID().slice(0, 8).toUpperCase();
    const m13DocumentPayload = {
      party_id: customerId,
      fiscal_period_id: aprilPeriodId,
      site_id: siteId,
      issue_date: "2026-04-01",
      due_date: "2026-04-30",
      currency_code: "SAR",
      exchange_rate: "1.000000",
      lines: [{
        item_id: svcItemId,
        description: "Recurring monthly enterprise license",
        quantity_scaled: "100",
        unit_scale: 2,
        unit_price_minor: "250000",
        tax_category: "exempt",
      }],
    };
    // Checker created CSH-SAR in a separate session; refresh Maker's authoritative entity context before M13 settlement.
    await syncPageToTab(makerPage, "nav-commercial");
    await makerPage.waitForSelector('[data-testid="commercial-tab-recurring"]');
    await Promise.all([
      makerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes("/api/v1/entities/" + aeId + "/recurring-templates") && r.status() === 200),
      makerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes("/api/v1/entities/" + aeId + "/installment-schedules") && r.status() === 200),
      makerPage.click('[data-testid="commercial-tab-recurring"]'),
    ]);
    await makerPage.waitForSelector('[data-testid="m13-recurring-workspace"]');
    await makerPage.waitForFunction((cashAccountId) =>
      Array.from(document.querySelectorAll('[data-testid="m13-settlement-account"] option'))
        .some((option) => option.value === cashAccountId),
      accountsDb.cshSarId
    );
    await makerPage.fill('[data-testid="m13-template-code"]', m13TemplateCode);
    await makerPage.fill('[data-testid="m13-next-run-date"]', "2026-04-15");
    await makerPage.fill('[data-testid="m13-template-amount"]', "250000");
    await makerPage.fill('[data-testid="m13-document-payload"]', JSON.stringify(m13DocumentPayload));
    const [m13TemplateResponse] = await Promise.all([
      makerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/api/v1/entities/" + aeId + "/recurring-templates")),
      makerPage.click('[data-testid="m13-template-submit"]'),
    ]);
    assert.equal(m13TemplateResponse.status(), 201, "M13 canonical recurring template create must return 201");
    await makerPage.waitForFunction((code) =>
      [...document.querySelectorAll('[data-testid="m13-template-row"]')].some((row) => row.textContent?.includes(code)),
      m13TemplateCode
    );

    await makerPage.fill('[data-testid="m13-run-due-date"]', "2026-04-15");
    const [m13RunDueResponse] = await Promise.all([
      makerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/api/v1/entities/" + aeId + "/recurring-templates/run-due")),
      makerPage.click('[data-testid="m13-run-due"]'),
    ]);
    assert.equal(m13RunDueResponse.status(), 200, "M13 run-due must return 200");
    const m13RunDueBody = await m13RunDueResponse.json();
    assert.equal(m13RunDueBody?.data?.claimed, 1, "M13 run-due must claim the one scheduled template");
    const m13Generated = m13RunDueBody?.data?.results?.find((row) => row.status === "created");
    assert.ok(m13Generated?.document_id, "M13 run-due must create a real sales invoice draft");
    const m13GeneratedDraft = await asOwner(aeId, async (tx) => {
      const template = await tx.query(
        "SELECT id, document_payload->>'party_id' AS payload_party_id, document_payload->>'currency_code' AS payload_currency FROM public.recurring_templates WHERE accounting_entity_id = $1 AND template_code = $2",
        [aeId, m13TemplateCode]
      );
      const invoice = await tx.query(
        "SELECT id, status, issue_date::text AS issue_date, grand_total_minor::text AS grand_total_minor FROM public.sales_invoices WHERE accounting_entity_id = $1 AND id = $2::uuid",
        [aeId, m13Generated.document_id]
      );
      const run = await tx.query(
        "SELECT status, generated_document_table, generated_document_id FROM public.recurring_template_runs WHERE accounting_entity_id = $1 AND template_id = $2::uuid AND scheduled_date = '2026-04-15'::date",
        [aeId, template.rows[0]?.id ?? randomUUID()]
      );
      return { template: template.rows[0] ?? null, invoice: invoice.rows[0] ?? null, run: run.rows[0] ?? null };
    });
    assert.equal(m13GeneratedDraft.template?.payload_party_id, customerId, "Canonical document_payload must persist the customer ID");
    assert.equal(m13GeneratedDraft.template?.payload_currency, "SAR");
    assert.equal(m13GeneratedDraft.invoice?.status, "draft", "Recurring invoice must be created as a draft, not auto-posted");
    assert.equal(m13GeneratedDraft.invoice?.issue_date, "2026-04-15");
    assert.equal(m13GeneratedDraft.invoice?.grand_total_minor, "250000");
    assert.equal(m13GeneratedDraft.run?.status, "created");
    assert.equal(m13GeneratedDraft.run?.generated_document_id, m13Generated.document_id);

    await makerPage.fill('[data-testid="m13-source-id"]', sinvId);
    await makerPage.fill('[data-testid="m13-installment-no"]', "1");
    await makerPage.fill('[data-testid="m13-due-date"]', "2026-04-20");
    await makerPage.fill('[data-testid="m13-installment-amount"]', "500000");
    const [m13ScheduleResponse] = await Promise.all([
      makerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/api/v1/entities/" + aeId + "/installment-schedules") && r.status() === 201),
      makerPage.click('[data-testid="m13-installment-submit"]'),
    ]);
    const m13ScheduleBody = await m13ScheduleResponse.json();
    const m13ScheduleId = m13ScheduleBody.resource_id;
    assert.ok(m13ScheduleId, "M13 installment create must return a resource id");
    await makerPage.waitForFunction((id) =>
      Boolean(document.querySelector('[data-testid="m13-installment-row"][data-schedule-id="' + id + '"]')),
      m13ScheduleId
    );

    await makerPage.selectOption('[data-testid="m13-settlement-period"]', aprilPeriodId);
    await makerPage.fill('[data-testid="m13-settlement-date"]', "2026-04-20");
    await makerPage.selectOption('[data-testid="m13-settlement-account-type"]', "cash");
    await makerPage.selectOption('[data-testid="m13-settlement-account"]', accountsDb.cshSarId);
    await makerPage.selectOption('[data-testid="m13-payment-method"]', "cash");
    await makerPage.fill('[data-testid="m13-settlement-amount"]', "100000");
    const [m13PaymentResponse] = await Promise.all([
      makerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/api/v1/entities/" + aeId + "/installment-schedules/" + m13ScheduleId + "/pay")),
      makerPage.getByTestId("m13-settle-" + m13ScheduleId).click(),
    ]);
    assert.equal(m13PaymentResponse.status(), 201, "M13 M28-linked installment settlement must return 201");
    const m13PaymentBody = await m13PaymentResponse.json();
    assert.equal(m13PaymentBody?.data?.status, "allocated");
    assert.equal(m13PaymentBody?.data?.m28_document_table, "cash_receipts");
    assert.ok(m13PaymentBody?.data?.m28_document_id, "M13 settlement must return the posted M28 receipt ID");

    await makerPage.reload({ waitUntil: "networkidle" });
    if ((await makerPage.locator('[data-testid="auth-email-input"]').count()) > 0) {
      await signInAndSync(makerPage, makerEmail);
    } else {
      await makerPage.waitForSelector('[data-testid="auth-signed-in"]');
    }
    await syncPageToTab(makerPage, "nav-commercial");
    await makerPage.click('[data-testid="commercial-tab-recurring"]');
    await makerPage.waitForSelector('[data-testid="m13-recurring-workspace"]');
    const m13Persisted = await asOwner(aeId, async (tx) => {
      const template = await tx.query(
        "SELECT id, template_code, amount_minor::text AS amount_minor, cadence, document_payload->>'party_id' AS payload_party_id FROM public.recurring_templates WHERE accounting_entity_id = $1 AND template_code = $2",
        [aeId, m13TemplateCode]
      );
      const schedule = await tx.query(
        "SELECT id, source_id, amount_due_minor::text AS amount_due_minor, amount_paid_minor::text AS amount_paid_minor, status FROM public.installment_schedules WHERE accounting_entity_id = $1 AND id = $2::uuid",
        [aeId, m13ScheduleId]
      );
      const link = await tx.query(
        "SELECT m28_document_table, m28_document_id, amount_minor::text AS amount_minor, status FROM public.installment_m28_links WHERE accounting_entity_id = $1 AND schedule_id = $2::uuid",
        [aeId, m13ScheduleId]
      );
      const receipt = await tx.query(
        "SELECT r.id, r.journal_entry_id, r.amount_minor::text AS amount_minor, EXISTS (SELECT 1 FROM public.document_state_events e WHERE e.accounting_entity_id = r.accounting_entity_id AND e.entity_table = 'cash_receipts' AND e.entity_id = r.id AND e.to_state = 'posted') AS posted FROM public.cash_receipts r WHERE r.accounting_entity_id = $1 AND r.id = $2::uuid",
        [aeId, m13PaymentBody.data.m28_document_id]
      );
      const audits = await tx.query(
        "SELECT COUNT(*)::int AS count FROM public.audit_logs WHERE accounting_entity_id = $1 AND entity_id IN ($2::uuid, $3::uuid)",
        [aeId, m13ScheduleId, m13PaymentBody.data.m28_document_id]
      );
      return { template: template.rows[0] ?? null, schedule: schedule.rows[0] ?? null, link: link.rows[0] ?? null, receipt: receipt.rows[0] ?? null, auditCount: audits.rows[0]?.count ?? 0 };
    });
    assert.equal(m13Persisted.template?.template_code, m13TemplateCode);
    assert.equal(m13Persisted.template?.amount_minor, "250000");
    assert.equal(m13Persisted.template?.payload_party_id, customerId);
    assert.equal(m13Persisted.schedule?.source_id, sinvId);
    assert.equal(m13Persisted.schedule?.amount_due_minor, "500000");
    assert.equal(m13Persisted.schedule?.amount_paid_minor, "100000", "M28 allocation must increase installment paid amount");
    assert.equal(m13Persisted.schedule?.status, "partial");
    assert.equal(m13Persisted.link?.m28_document_table, "cash_receipts");
    assert.equal(m13Persisted.link?.m28_document_id, m13PaymentBody.data.m28_document_id);
    assert.equal(m13Persisted.link?.amount_minor, "100000");
    assert.equal(m13Persisted.link?.status, "allocated");
    assert.ok(m13Persisted.receipt?.journal_entry_id, "Posted M28 cash receipt must link to its immutable journal entry");
    assert.equal(m13Persisted.receipt?.posted, true, "M28 posted state must be present in append-only document_state_events");
    assert.equal(m13Persisted.receipt?.amount_minor, "100000");
    assert.ok(m13Persisted.auditCount >= 2, "Recurring/schedule/M28 actions must be audited");
    await makerPage.waitForSelector('[data-testid="m13-installment-row"][data-schedule-id="' + m13ScheduleId + '"]');
    await makerPage.waitForFunction((id) => {
      const row = document.querySelector('[data-testid="m13-installment-row"][data-schedule-id="' + id + '"]');
      return row?.getAttribute("data-amount-paid-minor") === "100000"
        && row.getAttribute("data-status") === "partial"
        && row.querySelector("td:nth-child(5)")?.textContent?.trim() === "1,000.00 SAR";
    }, m13ScheduleId);
    console.log("E3_M13_RECURRING_INSTALLMENTS_BROWSER_E2E=PASS (Chromium canonical payload, run-due draft invoice, M28 receipt/post/allocation, PostgreSQL persistence, audit, reload)");


    // E3 M56 — Chromium backup creation, AES-256-GCM checksum verification, non-destructive restore check, audit and reload.
    await syncPageToTab(checkerPage, "nav-commercial");
    await checkerPage.waitForSelector('[data-testid="commercial-tab-e3-operations"]');
    await checkerPage.click('[data-testid="commercial-tab-e3-operations"]');
    await checkerPage.waitForSelector('[data-testid="e3-operational-workspace"]');
    await checkerPage.click('[data-testid="e3-tab-M56"]');
    await checkerPage.waitForSelector('[data-testid="m56-create-backup"]');
    const [m56CreateResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/api/v1/entities/" + aeId + "/backup-jobs")),
      checkerPage.click('[data-testid="m56-create-backup"]'),
    ]);
    assert.equal(m56CreateResponse.status(), 201, "M56 encrypted backup create must return 201");
    const m56CreateBody = await m56CreateResponse.json();
    const m56JobId = m56CreateBody.resource_id ?? m56CreateBody.data?.id;
    assert.ok(m56JobId, "M56 backup create must return a job ID");
    await checkerPage.waitForSelector('[data-testid="m56-backup-detail"]');
    await checkerPage.waitForSelector('[data-testid="m56-verify-restore"]');
    const m56Created = await asOwner(aeId, async (tx) => {
      const job = await tx.query(
        "SELECT id, status, encryption_alg, checksum_sha256, sha256_hex, iv_b64, auth_tag_b64, ciphertext_b64, verification_status FROM public.backup_jobs WHERE accounting_entity_id = $1 AND id = $2::uuid",
        [aeId, m56JobId]
      );
      const audits = await tx.query(
        "SELECT COUNT(*)::int AS count FROM public.audit_logs WHERE accounting_entity_id = $1 AND entity_id = $2::uuid",
        [aeId, m56JobId]
      );
      return { job: job.rows[0] ?? null, auditCount: audits.rows[0]?.count ?? 0 };
    });
    assert.equal(m56Created.job?.status, "completed");
    assert.equal(m56Created.job?.encryption_alg, "aes-256-gcm");
    assert.match(m56Created.job?.checksum_sha256 ?? m56Created.job?.sha256_hex ?? "", /^[0-9a-f]{64}$/i);
    assert.ok(m56Created.job?.iv_b64 && m56Created.job?.auth_tag_b64 && m56Created.job?.ciphertext_b64, "M56 must persist AES-GCM IV, auth tag and ciphertext");
    assert.equal(m56Created.job?.verification_status, "unverified");
    assert.equal(m56Created.auditCount, 1, "Backup creation must append export.audit evidence");
    const [m56VerifyResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/api/v1/entities/" + aeId + "/backup-jobs/" + m56JobId + "/verify-restore")),
      checkerPage.click('[data-testid="m56-verify-restore"]'),
    ]);
    assert.equal(m56VerifyResponse.status(), 200, "M56 non-destructive verify-restore must return 200");
    const m56VerifyBody = await m56VerifyResponse.json();
    assert.equal(m56VerifyBody?.data?.verification_status, "verified");
    assert.equal(m56VerifyBody?.data?.verification_error_code, null);
    await checkerPage.waitForFunction((sha) =>
      document.querySelector('[data-testid="m56-backup-detail"]')?.textContent?.includes(sha) === true,
      m56Created.job.checksum_sha256 ?? m56Created.job.sha256_hex
    );
    const visibleM56 = await checkerPage.locator('[data-testid="m56-backup-detail"]').innerText();
    assert.ok(!visibleM56.includes("ciphertext_b64") && !visibleM56.includes("auth_tag_b64"), "M56 UI must not expose ciphertext or encryption secrets");
    await checkerPage.reload({ waitUntil: "networkidle" });
    if ((await checkerPage.locator('[data-testid="auth-email-input"]').count()) > 0) {
      await signInAndSync(checkerPage, checkerEmail);
    } else {
      await checkerPage.waitForSelector('[data-testid="auth-signed-in"]');
    }
    await syncPageToTab(checkerPage, "nav-commercial");
    await checkerPage.click('[data-testid="commercial-tab-e3-operations"]');
    await checkerPage.waitForSelector('[data-testid="e3-operational-workspace"]');
    await checkerPage.click('[data-testid="e3-tab-M56"]');
    await checkerPage.waitForSelector('[data-testid="m56-backup-detail"]');
    const m56Verified = await asOwner(aeId, async (tx) => {
      const job = await tx.query(
        "SELECT status, verification_status, verified_at_utc, checksum_sha256, encryption_alg FROM public.backup_jobs WHERE accounting_entity_id = $1 AND id = $2::uuid",
        [aeId, m56JobId]
      );
      const audits = await tx.query(
        "SELECT COUNT(*)::int AS count FROM public.audit_logs WHERE accounting_entity_id = $1 AND entity_id = $2::uuid",
        [aeId, m56JobId]
      );
      return { job: job.rows[0] ?? null, auditCount: audits.rows[0]?.count ?? 0 };
    });
    assert.equal(m56Verified.job?.status, "completed");
    assert.equal(m56Verified.job?.verification_status, "verified");
    assert.ok(m56Verified.job?.verified_at_utc, "M56 verification timestamp must persist");
    assert.equal(m56Verified.job?.encryption_alg, "aes-256-gcm");
    assert.equal(m56Verified.job?.checksum_sha256 ?? m56Created.job?.checksum_sha256, m56Created.job?.checksum_sha256 ?? m56Created.job?.sha256_hex);
    assert.ok(m56Verified.auditCount >= 2, "Backup creation and verify-restore must both be audited");
    assert.ok((await checkerPage.locator('[data-testid="m56-backup-detail"]').innerText()).includes(m56Created.job.checksum_sha256 ?? m56Created.job.sha256_hex));
    console.log("E3_M56_BACKUP_BROWSER_E2E=PASS (Chromium create, AES-256-GCM persisted ciphertext, SHA-256, verify-restore, audit, sanitized UI, reload)");

    const crRes = await signedApiRequest(makerAuth.idToken, "POST", "/cash-receipts", {
      party_id: customerId,
      fiscal_period_id: aprilPeriodId,
      site_id: siteId,
      receipt_date: "2026-04-01",
      currency_code: "SAR",
      exchange_rate: "1.000000",
      // M13 already settled 100000 of this invoice into CSH-SAR, so the remaining 1900000 is received here.
      amount_minor: "1900000",
      cash_account_id: accountsDb.cshSarId,
      reference: "OPEN-DEP-01",
    });
    assert.equal(crRes.status, 201);
    const crPostRes = await signedApiRequest(
      makerAuth.idToken,
      "POST",
      `/cash-receipts/${crRes.json.resource_id}/post`,
      { confirm_post: true }
    );
    assert.equal(crPostRes.status, 200);
    assert.equal(
      (
        await signedApiRequest(makerAuth.idToken, "POST", "/allocations", {
          cash_receipt_id: crPostRes.json.resource_id,
          allocations: [{ sales_invoice_id: sinvId, allocated_minor: "1900000" }],
        })
      ).status,
      201
    );

    // 4) Treasury Transfers (Dual-Leg, Cross-Currency with Realized FX Gain, and Independent Reversal)
    await syncPageToTab(makerPage, "nav-treasury");
    await makerPage.click('[data-testid="treasury-tab-transfers"]');

    // 4a. Cash SAR -> Bank SAR: 1,500,000 minor on 2026-04-01 (CSH-SAR = 500,000, BNK-SAR = 1,500,000)
    await makerPage.selectOption('[data-testid="transfer-period-select"]', aprilPeriodId);
    await makerPage.fill('[data-testid="transfer-date-input"]', "2026-04-01");
    await makerPage.selectOption('[data-testid="transfer-from-select"]', `cash:${accountsDb.cshSarId}`);
    await makerPage.selectOption('[data-testid="transfer-to-select"]', `bank:${accountsDb.bnkSarId}`);
    await makerPage.fill('[data-testid="transfer-from-amount-input"]', "1500000");
    await makerPage.fill('[data-testid="transfer-ref-input"]', "CASH-DEP-01");
    await waitBatch3Mutation(makerPage, "/treasury-transfers", 201, () =>
      makerPage.click('[data-testid="submit-transfer-btn"]')
    );

    // 4b. Bank SAR -> Bank EUR: 400,000 SAR @ 1.000000 -> 100,000 EUR @ 4.000000 on 2026-04-02 (BNK-SAR = 1,100,000, BNK-EUR = +100,000 EUR)
    await makerPage.fill('[data-testid="transfer-date-input"]', "2026-04-02");
    await makerPage.selectOption('[data-testid="transfer-from-select"]', `bank:${accountsDb.bnkSarId}`);
    await makerPage.selectOption('[data-testid="transfer-to-select"]', `bank:${accountsDb.bnkEurId}`);
    await makerPage.fill('[data-testid="transfer-from-amount-input"]', "400000");
    await makerPage.fill('[data-testid="transfer-from-rate-input"]', "1.000000");
    await makerPage.fill('[data-testid="transfer-to-amount-input"]', "100000");
    await makerPage.fill('[data-testid="transfer-to-rate-input"]', "4.000000");
    await makerPage.fill('[data-testid="transfer-ref-input"]', "FUND-EUR-01");
    await waitBatch3Mutation(makerPage, "/treasury-transfers", 201, () =>
      makerPage.click('[data-testid="submit-transfer-btn"]')
    );

    // 4c. Cross-currency Bank EUR -> Bank SAR: 50,000 EUR @ 4.100000 (205,000 SAR) -> 210,000 SAR @ 1.000000 (Realized FX Gain = +5,000 SAR)
    await makerPage.fill('[data-testid="transfer-date-input"]', "2026-04-05");
    await makerPage.selectOption('[data-testid="transfer-from-select"]', `bank:${accountsDb.bnkEurId}`);
    await makerPage.selectOption('[data-testid="transfer-to-select"]', `bank:${accountsDb.bnkSarId}`);
    await makerPage.fill('[data-testid="transfer-from-amount-input"]', "50000");
    await makerPage.fill('[data-testid="transfer-from-rate-input"]', "4.100000");
    await makerPage.fill('[data-testid="transfer-to-amount-input"]', "210000");
    await makerPage.fill('[data-testid="transfer-to-rate-input"]', "1.000000");
    await makerPage.fill('[data-testid="transfer-ref-input"]', "WIRE-FX-01");
    await waitBatch3Mutation(makerPage, "/treasury-transfers", 201, () =>
      makerPage.click('[data-testid="submit-transfer-btn"]')
    );

    // 4d. Same-currency Cash -> Bank 10,000 on 2026-04-06 then reverse independently (net 0)
    await makerPage.fill('[data-testid="transfer-date-input"]', "2026-04-06");
    await makerPage.selectOption('[data-testid="transfer-from-select"]', `cash:${accountsDb.cshSarId}`);
    await makerPage.selectOption('[data-testid="transfer-to-select"]', `bank:${accountsDb.bnkSarId}`);
    await makerPage.fill('[data-testid="transfer-from-amount-input"]', "10000");
    await makerPage.fill('[data-testid="transfer-from-rate-input"]', "1.000000");
    await makerPage.fill('[data-testid="transfer-ref-input"]', "REV-SLIP-01");
    await waitBatch3Mutation(makerPage, "/treasury-transfers", 201, () =>
      makerPage.click('[data-testid="submit-transfer-btn"]')
    );

    const revTargetTransfer = await asOwner(aeId, (tx) =>
      tx.query(
        `SELECT document_number FROM public.treasury_transfers
         WHERE accounting_entity_id = $1 AND reference = 'REV-SLIP-01' LIMIT 1`,
        [aeId]
      )
    );
    const revTransferDoc = revTargetTransfer.rows[0].document_number;
    await waitBatch3Mutation(makerPage, "/reverse", 201, () =>
      makerPage.click(`[data-testid="reverse-transfer-${revTransferDoc}"]`)
    );

    // 5) Operating Expenses BEFORE Bank Recon Close (Recoverable vs Non-Recoverable Tax, Duplicate Warning, 403 Maker-Checker, Bank Reimbursement)
    await clickNavTestId(makerPage, "nav-expenses");
    await makerPage.selectOption('[data-testid="expense-period-select"]', aprilPeriodId);
    await makerPage.fill('[data-testid="expense-date-input"]', "2026-04-08");
    await makerPage.fill('[data-testid="expense-payee-input"]', "City Courier");
    await makerPage.selectOption('[data-testid="expense-source-select"]', "payable");
    await makerPage.selectOption('[data-testid="expense-currency-select"]', "SAR");
    await makerPage.fill('[data-testid="expense-rate-input"]', "1.000000");
    await makerPage.fill('[data-testid="expense-desc-input"]', "April Courier & Hospitality");

    // Line 0: Recoverable tax (10000 + 1500)
    await makerPage.selectOption('[data-testid="expense-line-account-0"]', expAccId);
    await makerPage.fill('[data-testid="expense-line-desc-0"]', "Express Delivery (Rec Tax)");
    await makerPage.fill('[data-testid="expense-line-ref-0"]', "REC-8801");
    await makerPage.fill('[data-testid="expense-line-amount-0"]', "10000");
    await makerPage.selectOption('[data-testid="expense-line-taxrate-0"]', recTaxRateId);
    await makerPage.fill('[data-testid="expense-line-tax-0"]', "1500");

    // Line 1: Non-Recoverable tax (20000 + 3000) -> 3000 capitalized into expense!
    await makerPage.click('[data-testid="expense-add-line-btn"]');
    await makerPage.selectOption('[data-testid="expense-line-account-1"]', expAccId);
    await makerPage.fill('[data-testid="expense-line-desc-1"]', "Client Catering (Non-Rec Tax)");
    await makerPage.fill('[data-testid="expense-line-ref-1"]', "REC-8802");
    await makerPage.fill('[data-testid="expense-line-amount-1"]', "20000");
    await makerPage.selectOption('[data-testid="expense-line-taxrate-1"]', nonRecTaxRateId);
    await makerPage.fill('[data-testid="expense-line-tax-1"]', "3000");

    await waitBatch3Mutation(makerPage, "/expenses", 201, () =>
      makerPage.click('[data-testid="create-expense-btn"]')
    );

    // Duplicate expense claim (same payee + date + net 30000) -> duplicate_warning_flag = true!
    await makerPage.fill('[data-testid="expense-payee-input"]', "City Courier");
    await makerPage.fill('[data-testid="expense-desc-input"]', "Duplicate Courier Attempt");
    await makerPage.selectOption('[data-testid="expense-line-account-0"]', expAccId);
    await makerPage.fill('[data-testid="expense-line-desc-0"]', "Combined Duplicate");
    await makerPage.fill('[data-testid="expense-line-amount-0"]', "30000");
    await makerPage.fill('[data-testid="expense-line-tax-0"]', "4500");
    await waitBatch3Mutation(makerPage, "/expenses", 201, () =>
      makerPage.click('[data-testid="create-expense-btn"]')
    );

    const expDb = await asOwner(aeId, (tx) =>
      tx.query(
        `SELECT id, document_number, duplicate_warning_flag
         FROM public.expenses
         WHERE accounting_entity_id = $1
         ORDER BY created_at_utc ASC`,
        [aeId]
      )
    );
    assert.equal(expDb.rows.length, 2);
    const expDoc = expDb.rows[0].document_number;
    const dupDoc = expDb.rows[1].document_number;
    assert.equal(expDb.rows[1].duplicate_warning_flag, true, "Duplicate claim MUST set duplicate_warning_flag=true");

    // Negative Maker-Checker check: Maker (accountant) self-approval MUST return 403!
    await waitBatch3Mutation(
      makerPage,
      "/transition",
      403,
      () => makerPage.click(`[data-testid="approve-expense-${expDoc}"]`),
      { expectRefresh: false }
    );

    // Checker rejects duplicate, approves & posts valid claim
    await syncPageToTab(checkerPage, "nav-expenses");
    await waitBatch3Mutation(checkerPage, "/transition", 200, () =>
      checkerPage.click(`[data-testid="reject-expense-${dupDoc}"]`)
    );
    await waitBatch3Mutation(checkerPage, "/transition", 200, () =>
      checkerPage.click(`[data-testid="approve-expense-${expDoc}"]`)
    );
    await waitBatch3Mutation(checkerPage, "/transition", 200, () =>
      checkerPage.click(`[data-testid="post-expense-${expDoc}"]`)
    );

    // Maker reimburses from BNK-SAR (-34,500 SAR -> BNK-SAR now 1,275,500 before bank fee)
    await syncPageToTab(makerPage, "nav-expenses");
    await makerPage.selectOption('[data-testid="reimburse-bank-select"]', accountsDb.bnkSarId);
    await waitBatch3Mutation(makerPage, "/reimburse", 201, () =>
      makerPage.click(`[data-testid="reimburse-expense-${expDoc}"]`)
    );

    // 6) Bank Statement Import (SHA-256 dup 409) + Session + Fee Adj (-2500 -> GL = 1,273,000, variance = 0) + Match/Unmatch/Rematch + Maker-Checker Close/Reopen
    await clickNavTestId(makerPage, "nav-treasury");
    await makerPage.click('[data-testid="treasury-tab-recon"]');

    const csvText = [
      "txn_date,description,amount_minor,reference",
      "2026-04-05,FX Wire Deposit,210000,WIRE-FX-01",
      "2026-04-07,Monthly Bank Fee,-2500,FEE-APR",
    ].join("\n");

    await makerPage.selectOption('[data-testid="import-bank-select"]', accountsDb.bnkSarId);
    await makerPage.fill('[data-testid="import-filename-input"]', "apr2026_sar.csv");
    await makerPage.fill('[data-testid="import-csv-textarea"]', csvText);
    await waitBatch3Mutation(makerPage, "/bank-reconciliations/imports", 201, () =>
      makerPage.click('[data-testid="import-statement-btn"]')
    );

    // Re-importing identical SHA-256 CSV MUST fail 409!
    await makerPage.fill('[data-testid="import-filename-input"]', "apr2026_sar_duplicate.csv");
    await waitBatch3Mutation(
      makerPage,
      "/bank-reconciliations/imports",
      409,
      () => makerPage.click('[data-testid="import-statement-btn"]'),
      { expectRefresh: false }
    );

    // Open recon session on BNK-SAR for 2026-04 (closing statement balance = 1,273,000 matches GL after 2,500 bank fee!)
    await makerPage.selectOption('[data-testid="recon-bank-select"]', accountsDb.bnkSarId);
    await makerPage.selectOption('[data-testid="recon-period-select"]', aprilPeriodId);
    await makerPage.fill('[data-testid="recon-start-input"]', "2026-04-01");
    await makerPage.fill('[data-testid="recon-end-input"]', "2026-04-30");
    await makerPage.fill('[data-testid="recon-open-bal-input"]', "0");
    await makerPage.fill('[data-testid="recon-close-bal-input"]', "1273000");
    await waitBatch3Mutation(makerPage, "/bank-reconciliations", 201, () =>
      makerPage.click('[data-testid="create-recon-session-btn"]')
    );

    const reconDb = await asOwner(aeId, (tx) =>
      tx.query(
        `SELECT id, document_number FROM public.bank_reconciliation_sessions
         WHERE accounting_entity_id = $1 ORDER BY created_at_utc DESC LIMIT 1`,
        [aeId]
      )
    );
    const reconSessionId = reconDb.rows[0].id;
    const reconDoc = reconDb.rows[0].document_number;

    await Promise.all([
      makerPage.waitForResponse((r) => r.url().includes(`/bank-reconciliations/${reconSessionId}`) && r.status() === 200),
      makerPage.click(`[data-testid="open-recon-detail-${reconDoc}"]`),
    ]);
    await makerPage.waitForSelector('[data-testid="recon-detail-status"]');

    // Post Bank Fee adjustment (-2500 Bank / +2500 Bank Charges)
    await makerPage.selectOption('[data-testid="recon-adj-type-select"]', "bank_fee");
    await makerPage.fill('[data-testid="recon-adj-amount-input"]', "2500");
    await makerPage.selectOption('[data-testid="recon-adj-offset-select"]', bankFeeExpId);
    await makerPage.fill('[data-testid="recon-adj-desc-input"]', "April monthly bank fee");
    await waitBatch3Mutation(
      makerPage,
      "/adjustments",
      201,
      () => makerPage.click('[data-testid="recon-adj-submit-btn"]'),
      { extraGetFragment: `/bank-reconciliations/${reconSessionId}` }
    );

    const stmtTable = makerPage.locator('div:has(> h4:text-matches("Statement Lines|بنود الكشف البنكي")) table');
    const glTable = makerPage.locator('div:has(> h4:text-matches("Ledger Bank Postings|قيود الأستاذ العام للبنك")) table');

    // Match 210000 -> Unmatch -> Rematch 210000
    await stmtTable.locator("tbody tr", { hasText: "FX Wire Deposit" }).click();
    await glTable.locator("tbody tr", { hasText: "210000" }).click();
    await makerPage.fill('[data-testid="recon-match-amount-input"]', "210000");
    await waitBatch3Mutation(
      makerPage,
      "/match",
      200,
      () => makerPage.click('[data-testid="recon-match-btn"]'),
      { extraGetFragment: `/bank-reconciliations/${reconSessionId}` }
    );

    await makerPage.waitForSelector('[data-testid^="recon-unmatch-"]');
    await waitBatch3Mutation(
      makerPage,
      "/unmatch",
      200,
      () => makerPage.locator('[data-testid^="recon-unmatch-"]').first().click(),
      { extraGetFragment: `/bank-reconciliations/${reconSessionId}` }
    );

    await stmtTable.locator("tbody tr", { hasText: "FX Wire Deposit" }).click();
    await glTable.locator("tbody tr", { hasText: "210000" }).click();
    await makerPage.fill('[data-testid="recon-match-amount-input"]', "210000");
    await waitBatch3Mutation(
      makerPage,
      "/match",
      200,
      () => makerPage.click('[data-testid="recon-match-btn"]'),
      { extraGetFragment: `/bank-reconciliations/${reconSessionId}` }
    );

    // Match -2500 fee line
    await stmtTable.locator("tbody tr", { hasText: "Monthly Bank Fee" }).click();
    await glTable.locator("tbody tr", { hasText: "-2500" }).click();
    await makerPage.fill('[data-testid="recon-match-amount-input"]', "2500");
    await waitBatch3Mutation(
      makerPage,
      "/match",
      200,
      () => makerPage.click('[data-testid="recon-match-btn"]'),
      { extraGetFragment: `/bank-reconciliations/${reconSessionId}` }
    );

    // Negative Maker-Checker check: Maker (session creator) cannot close self-created session -> 403!
    await waitBatch3Mutation(
      makerPage,
      "/transition",
      403,
      () => makerPage.click('[data-testid="recon-close-btn"]'),
      { expectRefresh: false }
    );

    // Checker reviews, closes, reopens, re-reviews, and re-closes with Variance = 0
    await syncPageToTab(checkerPage, "nav-treasury");
    await checkerPage.click('[data-testid="treasury-tab-recon"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.url().includes(`/bank-reconciliations/${reconSessionId}`) && r.status() === 200),
      checkerPage.click(`[data-testid="open-recon-detail-${reconDoc}"]`),
    ]);
    await waitBatch3Mutation(
      checkerPage,
      "/transition",
      200,
      () => checkerPage.click('[data-testid="recon-review-btn"]'),
      { extraGetFragment: `/bank-reconciliations/${reconSessionId}` }
    );
    await waitBatch3Mutation(
      checkerPage,
      "/transition",
      200,
      () => checkerPage.click('[data-testid="recon-close-btn"]'),
      { extraGetFragment: `/bank-reconciliations/${reconSessionId}` }
    );
    assert.match((await checkerPage.textContent('[data-testid="recon-detail-status"]'))?.trim() ?? "", /^closed$/i);

    await checkerPage.fill('[data-testid="recon-reopen-reason-input"]', "Verify audit reopen");
    await waitBatch3Mutation(
      checkerPage,
      "/transition",
      200,
      () => checkerPage.click('[data-testid="recon-reopen-btn"]'),
      { extraGetFragment: `/bank-reconciliations/${reconSessionId}` }
    );
    await waitBatch3Mutation(
      checkerPage,
      "/transition",
      200,
      () => checkerPage.click('[data-testid="recon-review-btn"]'),
      { extraGetFragment: `/bank-reconciliations/${reconSessionId}` }
    );
    await waitBatch3Mutation(
      checkerPage,
      "/transition",
      200,
      () => checkerPage.click('[data-testid="recon-close-btn"]'),
      { extraGetFragment: `/bank-reconciliations/${reconSessionId}` }
    );

    // 7) Fixed Assets, Deduplicated Capitalization (409 dup), April Depreciation (403 self-approve & 409 dup) & FA Recon
    await clickNavTestId(makerPage, "nav-assets");
    await makerPage.fill('[data-testid="fa-cat-code-input"]', "IT-EQ");
    await makerPage.fill('[data-testid="fa-cat-name-input"]', "IT & Servers");
    await makerPage.fill('[data-testid="fa-cat-life-input"]', "12");
    await makerPage.selectOption('[data-testid="fa-cat-asset-acc"]', faCostAccId);
    await makerPage.selectOption('[data-testid="fa-cat-accum-acc"]', faAccumAccId);
    await makerPage.selectOption('[data-testid="fa-cat-depr-acc"]', faDeprExpId);
    await makerPage.selectOption('[data-testid="fa-cat-disp-acc"]', faDispGlId);
    await waitBatch3Mutation(makerPage, "/fixed-assets/categories", 201, () =>
      makerPage.click('[data-testid="create-fa-cat-btn"]')
    );

    await makerPage.fill('[data-testid="fa-code-input"]', "FA-SRV-01");
    await makerPage.fill('[data-testid="fa-name-input"]', "Primary Core Server");
    await makerPage.fill('[data-testid="fa-acq-date-input"]', "2026-04-02");
    await makerPage.fill('[data-testid="fa-cost-input"]', "120000");
    await makerPage.fill('[data-testid="fa-salvage-input"]', "0");
    await makerPage.fill('[data-testid="fa-life-input"]', "12");
    await makerPage.selectOption('[data-testid="fa-source-type-select"]', "supplier_invoice_line");
    await makerPage.fill('[data-testid="fa-source-id-input"]', "PINV-LINE-100");
    await waitBatch3Mutation(makerPage, "/fixed-assets", 201, () =>
      makerPage.click('[data-testid="create-fa-btn"]')
    );

    // Duplicate capitalization source MUST return 409!
    await makerPage.fill('[data-testid="fa-code-input"]', "FA-SRV-DUP");
    await makerPage.fill('[data-testid="fa-name-input"]', "Duplicate Core Server");
    await makerPage.fill('[data-testid="fa-cost-input"]', "120000");
    await waitBatch3Mutation(
      makerPage,
      "/fixed-assets",
      409,
      () => makerPage.click('[data-testid="create-fa-btn"]'),
      { expectRefresh: false }
    );

    // Capitalize FA-SRV-01 from CSH-SAR in 2026-04
    await makerPage.selectOption('[data-testid="fa-cap-period-select"]', aprilPeriodId);
    await makerPage.selectOption('[data-testid="fa-cap-cash-select"]', accountsDb.cshSarId);
    await waitBatch3Mutation(makerPage, "/capitalize", 200, () =>
      makerPage.click('[data-testid="capitalize-fa-FA-SRV-01"]')
    );

    // Run April Depreciation (120000 / 12 = 10000)
    await makerPage.click('[data-testid="assets-tab-depreciation"]');
    await makerPage.selectOption('[data-testid="depr-period-select"]', aprilPeriodId);
    await makerPage.fill('[data-testid="depr-run-date-input"]', "2026-04-30");
    await waitBatch3Mutation(makerPage, "/depreciation-runs", 201, () =>
      makerPage.click('[data-testid="create-depr-run-btn"]')
    );

    const deprDb = await asOwner(aeId, (tx) =>
      tx.query(
        `SELECT id, document_number FROM public.depreciation_runs
         WHERE accounting_entity_id = $1 AND fiscal_period_id = $2 LIMIT 1`,
        [aeId, aprilPeriodId]
      )
    );
    const aprilDeprId = deprDb.rows[0].id;
    const aprilDeprDoc = deprDb.rows[0].document_number;

    // Self-approval on depreciation run MUST return 403!
    const selfApproveDepr = await signedApiRequest(makerAuth.idToken, "POST", `/depreciation-runs/${aprilDeprId}/transition`, {
      action: "approve",
    });
    assert.equal(selfApproveDepr.status, 403, "Maker self-approving depreciation run must fail 403");

    // Checker reviews, approves & posts April depreciation
    await syncPageToTab(checkerPage, "nav-assets");
    await checkerPage.click('[data-testid="assets-tab-depreciation"]');
    await waitBatch3Mutation(checkerPage, "/transition", 200, () =>
      checkerPage.click(`[data-testid="review-depr-${aprilDeprDoc}"]`)
    );
    await waitBatch3Mutation(checkerPage, "/transition", 200, () =>
      checkerPage.click(`[data-testid="approve-depr-${aprilDeprDoc}"]`)
    );
    await waitBatch3Mutation(checkerPage, "/transition", 200, () =>
      checkerPage.click(`[data-testid="post-depr-${aprilDeprDoc}"]`)
    );

    const faReconVarText = (await checkerPage.textContent('[data-testid="fa-reconciliation-variance"]'))?.trim() ?? "";
    assert.equal(faReconVarText, "0", `Expected FA reconciliation variance to be "0", got: ${faReconVarText}`);

    // Duplicate period depreciation MUST return 409!
    await syncPageToTab(makerPage, "nav-assets");
    await makerPage.click('[data-testid="assets-tab-depreciation"]');
    await makerPage.selectOption('[data-testid="depr-period-select"]', aprilPeriodId);
    await makerPage.fill('[data-testid="depr-run-date-input"]', "2026-04-30");
    await waitBatch3Mutation(
      makerPage,
      "/depreciation-runs",
      409,
      () => makerPage.click('[data-testid="create-depr-run-btn"]'),
      { expectRefresh: false }
    );

    // 8) April FX Rate Proposal (Maker-Checker) & Monetary-Only Revaluation (50,000 EUR @ 4.20 = 210,000 vs carrying 195,000 -> +15,000)
    await clickNavTestId(makerPage, "nav-fx");
    await makerPage.selectOption('[data-testid="fx-from-currency-select"]', "EUR");
    await makerPage.fill('[data-testid="fx-effective-date-input"]', "2026-04-30");
    await makerPage.fill('[data-testid="fx-rate-input"]', "4.200000");
    await makerPage.fill('[data-testid="fx-source-input"]', "SAMA Closing Spot");
    await waitBatch3Mutation(makerPage, "/exchange-rate-proposals", 201, () =>
      makerPage.click('[data-testid="submit-fx-proposal-btn"]')
    );

    const fxProp1Db = await asOwner(aeId, (tx) =>
      tx.query(
        `SELECT document_number FROM public.exchange_rate_proposals
         WHERE accounting_entity_id = $1 ORDER BY proposed_at_utc DESC LIMIT 1`,
        [aeId]
      )
    );
    const aprilFxPropDoc = fxProp1Db.rows[0].document_number;

    await syncPageToTab(checkerPage, "nav-fx");
    await waitBatch3Mutation(checkerPage, "/review", 200, () =>
      checkerPage.click(`[data-testid="approve-fx-${aprilFxPropDoc}"]`)
    );

    await syncPageToTab(makerPage, "nav-fx");
    await makerPage.selectOption('[data-testid="fx-reval-period-select"]', aprilPeriodId);
    await makerPage.fill('[data-testid="fx-reval-date-input"]', "2026-04-30");
    await waitBatch3Mutation(makerPage, "/fx-revaluations", 201, () =>
      makerPage.click('[data-testid="create-fx-reval-btn"]')
    );

    const fxBatch1Db = await asOwner(aeId, (tx) =>
      tx.query(
        `SELECT id, document_number, total_gain_loss_base_minor::text AS gl_minor
         FROM public.fx_revaluation_batches WHERE accounting_entity_id = $1 AND fiscal_period_id = $2 LIMIT 1`,
        [aeId, aprilPeriodId]
      )
    );
    const aprilFxBatchDoc = fxBatch1Db.rows[0].document_number;
    assert.equal(fxBatch1Db.rows[0].gl_minor, "15000", "500 EUR revalued @ 4.200000 = 210000 vs carrying 195000 => +15000 SAR");

    await syncPageToTab(checkerPage, "nav-fx");
    await waitBatch3Mutation(checkerPage, "/transition", 200, () =>
      checkerPage.click(`[data-testid="review-fx-batch-${aprilFxBatchDoc}"]`)
    );
    await waitBatch3Mutation(checkerPage, "/transition", 200, () =>
      checkerPage.click(`[data-testid="approve-fx-batch-${aprilFxBatchDoc}"]`)
    );
    await waitBatch3Mutation(checkerPage, "/transition", 200, () =>
      checkerPage.click(`[data-testid="post-fx-batch-${aprilFxBatchDoc}"]`)
    );

    // 8b) Real Browser E2E — Wave E2 M01 General Ledger (Manual JE Post -> Linked Reversal)
    await syncPageToTab(checkerPage, "nav-ledger");
    await checkerPage.waitForSelector('[data-testid="journal-line-account-0"]');
    await checkerPage.selectOption('[data-testid="journal-line-account-0"]', { index: 1 });
    await checkerPage.selectOption('[data-testid="journal-line-account-1"]', { index: 2 });
    await checkerPage.fill("#journal-entry-date", "2026-04-15");
    await checkerPage.fill("#journal-entry-description", "E2 M01 Manual JE E2E");
    await checkerPage.fill("#journal-line-debit-0", "1000");
    await checkerPage.fill("#journal-line-credit-1", "1000");
    const [m01PostRes] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/journal-entries`) && !r.url().includes("/reverse") && r.status() === 201),
      checkerPage.click('[data-testid="journal-post-submit-btn"]'),
    ]);
    const m01Json = await m01PostRes.json();
    const postedJeId = m01Json?.resource_id ?? m01Json?.data?.id;
    assert.ok(postedJeId, "M01 manual JE post must return entry id");
    await checkerPage.waitForSelector(`[data-testid="journal-reverse-btn-${postedJeId}"]`);
    await checkerPage.click(`[data-testid="journal-reverse-btn-${postedJeId}"]`);
    await checkerPage.waitForSelector('[data-testid="reversal-reason-input"]');
    // Keep reversal date inside the seeded April 2026 period and after the original JE date.
    await checkerPage.fill('[data-testid="reversal-date-input"]', "2026-04-16");
    await checkerPage.fill('[data-testid="reversal-reason-input"]', "E2 M01 Reversal E2E");
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/journal-entries/${postedJeId}/reverse`) && r.status() === 201),
      checkerPage.click('[data-testid="confirm-reversal-submit-btn"]'),
    ]);

    // 9) April Period Checklist -> Close -> 409 JE Blocked -> Reopen Request -> Checker Reopen -> Re-close -> 403 Non-Owner Lock -> Owner Lock -> 409 Locked Reopen
    await syncPageToTab(makerPage, "nav-period_close");
    await Promise.all([
      makerPage.waitForResponse((r) => r.url().includes(`/fiscal-periods/${aprilPeriodId}/close-preview`) && r.status() === 200),
      makerPage.click('[data-testid="preview-close-2026-04"]'),
    ]);
    await makerPage.waitForSelector('[data-testid="period-close-checklist-card"]');
    const checklistText = await makerPage.textContent('[data-testid="period-close-checklist-card"]');
    assert.ok(checklistText?.includes("READY TO CLOSE"), `Expected 2026-04 checklist READY TO CLOSE, got: ${checklistText}`);

    await Promise.all([
      makerPage.waitForResponse((r) => r.url().includes(`/fiscal-periods/${aprilPeriodId}/close`) && r.status() === 201),
      makerPage.waitForResponse((r) => r.url().includes(`/fiscal-periods/${aprilPeriodId}/close-preview`) && r.status() === 200),
      makerPage.click('[data-testid="close-period-2026-04"]'),
    ]);
    assert.match((await makerPage.textContent('[data-testid="period-status-2026-04"]'))?.trim() ?? "", /^closed$/i);

    // Posting into closed period MUST fail with 409 PERIOD_CLOSED
    const postClosedRes = await signedApiRequest(makerAuth.idToken, "POST", "/journal-entries", {
      fiscal_period_id: aprilPeriodId,
      entry_date: "2026-04-15",
      description: "Blocked closed-period entry",
      lines: [
        { account_id: cashGlId, currency_code: "SAR", amount_minor: "100", exchange_rate: "1.000000" },
        { account_id: revAccId, currency_code: "SAR", amount_minor: "-100", exchange_rate: "1.000000" },
      ],
    });
    assert.equal(postClosedRes.status, 409, "Posting JE into closed period must fail 409");

    // Maker requests reopen -> Checker approves reopen -> Maker re-closes
    await makerPage.fill('[data-testid="period-reopen-reason-input"]', "Verify audited period reopen");
    await waitBatch3Mutation(makerPage, "/reopen-requests", 201, () =>
      makerPage.click('[data-testid="request-reopen-2026-04"]')
    );

    await syncPageToTab(checkerPage, "nav-period_close");
    await checkerPage.fill('[data-testid="period-reopen-reason-input"]', "Approved audited reopen");
    await waitBatch3Mutation(checkerPage, "/reopen", 200, () =>
      checkerPage.click('[data-testid="approve-reopen-2026-04"]')
    );
    assert.match((await checkerPage.textContent('[data-testid="period-status-2026-04"]'))?.trim() ?? "", /^open$/i);

    await syncPageToTab(makerPage, "nav-period_close");
    await Promise.all([
      makerPage.waitForResponse((r) => r.url().includes(`/fiscal-periods/${aprilPeriodId}/close`) && r.status() === 201),
      makerPage.waitForResponse((r) => r.url().includes(`/fiscal-periods/${aprilPeriodId}/close-preview`) && r.status() === 200),
      makerPage.click('[data-testid="close-period-2026-04"]'),
    ]);

    // Non-owner lock MUST fail 403
    const nonOwnerLock = await signedApiRequest(makerAuth.idToken, "POST", `/fiscal-periods/${aprilPeriodId}/lock`, {
      confirm_lock: true,
    });
    assert.equal(nonOwnerLock.status, 403);

    // Owner locks 2026-04 permanently
    await syncPageToTab(checkerPage, "nav-period_close");
    await waitBatch3Mutation(checkerPage, "/lock", 200, () =>
      checkerPage.click('[data-testid="lock-period-2026-04"]')
    );
    assert.match((await checkerPage.textContent('[data-testid="period-status-2026-04"]'))?.trim() ?? "", /^locked$/i);

    const reopenLocked = await signedApiRequest(checkerAuth.idToken, "POST", `/fiscal-periods/${aprilPeriodId}/reopen`, {
      reason: "Attempt locked reopen",
    });
    assert.equal(reopenLocked.status, 409, "Locked period cannot be reopened even by Owner");

    // 10) May 2026: Dispose Asset (Gain +10,000, Dup Disposal 409) + May FX Proposal & Reval + May Annual Close
    await syncPageToTab(makerPage, "nav-assets");
    await makerPage.selectOption('[data-testid="fa-cap-period-select"]', mayPeriodId);
    await makerPage.selectOption('[data-testid="fa-disp-bank-select"]', accountsDb.bnkSarId);
    await makerPage.fill('[data-testid="fa-disp-proceeds-input"]', "120000");
    await waitBatch3Mutation(makerPage, "/dispose", 201, () =>
      makerPage.click('[data-testid="dispose-fa-FA-SRV-01"]')
    );

    const fa1Row = await asOwner(aeId, (tx) =>
      tx.query(`SELECT id, status FROM public.fixed_assets WHERE accounting_entity_id = $1 AND asset_code = 'FA-SRV-01'`, [aeId])
    );
    assert.equal(fa1Row.rows[0].status, "disposed");
    const dupDispose = await signedApiRequest(makerAuth.idToken, "POST", `/fixed-assets/${fa1Row.rows[0].id}/dispose`, {
      fiscal_period_id: mayPeriodId,
      disposal_date: "2026-05-31",
      disposal_type: "scrap",
      currency_code: "SAR",
      exchange_rate: "1.000000",
      proceeds_minor: "0",
    });
    assert.equal(dupDispose.status, 409, "Double disposal of FA-SRV-01 must fail 409");

    // May FX rate proposal + revaluation batch (required by period close checklist for non-zero BNK-EUR!)
    await clickNavTestId(makerPage, "nav-fx");
    await makerPage.selectOption('[data-testid="fx-from-currency-select"]', "EUR");
    await makerPage.fill('[data-testid="fx-effective-date-input"]', "2026-05-31");
    await makerPage.fill('[data-testid="fx-rate-input"]', "4.250000");
    await makerPage.fill('[data-testid="fx-source-input"]', "May SAMA Closing");
    await waitBatch3Mutation(makerPage, "/exchange-rate-proposals", 201, () =>
      makerPage.click('[data-testid="submit-fx-proposal-btn"]')
    );

    const fxProp2Db = await asOwner(aeId, (tx) =>
      tx.query(
        `SELECT id, document_number FROM public.exchange_rate_proposals
         WHERE accounting_entity_id = $1 ORDER BY proposed_at_utc DESC LIMIT 1`,
        [aeId]
      )
    );
    const mayFxPropId = fxProp2Db.rows[0].id;
    const mayFxPropDoc = fxProp2Db.rows[0].document_number;

    // Real Browser E2E — M45 Unified Approvals Inbox:
    //   1) Accountant (lacks approval.approve) -> 403 FORBIDDEN (RBAC guard)
    //   2) Admin Maker (has approval.approve) submits approval_instances & attempts self-approve -> 409 SELF_APPROVAL_FORBIDDEN
    //   3) Checker (distinct Owner) approves via real Browser UI -> Reload Persistence -> PG verification
    const rawSignedPost = async (idToken, subPath, payload, wireBody = payload) => {
      const fullPath = `/api/v1/entities/${aeId}${subPath}`;
      const { requestHash } = hashMod.computeCanonicalRequestHash({
        method: "POST",
        path: fullPath,
        accountingEntityId: aeId,
        payload,
      });
      const res = await fetch(`${apiBaseUrl}${fullPath}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${idToken}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `b3-e2e-m45-${randomUUID()}`,
          "X-Request-Hash": requestHash,
        },
        body: JSON.stringify(wireBody),
      });
      const json = await res.json().catch(() => ({}));
      return { status: res.status, json };
    };

    const m45RbacDenyRes = await rawSignedPost(makerAuth.idToken, `/approvals/${mayFxPropId}/decide`, {
      decision: "approve",
    });
    assert.equal(m45RbacDenyRes.status, 403, "Accountant lacking approval.approve must fail 403 on M45 decide");

    const m45SubmitRes = await rawSignedPost(adminMakerAuth.idToken, "/approvals/submit", {
      document_type: "exchange_rate_proposal",
      document_id: mayFxPropId,
      note: "Admin Maker M45 approval submission",
    });
    assert.equal(m45SubmitRes.status, 201, `Admin Maker submitting approval must succeed 201, got ${JSON.stringify(m45SubmitRes.json)}`);
    const m45ApprovalId = String(m45SubmitRes.json?.data?.id ?? "");
    assert.ok(m45ApprovalId.length > 0, "Expected non-empty approval_instances id from POST /approvals/submit");

    const m45SelfApproveRes = await rawSignedPost(adminMakerAuth.idToken, `/approvals/${m45ApprovalId}/decide`, {
      decision: "approve",
      note: "Attempt self-approval by admin maker",
    });
    assert.equal(
      m45SelfApproveRes.status,
      409,
      `Maker with approval.approve self-approving must fail 409, got ${m45SelfApproveRes.status}: ${JSON.stringify(m45SelfApproveRes.json)}`
    );
    assert.equal(
      m45SelfApproveRes.json?.error?.details?.conflict_reason,
      "SELF_APPROVAL_FORBIDDEN",
      `Expected conflict_reason=SELF_APPROVAL_FORBIDDEN, got ${JSON.stringify(m45SelfApproveRes.json)}`
    );

    const m45PendingCheck = await asOwner(aeId, async (tx) => {
      const appRes = await tx.query(
        `SELECT status, maker_user_id, checker_user_id
         FROM public.approval_instances
         WHERE accounting_entity_id = $1 AND id = $2::uuid`,
        [aeId, m45ApprovalId]
      );
      const audRes = await tx.query(
        `SELECT count(*)::int AS cnt
         FROM public.audit_logs
         WHERE accounting_entity_id = $1 AND entity_table = 'approval_instances' AND entity_id = $2::uuid AND action = 'approval.approved'`,
        [aeId, m45ApprovalId]
      );
      return { row: appRes.rows[0] ?? null, approvedAudits: audRes.rows[0]?.cnt ?? 0 };
    });
    assert.equal(m45PendingCheck.row?.status, "pending", "Approval must remain pending after 409 SELF_APPROVAL_FORBIDDEN");
    assert.equal(m45PendingCheck.row?.maker_user_id, adminMakerId, "Approval maker_user_id must match adminMakerId");
    assert.equal(m45PendingCheck.row?.checker_user_id, null, "checker_user_id must remain NULL after 409 SELF_APPROVAL_FORBIDDEN");
    assert.equal(m45PendingCheck.approvedAudits, 0, "No approval.approved audit event may exist before Checker approves");

    await syncPageToTab(checkerPage, "nav-governance");
    await checkerPage.waitForSelector('[data-testid="governance-tab-approvals"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/approvals`) && r.status() === 200),
      checkerPage.click('[data-testid="governance-tab-approvals"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="approvals-inbox-view"]');
    await checkerPage.waitForFunction(() => (document.querySelector('[data-testid="approvals-inbox-view"]')?.textContent ?? "").includes("صندوق الاعتمادات الموحّد"));
    await checkerPage.waitForSelector(`[data-testid="approval-open-${m45ApprovalId}"]`);
    await checkerPage.click(`[data-testid="approval-open-${m45ApprovalId}"]`);
    await checkerPage.waitForSelector('[data-testid="approval-detail-card"]');
    await checkerPage.fill('[data-testid="approval-decision-note"]', "M45 E2E approved May closing FX rate");
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/approvals/${m45ApprovalId}/decide`) && r.status() === 200),
      checkerPage.click('[data-testid="approval-approve-btn"]'),
    ]);
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await clickNavTestId(checkerPage, "nav-governance");
    await checkerPage.waitForSelector('[data-testid="governance-tab-approvals"]');
    await checkerPage.click('[data-testid="governance-tab-approvals"]');
    await checkerPage.waitForSelector('[data-testid="approvals-filter-approved"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/approvals`) && r.url().includes("status=approved") && r.status() === 200),
      checkerPage.click('[data-testid="approvals-filter-approved"]'),
    ]);

    await checkerPage.waitForFunction(
      (docNum) => (document.querySelector('[data-testid="approvals-inbox-view"]')?.textContent ?? "").includes(docNum),
      mayFxPropDoc
    );

    // M50 — Multi-stage approval workflow management and real two-stage browser lifecycle.
    const m50WorkflowCode = `M50-E2E-${suffix}`;
    await syncPageToTab(checkerPage, "nav-governance");
    await checkerPage.waitForSelector('[data-testid="governance-tab-workflows"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().endsWith("/approval-workflows") && r.status() === 200),
      checkerPage.click('[data-testid="governance-tab-workflows"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="approval-workflows-view"]');
    assert.ok((await checkerPage.textContent('[data-testid="approval-workflows-view"]'))?.includes("إدارة سلاسل الاعتماد متعددة المراحل"));
    await checkerPage.getByTestId("locale-toggle-btn").click();
    await checkerPage.waitForFunction(() => (document.querySelector('[data-testid="approval-workflows-view"]')?.textContent ?? "").includes("Multi-stage approval workflows"));
    await checkerPage.getByTestId("approval-workflow-code").fill(m50WorkflowCode);
    await checkerPage.locator('[data-testid="approval-workflows-view"] select').nth(0).selectOption("exchange_rate_proposal");
    await checkerPage.locator('[data-testid="approval-workflows-view"] input').nth(1).fill("0");
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/approval-workflows") && r.status() === 201),
      checkerPage.getByTestId("approval-workflow-save").click(),
    ]);
    const m50WorkflowRow = checkerPage.locator('[data-testid^="approval-workflow-row-"]').filter({ hasText: m50WorkflowCode });
    await m50WorkflowRow.waitFor();
    await checkerPage.once("dialog", (dialog) => dialog.accept());
    const [m50ActivateResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/activate")),
      m50WorkflowRow.getByTestId("approval-workflow-activate").click(),
    ]);
    assert.equal(m50ActivateResponse.status(), 200, `M50 activate failed: ${await m50ActivateResponse.text()}`);
    await checkerPage.waitForFunction((code) => {
      const row = [...document.querySelectorAll('[data-testid^="approval-workflow-row-"]')].find((el) => el.textContent?.includes(code));
      return Boolean(row?.textContent?.includes("Active"));
    }, m50WorkflowCode);

    // Seed a fresh pending proposal authored by the accountant; Admin Maker submits the approval chain.
    const m50ProposalId = randomUUID();
    const m50ProposalDoc = `FXP-M50-${suffix}`;
    // The proposal's from_currency has an FK to the entity's currencies; only SAR and EUR are seeded above.
    await adminExec.query(
      `INSERT INTO public.currencies (accounting_entity_id, code, name, symbol, minor_unit_scale, display_scale, is_base)
       VALUES ($1, 'USD', 'US Dollar', '$', 2, 2, false) ON CONFLICT (accounting_entity_id, code) DO NOTHING`,
      [aeId]
    );
    await adminExec.query(
      `INSERT INTO public.exchange_rate_proposals (
         id, accounting_entity_id, document_number, from_currency, to_currency,
         effective_date, proposed_rate, source, status, proposed_by_user_id, proposed_by_name,
         idempotency_key, request_hash
       ) VALUES ($1,$2,$3,'USD','SAR','2026-05-31',3.760000,'manual','pending',$4,'Tariq Batch3 Maker',$5,$6)`,
      [m50ProposalId, aeId, m50ProposalDoc, makerId, `m50-e2e-${suffix}`, "d".repeat(64)]
    );
    const m50Before = await asOwner(aeId, (tx) => tx.query(
      `SELECT
         (SELECT count(*)::int FROM public.exchange_rates WHERE accounting_entity_id=$1) AS rates,
         (SELECT count(*)::int FROM public.journal_entries WHERE accounting_entity_id=$1) AS journals,
         (SELECT count(*)::int FROM public.postings WHERE accounting_entity_id=$1) AS postings`, [aeId]));
    const m50Submit = await rawSignedPost(adminMakerAuth.idToken, "/approvals/submit", {
      document_type: "exchange_rate_proposal",
      document_id: m50ProposalId,
      note: "M50 two-stage browser E2E",
    });
    assert.equal(m50Submit.status, 201, `M50 submit failed: ${JSON.stringify(m50Submit.json)}`);
    const m50StageOneId = String(m50Submit.json?.data?.id ?? "");
    assert.ok(m50StageOneId.length > 0);

    await syncPageToTab(checkerPage, "nav-governance");
    await checkerPage.waitForSelector('[data-testid="governance-tab-approvals"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes("/approvals") && r.status() === 200),
      checkerPage.click('[data-testid="governance-tab-approvals"]'),
    ]);
    await checkerPage.waitForSelector(`[data-testid="approval-open-${m50StageOneId}"]`);
    await checkerPage.getByTestId(`approval-open-${m50StageOneId}`).click();
    await checkerPage.waitForSelector('[data-testid="approval-detail-card"]');
    assert.match(await checkerPage.textContent('[data-testid="approval-stage-progress"]') ?? "", /1\s*\/\s*2/);
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/approvals/${m50StageOneId}/decide`) && r.status() === 200),
      checkerPage.getByTestId("approval-approve-btn").click(),
    ]);
    const m50RowsAfterStageOne = await asOwner(aeId, (tx) =>
      tx.query(
        `SELECT id, status, step_order, chain_id FROM public.approval_instances
         WHERE accounting_entity_id=$1 AND entity_id=$2::uuid ORDER BY step_order`,
        [aeId, m50ProposalId]
      )
    );
    assert.equal(m50RowsAfterStageOne.rows.length, 2, "M50 must atomically create the next pending stage");
    assert.equal(m50RowsAfterStageOne.rows[0].status, "approved");
    assert.equal(m50RowsAfterStageOne.rows[1].status, "pending");
    const m50StageTwoId = String(m50RowsAfterStageOne.rows[1].id);
    const m50ChainId = String(m50RowsAfterStageOne.rows[0].chain_id);
    const m50InterimEffects = await asOwner(aeId, (tx) =>
      tx.query(
        `SELECT
           (SELECT count(*)::int FROM public.exchange_rates WHERE accounting_entity_id=$1) AS rates,
           (SELECT count(*)::int FROM public.journal_entries WHERE accounting_entity_id=$1) AS journals,
           (SELECT count(*)::int FROM public.postings WHERE accounting_entity_id=$1) AS postings`,
        [aeId]
      )
    );
    assert.equal(m50InterimEffects.rows[0].rates, m50Before.rows[0].rates, "Intermediate stage must not append an exchange-rate revision");
    assert.equal(m50InterimEffects.rows[0].journals, m50Before.rows[0].journals);
    assert.equal(m50InterimEffects.rows[0].postings, m50Before.rows[0].postings);

    // P0-2 direct review must fail even though the workflow is still active.
    const m50BypassPayload = { decision: "approved", review_note: "Attempt direct P0-2 bypass" };
    const m50DirectBypass = await rawSignedPost(adminMakerAuth.idToken, `/exchange-rate-proposals/${m50ProposalId}/review`, m50BypassPayload, {
      command_id: randomUUID(),
      execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
      schema_version: 1,
      payload: m50BypassPayload,
    });
    assert.equal(m50DirectBypass.status, 409, JSON.stringify(m50DirectBypass.json));
    assert.match(JSON.stringify(m50DirectBypass.json), /M50_DIRECT_PATH_BLOCKED/);

    // Deactivate for new requests and disable the feature flag; this must not release the existing chain.
    await syncPageToTab(checkerPage, "nav-governance");
    await checkerPage.getByTestId("governance-tab-workflows").click();
    await checkerPage.waitForSelector(`[data-testid^="approval-workflow-row-"]`);
    const m50ActiveRow = checkerPage.locator('[data-testid^="approval-workflow-row-"]').filter({ hasText: m50WorkflowCode });
    await checkerPage.once("dialog", (dialog) => dialog.accept());
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/deactivate") && r.status() === 200),
      m50ActiveRow.getByTestId("approval-workflow-deactivate").click(),
    ]);
    await adminExec.query(
      `UPDATE public.accounting_entities SET feature_flags=COALESCE(feature_flags,'{}'::jsonb)||'{"approval_workflows_enabled":false}'::jsonb WHERE id=$1`,
      [aeId]
    );

    // Promote the seeded operator to a second admin for this isolated test stage, then restore its role.
    await adminExec.query(
      `UPDATE public.accounting_entity_memberships SET role_code='admin' WHERE accounting_entity_id=$1 AND principal_id=$2`,
      [aeId, operatorId]
    );
    await operatorPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(operatorPage, operatorEmail);
    await clickNavTestId(operatorPage, "nav-governance");
    await operatorPage.waitForSelector('[data-testid="governance-tab-approvals"]');
    await operatorPage.click('[data-testid="governance-tab-approvals"]');
    await operatorPage.waitForSelector(`[data-testid="approval-open-${m50StageTwoId}"]`);
    await operatorPage.getByTestId(`approval-open-${m50StageTwoId}`).click();
    await operatorPage.waitForSelector('[data-testid="approval-stage-progress"]');
    await operatorPage.getByTestId("locale-toggle-btn").click();
    await operatorPage.waitForFunction(() => (document.querySelector('[data-testid="approval-stage-progress"]')?.textContent ?? "").includes("Approval workflow progress"));
    const m50ProgressText = await operatorPage.textContent('[data-testid="approval-stage-progress"]');
    assert.match(m50ProgressText ?? "", /2\s*\/\s*2/);
    assert.match(m50ProgressText ?? "", /Salma Batch3 Checker/);
    await Promise.all([
      operatorPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/approvals/${m50StageTwoId}/decide`) && r.status() === 200),
      operatorPage.getByTestId("approval-approve-btn").click(),
    ]);
    await operatorPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(operatorPage, operatorEmail);
    await clickNavTestId(operatorPage, "nav-governance");
    await operatorPage.waitForSelector('[data-testid="governance-tab-approvals"]');
    await operatorPage.click('[data-testid="governance-tab-approvals"]');
    await operatorPage.waitForSelector('[data-testid="approvals-filter-approved"]');
    await Promise.all([
      operatorPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes("/approvals") && r.url().includes("status=approved") && r.status() === 200),
      operatorPage.getByTestId("approvals-filter-approved").click(),
    ]);
    await operatorPage.waitForFunction((docNum) =>
      (document.querySelector('[data-testid="approvals-inbox-view"]')?.textContent ?? "").includes(docNum), m50ProposalDoc);

    const m50Final = await asOwner(aeId, async (tx) => {
      const proposal = await tx.query(
        `SELECT status, approved_exchange_rate_id FROM public.exchange_rate_proposals WHERE id=$1::uuid`, [m50ProposalId]);
      const stages = await tx.query(
        `SELECT status, step_order, checker_user_id FROM public.approval_instances WHERE accounting_entity_id=$1 AND chain_id=$2::uuid ORDER BY step_order`,
        [aeId, m50ChainId]);
      const audit = await tx.query(
        `SELECT count(*)::int AS cnt FROM public.audit_logs a JOIN public.approval_instances ai ON ai.id=a.entity_id
         WHERE ai.accounting_entity_id=$1 AND ai.chain_id=$2::uuid AND a.action='approval.approved'`, [aeId,m50ChainId]);
      const rate = proposal.rows[0]?.approved_exchange_rate_id
        ? await tx.query(`SELECT count(*)::int AS cnt FROM public.exchange_rates WHERE id=$1::uuid`,[proposal.rows[0].approved_exchange_rate_id])
        : {rows:[{cnt:0}]};
      return {proposal:proposal.rows[0],stages:stages.rows,audit:audit.rows[0],rate:rate.rows[0]};
    });
    assert.equal(m50Final.proposal.status,"approved");
    assert.ok(m50Final.proposal.approved_exchange_rate_id);
    assert.deepEqual(m50Final.stages.map((row)=>row.status),["approved","approved"]);
    assert.equal(m50Final.stages[0].checker_user_id,checkerId);
    assert.equal(m50Final.stages[1].checker_user_id,operatorId);
    assert.equal(m50Final.audit.cnt,2);
    assert.equal(m50Final.rate.cnt,1,"M50 final stage must append exactly one exchange-rate revision");
    await adminExec.query(
      `UPDATE public.accounting_entity_memberships SET role_code='operator' WHERE accounting_entity_id=$1 AND principal_id=$2`,
      [aeId, operatorId]
    );
    await operatorPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(operatorPage, operatorEmail, { fiscalPeriodStatus: 403 });

    console.log("M50_MULTI_STAGE_APPROVAL_BROWSER_E2E=PASS (workflow CRUD/activate/deactivate, stage progress, atomic next-stage, direct P0-2 guard, in-flight snapshot, final effect once, reload/signInAndSync)");

    await syncPageToTab(makerPage, "nav-fx");
    await makerPage.selectOption('[data-testid="fx-reval-period-select"]', mayPeriodId);
    await makerPage.fill('[data-testid="fx-reval-date-input"]', "2026-05-31");
    await waitBatch3Mutation(makerPage, "/fx-revaluations", 201, () =>
      makerPage.click('[data-testid="create-fx-reval-btn"]')
    );

    const fxBatch2Db = await asOwner(aeId, (tx) =>
      tx.query(
        `SELECT document_number FROM public.fx_revaluation_batches
         WHERE accounting_entity_id = $1 AND fiscal_period_id = $2 LIMIT 1`,
        [aeId, mayPeriodId]
      )
    );
    const mayFxBatchDoc = fxBatch2Db.rows[0].document_number;

    await syncPageToTab(checkerPage, "nav-fx");
    await waitBatch3Mutation(checkerPage, "/transition", 200, () =>
      checkerPage.click(`[data-testid="review-fx-batch-${mayFxBatchDoc}"]`)
    );
    await waitBatch3Mutation(checkerPage, "/transition", 200, () =>
      checkerPage.click(`[data-testid="approve-fx-batch-${mayFxBatchDoc}"]`)
    );
    await waitBatch3Mutation(checkerPage, "/transition", 200, () =>
      checkerPage.click(`[data-testid="post-fx-batch-${mayFxBatchDoc}"]`)
    );

    // Annual Close on 2026-05
    await clickNavTestId(checkerPage, "nav-period_close");
    await Promise.all([
      checkerPage.waitForResponse((r) => r.url().includes(`/fiscal-periods/${mayPeriodId}/close-preview`) && r.status() === 200),
      checkerPage.click('[data-testid="preview-close-2026-05"]'),
    ]);
    const mayChecklistText = await checkerPage.textContent('[data-testid="period-close-checklist-card"]');
    assert.ok(mayChecklistText?.includes("READY TO CLOSE"), `Expected 2026-05 checklist READY TO CLOSE, got: ${mayChecklistText}`);

    await waitBatch3Mutation(checkerPage, "/annual-close", 201, () =>
      checkerPage.click('[data-testid="annual-close-2026-05"]')
    );
    assert.match((await checkerPage.textContent('[data-testid="period-status-2026-05"]'))?.trim() ?? "", /^closed$/i);

    // 11) Core Financial Reports + Audited CSV Export + Browser Reload + Subledger Reconciliation + Direct PG Integrity Checks
    await clickNavTestId(checkerPage, "nav-reports");
    await checkerPage.fill('[data-testid="report-start-date"]', "2026-04-01");
    await checkerPage.fill('[data-testid="report-end-date"]', "2026-05-31");

    await checkerPage.click('[data-testid="report-tab-trial_balance"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.url().includes("/reports/trial-balance/extended") && r.status() === 200),
      checkerPage.click('[data-testid="run-report-btn"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="report-tb-section"]');
    const tbStatus = (await checkerPage.textContent('[data-testid="report-tb-balance-status"]'))?.trim() ?? (await checkerPage.textContent('[data-testid="report-tb-section"]')) ?? "";
    assert.ok(tbStatus.includes("BALANCED") && !tbStatus.includes("UNBALANCED"), `Expected TB BALANCED, got: ${tbStatus}`);

    await checkerPage.click('[data-testid="report-tab-income_statement"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.url().includes("/reports/income-statement") && r.status() === 200),
      checkerPage.click('[data-testid="run-report-btn"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="report-is-section"]');

    await checkerPage.click('[data-testid="report-tab-balance_sheet"]');
    await checkerPage.fill('[data-testid="report-asof-date"]', "2026-05-31");
    await Promise.all([
      checkerPage.waitForResponse((r) => r.url().includes("/reports/balance-sheet") && r.status() === 200),
      checkerPage.click('[data-testid="run-report-btn"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="report-bs-section"]');
    const bsStatus = (await checkerPage.textContent('[data-testid="report-bs-balance-status"]'))?.trim() ?? (await checkerPage.textContent('[data-testid="report-bs-section"]')) ?? "";
    assert.ok(bsStatus.includes("Assets = Liabilities + Equity + Current P&L") || (bsStatus.includes("BALANCED") && !bsStatus.includes("UNBALANCED")), `Expected BS balanced, got: ${bsStatus}`);

    await checkerPage.click('[data-testid="report-tab-general_ledger"]');
    await checkerPage.selectOption('[data-testid="report-gl-account-select"]', bankSarGlId);
    await Promise.all([
      checkerPage.waitForResponse((r) => r.url().includes("/reports/general-ledger") && r.status() === 200),
      checkerPage.click('[data-testid="run-report-btn"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="report-gl-section"]');

    await checkerPage.click('[data-testid="report-tab-cash_flow"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.url().includes("/reports/cash-flow") && r.status() === 200),
      checkerPage.click('[data-testid="run-report-btn"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="report-cf-section"]');
    const cfText = (await checkerPage.textContent('[data-testid="report-cf-reconciled-status"]'))?.trim() ?? (await checkerPage.textContent('[data-testid="report-cf-section"]')) ?? "";
    assert.ok(cfText.includes("RECONCILED TO GL CASH"), `Expected cash flow reconciled, got: ${cfText}`);

    // Audited Safe CSV Export with UTF-8 BOM
    const [csvRes] = await Promise.all([
      checkerPage.waitForResponse((r) => r.url().includes("/reports/export-csv") && r.status() === 200),
      checkerPage.click('[data-testid="export-report-csv-btn"]'),
    ]);
    const csvPayload = await csvRes.json();
    assert.ok(String(csvPayload?.data?.csv_content ?? "").startsWith("\uFEFF"), "Exported CSV MUST start with UTF-8 BOM");
    await checkerPage.waitForSelector('[data-testid="batch3-feedback"]');

    // Browser reload persistence check + Subledger-to-GL Reconciliation screen
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await clickNavTestId(checkerPage, "nav-reconciliation");
    await Promise.all([
      checkerPage.waitForResponse((r) => r.url().includes(`/api/v1/entities/${aeId}/reconciliation`) && r.status() === 200),
      checkerPage.click('[data-testid="recon-refresh-btn"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="recon-overall-status"]');
    const overallRecon = await checkerPage.textContent('[data-testid="recon-overall-status"]');
    assert.ok(overallRecon?.includes("RECONCILED"), `Expected RECONCILED, got: ${overallRecon}`);
    for (const code of ["AR", "AP", "INVENTORY", "CASH"]) {
      const rowText = await checkerPage.textContent(`[data-testid="recon-row-${code}"]`);
      assert.ok(rowText?.includes("0.00 SAR"), `Expected ${code} variance 0.00 SAR, got: ${rowText}`);
    }

    // Real Browser E2E — M03 Named Journals (UI -> REST -> PostgreSQL -> Reload Persistence)
    await clickNavTestId(checkerPage, "nav-ledger");
    await checkerPage.waitForSelector('[data-testid="named-journals-manager"]');
    await checkerPage.click('[data-testid="toggle-journals-manager-btn"]');
    await checkerPage.waitForSelector('[data-testid="new-journal-code-input"]');
    await checkerPage.fill('[data-testid="new-journal-code-input"]', "GEN-E2E");
    await checkerPage.fill('[data-testid="new-journal-name-input"]', "E2E General Journal");
    await checkerPage.selectOption('[data-testid="new-journal-type-select"]', "general");
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/journals`) && r.status() === 201),
      checkerPage.click('[data-testid="create-journal-btn"]'),
    ]);
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/journals`) && r.status() === 200),
      clickNavTestId(checkerPage, "nav-ledger"),
    ]);
    await checkerPage.waitForFunction(
      () => document.querySelector('[data-testid="journal-select"]')?.textContent?.includes("GEN-E2E")
    );
    await checkerPage.click('[data-testid="toggle-journals-manager-btn"]');
    await checkerPage.waitForFunction(
      () => document.querySelector('[data-testid="named-journals-manager"]')?.textContent?.includes("E2E General Journal")
    );

    // Real Browser E2E — Wave E2 M02 Chart of Accounts (Create Account -> Posting Maps)
    await checkerPage.click('[data-testid="ledger-tab-coa"]');
    await checkerPage.waitForSelector('[data-testid="coa-view"]');
    await checkerPage.waitForSelector('[data-testid="coa-code-input"]');
    await checkerPage.fill('[data-testid="coa-code-input"]', "5990");
    await checkerPage.fill('[data-testid="coa-name-input"]', "E2 CoA E2E Expense");
    await checkerPage.selectOption('[data-testid="coa-class-select"]', "expense");
    await checkerPage.selectOption('[data-testid="coa-normal-side-select"]', "debit");
    const [m02AccountRes] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/accounts`) && r.status() === 201),
      checkerPage.click('[data-testid="coa-create-btn"]'),
    ]);
    const m02AccountBody = await m02AccountRes.json();
    const m02AccountId = m02AccountBody?.data?.id;
    assert.ok(m02AccountId, "M02 account create must return a persisted account id");
    await checkerPage.waitForFunction(
      () => (document.querySelector('[data-testid="coa-view"]')?.textContent ?? "").includes("5990")
    );
    await checkerPage.click('[data-testid="coa-tab-posting-maps"]');
    await checkerPage.waitForSelector('[data-testid="posting-maps-panel"]');
    await checkerPage.selectOption('[data-testid="posting-map-select-purchase_expense"]', m02AccountId);
    await Promise.all([
      checkerPage.waitForResponse(
        (r) => r.request().method() === "PUT" &&
          r.url().includes(`/api/v1/entities/${aeId}/posting-maps/purchase_expense`) &&
          r.status() === 200
      ),
      checkerPage.click('[data-testid="posting-map-save-purchase_expense"]'),
    ]);
    await checkerPage.waitForFunction(
      () => (document.querySelector('[data-testid="posting-maps-panel"]')?.textContent ?? "").includes("5990")
    );

    // Real Browser E2E — Wave E4 Slice 1: M35 (Cost Centers & Dimensions) + M36 (Budgets & Variance Control)
    const e4PeriodId = randomUUID();
    await adminExec.query(
      `INSERT INTO public.fiscal_periods (id, accounting_entity_id, code, name, start_date, end_date, status)
       VALUES ($1, $2, '2027-07', 'July 2027 E4', '2027-07-01', '2027-07-31', 'open')`,
      [e4PeriodId, aeId]
    );
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    const periodSelectLocator = checkerPage.locator(
      'select[aria-label="اختيار الفترة المالية"], select[aria-label="Select fiscal period"]'
    ).first();
    await periodSelectLocator.waitFor();
    await periodSelectLocator.selectOption(e4PeriodId);
    await checkerPage.waitForFunction(
      (pid) => document.querySelector('[data-testid="topbar-context"]')?.getAttribute("data-period-id") === pid,
      e4PeriodId
    );

    await clickNavTestId(checkerPage, "nav-cost-centers");
    await checkerPage.waitForSelector('[data-testid="cost-centers-view"]');
    await checkerPage.fill('[data-testid="dim-code-input"]', "DEPT");
    await checkerPage.fill('[data-testid="dim-name-input"]', "E4 Department");
    const [e4DimRes] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/dimensions`) && r.status() === 201),
      checkerPage.click('[data-testid="dim-create-submit"]'),
    ]);
    const e4DimensionId = (await e4DimRes.json())?.data?.id;
    assert.ok(e4DimensionId, "M35 dimension create must return id");
    await checkerPage.waitForFunction(
      () => (document.querySelector('[data-testid="cc-dimension-select"]')?.textContent ?? "").includes("DEPT")
    );
    await checkerPage.selectOption('[data-testid="cc-dimension-select"]', e4DimensionId);
    await checkerPage.fill('[data-testid="cc-code-input"]', "CC-E4-OPS");
    await checkerPage.fill('[data-testid="cc-name-input"]', "E4 Operations");
    const [e4CcRes] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/cost-centers`) && r.status() === 201),
      checkerPage.click('[data-testid="cc-create-submit"]'),
    ]);
    const e4CostCenterId = (await e4CcRes.json())?.data?.id;
    assert.ok(e4CostCenterId, "M35 cost center create must return id");
    await checkerPage.waitForSelector('[data-testid="cc-row-CC-E4-OPS"]');

    await checkerPage.click('[data-testid="ledger-tab-budgets"]');
    await checkerPage.waitForSelector('[data-testid="budgets-view"]');
    await checkerPage.fill('[data-testid="budget-code-input"]', "BUD-E4-BLK");
    await checkerPage.fill('[data-testid="budget-name-input"]', "E4 Blocking Budget");
    await checkerPage.selectOption('[data-testid="budget-mode-select"]', "block_over_budget");
    await checkerPage.selectOption('[data-testid="budget-line-period-0"]', e4PeriodId);
    await checkerPage.selectOption('[data-testid="budget-line-account-0"]', m02AccountId);
    await checkerPage.selectOption('[data-testid="budget-line-cc-0"]', e4CostCenterId);
    await checkerPage.fill('[data-testid="budget-line-amount-0"]', "1000");
    const [e4BudRes] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/budgets`) && r.status() === 201),
      checkerPage.click('[data-testid="budget-create-submit"]'),
    ]);
    const e4BudgetId = (await e4BudRes.json())?.data?.id;
    assert.ok(e4BudgetId, "M36 budget create must return id");
    await checkerPage.waitForSelector('[data-testid="budget-approve-BUD-E4-BLK"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/budgets/${e4BudgetId}/approve`) && r.status() === 200),
      checkerPage.click('[data-testid="budget-approve-BUD-E4-BLK"]'),
    ]);

    await checkerPage.click('[data-testid="ledger-tab-journal"]');
    await checkerPage.waitForSelector('[data-testid="journal-line-account-0"]');
    await checkerPage.waitForFunction(
      (ccId) => Array.from(document.querySelector('[data-testid="journal-line-cost-center-0"]')?.querySelectorAll("option") ?? []).some((o) => o.value === ccId),
      e4CostCenterId
    );
    await checkerPage.selectOption('[data-testid="journal-line-account-0"]', m02AccountId);
    await checkerPage.selectOption('[data-testid="journal-line-cost-center-0"]', e4CostCenterId);
    await checkerPage.selectOption('[data-testid="journal-line-account-1"]', expPayableId);
    await checkerPage.fill("#journal-entry-date", "2027-07-15");
    await checkerPage.fill("#journal-entry-description", "E4 Cost Center Spend Within Budget");
    await checkerPage.fill("#journal-line-debit-0", "600");
    await checkerPage.fill("#journal-line-credit-1", "600");
    const [e4InBudRes] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/journal-entries`) && !r.url().includes("/reverse") && r.status() === 201),
      checkerPage.click('[data-testid="journal-post-submit-btn"]'),
    ]);
    const e4InBudBody = await e4InBudRes.json();
    const e4InBudgetJeId = e4InBudBody?.resource_id ?? e4InBudBody?.data?.id;
    assert.ok(e4InBudgetJeId, "M35 cost-center attributed JE within budget must post");

    await checkerPage.fill("#journal-entry-description", "E4 Over Budget Blocked");
    await checkerPage.fill("#journal-line-debit-0", "500");
    await checkerPage.fill("#journal-line-credit-1", "500");
    const [e4OverBudRes] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/journal-entries`) && !r.url().includes("/reverse") && r.status() === 409),
      checkerPage.click('[data-testid="journal-post-submit-btn"]'),
    ]);
    const e4OverBudJson = await e4OverBudRes.json();
    assert.equal(e4OverBudJson?.error?.details?.conflict_reason, "BUDGET_EXCEEDED", "Over-budget JE must fail 409 BUDGET_EXCEEDED");
    await checkerPage.waitForFunction(
      () => Array.from(document.querySelectorAll('[role="alert"]')).some((alert) =>
        (alert.textContent ?? "").includes("BUDGET_EXCEEDED")
      )
    ).catch(async (e) => {
      console.log("E4_BUDGET_ALERT_DIAG", JSON.stringify(await checkerPage.locator('[role="alert"],[role="status"]').allInnerTexts()));
      throw e;
    });

    // Reload browser and confirm M35 Cost Center Summary & M36 Live Variance persistence
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await clickNavTestId(checkerPage, "nav-cost-centers");
    await checkerPage.waitForSelector('[data-testid="cc-row-CC-E4-OPS"]');
    await checkerPage.waitForFunction(
      () => (document.querySelector('[data-testid="cc-row-CC-E4-OPS"]')?.textContent ?? "").includes("6.00 SAR")
    );
    await checkerPage.click('[data-testid="ledger-tab-budgets"]');
    await checkerPage.waitForSelector('[data-testid="budget-variance-panel"]');
    assert.ok((await checkerPage.textContent('[data-testid="variance-total-budgeted"]'))?.includes("10.00 SAR"));
    assert.ok((await checkerPage.textContent('[data-testid="variance-total-actual"]'))?.includes("6.00 SAR"));
    assert.ok((await checkerPage.textContent('[data-testid="variance-total-variance"]'))?.includes("4.00 SAR"));
    assert.ok((await checkerPage.textContent('[data-testid="variance-total-utilization"]'))?.includes("60.00%"));


    // Real Browser E2E — Wave E4 Slice 2: M37 Employees -> M38 Payroll -> M28 partial + full disbursement.
    // The accountant Maker creates the payroll draft; the distinct owner Checker approves, posts, and pays.
    const hrSuffix = randomBytes(3).toString("hex").toUpperCase();
    const hrEmployeeCode = "E4-HR-" + hrSuffix;
    const hrEmployeeName = "E4 Payroll Employee " + hrSuffix;
    await clickNavTestId(checkerPage, "nav-employees");
    await checkerPage.waitForSelector('[data-testid="employees-view"]');
    await checkerPage.waitForSelector('[data-testid="employee-form"]');
    await checkerPage.waitForFunction(
      (ccId) => Array.from(document.querySelector('[data-testid="employee-cost-center-select"]')?.querySelectorAll("option") ?? [])
        .some((option) => option.value === ccId),
      e4CostCenterId
    );
    await checkerPage.fill('[data-testid="employee-code-input"]', hrEmployeeCode);
    await checkerPage.fill('[data-testid="employee-name-input"]', hrEmployeeName);
    await checkerPage.fill('[data-testid="employee-job-title-input"]', "Payroll Specialist");
    await checkerPage.fill('[data-testid="employee-department-input"]', "Human Resources");
    await checkerPage.selectOption('[data-testid="employee-currency-select"]', "SAR");
    await checkerPage.selectOption('[data-testid="employee-cost-center-select"]', e4CostCenterId);
    await checkerPage.fill('[data-testid="employee-base-salary-input"]', "200000");
    await checkerPage.fill('[data-testid="employee-allowances-input"]', "10000");
    await checkerPage.fill('[data-testid="employee-deductions-input"]', "10000");
    await checkerPage.fill('[data-testid="employee-hire-date-input"]', "2026-01-15");
    const [hrEmployeeResponse] = await Promise.all([
      checkerPage.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/v1/entities/" + aeId + "/employees") &&
        response.status() === 201
      ),
      checkerPage.click('[data-testid="employee-create-submit"]'),
    ]);
    const hrEmployeeBody = await hrEmployeeResponse.json();
    const hrEmployeeId = hrEmployeeBody?.data?.id;
    assert.ok(hrEmployeeId, "M37 employee creation must return the authoritative employee id");
    const hrEmployeeSecondCode = "E4-HR-ALT-" + hrSuffix;
    const hrEmployeeSecondCreate = await signedApiRequest(checkerAuth.idToken, "POST", "/employees", {
      employee_code: hrEmployeeSecondCode,
      full_name: "E4 Alternate Work Order Employee " + hrSuffix,
      job_title: "Maintenance Technician",
      department: "Facilities",
      cost_center_id: e4CostCenterId,
      currency_code: "SAR",
      base_salary_minor: "150000",
      hire_date: "2026-01-15",
    });
    assert.equal(hrEmployeeSecondCreate.status, 201);
    const hrEmployeeSecondId = hrEmployeeSecondCreate.json?.data?.id;
    assert.ok(hrEmployeeSecondId, "second active employee is required to prove per-order assignment state isolation");
    const hrEmployeePg = await asOwner(aeId, async (tx) => {
      const row = await tx.query(
        `SELECT id, employee_code, full_name, currency_code, base_salary_minor::text,
                allowances_minor::text, deductions_minor::text, cost_center_id, status
         FROM public.employees
         WHERE accounting_entity_id = $1 AND id = $2::uuid`,
        [aeId, hrEmployeeId]
      );
      return row.rows[0] ?? null;
    });
    assert.equal(hrEmployeePg?.employee_code, hrEmployeeCode);
    assert.equal(hrEmployeePg?.currency_code, "SAR");
    assert.equal(hrEmployeePg?.base_salary_minor, "200000");
    assert.equal(hrEmployeePg?.allowances_minor, "10000");
    assert.equal(hrEmployeePg?.deductions_minor, "10000");
    assert.equal(hrEmployeePg?.cost_center_id, e4CostCenterId, "M37 employee must link to the M35 cost center");
    assert.equal(hrEmployeePg?.status, "active");

    // Reload proves employee persistence from REST/PostgreSQL, not browser-local finance storage.
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await clickNavTestId(checkerPage, "nav-employees");
    await checkerPage.waitForSelector('[data-testid="employee-row-' + hrEmployeeCode + '"]');
    const hrEmployeeAfterReload = await asOwner(aeId, async (tx) => {
      const row = await tx.query(
        `SELECT id, employee_code, cost_center_id, base_salary_minor::text, status
         FROM public.employees
         WHERE accounting_entity_id = $1 AND employee_code = $2`,
        [aeId, hrEmployeeCode]
      );
      return row.rows[0] ?? null;
    });
    assert.equal(hrEmployeeAfterReload?.id, hrEmployeeId);
    assert.equal(hrEmployeeAfterReload?.cost_center_id, e4CostCenterId);
    assert.equal(hrEmployeeAfterReload?.base_salary_minor, "200000");
    assert.equal(hrEmployeeAfterReload?.status, "active");

    // Maker selects the same open period and creates the payroll run through Chromium -> REST.
    await makerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(makerPage, makerEmail);
    await clickNavTestId(makerPage, "nav-payroll");
    await makerPage.waitForSelector('[data-testid="payroll-runs-view"]');
    await makerPage.waitForSelector('[data-testid="payroll-create-form"]');
    await makerPage.waitForSelector('[data-testid="payroll-employee-' + hrEmployeeId + '"]');
    const hrPayrollRunCode = "PR11-M38-" + hrSuffix;
    await makerPage.fill('[data-testid="payroll-run-code-input"]', hrPayrollRunCode);
    await makerPage.selectOption('[data-testid="payroll-period-select"]', e4PeriodId);
    await makerPage.selectOption('[data-testid="payroll-currency-select"]', "SAR");
    await makerPage.fill('[data-testid="payroll-exchange-rate-input"]', "1.000000");
    await makerPage.selectOption('[data-testid="payroll-salary-account-select"]', expAccId);
    await makerPage.selectOption('[data-testid="payroll-payable-account-select"]', expPayableId);
    await makerPage.selectOption('[data-testid="payroll-deductions-account-select"]', taxOutAccId);
    await makerPage.check('[data-testid="payroll-employee-' + hrEmployeeId + '"]');
    const [hrPayrollCreateResponse] = await Promise.all([
      makerPage.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/v1/entities/" + aeId + "/payroll-runs") &&
        response.status() === 201
      ),
      makerPage.click('[data-testid="payroll-create-submit"]'),
    ]);
    const hrPayrollCreateBody = await hrPayrollCreateResponse.json();
    const hrPayrollRunId = hrPayrollCreateBody?.data?.id;
    assert.ok(hrPayrollRunId, "M38 payroll creation must return the authoritative payroll run id");
    const hrPayrollSeed = await asOwner(aeId, async (tx) => {
      const run = await tx.query(
        `SELECT id, run_code, fiscal_period_id, currency_code, exchange_rate::text,
                gross_total_minor::text, deductions_total_minor::text, net_total_minor::text,
                status, created_by_user_id, salary_expense_account_id, payroll_payable_account_id,
                deductions_payable_account_id
         FROM public.payroll_runs
         WHERE accounting_entity_id = $1 AND id = $2::uuid`,
        [aeId, hrPayrollRunId]
      );
      const lines = await tx.query(
        `SELECT id, employee_id, gross_minor::text, deductions_minor::text, net_minor::text,
                base_salary_minor::text, allowances_minor::text, cost_center_id
         FROM public.payroll_lines
         WHERE accounting_entity_id = $1 AND payroll_run_id = $2::uuid AND is_active = true`,
        [aeId, hrPayrollRunId]
      );
      const claims = await tx.query(
        `SELECT COUNT(*)::int AS count, COUNT(DISTINCT employee_id)::int AS employee_count
         FROM public.payroll_period_employee_claims
         WHERE accounting_entity_id = $1 AND payroll_run_id = $2::uuid AND is_active = true`,
        [aeId, hrPayrollRunId]
      );
      return { run: run.rows[0] ?? null, lines: lines.rows, claims: claims.rows[0] ?? null };
    });
    assert.equal(hrPayrollSeed.run?.run_code, hrPayrollRunCode);
    assert.equal(hrPayrollSeed.run?.fiscal_period_id, e4PeriodId);
    assert.equal(hrPayrollSeed.run?.currency_code, "SAR");
    assert.equal(hrPayrollSeed.run?.exchange_rate, "1.000000", "M38 requires explicit positive FX even in base currency");
    assert.equal(hrPayrollSeed.run?.gross_total_minor, "210000");
    assert.equal(hrPayrollSeed.run?.deductions_total_minor, "10000");
    assert.equal(hrPayrollSeed.run?.net_total_minor, "200000");
    assert.equal(hrPayrollSeed.run?.status, "draft");
    assert.equal(hrPayrollSeed.run?.salary_expense_account_id, expAccId);
    assert.equal(hrPayrollSeed.run?.payroll_payable_account_id, expPayableId);
    assert.equal(hrPayrollSeed.run?.deductions_payable_account_id, taxOutAccId);
    assert.equal(hrPayrollSeed.lines.length, 1);
    const hrPayrollLine = hrPayrollSeed.lines[0];
    assert.equal(hrPayrollLine.employee_id, hrEmployeeId);
    assert.equal(hrPayrollLine.gross_minor, "210000");
    assert.equal(hrPayrollLine.deductions_minor, "10000");
    assert.equal(hrPayrollLine.net_minor, "200000");
    assert.equal(hrPayrollLine.base_salary_minor, "200000");
    assert.equal(hrPayrollLine.allowances_minor, "10000");
    assert.equal(hrPayrollLine.cost_center_id, e4CostCenterId);
    assert.equal(hrPayrollSeed.claims?.count, 1, "M38 must create one active employee-period claim");
    assert.equal(hrPayrollSeed.claims?.employee_count, 1);

    // The distinct owner Checker approves and posts the accountant-created payroll draft.
    await clickNavTestId(checkerPage, "nav-payroll");
    await checkerPage.waitForSelector('[data-testid="payroll-runs-view"]');
    await checkerPage.waitForSelector('[data-testid="payroll-run-' + hrPayrollRunId + '"]');
    await checkerPage.click('[data-testid="payroll-run-' + hrPayrollRunId + '"]');
    await checkerPage.waitForFunction(
      () => document.querySelector('[data-testid="payroll-disbursement-status"]')?.getAttribute("data-status") === "unpaid"
    );
    await Promise.all([
      checkerPage.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/v1/entities/" + aeId + "/payroll-runs/" + hrPayrollRunId + "/approve") &&
        response.status() === 200
      ),
      checkerPage.click('[data-testid="payroll-approve-' + hrPayrollRunId + '"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="payroll-post-' + hrPayrollRunId + '"]');
    await Promise.all([
      checkerPage.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/v1/entities/" + aeId + "/payroll-runs/" + hrPayrollRunId + "/post") &&
        response.status() === 200
      ),
      checkerPage.click('[data-testid="payroll-post-' + hrPayrollRunId + '"]'),
    ]);
    await checkerPage.waitForFunction(
      () => document.querySelector('[data-testid="payroll-disbursement-status"]')?.getAttribute("data-status") === "unpaid"
    );
    const hrPostedPg = await asOwner(aeId, async (tx) => {
      const run = await tx.query(
        `SELECT id, status, journal_entry_id, created_by_user_id, approved_by_user_id, posted_by_user_id
         FROM public.payroll_runs WHERE accounting_entity_id = $1 AND id = $2::uuid`,
        [aeId, hrPayrollRunId]
      );
      const journal = await tx.query(
        `SELECT COUNT(*)::int AS entry_count,
                COUNT(*) FILTER (WHERE debit_minor <> '0' OR base_minor <> '0')::int AS unbalanced_count
         FROM (
           SELECT p.journal_entry_id,
                  COALESCE(SUM(p.amount_minor), 0)::text AS debit_minor,
                  COALESCE(SUM(p.base_amount_minor), 0)::text AS base_minor
           FROM public.postings p
           WHERE p.accounting_entity_id = $1
             AND p.journal_entry_id = (
               SELECT pr.journal_entry_id
               FROM public.payroll_runs pr
               WHERE pr.accounting_entity_id = $1 AND pr.id = $2::uuid
             )
           GROUP BY p.journal_entry_id
         ) balanced_entries`,
        [aeId, hrPayrollRunId]
      );
      const audit = await tx.query(
        `SELECT action FROM public.audit_logs
         WHERE accounting_entity_id = $1 AND entity_table = 'payroll_runs' AND entity_id = $2::uuid`,
        [aeId, hrPayrollRunId]
      );
      return { run: run.rows[0] ?? null, journal: journal.rows[0] ?? null, actions: audit.rows.map((row) => row.action) };
    });
    assert.equal(hrPostedPg.run?.status, "posted");
    assert.ok(hrPostedPg.run?.journal_entry_id);
    assert.notEqual(hrPostedPg.run?.created_by_user_id, hrPostedPg.run?.approved_by_user_id, "M38 maker/checker must be distinct principals");
    assert.equal(hrPostedPg.run?.posted_by_user_id, checkerId);
    assert.equal(hrPostedPg.journal?.entry_count, 1);
    assert.equal(hrPostedPg.journal?.unbalanced_count, 0, "M38 accrual postings must balance in both currencies");
    assert.ok(hrPostedPg.actions.includes("payroll_run.approve"));
    assert.ok(hrPostedPg.actions.includes("payroll_run.post"));

    // M28 partial payment first (80,000 minor), then the exact remaining 120,000 minor.
    await checkerPage.fill('[data-testid="payroll-payment-date"]', "2027-07-15");
    await checkerPage.fill('[data-testid="payroll-payment-rate"]', "1.000000");
    await checkerPage.selectOption('[data-testid="payroll-payment-source-type"]', "cash");
    await checkerPage.selectOption('[data-testid="payroll-cash-account"]', accountsDb.cshSarId);
    await checkerPage.selectOption('[data-testid="payroll-payment-method"]', "cash");
    await checkerPage.fill('[data-testid="payroll-allocation-' + hrPayrollLine.id + '"]', "80000");
    const [hrPartialDisburseResponse] = await Promise.all([
      checkerPage.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/v1/entities/" + aeId + "/payroll-runs/" + hrPayrollRunId + "/disburse") &&
        response.status() === 201
      ),
      checkerPage.click('[data-testid="payroll-disburse-submit"]'),
    ]);
    const hrPartialDisburseBody = await hrPartialDisburseResponse.json();
    assert.equal(hrPartialDisburseBody?.data?.disbursement_status, "partially_paid");
    assert.equal(hrPartialDisburseBody?.data?.paid_total_minor, "80000");
    await checkerPage.waitForFunction(
      () => document.querySelector('[data-testid="payroll-disbursement-status"]')?.getAttribute("data-status") === "partially_paid"
    );
    const hrPartialPg = await asOwner(aeId, async (tx) => {
      const run = await tx.query(
        `SELECT status, COALESCE((SELECT SUM(a.allocated_minor)
                                   FROM public.payroll_disbursement_allocations a
                                   WHERE a.accounting_entity_id = pr.accounting_entity_id AND a.payroll_run_id = pr.id),0)::text AS paid_minor
         FROM public.payroll_runs pr WHERE pr.accounting_entity_id = $1 AND pr.id = $2::uuid`,
        [aeId, hrPayrollRunId]
      );
      const docs = await tx.query(
        `SELECT COUNT(*)::int AS disbursement_count, COALESCE(SUM(amount_minor),0)::text AS amount_minor
         FROM public.payroll_disbursements WHERE accounting_entity_id = $1 AND payroll_run_id = $2::uuid`,
        [aeId, hrPayrollRunId]
      );
      const payments = await tx.query(
        `SELECT COUNT(*)::int AS payment_count, COUNT(*) FILTER (WHERE p.status = 'posted')::int AS posted_payment_count
         FROM public.payroll_disbursements pd
         JOIN public.payments p ON p.accounting_entity_id = pd.accounting_entity_id AND p.id = pd.payment_id
         WHERE pd.accounting_entity_id = $1 AND pd.payroll_run_id = $2::uuid`,
        [aeId, hrPayrollRunId]
      );
      return { run: run.rows[0] ?? null, docs: docs.rows[0] ?? null, payments: payments.rows[0] ?? null };
    });
    assert.equal(hrPartialPg.run?.status, "posted", "Partial M28 payment must not mutate posted payroll_runs");
    assert.equal(hrPartialPg.run?.paid_minor, "80000");
    assert.equal(hrPartialPg.docs?.disbursement_count, 1);
    assert.equal(hrPartialPg.docs?.amount_minor, "80000");
    assert.equal(hrPartialPg.payments?.payment_count, 1);
    assert.equal(hrPartialPg.payments?.posted_payment_count, 1);

    await checkerPage.fill('[data-testid="payroll-payment-date"]', "2027-07-15");
    await checkerPage.fill('[data-testid="payroll-payment-rate"]', "1.000000");
    await checkerPage.selectOption('[data-testid="payroll-payment-source-type"]', "cash");
    await checkerPage.selectOption('[data-testid="payroll-cash-account"]', accountsDb.cshSarId);
    await checkerPage.selectOption('[data-testid="payroll-payment-method"]', "cash");
    await checkerPage.fill('[data-testid="payroll-allocation-' + hrPayrollLine.id + '"]', "120000");
    const [hrFinalDisburseResponse] = await Promise.all([
      checkerPage.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/v1/entities/" + aeId + "/payroll-runs/" + hrPayrollRunId + "/disburse") &&
        response.status() === 201
      ),
      checkerPage.click('[data-testid="payroll-disburse-submit"]'),
    ]);
    const hrFinalDisburseBody = await hrFinalDisburseResponse.json();
    assert.equal(hrFinalDisburseBody?.data?.disbursement_status, "paid");
    assert.equal(hrFinalDisburseBody?.data?.paid_total_minor, "200000");
    await checkerPage.waitForFunction(
      () => document.querySelector('[data-testid="payroll-disbursement-status"]')?.getAttribute("data-status") === "paid"
    );

    const hrPayrollFinalPg = await asOwner(aeId, async (tx) => {
      const run = await tx.query(
        `SELECT id, run_code, fiscal_period_id, status, journal_entry_id, created_by_user_id,
                approved_by_user_id, posted_by_user_id, gross_total_minor::text,
                deductions_total_minor::text, net_total_minor::text, exchange_rate::text
         FROM public.payroll_runs WHERE accounting_entity_id = $1 AND id = $2::uuid`,
        [aeId, hrPayrollRunId]
      );
      const line = await tx.query(
        `SELECT pl.id, pl.employee_id, pl.gross_minor::text, pl.deductions_minor::text,
                pl.net_minor::text, COALESCE(SUM(a.allocated_minor),0)::text AS paid_minor
         FROM public.payroll_lines pl
         LEFT JOIN public.payroll_disbursement_allocations a
           ON a.accounting_entity_id = pl.accounting_entity_id AND a.payroll_line_id = pl.id
         WHERE pl.accounting_entity_id = $1 AND pl.payroll_run_id = $2::uuid
         GROUP BY pl.id`,
        [aeId, hrPayrollRunId]
      );
      const claims = await tx.query(
        `SELECT COUNT(*)::int AS count, COUNT(DISTINCT employee_id)::int AS employee_count
         FROM public.payroll_period_employee_claims
         WHERE accounting_entity_id = $1 AND fiscal_period_id = $2::uuid AND employee_id = $3::uuid AND is_active = true`,
        [aeId, e4PeriodId, hrEmployeeId]
      );
      const disbursements = await tx.query(
        `SELECT COUNT(*)::int AS count, COALESCE(SUM(amount_minor),0)::text AS amount_minor,
                COUNT(*) FILTER (WHERE exchange_rate = 1.000000)::int AS base_fx_count
         FROM public.payroll_disbursements WHERE accounting_entity_id = $1 AND payroll_run_id = $2::uuid`,
        [aeId, hrPayrollRunId]
      );
      const payments = await tx.query(
        `SELECT COUNT(*)::int AS count, COUNT(*) FILTER (WHERE p.status = 'posted')::int AS posted_count,
                COUNT(*) FILTER (WHERE p.cash_account_id = $3::uuid AND p.bank_account_id IS NULL)::int AS cash_source_count
         FROM public.payroll_disbursements pd
         JOIN public.payments p ON p.accounting_entity_id = pd.accounting_entity_id AND p.id = pd.payment_id
         WHERE pd.accounting_entity_id = $1 AND pd.payroll_run_id = $2::uuid`,
        [aeId, hrPayrollRunId, accountsDb.cshSarId]
      );
      const allocations = await tx.query(
        `SELECT COUNT(*)::int AS count, COALESCE(SUM(allocated_minor),0)::text AS amount_minor
         FROM public.payroll_disbursement_allocations WHERE accounting_entity_id = $1 AND payroll_run_id = $2::uuid`,
        [aeId, hrPayrollRunId]
      );
      const overAllocated = await tx.query(
        `SELECT COUNT(*)::int AS count
         FROM (
           SELECT a.payroll_line_id, SUM(a.allocated_minor) AS allocated_minor
           FROM public.payroll_disbursement_allocations a
           WHERE a.accounting_entity_id = $1 AND a.payroll_run_id = $2::uuid
           GROUP BY a.payroll_line_id
         ) paid
         JOIN public.payroll_lines pl ON pl.accounting_entity_id = $1 AND pl.id = paid.payroll_line_id
         WHERE paid.allocated_minor > pl.net_minor`,
        [aeId, hrPayrollRunId]
      );
      const journalBalance = await tx.query(
        `SELECT COUNT(*)::int AS entry_count,
                COUNT(*) FILTER (WHERE debit_minor <> '0' OR base_minor <> '0')::int AS unbalanced_count
         FROM (
           SELECT p.journal_entry_id,
                  COALESCE(SUM(p.amount_minor),0)::text AS debit_minor,
                  COALESCE(SUM(p.base_amount_minor),0)::text AS base_minor
           FROM public.postings p
           WHERE p.accounting_entity_id = $1
             AND p.journal_entry_id IN (
               SELECT pr.journal_entry_id FROM public.payroll_runs pr
               WHERE pr.accounting_entity_id = $1 AND pr.id = $2::uuid
               UNION
               SELECT pd.journal_entry_id FROM public.payroll_disbursements pd
               WHERE pd.accounting_entity_id = $1 AND pd.payroll_run_id = $2::uuid
             )
           GROUP BY p.journal_entry_id
         ) balanced_entries`,
        [aeId, hrPayrollRunId]
      );
      const audits = await tx.query(
        `SELECT action, COUNT(*)::int AS count
         FROM public.audit_logs
         WHERE accounting_entity_id = $1
           AND (
             (entity_table = 'payroll_runs' AND entity_id = $2::uuid)
             OR (entity_table = 'payments' AND entity_id IN (
               SELECT payment_id FROM public.payroll_disbursements
               WHERE accounting_entity_id = $1 AND payroll_run_id = $2::uuid
             ))
           )
         GROUP BY action`,
        [aeId, hrPayrollRunId]
      );
      return {
        run: run.rows[0] ?? null, line: line.rows[0] ?? null, claims: claims.rows[0] ?? null,
        disbursements: disbursements.rows[0] ?? null, payments: payments.rows[0] ?? null,
        allocations: allocations.rows[0] ?? null, overAllocated: overAllocated.rows[0] ?? null,
        journalBalance: journalBalance.rows[0] ?? null, audits: audits.rows,
      };
    });
    assert.equal(hrPayrollFinalPg.run?.status, "posted", "M28 full settlement must leave M38 status posted");
    assert.ok(hrPayrollFinalPg.run?.journal_entry_id);
    assert.notEqual(hrPayrollFinalPg.run?.created_by_user_id, hrPayrollFinalPg.run?.approved_by_user_id);
    assert.equal(hrPayrollFinalPg.run?.gross_total_minor, "210000");
    assert.equal(hrPayrollFinalPg.run?.deductions_total_minor, "10000");
    assert.equal(hrPayrollFinalPg.run?.net_total_minor, "200000");
    assert.equal(hrPayrollFinalPg.run?.exchange_rate, "1.000000");
    assert.equal(hrPayrollFinalPg.line?.gross_minor, "210000");
    assert.equal(hrPayrollFinalPg.line?.deductions_minor, "10000");
    assert.equal(hrPayrollFinalPg.line?.net_minor, "200000");
    assert.equal(hrPayrollFinalPg.line?.paid_minor, "200000");
    assert.equal(hrPayrollFinalPg.claims?.count, 1);
    assert.equal(hrPayrollFinalPg.claims?.employee_count, 1);
    assert.equal(hrPayrollFinalPg.disbursements?.count, 2);
    assert.equal(hrPayrollFinalPg.disbursements?.amount_minor, "200000");
    assert.equal(hrPayrollFinalPg.disbursements?.base_fx_count, 2);
    assert.equal(hrPayrollFinalPg.payments?.count, 2);
    assert.equal(hrPayrollFinalPg.payments?.posted_count, 2);
    assert.equal(hrPayrollFinalPg.payments?.cash_source_count, 2);
    assert.equal(hrPayrollFinalPg.allocations?.count, 2);
    assert.equal(hrPayrollFinalPg.allocations?.amount_minor, "200000");
    assert.equal(hrPayrollFinalPg.overAllocated?.count, 0, "M28 allocations must never exceed payroll line net_minor");
    assert.equal(hrPayrollFinalPg.journalBalance?.entry_count, 3);
    assert.equal(hrPayrollFinalPg.journalBalance?.unbalanced_count, 0);
    const hrAuditCounts = new Map(hrPayrollFinalPg.audits.map((row) => [row.action, row.count]));
    assert.equal(hrAuditCounts.get("payroll_run.approve"), 1);
    assert.equal(hrAuditCounts.get("payroll_run.post"), 1);
    assert.equal(hrAuditCounts.get("payroll_run.disburse"), 2);
    assert.equal(hrAuditCounts.get("payment.post"), 2);

    // A full browser reload must re-hydrate "posted" + "paid" from central REST state.
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await clickNavTestId(checkerPage, "nav-payroll");
    await checkerPage.waitForSelector('[data-testid="payroll-run-' + hrPayrollRunId + '"]');
    await checkerPage.click('[data-testid="payroll-run-' + hrPayrollRunId + '"]');
    await checkerPage.waitForFunction(
      () => {
        const status = document.querySelector('[data-testid="payroll-disbursement-status"]');
        return status?.getAttribute("data-run-status") === "posted" && status?.getAttribute("data-status") === "paid";
      }
    );

    // Real Browser E2E — M06 Unified Parties (UI -> REST -> PostgreSQL -> Reload Persistence)
    await clickNavTestId(checkerPage, "nav-commercial");
    await checkerPage.waitForSelector('[data-testid="commercial-tab-parties"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/parties`) && r.status() === 200),
      checkerPage.click('[data-testid="commercial-tab-parties"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="unified-parties-view"]');
    await checkerPage.click('[data-testid="create-party-btn"]');
    await checkerPage.waitForSelector('[data-testid="party-display-name-input"]');
    await checkerPage.fill('[data-testid="party-display-name-input"]', "E2E Unified Partner");
    await checkerPage.fill('[data-testid="party-code-input"]', "UP-E2E-01");
    await checkerPage.selectOption('[data-testid="party-link-role-select"]', "both");
    await checkerPage.fill('[data-testid="party-credit-limit-input"]', "10000");
    await checkerPage.fill('[data-testid="party-payment-terms-input"]', "15");
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/parties`) && r.status() === 201),
      checkerPage.click('[data-testid="party-save-btn"]'),
    ]);
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await clickNavTestId(checkerPage, "nav-commercial");
    await checkerPage.waitForSelector('[data-testid="commercial-tab-parties"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/parties`) && r.status() === 200),
      checkerPage.click('[data-testid="commercial-tab-parties"]'),
    ]);
    await checkerPage.waitForFunction(
      () => {
        const text = document.querySelector('[data-testid="unified-parties-view"]')?.textContent ?? "";
        return text.includes("E2E Unified Partner") && text.includes("UP-E2E-01");
      }
    );

    // Real Browser E2E — M48 Configuration Studio (Initial Resolve STANDARD -> UI Update to EXTENDED_UNIVERSAL -> Reload + REST + PG Persistence)
    const resolveBeforeRes = await fetch(
      `${apiBaseUrl}/api/v1/entities/${aeId}/config/resolve?namespace=accounting&key=default_coa_mode`,
      { headers: { Authorization: `Bearer ${checkerAuth.idToken}` } }
    );
    assert.equal(resolveBeforeRes.status, 200, "Initial GET /config/resolve must return 200");
    const resolveBeforeJson = await resolveBeforeRes.json();
    assert.equal(resolveBeforeJson?.data?.effective_value, "STANDARD", "Initial default_coa_mode must be STANDARD");
    assert.equal(resolveBeforeJson?.data?.resolved_scope, "PLATFORM", "Initial default_coa_mode scope must be PLATFORM");

    await clickNavTestId(checkerPage, "nav-settings");
    await checkerPage.waitForSelector('[data-testid="settings-tab-studio"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/config`) && r.status() === 200),
      checkerPage.click('[data-testid="settings-tab-studio"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="configuration-studio-view"]');
    await checkerPage.waitForSelector('[data-testid="studio-config-value-input"]');
    await checkerPage.fill('[data-testid="studio-config-value-input"]', "EXTENDED_UNIVERSAL");
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "PUT" && r.url().includes(`/api/v1/entities/${aeId}/config`) && r.status() === 200),
      checkerPage.click('[data-testid="studio-save-config-btn"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="studio-feedback-banner"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/modules/universal-catalog`) && r.status() === 200),
      checkerPage.click('[data-testid="studio-tab-catalog"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="module-card-M48"]');
    await checkerPage.waitForFunction(
      () => {
        const text = document.querySelector('[data-testid="configuration-studio-view"]')?.textContent ?? "";
        return text.includes("60") && text.includes("E1: 2") && text.includes("E2: 17");
      }
    );
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await clickNavTestId(checkerPage, "nav-settings");
    await checkerPage.waitForSelector('[data-testid="settings-tab-studio"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/config`) && r.status() === 200),
      checkerPage.click('[data-testid="settings-tab-studio"]'),
    ]);
    await checkerPage.waitForFunction(
      () => {
        const text = document.querySelector('[data-testid="configuration-studio-view"]')?.textContent ?? "";
        return text.includes("accounting.default_coa_mode") && text.includes("EXTENDED_UNIVERSAL");
      }
    );
    const resolveAfterRes = await fetch(
      `${apiBaseUrl}/api/v1/entities/${aeId}/config/resolve?namespace=accounting&key=default_coa_mode`,
      { headers: { Authorization: `Bearer ${checkerAuth.idToken}` } }
    );
    assert.equal(resolveAfterRes.status, 200, "Post-reload GET /config/resolve must return 200");
    const resolveAfterJson = await resolveAfterRes.json();
    assert.equal(resolveAfterJson?.data?.effective_value, "EXTENDED_UNIVERSAL", "Resolved default_coa_mode must persist EXTENDED_UNIVERSAL");
    assert.equal(resolveAfterJson?.data?.resolved_scope, "ACCOUNTING_ENTITY", "Resolved scope must override to ACCOUNTING_ENTITY");

    // Real Browser E2E — E1 Axis D: Quotas (Reserve -> Consume -> Reserve -> Release -> Reload Persistence)
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/quotas/status`) && r.status() === 200),
      checkerPage.click('[data-testid="studio-tab-quotas"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="quota-card-API_CALL"]');
    await checkerPage.selectOption('[data-testid="quota-reserve-resource"]', "API_CALL");
    await checkerPage.fill('[data-testid="quota-reserve-amount"]', "5");
    await checkerPage.fill('[data-testid="quota-reserve-ttl"]', "300");
    const [reserveRes1] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/quotas/reserve`) && r.status() === 201),
      checkerPage.click('[data-testid="quota-reserve-submit"]'),
    ]);
    const reserveJson1 = await reserveRes1.json();
    const quotaResId1 = reserveJson1?.data?.id;
    assert.ok(quotaResId1, "First quota reservation must return id");
    await checkerPage.waitForSelector(`[data-testid="quota-reservation-${quotaResId1}"]`);
    await checkerPage.selectOption('[data-testid="quota-consume-resource"]', "API_CALL");
    await checkerPage.fill('[data-testid="quota-consume-amount"]', "2");
    await checkerPage.fill('[data-testid="quota-consume-reservation-id"]', quotaResId1);
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/quotas/consume`) && r.status() === 200),
      checkerPage.click('[data-testid="quota-consume-submit"]'),
    ]);
    await checkerPage.selectOption('[data-testid="quota-reserve-resource"]', "API_CALL");
    await checkerPage.fill('[data-testid="quota-reserve-amount"]', "3");
    const [reserveRes2] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/quotas/reserve`) && r.status() === 201),
      checkerPage.click('[data-testid="quota-reserve-submit"]'),
    ]);
    const quotaResId2 = (await reserveRes2.json())?.data?.id;
    assert.ok(quotaResId2, "Second quota reservation must return id");
    await checkerPage.waitForSelector(`[data-testid="quota-release-${quotaResId2}"]`);
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/quotas/release/${quotaResId2}`) && r.status() === 200),
      checkerPage.click(`[data-testid="quota-release-${quotaResId2}"]`),
    ]);
    await checkerPage.waitForFunction(
      () => {
        const text = document.querySelector('[data-testid="quota-card-API_CALL"]')?.textContent ?? "";
        return text.includes("Used: 2") && text.includes("Reserved: 0");
      }
    );

    // Real Browser E2E — E1 Axis E: Custom Fields (Define RESTRICTED_PII -> Set Value -> PII Redaction Check)
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/custom-fields/definitions`) && r.status() === 200),
      checkerPage.click('[data-testid="studio-tab-custom_fields"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="cf-new-key"]');
    await checkerPage.fill('[data-testid="cf-new-key"]', "e1_driver_nid");
    await checkerPage.fill('[data-testid="cf-new-label-ar"]', "هوية السائق");
    await checkerPage.fill('[data-testid="cf-new-label-en"]', "Driver National ID");
    await checkerPage.selectOption('[data-testid="cf-new-type"]', "text");
    await checkerPage.selectOption('[data-testid="cf-new-pii"]', "RESTRICTED_PII");
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/custom-fields/definitions`) && r.status() === 201),
      checkerPage.click('[data-testid="cf-save-def-btn"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="cf-def-e1_driver_nid"]');
    const cfTargetUuid = "00000000-0000-4000-8000-00000000e101";
    await checkerPage.fill('[data-testid="cf-inspect-target-id"]', cfTargetUuid);
    await checkerPage.fill('[data-testid="cf-write-key"]', "e1_driver_nid");
    await checkerPage.fill('[data-testid="cf-write-val"]', "NID-99887766");
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/custom-fields/values`) && r.status() === 200),
      checkerPage.click('[data-testid="cf-write-submit-btn"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="cf-values-output"]');
    await checkerPage.waitForFunction(
      () => (document.querySelector('[data-testid="cf-values-output"]')?.textContent ?? "").includes("NID-99887766")
    );
    const cfPiiCheckRes = await fetch(
      `${apiBaseUrl}/api/v1/entities/${aeId}/custom-fields/values/${cfTargetUuid}`,
      { headers: { Authorization: `Bearer ${makerAuth.idToken}` } }
    );
    assert.equal(cfPiiCheckRes.status, 200, "Accountant GET /custom-fields/values must return 200");
    const cfPiiCheckJson = await cfPiiCheckRes.json();
    assert.equal(
      cfPiiCheckJson?.data?.e1_driver_nid,
      "***REDACTED***",
      "RESTRICTED_PII custom field must be redacted for non-admin accountant"
    );

    // Real Browser E2E — E1 Axis F: AST Rules Engine (Create -> Persist -> Evaluate)
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/entities/${aeId}/rules`) && r.status() === 200),
      checkerPage.click('[data-testid="studio-tab-rules"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="rule-new-code"]');
    await checkerPage.fill('[data-testid="rule-new-code"]', "E1_HIGH_VAL");
    await checkerPage.fill('[data-testid="rule-new-name-ar"]', "قاعدة مبلغ مرتفع");
    await checkerPage.fill('[data-testid="rule-new-name-en"]', "High Value Approval Rule");
    await checkerPage.selectOption('[data-testid="rule-new-event"]', "ON_INVOICE_SUBMIT");
    await checkerPage.selectOption('[data-testid="rule-new-action"]', "ROUTE_APPROVAL");
    await checkerPage.fill('[data-testid="rule-new-field"]', "amount_minor");
    await checkerPage.selectOption('[data-testid="rule-new-op"]', "GTE");
    await checkerPage.fill('[data-testid="rule-new-value"]', "50000");
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/rules`) && r.status() === 201),
      checkerPage.click('[data-testid="rule-save-btn"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="rule-item-E1_HIGH_VAL"]');
    await checkerPage.selectOption('[data-testid="rule-eval-event"]', "ON_INVOICE_SUBMIT");
    await checkerPage.fill('[data-testid="rule-eval-context"]', '{"amount_minor": "75000"}');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/rules/evaluate`) && r.status() === 200),
      checkerPage.click('[data-testid="rule-eval-btn"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="rule-eval-output"]');
    await checkerPage.waitForFunction(
      () => {
        const text = document.querySelector('[data-testid="rule-eval-output"]')?.textContent ?? "";
        return text.includes("E1_HIGH_VAL") && text.includes('"matched": true');
      }
    );

    // Real Browser E2E — E1 Axis G: Compliance Packs (ZATCA Disabled By Default -> Opt-In Activate -> Deactivate)
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/compliance/packs`) && r.status() === 200),
      checkerPage.click('[data-testid="studio-tab-compliance"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="compliance-pack-ZATCA_PHASE_2"]');
    const zatcaInitial = await checkerPage.locator('[data-testid="compliance-status-ZATCA_PHASE_2"]').textContent();
    assert.ok(zatcaInitial?.includes("INACTIVE"), `ZATCA_PHASE_2 must start INACTIVE by default, got ${zatcaInitial}`);
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/compliance/subscriptions`) && r.status() === 201),
      checkerPage.click('[data-testid="compliance-activate-ZATCA_PHASE_2"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="compliance-deactivate-ZATCA_PHASE_2"]');
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/compliance/subscriptions`) && r.status() === 201),
      checkerPage.click('[data-testid="compliance-deactivate-ZATCA_PHASE_2"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="compliance-activate-ZATCA_PHASE_2"]');

    // Real Browser E2E — E1 Axis H: Device Trust (ECDSA P-256 Enroll -> Challenge -> Verify -> Revoke)
    const { publicKey: devPubKey, privateKey: devPrivKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const devSpkiBase64 = devPubKey.export({ format: "der", type: "spki" }).toString("base64");
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && r.url().includes(`/api/v1/profile/devices`) && r.status() === 200),
      checkerPage.click('[data-testid="studio-tab-devices"]'),
    ]);
    await checkerPage.waitForSelector('[data-testid="device-enroll-name"]');
    await checkerPage.fill('[data-testid="device-enroll-name"]', "E1 Chromium Terminal");
    await checkerPage.selectOption('[data-testid="device-enroll-platform"]', "web");
    await checkerPage.fill('[data-testid="device-enroll-spki"]', devSpkiBase64);
    const [enrollDevRes] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/profile/devices/enroll`) && r.status() === 201),
      checkerPage.click('[data-testid="device-enroll-submit"]'),
    ]);
    const enrolledDeviceId = (await enrollDevRes.json())?.data?.id;
    assert.ok(enrolledDeviceId, "Enrolled device must return id");
    await checkerPage.waitForSelector(`[data-testid="my-device-${enrolledDeviceId}"]`);
    await checkerPage.fill('[data-testid="device-challenge-id"]', enrolledDeviceId);
    const [challengeRes] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/devices/challenge`) && r.status() === 200),
      checkerPage.click('[data-testid="device-challenge-submit"]'),
    ]);
    const challengeNonce = (await challengeRes.json())?.data?.challenge_nonce;
    assert.ok(challengeNonce, "Device challenge must return nonce");
    await checkerPage.waitForSelector('[data-testid="device-challenge-nonce"]');
    const payloadCanonicalHash = "a".repeat(64);
    const signer = createSign("SHA256");
    signer.update(`${challengeNonce}:${payloadCanonicalHash}`);
    const sigBase64 = signer.sign(devPrivKey).toString("base64");
    await checkerPage.fill('[data-testid="device-verify-hash"]', payloadCanonicalHash);
    await checkerPage.fill('[data-testid="device-verify-sig"]', sigBase64);
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/devices/verify-signature`) && r.status() === 200),
      checkerPage.click('[data-testid="device-verify-submit"]'),
    ]);
    await checkerPage.waitForSelector(`[data-testid="device-revoke-${enrolledDeviceId}"]`);
    await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/api/v1/entities/${aeId}/devices/${enrolledDeviceId}/status`) && r.status() === 200),
      checkerPage.click(`[data-testid="device-revoke-${enrolledDeviceId}"]`),
    ]);
    await checkerPage.waitForFunction(
      (devId) => (document.querySelector(`[data-testid="entity-device-${devId}"]`)?.textContent ?? "").includes("REVOKED"),
      enrolledDeviceId
    );

    // Real Browser E2E — M55 Governance Audit Log UI (actor, target, timestamp, search & server pagination with 0 pageerror)
    await clickNavTestId(checkerPage, "nav-governance");
    await checkerPage.waitForSelector('[data-testid="governance-tab-rbac"]');
    await checkerPage.waitForSelector('#audit-log-search');
    assert.equal(await checkerPage.locator('[data-testid="audit-error"]').count(), 0, "Audit log must not display audit-error");
    assert.equal(await checkerPage.locator('[data-testid="audit-empty"]').count(), 0, "Audit log must not be empty");
    await checkerPage.waitForFunction(
      (expectedActorId) => {
        const bodyText = document.body.textContent ?? "";
        return bodyText.includes(expectedActorId) && bodyText.includes("UTC") && bodyText.includes("#");
      },
      checkerId
    );
    await checkerPage.fill("#audit-log-search", "configuration.upsert");
    await checkerPage.waitForFunction(
      () => {
        const bodyText = document.body.textContent ?? "";
        return bodyText.includes("configuration.upsert") && bodyText.includes("configuration_entries");
      }
    );
    await checkerPage.click('[data-testid="toolbar-clear-filters-btn"]');
    await checkerPage.waitForSelector("#audit-log-action-filter");
    await checkerPage.selectOption("#audit-log-action-filter", "configuration.upsert");
    await checkerPage.waitForFunction(
      () => {
        const tbodyText = document.querySelector('[data-testid="audit-events-table"] tbody')?.textContent ?? "";
        return tbodyText.includes("configuration.upsert") && !tbodyText.includes("fiscal_period.lock");
      }
    );
    const [auditDownload] = await Promise.all([
      checkerPage.waitForEvent("download"),
      checkerPage.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          r.url().includes(`/api/v1/entities/${aeId}/audit-events/export-csv`) &&
          r.status() === 200
      ),
      checkerPage.click('[data-testid="audit-export-csv-btn"]'),
    ]);
    const csvDownloadPath = await auditDownload.path();
    assert.ok(csvDownloadPath, "Audit CSV download must produce a file path");
    const csvContent = readFileSync(csvDownloadPath, "utf8");
    assert.ok(
      csvContent.includes('"Audit ID","Action","Target Table","Target ID","Actor User ID","Actor Name","Actor Role","Document Number","Summary","Request ID","Site ID","Created At (UTC)"'),
      "Audit CSV must contain canonical header columns"
    );
    assert.ok(
      csvContent.includes("configuration.upsert") && !csvContent.includes("fiscal_period.lock"),
      "Audit CSV must contain only filtered configuration.upsert rows"
    );
    await checkerPage.click('[data-testid="toolbar-clear-filters-btn"]');
    await checkerPage.waitForSelector('[data-testid="audit-pagination-bar"]');
    await Promise.all([
      checkerPage.waitForResponse(
        (r) =>
          r.request().method() === "GET" &&
          r.url().includes(`/api/v1/entities/${aeId}/audit-events`) &&
          r.url().includes("offset=25") &&
          r.status() === 200
      ),
      checkerPage.click('[data-testid="audit-pagination-next"]'),
    ]);
    await checkerPage.waitForFunction(
      () => {
        const pagText = document.querySelector('[data-testid="audit-pagination-bar"]')?.textContent ?? "";
        return pagText.includes("26");
      }
    );
    await Promise.all([
      checkerPage.waitForResponse(
        (r) =>
          r.request().method() === "GET" &&
          r.url().includes(`/api/v1/entities/${aeId}/audit-events`) &&
          r.url().includes("offset=0") &&
          r.status() === 200
      ),
      checkerPage.click('[data-testid="audit-pagination-prev"]'),
    ]);


    // PR-E1-Alpha M48/M55 — live RBAC counters, off-page server filtering, filtered CSV, and fail-closed export.
    await checkerPage.waitForFunction(() => /257\D+\(\d+\D+\+ \d+/.test(document.body.textContent ?? ""));
    const e1RbacCounts = await checkerPage.evaluate(() =>
      (document.body.textContent ?? "").match(/257\D+\((\d+)\D+\+ (\d+)/).slice(1).map(Number)
    );
    assert.equal(e1RbacCounts[0] + e1RbacCounts[1], 257, "RBAC core + media/identity counters must add up");
    assert.equal(await checkerPage.locator('[data-testid="rbac-empty"]').count(), 0, "RBAC rows must render");

    await pool.query(
      `INSERT INTO public.audit_logs (id, accounting_entity_id, actor_user_id, actor_name, actor_role, action,
         entity_table, entity_id, summary, request_id, created_at_utc)
       VALUES ($1, $2, $3, 'Offpage Actor', 'owner', 'e2e.offpage', 'e2e_offpage_marker', $2, 'Off-page row', 'req-offpage', '2000-01-01T23:00:00Z')`,
      [randomUUID(), aeId, checkerId]
    );
    const e1TableText = () => checkerPage.locator('[data-testid="audit-events-table"] tbody').textContent();
    assert.ok(!(await e1TableText()).includes("e2e.offpage"), "Marker must not be on the first unfiltered page");
    await checkerPage.fill('[data-testid="audit-filter-date-from"]', "2000-01-01");
    await checkerPage.fill('[data-testid="audit-filter-date-to"]', "2000-01-01");
    await checkerPage.fill('[data-testid="audit-filter-entity-table"]', "e2e_offpage_marker");
    await checkerPage.waitForFunction(() => {
      const rows = document.querySelectorAll('[data-testid="audit-events-table"] tbody tr');
      return rows.length === 1 && (rows[0].textContent ?? "").includes("e2e.offpage");
    });
    assert.ok((await e1TableText()).includes("Offpage Actor"), "Server actor_name must be visible");

    const e1ExportCount = async () =>
      (await pool.query(
        "SELECT count(*)::int AS n FROM public.audit_logs WHERE accounting_entity_id = $1 AND action = 'audit_log.export_csv'",
        [aeId]
      )).rows[0].n;
    const e1ExportsBefore = await e1ExportCount();
    const [e1Download] = await Promise.all([
      checkerPage.waitForEvent("download"),
      checkerPage.click('[data-testid="audit-export-csv-btn"]'),
    ]);
    const e1CsvLines = readFileSync(await e1Download.path(), "utf8").trim().split("\r\n");
    assert.equal(e1CsvLines.length, 2, "CSV must hold the header and exactly the filtered row");
    assert.ok(e1CsvLines[1].includes("e2e.offpage") && e1CsvLines[1].includes("Offpage Actor"));
    assert.equal(await e1ExportCount(), e1ExportsBefore + 1, "Owner export must be recorded");

    // A server refusal must not produce a file, and must be shown to the user.
    let e1Downloads = 0;
    const e1OnDownload = () => { e1Downloads += 1; };
    checkerPage.on("download", e1OnDownload);
    const e1ExportRoute = `**/api/v1/entities/${aeId}/audit-events/export-csv`;
    await checkerPage.route(e1ExportRoute, (route) =>
      route.fulfill({
        status: 403,
        contentType: "application/json",
        headers: { "access-control-allow-origin": viteOrigin },
        body: JSON.stringify({ ok: false, error: { code: "FORBIDDEN", message: "E1 export refused" } }),
      })
    );
    await checkerPage.click('[data-testid="audit-export-csv-btn"]');
    await checkerPage.waitForSelector('[data-testid="audit-error"]');
    await checkerPage.waitForTimeout(1000);
    assert.equal(e1Downloads, 0, "A refused export must download nothing");
    checkerPage.off("download", e1OnDownload);
    await checkerPage.unroute(e1ExportRoute);
    await checkerPage.click('[data-testid="toolbar-clear-filters-btn"]');
    await checkerPage.waitForSelector('[data-testid="audit-events-table"]');

    // Accountant: no export in the UI, 403 from the real server, nothing recorded.
    await syncPageToTab(makerPage, "nav-governance");
    await makerPage.waitForSelector('[data-testid="audit-events-table"]');
    assert.equal(await makerPage.locator('[data-testid="audit-export-csv-btn"]').isDisabled(), true);
    const e1ExportsBeforeDenied = await e1ExportCount();
    const e1Denied = await signedApiRequest(makerAuth.idToken, "POST", "/audit-events/export-csv", { row_count: 1 });
    assert.equal(e1Denied.status, 403, "Accountant export-csv must be refused");
    assert.equal(await e1ExportCount(), e1ExportsBeforeDenied);
    console.log("E1_ALPHA_M48_M55_BROWSER_E2E=PASS (RBAC counters, off-page server filter, filtered CSV, refused export, accountant 403)");

    // E4 Slice 3 — Chromium M39 vertical flow: asset, lease, M28 receipts/refund, PostgreSQL and reload.
    const m39Suffix = randomBytes(4).toString("hex").toUpperCase();
    const m39AssetCode = "M39-E2E-ASSET-" + m39Suffix;
    const m39ContractNo = "M39-E2E-LEASE-" + m39Suffix;
    const m39Tenant = await asOwner(aeId, async (tx) => {
      const q = await tx.query(
        "SELECT id, party_kind FROM public.accounting_entity_party_links " +
        "WHERE accounting_entity_id=$1 AND code='UP-E2E-01' LIMIT 1",
        [aeId]
      );
      return q.rows[0] ?? null;
    });
    assert.ok(m39Tenant?.id);
    assert.ok(m39Tenant.party_kind === "customer" || m39Tenant.party_kind === "both");

    await clickNavTestId(checkerPage, "nav-rentals");
    await checkerPage.waitForSelector('[data-testid="rental-leases-view"]');
    await checkerPage.click('[data-testid="rental-subtab-assets"]');
    await checkerPage.waitForSelector('[data-testid="rental-asset-create-form"]');
    await checkerPage.waitForFunction(
      (id) => Array.from(document.querySelector('[data-testid="rental-asset-cost-center"]')?.options ?? [])
        .some((option) => option.value === id),
      e4CostCenterId
    );
    await checkerPage.fill('[data-testid="rental-asset-code"]', m39AssetCode);
    await checkerPage.fill('[data-testid="rental-asset-name"]', "M39 Rental Vehicle " + m39Suffix);
    await checkerPage.fill('[data-testid="rental-asset-category"]', "vehicle");
    await checkerPage.selectOption('[data-testid="rental-asset-currency"]', "SAR");
    await checkerPage.fill('[data-testid="rental-asset-rate"]', "100000");
    await checkerPage.fill('[data-testid="rental-asset-location"]', "Riyadh M39 E2E Yard");
    await checkerPage.selectOption('[data-testid="rental-asset-cost-center"]', e4CostCenterId);
    const assetRes = await Promise.all([
      checkerPage.waitForResponse(r => r.request().method()==="POST" && r.url().endsWith("/api/v1/entities/"+aeId+"/rental-assets") && r.status()===201),
      checkerPage.click('[data-testid="rental-asset-create-submit"]')
    ]).then(x=>x[0]);
    const m39AssetId=(await assetRes.json())?.data?.id;
    assert.ok(m39AssetId);
    await checkerPage.getByTestId("rental-asset-row-"+m39AssetId).waitFor();
    const assetPg=await asOwner(aeId,async(tx)=>{
      const q=await tx.query("SELECT asset_code,status,cost_center_id FROM public.rental_assets WHERE accounting_entity_id=$1 AND id=$2::uuid",[aeId,m39AssetId]);
      return q.rows[0]??null;
    });
    assert.equal(assetPg?.asset_code,m39AssetCode);
    assert.equal(assetPg?.status,"available");
    assert.equal(assetPg?.cost_center_id,e4CostCenterId);

    await checkerPage.click('[data-testid="rental-subtab-contracts"]');
    await checkerPage.waitForSelector('[data-testid="rental-contract-create-form"]');
    await checkerPage.waitForFunction((ids)=>{
      const has=(testId,value)=>{
        const el=Array.from(document.querySelectorAll("[data-testid]")).find(n=>n.getAttribute("data-testid")===testId);
        return Boolean(el&&Array.from(el.options??[]).some(o=>o.value===value));
      };
      return has("rental-contract-asset",ids.asset)&&has("rental-contract-tenant",ids.tenant)&&
        has("rental-contract-cost-center",ids.cc)&&has("rental-contract-rec-acc",ids.rec)&&
        has("rental-contract-rev-acc",ids.rev)&&has("rental-contract-dep-acc",ids.dep);
    },{asset:m39AssetId,tenant:m39Tenant.id,cc:e4CostCenterId,rec:rentalReceivableId,rev:rentalRevenueId,dep:rentalDepositLiabilityId});
    await checkerPage.selectOption('[data-testid="rental-contract-asset"]',m39AssetId);
    await checkerPage.selectOption('[data-testid="rental-contract-tenant"]',m39Tenant.id);
    await checkerPage.fill('[data-testid="rental-contract-number"]',m39ContractNo);
    await checkerPage.selectOption('[data-testid="rental-contract-lease-type"]',"operating");
    await checkerPage.selectOption('[data-testid="rental-contract-frequency"]',"monthly");
    await checkerPage.fill('[data-testid="rental-contract-count"]',"1");
    await checkerPage.fill('[data-testid="rental-contract-start"]',"2027-07-01");
    await checkerPage.fill('[data-testid="rental-contract-end"]',"2027-07-31");
    await checkerPage.fill('[data-testid="rental-contract-first-due"]',"2027-07-15");
    await checkerPage.selectOption('[data-testid="rental-contract-currency"]',"SAR");
    await checkerPage.fill('[data-testid="rental-contract-rate"]',"1.000000");
    await checkerPage.fill('[data-testid="rental-contract-rent"]',"100000");
    await checkerPage.fill('[data-testid="rental-contract-deposit"]',"50000");
    await checkerPage.fill('[data-testid="rental-contract-down-payment"]',"0");
    await checkerPage.fill('[data-testid="rental-contract-balloon"]',"0");
    await checkerPage.selectOption('[data-testid="rental-contract-cost-center"]',e4CostCenterId);
    await checkerPage.selectOption('[data-testid="rental-contract-rec-acc"]',rentalReceivableId);
    await checkerPage.selectOption('[data-testid="rental-contract-rev-acc"]',rentalRevenueId);
    await checkerPage.selectOption('[data-testid="rental-contract-dep-acc"]',rentalDepositLiabilityId);
    const contractRes=await Promise.all([
      checkerPage.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/api/v1/entities/"+aeId+"/rental-contracts")&&r.status()===201),
      checkerPage.click('[data-testid="rental-contract-create-submit"]')
    ]).then(x=>x[0]);
    const m39ContractId=(await contractRes.json())?.data?.id;
    assert.ok(m39ContractId);
    await checkerPage.getByTestId("rental-contract-row-"+m39ContractId).waitFor();
    await checkerPage.getByTestId("rental-contract-row-"+m39ContractId).click();
    await checkerPage.waitForFunction(()=>document.querySelector('[data-testid="rental-contract-status-badge"]')?.getAttribute("data-status")==="draft");
    await Promise.all([
      checkerPage.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/api/v1/entities/"+aeId+"/rental-contracts/"+m39ContractId+"/activate")&&r.status()>=200&&r.status()<300),
      checkerPage.click('[data-testid="rental-contract-activate"]')
    ]);
    await checkerPage.waitForFunction(()=>document.querySelector('[data-testid="rental-contract-status-badge"]')?.getAttribute("data-status")==="active");


    // M39 P2 — Online-only maintenance record CRUD/status/reload + BigInt minor amount + audit proof.
    await checkerPage.getByTestId("rental-maintenance-section").waitFor();
    const m39MaintenanceCode = "MNT-E2E-" + suffix;
    await checkerPage.getByTestId("rental-maintenance-record-code").fill(m39MaintenanceCode);
    await checkerPage.getByTestId("rental-maintenance-title").fill("Scheduled HVAC service");
    await checkerPage.getByTestId("rental-maintenance-date").fill("2027-07-10");
    await checkerPage.getByTestId("rental-maintenance-vendor").fill("E2E maintenance vendor");
    await checkerPage.getByTestId("rental-maintenance-expense").fill("125.00");
    const [m39MaintenanceCreateResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" &&
        r.url().endsWith("/api/v1/entities/" + aeId + "/rental-contracts/" + m39ContractId + "/maintenance-records")),
      checkerPage.getByTestId("rental-maintenance-create-submit").click(),
    ]);
    assert.equal(m39MaintenanceCreateResponse.status(), 201);
    const m39MaintenanceId = (await m39MaintenanceCreateResponse.json())?.data?.id;
    assert.ok(m39MaintenanceId);
    await checkerPage.getByTestId("rental-maintenance-row-" + m39MaintenanceId).waitFor();

    await checkerPage.getByTestId("rental-maintenance-expense-edit-" + m39MaintenanceId).fill("150.00");
    const [m39MaintenanceUpdateResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "PATCH" &&
        r.url().endsWith("/api/v1/entities/" + aeId + "/rental-contracts/" + m39ContractId + "/maintenance-records/" + m39MaintenanceId)),
      checkerPage.getByTestId("rental-maintenance-update-" + m39MaintenanceId).click(),
    ]);
    assert.equal(m39MaintenanceUpdateResponse.status(), 200);

    await checkerPage.getByTestId("rental-maintenance-edit-" + m39MaintenanceId).click();
    await checkerPage.getByTestId("rental-maintenance-edit-title-" + m39MaintenanceId).fill("Scheduled HVAC service (revised)");
    const [m39MaintenanceEditResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "PATCH" &&
        r.url().endsWith("/api/v1/entities/" + aeId + "/rental-contracts/" + m39ContractId + "/maintenance-records/" + m39MaintenanceId)),
      checkerPage.getByTestId("rental-maintenance-edit-save-" + m39MaintenanceId).click(),
    ]);
    assert.equal(m39MaintenanceEditResponse.status(), 200);
    assert.equal((await m39MaintenanceEditResponse.json())?.data?.title, "Scheduled HVAC service (revised)");

    const [m39MaintenanceStartResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "PATCH" &&
        r.url().endsWith("/api/v1/entities/" + aeId + "/rental-contracts/" + m39ContractId + "/maintenance-records/" + m39MaintenanceId)),
      checkerPage.getByTestId("rental-maintenance-start-" + m39MaintenanceId).click(),
    ]);
    assert.equal(m39MaintenanceStartResponse.status(), 200);
    const [m39MaintenanceCompleteResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "PATCH" &&
        r.url().endsWith("/api/v1/entities/" + aeId + "/rental-contracts/" + m39ContractId + "/maintenance-records/" + m39MaintenanceId)),
      checkerPage.getByTestId("rental-maintenance-complete-" + m39MaintenanceId).click(),
    ]);
    assert.equal(m39MaintenanceCompleteResponse.status(), 200);
    await checkerPage.getByTestId("rental-maintenance-row-" + m39MaintenanceId).waitFor();
    assert.equal(await checkerPage.getByTestId("rental-maintenance-update-" + m39MaintenanceId).count(), 0,
      "Completed maintenance records must not expose edit controls");

    const m39MaintenancePgProof = await asOwner(aeId, async (tx) => {
      const record = await tx.query(
        "SELECT status, expense_amount_minor::text AS expense, currency_code FROM public.rental_maintenance_records WHERE accounting_entity_id=$1 AND id=$2::uuid",
        [aeId, m39MaintenanceId]
      );
      const audit = await tx.query(
        "SELECT count(*)::int AS count FROM public.audit_logs WHERE accounting_entity_id=$1 AND entity_table='rental_maintenance_records' AND entity_id=$2::uuid",
        [aeId, m39MaintenanceId]
      );
      return { record: record.rows[0] ?? null, auditCount: audit.rows[0]?.count ?? 0 };
    });
    assert.equal(m39MaintenancePgProof.record?.status, "completed");
    assert.equal(m39MaintenancePgProof.record?.expense, "15000");
    assert.equal(m39MaintenancePgProof.record?.currency_code, "SAR");
    assert.ok(m39MaintenancePgProof.auditCount >= 3);

    await checkerPage.reload({ waitUntil: "networkidle" });
    if (await checkerPage.locator('[data-testid="auth-email-input"]').count()) {
      await signInAndSync(checkerPage, checkerEmail);
      await clickNavTestId(checkerPage, "nav-rentals");
    } else {
      await syncPageToTab(checkerPage, "nav-rentals");
    }
    await checkerPage.waitForSelector('[data-testid="rental-leases-view"]');
    await checkerPage.click('[data-testid="rental-subtab-contracts"]');
    await checkerPage.getByTestId("rental-contract-row-" + m39ContractId).click();
    await checkerPage.getByTestId("rental-maintenance-row-" + m39MaintenanceId).waitFor();
    await checkerPage.waitForFunction((id) => {
      const row = document.querySelector('[data-testid="rental-maintenance-row-' + id + '"]');
      const expense = row?.querySelector("[data-expense-minor]");
      return expense?.getAttribute("data-expense-minor") === "15000" &&
        expense.textContent?.includes("150.00 SAR") && row?.getAttribute("data-status") === "completed";
    }, m39MaintenanceId);
    console.log("M39_RENTAL_MAINTENANCE_BROWSER_E2E=PASS (CRUD, lifecycle, RLS/audit, minor-unit persistence, reload)");



    const installmentRows=await asOwner(aeId,async(tx)=>{
      const q=await tx.query("SELECT id,due_date::text,amount_due_minor::text,amount_collected_minor::text,status,journal_entry_id FROM public.rental_installments WHERE accounting_entity_id=$1 AND rental_contract_id=$2::uuid ORDER BY installment_no",[aeId,m39ContractId]);
      return q.rows;
    });
    assert.equal(installmentRows.length,1);
    const m39InstallmentId=installmentRows[0].id;
    assert.equal(String(installmentRows[0].due_date).slice(0,10),"2027-07-15");
    assert.equal(installmentRows[0].amount_due_minor,"100000");
    assert.equal(installmentRows[0].amount_collected_minor,"0");
    assert.equal(installmentRows[0].status,"due");
    assert.equal(installmentRows[0].journal_entry_id,null);

    await checkerPage.selectOption('[data-testid="rental-deposit-period"]',e4PeriodId);
    await checkerPage.fill('[data-testid="rental-deposit-date"]',"2027-07-02");
    await checkerPage.fill('[data-testid="rental-deposit-amount"]',"50000");
    await checkerPage.fill('[data-testid="rental-deposit-rate"]',"1.000000");
    await checkerPage.selectOption('[data-testid="rental-deposit-source"]',"cash");
    await checkerPage.selectOption('[data-testid="rental-deposit-cash-acc"]',accountsDb.cshSarId);
    await Promise.all([
      checkerPage.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/api/v1/entities/"+aeId+"/rental-contracts/"+m39ContractId+"/deposit/collect")&&r.status()===201),
      checkerPage.click('[data-testid="rental-deposit-collect-submit"]')
    ]);

    await checkerPage.selectOption('[data-testid="rental-inst-period"]',e4PeriodId);
    await checkerPage.fill('[data-testid="rental-inst-date"]',"2027-07-15");
    await checkerPage.fill('[data-testid="rental-inst-rate"]',"1.000000");
    await checkerPage.selectOption('[data-testid="rental-inst-source"]',"cash");
    await checkerPage.selectOption('[data-testid="rental-inst-cash-acc"]',accountsDb.cshSarId);
    await Promise.all([
      checkerPage.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/api/v1/entities/"+aeId+"/rental-contracts/"+m39ContractId+"/installments/"+m39InstallmentId+"/accrue")&&r.status()>=200&&r.status()<300),
      checkerPage.getByTestId("rental-inst-accrue-"+m39InstallmentId).click()
    ]);
    await checkerPage.getByTestId("rental-inst-collect-"+m39InstallmentId).waitFor();
    await checkerPage.fill('[data-testid="rental-inst-collect-amount"]',"40000");
    await Promise.all([
      checkerPage.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/api/v1/entities/"+aeId+"/rental-contracts/"+m39ContractId+"/installments/"+m39InstallmentId+"/collect")&&r.status()===201),
      checkerPage.getByTestId("rental-inst-collect-"+m39InstallmentId).click()
    ]);
    await checkerPage.waitForFunction(testId=>{
      const row=Array.from(document.querySelectorAll("[data-testid]")).find(n=>n.getAttribute("data-testid")===testId);
      return row?.getAttribute("data-status")==="partial";
    },"rental-inst-row-"+m39InstallmentId);
    await checkerPage.fill('[data-testid="rental-inst-collect-amount"]',"60000");
    await Promise.all([
      checkerPage.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/api/v1/entities/"+aeId+"/rental-contracts/"+m39ContractId+"/installments/"+m39InstallmentId+"/collect")&&r.status()===201),
      checkerPage.getByTestId("rental-inst-collect-"+m39InstallmentId).click()
    ]);
    await checkerPage.waitForFunction(testId=>{
      const row=Array.from(document.querySelectorAll("[data-testid]")).find(n=>n.getAttribute("data-testid")===testId);
      return row?.getAttribute("data-status")==="paid";
    },"rental-inst-row-"+m39InstallmentId);

    await checkerPage.selectOption('[data-testid="rental-settle-period"]',e4PeriodId);
    await checkerPage.fill('[data-testid="rental-settle-date"]',"2027-07-20");
    await checkerPage.fill('[data-testid="rental-settle-refund"]',"50000");
    await checkerPage.fill('[data-testid="rental-settle-forfeit"]',"0");
    await checkerPage.fill('[data-testid="rental-settle-rate"]',"1.000000");
    await checkerPage.selectOption('[data-testid="rental-settle-source"]',"cash");
    await checkerPage.selectOption('[data-testid="rental-settle-cash-acc"]',accountsDb.cshSarId);
    const settleRes=await Promise.all([
      checkerPage.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/api/v1/entities/"+aeId+"/rental-contracts/"+m39ContractId+"/deposit/settle")&&r.status()===201),
      checkerPage.click('[data-testid="rental-settle-submit"]')
    ]).then(x=>x[0]);
    const settleJson=await settleRes.json();
    assert.equal(settleJson?.data?.refund_minor,"50000");
    assert.equal(settleJson?.data?.deposit_held_minor,"0");

    await checkerPage.fill('[data-testid="rental-contract-terminate-reason"]',"M39 E2E lease fully settled");
    await Promise.all([
      checkerPage.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/api/v1/entities/"+aeId+"/rental-contracts/"+m39ContractId+"/terminate")&&r.status()>=200&&r.status()<300),
      checkerPage.click('[data-testid="rental-contract-terminate"]')
    ]);
    await checkerPage.waitForFunction(()=>document.querySelector('[data-testid="rental-contract-status-badge"]')?.getAttribute("data-status")==="terminated");

    const pgProof=await asOwner(aeId,async(tx)=>{
      const asset=await tx.query("SELECT asset_code,status,cost_center_id FROM public.rental_assets WHERE accounting_entity_id=$1 AND id=$2::uuid",[aeId,m39AssetId]);
      const contract=await tx.query("SELECT status,rental_asset_id,party_link_id,cost_center_id,rental_receivable_account_id,rental_revenue_account_id,security_deposit_liability_account_id FROM public.rental_contracts WHERE accounting_entity_id=$1 AND id=$2::uuid",[aeId,m39ContractId]);
      const inst=await tx.query("SELECT status,amount_due_minor::text,amount_collected_minor::text,journal_entry_id FROM public.rental_installments WHERE accounting_entity_id=$1 AND id=$2::uuid",[aeId,m39InstallmentId]);
      const deposits=await tx.query("SELECT kind,count(*)::int AS cnt,sum(amount_minor)::text AS total FROM public.rental_deposit_transactions WHERE accounting_entity_id=$1 AND rental_contract_id=$2::uuid GROUP BY kind ORDER BY kind",[aeId,m39ContractId]);
      const receipt=await tx.query("SELECT cr.party_link_id FROM public.rental_deposit_transactions d JOIN public.cash_receipts cr ON cr.accounting_entity_id=d.accounting_entity_id AND cr.id=d.cash_receipt_id WHERE d.accounting_entity_id=$1 AND d.rental_contract_id=$2::uuid AND d.kind='collect'",[aeId,m39ContractId]);
      const refund=await tx.query("SELECT p.party_link_id,p.status,p.amount_minor::text FROM public.rental_deposit_transactions d JOIN public.payments p ON p.accounting_entity_id=d.accounting_entity_id AND p.id=d.payment_id WHERE d.accounting_entity_id=$1 AND d.rental_contract_id=$2::uuid AND d.kind='refund'",[aeId,m39ContractId]);
      const collections=await tx.query("SELECT count(*)::int AS cnt,sum(c.amount_minor)::text AS total,count(*) FILTER(WHERE r.party_link_id IS NULL)::int AS null_party FROM public.rental_installment_collections c JOIN public.cash_receipts r ON r.accounting_entity_id=c.accounting_entity_id AND r.id=c.cash_receipt_id WHERE c.accounting_entity_id=$1 AND c.rental_contract_id=$2::uuid",[aeId,m39ContractId]);
      const journal=await tx.query("WITH ids AS (SELECT journal_entry_id FROM public.rental_installments WHERE accounting_entity_id=$1 AND rental_contract_id=$2::uuid AND journal_entry_id IS NOT NULL UNION SELECT journal_entry_id FROM public.rental_installment_collections WHERE accounting_entity_id=$1 AND rental_contract_id=$2::uuid UNION SELECT journal_entry_id FROM public.rental_deposit_transactions WHERE accounting_entity_id=$1 AND rental_contract_id=$2::uuid), totals AS (SELECT i.journal_entry_id,coalesce(sum(p.base_amount_minor),0)::text AS net FROM ids i LEFT JOIN public.postings p ON p.accounting_entity_id=$1 AND p.journal_entry_id=i.journal_entry_id GROUP BY i.journal_entry_id) SELECT count(*)::int AS cnt,count(*) FILTER(WHERE net='0')::int AS balanced FROM totals",[aeId,m39ContractId]);
      const controls=await tx.query("WITH ids AS (SELECT journal_entry_id FROM public.rental_installments WHERE accounting_entity_id=$1 AND rental_contract_id=$2::uuid AND journal_entry_id IS NOT NULL UNION SELECT journal_entry_id FROM public.rental_installment_collections WHERE accounting_entity_id=$1 AND rental_contract_id=$2::uuid UNION SELECT journal_entry_id FROM public.rental_deposit_transactions WHERE accounting_entity_id=$1 AND rental_contract_id=$2::uuid) SELECT count(*)::int AS cnt FROM public.postings p JOIN ids i ON i.journal_entry_id=p.journal_entry_id JOIN public.posting_maps m ON m.accounting_entity_id=p.accounting_entity_id AND m.account_id=p.account_id AND m.mapping_key IN ('ar_control','ap_control') WHERE p.accounting_entity_id=$1",[aeId,m39ContractId]);
      const recon=await tx.query("SELECT (SELECT variance_minor::text FROM public.v_reconciliation_ar WHERE accounting_entity_id=$1) AS ar,(SELECT variance_minor::text FROM public.v_reconciliation_ap WHERE accounting_entity_id=$1) AS ap,(SELECT variance_minor::text FROM public.v_reconciliation_inventory WHERE accounting_entity_id=$1) AS inv,(SELECT variance_minor::text FROM public.v_reconciliation_cash WHERE accounting_entity_id=$1) AS cash,(SELECT variance_minor::text FROM public.v_reconciliation_fixed_assets WHERE accounting_entity_id=$1) AS fa",[aeId]);
      return {asset:asset.rows[0]??null,contract:contract.rows[0]??null,inst:inst.rows[0]??null,deposits:deposits.rows,receipt:receipt.rows[0]??null,refund:refund.rows[0]??null,collections:collections.rows[0]??null,journal:journal.rows[0]??null,controls:controls.rows[0]?.cnt??0,recon:recon.rows[0]??null};
    });
    assert.equal(pgProof.asset?.asset_code,m39AssetCode);
    assert.equal(pgProof.asset?.status,"available");
    assert.equal(pgProof.asset?.cost_center_id,e4CostCenterId);
    assert.equal(pgProof.contract?.status,"terminated");
    assert.equal(pgProof.contract?.rental_asset_id,m39AssetId);
    assert.equal(pgProof.contract?.party_link_id,m39Tenant.id);
    assert.equal(pgProof.contract?.cost_center_id,e4CostCenterId);
    assert.equal(pgProof.contract?.rental_receivable_account_id,rentalReceivableId);
    assert.equal(pgProof.contract?.rental_revenue_account_id,rentalRevenueId);
    assert.equal(pgProof.contract?.security_deposit_liability_account_id,rentalDepositLiabilityId);
    assert.equal(pgProof.inst?.status,"paid");
    assert.equal(pgProof.inst?.amount_due_minor,"100000");
    assert.equal(pgProof.inst?.amount_collected_minor,"100000");
    assert.ok(pgProof.inst?.journal_entry_id);
    assert.deepEqual(pgProof.deposits.map(x=>[x.kind,x.cnt,x.total]).sort(),[["collect",1,"50000"],["refund",1,"50000"]].sort());
    assert.equal(pgProof.receipt?.party_link_id,null);
    assert.equal(pgProof.refund?.party_link_id,null);
    assert.equal(pgProof.refund?.status,"posted");
    assert.equal(pgProof.refund?.amount_minor,"50000");
    assert.equal(pgProof.collections?.cnt,2);
    assert.equal(pgProof.collections?.total,"100000");
    assert.equal(pgProof.collections?.null_party,2);
    assert.equal(pgProof.journal?.cnt,5);
    assert.equal(pgProof.journal?.balanced,5);
    assert.equal(pgProof.controls,0);
    for(const k of ["ar","ap","inv","cash","fa"]) assert.equal(pgProof.recon?.[k],"0","M39 reconciliation must remain zero: "+k);

    await checkerPage.reload({waitUntil:"networkidle"});
    if(await checkerPage.locator('[data-testid="auth-email-input"]').count()){
      await signInAndSync(checkerPage,checkerEmail);
      await clickNavTestId(checkerPage,"nav-rentals");
    }else{
      await syncPageToTab(checkerPage,"nav-rentals");
    }
    await checkerPage.waitForSelector('[data-testid="rental-leases-view"]');
    await checkerPage.click('[data-testid="rental-subtab-contracts"]');
    await checkerPage.getByTestId("rental-contract-row-"+m39ContractId).waitFor();
    await checkerPage.getByTestId("rental-contract-row-"+m39ContractId).click();
    await checkerPage.waitForFunction(()=>document.querySelector('[data-testid="rental-contract-status-badge"]')?.getAttribute("data-status")==="terminated");
    await checkerPage.waitForFunction(testId=>{
      const row=Array.from(document.querySelectorAll("[data-testid]")).find(n=>n.getAttribute("data-testid")===testId);
      return row?.getAttribute("data-status")==="paid";
    },"rental-inst-row-"+m39InstallmentId);
    await checkerPage.click('[data-testid="rental-subtab-assets"]');
    await checkerPage.getByTestId("rental-asset-row-"+m39AssetId).waitFor();
    await checkerPage.getByTestId("rental-asset-status-select-"+m39AssetId).waitFor();
    assert.equal(await checkerPage.getByTestId("rental-asset-status-select-"+m39AssetId).inputValue(),"available");
    const reloaded=await asOwner(aeId,async(tx)=>{
      const q=await tx.query("SELECT a.status AS asset_status,c.status AS contract_status,i.status AS installment_status,i.amount_collected_minor::text AS amount FROM public.rental_assets a JOIN public.rental_contracts c ON c.accounting_entity_id=a.accounting_entity_id AND c.rental_asset_id=a.id JOIN public.rental_installments i ON i.accounting_entity_id=c.accounting_entity_id AND i.rental_contract_id=c.id WHERE a.accounting_entity_id=$1 AND a.id=$2::uuid AND c.id=$3::uuid AND i.id=$4::uuid",[aeId,m39AssetId,m39ContractId,m39InstallmentId]);
      return q.rows[0]??null;
    });
    assert.equal(reloaded?.asset_status,"available");
    assert.equal(reloaded?.contract_status,"terminated");
    assert.equal(reloaded?.installment_status,"paid");
    assert.equal(reloaded?.amount,"100000");
    console.log("E4_M39_RENTAL_LEASES_BROWSER_E2E=PASS (Chromium M39/M28, PostgreSQL ledger/reconciliation, reload persistence)");

    // --- E4 Slice 4: M40 Projects & Time Tracking (Chromium + Maker/Checker + AUD-09 + Reload + PG) ---
    await clickNavTestId(checkerPage, "nav-operations");
    await checkerPage.getByTestId("m40-projects-time-view").waitFor();

    const m40ProjectCode = `PRJ-E2E-${suffix}`;
    await checkerPage.getByTestId("m40-project-code-input").fill(m40ProjectCode);
    await checkerPage.getByTestId("m40-project-name-input").fill("M40 E2E Consulting Project");
    await checkerPage.getByTestId("m40-project-currency-select").selectOption("SAR");
    await checkerPage.getByTestId("m40-project-budget-input").fill("100000");
    const m40CcOptions = await checkerPage.getByTestId("m40-project-cost-center-select").locator("option").count();
    if (m40CcOptions > 1) {
      await checkerPage.getByTestId("m40-project-cost-center-select").selectOption({ index: 1 });
    }
    const [m40CreateProjResp] = await Promise.all([
      checkerPage.waitForResponse(
        (r) => r.request().method() === "POST" && r.url().endsWith(`/api/v1/entities/${aeId}/projects`) && r.status() === 201
      ),
      checkerPage.getByTestId("m40-create-project-submit").click(),
    ]);
    const m40CreateProjJson = await m40CreateProjResp.json();
    const m40ProjectId = m40CreateProjJson.data.project.id;
    assert.equal(m40CreateProjJson.data.project.status, "planned");

    await checkerPage.getByTestId(`m40-project-row-${m40ProjectCode}`).waitFor();
    await Promise.all([
      checkerPage.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          r.url().endsWith(`/api/v1/entities/${aeId}/projects/${m40ProjectId}/status`) &&
          r.status() === 200
      ),
      checkerPage.getByTestId("m40-project-activate-btn").click(),
    ]);

    const m40MakerCtx = await browser.newContext();
    const m40MakerPage = await m40MakerCtx.newPage();
    attachDiagnostics(m40MakerPage);
    let m40EntryId = "";
    try {
      await m40MakerPage.goto(viteOrigin, { waitUntil: "networkidle" });
      await signInAndSync(m40MakerPage, adminMakerEmail);
      await clickNavTestId(m40MakerPage, "nav-operations");
      await m40MakerPage.getByTestId("m40-projects-time-view").waitFor();
      await m40MakerPage.getByTestId(`m40-project-row-${m40ProjectCode}`).click();
      await m40MakerPage.getByTestId("m40-time-entry-form").waitFor();

      await m40MakerPage.getByTestId("m40-time-work-date-input").fill("2026-04-15");
      await m40MakerPage.getByTestId("m40-time-duration-input").fill("45");
      await m40MakerPage.getByTestId("m40-time-rate-input").fill("10000");
      await m40MakerPage.getByTestId("m40-time-task-input").fill("M40 E2E AUD-09 Fractional Task");
      const [m40CreateEntryResp] = await Promise.all([
        m40MakerPage.waitForResponse(
          (r) =>
            r.request().method() === "POST" &&
            r.url().endsWith(`/api/v1/entities/${aeId}/projects/${m40ProjectId}/time-entries`) &&
            r.status() === 201
        ),
        m40MakerPage.getByTestId("m40-time-entry-submit-btn").click(),
      ]);
      const m40CreateEntryJson = await m40CreateEntryResp.json();
      m40EntryId = m40CreateEntryJson.data.entry.id;
      assert.equal(m40CreateEntryJson.data.entry.computed_amount_minor, "7500");

      await m40MakerPage.getByTestId(`m40-time-submit-btn-${m40EntryId}`).waitFor();
      await Promise.all([
        m40MakerPage.waitForResponse(
          (r) =>
            r.request().method() === "POST" &&
            r.url().endsWith(`/api/v1/entities/${aeId}/projects/${m40ProjectId}/time-entries/${m40EntryId}/submit`) &&
            r.status() === 200
        ),
        m40MakerPage.getByTestId(`m40-time-submit-btn-${m40EntryId}`).click(),
      ]);

      // Maker self-approval must be rejected with 403
      await m40MakerPage.getByTestId(`m40-time-approve-btn-${m40EntryId}`).waitFor();
      const [m40SelfApproveResp] = await Promise.all([
        m40MakerPage.waitForResponse(
          (r) =>
            r.request().method() === "POST" &&
            r.url().endsWith(`/api/v1/entities/${aeId}/projects/${m40ProjectId}/time-entries/${m40EntryId}/approve`)
        ),
        m40MakerPage.getByTestId(`m40-time-approve-btn-${m40EntryId}`).click(),
      ]);
      assert.equal(m40SelfApproveResp.status(), 403);
      await m40MakerPage.getByTestId("m40-error-banner").waitFor();
    } finally {
      await m40MakerCtx.close();
    }

    // Checker approves the submitted time entry
    await checkerPage.getByTestId("m40-refresh-btn").click();
    await checkerPage.getByTestId(`m40-time-approve-btn-${m40EntryId}`).waitFor();
    const [m40ApproveResp] = await Promise.all([
      checkerPage.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          r.url().endsWith(`/api/v1/entities/${aeId}/projects/${m40ProjectId}/time-entries/${m40EntryId}/approve`) &&
          r.status() === 200
      ),
      checkerPage.getByTestId(`m40-time-approve-btn-${m40EntryId}`).click(),
    ]);
    const m40ApproveJson = await m40ApproveResp.json();
    assert.equal(m40ApproveJson.data.entry.status, "approved");

    // Reload persistence check
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await clickNavTestId(checkerPage, "nav-operations");
    await checkerPage.getByTestId(`m40-project-row-${m40ProjectCode}`).waitFor();
    await checkerPage.getByTestId(`m40-project-row-${m40ProjectCode}`).click();
    await checkerPage.getByTestId(`m40-time-entry-row-${m40EntryId}`).waitFor();
    const m40SummaryCostText = await checkerPage.getByTestId("m40-summary-approved-cost").textContent();
    assert.ok(m40SummaryCostText && m40SummaryCostText.includes("75.00"), `Expected 75.00 in summary, got ${m40SummaryCostText}`);

    // Direct PostgreSQL proof for M40
    const m40PgProof = await asOwner(aeId, async (tx) => {
      const proj = await tx.query(
        `SELECT project_code, status, budget_minor::text, cost_center_id FROM public.projects WHERE accounting_entity_id = $1 AND id = $2::uuid`,
        [aeId, m40ProjectId]
      );
      const entry = await tx.query(
        `SELECT status, duration_minutes, hourly_rate_minor::text, computed_amount_minor::text FROM public.time_entries WHERE accounting_entity_id = $1 AND id = $2::uuid`,
        [aeId, m40EntryId]
      );
      const audits = await tx.query(
        `SELECT action FROM public.audit_logs WHERE accounting_entity_id = $1 AND entity_id IN ($2::uuid, $3::uuid)`,
        [aeId, m40ProjectId, m40EntryId]
      );
      return { proj: proj.rows[0] ?? null, entry: entry.rows[0] ?? null, actions: audits.rows.map((r) => r.action) };
    });
    assert.equal(m40PgProof.proj?.status, "active");
    assert.equal(m40PgProof.proj?.budget_minor, "100000");
    assert.equal(m40PgProof.entry?.status, "approved");
    assert.equal(m40PgProof.entry?.duration_minutes, 45);
    assert.equal(m40PgProof.entry?.computed_amount_minor, "7500");
    assert.ok(m40PgProof.actions.includes("project.created"));
    assert.ok(m40PgProof.actions.includes("time_entry.approved"));
    console.log("E4_M40_PROJECTS_TIME_BROWSER_E2E=PASS (Chromium M40, AUD-09 BigInt, Maker/Checker, reload persistence, PG)");

    // Create and capitalize a dedicated M32 fixed asset so M41 links to public.fixed_assets (not M39 rental_assets).
    await clickNavTestId(checkerPage, "nav-assets");
    await checkerPage.getByTestId("assets-tab-fixed").click();
    await checkerPage.waitForSelector('[data-testid="fa-category-select"]');
    await checkerPage.waitForFunction(
      () => (document.querySelector('[data-testid="fa-category-select"]')?.options.length ?? 0) > 1
    );
    const m41FixedAssetCode = "FA-M41-" + suffix;
    await checkerPage.getByTestId("fa-code-input").fill(m41FixedAssetCode);
    await checkerPage.getByTestId("fa-name-input").fill("M41 Generator Fixed Asset");
    await checkerPage.getByTestId("fa-acq-date-input").fill(m41PeriodStartDate);
    await checkerPage.getByTestId("fa-cost-input").fill("120000");
    await checkerPage.getByTestId("fa-salvage-input").fill("0");
    await checkerPage.getByTestId("fa-life-input").fill("12");
    await checkerPage.getByTestId("fa-source-type-select").selectOption("manual_cash");
    await checkerPage.getByTestId("fa-source-id-input").fill("M41-SOURCE-" + suffix);
    await waitBatch3Mutation(checkerPage, "/fixed-assets", 201, () =>
      checkerPage.getByTestId("create-fa-btn").click()
    );
    await checkerPage.getByTestId("fa-cap-period-select").selectOption(m41PeriodId);
    await checkerPage.getByTestId("fa-cap-cash-select").selectOption(accountsDb.cshSarId);
    await waitBatch3Mutation(checkerPage, "/capitalize", 200, () =>
      checkerPage.getByTestId("capitalize-fa-" + m41FixedAssetCode).click()
    );
    const m41FixedAssetRow = await asOwner(aeId, (tx) =>
      tx.query(
        `SELECT id, status FROM public.fixed_assets WHERE accounting_entity_id = $1 AND asset_code = $2`,
        [aeId, m41FixedAssetCode]
      )
    );
    const m41FixedAssetId = m41FixedAssetRow.rows[0]?.id;
    assert.ok(m41FixedAssetId, "M32 fixed asset must persist and return an id for M41 linkage");
    assert.equal(m41FixedAssetRow.rows[0]?.status, "active");

    // --- E4 Slice 5: M41 Work Orders & Maintenance (Chromium -> REST -> PostgreSQL, M32/M37/M35/M40 links) ---
    await clickNavTestId(checkerPage, "nav-operations");
    await checkerPage.getByTestId("operations-tab-work-orders").click();
    await checkerPage.getByTestId("m41-work-orders-view").waitFor();
    await checkerPage.waitForFunction(
      (ids) => {
        const has = (testId, id) => Array.from(document.querySelector('[data-testid="' + testId + '"]')?.options ?? [])
          .some((option) => option.value === id);
        return has("m41-asset-select", ids.asset) &&
          has("m41-employee-select", ids.employee) &&
          has("m41-cost-center-select", ids.costCenter) &&
          has("m41-project-select", ids.project);
      },
      { asset: m41FixedAssetId, employee: hrEmployeeId, costCenter: e4CostCenterId, project: m40ProjectId }
    );

    const m41WorkOrderNumber = "WO-M41-E2E-" + suffix;
    await checkerPage.getByTestId("m41-number-input").fill(m41WorkOrderNumber);
    await checkerPage.getByTestId("m41-title-input").fill("M41 Generator Preventive Maintenance");
    await checkerPage.getByTestId("m41-date-input").fill(m41WorkOrderDate);
    await checkerPage.getByTestId("m41-type-select").selectOption("preventive");
    await checkerPage.getByTestId("m41-estimated-cost-input").fill("12000");
    await checkerPage.getByTestId("m41-asset-select").selectOption(m41FixedAssetId);
    await checkerPage.getByTestId("m41-employee-select").selectOption(hrEmployeeId);
    await checkerPage.getByTestId("m41-cost-center-select").selectOption(e4CostCenterId);
    await checkerPage.getByTestId("m41-project-select").selectOption(m40ProjectId);
    const [m41CreateResponse] = await Promise.all([
      checkerPage.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/v1/entities/" + aeId + "/work-orders")
      ),
      checkerPage.getByTestId("m41-create-submit").click(),
    ]);
    const m41CreateBody = await m41CreateResponse.text();
    assert.equal(
      m41CreateResponse.status(),
      201,
      `M41 create must return HTTP 201; received ${m41CreateResponse.status()}: ${m41CreateBody}`
    );
    const m41CreateJson = JSON.parse(m41CreateBody);
    const m41WorkOrderId = m41CreateJson?.data?.work_order?.id;
    assert.ok(m41WorkOrderId, "M41 create must return the persisted work order id");
    assert.equal(m41CreateJson.data.work_order.status, "open");
    assert.equal(m41CreateJson.data.work_order.project_id, m40ProjectId);
    assert.equal(m41CreateJson.data.work_order.fixed_asset_id, m41FixedAssetId);
    assert.equal(m41CreateJson.data.work_order.assigned_employee_id, hrEmployeeId);
    assert.equal(m41CreateJson.data.work_order.cost_center_id, e4CostCenterId);
    await checkerPage.getByTestId("m41-work-order-" + m41WorkOrderNumber).waitFor();

    await checkerPage.getByTestId("m41-assign-employee-" + m41WorkOrderId).selectOption(hrEmployeeId);
    const [m41AssignResponse] = await Promise.all([
      checkerPage.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/v1/entities/" + aeId + "/work-orders/" + m41WorkOrderId + "/assign") &&
        response.status() === 200
      ),
      checkerPage.getByTestId("m41-assign-btn-" + m41WorkOrderId).click(),
    ]);
    assert.equal((await m41AssignResponse.json()).data.work_order.assigned_employee_id, hrEmployeeId);

    const [m41StartResponse] = await Promise.all([
      checkerPage.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/v1/entities/" + aeId + "/work-orders/" + m41WorkOrderId + "/start") &&
        response.status() === 200
      ),
      checkerPage.getByTestId("m41-start-btn-" + m41WorkOrderId).click(),
    ]);
    assert.equal((await m41StartResponse.json()).data.work_order.status, "in_progress");

    const m41SecondWorkOrderNumber = "WO-M41-E2E-SECOND-" + suffix;
    const m41SecondCreate = await signedApiRequest(checkerAuth.idToken, "POST", "/work-orders", {
      work_order_number: m41SecondWorkOrderNumber,
      title: "M41 second independent completion fixture",
      work_order_type: "preventive",
      scheduled_date: m41WorkOrderDate,
      currency_code: "SAR",
      estimated_cost_minor: "2000",
    });
    assert.equal(m41SecondCreate.status, 201);
    const m41SecondWorkOrderId = m41SecondCreate.json?.data?.work_order?.id;
    assert.ok(m41SecondWorkOrderId);
    const m41SecondStart = await signedApiRequest(
      checkerAuth.idToken, "POST", "/work-orders/" + m41SecondWorkOrderId + "/start", {}
    );
    assert.equal(m41SecondStart.status, 200);
    const [m41SecondRefresh] = await Promise.all([
      checkerPage.waitForResponse((response) =>
        response.request().method() === "GET" &&
        response.url().split("?")[0].endsWith("/api/v1/entities/" + aeId + "/work-orders")
      ),
      checkerPage.getByTestId("m41-refresh-btn").click(),
    ]);
    assert.equal(m41SecondRefresh.status(), 200);
    const m41SecondCard = checkerPage.getByTestId("m41-work-order-" + m41SecondWorkOrderNumber);
    await m41SecondCard.waitFor();

    // assignEmployee state is scoped by work-order id: changing one selector must not mutate the other.
    const m41FirstAssignControl = checkerPage.getByTestId("m41-assign-employee-" + m41WorkOrderId);
    const m41SecondAssignControl = checkerPage.getByTestId("m41-assign-employee-" + m41SecondWorkOrderId);
    const m41FirstAssignBefore = await m41FirstAssignControl.inputValue();
    const m41SecondAssignBefore = await m41SecondAssignControl.inputValue();
    const m41AlternateEmployee = hrEmployeeSecondId;
    const m41AssignableIds = await m41FirstAssignControl.locator("option").evaluateAll((options) =>
      options.map((option) => option.value)
    );
    assert.ok(m41AssignableIds.includes(m41AlternateEmployee), "second active employee must be selectable for assignment isolation proof");
    await m41FirstAssignControl.selectOption(m41AlternateEmployee);
    assert.equal(await m41SecondAssignControl.inputValue(), m41SecondAssignBefore, "changing first work-order assignment must not alter second work-order selection");
    await m41FirstAssignControl.selectOption(m41FirstAssignBefore);

    // Operator can close work orders in the field without seeing or sending financial costs.
    // Reload clears the prior checker session so the login form is available for the operator identity.
    await checkerPage.reload({ waitUntil: "networkidle" });
    // Operator intentionally lacks fiscal_period.read; assert its 403 while retaining 200 context and work-order access.
    await signInAndSync(checkerPage, operatorEmail, { fiscalPeriodStatus: 403 });
    await clickNavTestId(checkerPage, "nav-operations");
    await checkerPage.getByTestId("operations-tab-work-orders").click();
    const m41OperatorFirstCard = checkerPage.getByTestId("m41-work-order-" + m41WorkOrderNumber);
    const m41OperatorSecondCard = checkerPage.getByTestId("m41-work-order-" + m41SecondWorkOrderNumber);
    await m41OperatorFirstCard.waitFor();
    await m41OperatorSecondCard.waitFor();
    assert.equal(await m41OperatorFirstCard.getByTestId("m41-actual-cost-input-" + m41WorkOrderId).count(), 0, "operator must not see actual-cost input");
    assert.equal(await m41OperatorFirstCard.getByTestId("m41-complete-btn-" + m41WorkOrderId).count(), 1, "operator must retain field-completion action");
    const m41CompletionNotesInput = m41OperatorFirstCard.getByTestId("m41-completion-notes-input-" + m41WorkOrderId);
    const m41SecondCompletionNotesInput = m41OperatorSecondCard.getByTestId("m41-completion-notes-input-" + m41SecondWorkOrderId);
    await m41CompletionNotesInput.fill("First order field completion notes.");
    await m41SecondCompletionNotesInput.fill("Second order field completion notes.");
    assert.equal(await m41CompletionNotesInput.inputValue(), "First order field completion notes.");
    assert.equal(await m41SecondCompletionNotesInput.inputValue(), "Second order field completion notes.");

    const [m41CompleteRequest, m41CompleteResponse] = await Promise.all([
      checkerPage.waitForRequest((request) =>
        request.method() === "POST" &&
        request.url().endsWith("/api/v1/entities/" + aeId + "/work-orders/" + m41WorkOrderId + "/complete")
      ),
      checkerPage.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/v1/entities/" + aeId + "/work-orders/" + m41WorkOrderId + "/complete") &&
        response.status() === 200
      ),
      m41OperatorFirstCard.getByTestId("m41-complete-btn-" + m41WorkOrderId).click(),
    ]).then(([request, response]) => [request, response]);
    const m41CompletePayload = JSON.parse(m41CompleteRequest.postData() ?? "").payload;
    assert.equal("actual_cost_minor" in m41CompletePayload, false, "operator completion request must omit financial actual cost");
    assert.equal(m41CompletePayload.completion_notes, "First order field completion notes.");
    const m41CompleteJson = await m41CompleteResponse.json();
    assert.equal(m41CompleteJson.data.work_order.status, "completed");
    assert.equal(m41CompleteJson.data.work_order.actual_cost_minor, null);
    assert.equal(m41CompleteJson.data.work_order.actual_cost_recorded, false);

    const [m41SecondCompleteRequest, m41SecondCompleteResponse] = await Promise.all([
      checkerPage.waitForRequest((request) =>
        request.method() === "POST" &&
        request.url().endsWith("/api/v1/entities/" + aeId + "/work-orders/" + m41SecondWorkOrderId + "/complete")
      ),
      checkerPage.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/v1/entities/" + aeId + "/work-orders/" + m41SecondWorkOrderId + "/complete") &&
        response.status() === 200
      ),
      m41OperatorSecondCard.getByTestId("m41-complete-btn-" + m41SecondWorkOrderId).click(),
    ]).then(([request, response]) => [request, response]);
    const m41SecondCompletePayload = JSON.parse(m41SecondCompleteRequest.postData() ?? "").payload;
    assert.equal("actual_cost_minor" in m41SecondCompletePayload, false, "second operator completion must also omit financial cost");
    assert.equal(m41SecondCompletePayload.completion_notes, "Second order field completion notes.");
    assert.equal((await m41SecondCompleteResponse.json()).data.work_order.actual_cost_minor, null);

    // Owner returns to the same records and performs one-time financial pricing after field completion.
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await clickNavTestId(checkerPage, "nav-operations");
    await checkerPage.getByTestId("operations-tab-work-orders").click();
    const m41OwnerFirstCard = checkerPage.getByTestId("m41-work-order-" + m41WorkOrderNumber);
    const m41OwnerSecondCard = checkerPage.getByTestId("m41-work-order-" + m41SecondWorkOrderNumber);
    await m41OwnerFirstCard.waitFor();
    await m41OwnerSecondCard.waitFor();
    await m41OwnerFirstCard.getByTestId("m41-pending-pricing-" + m41WorkOrderId).waitFor();
    await m41OwnerSecondCard.getByTestId("m41-pending-pricing-" + m41SecondWorkOrderId).waitFor();
    await m41OwnerFirstCard.getByTestId("m41-price-actual-cost-input-" + m41WorkOrderId).fill("13500");
    await m41OwnerSecondCard.getByTestId("m41-price-actual-cost-input-" + m41SecondWorkOrderId).fill("2500");
    const [m41PriceResponse] = await Promise.all([
      checkerPage.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/v1/entities/" + aeId + "/work-orders/" + m41WorkOrderId + "/actual-cost") &&
        response.status() === 200
      ),
      m41OwnerFirstCard.getByTestId("m41-price-actual-cost-btn-" + m41WorkOrderId).click(),
    ]);
    const m41Priced = await m41PriceResponse.json();
    assert.equal(m41Priced.data.work_order.actual_cost_minor, "13500");
    assert.equal(m41Priced.data.work_order.cost_variance_minor, "1500");
    const [m41SecondPriceResponse] = await Promise.all([
      checkerPage.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/v1/entities/" + aeId + "/work-orders/" + m41SecondWorkOrderId + "/actual-cost") &&
        response.status() === 200
      ),
      m41OwnerSecondCard.getByTestId("m41-price-actual-cost-btn-" + m41SecondWorkOrderId).click(),
    ]);
    assert.equal((await m41SecondPriceResponse.json()).data.work_order.actual_cost_minor, "2500");
    await m41OwnerFirstCard.getByTestId("m41-price-actual-cost-btn-" + m41WorkOrderId).waitFor({ state: "detached" });
    assert.equal(await m41OwnerFirstCard.getByTestId("m41-price-actual-cost-btn-" + m41WorkOrderId).count(), 0, "first one-time pricing action must disappear after saving");
    await m41OwnerSecondCard.getByTestId("m41-price-actual-cost-btn-" + m41SecondWorkOrderId).waitFor({ state: "detached" });
    assert.equal(await m41OwnerSecondCard.getByTestId("m41-price-actual-cost-btn-" + m41SecondWorkOrderId).count(), 0, "second one-time pricing action must disappear after saving");

    const m41PgProof = await asOwner(aeId, async (tx) => {
      const row = await tx.query(
        `SELECT status, estimated_cost_minor::text, actual_cost_minor::text,
                project_id, fixed_asset_id, assigned_employee_id, cost_center_id
         FROM public.work_orders
         WHERE accounting_entity_id = $1 AND id = $2::uuid`,
        [aeId, m41WorkOrderId]
      );
      const audits = await tx.query(
        `SELECT action FROM public.audit_logs
         WHERE accounting_entity_id = $1 AND entity_table = 'work_orders' AND entity_id = $2::uuid`,
        [aeId, m41WorkOrderId]
      );
      return { workOrder: row.rows[0] ?? null, actions: audits.rows.map((row) => row.action) };
    });
    assert.equal(m41PgProof.workOrder?.status, "completed");
    assert.equal(m41PgProof.workOrder?.estimated_cost_minor, "12000");
    assert.equal(m41PgProof.workOrder?.actual_cost_minor, "13500");
    assert.equal(m41PgProof.workOrder?.project_id, m40ProjectId);
    assert.equal(m41PgProof.workOrder?.fixed_asset_id, m41FixedAssetId);
    assert.equal(m41PgProof.workOrder?.assigned_employee_id, hrEmployeeId);
    assert.equal(m41PgProof.workOrder?.cost_center_id, e4CostCenterId);
    assert.ok(m41PgProof.actions.includes("work_order.created"));
    assert.ok(m41PgProof.actions.includes("work_order.assigned"));
    assert.ok(m41PgProof.actions.includes("work_order.started"));
    assert.ok(m41PgProof.actions.includes("work_order.completed"));

    // Reload the browser and reopen M41 to prove durable completed state and immutable UI controls.
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await clickNavTestId(checkerPage, "nav-operations");
    await checkerPage.getByTestId("operations-tab-work-orders").click();
    const m41ReloadedCard = checkerPage.getByTestId("m41-work-order-" + m41WorkOrderNumber);
    await m41ReloadedCard.waitFor();
    assert.equal(await m41ReloadedCard.getByTestId("m41-status-" + m41WorkOrderId).getAttribute("data-status"), "completed");
    const m41ReloadedText = await m41ReloadedCard.innerText();
    assert.match(m41ReloadedText, /135(?:\.00)?/, "M41 actual cost must remain visible after reload");
    assert.match(m41ReloadedText, /15(?:\.00)?/, "M41 variance must remain visible after reload");
    assert.equal(await m41ReloadedCard.getByTestId("m41-edit-btn-" + m41WorkOrderId).count(), 0, "Completed row must hide Edit after reload");
    assert.equal(await m41ReloadedCard.getByTestId("m41-complete-btn-" + m41WorkOrderId).count(), 0, "Completed row must hide Complete after reload");
    assert.equal(await m41ReloadedCard.getByTestId("m41-cancel-btn-" + m41WorkOrderId).count(), 0, "Completed row must hide Cancel after reload");
    assert.equal(await m41ReloadedCard.getByTestId("m41-actual-cost-input-" + m41WorkOrderId).count(), 0, "Completed row must hide actual-cost input after reload");
    console.log("E4_M41_RELOAD_FREEZE=PASS (completed state and costs survive reload; edit/complete/cancel controls absent)");

    // A finalized order may remain unpriced; the UI exposes a one-time owner pricing action.
    const m41PendingNumber = "WO-M41-PENDING-" + suffix;
    const m41PendingCreate = await signedApiRequest(checkerAuth.idToken, "POST", "/work-orders", {
      work_order_number: m41PendingNumber,
      title: "M41 completed pending pricing fixture",
      work_order_type: "corrective",
      scheduled_date: m41WorkOrderDate,
      currency_code: "SAR",
      estimated_cost_minor: "7000",
    });
    assert.equal(m41PendingCreate.status, 201);
    const m41PendingId = m41PendingCreate.json?.data?.work_order?.id;
    assert.ok(m41PendingId);
    const m41PendingComplete = await signedApiRequest(
      checkerAuth.idToken, "POST", "/work-orders/" + m41PendingId + "/complete",
      { completion_notes: "Field work completed; pricing pending." }
    );
    assert.equal(m41PendingComplete.status, 200);
    assert.equal(m41PendingComplete.json.data.work_order.actual_cost_minor, null, "field completion must preserve unknown actual cost as NULL");
    assert.equal(m41PendingComplete.json.data.work_order.actual_cost_recorded, false);
    const [m41PendingRefresh] = await Promise.all([
      checkerPage.waitForResponse((response) =>
        response.request().method() === "GET" &&
        response.url().split("?")[0].endsWith("/api/v1/entities/" + aeId + "/work-orders")
      ),
      checkerPage.getByTestId("m41-refresh-btn").click(),
    ]);
    assert.equal(m41PendingRefresh.status(), 200);
    const m41PendingCard = checkerPage.getByTestId("m41-work-order-" + m41PendingNumber);
    await m41PendingCard.waitFor();
    await m41PendingCard.getByTestId("m41-pending-pricing-" + m41PendingId).waitFor();
    const m41PendingPriceInput = m41PendingCard.getByTestId("m41-price-actual-cost-input-" + m41PendingId);
    await m41PendingPriceInput.fill("7500");
    const [m41PendingPriceResponse] = await Promise.all([
      checkerPage.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/v1/entities/" + aeId + "/work-orders/" + m41PendingId + "/actual-cost") &&
        response.status() === 200
      ),
      m41PendingCard.getByTestId("m41-price-actual-cost-btn-" + m41PendingId).click(),
    ]);
    assert.equal((await m41PendingPriceResponse.json()).data.work_order.actual_cost_minor, "7500");
    await m41PendingCard.getByTestId("m41-price-actual-cost-btn-" + m41PendingId).waitFor({ state: "detached" });
    assert.equal(await m41PendingCard.getByTestId("m41-price-actual-cost-btn-" + m41PendingId).count(), 0, "pricing action must disappear after the one-time actual is saved");
    await m41PendingCard.getByTestId("m41-pending-pricing-" + m41PendingId).waitFor({ state: "detached" });
    assert.equal(await m41PendingCard.getByTestId("m41-pending-pricing-" + m41PendingId).count(), 0, "pending-pricing badge must disappear after pricing");

    // Owner cost semantics: only completed work orders enter official variance.
    const m41OpenFixture = await signedApiRequest(checkerAuth.idToken, "POST", "/work-orders", {
      work_order_number: "WO-M41-OPEN-" + suffix,
      title: "M41 open indicative fixture",
      work_order_type: "calibration",
      scheduled_date: m41WorkOrderDate,
      currency_code: "SAR",
      estimated_cost_minor: "1000",
    });
    assert.equal(m41OpenFixture.status, 201);
    const m41ProgressFixture = await signedApiRequest(checkerAuth.idToken, "POST", "/work-orders", {
      work_order_number: "WO-M41-PROGRESS-" + suffix,
      title: "M41 in-progress indicative fixture",
      work_order_type: "calibration",
      scheduled_date: m41WorkOrderDate,
      currency_code: "SAR",
      estimated_cost_minor: "2500",
    });
    assert.equal(m41ProgressFixture.status, 201);
    const m41ProgressId = m41ProgressFixture.json?.data?.work_order?.id;
    assert.ok(m41ProgressId);
    const m41StartFixture = await signedApiRequest(
      checkerAuth.idToken, "POST", "/work-orders/" + m41ProgressId + "/start", {}
    );
    assert.equal(m41StartFixture.status, 200);

    const m41CancelledFixture = await signedApiRequest(checkerAuth.idToken, "POST", "/work-orders", {
      work_order_number: "WO-M41-CANCELLED-" + suffix,
      title: "M41 cancelled incurred-spend fixture",
      work_order_type: "calibration",
      scheduled_date: m41WorkOrderDate,
      currency_code: "SAR",
      estimated_cost_minor: "2000",
    });
    assert.equal(m41CancelledFixture.status, 201);
    const m41CancelledId = m41CancelledFixture.json?.data?.work_order?.id;
    assert.ok(m41CancelledId);
    const m41CancelledSecondFixture = await signedApiRequest(checkerAuth.idToken, "POST", "/work-orders", {
      work_order_number: "WO-M41-CANCELLED-SECOND-" + suffix,
      title: "M41 second independent cancellation fixture",
      work_order_type: "calibration",
      scheduled_date: m41WorkOrderDate,
      currency_code: "SAR",
      estimated_cost_minor: "1000",
    });
    assert.equal(m41CancelledSecondFixture.status, 201);
    const m41CancelledSecondId = m41CancelledSecondFixture.json?.data?.work_order?.id;
    assert.ok(m41CancelledSecondId);

    const cancelEffectsBefore = await asOwner(aeId, async (tx) => {
      const result = await tx.query(
        `SELECT
           (SELECT count(*)::text FROM public.journal_entries) AS journal_entries,
           (SELECT count(*)::text FROM public.postings) AS postings,
           (SELECT count(*)::text FROM public.item_batch_movements) AS item_batch_movements,
           (SELECT count(*)::text FROM public.payments) AS payments`
      );
      return result.rows[0];
    });
    const [m41CancelListResponse] = await Promise.all([
      checkerPage.waitForResponse((response) =>
        response.request().method() === "GET" &&
        response.url().split("?")[0].endsWith("/api/v1/entities/" + aeId + "/work-orders")
      ),
      checkerPage.getByTestId("m41-refresh-btn").click(),
    ]);
    assert.equal(m41CancelListResponse.status(), 200);
    const cancelledCard = checkerPage.getByTestId("m41-work-order-WO-M41-CANCELLED-" + suffix);
    const cancelledSecondCard = checkerPage.getByTestId("m41-work-order-WO-M41-CANCELLED-SECOND-" + suffix);
    await cancelledCard.waitFor();
    await cancelledSecondCard.waitFor();
    const firstCancelReasonInput = cancelledCard.getByTestId("m41-cancel-reason-" + m41CancelledId);
    const firstCancelCostInput = cancelledCard.getByTestId("m41-cancel-actual-cost-input-" + m41CancelledId);
    const secondCancelReasonInput = cancelledSecondCard.getByTestId("m41-cancel-reason-" + m41CancelledSecondId);
    const secondCancelCostInput = cancelledSecondCard.getByTestId("m41-cancel-actual-cost-input-" + m41CancelledSecondId);
    await firstCancelReasonInput.fill("First order cancellation reason.");
    await firstCancelCostInput.fill("750");
    await secondCancelReasonInput.fill("Second order cancellation reason.");
    await secondCancelCostInput.fill("850");
    assert.equal(await firstCancelReasonInput.inputValue(), "First order cancellation reason.");
    assert.equal(await firstCancelCostInput.inputValue(), "750");
    assert.equal(await secondCancelReasonInput.inputValue(), "Second order cancellation reason.");
    assert.equal(await secondCancelCostInput.inputValue(), "850");
    const [m41CancelRequest, m41CancelResponse] = await Promise.all([
      checkerPage.waitForRequest((request) =>
        request.method() === "POST" &&
        request.url().endsWith("/api/v1/entities/" + aeId + "/work-orders/" + m41CancelledId + "/cancel")
      ),
      checkerPage.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/v1/entities/" + aeId + "/work-orders/" + m41CancelledId + "/cancel") &&
        response.status() === 200
      ),
      cancelledCard.getByTestId("m41-cancel-btn-" + m41CancelledId).click(),
    ]).then(([request, response]) => [request, response]);
    const m41CancelPayload = JSON.parse(m41CancelRequest.postData() ?? "").payload;
    assert.equal(m41CancelPayload.actual_cost_minor, "750", "First cancellation request must carry only its own actual spend");
    assert.equal(m41CancelPayload.cancellation_reason, "First order cancellation reason.", "First cancellation request must carry only its own reason");
    const m41CancelJson = await m41CancelResponse.json();
    assert.equal(m41CancelJson.data.work_order.status, "cancelled");
    assert.equal(m41CancelJson.data.work_order.actual_cost_minor, "750");
    await secondCancelReasonInput.waitFor({ state: "visible" });
    await secondCancelCostInput.waitFor({ state: "visible" });
    assert.equal(await secondCancelReasonInput.inputValue(), "Second order cancellation reason.", "Cancelling the first order must not clear the second order reason");
    assert.equal(await secondCancelCostInput.inputValue(), "850", "Cancelling the first order must not clear the second order actual spend");
    const [m41SecondCancelRequest, m41SecondCancelResponse] = await Promise.all([
      checkerPage.waitForRequest((request) =>
        request.method() === "POST" &&
        request.url().endsWith("/api/v1/entities/" + aeId + "/work-orders/" + m41CancelledSecondId + "/cancel")
      ),
      checkerPage.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/v1/entities/" + aeId + "/work-orders/" + m41CancelledSecondId + "/cancel") &&
        response.status() === 200
      ),
      cancelledSecondCard.getByTestId("m41-cancel-btn-" + m41CancelledSecondId).click(),
    ]).then(([request, response]) => [request, response]);
    const m41SecondCancelPayload = JSON.parse(m41SecondCancelRequest.postData() ?? "").payload;
    assert.equal(m41SecondCancelPayload.actual_cost_minor, "850", "Second cancellation request must carry its own spend, not the first order's spend");
    assert.equal(m41SecondCancelPayload.cancellation_reason, "Second order cancellation reason.", "Second cancellation request must carry its own reason, not the first order's reason");
    const m41SecondCancelJson = await m41SecondCancelResponse.json();
    assert.equal(m41SecondCancelJson.data.work_order.actual_cost_minor, "850");

    const cancelProof = await asOwner(aeId, async (tx) => {
      const row = await tx.query(
        `SELECT status, actual_cost_minor::text
         FROM public.work_orders
         WHERE accounting_entity_id = $1 AND id = $2::uuid`,
        [aeId, m41CancelledId]
      );
      const audit = await tx.query(
        `SELECT action, summary FROM public.audit_logs
         WHERE accounting_entity_id = $1 AND entity_table = 'work_orders' AND entity_id = $2::uuid
         ORDER BY created_at_utc DESC LIMIT 1`,
        [aeId, m41CancelledId]
      );
      const effects = await tx.query(
        `SELECT
           (SELECT count(*)::text FROM public.journal_entries) AS journal_entries,
           (SELECT count(*)::text FROM public.postings) AS postings,
           (SELECT count(*)::text FROM public.item_batch_movements) AS item_batch_movements,
           (SELECT count(*)::text FROM public.payments) AS payments`
      );
      const reconciliation = await tx.query(
        `SELECT 'AR' AS ledger, variance_minor::text FROM public.v_reconciliation_ar
         UNION ALL SELECT 'AP', variance_minor::text FROM public.v_reconciliation_ap
         UNION ALL SELECT 'INVENTORY', variance_minor::text FROM public.v_reconciliation_inventory
         UNION ALL SELECT 'CASH', variance_minor::text FROM public.v_reconciliation_cash
         UNION ALL SELECT 'FIXED_ASSETS', variance_minor::text FROM public.v_reconciliation_fixed_assets WHERE accounting_entity_id = $1`,
        [aeId]
      );
      return {
        row: row.rows[0] ?? null,
        audit: audit.rows[0] ?? null,
        effects: effects.rows[0] ?? null,
        reconciliation: reconciliation.rows,
      };
    });
    assert.equal(cancelProof.row?.status, "cancelled");
    assert.equal(cancelProof.row?.actual_cost_minor, "750");
    assert.equal(cancelProof.audit?.action, "work_order.cancelled");
    assert.match(cancelProof.audit?.summary ?? "", /actual_cost_minor=750/);
    assert.deepEqual(cancelProof.effects, cancelEffectsBefore, "cancel actual spend must create zero GL journal/posting, inventory movement or payment rows");
    assert.equal(cancelProof.reconciliation.length, 5);
    for (const row of cancelProof.reconciliation) {
      assert.equal(row.variance_minor, "0", `${row.ledger} reconciliation must remain 0.00 after cancellation with actual spend`);
    }

    const [m41SummaryResponse] = await Promise.all([
      checkerPage.waitForResponse((response) =>
        response.request().method() === "GET" &&
        response.url().split("?")[0].endsWith("/api/v1/entities/" + aeId + "/work-orders")
      ),
      checkerPage.getByTestId("m41-refresh-btn").click(),
    ]);
    assert.equal(m41SummaryResponse.status(), 200);
    const m41Summary = (await m41SummaryResponse.json()).data.summary;
    assert.deepEqual(m41Summary.totals_by_currency, [{
      currency_code: "SAR",
      total_estimated_cost_minor: "21000",
      total_actual_cost_minor: "23500",
      total_cost_variance_minor: "2500",
    }]);
    assert.deepEqual(m41Summary.ongoing_totals_by_currency, [{
      currency_code: "SAR",
      open_count: 1,
      in_progress_count: 1,
      total_estimated_cost_minor: "3500",
      total_actual_cost_minor: null,
      indicative_cost_variance_minor: null,
    }]);
    assert.deepEqual(m41Summary.cancelled_actuals_by_currency, [{
      currency_code: "SAR",
      cancelled_count: 2,
      actual_spent_minor: "1600",
    }]);
    await checkerPage.getByTestId("m41-ongoing-cost-summary").waitFor();
    await checkerPage.getByTestId("m41-cancelled-actuals-summary").waitFor();
    console.log("E4_M41_STATUS_COST_SEMANTICS_BROWSER_E2E=PASS (completed-only official variance; ongoing indicative; cancelled incurred spend separate)");
    console.log("E4_M41_WORK_ORDERS_BROWSER_E2E=PASS (Chromium M41, M32 asset, M37 employee, M35 cost center, M40 project, AUD-09 BigInt variance, PostgreSQL persistence)");

    // --- E4 Slice 6: M42 BOM (active M18 items; structural-only; no inventory/accounting effects) ---
    const m42ComponentA = await signedApiRequest(checkerAuth.idToken, "POST", "/items", {
      sku: "BOM-COMP-A-" + suffix, name: "M42 Component A", item_type: "service", uom_id: uomId,
      valuation_method: "fifo", default_unit_price_minor: "0", revenue_account_id: revAccId,
    });
    const m42ComponentB = await signedApiRequest(checkerAuth.idToken, "POST", "/items", {
      sku: "BOM-COMP-B-" + suffix, name: "M42 Component B", item_type: "service", uom_id: uomId,
      valuation_method: "fifo", default_unit_price_minor: "0", revenue_account_id: revAccId,
    });
    assert.equal(m42ComponentA.status, 201);
    assert.equal(m42ComponentB.status, 201);
    const m42ComponentAId = m42ComponentA.json.resource_id;
    const m42ComponentBId = m42ComponentB.json.resource_id;
    const m42BomCode = "BOM-M42-" + suffix;
    const m42Before = await asOwner(aeId, async (tx) => {
      const q = await tx.query(`SELECT
        (SELECT count(*)::text FROM public.journal_entries WHERE accounting_entity_id=$1) AS journal_entries,
        (SELECT count(*)::text FROM public.postings WHERE accounting_entity_id=$1) AS postings,
        (SELECT count(*)::text FROM public.item_batch_movements WHERE accounting_entity_id=$1) AS item_batch_movements,
        (SELECT count(*)::text FROM public.payments WHERE accounting_entity_id=$1) AS payments,
        (SELECT count(*)::text FROM public.production_orders WHERE accounting_entity_id=$1) AS production_orders`, [aeId]);
      return q.rows[0];
    });
    await clickNavTestId(checkerPage, "nav-operations");
    await checkerPage.getByTestId("operations-tab-boms").click();
    await checkerPage.getByTestId("m42-bom-view").waitFor();
    await checkerPage.getByTestId("m42-code").fill(m42BomCode);
    await checkerPage.getByTestId("m42-finished-item").selectOption(svcItemId);
    await checkerPage.getByTestId("m42-output-qty").fill("1000");
    await checkerPage.getByTestId("m42-unit-scale").selectOption("2");
    await checkerPage.getByTestId("m42-component-0").selectOption(m42ComponentAId);
    await checkerPage.getByTestId("m42-component-qty-0").fill("500");
    await checkerPage.getByTestId("m42-add-line").click();
    await checkerPage.getByTestId("m42-component-1").selectOption(m42ComponentBId);
    await checkerPage.getByTestId("m42-component-qty-1").fill("250");
    const m42CreatePath = "**/api/v1/entities/" + aeId + "/boms";
    await checkerPage.route(m42CreatePath, async (route) => route.fulfill({
      status: 422,
      contentType: "application/json",
      body: JSON.stringify({ ok: false, error: { code: "VALIDATION_FAILED", message: "Injected M42 save failure." } }),
    }));
    await checkerPage.getByTestId("m42-save").click();
    await checkerPage.getByTestId("m42-error").waitFor();
    assert.ok((await checkerPage.getByTestId("m42-error").innerText()).length > 0, "M42 failed save must show an error banner");
    await checkerPage.unroute(m42CreatePath);
    console.log("M42_ERROR_BANNER_SAVE_BROWSER_E2E=PASS");
    const [m42CreateResponse] = await Promise.all([
      checkerPage.waitForResponse(r => r.request().method()==="POST" && r.url().endsWith("/api/v1/entities/"+aeId+"/boms")),
      checkerPage.getByTestId("m42-save").click(),
    ]);
    const m42CreateBody = await m42CreateResponse.text();
    assert.equal(m42CreateResponse.status(),201,`M42 create must return 201: ${m42CreateBody}`);
    const m42CreateJson = JSON.parse(m42CreateBody);
    const m42BomId = m42CreateJson?.data?.bom?.id;
    assert.ok(m42BomId,"M42 create must persist a BOM id");
    assert.equal(m42CreateJson.data.bom.lines.length,2);
    await checkerPage.getByTestId("m42-edit-"+m42BomId).waitFor({ state: "visible" });
    await checkerPage.getByTestId("m42-edit-"+m42BomId).click();
    await checkerPage.getByTestId("m42-component-0").waitFor();
    await checkerPage.getByTestId("m42-component-qty-0").fill("600");
    const [m42UpdateResponse] = await Promise.all([
      checkerPage.waitForResponse(r => r.request().method()==="PATCH" && r.url().endsWith("/api/v1/entities/"+aeId+"/boms/"+m42BomId)),
      checkerPage.getByTestId("m42-save").click(),
    ]);
    assert.equal(m42UpdateResponse.status(),200,"M42 component update must persist through REST");
    const m42UpdateJson=await m42UpdateResponse.json();
    assert.equal(m42UpdateJson.data.bom.lines[0].required_qty_scaled,"600");
    // The accountant Maker has bom.read only: rows are visible, but all write actions stay hidden.
    await clickNavTestId(makerPage, "nav-operations");
    await makerPage.getByTestId("operations-tab-boms").click();
    await makerPage.getByTestId("m42-bom-view").waitFor();
    await makerPage.getByTestId("m42-bom-" + m42BomId).waitFor();
    assert.equal(await makerPage.getByTestId("m42-edit-" + m42BomId).count(), 0, "bom.read-only must not render edit");
    assert.equal(await makerPage.getByTestId("m42-deactivate-" + m42BomId).count(), 0, "bom.read-only must not render deactivate");
    assert.equal(await makerPage.getByTestId("m42-code").count(), 0, "bom.read-only must not render create/edit form");
    assert.equal(await makerPage.getByTestId("m42-save").count(), 0, "bom.read-only must not render save");
    console.log("M42_READ_ONLY_RBAC_BROWSER_E2E=PASS");

    await checkerPage.getByTestId("m42-deactivate-"+m42BomId).click();
    await checkerPage.getByTestId("m42-deactivation-reason").waitFor({ state: "visible" });
    await checkerPage.getByTestId("m42-deactivation-reason").fill("Superseded by approved BOM revision.");
    const m42DeactivatePath = "**/api/v1/entities/" + aeId + "/boms/" + m42BomId + "/deactivate";
    await checkerPage.route(m42DeactivatePath, async (route) => route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({ ok: false, error: { code: "CONFLICT", message: "Injected M42 deactivate conflict." } }),
    }));
    await checkerPage.getByTestId("m42-confirm-deactivate").click();
    await checkerPage.getByTestId("m42-error").waitFor();
    assert.ok((await checkerPage.getByTestId("m42-error").innerText()).length > 0, "M42 failed deactivate must show an error banner");
    await checkerPage.unroute(m42DeactivatePath);
    console.log("M42_ERROR_BANNER_DEACTIVATE_BROWSER_E2E=PASS");
    const [m42DeactivateResponse] = await Promise.all([
      checkerPage.waitForResponse(r => r.request().method()==="POST" && r.url().endsWith("/api/v1/entities/"+aeId+"/boms/"+m42BomId+"/deactivate")),
      checkerPage.getByTestId("m42-confirm-deactivate").click(),
    ]);
    assert.equal(m42DeactivateResponse.status(),200,"M42 deactivation must persist through REST");
    const m42PgProof = await asOwner(aeId, async tx => {
      const h=await tx.query("SELECT id,bom_code,is_active,version_number,deactivation_reason FROM public.bom_headers WHERE accounting_entity_id=$1 AND id=$2::uuid",[aeId,m42BomId]);
      const l=await tx.query("SELECT component_item_id,line_no,required_qty_scaled::text FROM public.bom_lines WHERE accounting_entity_id=$1 AND bom_header_id=$2::uuid ORDER BY line_no",[aeId,m42BomId]);
      const a=await tx.query("SELECT action FROM public.audit_logs WHERE accounting_entity_id=$1 AND entity_table='bom_headers' AND entity_id=$2::uuid ORDER BY created_at_utc",[aeId,m42BomId]);
      const q=await tx.query(`SELECT
        (SELECT count(*)::text FROM public.journal_entries WHERE accounting_entity_id=$1) AS journal_entries,
        (SELECT count(*)::text FROM public.postings WHERE accounting_entity_id=$1) AS postings,
        (SELECT count(*)::text FROM public.item_batch_movements WHERE accounting_entity_id=$1) AS item_batch_movements,
        (SELECT count(*)::text FROM public.payments WHERE accounting_entity_id=$1) AS payments,
        (SELECT count(*)::text FROM public.production_orders WHERE accounting_entity_id=$1) AS production_orders`,[aeId]);
      return {header:h.rows[0],lines:l.rows,audits:a.rows.map(x=>x.action),effects:q.rows[0]};
    });
    assert.equal(m42PgProof.header?.is_active,false);
    assert.equal(m42PgProof.header?.deactivation_reason,"Superseded by approved BOM revision.");
    assert.equal(m42PgProof.lines.length,2);
    assert.equal(m42PgProof.lines[0]?.required_qty_scaled,"600");
    assert.ok(m42PgProof.audits.includes("bom.create"));
    assert.ok(m42PgProof.audits.includes("bom.update"));
    assert.ok(m42PgProof.audits.includes("bom.deactivate"));
    for(const key of ["journal_entries","postings","item_batch_movements","payments","production_orders"]) assert.equal(m42PgProof.effects?.[key],m42Before[key],`M42 must not change ${key}`);
    await checkerPage.reload({waitUntil:"networkidle"});
    await signInAndSync(checkerPage,checkerEmail);
    await clickNavTestId(checkerPage,"nav-operations");
    await checkerPage.getByTestId("operations-tab-boms").click();
    const m42Reloaded=checkerPage.getByTestId("m42-bom-"+m42BomId);
    await m42Reloaded.waitFor();
    assert.match(await m42Reloaded.innerText(),/Inactive|معطلة/);
    assert.equal(await checkerPage.getByTestId("m42-edit-"+m42BomId).count(),0,"Inactive BOM must hide edit controls after reload");
    assert.equal(await checkerPage.getByTestId("m42-deactivate-"+m42BomId).count(),0,"Inactive BOM must hide deactivate controls after reload");
    console.log("E4_M42_BOM_BROWSER_E2E=PASS (Chromium create/update/deactivate/reload, active M18 items, audit trail, zero accounting/inventory/production effects)");

    // --- E4 Slice 7: M43 Production Orders — independent BOM, exact two-layer FIFO cost, operator UI ---
    const m43Suffix = randomUUID().slice(0, 8).toUpperCase();
    const m43OrderNumber = "M43-PO-" + m43Suffix;
    const m43RawItemRes = await signedApiRequest(checkerAuth.idToken, "POST", "/items", {
      sku: "M43-RAW-" + m43Suffix, name: "M43 Raw Material " + m43Suffix,
      item_type: "stock", uom_id: e3UomId, valuation_method: "fifo", default_unit_price_minor: "0",
      inventory_account_id: invAccId, cogs_account_id: cogsAccId, revenue_account_id: revAccId,
    });
    assert.equal(m43RawItemRes.status, 201, "M43 raw stock item seed must return 201");
    const m43RawItemId = m43RawItemRes.json.resource_id;
    const m43FinishedItemRes = await signedApiRequest(checkerAuth.idToken, "POST", "/items", {
      sku: "M43-FG-" + m43Suffix, name: "M43 Finished Good " + m43Suffix,
      item_type: "stock", uom_id: e3UomId, valuation_method: "fifo", default_unit_price_minor: "0",
      inventory_account_id: invAccId, cogs_account_id: cogsAccId, revenue_account_id: revAccId,
    });
    assert.equal(m43FinishedItemRes.status, 201, "M43 finished stock item seed must return 201");
    const m43FinishedItemId = m43FinishedItemRes.json.resource_id;

    const m43OpeningJeId = randomUUID();
    const m43DocNo = "M43-OPEN-" + m43Suffix;
    const m43Today = new Date().toISOString().slice(0, 10);
    await asOwner(aeId, async (tx) => {
      const coveringPeriod = await tx.query(
        `SELECT id FROM public.fiscal_periods
          WHERE accounting_entity_id=$1 AND status='open'
            AND start_date <= $2::date AND end_date >= $2::date
          ORDER BY start_date DESC LIMIT 1`,
        [aeId, m43Today]
      );
      assert.ok(coveringPeriod.rows[0]?.id, "M43 opening journal must use an existing open fiscal period covering today");
      const m43PeriodId = coveringPeriod.rows[0].id;
      const seq = await tx.query("SELECT public.fn_allocate_document_sequence($1::uuid, 'GLOBAL', 'JE_ENTRY_NUM')::text AS seq", [aeId]);
      await tx.query(
        `INSERT INTO public.journal_entries (
           id, accounting_entity_id, site_id, document_number, entry_number, fiscal_period_id,
           entry_date, description, idempotency_key, request_hash, entity_name_snapshot,
           created_by_user_id, created_by_name, created_by_role, updated_by_user_id, updated_by_name
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,repeat('a',64),
                   'Al-Mizan Batch 3 Holding SA',$10,'Salma Batch3 Checker','owner',$10,'Salma Batch3 Checker')`,
        [m43OpeningJeId, aeId, siteId, m43DocNo, seq.rows[0].seq, m43PeriodId, m43Today, "M43 opening stock", "m43-opening-" + m43Suffix, checkerId]
      );
      await tx.query(
        `INSERT INTO public.postings (
           accounting_entity_id, journal_entry_id, line_no, account_id, currency_code,
           amount_minor, exchange_rate, base_amount_minor, memo
         ) VALUES
           ($1,$2,1,$3,'SAR',100,1.000000,100,'M43 opening inventory'),
           ($1,$2,2,$4,'SAR',-100,1.000000,-100,'M43 opening equity')`,
        [aeId, m43OpeningJeId, invAccId, openingEquityId]
      );
      const m43SeedLayers = [{ qty: 100, unitCost: 34, totalCost: 34 }, { qty: 200, unitCost: 33, totalCost: 66 }];
      for (const [index, layer] of m43SeedLayers.entries()) {
        const movementId = randomUUID();
        const movementNo = m43DocNo + "-" + (index + 1);
        const occurred = new Date(Date.parse(m43Today + "T00:00:00.000Z") + index * 1000).toISOString();
        await tx.query(
          `INSERT INTO public.stock_movements (
             id, accounting_entity_id, document_number, item_id, warehouse_id, movement_type,
             quantity_scaled, unit_scale, unit_cost_minor, total_cost_minor, journal_entry_id,
             created_by_user_id, created_by_name, created_at_utc
           ) VALUES ($1,$2,$3,$4,$5,'receipt',$6,2,$7,$8,$9,$10,'Salma Batch3 Checker',$11)`,
          [movementId, aeId, movementNo, m43RawItemId, e3WarehouseId, layer.qty, layer.unitCost, layer.totalCost, m43OpeningJeId, checkerId, occurred]
        );
        await tx.query(
          `INSERT INTO public.inventory_fifo_layers (
             accounting_entity_id, item_id, warehouse_id, source_movement_id,
             received_at_utc, initial_qty_scaled, remaining_qty_scaled, unit_scale, unit_cost_minor
           ) VALUES ($1,$2,$3,$4,$5,$6,$6,2,$7)`,
          [aeId, m43RawItemId, e3WarehouseId, movementId, occurred, layer.qty, layer.unitCost]
        );
      }
      await tx.query(
        `INSERT INTO public.warehouse_stock (
           accounting_entity_id, warehouse_id, item_id, on_hand_qty_scaled, reserved_qty_scaled
         ) VALUES ($1,$2,$3,300,0)`,
        [aeId, e3WarehouseId, m43RawItemId]
      );
    });

    // This BOM is deliberately independent from the M42 lifecycle fixtures.
    const m43BomRes = await signedApiRequest(checkerAuth.idToken, "POST", "/boms", {
      bom_code: "M43-BOM-" + m43Suffix, finished_item_id: m43FinishedItemId,
      output_qty_scaled: "300", unit_scale: 2,
      lines: [{ component_item_id: m43RawItemId, line_no: 1, required_qty_scaled: "300", unit_scale: 2 }],
    });
    assert.equal(m43BomRes.status, 201, "M43 independent BOM must return 201");
    const m43BomId = m43BomRes.json.data?.bom?.id;
    assert.ok(m43BomId, "M43 BOM id must be returned");

    await clickNavTestId(operatorPage, "nav-operations");
    await operatorPage.getByTestId("operations-tab-production-orders").click();
    await operatorPage.getByTestId("m43-production-orders-view").waitFor();
    await operatorPage.getByTestId("m43-order-number").fill(m43OrderNumber);
    await operatorPage.getByTestId("m43-bom").selectOption(String(m43BomId));
    await operatorPage.getByTestId("m43-warehouse").selectOption(e3WarehouseId);
    await operatorPage.getByTestId("m43-planned-qty").fill("300");
    const [m43CreateResponse] = await Promise.all([
      operatorPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/production-orders")),
      operatorPage.getByTestId("m43-save").click(),
    ]);
    assert.equal(m43CreateResponse.status(), 201, "M43 operator create must return 201");
    const m43CreatedRow = operatorPage.getByTestId("m43-order-" + m43OrderNumber);
    await m43CreatedRow.waitFor();
    assert.equal(await operatorPage.getByTestId("m43-cost-" + m43OrderNumber).count(), 0, "operator must not see material cost");

    const [m43ReleaseResponse] = await Promise.all([
      operatorPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/release")),
      operatorPage.getByTestId("m43-release-" + m43OrderNumber).click(),
    ]);
    assert.equal(m43ReleaseResponse.status(), 200);
    await operatorPage.getByTestId("m43-complete-" + m43OrderNumber).waitFor();
    const [m43CompleteResponse] = await Promise.all([
      operatorPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith("/complete")),
      operatorPage.getByTestId("m43-complete-" + m43OrderNumber).click(),
    ]);
    assert.equal(m43CompleteResponse.status(), 200);
    const m43OperatorResponse = await m43CompleteResponse.json();
    assert.equal(m43OperatorResponse.data.production_order.status, "completed");
    assert.equal(m43OperatorResponse.data.production_order.total_material_cost_minor, null);
    assert.equal(m43OperatorResponse.data.production_order.currency_code, null);
    assert.equal(m43OperatorResponse.data.production_order.journal_entry_id, null);
    await m43CreatedRow.waitFor();
    await operatorPage.getByTestId("m43-complete-" + m43OrderNumber).waitFor({ state: "detached" });
    assert.equal(await operatorPage.getByTestId("m43-cost-" + m43OrderNumber).count(), 0);
    await operatorPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(operatorPage, operatorEmail, { fiscalPeriodStatus: 403 });
    await operatorPage.getByTestId("nav-operations").waitFor();
    await clickNavTestId(operatorPage, "nav-operations");
    await operatorPage.getByTestId("operations-tab-production-orders").click();
    await operatorPage.getByTestId("m43-order-" + m43OrderNumber).waitFor();
    assert.equal(await operatorPage.getByTestId("m43-cost-" + m43OrderNumber).count(), 0, "operator cost redaction must persist after page reload");

    const m43Persisted = await asOwner(aeId, async (tx) => {
      const order = await tx.query(
        `SELECT id,status,total_material_cost_minor::text AS total_material_cost_minor,journal_entry_id
           FROM public.production_orders WHERE accounting_entity_id=$1 AND order_number=$2`,
        [aeId, m43OrderNumber]
      );
      const m43FinishedLayers = await tx.query(
        `SELECT count(*)::int AS count,
                sum(round(remaining_qty_scaled::numeric*unit_cost_minor::numeric/power(10::numeric,unit_scale)))::text AS total_cost
           FROM public.inventory_fifo_layers WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=$3 AND remaining_qty_scaled>0`,
        [aeId, e3WarehouseId, m43FinishedItemId]
      );
      const movements = await tx.query(
        `SELECT movement_type,sum(quantity_scaled)::text AS quantity FROM public.stock_movements
          WHERE accounting_entity_id=$1 AND document_number=$2 GROUP BY movement_type`,
        [aeId, m43OrderNumber]
      );
      const stock = await tx.query(
        `SELECT item_id,on_hand_qty_scaled::text AS quantity FROM public.warehouse_stock
          WHERE accounting_entity_id=$1 AND warehouse_id=$2 AND item_id=ANY($3::uuid[])`,
        [aeId, e3WarehouseId, [m43RawItemId,m43FinishedItemId]]
      );
      const postings = await tx.query(
        `SELECT sum(amount_minor)::text AS net,count(*)::int AS lines FROM public.postings
          WHERE accounting_entity_id=$1 AND journal_entry_id=$2`,
        [aeId, order.rows[0].journal_entry_id]
      );
      return { order: order.rows[0], layers: m43FinishedLayers.rows[0], movements: movements.rows, stock: stock.rows, postings: postings.rows[0] };
    });
    assert.equal(m43Persisted.order.status, "completed");
    assert.equal(m43Persisted.order.total_material_cost_minor, "100");
    assert.ok(m43Persisted.order.journal_entry_id);
    assert.equal(m43Persisted.layers.count, 2);
    assert.equal(m43Persisted.layers.total_cost, "100", "two finished FIFO layers must reconcile exactly to 100 minor units");
    assert.deepEqual(m43Persisted.movements.map((x) => [x.movement_type,x.quantity]).sort(), [["issue","-300"],["receipt","300"]]);
    assert.equal(m43Persisted.stock.find((x) => x.item_id === m43RawItemId)?.quantity, "0");
    assert.equal(m43Persisted.stock.find((x) => x.item_id === m43FinishedItemId)?.quantity, "300");
    assert.equal(m43Persisted.postings.net, "0");
    assert.equal(m43Persisted.postings.lines, 2);

    await clickNavTestId(checkerPage, "nav-operations");
    await checkerPage.getByTestId("operations-tab-production-orders").click();
    const m43OwnerRow = checkerPage.getByTestId("m43-order-" + m43OrderNumber);
    await m43OwnerRow.waitFor();
    const m43OwnerCost = checkerPage.getByTestId("m43-cost-" + m43OrderNumber);
    await m43OwnerCost.waitFor();
    assert.match(await m43OwnerCost.innerText(), /^100 SAR$/);
    const m43ArabicView = checkerPage.getByTestId("m43-production-orders-view");
    assert.match(await m43ArabicView.innerText(), /أوامر الإنتاج والتصنيع/);
    assert.equal(await checkerPage.getByTestId("layout-root").evaluate((el) => el.classList.contains("dark")), false, "initial Light theme must be active");
    await clickNavTestId(checkerPage, "nav-settings");
    await checkerPage.getByTestId("settings-tab-general").click();
    await checkerPage.getByRole("button", { name: "English (LTR)" }).click();
    await checkerPage.getByRole("button", { name: "Switch to Dark Mode" }).click();
    await clickNavTestId(checkerPage, "nav-operations");
    await checkerPage.getByTestId("operations-tab-production-orders").click();
    await checkerPage.getByText("Production & Manufacturing Orders (M43)").waitFor();
    assert.equal(await checkerPage.getByTestId("layout-root").evaluate((el) => el.classList.contains("dark")), true, "Dark theme must apply to the shared shell and M43 descendants");
    assert.equal(await checkerPage.getByTestId("m43-cost-" + m43OrderNumber).innerText(), "100 SAR");
    console.log("E4_M43_PRODUCTION_ORDERS_BROWSER_E2E=PASS (operator UI lifecycle, independent BOM, exact two-layer FIFO cost, GL, stock, owner cost visibility and operator redaction)");

    // Direct PostgreSQL Zero-Variance, M03/M06/M45/M48/M55 & Audit Log Assertions
    const pgCheck = await asOwner(aeId, async (tx) => {
      const ar = await tx.query(`SELECT variance_minor::text FROM public.v_reconciliation_ap WHERE accounting_entity_id = $1`, [aeId]);
      const recAr = await tx.query(`SELECT variance_minor::text FROM public.v_reconciliation_ar WHERE accounting_entity_id = $1`, [aeId]);
      const inv = await tx.query(`SELECT variance_minor::text FROM public.v_reconciliation_inventory WHERE accounting_entity_id = $1`, [aeId]);
      const cash = await tx.query(`SELECT variance_minor::text FROM public.v_reconciliation_cash WHERE accounting_entity_id = $1`, [aeId]);
      const fa = await tx.query(`SELECT variance_minor::text FROM public.v_reconciliation_fixed_assets WHERE accounting_entity_id = $1`, [aeId]);
      const audits = await tx.query(`SELECT action FROM public.audit_logs WHERE accounting_entity_id = $1`, [aeId]);
      const m45Audits = await tx.query(
        `SELECT count(*)::int AS cnt
         FROM public.audit_logs
         WHERE accounting_entity_id = $1 AND entity_table = 'approval_instances' AND entity_id = $2::uuid AND action = 'approval.approved'`,
        [aeId, m45ApprovalId]
      );
      const journalRow = await tx.query(
        `SELECT code, name, journal_type FROM public.journals WHERE accounting_entity_id = $1 AND code = 'GEN-E2E' LIMIT 1`,
        [aeId]
      );
      const partyRow = await tx.query(
        `SELECT wpi.display_name, pl.code, pl.party_kind
         FROM public.accounting_entity_party_links pl
         JOIN public.workspace_party_identities wpi ON wpi.id = pl.workspace_party_id
         WHERE pl.accounting_entity_id = $1 AND pl.code = 'UP-E2E-01'
         LIMIT 1`,
        [aeId]
      );
      const configRow = await tx.query(
        `SELECT scope_type, config_namespace, config_key, config_value::text AS config_value
         FROM public.configuration_entries
         WHERE accounting_entity_id = $1 AND config_namespace = 'accounting' AND config_key = 'default_coa_mode'
         LIMIT 1`,
        [aeId]
      );
      const approvalRow = await tx.query(
        `SELECT id, status, maker_user_id, checker_user_id
         FROM public.approval_instances
         WHERE accounting_entity_id = $1 AND id = $2::uuid
         LIMIT 1`,
        [aeId, m45ApprovalId]
      );
      const m01Reversal = await tx.query(
        `SELECT original.id, reversal.id AS reversed_by_id, reversal.reversal_of_id
         FROM public.journal_entries original
         LEFT JOIN public.journal_entries reversal
           ON reversal.accounting_entity_id = original.accounting_entity_id
          AND reversal.reversal_of_id = original.id
         WHERE original.accounting_entity_id = $1 AND original.id = $2::uuid
         LIMIT 1`,
        [aeId, postedJeId]
      );
      const m01Net = await tx.query(
        `WITH target_entries AS (
           SELECT id
           FROM public.journal_entries
           WHERE accounting_entity_id = $1
             AND (id = $2::uuid OR reversal_of_id = $2::uuid)
         ),
         per_account AS (
           SELECT p.account_id, p.currency_code,
                  COALESCE(SUM(p.amount_minor), 0) AS net_minor,
                  COALESCE(SUM(p.base_amount_minor), 0) AS net_base_minor
           FROM public.postings p
           JOIN target_entries te ON te.id = p.journal_entry_id
           WHERE p.accounting_entity_id = $1
           GROUP BY p.account_id, p.currency_code
         )
         SELECT
           (SELECT COUNT(*)::int FROM target_entries) AS entry_count,
           COUNT(*)::int AS account_currency_count,
           COUNT(*) FILTER (WHERE net_minor <> 0)::int AS nonzero_minor_accounts,
           COUNT(*) FILTER (WHERE net_base_minor <> 0)::int AS nonzero_base_accounts
         FROM per_account`,
        [aeId, postedJeId]
      );
      const m02Account = await tx.query(
        `SELECT id, code, name, account_class, normal_side, is_postable, is_active
         FROM public.ledger_accounts
         WHERE accounting_entity_id = $1 AND id = $2::uuid
         LIMIT 1`,
        [aeId, m02AccountId]
      );
      const m02PostingMap = await tx.query(
        `SELECT id, mapping_key, account_id, is_active
         FROM public.posting_maps
         WHERE accounting_entity_id = $1 AND mapping_key = 'purchase_expense'
         LIMIT 1`,
        [aeId]
      );
      const m02AccountAudit = await tx.query(
        `SELECT COUNT(*)::int AS cnt
         FROM public.audit_logs
         WHERE accounting_entity_id = $1
           AND entity_table = 'ledger_accounts'
           AND entity_id = $2::uuid
           AND action = 'account.created'`,
        [aeId, m02AccountId]
      );
      const m02PostingMapAudit = await tx.query(
        `SELECT COUNT(*)::int AS cnt
         FROM public.audit_logs
         WHERE accounting_entity_id = $1
           AND entity_table = 'posting_maps'
           AND entity_id = (
             SELECT id FROM public.posting_maps
             WHERE accounting_entity_id = $1 AND mapping_key = 'purchase_expense'
           )
           AND action = 'posting_map.upserted'`,
        [aeId]
      );
      const e4Dimension = await tx.query(
        `SELECT id, code, name, is_active
         FROM public.analytical_dimensions
         WHERE accounting_entity_id = $1 AND id = $2::uuid
         LIMIT 1`,
        [aeId, e4DimensionId]
      );
      const e4CostCenter = await tx.query(
        `SELECT id, code, name, dimension_id, is_active
         FROM public.cost_centers
         WHERE accounting_entity_id = $1 AND id = $2::uuid
         LIMIT 1`,
        [aeId, e4CostCenterId]
      );
      const e4Budget = await tx.query(
        `SELECT id, code, name, status, enforcement_mode
         FROM public.budgets
         WHERE accounting_entity_id = $1 AND id = $2::uuid
         LIMIT 1`,
        [aeId, e4BudgetId]
      );
      const e4BudgetLine = await tx.query(
        `SELECT fiscal_period_id, account_id, cost_center_id, budgeted_minor::text
         FROM public.budget_lines
         WHERE accounting_entity_id = $1 AND budget_id = $2::uuid
         ORDER BY line_no ASC LIMIT 1`,
        [aeId, e4BudgetId]
      );
      const e4Posting = await tx.query(
        `SELECT p.account_id, p.cost_center_id, p.base_amount_minor::text
         FROM public.postings p
         WHERE p.accounting_entity_id = $1
           AND p.journal_entry_id = $2::uuid
           AND p.cost_center_id = $3::uuid`,
        [aeId, e4InBudgetJeId, e4CostCenterId]
      );
      const e4BlockedCount = await tx.query(
        `SELECT COUNT(*)::int AS cnt
         FROM public.journal_entries
         WHERE accounting_entity_id = $1
           AND description = 'E4 Over Budget Blocked'`,
        [aeId]
      );
      return {
        ap: ar.rows[0]?.variance_minor,
        ar: recAr.rows[0]?.variance_minor,
        inv: inv.rows[0]?.variance_minor,
        cash: cash.rows[0]?.variance_minor,
        fa: fa.rows[0]?.variance_minor,
        actions: audits.rows.map((r) => r.action),
        m45ApprovedAuditCount: m45Audits.rows[0]?.cnt ?? 0,
        journal: journalRow.rows[0] ?? null,
        party: partyRow.rows[0] ?? null,
        config: configRow.rows[0] ?? null,
        approval: approvalRow.rows[0] ?? null,
        m01Reversal: m01Reversal.rows[0] ?? null,
        m01Net: m01Net.rows[0] ?? null,
        m02Account: m02Account.rows[0] ?? null,
        m02PostingMap: m02PostingMap.rows[0] ?? null,
        m02AccountAuditCount: m02AccountAudit.rows[0]?.cnt ?? 0,
        m02PostingMapAuditCount: m02PostingMapAudit.rows[0]?.cnt ?? 0,
        e4Dimension: e4Dimension.rows[0] ?? null,
        e4CostCenter: e4CostCenter.rows[0] ?? null,
        e4Budget: e4Budget.rows[0] ?? null,
        e4BudgetLine: e4BudgetLine.rows[0] ?? null,
        e4Posting: e4Posting.rows[0] ?? null,
        e4BlockedJeCount: e4BlockedCount.rows[0]?.cnt ?? 0,
      };
    });

    assert.equal(pgCheck.ar, "0", `Direct PG AR variance must be 0, got ${pgCheck.ar}`);
    assert.equal(pgCheck.ap, "0", `Direct PG AP variance must be 0, got ${pgCheck.ap}`);
    assert.equal(pgCheck.inv, "0", `Direct PG INVENTORY variance must be 0, got ${pgCheck.inv}`);
    assert.equal(pgCheck.cash, "0", `Direct PG CASH variance must be 0, got ${pgCheck.cash}`);
    assert.equal(pgCheck.fa, "0", `Direct PG FIXED_ASSETS variance must be 0, got ${pgCheck.fa}`);
    assert.equal(pgCheck.journal?.code, "GEN-E2E", "Direct PG journals table must contain GEN-E2E");
    assert.equal(pgCheck.journal?.journal_type, "general", "GEN-E2E journal_type must be general");
    assert.equal(pgCheck.party?.code, "UP-E2E-01", "Direct PG party link must contain UP-E2E-01");
    assert.equal(pgCheck.party?.party_kind, "both", "UP-E2E-01 party_kind must be both");
    assert.equal(pgCheck.config?.scope_type, "ACCOUNTING_ENTITY", "Direct PG configuration_entries scope_type must be ACCOUNTING_ENTITY");
    assert.equal(JSON.parse(pgCheck.config?.config_value ?? "null"), "EXTENDED_UNIVERSAL", "Direct PG configuration_entries value must be EXTENDED_UNIVERSAL");
    assert.equal(pgCheck.approval?.id, m45ApprovalId, "Direct PG approval_instances id must match m45ApprovalId");
    assert.equal(pgCheck.approval?.status, "approved", "Direct PG approval_instances status must be approved");
    assert.equal(pgCheck.approval?.maker_user_id, adminMakerId, "Direct PG approval_instances maker_user_id must match adminMakerId");
    assert.equal(pgCheck.approval?.checker_user_id, checkerId, "Direct PG approval_instances checker_user_id must match checkerId");
    assert.ok(
      pgCheck.approval?.checker_user_id && pgCheck.approval?.checker_user_id !== pgCheck.approval?.maker_user_id,
      "Direct PG approval_instances must enforce checker_user_id <> maker_user_id"
    );
    assert.equal(pgCheck.m45ApprovedAuditCount, 1, "Direct PG audit_logs must record exactly 1 approval.approved for m45ApprovalId");
    assert.equal(pgCheck.m01Reversal?.id, postedJeId, "M01 original journal entry must persist in PostgreSQL");
    assert.ok(pgCheck.m01Reversal?.reversed_by_id, "M01 original journal entry must link to its reversal");
    assert.equal(pgCheck.m01Reversal?.reversal_of_id, postedJeId, "M01 reversal must point back to the original entry");
    assert.equal(pgCheck.m01Net?.entry_count, 2, "M01 must persist exactly the original and its reversal");
    assert.equal(pgCheck.m01Net?.account_currency_count, 2, "M01 reversal must preserve both original account/currency legs");
    assert.equal(pgCheck.m01Net?.nonzero_minor_accounts, 0, "M01 original + reversal must net to zero per account/currency in transaction minor units");
    assert.equal(pgCheck.m01Net?.nonzero_base_accounts, 0, "M01 original + reversal must net to zero per account/currency in base minor units");
    assert.equal(pgCheck.m02Account?.id, m02AccountId, "M02 created account must persist under the active accounting entity");
    assert.equal(pgCheck.m02Account?.code, "5990", "M02 persisted account code must match the UI input");
    assert.equal(pgCheck.m02Account?.account_class, "expense", "M02 persisted account class must match the UI input");
    assert.equal(pgCheck.m02Account?.normal_side, "debit", "M02 persisted account normal side must match the UI input");
    assert.equal(pgCheck.m02Account?.is_postable, true, "M02 posting-map target must be postable");
    assert.equal(pgCheck.m02PostingMap?.mapping_key, "purchase_expense", "M02 purchase_expense posting map must persist");
    assert.equal(pgCheck.m02PostingMap?.account_id, m02AccountId, "M02 posting map must point to the account created through the UI");
    assert.equal(pgCheck.m02PostingMap?.is_active, true, "M02 posting map must remain active");
    assert.equal(pgCheck.m02AccountAuditCount, 1, "M02 account creation must append exactly one account.created audit event");
    assert.equal(pgCheck.m02PostingMapAuditCount, 1, "M02 posting map update must append exactly one posting_map.upserted audit event");
    assert.equal(pgCheck.e4Dimension?.code, "DEPT", "M35 analytical dimension must persist in PostgreSQL");
    assert.equal(pgCheck.e4CostCenter?.code, "CC-E4-OPS", "M35 cost center must persist in PostgreSQL");
    assert.equal(pgCheck.e4CostCenter?.dimension_id, e4DimensionId, "M35 cost center must link to dimension_id");
    assert.equal(pgCheck.e4Budget?.code, "BUD-E4-BLK", "M36 budget must persist in PostgreSQL");
    assert.equal(pgCheck.e4Budget?.status, "approved", "M36 budget must persist as approved");
    assert.equal(pgCheck.e4Budget?.enforcement_mode, "block_over_budget", "M36 budget enforcement_mode must persist");
    assert.equal(pgCheck.e4BudgetLine?.budgeted_minor, "1000", "M36 budget line must store exact 1000 minor units");
    assert.equal(pgCheck.e4BudgetLine?.cost_center_id, e4CostCenterId, "M36 budget line must link to e4CostCenterId");
    assert.equal(pgCheck.e4Posting?.cost_center_id, e4CostCenterId, "Postings row must attribute e4CostCenterId");
    assert.equal(pgCheck.e4Posting?.base_amount_minor, "600", "Postings row must persist exact 600 base_amount_minor");
    assert.equal(pgCheck.e4BlockedJeCount, 0, "Blocked over-budget attempt must leave ZERO orphan journal_entries/postings");
    assert.ok(pgCheck.actions.includes("export.csv"), "Audit log must contain export.csv");
    assert.ok(pgCheck.actions.includes("fiscal_period.lock"), "Audit log must contain fiscal_period.lock");
    assert.ok(pgCheck.actions.includes("fiscal_period.annual_close"), "Audit log must contain fiscal_period.annual_close");
    assert.ok(pgCheck.actions.includes("configuration.upsert"), "Audit log must contain configuration.upsert");
    assert.ok(pgCheck.actions.includes("approval.approved"), "Audit log must contain approval.approved");
    assert.ok(pgCheck.actions.includes("quota.reserve"), "Audit log must contain quota.reserve");
    assert.ok(pgCheck.actions.includes("quota.consume"), "Audit log must contain quota.consume");
    assert.ok(pgCheck.actions.includes("quota.release"), "Audit log must contain quota.release");
    assert.ok(pgCheck.actions.includes("custom_field.create_def"), "Audit log must contain custom_field.create_def");
    assert.ok(pgCheck.actions.includes("custom_field.set_pii_value"), "Audit log must contain custom_field.set_pii_value");
    assert.ok(pgCheck.actions.includes("declarative_rule.upsert"), "Audit log must contain declarative_rule.upsert");
    assert.ok(pgCheck.actions.includes("compliance_pack.subscribe"), "Audit log must contain compliance_pack.subscribe");
    assert.ok(pgCheck.actions.includes("device.enroll"), "Audit log must contain device.enroll");
    assert.ok(pgCheck.actions.includes("device.verify_signature"), "Audit log must contain device.verify_signature");
    assert.ok(pgCheck.actions.includes("device.revoked"), "Audit log must contain device.revoked");
    assert.ok(pgCheck.actions.includes("audit_log.export_csv"), "Audit log must contain audit_log.export_csv");
    assert.ok(pgCheck.actions.includes("journal_entry.post"), "Audit log must contain journal_entry.post");
    assert.ok(pgCheck.actions.includes("journal_entry.reverse"), "Audit log must contain journal_entry.reverse");
    assert.ok(pgCheck.actions.includes("account.created"), "Audit log must contain account.created");
    assert.ok(pgCheck.actions.includes("dimension.create"), "Audit log must contain dimension.create");
    assert.ok(pgCheck.actions.includes("cost_center.create"), "Audit log must contain cost_center.create");
    assert.ok(pgCheck.actions.includes("budget.create"), "Audit log must contain budget.create");
    assert.ok(pgCheck.actions.includes("budget.approve"), "Audit log must contain budget.approve");

    // M47 + M49 — real Chromium Online-Only UI lifecycle (sites, target-read upload, archive, purge).
    await adminExec.query(
      `INSERT INTO public.projects (id, accounting_entity_id, project_code, name, currency_code, status)
       VALUES ($1,$2,$3,'M47 M49 Browser E2E Project','SAR','active')`,
      [randomUUID(), aeId, `M47M49-${suffix}`]
    );
    const m47M49Project = await pool.query(
      "SELECT id FROM public.projects WHERE accounting_entity_id=$1 AND project_code=$2",
      [aeId, `M47M49-${suffix}`]
    );
    const m47M49ProjectId = m47M49Project.rows[0]?.id;
    assert.ok(m47M49ProjectId, "M47/M49 E2E target project must exist");
    const m47M49NetBefore = await pool.query(
      "SELECT COALESCE(sum(p.amount_minor),0)::text AS net FROM public.postings p WHERE p.accounting_entity_id=$1",
      [aeId]
    );

    await syncPageToTab(checkerPage, "nav-operations");
    await checkerPage.waitForSelector('[data-testid="operations-tab-sites-attachments"]');
    const [m47SitesListResponse, m49AttachmentsListResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && new URL(r.url()).pathname.endsWith(`/entities/${aeId}/sites`)),
      checkerPage.waitForResponse((r) => r.request().method() === "GET" && new URL(r.url()).pathname.endsWith(`/entities/${aeId}/attachments`)),
      checkerPage.click('[data-testid="operations-tab-sites-attachments"]'),
    ]);
    assert.equal(m47SitesListResponse.status(), 200, "M47 sites must load from the live API");
    assert.equal(m49AttachmentsListResponse.status(), 200, "M49 attachments must load from the live API");
    await checkerPage.getByTestId("m47-m49-workspace").waitFor();

    const m47SiteCode = `E2E-${suffix}`;
    const m47SiteName = `E2E Site ${suffix}`;
    const m47Parent = await pool.query("SELECT id FROM public.sites WHERE accounting_entity_id=$1 AND is_main=true LIMIT 1", [aeId]);
    assert.ok(m47Parent.rows[0]?.id, "M47 parent site must exist");
    await checkerPage.getByTestId("m47-site-parent").selectOption(String(m47Parent.rows[0].id));
    await checkerPage.getByTestId("m47-site-code").fill(m47SiteCode);
    await checkerPage.getByTestId("m47-site-name").fill(m47SiteName);
    const [m47CreateResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith(`/entities/${aeId}/sites`)),
      checkerPage.getByTestId("m47-create-site").click(),
    ]);
    assert.equal(m47CreateResponse.status(), 201, "M47 site create must return 201");
    const m47CreateBody = await m47CreateResponse.json();
    const m47CreatedSiteId = m47CreateBody?.data?.site?.id;
    assert.ok(m47CreatedSiteId, "M47 site ID must be returned");
    const m47SiteRow = checkerPage.getByTestId(`m47-site-${m47CreatedSiteId}`);
    await m47SiteRow.waitFor();
    await m47SiteRow.getByText(/Parent:/).waitFor();
    await m47SiteRow.getByTestId(`m47-edit-site-${m47CreatedSiteId}`).click();
    await checkerPage.getByTestId("m47-edit-site-code").fill(`${m47SiteCode}-EDIT`);
    await checkerPage.getByTestId("m47-edit-site-name").fill(`${m47SiteName} Edited`);
    const [m47EditResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname.endsWith(`/sites/${m47CreatedSiteId}`)),
      checkerPage.getByTestId("m47-edit-site-form").locator('button[type="submit"]').click(),
    ]);
    assert.equal(m47EditResponse.status(), 200, "M47 site edit must return 200");
    await m47SiteRow.getByText(`${m47SiteName} Edited`, { exact: false }).waitFor();
    const [m47MainTransferResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname.endsWith(`/sites/${m47CreatedSiteId}`)),
      m47SiteRow.getByTestId(`m47-main-site-${m47CreatedSiteId}`).click(),
    ]);
    assert.equal(m47MainTransferResponse.status(), 200, "M47 main-site transfer must return 200");
    await m47SiteRow.getByText(/الرئيسي|Main/).waitFor();

    await checkerPage.selectOption('[data-testid="m49-target-table"]', "projects");
    await checkerPage.getByTestId("m49-target-id").fill(String(m47M49ProjectId));
    await checkerPage.getByTestId("m49-file-input").setInputFiles({
      name: "m49-e2e-evidence.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\\n% M49 browser E2E\\n"),
    });
    const [m49UploadResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith(`/entities/${aeId}/attachments`)),
      checkerPage.getByTestId("m49-upload").click(),
    ]);
    assert.equal(m49UploadResponse.status(), 201, "M49 upload must return 201");
    const m49UploadBody = await m49UploadResponse.json();
    const m49AttachmentId = m49UploadBody?.data?.attachment?.id;
    assert.ok(m49AttachmentId, "M49 attachment ID must be returned");
    const m49AttachmentRow = checkerPage.getByTestId(`m49-attachment-${m49AttachmentId}`);
    await m49AttachmentRow.waitFor();

    const [m49ArchiveResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith(`/attachments/${m49AttachmentId}/archive`)),
      m49AttachmentRow.locator("button").nth(1).click(),
    ]);
    assert.equal(m49ArchiveResponse.status(), 200, "M49 archive must return 200");
    await m49AttachmentRow.getByText(/مؤرشف|Archived/).waitFor();
    await m49AttachmentRow.getByTestId(`m49-purge-${m49AttachmentId}`).click();
    await checkerPage.getByTestId("m49-purge-confirm").getByText(/permanent and cannot be undone/i).waitFor();
    const [m49PurgeResponse] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith(`/attachments/${m49AttachmentId}/purge`)),
      checkerPage.getByTestId("m49-confirm-purge").click(),
    ]);
    assert.equal(m49PurgeResponse.status(), 200, "M49 purge must return 200");
    await m49AttachmentRow.getByText(/محذوف نهائياً|Purged/).waitFor();

    const m49Persisted = await pool.query(
      `SELECT a.status, a.quota_reclaimed_at_utc,
              (SELECT count(*)::int FROM public.quota_usage_ledger l
                WHERE l.accounting_entity_id=a.accounting_entity_id
                  AND l.operation_type='RELEASE' AND l.reference_document_id=a.id) AS release_count,
              (SELECT min(l.delta_amount)::text FROM public.quota_usage_ledger l
                WHERE l.accounting_entity_id=a.accounting_entity_id
                  AND l.operation_type='RELEASE' AND l.reference_document_id=a.id) AS release_delta
         FROM public.document_attachments a WHERE a.accounting_entity_id=$1 AND a.id=$2`,
      [aeId, m49AttachmentId]
    );
    assert.equal(m49Persisted.rows[0]?.status, "purged");
    assert.ok(m49Persisted.rows[0]?.quota_reclaimed_at_utc);
    assert.equal(m49Persisted.rows[0]?.release_count, 1);
    assert.ok(BigInt(m49Persisted.rows[0]?.release_delta ?? "0") < 0n, "M49 RELEASE must be negative");
    // Interactive Cancel Purge (requested) + Resume Purge (deleting + expired lease)
    await checkerPage.selectOption('[data-testid="m49-target-table"]', "projects");
    await checkerPage.getByTestId("m49-target-id").fill(String(m47M49ProjectId));
    await checkerPage.getByTestId("m49-file-input").setInputFiles({
      name: "m49-e2e-lifecycle.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\\n% M49 cancel+resume E2E\\n"),
    });
    const [m49Up2Resp] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith(`/entities/${aeId}/attachments`)),
      checkerPage.getByTestId("m49-upload").click(),
    ]);
    assert.equal(m49Up2Resp.status(), 201);
    const m49LifeId = (await m49Up2Resp.json())?.data?.attachment?.id;
    assert.ok(m49LifeId);
    const m49LifeRow = checkerPage.getByTestId(`m49-attachment-${m49LifeId}`);
    await m49LifeRow.waitFor();
    const [m49Arch2Resp] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith(`/attachments/${m49LifeId}/archive`)),
      m49LifeRow.locator("button").nth(1).click(),
    ]);
    assert.equal(m49Arch2Resp.status(), 200);
    await m49LifeRow.getByText(/مؤرشف|Archived/).waitFor();

    // Scenario A: requested -> interactive Cancel Purge -> archived (persisted across reload)
    const lifeToken1 = "11111111-1111-4111-8111-111111111111";
    await pool.query(
      `UPDATE public.document_attachments
          SET status='purge_pending', purge_stage='requested',
              purge_requested_at_utc=now(), purge_requested_by_user_id=uploaded_by_user_id,
              purge_request_idempotency_key='m49-e2e-cancel-1',
              purge_request_hash=repeat('a', 64),
              purge_token=$3::uuid,
              purge_lease_expires_at_utc=now() + interval '5 minutes',
              version=version + 1
        WHERE accounting_entity_id=$1 AND id=$2`,
      [aeId, m49LifeId, lifeToken1]
    );
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await syncPageToTab(checkerPage, "nav-operations");
    await checkerPage.click('[data-testid="operations-tab-sites-attachments"]');
    await m49LifeRow.getByText(/جاري الإتلاف النهائي|Purge Pending/).waitFor();
    const cancelBtn = m49LifeRow.getByRole("button", { name: /Cancel Purge|إلغاء الإتلاف/ });
    await cancelBtn.waitFor();
    const [m49CancelResp] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith(`/attachments/${m49LifeId}/purge/cancel`)),
      cancelBtn.click(),
    ]);
    assert.equal(m49CancelResp.status(), 200, "M49 cancel purge must return 200");
    await m49LifeRow.getByText(/مؤرشف|Archived/).waitFor();
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await syncPageToTab(checkerPage, "nav-operations");
    await checkerPage.click('[data-testid="operations-tab-sites-attachments"]');
    await m49LifeRow.getByText(/مؤرشف|Archived/).waitFor();
    const afterCancelDb = await pool.query(
      `SELECT status, purge_stage FROM public.document_attachments WHERE accounting_entity_id=$1 AND id=$2`,
      [aeId, m49LifeId]
    );
    assert.equal(afterCancelDb.rows[0]?.status, "archived");
    assert.equal(afterCancelDb.rows[0]?.purge_stage, null);

    // Scenario B: requested -> deleting (expired lease) -> Cancel hidden, interactive Resume Purge -> purged
    const lifeToken2 = "22222222-2222-4222-8222-222222222222";
    await pool.query(
      `UPDATE public.document_attachments
          SET status='purge_pending', purge_stage='requested',
              purge_requested_at_utc=now(), purge_requested_by_user_id=uploaded_by_user_id,
              purge_request_idempotency_key='m49-e2e-resume-1',
              purge_request_hash=repeat('b', 64),
              purge_token=$3::uuid,
              purge_lease_expires_at_utc=now() + interval '5 minutes',
              version=version + 1
        WHERE accounting_entity_id=$1 AND id=$2`,
      [aeId, m49LifeId, lifeToken2]
    );
    await pool.query(
      `UPDATE public.document_attachments
          SET purge_stage='deleting',
              purge_lease_expires_at_utc=now() - interval '1 minute'
        WHERE accounting_entity_id=$1 AND id=$2`,
      [aeId, m49LifeId]
    );
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await syncPageToTab(checkerPage, "nav-operations");
    await checkerPage.click('[data-testid="operations-tab-sites-attachments"]');
    await m49LifeRow.getByText(/جاري الإتلاف النهائي|Purge Pending/).waitFor();
    assert.equal(await m49LifeRow.getByRole("button", { name: /Cancel Purge|إلغاء الإتلاف/ }).count(), 0);
    const delVerRow = await pool.query(
      `SELECT version FROM public.document_attachments WHERE accounting_entity_id=$1 AND id=$2`,
      [aeId, m49LifeId]
    );
    const expectedDelVersion = Number(delVerRow.rows[0].version);
    const cancelDeletingRes = await signedApiRequest(
      checkerAuth.idToken,
      "POST",
      `/attachments/${m49LifeId}/purge/cancel`,
      {},
      { expectedVersion: expectedDelVersion }
    );
    assert.equal(cancelDeletingRes.status, 409, "M49 cancel purge in deleting stage must return 409");
    assert.equal(cancelDeletingRes.json?.error?.code, "CONFLICT");
    assert.equal(cancelDeletingRes.json?.error?.details?.conflict_reason, "ATTACHMENT_PURGE_DELETING");
    const afterRejectedCancelDb = await pool.query(
      `SELECT status, purge_stage, purge_token::text AS purge_token, version
         FROM public.document_attachments WHERE accounting_entity_id=$1 AND id=$2`,
      [aeId, m49LifeId]
    );
    assert.equal(afterRejectedCancelDb.rows[0]?.status, "purge_pending");
    assert.equal(afterRejectedCancelDb.rows[0]?.purge_stage, "deleting");
    assert.equal(afterRejectedCancelDb.rows[0]?.purge_token, lifeToken2);
    assert.equal(Number(afterRejectedCancelDb.rows[0]?.version), expectedDelVersion);
    const resumeBtn = m49LifeRow.getByTestId(`m49-purge-${m49LifeId}`);
    await resumeBtn.getByText(/Resume Purge|استئناف الإتلاف/).waitFor();
    await resumeBtn.click();
    await checkerPage.getByTestId("m49-purge-confirm").getByText(/permanent and cannot be undone|هذا الإجراء نهائي ولا يمكن التراجع عنه/i).waitFor();
    const [m49ResumeResp] = await Promise.all([
      checkerPage.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.endsWith(`/attachments/${m49LifeId}/purge`)),
      checkerPage.getByTestId("m49-confirm-purge").click(),
    ]);
    assert.equal(m49ResumeResp.status(), 200, "M49 resume purge must return 200");
    await m49LifeRow.getByText(/محذوف نهائياً|Purged/).waitFor();
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await syncPageToTab(checkerPage, "nav-operations");
    await checkerPage.click('[data-testid="operations-tab-sites-attachments"]');
    await m49LifeRow.getByText(/محذوف نهائياً|Purged/).waitFor();
    const afterResumeDb = await pool.query(
      `SELECT a.status, a.quota_reclaimed_at_utc,
              (SELECT count(*)::int FROM public.quota_usage_ledger l
                WHERE l.accounting_entity_id=a.accounting_entity_id
                  AND l.operation_type='RELEASE' AND l.reference_document_id=a.id) AS release_count
         FROM public.document_attachments a WHERE a.accounting_entity_id=$1 AND a.id=$2`,
      [aeId, m49LifeId]
    );
    assert.equal(afterResumeDb.rows[0]?.status, "purged");
    assert.ok(afterResumeDb.rows[0]?.quota_reclaimed_at_utc);
    assert.equal(afterResumeDb.rows[0]?.release_count, 1);

    const m49Recon = await asOwner(aeId, async (tx) => tx.query(
      `SELECT 'AR' AS ledger, variance_minor::text AS variance_minor FROM public.v_reconciliation_ar WHERE accounting_entity_id = $1
       UNION ALL SELECT 'AP', variance_minor::text FROM public.v_reconciliation_ap WHERE accounting_entity_id = $1
       UNION ALL SELECT 'INVENTORY', variance_minor::text FROM public.v_reconciliation_inventory WHERE accounting_entity_id = $1
       UNION ALL SELECT 'CASH', variance_minor::text FROM public.v_reconciliation_cash WHERE accounting_entity_id = $1
       UNION ALL SELECT 'FIXED_ASSETS', variance_minor::text FROM public.v_reconciliation_fixed_assets WHERE accounting_entity_id = $1`,
      [aeId]
    ));
    assert.deepEqual(
      m49Recon.rows.map((r) => r.ledger).sort(),
      ["AP", "AR", "CASH", "FIXED_ASSETS", "INVENTORY"],
      "All five reconciliation rows must exist after the M49 resume purge"
    );
    for (const row of m49Recon.rows) {
      assert.equal(row.variance_minor, "0", `${row.ledger} reconciliation must remain 0.00 after M49 cancel/resume`);
    }

    const m47M49NetAfter = await pool.query(
      "SELECT COALESCE(sum(p.amount_minor),0)::text AS net FROM public.postings p WHERE p.accounting_entity_id=$1",
      [aeId]
    );
    assert.equal(m47M49NetAfter.rows[0]?.net, m47M49NetBefore.rows[0]?.net, "M47/M49 must not alter the GL balance (0.00 variance)");
    await checkerPage.reload({ waitUntil: "networkidle" });
    await signInAndSync(checkerPage, checkerEmail);
    await syncPageToTab(checkerPage, "nav-operations");
    await checkerPage.waitForSelector('[data-testid="operations-tab-sites-attachments"]');
    await checkerPage.click('[data-testid="operations-tab-sites-attachments"]');
    await m47SiteRow.getByText(`${m47SiteName} Edited`, { exact: false }).waitFor();
    await checkerPage.getByTestId(`m49-attachment-${m49AttachmentId}`).getByText(/Purged|محذوف نهائياً/).waitFor();
    console.log("M47_M49_BROWSER_E2E=PASS (site create/edit/hierarchy/main transfer, upload/archive/confirmed purge, reload+signInAndSync, negative RELEASE, zero GL variance)");

    // PR-E1-Beta — entity switching through the real top-bar switcher (audit + invitations races).
    const betaAeId = randomUUID();
    const betaName = "Al-Mizan Beta Switch Entity";
    await adminExec.query(
      `INSERT INTO public.accounting_entities (
         id, workspace_id, entity_type, display_name, setup_state, base_currency_code, entity_timezone,
         created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
       ) VALUES ($1, $2, 'business', $3, 'configured', 'SAR', 'Asia/Riyadh', $4, 'Salma Batch3 Checker', $4, 'Salma Batch3 Checker')`,
      [betaAeId, wsId, betaName, checkerId]
    );
    await adminExec.query(
      `INSERT INTO public.accounting_entity_memberships (accounting_entity_id, principal_id, role_code, status)
       VALUES ($1, $2, 'owner', 'active')`,
      [betaAeId, checkerId]
    );
    // The switcher lists entities through the user's workspace membership.
    await adminExec.query(
      `INSERT INTO public.workspace_memberships (workspace_id, principal_id, role_code, membership_status)
       VALUES ($1, $2, 'owner', 'active') ON CONFLICT (workspace_id, principal_id) DO NOTHING`,
      [wsId, checkerId]
    );
    const staleInvitee = "stale-entity-a-invitee@example.com";
    await adminExec.query(
      `INSERT INTO public.workspace_invitations
         (id, workspace_id, accounting_entity_id, invited_email, role_code, status, token_hash, invited_by_principal_id, expires_at)
       VALUES ($1, $2, $3, $4, 'viewer', 'PENDING', $5, $6, now() + interval '7 days')`,
      [randomUUID(), wsId, aeId, staleInvitee, randomUUID().replaceAll("-", "").repeat(2), checkerId]
    );

    const betaInvitee = "entity-b-invitee@example.com";
    await adminExec.query(
      `INSERT INTO public.workspace_invitations
         (id, workspace_id, accounting_entity_id, invited_email, role_code, status, token_hash, invited_by_principal_id, expires_at)
       VALUES ($1, $2, $3, $4, 'viewer', 'PENDING', $5, $6, now() + interval '7 days')`,
      [randomUUID(), wsId, betaAeId, betaInvitee, randomUUID().replaceAll("-", "").repeat(2), checkerId]
    );
    const staleMemberName = "Stale Entity A Member";
    const betaMemberName = "Entity B Only Member";
    for (const [entityId, displayName, slug] of [
      [aeId, staleMemberName, "e1beta_member_a"],
      [betaAeId, betaMemberName, "e1beta_member_b"],
    ]) {
      const memberId = randomUUID();
      await adminExec.query(
        `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
         VALUES ($1, $2, $3, $4, $5, 'active')`,
        [memberId, `fb-${slug}`, slug, displayName, `${slug}@example.com`]
      );
      await adminExec.query(
        `INSERT INTO public.accounting_entity_memberships (accounting_entity_id, principal_id, role_code, status)
         VALUES ($1, $2, 'viewer', 'active')`,
        [entityId, memberId]
      );
    }

    // Service workers are blocked so that page.route sees every API request.
    const betaContext = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" });
    const betaPage = await betaContext.newPage();
    betaPage.on("pageerror", (err) => pageErrors.push(err.message));
    await betaPage.goto(viteOrigin, { waitUntil: "networkidle" });
    await signInAndSync(betaPage, checkerEmail);

    const betaSwitcher = betaPage.locator('select[aria-label="تبديل المنشأة"], select[aria-label="Switch company"]');
    const betaSwitchTo = async (entityId) => {
      await betaSwitcher.selectOption(entityId);
      await betaPage.waitForSelector(`[data-testid="topbar-context"][data-entity-id="${entityId}"]`);
    };
    await betaSwitcher.locator(`option[value="${betaAeId}"]`).waitFor({ state: "attached" });

    // From here on workspaces cannot be re-fetched: the switcher must survive on the state it already has.
    await betaPage.route("**/api/v1/me/workspaces", (route) => route.abort());
    await betaSwitchTo(betaAeId);
    await betaPage.waitForTimeout(1000);
    assert.equal(await betaSwitcher.count(), 1, "Workspace switcher must remain after an entity switch without a reload");
    await betaSwitchTo(aeId);

    const holdRequests = async (matches) => {
      const held = [];
      const handler = async (route) => {
        if (route.request().method() === "GET" && matches(new URL(route.request().url()))) held.push(route);
        else await route.fallback();
      };
      await betaPage.route("**/api/v1/entities/**", handler);
      return {
        async waitFor(n) {
          for (let i = 0; i < 100 && held.length < n; i += 1) await betaPage.waitForTimeout(100);
          assert.equal(held.length >= n, true, `expected ${n} held requests, saw ${held.length}`);
        },
        async release(failure = null) {
          const done = held.map((route) => betaPage.waitForResponse((r) => r.request() === route.request()));
          for (const route of held) {
            if (!failure) await route.continue();
            else
              await route.fulfill({
                status: failure.status,
                contentType: "application/json",
                headers: { "access-control-allow-origin": viteOrigin },
                body: JSON.stringify({ ok: false, error: { code: "INTERNAL_ERROR", message: failure.message } }),
              });
          }
          await Promise.all(done);
          await betaPage.waitForTimeout(1000);
          await betaPage.unroute("**/api/v1/entities/**", handler);
        },
      };
    };
    // Syncing goes through settings; it restores entity A's permissions after a switch.
    const betaSyncEntityA = async (navTabTestId) => {
      await openDeveloperDiagnostics(betaPage);
      await Promise.all([
        betaPage.waitForResponse((r) => r.url().includes(`/api/v1/entities/${aeId}/fiscal-periods`)),
        betaPage.click('[data-testid="connect-refresh-btn"]'),
      ]);
      await betaPage.waitForSelector('[data-testid="connect-refresh-btn"]:not([disabled])');
      await clickNavTestId(betaPage, navTabTestId);
    };

    // Audit race: entity A's filtered response (late 200, then late 500) lands after the switch to B.
    const auditFilterInput = betaPage.locator('[data-testid="audit-filter-entity-table"]');
    const assertCleanBetaAudit = async (label) => {
      assert.equal(await auditFilterInput.inputValue(), "", `${label}: entity A's filter must be cleared`);
      assert.equal(await betaPage.locator('[data-testid="audit-error"]').count(), 0, `${label}: no error of entity A`);
      const bodyText = await betaPage.locator("body").textContent();
      assert.equal(bodyText.includes("Stale A audit failure"), false, `${label}: entity A's failure text`);
      assert.equal(bodyText.includes("Offpage Actor"), false, `${label}: entity A's rows`);
      // B has no loaded audit rows, so there is nothing to export.
      assert.equal(await betaPage.locator('[data-testid="audit-export-csv-btn"]').isDisabled(), true, `${label}: export`);
    };
    for (const lateFailure of [null, { status: 500, message: "Stale A audit failure" }]) {
      await betaSyncEntityA("nav-governance");
      await betaPage.waitForSelector('[data-testid="audit-events-table"]');
      const auditHold = await holdRequests((u) => u.pathname === `/api/v1/entities/${aeId}/audit-events`);
      await auditFilterInput.fill("e2e_offpage_marker");
      await auditHold.waitFor(1);
      await betaSwitchTo(betaAeId);
      await auditHold.release(lateFailure);
      await assertCleanBetaAudit(lateFailure ? "late 500" : "late 200");
      await betaSwitchTo(aeId);
    }

    // Invitations race: entity A's invitations and members land after the switch to B.
    const openTeamTab = () =>
      betaPage.getByRole("button", { name: /^(دعوات الفريق والأعضاء|Team & Invitations)$/ }).click();
    const holdTeamOfA = async () => {
      await betaSyncEntityA("nav-onboarding");
      await openTeamTab();
      await betaPage.getByText(staleInvitee).waitFor();
      await betaPage.getByText(staleMemberName).waitFor();
      const hold = await holdRequests(
        (u) => u.pathname === `/api/v1/entities/${aeId}/invitations` || u.pathname === `/api/v1/entities/${aeId}/members`
      );
      await betaPage.getByRole("button", { name: /^(تحديث|Refresh)$/ }).click();
      await hold.waitFor(2);
      await betaSwitchTo(betaAeId);
      return hold;
    };
    const assertNoTeamOfA = async () => {
      assert.equal(await betaPage.getByText(staleInvitee).count(), 0, "Stale invitations of entity A must not appear in entity B");
      assert.equal(await betaPage.getByText(staleMemberName).count(), 0, "Stale members of entity A must not appear in entity B");
    };

    // Round 1: the view stays mounted while A's responses arrive.
    const mountedHold = await holdTeamOfA();
    await mountedHold.release();
    await assertNoTeamOfA();

    // Round 2: entity B's own team is on screen before A's responses arrive.
    await betaSwitchTo(aeId);
    const lateHold = await holdTeamOfA();
    await openDeveloperDiagnostics(betaPage);
    await Promise.all([
      betaPage.waitForResponse((r) => r.url().includes(`/api/v1/entities/${betaAeId}/fiscal-periods`)),
      betaPage.click('[data-testid="connect-refresh-btn"]'),
    ]);
    await betaPage.waitForSelector('[data-testid="connect-refresh-btn"]:not([disabled])');
    await clickNavTestId(betaPage, "nav-onboarding");
    await openTeamTab();
    await betaPage.getByText(betaInvitee).waitFor();
    await betaPage.getByText(betaMemberName).waitFor();
    await lateHold.release();
    await assertNoTeamOfA();
    assert.equal(await betaPage.getByText(betaInvitee).count(), 1, "Entity B's invitation must remain");
    assert.equal(await betaPage.getByText(betaMemberName).count(), 1, "Entity B's member must remain");
    await betaContext.close();
    console.log("E1_BETA_ENTITY_SWITCH_BROWSER_E2E=PASS (switcher persists, stale audit and invitation responses ignored)");

    assert.equal(pageErrors.length, 0, `Uncaught browser page errors: ${pageErrors.join("; ")}`);
    assert.equal(unexpectedServerErrors.length, 0, `Unexpected HTTP 5xx responses: ${unexpectedServerErrors.join("; ")}`);
    assert.ok(diagnosticLogs.length >= 7, "Expected structured internal diagnostics for 403/409 negative checks");
    for (const d of diagnosticLogs) {
      const serialized = JSON.stringify(d);
      assert.equal(d.event, "mizan.http.error");
      assert.ok(d.request_id && d.correlation_id && d.trace_id);
      assert.equal(/SELECT|INSERT|UPDATE|Bearer|password|MizanB3E2e/i.test(serialized), false, `Diagnostic leaked sensitive data: ${serialized}`);
    }

    console.log("PASS: Real Browser Batch 3 E2E completed (Triple-Actor Chromium -> Vite -> node:http -> PostgreSQL -> UI) with M03/M06/M45/M48/M55 persistence and 0.00 AR/AP/INVENTORY/CASH/FIXED_ASSETS variance.");
  } finally {
    await browser?.close().catch(() => {});
    if (viteProc && !viteProc.killed) {
      viteProc.kill("SIGTERM");
    }
    if (httpServer) {
      await new Promise((r) => {
        httpServer.closeAllConnections?.();
        httpServer.close(() => r());
      });
    }
    isClosing = true;
    await drainPoolAndWaitSockets(pool, livePoolClients, 4000);

    const deadline = Date.now() + 4000;
    let remaining = -1;
    while (true) {
      const res = await maintPool.query(
        `SELECT count(*)::int AS cnt FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [tempDbName]
      );
      remaining = res.rows[0]?.cnt ?? 0;
      if (remaining === 0 || Date.now() >= deadline) break;
      await new Promise((r) => setTimeout(r, 50));
    }

    try {
      if (remaining === 0) {
        await maintPool.query(`DROP DATABASE IF EXISTS ${tempDbName}`);
      } else {
        await maintPool.query(`DROP DATABASE IF EXISTS ${tempDbName} WITH (FORCE)`);
      }
    } finally {
      await drainPoolAndWaitSockets(maintPool, liveMaintClients, 4000);
      rmSync(tempMediaDir, { recursive: true, force: true });
    }

    if (unexpectedPoolErrors.length > 0) {
      throw new Error(`Unexpected pg.Pool errors during Batch 3 Browser E2E teardown: ${unexpectedPoolErrors.map((e) => e.message).join("; ")}`);
    }
    if (remaining > 0) {
      throw new Error(`CONNECTION_LEAK_DETECTED: ${remaining} session(s) remained on ${tempDbName}`);
    }
  }
}

main().catch((err) => {
  console.error("BATCH 3 BROWSER E2E FAILED:", err);
  process.exit(1);
});
