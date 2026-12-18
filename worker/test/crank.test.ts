import { test } from "node:test";
import assert from "node:assert/strict";
import { ataAllowed, fiveMinutePasses, selectPasses } from "../src/routes/crank.ts";
import { RELAY_HEADROOM } from "../src/lib/relay.ts";

const RESERVE = 50_000_000n;
const BUDGET = 100_000_000n;
const base = {
  visitor: false,
  crankLamports: 3_050_000_000n,
  reserve: RESERVE,
  spentToday: 0n,
  budget: BUDGET,
  recordPaused: false,
  claimPaused: false,
};

test("a scheduled run above the reserve with budget left runs every pass on the key and creates ATAs", () => {
  assert.deepEqual(selectPasses(base), {
    onKey: ["record", "settle", "void", "claim", "close", "create", "sweep"],
    selfPaid: [],
    claimCreatesAta: true,
  });
});

test("a scheduled run below the reserve still records and settles on the key but creates no ATA", () => {
  const sel = selectPasses({ ...base, crankLamports: RESERVE });
  assert.equal(sel.claimCreatesAta, false);
  assert.ok(sel.onKey.includes("record") && sel.onKey.includes("settle"));
});

test("a scheduled run with the day's budget spent creates no ATA", () => {
  assert.equal(selectPasses({ ...base, spentToday: BUDGET }).claimCreatesAta, false);
  assert.equal(selectPasses({ ...base, spentToday: BUDGET - 1n }).claimCreatesAta, true);
});

test("CRANK_RECORD_PAUSED drops the record pass for a scheduled run and for a visitor", () => {
  const scheduled = selectPasses({ ...base, recordPaused: true });
  assert.ok(![...scheduled.onKey, ...scheduled.selfPaid].includes("record"));
  const visitor = selectPasses({ ...base, visitor: true, recordPaused: true });
  assert.ok(![...visitor.onKey, ...visitor.selfPaid].includes("record"));
});

test("CRANK_CLAIM_PAUSED drops the claim pass of a scheduled run", () => {
  assert.ok(!selectPasses({ ...base, claimPaused: true }).onKey.includes("claim"));
});

test("a visitor above the reserve has the key record and settle, and void, claim and close self-paid, never create", () => {
  const sel = selectPasses({ ...base, visitor: true });
  assert.deepEqual(sel.onKey, ["record", "settle"]);
  assert.deepEqual(sel.selfPaid, ["void", "claim", "close"]);
  assert.ok(![...sel.onKey, ...sel.selfPaid].includes("create"));
});

test("a visitor below the reserve gets every pass self-paid and the key signs nothing", () => {
  const sel = selectPasses({ ...base, visitor: true, crankLamports: RESERVE });
  assert.deepEqual(sel.onKey, []);
  assert.deepEqual(sel.selfPaid, ["record", "settle", "void", "claim", "close"]);
});

test("an ATA is allowed while the pass leaves the reserve and the day's budget untouched", () => {
  // the floor is the reserve plus the relay's headroom: (1232 + 46 + 128) bytes x 6,960 + 10,000 = 9,795,760 (M7)
  assert.equal(ataAllowed(70_000_000n, 10_204_239n, RESERVE, 0n, BUDGET), true);
  assert.equal(ataAllowed(70_000_000n, 10_204_240n, RESERVE, 0n, BUDGET), false);
});

test("the last ATA that would reach the daily budget is refused (one LEAN ATA is 1,534,160 lamports)", () => {
  assert.equal(ataAllowed(3_050_000_000n, 1_534_160n, RESERVE, 98_465_839n, BUDGET), true);
  assert.equal(ataAllowed(3_050_000_000n, 1_534_160n, RESERVE, 98_465_840n, BUDGET), false);
});

// ---- M7 (2026-12-03): the claim pass stops above the relay's own floor on the same key ----
// The relay pushes the settle print with the crank key and refuses below reserve + VAA rent + fees. The measured
// figures: a 292-byte VAA (338-byte account) costs 2,367,280 lamports of rent at 5,080 a byte, a LEAN ATA 1,534,160.
const VAA_RENT = 2_367_280n;
const LEAN_ATA = 1_534_160n;

test("an ATA is not created when paying for it would leave the key under what the print relay needs", () => {
  assert.equal(ataAllowed(RESERVE + 3_500_000n, LEAN_ATA, RESERVE, 0n, BUDGET), false);
});

test("whatever the claim pass leaves on the key still covers the relay's VAA rent and both fees", () => {
  for (const start of [RESERVE + 1n, RESERVE + 3_500_000n, RESERVE + 12_000_000n, RESERVE + 40_000_000n]) {
    let spent = 0n;
    while (ataAllowed(start, spent + LEAN_ATA, RESERVE, 0n, BUDGET)) spent += LEAN_ATA;
    if (spent > 0n) assert.ok(start - spent > RESERVE + VAA_RENT + 10_000n, `start ${start} left ${start - spent}`);
  }
  assert.ok(RELAY_HEADROOM >= VAA_RENT + 10_000n);
});

test("a scheduled run just above the bare reserve creates no ATA", () => {
  assert.equal(selectPasses({ ...base, crankLamports: RESERVE + 3_500_000n }).claimCreatesAta, false);
});

test("a five-minute firing at the top of an hour also retries the create pass", () => {
  assert.deepEqual(fiveMinutePasses(new Date("2026-12-19T09:00:00Z")), ["settle", "void", "claim", "close", "create"]);
});

test("a five-minute firing off the hour runs the chain passes only", () => {
  assert.deepEqual(fiveMinutePasses(new Date("2026-12-19T09:05:00Z")), ["settle", "void", "claim", "close"]);
});

test("the five-minute firing of 08:15 runs nothing: the daily firing owns that minute", () => {
  assert.deepEqual(fiveMinutePasses(new Date("2026-12-19T08:15:00Z")), []);
});
