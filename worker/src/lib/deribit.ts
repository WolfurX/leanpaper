// Deribit client (SPEC 6.4 step 1 to 4): a port of spike/smile/smile.py lines 49 to 72 and 287 to 342, plus the 1W
// chart. Keyless; the book is cached 15 s in isolate memory (SPEC 6.2).
import { N } from "./smile.ts";
import type { Point } from "./smile.ts";

const DIRECT = "https://www.deribit.com";
let origin = DIRECT;
let originKey: string | undefined;

/**
 * Deribit's edge refuses every read that leaves from a Worker (a block page, from 2026-12-05 on), so a deployment may
 * name a relay that forwards the public API unchanged (secrets DERIBIT_ORIGIN and DERIBIT_ORIGIN_KEY). With none named
 * the reads go to Deribit directly.
 */
export function useDeribitOrigin(o?: string, key?: string): void {
  origin = o !== undefined && o !== "" ? o.replace(/\/+$/, "") : DIRECT;
  originKey = key !== undefined && key !== "" ? key : undefined;
}
const api = () => `${origin}/api/v2/public`;
const SNAPSHOT_TTL_MS = 15_000;

type Book = {
  instrument_name: string;
  underlying_price: number;
  mark_iv?: number;
  bid_price?: number | null;
  ask_price?: number | null;
};
type Instrument = {
  instrument_name: string;
  expiration_timestamp: number;
  strike: number;
  option_type: string;
  is_active?: boolean;
};
export type Snapshot = { fetchedAt: number; index: number; book: Book[]; inst: Instrument[] };
export type Rows = [Book, Instrument][];
export type Group = { ts: number; days: number; rows: Rows };

// A Worker's fetch sends no User-Agent of its own. A refusal carries what Deribit's edge said into the log line,
// since `Deribit 403` alone (every read from 2026-12-05 on) does not say who refused or why.
const HEADERS = { "User-Agent": "leanpaper-api (+https://leanpaper.pages.dev)", Accept: "application/json" };

async function json(url: string): Promise<any> {
  // A feed that never answers fails the read after 6 s instead of holding the request.
  const r = await fetch(url, { headers: originKey === undefined ? HEADERS : { ...HEADERS, "x-relay-key": originKey }, signal: AbortSignal.timeout(6_000) });
  if (!r.ok) {
    const body = (await r.text().catch(() => "")).replace(/\s+/g, " ").trim();
    // An edge block page opens with markup boilerplate; its title and error code are what say who refused.
    const title = /<title>([^<]*)/i.exec(body)?.[1]?.trim();
    const code = /cf-error-code[^>]*>\s*(\d+)/i.exec(body)?.[1] ?? /Error code:?\s*(\d{3,4})/i.exec(body)?.[1];
    const said = title === undefined ? body.slice(0, 160) : [title, code && `code ${code}`].filter(Boolean).join(", ");
    throw new Error([`Deribit ${r.status}`, r.headers.get("cf-mitigated"), said].filter(Boolean).join(" "));
  }
  return (await r.json<{ result: unknown }>()).result;
}

let cached: Snapshot | null = null;

export async function snapshot(nowMs = Date.now()): Promise<Snapshot> {
  if (cached !== null && nowMs - cached.fetchedAt < SNAPSHOT_TTL_MS) return cached;
  const [book, inst, idx] = await Promise.all([
    json(`${api()}/get_book_summary_by_currency?currency=BTC&kind=option`),
    json(`${api()}/get_instruments?currency=BTC&kind=option`),
    json(`${api()}/get_index_price?index_name=btc_usd`),
  ]);
  cached = { fetchedAt: nowMs, index: idx.index_price, book, inst };
  return cached;
}

/** Expiries (08:00 UTC) with 0 < days <= 8 and their active rows, sorted by time. */
export function groups(snap: Snapshot, maxDays = 8): Group[] {
  const by = new Map(snap.inst.map((i) => [i.instrument_name, i]));
  const out = new Map<number, Rows>();
  for (const b of snap.book) {
    const i = by.get(b.instrument_name);
    if (!i || i.is_active === false) continue;
    const ts = i.expiration_timestamp / 1000;
    const days = (ts - snap.fetchedAt / 1000) / 86400;
    if (days <= 0 || days > maxDays) continue;
    out.set(ts, [...(out.get(ts) ?? []), [b, i]]);
  }
  return [...out.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([ts, rows]) => ({ ts, days: (ts - snap.fetchedAt / 1000) / 86400, rows }));
}

export function b76(F: number, K: number, T: number, s: number, call: boolean): number {
  if (T <= 0 || s <= 0) return call ? Math.max(F - K, 0) : Math.max(K - F, 0);
  const v = s * Math.sqrt(T);
  const d1 = (Math.log(F / K) + 0.5 * v * v) / v;
  const d2 = d1 - v;
  return call ? F * N(d1) - K * N(d2) : K * N(-d2) - F * N(-d1);
}

/** Bisection on Black-76 (r = 0); null when the price is outside the no-arbitrage bounds. */
function ivFromPrice(price: number, F: number, K: number, T: number, call: boolean): number | null {
  const intr = call ? Math.max(F - K, 0) : Math.max(K - F, 0);
  if (price <= intr + 1e-9 || price >= (call ? F : K)) return null;
  let lo = 1e-4;
  let hi = 8.0;
  for (let n = 0; n < 80; n++) {
    const mid = 0.5 * (lo + hi);
    if (b76(F, K, T, mid, call) < price) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

/** One point per strike from the OTM leg, weight 1 / err^2 with err the half bid-ask IV width (5 vp if a side is empty). */
export function smilePoints(rows: Rows, T: number): { F: number; points: Point[] } {
  const F = rows.map(([b]) => b.underlying_price).sort((a, b) => a - b)[Math.floor(rows.length / 2)];
  const per = new Map<number, Point & { K: number }>();
  for (const [b, i] of rows) {
    const K = i.strike;
    const call = i.option_type === "call";
    if (K >= F !== call) continue;
    if (!b.mark_iv) continue;
    const und = b.underlying_price;
    const bid = b.bid_price || 0;
    const ask = b.ask_price || 0;
    const ivb = bid > 0 ? ivFromPrice(bid * und, F, K, T, call) : null;
    const iva = ask > 0 ? ivFromPrice(ask * und, F, K, T, call) : null;
    let err: number;
    let quote: string;
    if (ivb !== null && iva !== null && iva > ivb) {
      err = Math.max(0.005, 0.5 * (iva - ivb));
      quote = "two-sided";
    } else {
      err = 0.05;
      quote = ivb !== null || iva !== null ? "one-sided" : "no-quote";
    }
    per.set(K, { K, k: Math.log(K / F), iv: b.mark_iv / 100, wt: 1 / err ** 2, quote });
  }
  return { F, points: [...per.values()].sort((a, b) => a.K - b.K) };
}

export type History = { ticks: number[]; close: number[]; source: string };

/** 1W hourly closes of BTC-PERPETUAL (SPEC 6.1 /api/history). */
export async function history1W(nowMs = Date.now()): Promise<History> {
  const r = await json(
    `${api()}/get_tradingview_chart_data?instrument_name=BTC-PERPETUAL&resolution=60&start_timestamp=${nowMs - 7 * 86_400_000}&end_timestamp=${nowMs}`,
  );
  return { ticks: r.ticks, close: r.close, source: "Deribit BTC-PERPETUAL" };
}
