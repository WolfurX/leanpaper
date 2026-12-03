import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Keypair, PublicKey } from "@solana/web3.js";
import { claimKeys, io, newest, resetTape, tape } from "../src/routes/tape.ts";
import type { TapeRow } from "../src/routes/tape.ts";
import { memoryKv } from "./kv.ts";
import { claimRecord } from "../src/lib/log.ts";

// The Expiry of Thu, Dec 3 2026 08:00 UTC and its one open Position, as devnet returned them on 2026-12-03.
const dev = JSON.parse(readFileSync(new URL("./fixtures/devnet-2026-12-03.json", import.meta.url), "utf8"));
const NOW = 1_796_220_000; // 2026-12-02 14:00 UTC, before that expiry
const DAY = 86_400;
const CLAIM_TTL = 30 * DAY;

const key = (n: number) => Keypair.fromSeed(new Uint8Array(32).fill(n)).publicKey;
const realExpiry = new PublicKey(dev.expiry.key);
const realPosition = dev.positions[0];
const settled = key(1);
const ownerB = key(2);
const ownerC = key(3);
const posB = key(4);
const posC = key(5);
const payer = key(6);

// Offsets after the 8-byte discriminator, from the IDL's layouts (program.coder.accounts.accountLayouts).
const EXP = { ts: 8 + 3096, rateE: 8 + 3184, status: 8 + 3260, iStar: 8 + 3262 };
const POS = { owner: 8, expiry: 8 + 32, rentPayer: 8 + 64, stake: 8 + 96, payout: 8 + 104, basis: 8 + 124, openedTs: 8 + 140, side: 8 + 156, strikeIdx: 8 + 157 };

/** A second expiry made from the real one: settled with the print in interval 30, a LEAN rate of 100 per basis unit. */
function settledExpiry(): Buffer {
  const b = Buffer.from(dev.expiry.data, "base64");
  b.writeBigInt64LE(1_796_198_400n, EXP.ts);
  b.writeBigUInt64LE(100n << 32n, EXP.rateE);
  b[EXP.status] = 1;
  b[EXP.iStar] = 30;
  return b;
}

/** A Position on the settled expiry, from the real one's bytes with its own figures. */
function position(owner: PublicKey, side: number, strikeIdx: number, stake: number, payout: number, basis: number, openedTs: number): Buffer {
  const b = Buffer.from(realPosition.data, "base64");
  owner.toBuffer().copy(b, POS.owner);
  settled.toBuffer().copy(b, POS.expiry);
  payer.toBuffer().copy(b, POS.rentPayer);
  b.writeBigUInt64LE(BigInt(stake), POS.stake);
  b.writeBigUInt64LE(BigInt(payout), POS.payout);
  b.writeBigUInt64LE(BigInt(basis), POS.basis);
  b.writeBigInt64LE(BigInt(openedTs), POS.openedTs);
  b[POS.side] = side;
  b[POS.strikeIdx] = strikeIdx;
  return b;
}

type Fake = { gpa: number; gma: number };
async function fakeConn(calls: Fake) {
  const accounts = new Map<string, Buffer>([
    [realExpiry.toBase58(), Buffer.from(dev.expiry.data, "base64")],
    [settled.toBase58(), settledExpiry()],
  ]);
  const positions = [
    { pubkey: new PublicKey(realPosition.key), data: Buffer.from(realPosition.data, "base64") },
    // won: Below $62,250 (j 40) with the print in interval 30
    { pubkey: posB, data: position(ownerB, 1, 40, 25_000_000, 61_000_000, 2_000_000, NOW - 3_600) },
    // lost: Above $60,000 (j 31) with the print in interval 30
    { pubkey: posC, data: position(ownerC, 0, 31, 7_000_000, 19_000_000, 1_300_000, NOW - 7_200) },
  ];
  return {
    getProgramAccounts: async () => {
      calls.gpa++;
      return positions.map((p) => ({ pubkey: p.pubkey, account: { data: p.data } }));
    },
    getMultipleAccountsInfo: async (keys: PublicKey[]) => {
      calls.gma++;
      return keys.map((k) => (accounts.has(k.toBase58()) ? { data: accounts.get(k.toBase58())! } : null));
    },
  };
}

const record = (o: Record<string, string | null>) =>
  JSON.stringify({ owner: "", position: "", expiry_ts: null, seq: "0", side: null, strike: null, stake: "0", payout: "0", outcome: "0", amount: "0", mint: "0", sig: "s", slot: 1, ...o });

