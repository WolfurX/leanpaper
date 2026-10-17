import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addTicket, admit, caps, exposure } from "../src/lib/caps.ts";
import type { Side } from "../src/lib/caps.ts";

const load = (path: string) => JSON.parse(readFileSync(new URL(`../../vectors/${path}`, import.meta.url), "utf8"));
const zeros = (n: number) => Array<bigint>(n).fill(0n);

type State = {
  liab: bigint[];
  winBasis: bigint[];
  winStake: bigint[];
  bucketAbove: bigint[];
  bucketBelow: bigint[];
  premiums: bigint;
  totalBasis: bigint;
};

const copy = (s: State): State => ({
  ...s,
  liab: [...s.liab],
  winBasis: [...s.winBasis],
  winStake: [...s.winStake],
  bucketAbove: [...s.bucketAbove],
  bucketBelow: [...s.bucketBelow],
});

function add(st: State, side: Side, j: number, y: bigint, b: bigint, stake: bigint) {
  st.premiums += stake;
  st.totalBasis += b;
  addTicket(st.liab, st.winBasis, st.winStake, side === "Above" ? st.bucketAbove : st.bucketBelow, side, j, y, b, stake);
}

test("caps replay matches python on 300 scenarios", () => {
  const { scenarios } = load("caps.json");
  assert.equal(scenarios.length, 300);
  scenarios.forEach((sc: any, n: number) => {
    const cLoss = BigInt(sc.c_loss_ppm);
    const c = caps(BigInt(sc.e_ref), BigInt(sc.gamma_ppm), BigInt(sc.kappa_ppm), BigInt(sc.alpha_ppm), BigInt(sc.beta_ppm));
    assert.deepEqual(
      Object.values(c).map(String),
      [sc.caps.cap1, sc.caps.cap2, sc.caps.cap3, sc.caps.cap4],
      `scenario ${n}`,
    );
    let st: State = {
      liab: zeros(65), winBasis: zeros(65), winStake: zeros(65), bucketAbove: zeros(64), bucketBelow: zeros(64),
      premiums: 0n, totalBasis: 0n,
    };
    for (const p of sc.pre) add(st, p.side, Number(p.j), BigInt(p.y), BigInt(p.b), BigInt(p.stake));
    const expo = (s: State) => exposure(s.liab, s.winStake, s.premiums, cLoss);
    assert.equal(String(expo(st)), sc.exposure_pre, `scenario ${n} pre`);
    let r = BigInt(sc.r_other) + expo(st);
    sc.tickets.forEach((t: any, k: number) => {
      const [j, y] = [Number(t.j), BigInt(t.y)];
      const before = expo(st);
      const next = copy(st);
      add(next, t.side, j, y, BigInt(t.b), BigInt(t.stake));
      const after = expo(next);
      const bucket = (t.side === "Above" ? st.bucketAbove : st.bucketBelow)[j];
      const result = admit(y, bucket, before, after, r, c);
      assert.equal(String(after), t.exposure_after, `scenario ${n} ticket ${k}`);
      assert.equal(result, t.result, `scenario ${n} ticket ${k}`);
      if (result === "ok") {
        st = next;
        r = r - before + after;
      }
    });
    const f = sc.final;
    assert.deepEqual(
      [st.liab, st.winBasis, st.winStake, st.bucketAbove, st.bucketBelow].map((a) => a.map(String)),
      [f.liab, f.win_basis, f.win_stake, f.bucket_above, f.bucket_below],
      `scenario ${n}`,
    );
    assert.deepEqual(
      [st.premiums, st.totalBasis, expo(st), r].map(String),
      [f.premiums, f.total_basis, f.exposure, f.r],
      `scenario ${n}`,
    );
  });
});

