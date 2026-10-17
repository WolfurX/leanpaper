import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cap, mintI, minted, rateE, supply } from "../src/lib/supply.ts";

const v = JSON.parse(readFileSync(new URL("../../vectors/supply.json", import.meta.url), "utf8"));
const [r0, hFlat, sP] = [BigInt(v.params.r0), BigInt(v.params.h_flat), BigInt(v.params.s_p)];

test("supply table reproduces [C 6] and the cap", () => {
  assert.equal(String(cap(r0, hFlat, sP)), v.cap);
  for (const row of v.table) assert.equal(String(supply(BigInt(row.h), r0, hFlat, sP)), row.supply);
});

test("rate_e and mint_i match python on 1,000 expiries", () => {
  assert.equal(v.expiries.length, 1000);
  for (const e of v.expiries) {
    const m = minted(BigInt(e.h), BigInt(e.B_e), r0, hFlat, sP);
    assert.equal(String(m), e.minted_e);
    const rate = rateE(m, BigInt(e.B_e));
    assert.equal(String(rate), e.rate_e);
    for (const x of e.mints) assert.equal(String(mintI(rate, BigInt(x.b))), x.mint);
  }
});
