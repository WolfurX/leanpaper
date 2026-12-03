// The house's payout book for one date, from /api/market's integers (SPEC 2.1): `liab[i]` is the gross payout owed if
// the 08:00 UTC print lands in interval i, which holds prices in [K(i-1), K(i)) with K(j) = base + j x step, K(-1) = 0
// and K(64) unbounded. Intervals in a row that pay the same are one band, so the chart has a bar for every distinct
// payout and a tap target wide enough to hit. Nothing here prices anything: it groups what the chain booked.

export type Band = { lo: bigint | null; hi: bigint | null; pays: bigint; from: number; to: number };
export type Book = { bands: Band[]; premiums: bigint; exposure: bigint; worst: bigint; empty: boolean };

export const strikeAt = (base: bigint, step: bigint, j: number): bigint => base + BigInt(j) * step;

export function book(liab: string[], premiums: string, exposure: string, base: string, step: string): Book {
  const b = BigInt(base);
  const s = BigInt(step);
  const l = liab.map(BigInt);
  const bands: Band[] = [];
  let worst = 0n;
  for (let i = 0; i < l.length; i++) {
    if (l[i] > worst) worst = l[i];
    const last = bands[bands.length - 1];
    if (last !== undefined && last.pays === l[i]) {
      last.to = i;
      last.hi = i === l.length - 1 ? null : strikeAt(b, s, i);
    } else {
      bands.push({ lo: i === 0 ? null : strikeAt(b, s, i - 1), hi: i === l.length - 1 ? null : strikeAt(b, s, i), pays: l[i], from: i, to: i });
    }
  }
  const p = BigInt(premiums);
  return { bands, premiums: p, exposure: BigInt(exposure), worst, empty: p === 0n };
}

/** The band a price falls in: lo <= price < hi. */
export function bandOf(bk: Book, price: bigint): number {
  const i = bk.bands.findIndex((x) => (x.lo === null || price >= x.lo) && (x.hi === null || price < x.hi));
  return i < 0 ? 0 : i;
}
