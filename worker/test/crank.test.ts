import { test } from "node:test";
import assert from "node:assert/strict";
import { ataAllowed, selectPasses } from "../src/routes/crank.ts";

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
  assert.equal(ataAllowed(60_000_000n, 9_999_999n, RESERVE, 0n, BUDGET), true);
  assert.equal(ataAllowed(60_000_000n, 10_000_000n, RESERVE, 0n, BUDGET), false);
});

test("the last ATA that would reach the daily budget is refused (one LEAN ATA is 1,534,160 lamports)", () => {
  assert.equal(ataAllowed(3_050_000_000n, 1_534_160n, RESERVE, 98_465_839n, BUDGET), true);
  assert.equal(ataAllowed(3_050_000_000n, 1_534_160n, RESERVE, 98_465_840n, BUDGET), false);
});
