import assert from "node:assert/strict";
import { it } from "node:test";
import pg from "pg";
import "../src/db/pg-types.js";

it("a SQL DATE is read back as the same calendar day in any process time zone", { skip: !process.env["DATABASE_URL"] }, async () => {
  const before = process.env["TZ"];
  const client = new pg.Client({ connectionString: process.env["DATABASE_URL"] });
  await client.connect();
  try {
    for (const zone of ["UTC", "Asia/Aden", "Pacific/Kiritimati", "America/Los_Angeles"]) {
      process.env["TZ"] = zone;
      const row = (await client.query<{ d: unknown }>("SELECT DATE '2026-04-01' AS d")).rows[0]!;
      assert.equal(row.d, "2026-04-01", zone);
    }
  } finally {
    if (before === undefined) delete process.env["TZ"]; else process.env["TZ"] = before;
    await client.end();
  }
});
