import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { deleteApp, getApps } from "firebase-admin/app";
import { createFirebaseAdminTokenRevocationChecker } from "../src/security/firebase-jwt-verifier.js";

/**
 * MIZAN ERP — Zero-Billing Staging Deployment Prep Verification Suite
 *
 * Verifies:
 * 1. Compiled dist/migrate.js (no tsx) and dev wrapper scripts/migrate.ts both fail closed
 *    when DATABASE_MIGRATOR_URL is missing and NEVER fall back silently to runtime DATABASE_URL.
 * 2. Build copies all forward-only SQL migrations into dist/db/migrations/.
 * 3. createFirebaseAdminTokenRevocationChecker fails closed on partial cert credentials.
 * 4. Real default firebase-admin initializeApp ADC path initializes cleanly without cert creds or network.
 */
describe("Zero-Billing Staging Deployment Prep", () => {
  it("fails closed in compiled dist/migrate.js (without tsx) when DATABASE_MIGRATOR_URL is absent (even if DATABASE_URL is set)", () => {
    const distMigratePath = resolve(process.cwd(), "dist/migrate.js");
    assert.ok(existsSync(distMigratePath), "dist/migrate.js must exist after npm run build");

    const res = spawnSync(process.execPath, ["dist/migrate.js"], {
      cwd: resolve(process.cwd()),
      env: {
        ...process.env,
        DATABASE_MIGRATOR_URL: "",
        DATABASE_URL: "postgresql://mizan_app:dist_should_not_be_used@127.0.0.1:5432/mizan_staging",
      },
      encoding: "utf8",
      timeout: 15_000,
    });
    assert.notEqual(res.status, 0, "dist/migrate.js must exit non-zero when DATABASE_MIGRATOR_URL is empty");
    assert.match(res.stderr, /DATABASE_MIGRATOR_URL is required/);
    assert.doesNotMatch(res.stderr, /dist_should_not_be_used/, "Must never leak DB credentials in stderr");
  });

  it("fails closed in scripts/migrate.ts when DATABASE_MIGRATOR_URL is absent (even if DATABASE_URL is set)", () => {
    const res = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], {
      cwd: resolve(process.cwd()),
      env: {
        ...process.env,
        DATABASE_MIGRATOR_URL: "",
        DATABASE_URL: "postgresql://mizan_app:should_not_be_used@127.0.0.1:5432/mizan_staging",
      },
      encoding: "utf8",
      timeout: 15_000,
    });
    assert.notEqual(res.status, 0, "migrate.ts must exit non-zero when DATABASE_MIGRATOR_URL is empty");
    assert.match(res.stderr, /DATABASE_MIGRATOR_URL is required/);
    assert.doesNotMatch(res.stderr, /should_not_be_used/, "Must never leak DB credentials in stderr");
  });

  it("rejects non-postgres protocol in DATABASE_MIGRATOR_URL without leaking URI", () => {
    const res = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], {
      cwd: resolve(process.cwd()),
      env: {
        ...process.env,
        DATABASE_MIGRATOR_URL: "mysql://secret_user:secret_pass@127.0.0.1:3306/mizan",
      },
      encoding: "utf8",
      timeout: 15_000,
    });
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /postgres:\/\//);
    assert.doesNotMatch(res.stderr, /secret_pass/);
  });

  it("copies all 42 SQL migrations verbatim into dist/db/migrations/ during build", () => {
    const srcDir = resolve(process.cwd(), "src/db/migrations");
    const distDir = resolve(process.cwd(), "dist/db/migrations");
    assert.ok(existsSync(distDir), "dist/db/migrations must exist after npm run build");
    const srcFiles = readdirSync(srcDir).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
    const distFiles = readdirSync(distDir).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
    assert.equal(srcFiles.length, 44);
    assert.ok(srcFiles.includes("0024_e3_commercial_financial_integrity.sql"));
    assert.ok(srcFiles.includes("0025_m07_m14_m13_e3_final_closure.sql"));
    assert.ok(srcFiles.includes("0026_e4_m35_m36_cost_centers_and_budgets.sql"));
    assert.ok(srcFiles.includes("0027_e4_m37_m38_hr_employees_and_payroll.sql"));
    assert.ok(srcFiles.includes("0028_e4_m39_rental_leases_and_contracts.sql"));
    assert.ok(srcFiles.includes("0038_e4_m43_production_orders_hardening.sql"));
    assert.ok(srcFiles.includes("0039_e4_m44_m46_bookings_crm_hardening.sql"));
    assert.ok(srcFiles.includes("0040_e4_m47_m49_sites_attachments_hardening.sql"));
    assert.ok(srcFiles.includes("0041_e4_m50_approval_workflows_hardening.sql"));
    assert.deepEqual(distFiles, srcFiles);
    for (const file of srcFiles) {
      assert.equal(
        readFileSync(resolve(distDir, file), "utf8"),
        readFileSync(resolve(srcDir, file), "utf8"),
        `Copied migration ${file} must match src byte-for-byte`
      );
    }
  });

  it("fails closed when Firebase Admin cert credentials are partially configured", () => {
    assert.throws(
      () =>
        createFirebaseAdminTokenRevocationChecker({
          projectId: "mizan-staging-test",
          clientEmail: "firebase-adminsdk@mizan-staging-test.iam.gserviceaccount.com",
          privateKey: "",
        }),
      /Both FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY must be provided together/
    );

    assert.throws(
      () =>
        createFirebaseAdminTokenRevocationChecker({
          projectId: "mizan-staging-test",
          clientEmail: "",
          privateKey: "-----BEGIN PRIVATE KEY-----\\nfake\\n-----END PRIVATE KEY-----\\n",
        }),
      /Both FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY must be provided together/
    );
  });

  it("exercises real default firebase-admin initializeApp ADC path without mock auth or cert credentials", async () => {
    assert.equal(getApps().length, 0, "Expected clean firebase-admin app registry before ADC default-init test");
    try {
      const checker = createFirebaseAdminTokenRevocationChecker({
        projectId: "mizan-adc-default-test",
      });
      assert.equal(typeof checker.isTokenRevoked, "function");
      const apps = getApps();
      assert.ok(
        apps.some((app) => app.options.projectId === "mizan-adc-default-test"),
        "Default initializeApp path must create a firebase-admin App with the provided projectId"
      );
    } finally {
      await Promise.all(getApps().map((app) => deleteApp(app)));
    }
  });

  it("keeps injected auth path working cleanly without cert credentials", async () => {
    const checker = createFirebaseAdminTokenRevocationChecker({
      projectId: "mizan-staging-test",
      auth: {
        async verifyIdToken() {
          return { uid: "uid-adc-check" };
        },
      } as never,
    });
    const revoked = await checker.isTokenRevoked({
      firebaseUid: "uid-adc-check",
      iatSeconds: 1_765_600_000,
      rawToken: "mock.jwt.token",
    });
    assert.equal(revoked, false);
  });
});
