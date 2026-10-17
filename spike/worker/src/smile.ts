// Deribit smile fit + digital pricing. Pure JS, no deps.
export interface Row { instrument_name: string; mark_iv: number; underlying_price: number; open_interest: number; }

const MONTHS: Record<string, number> = { JAN:0,FEB:1,MAR:2,APR:3,MAY:4,JUN:5,JUL:6,AUG:7,SEP:8,OCT:9,NOV:10,DEC:11 };

export function parseName(n: string) {
  const [, d, strike, cp] = n.split('-');
  const m = /^(\d{1,2})([A-Z]{3})(\d{2})$/.exec(d);
  if (!m) return null;
  const exp = Date.UTC(2000 + +m[3], MONTHS[m[2]], +m[1], 8, 0, 0);
  return { exp, K: +strike, cp, tag: d };
}

export function ncdf(x: number) { // erf-based, |err| < 1.5e-7
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp(-x * x / 2);
  const p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}
const npdf = (x: number) => 0.3989422804014327 * Math.exp(-x * x / 2);

function solve3(A: number[][], b: number[]) {
  const n = 3; const M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    for (let r = i + 1; r < n; r++) { const f = M[r][i] / M[i][i]; for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c]; }
  }
  const x = [0, 0, 0];
  for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let c = i + 1; c < n; c++) s -= M[i][c] * x[c]; x[i] = s / M[i][i]; }
  return x;
}

export function buildSmile(rows: Row[], now: number, nExp = 5, nStrikes = 64) {
  const byExp = new Map<number, { tag: string; pts: { k: number; iv: number; w: number; K: number }[]; F: number[] }>();
  for (const r of rows) {
    const p = parseName(r.instrument_name); if (!p) continue;
    if (p.exp - now < 3600e3) continue; // skip <1h to expiry
    if (!(r.mark_iv > 0) || !(r.underlying_price > 0)) continue;
    let e = byExp.get(p.exp); if (!e) { e = { tag: p.tag, pts: [], F: [] }; byExp.set(p.exp, e); }
    e.F.push(r.underlying_price);
    // OTM only: calls above forward, puts below
    const F = r.underlying_price;
    if ((p.cp === 'C') !== (p.K >= F)) continue;
    const k = Math.log(p.K / F);
    if (Math.abs(k) > 0.6) continue;
    e.pts.push({ k, iv: r.mark_iv / 100, w: 1 + Math.log1p(r.open_interest || 0), K: p.K });
  }
  const exps = [...byExp.keys()].sort((a, b) => a - b).slice(0, nExp);
  return exps.map((exp) => {
    const e = byExp.get(exp)!; const F = e.F.sort((a, b) => a - b)[Math.floor(e.F.length / 2)];
    const T = (exp - now) / (365.25 * 86400e3);
    // weighted LSQ: iv = a + b k + c k^2
    const A = [[0,0,0],[0,0,0],[0,0,0]], y = [0,0,0];
    for (const p of e.pts) { const v = [1, p.k, p.k * p.k]; for (let i = 0; i < 3; i++) { y[i] += p.w * v[i] * p.iv; for (let j = 0; j < 3; j++) A[i][j] += p.w * v[i] * v[j]; } }
    const [a, b, c] = solve3(A, y);
    let sse = 0; for (const p of e.pts) { const f = a + b * p.k + c * p.k * p.k - p.iv; sse += f * f; }
    const rmse = Math.sqrt(sse / e.pts.length);
    const sig0 = Math.max(a, 0.05); const sd = sig0 * Math.sqrt(T);
    const lo = F * Math.exp(-2.5 * sd), hi = F * Math.exp(2.5 * sd);
    const strikes: number[] = []; const mids: number[] = [];
    for (let i = 0; i < nStrikes; i++) {
      const K = lo + (hi - lo) * i / (nStrikes - 1);
      const k = Math.log(K / F);
      const sig = Math.max(a + b * k + c * k * k, 0.02);
      const dsigdK = (b + 2 * c * k) / K;
      const sq = Math.sqrt(T);
      const d1 = (-k + 0.5 * sig * sig * T) / (sig * sq), d2 = d1 - sig * sq;
      const mid = Math.min(1, Math.max(0, ncdf(d2) - F * npdf(d1) * sq * dsigdK));
      strikes.push(Math.round(K)); mids.push(+mid.toFixed(5));
    }
    return { expiry: new Date(exp).toISOString(), tag: e.tag, T: +T.toFixed(6), F: Math.round(F), nPts: e.pts.length, coef: { a: +a.toFixed(5), b: +b.toFixed(5), c: +c.toFixed(5) }, rmseIv: +rmse.toFixed(5), strikes, mids };
  });
}
