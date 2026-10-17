import { test } from "node:test";
import assert from "node:assert/strict";
import { admitSend, charge, day, ipHash, lock, recordSend, sendKeys, unlock } from "../src/lib/limits.ts";
import type { Env } from "../src/lib/program.ts";
import { memoryKv } from "./kv.ts";

const env = {
  SEND_WALLET_MAX: "20",
  SEND_WALLET_LAMPORTS: "50000000",
  SEND_IP_MAX: "60",
  SEND_GLOBAL_MAX: "1000",
  SEND_GLOBAL_LAMPORTS: "500000000",
} as Env;
const zero = { n: 0, lamports: 0 };
const fresh = () => ({ wallet: { ...zero }, ip: { ...zero }, global: { ...zero } });
const OPEN = 1_513_680n;

// spec_numbers.py section 21: Position rent 1,503,680 and a 10,000 lamport fee.
test("the charge is the fee plus the drop, at most one fee over the true cost", () => {
  assert.equal(charge(10_000n, 6_000_000_000n, 6_000_000_000n - 1_503_680n), 1_513_680n);
  assert.equal(charge(10_000n, 6_000_000_000n, 6_000_000_000n - 1_513_680n), 1_523_680n);
});

test("a simulated balance above the real one (a claim returning rent) clamps the drop at zero", () => {
  assert.equal(charge(10_000n, 6_000_000_000n, 6_000_000_000n + 1_503_680n), 10_000n);
});

test("a null fee or a null simulated account fails closed", () => {
  assert.equal(charge(null, 1n, 1n), "FailClosed");
  assert.equal(charge(10_000n, 1n, null), "FailClosed");
});

test("wallet sends 1 to 20 admit and the 21st refuses", () => {
  const c = fresh();
  c.wallet.n = 19;
  assert.equal(admitSend(c, OPEN, env), "ok");
  c.wallet.n = 20;
  assert.deepEqual(admitSend(c, OPEN, env), { refusal: "Budget", which: "wallet-sends" });
});

test("wallet lamports admit up to the budget and refuse one lamport past it", () => {
  const c = fresh();
  c.wallet.lamports = 50_000_000 - 1_513_680;
  assert.equal(admitSend(c, OPEN, env), "ok");
  c.wallet.lamports += 1;
  assert.deepEqual(admitSend(c, OPEN, env), { refusal: "Budget", which: "wallet-lamports" });
});

test("IP sends admit at 59 and refuse at 60", () => {
  const c = fresh();
  c.ip.n = 59;
  assert.equal(admitSend(c, OPEN, env), "ok");
  c.ip.n = 60;
  assert.deepEqual(admitSend(c, OPEN, env), { refusal: "Budget", which: "ip-sends" });
});

test("global sends admit at 999 and refuse at 1000", () => {
  const c = fresh();
  c.global.n = 999;
  assert.equal(admitSend(c, OPEN, env), "ok");
  c.global.n = 1000;
  assert.deepEqual(admitSend(c, OPEN, env), { refusal: "Budget", which: "global-sends" });
});

test("global lamports admit up to the budget and refuse one lamport past it", () => {
  const c = fresh();
  c.global.lamports = 500_000_000 - 1_513_680;
  assert.equal(admitSend(c, OPEN, env), "ok");
  c.global.lamports += 1;
  assert.deepEqual(admitSend(c, OPEN, env), { refusal: "Budget", which: "global-lamports" });
});

test("day is the UTC date", () => {
  assert.equal(day(Date.UTC(2026, 9, 18, 8, 0, 33)), "2026-10-18");
  assert.equal(day(Date.UTC(2026, 9, 18, 23, 59, 59)), "2026-10-18");
});

test("ipHash is the sha256 hex of the address", async () => {
  assert.equal(await ipHash("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("recordSend adds one send and the charge to the three counters with a 2 day TTL", async () => {
  const { kv, store, puts } = memoryKv({ "rl:w:o:2026-10-18": JSON.stringify({ n: 2, lamports: 100 }) });
  const keys = sendKeys("o", "h", "2026-10-18");
  await recordSend(kv, keys, 1_513_680n);
  assert.deepEqual(JSON.parse(store.get("rl:w:o:2026-10-18")!), { n: 3, lamports: 1_513_780 });
  assert.deepEqual(JSON.parse(store.get("rl:ip:h:2026-10-18")!), { n: 1, lamports: 1_513_680 });
  assert.deepEqual(JSON.parse(store.get("rl:g:2026-10-18")!), { n: 1, lamports: 1_513_680 });
  assert.deepEqual(puts.map((p) => p.expirationTtl), [172_800, 172_800, 172_800]);
});

test("the crank lock refuses a second holder until it is released", async () => {
  const { kv, puts } = memoryKv();
  assert.equal(await lock(kv), true);
  assert.equal(await lock(kv), false);
  await unlock(kv);
  assert.equal(await lock(kv), true);
  assert.ok(puts.every((p) => p.expirationTtl! >= 60));
});
