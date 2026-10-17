// Port of spike/smile/smile.py (SPEC 6.4): the digital, the Nelder-Mead SVI fit, the guards and the refuse rules.
// Floats only: band and lag are rounded to ppm by the caller (pricing.ts midPpm and keeperW). No network code and
// no quadratic or flat fallbacks: fewer than 6 points is a refuse reason. Black-76 inversion arrives with M4.

const U_BAND = 0.05;
const LAG_BP = 5e-4;
const LIST_LO = 0.08;
const LIST_HI = 0.92;
const SKEW_CLAMP = 0.2; // G1
const MIN_SIGMA = 0.05; // G4
const MAX_SIGMA = 3.0;
const MIN_POINTS_SVI = 6;
const MIN_TWO_SIDED = 6;
const MAX_RMSE_VP = 1.5;
const NSTRIKE = 64;

// ---- erfc: glibc sysdeps/ieee754/dbl-64/s_erf.c (fdlibm with grouped polynomial evaluation), the erfc Python's
// math.erfc calls. Below |x| 1.25 no exp is involved and the doubles match bit for bit; above it the two exp
// factors use Math.exp, which may differ from glibc's exp in the last ulp.
const erx = 8.4506291151046753906e-1;
const pp0 = 1.28379167095512558561e-1;
const pp1 = -3.2504210724700149937e-1;
const pp2 = -2.84817495755985104766e-2;
const pp3 = -5.77027029648944159157e-3;
const pp4 = -2.3763016656650162608e-5;
const qq1 = 3.97917223959155352819e-1;
const qq2 = 6.50222499887672944485e-2;
const qq3 = 5.08130628187576562776e-3;
const qq4 = 1.32494738004321644526e-4;
const qq5 = -3.96022827877536812320e-6;
const pa0 = -2.36211856075265944077e-3;
const pa1 = 4.14856118683748331666e-1;
const pa2 = -3.72207876035701323847e-1;
const pa3 = 3.18346619901161753674e-1;
const pa4 = -1.10894694282396677476e-1;
const pa5 = 3.54783043256182359371e-2;
const pa6 = -2.16637559486879084300e-3;
const qa1 = 1.06420880400844228286e-1;
const qa2 = 5.40397917702171048937e-1;
const qa3 = 7.18286544141962662868e-2;
const qa4 = 1.26171219808761642112e-1;
const qa5 = 1.36370839120290507362e-2;
const qa6 = 1.19844998467991074170e-2;
const ra0 = -9.86494403484714822705e-3;
const ra1 = -6.93858572707181764372e-1;
const ra2 = -1.05586262253232909814e1;
const ra3 = -6.23753324503260060396e1;
const ra4 = -1.62396669462573470355e2;
const ra5 = -1.84605092906711035994e2;
const ra6 = -8.12874355063065934246e1;
const ra7 = -9.81432934416914548592e0;
const sa1 = 1.96512716674392571292e1;
const sa2 = 1.376577541435190426e2;
const sa3 = 4.34565877475229228821e2;
const sa4 = 6.45387271733267880336e2;
const sa5 = 4.29008140027567833386e2;
const sa6 = 1.08635005541779435134e2;
const sa7 = 6.57024977031928170135e0;
const sa8 = -6.0424415214858098744e-2;
const rb0 = -9.86494292470009928597e-3;
const rb1 = -7.99283237680523006574e-1;
const rb2 = -1.77579549177547519889e1;
const rb3 = -1.60636384855821916062e2;
const rb4 = -6.37566443368389627722e2;
const rb5 = -1.02509513161107724954e3;
const rb6 = -4.83519191608651397019e2;
const sb1 = 3.03380607434824582924e1;
const sb2 = 3.25792512996573918826e2;
const sb3 = 1.53672958608443695994e3;
const sb4 = 3.19985821950859553908e3;
const sb5 = 2.55305040643316442583e3;
const sb6 = 4.74528541206955367215e2;
const sb7 = -2.24409524465858183362e1;

