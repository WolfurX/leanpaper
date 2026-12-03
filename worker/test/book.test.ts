// The house's payout book (/api/market's liab and premiums, drawn by app/src/lib/book.ts): the expected values come from
// test/book.py, which rebuilds the Expiry's arrays from the tickets by the SPEC 2.1 adds and groups them itself; the
// TypeScript under test only sees the chain's (or Python's) liab and premiums.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { decodeExpiry, decodePosition, programFor } from "../src/lib/program.ts";
import { book } from "../../app/src/lib/book.ts";

const dev = JSON.parse(readFileSync(new URL("./fixtures/devnet-2026-12-03.json", import.meta.url), "utf8"));
const program = programFor({} as never);
const python = (q: unknown) =>
  JSON.parse(execFileSync("python3", ["-I", new URL("./book.py", import.meta.url).pathname], { input: JSON.stringify(q) }).toString());

type Ticket = { side: "Above" | "Below"; j: number; stake: string; Y: string };
const BASE = "5225000000000"; // $52,250, the ladder of Thu, Dec 3 on devnet
const STEP = "25000000000"; // $250
const C_LOSS = "20000";

/** The app's book in the reference's terms. */
function drawn(liab: string[], premiums: string, exposure: string) {
  const b = book(liab, premiums, exposure, BASE, STEP);
  return {
    bands: b.bands.map((x) => ({ from: x.from, to: x.to, pays: String(x.pays), lo: x.lo === null ? null : String(x.lo), hi: x.hi === null ? null : String(x.hi) })),
    worst: String(b.worst),
  };
}
const ref = (r: { bands: { from: string; to: string; pays: string; lo: string | null; hi: string | null }[]; worst: string }) => ({
  bands: r.bands.map((x) => ({ from: Number(x.from), to: Number(x.to), pays: x.pays, lo: x.lo, hi: x.hi })),
  worst: r.worst,
});

test("devnet, Thu Dec 3: the chain's liab, premiums and exposure are what the one open position adds, and the book draws them", () => {
  const e = decodeExpiry(program, Buffer.from(dev.expiry.data, "base64"));
  const tickets: Ticket[] = dev.positions.map((p: { data: string }) => {
    const x = decodePosition(program, Buffer.from(p.data, "base64"));
    return { side: x.side === 0n ? "Above" : "Below", j: Number(x.strikeIdx), stake: String(x.stake), Y: String(x.payout) };
  });
  const r = python({ c_loss_ppm: String(e.cLossPpm), base: String(e.base), step: String(e.step), tickets });
  assert.deepEqual(r.liab, e.liab.map(String));
  assert.equal(r.premiums, String(e.premiums));
  assert.equal(r.exposure, String(e.exposure));
  // Above $60,500 for $10 paying 32.040909: nothing below $60,500, 32.040909 at $60,500 or above; the worst case equals
  // exposure plus premiums (the carve is 0 where the position wins: no losing stake there).
  const d = drawn(e.liab.map(String), String(e.premiums), String(e.exposure));
  assert.deepEqual(d, ref(r));
  assert.deepEqual(d.bands.map((b) => [b.lo, b.hi, b.pays]), [
    [null, "6050000000000", "0"],
    ["6050000000000", null, "32040909"],
  ]);
  assert.equal(r.gap, "0");
  assert.equal(r.within, true);
});

test("four positions on both sides: the bands, their bounds and the worst case match the reference, within the carve", () => {
  const tickets: Ticket[] = [
    { side: "Above", j: 20, stake: "12000000", Y: "40100000" },
    { side: "Above", j: 33, stake: "9000000", Y: "21300000" },
    { side: "Below", j: 10, stake: "30000000", Y: "45700000" },
    { side: "Below", j: 45, stake: "5500000", Y: "7900000" },
  ];
  const r = python({ c_loss_ppm: C_LOSS, base: BASE, step: STEP, tickets });
  const d = drawn(r.liab, r.premiums, r.exposure);
  assert.deepEqual(d, ref(r));
  assert.equal(d.bands.length, 5);
  assert.ok(BigInt(r.exposure) > 0n);
  assert.equal(r.within, true, `gap ${r.gap} carve bound ${r.carve_bound}`);
});

test("two positions that both win on one interval: a band one interval wide, from K(20) to under K(21)", () => {
  const tickets: Ticket[] = [
    { side: "Above", j: 20, stake: "5000000", Y: "9100000" },
    { side: "Below", j: 21, stake: "6000000", Y: "11300000" },
  ];
  const r = python({ c_loss_ppm: C_LOSS, base: BASE, step: STEP, tickets });
  const d = drawn(r.liab, r.premiums, r.exposure);
  assert.deepEqual(d, ref(r));
  // $57,250 and $57,500: base $52,250 plus 20 and 21 steps of $250
  assert.deepEqual(d.bands[1], { from: 21, to: 21, pays: "20400000", lo: "5725000000000", hi: "5750000000000" });
});

test("a book the premiums cover: exposure 0, the worst case under the stakes taken in, no reserve", () => {
  const tickets: Ticket[] = [
    { side: "Above", j: 30, stake: "50000000", Y: "61000000" },
    { side: "Below", j: 30, stake: "48000000", Y: "95000000" },
  ];
  const r = python({ c_loss_ppm: C_LOSS, base: BASE, step: STEP, tickets });
  assert.equal(r.exposure, "0");
  const b = book(r.liab, r.premiums, r.exposure, BASE, STEP);
  assert.deepEqual(drawn(r.liab, r.premiums, r.exposure), ref(r));
  assert.ok(b.worst < b.premiums);
  assert.equal(b.empty, false);
});

test("no position on the date: one band paying nothing, and the book is empty", () => {
  const b = book(Array(65).fill("0"), "0", "0", BASE, STEP);
  assert.equal(b.empty, true);
  assert.deepEqual(b.bands.map((x) => [x.lo, x.hi, x.pays]), [[null, null, 0n]]);
});
