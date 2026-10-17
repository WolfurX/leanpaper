#!/usr/bin/env node
// Read-only smile check against live Deribit (SPEC 8 M4): for every expiry within 8 days the fit's verdict and, per
// listed strike, our digital beside the naive N(d2) and Deribit's own call-spread from adjacent marks. No key, no send.
import { groups, b76, smilePoints, snapshot } from "../worker/src/lib/deribit.ts";
import { baseFor, stepFor } from "../worker/src/lib/ladder.ts";
import { fitSmile, ladderFor, refuseReasons, sviSmile } from "../worker/src/lib/smile.ts";

const snap = await snapshot();
const S = snap.index;
const pct = (x) => `${(100 * x).toFixed(2)}%`;

for (const g of groups(snap)) {
  const T = (g.ts - snap.fetchedAt / 1000) / (365 * 86400);
  const { F, points } = smilePoints(g.rows, T);
  const fit = fitSmile(points, T);
  const two = points.filter((p) => p.quote === "two-sided").length;
  const date = new Date(g.ts * 1000).toISOString().slice(0, 10);
  const head = `${date} days ${g.days.toFixed(2)} F ${F.toFixed(2)} points ${points.length} two-sided ${two}`;
  if (fit === null) {
    console.log(`${head} rmse n/a refused: ${refuseReasons(points, fit, []).join("; ")}`);
    continue;
  }
  const iv = sviSmile(fit.params, T);
  const step = stepFor(S, iv(Math.log(S / F)), T);
  if (step === null) {
    console.log(`${head} rmse ${fit.rmseVolPts.toFixed(2)}vp refused: no ladder step fits`);
    continue;
  }
  const rows = ladderFor(iv, F, T, baseFor(S, step), step);
  const reasons = refuseReasons(points, fit, rows);
  console.log(`${head} rmse ${fit.rmseVolPts.toFixed(2)}vp step ${step} ${reasons.length === 0 ? "postable" : `refused: ${reasons.join("; ")}`}`);

  // Deribit's call marks in USD, as smile.py price_space_checks reads them.
  const calls = new Map();
  for (const [b, i] of g.rows) if (i.option_type === "call" && b.mark_price) calls.set(i.strike, b.mark_price * b.underlying_price);
  const ks = [...calls.keys()].sort((a, b) => a - b);
  const spreads = [];
  for (let n = 0; n + 1 < ks.length; n++) {
    const [k1, k2] = [ks[n], ks[n + 1]];
    if (k2 - k1 > 2500) continue;
    const c = (k) => b76(F, k, T, iv(Math.log(k / F)), true);
    spreads.push({ k1, k2, market: (calls.get(k1) - calls.get(k2)) / (k2 - k1), fit: (c(k1) - c(k2)) / (k2 - k1) });
  }
  let sum = 0;
  let count = 0;
  console.log("  K        ours     naive    deribit-spread  fit-spread  |fit-deribit|");
  for (const r of rows) {
    if (r.p < 0.08 || r.p > 0.92) continue;
    const s = spreads.find((x) => x.k1 <= r.K && r.K < x.k2);
    const diff = s === undefined ? null : Math.abs(s.fit - s.market);
    if (diff !== null) {
      sum += diff;
      count++;
    }
    console.log(
      `  ${String(r.K).padEnd(8)} ${pct(r.p).padStart(7)} ${pct(r.naive).padStart(8)} ${s === undefined ? "n/a".padStart(14) : pct(s.market).padStart(14)} ${s === undefined ? "n/a".padStart(11) : pct(s.fit).padStart(11)} ${diff === null ? "n/a" : `${(100 * diff).toFixed(2)}pt`}`,
    );
  }
  console.log(`  mean |fit-deribit| over ${count} adjacent pairs: ${count === 0 ? "n/a" : `${((100 * sum) / count).toFixed(2)}pt`}`);
}
