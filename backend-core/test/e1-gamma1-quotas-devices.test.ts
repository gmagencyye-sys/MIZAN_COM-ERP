import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { test } from "node:test";
import { InMemoryUniversalFoundationPort } from "../src/db/pg-universal-foundation-repo.js";

const actor = randomUUID();
const audit = {} as any;
const reserve = (repo: InMemoryUniversalFoundationPort, ae: string, ttl: number) =>
  repo.reserveQuota(ae, { resource_type: "JOURNAL_ENTRY", reserved_amount: "1", ttl_seconds: ttl }, randomUUID(), actor, audit);

test("InMemory: release replays on RELEASED and rejects CONSUMED and EXPIRED", async () => {
  const repo = new InMemoryUniversalFoundationPort();
  const ae = randomUUID();
  const rsv = await reserve(repo, ae, 120);
  assert.deepEqual(await repo.releaseQuota(ae, rsv.id), { released: true });
  assert.deepEqual(await repo.releaseQuota(ae, rsv.id), { released: true });

  const used = await reserve(repo, ae, 120);
  await repo.consumeQuota(ae, { resource_type: "JOURNAL_ENTRY", delta_amount: "1", reservation_id: used.id }, randomUUID());
  await assert.rejects(() => repo.releaseQuota(ae, used.id), (e: any) => e.httpStatus === 409);

  const elapsed = await reserve(repo, ae, -1);
  await assert.rejects(
    () => repo.consumeQuota(ae, { resource_type: "JOURNAL_ENTRY", delta_amount: "1", reservation_id: elapsed.id }, randomUUID()),
    (e: any) => e.httpStatus === 409
  );
  assert.equal(elapsed.status, "EXPIRED");
  await assert.rejects(() => repo.releaseQuota(ae, elapsed.id), (e: any) => e.httpStatus === 409);
});

test("InMemory: an inactive member cannot challenge or verify", async () => {
  let active = true;
  const repo = new InMemoryUniversalFoundationPort({ isActiveMember: () => active });
  const ae = randomUUID();
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const device = await repo.enrollDevice(ae, "uid", actor, {
    accounting_entity_id: ae,
    device_name: "d",
    platform: "android",
    public_key_spki_base64: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
  });
  const ch = await repo.createDeviceChallenge(device.id, "uid");
  active = false;
  const is403 = (e: any) => e.httpStatus === 403;
  await assert.rejects(() => repo.createDeviceChallenge(device.id, "uid"), is403);
  await assert.rejects(() => repo.verifyDeviceSignature(device.id, ch.challenge_nonce, "AAAA", "ab".repeat(32), "uid"), is403);
});