const dv = new DataView(new ArrayBuffer(8));

/** The high 32 bits of x as a signed int, the GET_HIGH_WORD of fdlibm. */
function highWord(x: number): number {
  dv.setFloat64(0, x);
  return dv.getInt32(0);
}

/** x with its low 32 bits zeroed, the SET_LOW_WORD(z, 0) of fdlibm. */
function clearLowWord(x: number): number {
  dv.setFloat64(0, x);
  dv.setUint32(4, 0);
  return dv.getFloat64(0);
}

export function erfc(x: number): number {
  const hx = highWord(x);
  const ix = hx & 0x7fffffff;
  if (ix >= 0x7ff00000) return (hx >>> 31) * 2 + 1 / x; // erfc(nan) = nan, erfc(+-inf) = 0, 2
  if (ix < 0x3feb0000) {
    // |x| < 0.84375
    if (ix < 0x3c700000) return 1 - x; // |x| < 2^-56
    const z = x * x;
    const r1 = pp0 + z * pp1;
    const z2 = z * z;
    const r2 = pp2 + z * pp3;
    const z4 = z2 * z2;
    const s1 = 1 + z * qq1;
    const s2 = qq2 + z * qq3;
    const s3 = qq4 + z * qq5;
    const r = r1 + z2 * r2 + z4 * pp4;
    const s = s1 + z2 * s2 + z4 * s3;
    const y = r / s;
    if (hx < 0x3fd00000) return 1 - (x + x * y); // x < 1/4
    let t = x * y;
    t += x - 0.5;
    return 0.5 - t;
  }
  if (ix < 0x3ff40000) {
    // 0.84375 <= |x| < 1.25
    const s = Math.abs(x) - 1;
    const P1 = pa0 + s * pa1;
    const s2 = s * s;
    const Q1 = 1 + s * qa1;
    const s4 = s2 * s2;
    const P2 = pa2 + s * pa3;
    const s6 = s4 * s2;
    const Q2 = qa2 + s * qa3;
    const P3 = pa4 + s * pa5;
    const Q3 = qa4 + s * qa5;
    const P = P1 + s2 * P2 + s4 * P3 + s6 * pa6;
    const Q = Q1 + s2 * Q2 + s4 * Q3 + s6 * qa6;
    if (hx >= 0) return 1 - erx - P / Q;
    return 1 + (erx + P / Q);
  }
  if (ix < 0x403c0000) {
    // |x| < 28
    const ax = Math.abs(x);
    const s = 1 / (ax * ax);
    let R: number;
    let S: number;
    if (ix < 0x4006db6d) {
      // |x| < 1/0.35
      const R1 = ra0 + s * ra1;
      const s2 = s * s;
      const S1 = 1 + s * sa1;
      const s4 = s2 * s2;
      const R2 = ra2 + s * ra3;
      const s6 = s4 * s2;
      const S2 = sa2 + s * sa3;
      const s8 = s4 * s4;
      const R3 = ra4 + s * ra5;
      const S3 = sa4 + s * sa5;
      const R4 = ra6 + s * ra7;
      const S4 = sa6 + s * sa7;
      R = R1 + s2 * R2 + s4 * R3 + s6 * R4;
      S = S1 + s2 * S2 + s4 * S3 + s6 * S4 + s8 * sa8;
    } else {
      if (hx < 0 && ix >= 0x40180000) return 2; // x < -6
      const R1 = rb0 + s * rb1;
      const s2 = s * s;
      const S1 = 1 + s * sb1;
      const s4 = s2 * s2;
      const R2 = rb2 + s * rb3;
      const s6 = s4 * s2;
      const S2 = sb2 + s * sb3;
      const R3 = rb4 + s * rb5;
      const S3 = sb4 + s * sb5;
      const S4 = sb6 + s * sb7;
      R = R1 + s2 * R2 + s4 * R3 + s6 * rb6;
      S = S1 + s2 * S2 + s4 * S3 + s6 * S4;
    }
    const z = clearLowWord(ax);
    const r = Math.exp(-z * z - 0.5625) * Math.exp((z - ax) * (z + ax) + R / S);
    return hx > 0 ? r / ax : 2 - r / ax;
  }
  return hx > 0 ? 0 : 2; // x >= 28: tiny * tiny underflows; x <= -28: 2 - tiny
}

