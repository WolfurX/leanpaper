import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  NTAB,
  delta,
  envelopePpm,
  keeperW,
  lerp,
  midPpm,
  minPayoutFloor,
  postCurveCheck,
  price,
  quote,
} from "../src/lib/pricing.ts";
import type { Quote, Side } from "../src/lib/pricing.ts";
import { caps } from "../src/lib/caps.ts";
import { mintI } from "../src/lib/supply.ts";
import { digital, phi } from "../src/lib/smile.ts";

const load = (path: string) => JSON.parse(readFileSync(new URL(`../../vectors/${path}`, import.meta.url), "utf8"));
const pricing = load("pricing.json");
const ladder = load("ladder.json");
const curves = load("smile/curves-2026-10-17.json");
const big = (xs: string[]) => xs.map(BigInt);
const BAND_FACTORS = [1 - 0.05, 1, 1 + 0.05];

test("ntab matches the python table", () => {
  assert.equal(NTAB.length, 1025);
  assert.deepEqual(NTAB.map(String), pricing.ntab);
});

test("pricing tickets agree with python to the ppm and micro-USDC", () => {
  const byId = pricing.curves.map((c: any) => ({
    curve: { mid: big(c.mid), w: big(c.w), sRef: BigInt(c.s_ref), baseU: BigInt(c.base_u), stepU: BigInt(c.step_u) },
    terms: {
      pMinPpm: BigInt(pricing.params.p_min_ppm),
      pMaxPpm: BigInt(pricing.params.p_max_ppm),
      fWinPpm: BigInt(c.f_win_ppm),
      cLossPpm: BigInt(c.c_loss_ppm),
    },
    s: BigInt(c.S),
    tauS: BigInt(c.tau_s),
  }));
  assert.equal(pricing.tickets.length, 10_000);
  pricing.tickets.forEach((t: any, n: number) => {
    const c = byId[t.curve];
    const got = price(c.curve, c.terms, c.s, c.tauS, t.side, Number(t.j), BigInt(t.stake));
    if (typeof got === "string") return assert.equal(got, t.result, `ticket ${n}`);
    assert.equal(t.result, "ok", `ticket ${n}`);
    const want = {
      pMid: t.p_mid, w: t.w, pSide: t.p_side, q: t.q, y: t.Y, feeWinI: t.fee_win_i, net: t.net,
      bandEdge: t.band_edge, carveIfLost: t.carve_if_lost, b: t.b,
    };
    const have = Object.fromEntries(Object.entries(got.quote).map(([k, v]) => [k, String(v)]));
    assert.deepEqual(have, want, `ticket ${n}`);
    assert.deepEqual([String(got.lo), String(got.hi)], [t.lo, t.hi], `ticket ${n}`);
  });
});

test("lerp truncates toward zero on falling segments", () => {
  assert.equal(pricing.lerp.length, 1001);
  assert.deepEqual([pricing.lerp[0].a0, pricing.lerp[0].a1], ["500000", "499999"]);
  pricing.lerp.forEach((r: any, n: number) => {
    const a = [BigInt(r.a0), ...Array(63).fill(BigInt(r.a1))];
    assert.equal(String(lerp(a, BigInt(r.f))), r.out, `lerp ${n}`);
  });
});

test("envelope reproduces [C 8] and refuses the stolen-key line", () => {
  const ex = pricing.envelope_examples;
  for (const r of ex.rows) {
    const [lo, hi] = envelopePpm(BigInt(ex.s_u), BigInt(r.k_u), BigInt(ex.secs));
    assert.deepEqual([String(lo), String(hi)], [r.lo, r.hi], r.label);
  }
  const [lo] = envelopePpm(BigInt(ex.s_u), BigInt(ex.rows[Number(ex.stolen_key.example)].k_u), BigInt(ex.secs));
  assert.equal(ex.stolen_key.refused, true);
  assert.ok(BigInt(ex.stolen_key.p_mid) < lo);
});

