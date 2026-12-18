import { test } from "node:test";
import assert from "node:assert/strict";
import { admitSend, charge, day, ipHash, lock, recordSend, reserveSend, sendKeys, unlock } from "../src/lib/limits.ts";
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

test("ipHash keys an IPv4 address as it is and an IPv6 address by its /64", async () => {
  assert.equal(await ipHash("203.0.113.9"), "d861b7e91033ebc1c1e8e7af3929010158b3241b54ca87ef73e79c32f26400ec");
  assert.equal(await ipHash("2001:db8:1:2:a::1"), "1a0d8f34b278770b15d98234495a89df3b1161463d142f2fe594d65a81d2c0cc");
  assert.equal(await ipHash("2001:db8:1:2:a::1"), await ipHash("2001:db8:1:2:b::9"));
  assert.notEqual(await ipHash("2001:db8:1:2::1"), await ipHash("2001:db8:1:3::1"));
  assert.equal(await ipHash("::ffff:203.0.113.9"), await ipHash("203.0.113.9"));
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

// 2026-12-03: the admissions queued on a promise chain kept in isolate memory. The Workers runtime never settles a
// promise whose request has ended, so one send dropped mid-admission held every later send of the isolate. The first
// call here is that send: its counter read never answers.
test("a send whose request ended mid-admission does not hold the sends after it", { timeout: 8_000 }, async () => {
  const gone = { get: () => new Promise<never>(() => {}), put: async () => {} } as unknown as KVNamespace;
  void reserveSend(gone, sendKeys("a", "h", "2026-12-03"), OPEN, env);
  const { kv, store } = memoryKv();
  assert.equal(await reserveSend(kv, sendKeys("b", "h", "2026-12-03"), OPEN, env), "ok");
  assert.deepEqual(JSON.parse(store.get("rl:w:b:2026-12-03")!), { n: 1, lamports: 1_513_680 });
});

test("two sends that arrive together are admitted one after the other, the second against the first's charge", async () => {
  const { kv } = memoryKv({ "rl:w:c:2026-12-03": JSON.stringify({ n: 19, lamports: 0 }) });
  const keys = sendKeys("c", "h", "2026-12-03");
  const [first, second] = await Promise.all([reserveSend(kv, keys, OPEN, env), reserveSend(kv, keys, OPEN, env)]);
  assert.equal(first, "ok");
  assert.deepEqual(second, { refusal: "Budget", which: "wallet-sends" });
});

// Review of 517c67b (2026-12-03): an admission that was alive but slower than its turn was taken over, and when its
// writes landed they put its old reading plus one over the counters, in KV and in the isolate's own record: the
// global counter went back by every send admitted while it ran. Here the global count stands at 997 of 1,000, the
// first send's writes take 3.5 s, and three sends from other wallets are admitted meanwhile (998, 999, 1,000).
test("an admission that outlives its turn fails closed and its late write does not undo the sends admitted meanwhile", { timeout: 15_000 }, async () => {
  const day = "2026-12-03";
  const { kv, store } = memoryKv({ [`rl:g:${day}`]: JSON.stringify({ n: 997, lamports: 0 }) });
  let delay = 0;
  const slowKv = {
    ...kv,
    get: kv.get,
    async put(key: string, value: string, opts?: { expirationTtl?: number }) {
      const d = delay; // the delay in force when this write was issued
      if (d > 0) await new Promise((r) => setTimeout(r, d));
      return kv.put(key, value, opts);
    },
  } as unknown as KVNamespace;
  const go = (w: string) => reserveSend(slowKv, sendKeys(w, `ip-${w}`, day), OPEN, env);

  delay = 3_500;
  const slow = go("w1");
  await new Promise((r) => setTimeout(r, 50));
  delay = 0;
  assert.deepEqual([await go("w2"), await go("w3"), await go("w4")], ["ok", "ok", "ok"]);
  assert.equal(await slow, "FailClosed");
  const full = { refusal: "Budget", which: "global-sends" };
  assert.deepEqual([await go("w5"), await go("w6")], [full, full]);
  assert.equal(JSON.parse(store.get(`rl:g:${day}`)!).n, 1_000);
});
