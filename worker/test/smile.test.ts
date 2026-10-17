import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { keeperW, midPpm } from "../src/lib/pricing.ts";
import { baseFor, stepFor } from "../src/lib/ladder.ts";
import { fitSmile, ladderFor, refuseReasons, sviSmile } from "../src/lib/smile.ts";

const load = (path: string) => JSON.parse(readFileSync(new URL(`../../vectors/${path}`, import.meta.url), "utf8"));
const curves = load("smile/curves-2026-10-17.json");
const ladder = load("ladder.json");
const names = Object.keys(curves.expiries);

/** SPEC 6.4: 1e-9 relative; the absolute floor exists only for stored values of 0 (a clipped p, a zero skew). */
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.abs(b) + 1e-15;

test("ladder stage rebuilds every expiry ladder from the stored params", () => {
  assert.equal(names.length, 6);
  for (const name of names) {
    const { info, ladder: stored } = curves.expiries[name];
    const rows = ladderFor(sviSmile(info.params, info.T_years), info.F, info.T_years, 65000, 500);
    assert.equal(rows.length, 64);
    rows.forEach((r, j) => {
      const s = stored[j];
      const pairs: [string, number, number][] = [
        ["sigma", r.sigma, s.sigma],
        ["dsigDK", r.dsigDK, s.dsig_dK],
        ["naive", r.naive, s.naive],
        ["skewRaw", r.skewRaw, s.skew_raw],
        ["skew", r.skew, s.skew],
        ["pRaw", r.pRaw, s.p_raw],
        ["p", r.p, s.p],
        ["w", r.w, s.w],
        ["lag", r.lag, s.lag],
      ];
      for (const [field, got, want] of pairs) assert.ok(near(got, want), `${name} row ${j} ${field}: ${got} vs ${want}`);
      assert.equal(Math.round(r.p * 1e6), Math.round(s.p * 1e6), `${name} row ${j} mid`);
      assert.equal(Math.round(r.w * 1e6), Math.round(s.w * 1e6), `${name} row ${j} w`);
    });
  }
});

test("smile.ts replays the spec ladders exactly in ppm", () => {
  const sUsd = Number(ladder.spec.S_u) / 1e8;
  const specNames = Object.keys(ladder.spec.expiries);
  assert.equal(specNames.length, 4);
  for (const name of specNames) {
    const e = ladder.spec.expiries[name];
    const { info } = curves.expiries[name];
    const iv = sviSmile(info.params, info.T_years);
    const sigmaAtm = iv(Math.log(sUsd / info.F));
    assert.ok(Math.abs(sigmaAtm - e.sigma_atm) <= 1e-12 * e.sigma_atm, `${name} sigma_atm`);
    const step = stepFor(sUsd, sigmaAtm, info.T_years)!;
    const base = baseFor(sUsd, step);
    assert.deepEqual([String(step), String(base)], [e.step_usd, e.base_usd], name);
    const rows = ladderFor(iv, info.F, info.T_years, base, step);
    rows.forEach((r, j) => {
      const mid = midPpm(r.p);
      assert.equal(String(mid), e.rows[j].mid, `${name} row ${j} mid`);
      assert.equal(String(keeperW(r.w, (r.lag * e.delta) / 5e-4, mid, 150000)), e.rows[j].w, `${name} row ${j} w`);
    });
  }
});

test("fit stage lands within 0.5 vp rmse of the stored params", () => {
  for (const name of names) {
    const { info, points, ladder: stored } = curves.expiries[name];
    if (!info.post_ok || info.days > 8) continue;
    const fit = fitSmile(points, info.T_years);
    assert.ok(fit !== null, name);
    const iv = sviSmile(fit!.params, info.T_years);
    const sq = stored.reduce((s: number, r: any) => s + (iv(r.k) - r.sigma) ** 2, 0);
    const rmse = 100 * Math.sqrt(sq / stored.length);
    assert.ok(rmse <= 0.5, `${name}: ${rmse.toFixed(3)} vp`);
  }
});

test("refuse rules reproduce post_ok for every expiry", () => {
  for (const name of names) {
    const { info, points } = curves.expiries[name];
    const fit = fitSmile(points, info.T_years);
    const rows = fit === null ? [] : ladderFor(sviSmile(fit.params, info.T_years), info.F, info.T_years, 65000, 500);
    const reasons = refuseReasons(points, fit, rows);
    assert.equal(reasons.length === 0, info.post_ok, `${name}: ${reasons.join("; ")}`);
  }
  const { info, points } = curves.expiries["17OCT26"];
  const fit = fitSmile(points, info.T_years);
  const rows = ladderFor(sviSmile(fit!.params, info.T_years), info.F, info.T_years, 65000, 500);
  assert.ok(refuseReasons(points, fit, rows)[0].startsWith("two-sided quotes 2 < 6"));
});
