import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { test } from "node:test";
import { evalAstNode, InMemoryUniversalFoundationPort } from "../src/db/pg-universal-foundation-repo.js";
import type { AstNode } from "../src/contracts/universal-registry-schemas.js";

const OPS = ["EQ", "NEQ", "GT", "GTE", "LT", "LTE", "IN", "NOT_IN"] as const;
const rule = (op: (typeof OPS)[number], value: string | number): AstNode => ({
  op,
  field: "n",
  value: op === "IN" || op === "NOT_IN" ? [value] : value,
});
const is422 = (err: any) => err.httpStatus === 422;

test("AST: unsafe integers fail closed for every operator, in rule values and context", () => {
  for (const op of OPS) {
    assert.equal(typeof evalAstNode(rule(op, 9007199254740991), { n: 9007199254740991 }), "boolean");
    for (const unsafe of [9007199254740992, Number("9007199254740993"), Infinity]) {
      assert.throws(() => evalAstNode(rule(op, unsafe), { n: 1 }), is422, `${op} value ${unsafe}`);
      assert.throws(() => evalAstNode(rule(op, 1), { n: unsafe }), is422, `${op} context ${unsafe}`);
      assert.throws(() => evalAstNode(rule(op, 1), { n: 1, nested: [{ deep: [unsafe] }] }), is422);
    }
  }
});

test("AST: large integer strings compare as BigInt, also against fractions", () => {
  const ctx = { n: "9007199254740993" };
  const matched = OPS.filter((op) => evalAstNode(rule(op, "9007199254740992"), ctx));
  assert.deepEqual(matched, ["NEQ", "GT", "GTE", "NOT_IN"]);
  assert.equal(evalAstNode(rule("GT", 1.5), ctx), true);
  assert.equal(evalAstNode(rule("LT", 1.5), { n: "1" }), true);
  assert.equal(evalAstNode(rule("GT", "-2"), { n: -1.5 }), true);
});

test("InMemory: a REVOKED device cannot be reactivated and keeps its revocation time", async () => {
  const repo = new InMemoryUniversalFoundationPort();
  const ae = randomUUID();
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const device = await repo.enrollDevice(ae, "uid", randomUUID(), {
    accounting_entity_id: ae,
    device_name: "d",
    platform: "android",
    public_key_spki_base64: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
  });
  const revoked = await repo.updateDeviceStatus(ae, device.id, "REVOKED");
  assert.ok(revoked.revoked_at_utc);
  for (const next of ["ACTIVE", "SUSPENDED"] as const) {
    await assert.rejects(() => repo.updateDeviceStatus(ae, device.id, next), (e: any) => e.httpStatus === 409);
  }
  const [after] = await repo.listEntityDevices(ae);
  assert.equal(after!.status, "REVOKED");
  assert.equal(after!.revoked_at_utc, revoked.revoked_at_utc);
});
