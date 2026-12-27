import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { DEFAULT_MIGRATIONS_DIR, listMigrationFiles } from "../src/db/pg-migrator.js";

describe("M42 PostgreSQL migration contract (executed in PG16/17 CI matrix)",()=>{
  it("registers Migration 0032 exactly once and preserves the 32-file forward chain",async()=>{
    const files=await listMigrationFiles(DEFAULT_MIGRATIONS_DIR);
    assert.equal(files.length,32);
    assert.equal(files.filter(f=>f==="0032_e4_m42_bom_hardening.sql").length,1);
  });
  it("uses no new tables, no floating-point types, and locked-down trigger search_path",()=>{
    const sql=readFileSync(resolve(DEFAULT_MIGRATIONS_DIR,"0032_e4_m42_bom_hardening.sql"),"utf8");
    assert.match(sql,/ALTER TABLE public\.bom_headers/);
    assert.match(sql,/ALTER TABLE public\.bom_lines/);
    assert.doesNotMatch(sql,/CREATE TABLE/i);
    assert.doesNotMatch(sql,/\b(FLOAT|REAL|DOUBLE PRECISION)\b/i);
    assert.equal((sql.match(/SET search_path = pg_catalog, pg_temp/g)||[]).length,2);
    assert.match(sql,/REVOKE DELETE ON TABLE public\.bom_headers FROM mizan_app/);
    assert.match(sql,/production_orders/);
  });
});