test("envelope admits every listed strike of every postable fit", () => {
  const sU = BigInt(ladder.spec.S_u);
  const names = Object.keys(ladder.spec.expiries);
  assert.equal(names.length, 4);
  let listed = 0;
  for (const name of names) {
    const e = ladder.spec.expiries[name];
    e.rows.forEach((r: any, j: number) => {
      const [lo, hi] = envelopePpm(sU, BigInt(r.K_u), BigInt(e.secs));
      assert.deepEqual([String(lo), String(hi)], [r.lo, r.hi], `${name} row ${j}`);
      if (r.listed) {
        listed++;
        assert.ok(lo <= BigInt(r.mid) && BigInt(r.mid) <= hi, `${name} row ${j}: ${r.mid} outside [${lo}, ${hi}]`);
      }
    });
  }
  assert.ok(listed > 0);
});

test("keeper fold reproduces mid and w of 200 curves on both age caps", () => {
  assert.deepEqual(new Set(pricing.curves.map((c: any) => c.max_age_s)), new Set(["400", "90"]));
  let folded = 0;
  for (const c of pricing.curves) {
    if (c.kind === "lying") continue;
    const dl = delta(c.conf_bp * 1e-4, c.sigma, Number(c.max_age_s));
    assert.equal(dl, c.delta, `curve ${c.id} delta`);
    const F = Number(c.s_ref) / 1e8;
    const T = Number(c.tau_s) / 31536000;
    for (let j = 0; j < 64; j++) {
      const K = Number(BigInt(c.base_u) + BigInt(j) * BigInt(c.step_u)) / 1e8;
      const d = digital(F, K, T, c.sigma, 0);
      const mid = midPpm(d.naive);
      assert.equal(String(mid), c.mid[j], `curve ${c.id} mid ${j}`);
      if (c.kind !== "honest") continue;
      const ps = BAND_FACTORS.map((m) => digital(F, K, T, c.sigma * m, 0).naive);
      const band = 0.5 * (Math.max(...ps) - Math.min(...ps));
      const lag = (phi(d.d2) * dl) / (c.sigma * Math.sqrt(T));
      assert.equal(String(keeperW(band, lag, mid, 150000)), c.w[j], `curve ${c.id} w ${j}`);
    }
    folded++;
  }
  assert.equal(folded, 190);
});

test("keeper clamp reproduces [C 17]", () => {
  const cl = ladder.clamp_18oct26;
  const rows = curves.expiries["18OCT26"].ladder;
  assert.equal(cl.rows.length, 64);
  let clamped = 0;
  cl.rows.forEach((r: any, j: number) => {
    const row = rows[j];
    assert.equal(row.K, Number(r.K_usd));
    const lag = (row.lag * cl.delta) / 5e-4;
    const mid = midPpm(row.p);
    assert.equal(String(mid), r.mid, `K ${r.K_usd}`);
    const wRaw = Math.max(0, Math.min(150000, Math.round((row.w + lag) * 1e6)));
    assert.equal(String(wRaw), r.w_raw, `K ${r.K_usd}`);
    assert.equal(String(keeperW(row.w, lag, mid, 150000)), r.w, `K ${r.K_usd}`);
    if (r.w !== r.w_raw) clamped++;
  });
  assert.equal(clamped, 9);
});

const sideOf = (s: string) => s as Side;
const R0 = BigInt(load("supply.json").params.r0);

/** Every field of a [C 4] or [C 5] row: the quote lines, the 1% floor, the LEAN if lost and the max stake. */
function assertRow(ctx: string, got: Quote | string, r: any, inp: any) {
  assert.equal(typeof got, "object", ctx);
  const q = got as Quote;
  assert.deepEqual(
    [q.pSide, q.q, q.y, q.feeWinI, q.net, q.bandEdge, q.carveIfLost, q.b].map(String),
    [r.p_side, r.q, r.y, r.fee_win_i, r.net, r.band_edge, r.carve, r.b],
    ctx,
  );
  assert.equal(String(minPayoutFloor(q.net, 10000n)), r.min_payout_1pct, ctx);
  assert.equal(String(mintI(R0 << 32n, q.b)), r.lean, ctx);
  const cap1 = caps(BigInt(inp.e_ref), BigInt(inp.gamma_ppm), 0n, 0n, 0n).cap1;
  assert.equal(String((cap1 * q.q) / 1_000_000n), r.max_stake, ctx);
}