/** 32 claim records, each under both its keys; the newest is a won position, then a backfilled one with no side. */
function claims() {
  const values: Record<string, string> = {};
  const exp: Record<string, number> = {};
  const add = (pos: string, at: number, o: Record<string, string | null>) => {
    const v = record({ position: pos, ...o });
    values[`claim:${pos}`] = v;
    values[`claim:${o.owner}:${o.seq}`] = v;
    exp[`claim:${pos}`] = at + CLAIM_TTL;
    exp[`claim:${o.owner}:${o.seq}`] = at + CLAIM_TTL;
  };
  add("Won1", NOW - 60, { owner: "OwnerW", seq: "7", side: "0", strike: "6200000000000", expiry_ts: "1796025600", stake: "10000000", payout: "33500000", outcome: "0", amount: "33030000" });
  add("Backfilled1", NOW - 120, { owner: "OwnerK", seq: "3", stake: "4000000", payout: "9100000", outcome: "1", amount: "0", mint: "54000000" });
  for (let i = 0; i < 30; i++) add(`Old${i}`, NOW - DAY - i * 60, { owner: `O${i}`, seq: String(i), side: "1", strike: "5800000000000", expiry_ts: "1795939200", stake: "2000000", payout: "3100000", outcome: "2", amount: "2000000" });
  return memoryKv(values, exp);
}

const env = (kv: KVNamespace) => ({ LOG: kv, HELIUS_API_KEY: "x" }) as never;

beforeEach(() => {
  resetTape();
  mock.timers.enable({ apis: ["Date"], now: NOW * 1000 });
});
afterEach(() => mock.timers.reset());

test("only the claim:{position} keys rank, newest first, timed by expiration less the 30-day TTL", () => {
  assert.deepEqual(
    claimKeys([
      { name: "claim:A", expiration: 2_000_000 + CLAIM_TTL },
      { name: "claim:Owner:1", expiration: 3_000_000 + CLAIM_TTL },
      { name: "claim:B", expiration: 2_500_000 + CLAIM_TTL },
      { name: "claim:C" },
    ]),
    [
      { name: "claim:B", at: 2_500_000 },
      { name: "claim:A", at: 2_000_000 },
    ],
  );
});

test("the tape keeps the 30 newest rows, newest first", () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ position: `p${i}`, at: BigInt(1_000 + ((i * 7) % 40)) }) as TapeRow);
  const out = newest(rows);
  assert.equal(out.length, 30);
  assert.deepEqual(out.map((r) => r.at), Array.from({ length: 30 }, (_, i) => BigInt(1_039 - i)));
});

test("GET /api/tape: open, settled and claimed positions in one list, integers as strings, owners in full", async () => {
  const calls = { gpa: 0, gma: 0 };
  const conn = await fakeConn(calls);
  io.connect = () => conn as never;
  const { kv, count } = claims();
  const res = await tape.request("/api/tape", {}, env(kv));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(Object.keys(body).sort(), ["age_s", "read_at", "rows", "source"]);
  assert.equal(body.read_at, NOW);
  assert.equal(body.age_s, 0);
  assert.equal(body.rows.length, 30);

  // The newest: the two claims of the last minutes, the two settled positions opened an hour and two ago, then the real
  // position opened on 2026-12-02 at 1796206979; five of the 30 day-old claims fall off the end.
  const [won, backfilled, wonOpen, lostOpen, open] = body.rows;
  assert.equal(body.rows[29].position, "Old24");
  assert.deepEqual(won, {
    position: "Won1",
    owner: "OwnerW",
    side: "Above",
    strike: "6200000000000",
    expiry_ts: "1796025600",
    stake: "10000000",
    net: "33030000",
    mint: null,
    state: "won",
    ended: true,
    at: String(NOW - 60),
  });
  assert.equal(backfilled.side, null);
  assert.equal(backfilled.strike, null);
  assert.equal(backfilled.state, "lost");
  assert.equal(backfilled.mint, "54000000");
  // The real position: Above $60,500 (base $52,250 + 33 x $250), $10 in, payout 32.040909 less the 2% fee on the
  // profit rounded up (440,819), opened 1796206979.
  assert.deepEqual(open, {
    position: realPosition.key,
    owner: "AHLftGzidCGrTVsxXcuE3BCxcUT5NyTRLP6Jz7femtcy",
    side: "Above",
    strike: "6050000000000",
    expiry_ts: "1796284800",
    stake: "10000000",
    net: "31600090",
    mint: null,
    state: "open",
    ended: false,
    at: "1796206979",
  });
  // Settled, not yet claimed: Below j 40 wins on interval 30 (61,000,000 less a fee of 720,000); Above j 31 loses
  // and mints 100 x 1,300,000 base units.
  assert.deepEqual([wonOpen.position, wonOpen.state, wonOpen.side, wonOpen.strike, wonOpen.net], [posB.toBase58(), "won", "Below", "6225000000000", "60280000"]);
  assert.deepEqual([lostOpen.position, lostOpen.state, lostOpen.net, lostOpen.mint], [posC.toBase58(), "lost", "0", "130000000"]);
  for (const r of body.rows) for (const f of ["stake", "net", "at"]) assert.match(r[f], /^\d+$/, `${r.position}.${f}`);
  // One list, the 30 newest records read once each, two RPC calls.
  assert.deepEqual([count.lists, count.gets, calls.gpa, calls.gma], [1, 30, 1, 1]);
});

