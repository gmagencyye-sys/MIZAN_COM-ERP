import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Client } from "pg";
import { hardenPostgresConnectionString } from "../src/db/pg-connection-url.js";

const external = (query = "") => `postgresql://user:secret@db.example.test:5432/mizan${query}`;

describe("PostgreSQL TLS connection URL policy", () => {
  it("upgrades require to verify-full and preserves channel_binding=require", () => {
    const hardened = new URL(hardenPostgresConnectionString(external("?sslmode=require&channel_binding=require"), { strictEnv: true }));
    assert.equal(hardened.searchParams.get("sslmode"), "verify-full");
    assert.equal(hardened.searchParams.get("channel_binding"), "require");
  });

  it("accepts verify-full case-insensitively and normalizes require case-insensitively", () => {
    assert.equal(new URL(hardenPostgresConnectionString(external("?SSLMODE=VERIFY-FULL"), { strictEnv: true })).searchParams.get("SSLMODE"), "verify-full");
    assert.equal(new URL(hardenPostgresConnectionString(external("?SSLMODE=REQUIRE"), { strictEnv: true })).searchParams.get("SSLMODE"), "verify-full");
  });

  it("rejects every weak or unknown SSL mode and missing TLS for external hosts", () => {
    for (const mode of ["verify-ca", "disable", "allow", "prefer", "no-verify", "mystery"]) {
      assert.throws(() => hardenPostgresConnectionString(external(`?sslmode=${mode}`), { strictEnv: true }), /^Error: UNSAFE_DATABASE_SSL_MODE$/);
    }
    assert.throws(() => hardenPostgresConnectionString(external(), { strictEnv: false }), /^Error: UNSAFE_DATABASE_SSL_MODE$/);
    assert.throws(() => hardenPostgresConnectionString("postgresql://user:secret@localhost:5432/mizan", { strictEnv: true }), /^Error: UNSAFE_DATABASE_SSL_MODE$/);
  });

  it("rejects uselibpqcompat, raw ssl overrides, host overrides, and duplicate policy parameters", () => {
    for (const value of ["true", "TRUE", "1", "yes", "on", "unexpected"]) {
      assert.throws(() => hardenPostgresConnectionString(external(`?sslmode=verify-full&uselibpqcompat=${value}`), { strictEnv: true }), /^Error: UNSAFE_DATABASE_SSL_MODE$/);
    }
    assert.throws(() => hardenPostgresConnectionString(external("?sslmode=require&SSLMODE=verify-full"), { strictEnv: true }), /^Error: UNSAFE_DATABASE_SSL_MODE$/);
    assert.throws(() => hardenPostgresConnectionString(external("?sslmode=verify-full&ssl=false"), { strictEnv: true }), /^Error: UNSAFE_DATABASE_SSL_MODE$/);
    assert.throws(() => hardenPostgresConnectionString("postgresql://u:p@localhost:5432/mizan?host=db.example.test"), /^Error: UNSAFE_DATABASE_SSL_MODE$/);
    assert.throws(() => hardenPostgresConnectionString(external("?sslmode=verify-full&hostaddr=127.0.0.1"), { strictEnv: true }), /^Error: UNSAFE_DATABASE_SSL_MODE$/);
    assert.throws(() => hardenPostgresConnectionString(external("?sslmode=verify-full&uselibpqcompat=false&USELIBPQCOMPAT=0"), { strictEnv: true }), /^Error: UNSAFE_DATABASE_SSL_MODE$/);
  });

  it("rejects malformed URLs and non-PostgreSQL protocols without echoing credentials", () => {
    const secretUri = "mysql://private_user:private_password@db.example.test/mizan";
    for (const input of ["not a url", secretUri, "https://private_user:private_password@db.example.test/mizan"]) {
      assert.throws(() => hardenPostgresConnectionString(input), (error: unknown) => {
        assert.equal((error as Error).message, "UNSAFE_DATABASE_SSL_MODE");
        assert.doesNotMatch((error as Error).message, /private_user|private_password|db\.example\.test/);
        return true;
      });
    }
  });

  it("allows local development URLs without sslmode, but rejects explicit weak modes", () => {
    assert.match(hardenPostgresConnectionString("postgresql://u:p@localhost:5432/mizan_test", { strictEnv: false }), /localhost/);
    assert.match(hardenPostgresConnectionString("postgresql://u:p@127.0.0.1:5432/mizan_test", { strictEnv: false }), /127\.0\.0\.1/);
    assert.match(hardenPostgresConnectionString("postgresql://u:p@[::1]:5432/mizan_test", { strictEnv: false }), /%3A|\[::1\]/i);
    assert.throws(() => hardenPostgresConnectionString("postgresql://u:p@localhost:5432/mizan_test?sslmode=disable", { strictEnv: false }), /^Error: UNSAFE_DATABASE_SSL_MODE$/);
  });

  it("passes the normalized URL through the repository-pinned pg parser without warnings and retains certificate verification", async () => {
    const warnings: Error[] = [];
    const onWarning = (warning: Error) => warnings.push(warning);
    process.on("warning", onWarning);
    const client = new Client({ connectionString: hardenPostgresConnectionString(external("?sslmode=require&channel_binding=require"), { strictEnv: true }) });
    try {
      await new Promise<void>((resolve) => setImmediate(resolve));
      const ssl = (client as unknown as { connectionParameters: { ssl?: boolean | { rejectUnauthorized?: boolean; checkServerIdentity?: unknown } } }).connectionParameters.ssl;
      // pg-connection-string 2.14.1 represents verify-full as {}. Node TLS defaults reject unauthorized certificates and verify hostnames.
      assert.ok(ssl === true || (typeof ssl === "object" && ssl !== null && ssl.rejectUnauthorized !== false && ssl.checkServerIdentity === undefined));
      assert.equal(warnings.length, 0, warnings.map((warning) => warning.message).join("\n"));
    } finally {
      process.off("warning", onWarning);
    }
  });

  it("never leaks a rejected URI, username, or password", () => {
    const uri = "postgresql://private_user:private_password@db.example.test:5432/mizan?sslmode=disable";
    assert.throws(() => hardenPostgresConnectionString(uri, { strictEnv: true }), (error: unknown) => {
      const message = (error as Error).message;
      assert.equal(message, "UNSAFE_DATABASE_SSL_MODE");
      assert.doesNotMatch(message, /postgresql|private_user|private_password|db\.example\.test/);
      return true;
    });
  });
});
