import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isTwoConnectionPgTestEnabled,
  validateAllowedTestDatabaseUrl,
} from "../src/config/test-db-allowlist.js";

describe("Test DATABASE_URL Positive Allowlist Guard", () => {
  it("allows local and standard CI allowlisted PostgreSQL test URLs", () => {
    const allowedCases = [
      "postgres://mizan:secret_pw@127.0.0.1:5432/mizan_test",
      "postgresql://postgres:ci_pass@localhost:5432/postgres",
      "postgres://postgres:pw@[::1]:5432/mizan_test",
      "postgresql://runner:pw@postgres:5432/mizan_test?sslmode=disable",
    ];

    for (const url of allowedCases) {
      const res = validateAllowedTestDatabaseUrl(url, {});
      assert.ok(res.validatedUrl.startsWith("postgres"));
      assert.ok(["127.0.0.1", "localhost", "::1", "postgres"].includes(res.host));
      assert.ok(["mizan_test", "postgres"].includes(res.databaseName));
    }
  });

  it("supports explicit CI allowlist overrides MIZAN_CI_TEST_DB_HOSTS and MIZAN_CI_TEST_DB_NAME", () => {
    const res = validateAllowedTestDatabaseUrl(
      "postgres://ci_user:ci_secret@ci-pg-service:5432/mizan_ephemeral_ci",
      {
        MIZAN_CI_TEST_DB_HOSTS: "ci-pg-service, pg-runner-2",
        MIZAN_CI_TEST_DB_NAME: "mizan_ephemeral_ci",
      }
    );
    assert.equal(res.host, "ci-pg-service");
    assert.equal(res.databaseName, "mizan_ephemeral_ci");
  });

  it("fails closed against Neon, Railway, Supabase, RDS, and other non-allowlisted hosts without leaking URI/credentials/DB", () => {
    const blockedUrls = [
      "postgres://prod_user:superSecret99!@ep-cool-rain-1234.us-east-2.aws.neon.tech/neondb?sslmode=require",
      "postgresql://railway_admin:pw_xyz@monorail.proxy.rlwy.net:41234/railway",
      "postgres://postgres:supapass@db.abcdefg.supabase.co:5432/postgres",
      "postgres://mizan:rdspass@mizan-staging.abc123.me-south-1.rds.amazonaws.com:5432/mizan_prod",
      "postgres://user:pass@127.0.0.1:5432/mizan_staging",
      "postgres://user:pass@127.0.0.1:5432/",
      "mysql://user:pass@127.0.0.1:3306/mizan_test",
      "not-a-valid-url://user:secret_leak@bad",
      "",
    ];

    for (const badUrl of blockedUrls) {
      assert.throws(
        () => validateAllowedTestDatabaseUrl(badUrl, {}),
        (err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          assert.ok(msg.startsWith("TEST_DB_ALLOWLIST_ERROR:"), `Expected allowlist error prefix, got: ${msg}`);
          assert.ok(!msg.includes("superSecret99"), "Must not leak password");
          assert.ok(!msg.includes("prod_user"), "Must not leak username");
          assert.ok(!msg.includes("pw_xyz"), "Must not leak password");
          assert.ok(!msg.includes("supapass"), "Must not leak password");
          assert.ok(!msg.includes("rdspass"), "Must not leak password");
          assert.ok(!msg.includes("neon.tech"), "Must not leak host");
          assert.ok(!msg.includes("rlwy.net"), "Must not leak host");
          assert.ok(!msg.includes("supabase.co"), "Must not leak host");
          assert.ok(!msg.includes("amazonaws.com"), "Must not leak host");
          assert.ok(!msg.includes("mizan_staging"), "Must not leak db name");
          assert.ok(!msg.includes("neondb"), "Must not leak db name");
          assert.ok(!msg.includes("secret_leak"), "Must not leak malformed uri credentials");
          return true;
        }
      );
    }
  });

  it("isTwoConnectionPgTestEnabled returns false when DATABASE_URL is unset and throws when set to blocked URL", () => {
    assert.equal(isTwoConnectionPgTestEnabled({}), false);
    assert.equal(isTwoConnectionPgTestEnabled({ DATABASE_URL: "   " }), false);
    assert.equal(
      isTwoConnectionPgTestEnabled({
        DATABASE_URL: "postgres://mizan:ci@127.0.0.1:5432/mizan_test",
      }),
      true
    );
    assert.throws(() =>
      isTwoConnectionPgTestEnabled({
        DATABASE_URL: "postgres://u:secret@staging-db.neon.tech/mizan_test",
      })
    );
  });
});