test("section 3.3 example reproduces [C 4] exactly", () => {
  const ex = pricing.example_flat;
  const inp = ex.inputs;
  const stake = BigInt(inp.stake);
  assert.equal(ex.rows.length, 6);
  for (const r of ex.rows) {
    const K = Number(r.K_usd);
    const S = Number(inp.S_usd);
    const d = digital(S, K, inp.T, inp.sigma, 0);
    const ps = BAND_FACTORS.map((m) => digital(S, K, inp.T, inp.sigma * m, 0).naive);
    const band = (Math.max(...ps) - Math.min(...ps)) / 2;
    const lag = (phi(d.d2) * inp.delta) / (inp.sigma * Math.sqrt(inp.T));
    const pMid = midPpm(d.naive);
    const w = Math.round((band + lag) * 1e6);
    const side = sideOf(r.side);
    assert.equal(String(side === "Above" ? pMid : 1e6 - pMid), r.p_side, `${r.side} ${K}`);
    assert.equal(String(w), r.w, `${r.side} ${K}`);
    const got = quote(BigInt(pMid), BigInt(w), side, stake, BigInt(inp.f_win_ppm), BigInt(inp.c_loss_ppm));
    assertRow(`${r.side} ${K}`, got, r, inp);
  }
  assert.equal(ex.rows[0].q, "278623");
});

test("the 23OCT26 line reproduces [C 5] exactly", () => {
  const ex = pricing.example_smile;
  const inp = ex.inputs;
  const stake = BigInt(inp.stake);
  const ladderRows = curves.expiries["23OCT26"].ladder;
  assert.equal(ex.rows.length, 2);
  for (const r of ex.rows) {
    const row = ladderRows.find((x: any) => x.K === Number(r.K_usd));
    const pMid = midPpm(row.p);
    const w = keeperW(row.w, (row.lag * inp.delta) / 5e-4, pMid, 150000);
    const got = quote(BigInt(pMid), BigInt(w), "Above", stake, BigInt(inp.f_win_ppm), BigInt(inp.c_loss_ppm));
    assert.equal(String(w), r.w, `Above ${r.K_usd}`);
    assertRow(`Above ${r.K_usd}`, got, r, inp);
  }
});

test("rate limit admits the stale curve at 43,200 s and refuses it at 600 s", () => {
  const pc = pricing.post_curve;
  const old = big(pc.stale.mid_old);
  const next = big(pc.stale.mid_new);
  const w = big(pc.stale.w);
  const largest = old.reduce((m, a, j) => (m > Math.abs(Number(next[j] - a)) ? m : Math.abs(Number(next[j] - a))), 0);
  assert.equal(String(largest), pc.stale.largest_move);
  assert.equal(pc.stale.cases.length, 4);
  for (const cs of pc.stale.cases) {
    const got = postCurveCheck(next, w, BigInt(pc.w_max_ppm), [old, w, BigInt(cs.elapsed_s)], BigInt(pc.rate_limit_ppm));
    assert.equal(got === "ok", cs.admitted, `elapsed ${cs.elapsed_s}`);
    if (!cs.admitted) assert.equal(got, "RateLimit", `elapsed ${cs.elapsed_s}`);
  }
});

test("post_curve static bounds refuse bad rows", () => {
  const pc = pricing.post_curve;
  assert.equal(pc.bounds.length, 4);
  for (const b of pc.bounds) {
    const got = postCurveCheck(big(b.mid), big(b.w), BigInt(pc.w_max_ppm), null, BigInt(pc.rate_limit_ppm));
    assert.equal(got, b.expected, b.name);
  }
});