test("GET /api/tape answers from isolate memory for 30 s, then reads again; the claim list is kept a minute", async () => {
  const calls = { gpa: 0, gma: 0 };
  const conn = await fakeConn(calls);
  io.connect = () => conn as never;
  const { kv, count } = claims();
  await tape.request("/api/tape", {}, env(kv));
  mock.timers.tick(29_000);
  const again = await (await tape.request("/api/tape", {}, env(kv))).json();
  assert.equal(again.age_s, 29);
  assert.deepEqual([count.lists, count.gets, calls.gpa, calls.gma], [1, 30, 1, 1]);
  mock.timers.tick(2_000);
  const fresh = await (await tape.request("/api/tape", {}, env(kv))).json();
  assert.equal(fresh.read_at, NOW + 31);
  // a second read of the chain, the list still in memory and no record read twice
  assert.deepEqual([count.lists, count.gets, calls.gpa, calls.gma], [1, 30, 2, 2]);
  mock.timers.tick(30_000);
  await tape.request("/api/tape", {}, env(kv));
  assert.deepEqual([count.lists, count.gets, calls.gpa, calls.gma], [2, 30, 3, 3]);
});

test("a claim record whose read failed is read again on the next read of the chain, not kept as missing", async () => {
  const calls = { gpa: 0, gma: 0 };
  const conn = await fakeConn(calls);
  io.connect = () => conn as never;
  const { kv } = claims();
  const get = kv.get.bind(kv);
  let fail = true;
  (kv as unknown as { get: typeof kv.get }).get = ((k: string, t: "json") => (fail && k === "claim:Won1" ? Promise.reject(new Error("KV 503")) : get(k, t))) as typeof kv.get;
  const first = await (await tape.request("/api/tape", {}, env(kv))).json();
  assert.equal(first.rows[0].position, "Backfilled1");
  fail = false;
  mock.timers.tick(31_000);
  const next = await (await tape.request("/api/tape", {}, env(kv))).json();
  assert.equal(next.rows[0].position, "Won1");
});

test("a burst of requests on a cold isolate shares one read", async () => {
  const calls = { gpa: 0, gma: 0 };
  const conn = await fakeConn(calls);
  io.connect = () => conn as never;
  const { kv, count } = claims();
  await Promise.all(Array.from({ length: 5 }, () => tape.request("/api/tape", {}, env(kv))));
  assert.deepEqual([count.lists, calls.gpa], [1, 1]);
});

test("a claim record written with the Position in hand keeps when it opened and the price it opened on; a backfilled one has neither", () => {
  const ev = { owner: Keypair.generate().publicKey, position: Keypair.generate().publicKey, expiry: Keypair.generate().publicKey, seq: 4n, outcome: 0n, amount: 31_600_090n, mint: 0n, stake: 10_000_000n, payout: 32_040_908n };
  const full = claimRecord(ev, "sig", 9, { expiryTs: 1_796_284_800n, side: 0n, strike: 6_050_000_000_000n, openedTs: 1_796_206_920n, spotOpen: 5_981_234_000_000n });
  assert.equal(full.opened_ts, "1796206920");
  assert.equal(full.spot_open, "5981234000000");
  const bare = claimRecord(ev, "sig", 9, null);
  assert.equal("opened_ts" in bare, false);
  assert.equal("spot_open" in bare, false);
});

// 2026-12-03: a burst shared one read through a promise kept in isolate memory, and the Workers runtime never settles
// a promise whose request has ended. The first request here is the one that ended: its read never answers.
test("GET /api/tape: a read whose request ended does not hold the requests after it", { timeout: 8_000 }, async () => {
  io.connect = () => ({ getProgramAccounts: () => new Promise<never>(() => {}) }) as never;
  void tape.request("/api/tape", {}, env(claims().kv));
  await new Promise((r) => setImmediate(r));
  mock.timers.tick(60_000);
  const conn = await fakeConn({ gpa: 0, gma: 0 });
  io.connect = () => conn as never;
  const res = await tape.request("/api/tape", {}, env(claims().kv));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).rows.length, 30);
});