export function N(x: number): number {
  return 0.5 * erfc(-x / Math.SQRT2);
}

export function phi(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/** naive N(d2), the unclamped skew term -F phi(d1) sqrt(T) dsigma/dK, d1 and d2. */
export function digital(F: number, K: number, T: number, s: number, ds: number) {
  const v = s * Math.sqrt(T);
  const d1 = (Math.log(F / K) + 0.5 * v * v) / v;
  const d2 = d1 - v;
  return { naive: N(d2), skewRaw: -F * phi(d1) * Math.sqrt(T) * ds, d1, d2 };
}

// ---- Nelder-Mead, smile.py lines 82 to 115 ----
export function nelderMead(
  f: (x: number[]) => number,
  x0: number[],
  step: number[],
  iters = 600,
  tol = 1e-12,
): [number[], number] {
  const n = x0.length;
  let pts = [x0.slice()];
  for (let i = 0; i < n; i++) {
    const p = x0.slice();
    p[i] += step[i];
    pts.push(p);
  }
  let vals = pts.map(f);
  for (let it = 0; it < iters; it++) {
    const order = [...Array(n + 1).keys()].sort((a, b) => vals[a] - vals[b]);
    pts = order.map((i) => pts[i]);
    vals = order.map((i) => vals[i]);
    if (Math.abs(vals[n] - vals[0]) < tol * (1 + Math.abs(vals[0]))) break;
    const c = [...Array(n).keys()].map((j) => {
      let s = 0;
      for (let i = 0; i < n; i++) s += pts[i][j];
      return s / n;
    });
    const xr = c.map((cj, j) => cj + (cj - pts[n][j]));
    const fr = f(xr);
    if (fr < vals[0]) {
      const xe = c.map((cj, j) => cj + 2 * (cj - pts[n][j]));
      const fe = f(xe);
      if (fe < fr) [pts[n], vals[n]] = [xe, fe];
      else [pts[n], vals[n]] = [xr, fr];
    } else if (fr < vals[n - 1]) {
      [pts[n], vals[n]] = [xr, fr];
    } else {
      const xc = c.map((cj, j) => cj + 0.5 * (pts[n][j] - cj));
      const fc = f(xc);
      if (fc < vals[n]) {
        [pts[n], vals[n]] = [xc, fc];
      } else {
        for (let i = 1; i <= n; i++) {
          pts[i] = pts[0].map((p0, j) => p0 + 0.5 * (pts[i][j] - p0));
          vals[i] = f(pts[i]);
        }
      }
    }
  }
  let best = 0;
  for (let i = 1; i <= n; i++) if (vals[i] < vals[best]) best = i;
  return [pts[best], vals[best]];
}

// ---- SVI smile ----
export type SviParams = { a: number; b: number; rho: number; m: number; sigma: number };

/** sigma(k) from raw SVI, clamped to [5%, 300%] (G4). */
export function sviSmile(p: SviParams, T: number): (k: number) => number {
  return (k) => {
    const w = p.a + p.b * (p.rho * (k - p.m) + Math.sqrt((k - p.m) ** 2 + p.sigma * p.sigma));
    return Math.min(Math.max(Math.sqrt(Math.max(w, 1e-12) / T), MIN_SIGMA), MAX_SIGMA);
  };
}

export function dsigDk(iv: (k: number) => number, k: number, h = 2e-5): number {
  return (iv(k + h) - iv(k - h)) / (2 * h);
}

export type Point = { k: number; iv: number; wt: number; quote?: string };
export type Fit = { params: SviParams; n: number; rmseVolPts: number; trimmed: number };

function fitSvi(pts: Point[], T: number): { params: SviParams; n: number; rmseVolPts: number } {
  pts = pts.slice().sort((a, b) => a.k - b.k);
  const wsum = pts.reduce((s, p) => s + p.wt, 0);
  const err = (iv: (k: number) => number) => {
    let r = 0;
    for (const p of pts) r += p.wt * (iv(p.k) - p.iv) ** 2;
    return r / wsum;
  };
  const unpack = (x: number[]): SviParams => ({
    a: x[0],
    b: Math.exp(x[1]),
    rho: Math.tanh(x[2]),
    m: x[3],
    sigma: Math.exp(x[4]),
  });
  const obj = (x: number[]) => {
    const p = unpack(x);
    if (p.sigma < 1e-4 || p.b > 50) return 1e3;
    let pen = 0;
    const floor = p.a + p.b * p.sigma * Math.sqrt(1 - p.rho * p.rho);
    if (floor < 0) pen += 1 + 1e3 * Math.abs(floor); // w >= 0 everywhere
    if (p.b * (1 + Math.abs(p.rho)) > 2) pen += 1e2 * (p.b * (1 + Math.abs(p.rho)) - 2); // Lee moment bound
    return err(sviSmile(p, T)) + pen;
  };
  let atm = pts[0];
  for (const p of pts) if (Math.abs(p.k) < Math.abs(atm.k)) atm = p;
  const wAtm = atm.iv ** 2 * T;
  let best: [number[], number] | null = null;
  for (const rho0 of [-0.5, -0.1, 0.3]) {
    for (const s0 of [0.005, 0.02, 0.05, 0.2]) {
      for (const m0 of [0.0, -0.05]) {
        const b0 = Math.max(wAtm / (2 * s0 + 1e-9), 0.02);
        const start = [wAtm * 0.7, Math.log(Math.min(b0, 1.5)), Math.atanh(rho0), m0, Math.log(s0)];
        let [x, v] = nelderMead(obj, start, [wAtm * 0.3, 0.7, 0.5, 0.05, 0.7]);
        [x, v] = nelderMead(obj, x, [wAtm * 0.05, 0.2, 0.2, 0.02, 0.2]);
        if (best === null || v < best[1]) best = [x, v];
      }
    }
  }
  const params = unpack(best![0]);
  return { params, n: pts.length, rmseVolPts: 100 * Math.sqrt(err(sviSmile(params, T))) };
}

/** SVI fit with one round of outlier trimming (smile.py lines 155 to 221); null when fewer than 6 points. */
export function fitSmile(points: Point[], T: number): Fit | null {
  if (points.length < MIN_POINTS_SVI) return null;
  const first = fitSvi(points, T);
  const iv = sviSmile(first.params, T);
  const res = points.map((p, i): [number, number] => [Math.abs(iv(p.k) - p.iv), i]);
  res.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const med = res.map((r) => r[0]).sort((a, b) => a - b)[Math.floor(res.length / 2)];
  const thr = Math.max(0.01, 3 * med);
  const drop = new Set(
    res
      .slice(0, Math.max(1, Math.floor(0.15 * points.length)))
      .filter(([r]) => r > thr)
      .map(([, i]) => i),
  );
  if (drop.size === 0) return { ...first, trimmed: 0 };
  const second = fitSvi(
    points.filter((_, i) => !drop.has(i)),
    T,
  );
  const iv2 = sviSmile(second.params, T);
  const wsum = points.reduce((s, p) => s + p.wt, 0);
  // the error against ALL points, so a trimmed outlier still shows up in the rmse
  const rmse = 100 * Math.sqrt(points.reduce((s, p) => s + p.wt * (iv2(p.k) - p.iv) ** 2, 0) / wsum);
  return { params: second.params, n: first.n, rmseVolPts: rmse, trimmed: drop.size };
}

/** Pool-adjacent-violators, least-squares isotonic fit, nonincreasing. */
export function pavaNonincreasing(y: number[]): number[] {
  const blocks: [number, number][] = [];
  for (const v of y) {
    blocks.push([v, 1]);
    while (blocks.length > 1 && blocks[blocks.length - 2][0] / blocks[blocks.length - 2][1] < blocks[blocks.length - 1][0] / blocks[blocks.length - 1][1]) {
      const [s, c] = blocks.pop()!;
      blocks[blocks.length - 1][0] += s;
      blocks[blocks.length - 1][1] += c;
    }
  }
  return blocks.flatMap(([s, c]) => Array(c).fill(s / c));
}

export type Row = {
  j: number;
  K: number;
  k: number;
  sigma: number;
  dsigDK: number;
  naive: number;
  skewRaw: number;
  skew: number;
  pRaw: number;
  p: number;
  w: number;
  lag: number;
};

/**
 * The 64-strike ladder of SPEC 6.4 step 8: skew clamp G1, clip G2, PAVA G3, band over the literal factors
 * (1 - 0.05, 1, 1 + 0.05) with dsigma scaled, lag at 5 bp (the caller applies lag * delta / 5e-4).
 */
export function ladderFor(iv: (k: number) => number, F: number, T: number, base: number, step: number): Row[] {
  const clamp = (x: number) => Math.max(-SKEW_CLAMP, Math.min(SKEW_CLAMP, x));
  const rows = [...Array(NSTRIKE).keys()].map((j) => {
    const K = base + j * step;
    const k = Math.log(K / F);
    const sigma = iv(k);
    const dsigDK = dsigDk(iv, k) / K;
    const d = digital(F, K, T, sigma, dsigDK);
    const skew = clamp(d.skewRaw);
    return { j, K, k, sigma, dsigDK, naive: d.naive, skewRaw: d.skewRaw, skew, pRaw: d.naive + skew, d2: d.d2 };
  });
  const p = pavaNonincreasing(rows.map((r) => Math.min(1, Math.max(0, r.pRaw))));
  return rows.map((r, i) => {
    const vals = [1 - U_BAND, 1.0, 1 + U_BAND].map((f) => {
      const d = digital(F, r.K, T, r.sigma * f, r.dsigDK * f);
      return Math.min(1, Math.max(0, d.naive + clamp(d.skewRaw)));
    });
    const { d2, ...row } = r;
    return {
      ...row,
      p: p[i],
      w: 0.5 * (Math.max(...vals) - Math.min(...vals)),
      lag: (phi(d2) * LAG_BP) / (r.sigma * Math.sqrt(T)),
    };
  });
}

/** The four G6 rules plus the SVI-only rule; an empty list means the curve may be posted. */
export function refuseReasons(points: Point[], fit: Fit | null, rows: Row[]): string[] {
  const reasons: string[] = [];
  const two = points.filter((p) => p.quote === "two-sided").length;
  if (two < MIN_TWO_SIDED) reasons.push(`two-sided quotes ${two} < ${MIN_TWO_SIDED}`);
  if (fit !== null && fit.rmseVolPts > MAX_RMSE_VP) {
    reasons.push(`weighted rmse ${fit.rmseVolPts.toFixed(2)}vp > ${MAX_RMSE_VP}`);
  }
  const ks = points.map((p) => p.k);
  const lo = Math.min(...ks);
  const hi = Math.max(...ks);
  if (rows.some((r) => r.p >= LIST_LO && r.p <= LIST_HI && (r.k < lo || r.k > hi))) {
    reasons.push("listed strike outside quoted range");
  }
  if (fit === null) reasons.push("fallback model (fewer than 6 points)");
  return reasons;
}
