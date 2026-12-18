// The data boundary: every number on screen comes through here from the Worker's /api/* (never an RPC). In dev a
// `data` query param swaps in a fixture from app/fixtures at this one place (SPEC 7.11 worst case).
import { useEffect, useRef, useState } from "react";
import { getJson } from "./http.ts";

const API = import.meta.env.DEV ? "" : "https://leanpaper-api.leanpaper.workers.dev";

// ---- response shapes (bigints travel as decimal strings and are converted at use) ----
export type Side = "Above" | "Below";
export type Spot = { price: string; conf: string; expo: number; publish_time: string; age_s: number; source: string; slot: number };
export type Params = { cutoff_s: string; curve_max_age_s: string; min_stake: string; spot_max_age_s: string | null; settle_window_s: string };
export type ExpiryRow = {
  ts: string;
  key: string;
  status: string;
  mid: string[];
  w: string[];
  s_ref: string;
  curve_ts: string;
  curve_age_s: string | null;
  odds_paused: boolean;
  base: string;
  step: string;
  listed: Record<Side, number[]>;
  p_mid: (string | null)[];
  f_win_ppm: string;
  c_loss_ppm: string;
  exposure: string;
  /** The house's payout book: gross micro-USDC owed if the print lands in interval i (65), and the stakes taken in;
   *  absent from a Worker deployed before them. */
  liab?: string[];
  premiums?: string;
  utilisation_ppm: string;
};
export type Market = {
  spot: Spot;
  pool: { e: string; r: string; free: string; e_ref: string; l_star: string };
  caps: { cap1: string; cap2: string; cap3: string; cap4: string };
  params: Params;
  lazy_post: unknown;
  expiries: ExpiryRow[];
};
export type Quote = {
  listed: boolean;
  reason: string | null;
  p_mid?: string;
  w?: string;
  q?: string;
  y?: string;
  fee_win?: string;
  net?: string;
  b?: string;
  band_edge?: string;
  carve_if_lost?: string;
  mint_if_lost?: string;
  max_stake?: string;
  min_payout?: string;
  curve_age_s: string | null;
  spot: Spot;
};
export type Refusal = { refusal: string; detail?: unknown; error?: string | null; logs?: string[] };
export type BuildOk = { message: string; q: string | null; Y: string | null; net: string | null; position: string | null; cu: string; turnstileToken: string | null };
export type SendOk = { signature: string; charge: string; confirmed: boolean; err?: unknown; error?: string | null };
export type Print = { price?: string; conf?: string; publish_time?: string; recorded_sig?: string; settled_sig?: string; i_star?: number };
export type Row = {
  position: string;
  seq: string;
  expiry_ts: string;
  side: Side;
  strike_idx: string;
  strike: string;
  stake: string;
  payout: string;
  q_ppm: string;
  p_side_ppm: string;
  spot_open: string;
  f_win_ppm: string;
  net: string;
  opened_ts: string;
  state: "open" | "settling" | "won" | "lost" | "refunded";
  p_mid?: string | null;
  print?: Print | null;
  settle_price?: string;
  settle_publish_time?: string;
  amount?: string;
  mint?: string;
  open_tx?: string | null;
  /** The position's owner, when the Worker's row carries it. */
  owner?: string;
};
export type ClaimRecord = {
  owner: string;
  position: string;
  expiry_ts: string | null;
  seq: string;
  side: string | null;
  strike: string | null;
  stake: string;
  payout: string;
  outcome: string;
  amount: string;
  mint: string;
  sig: string;
  slot: number;
  /** When the position opened and the price it opened on, when the Worker's record carries them. */
  opened_ts?: string;
  spot_open?: string;
};
/** `faucet_amount`: what one take gives, read from the chain. `faucet_next_ts`: when the faucet gives to this owner again (0 or absent: now). */
export type Token = { lean: string; staked: string; pending: string; usdc: string; faucet_amount?: string; faucet_next_ts?: string };
export type PositionsResponse = { owner: string; open: Row[]; ended: ClaimRecord[]; token: Token };
export type PositionResponse = { position: Row } | { ended: ClaimRecord; print: Print | null };
export type Balance = { key: string; lamports: string; low: string | null; below_settlement_reserve?: boolean; refill: string };
export type House = {
  balances: { fee_payer: Balance; crank: Balance; vol_authority: Balance };
  vol_authority: { create_expiry_rent_in_flight: string; posts_today: Record<string, number> };
  send_budget_today: { sends_left: string; lamports_left: string };
  pool: { e: string; r: string; e_ref: string; unclaimed: string; staker_pool: string; dev_accrued: string };
  settlements: { ts: number; status: string; price?: string; publish_time?: string; i_star?: number | string; tx: string | null }[];
  edge_30d: { model: string; realised: string };
  program: { id: string; upgrade_authority: string | null; vault: { key: string; amount: string }; keys: Record<string, string> };
  token: { supply: string; staked: string; cap: string; h: string; l_star: string };
};
/** One receipt on the spike: an open or settled position from its account, or an ended one from its claim record. */
export type TapeRow = {
  position: string;
  owner: string;
  side: Side | null;
  strike: string | null;
  expiry_ts: string | null;
  stake: string;
  net: string;
  mint: string | null;
  state: "open" | "settling" | "won" | "lost" | "refunded";
  ended: boolean;
  at: string;
};
export type Tape = { source: string; read_at: number; age_s: number; rows: TapeRow[] };
export type History = { ticks: number[]; close: number[]; source: string };
export type BuildBody = { kind: string; owner: string; feePayer: "house" | "self"; args?: Record<string, string | number>; turnstileToken?: string };

// ---- the fixture hook (dev only) ----
export type Fixture = {
  base?: "live";
  loading?: boolean;
  /** Dates whose curve is asked for (`/api/market?expiry=`) and never answers: the date tray's pricing leaves. */
  hang?: string[];
  wallet?: { owner: string | null };
  spot?: Spot;
  market?: Market;
  quote?: Quote;
  quotes?: Record<string, Quote>;
  /** Quotes for named lines, keyed `expiry:side:j`: the landing's line, and the Bet screen when it opens on that line. */
  lines?: Record<string, Quote>;
  positions?: PositionsResponse;
  house?: House;
  history?: History;
  tape?: Tape;
  position?: Record<string, PositionResponse>;
  stake?: string;
  j?: number;
  /** The Bet screen prints this position of the fixture on arrival; with a frame the printer is held on it: an advance of the feed or the torn rest. */
  print?: { position: string; frame?: number | "rest" };
};

const name = import.meta.env.DEV ? new URLSearchParams(location.search).get("data") : null;
const files: Record<string, () => Promise<unknown>> = import.meta.env.DEV ? import.meta.glob("../../fixtures/*.json", { import: "default" }) : {};

/** Objects merge key by key; arrays and scalars replace. */
function merge(a: unknown, b: unknown): unknown {
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) || Array.isArray(b)) return b;
  const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
  for (const [k, v] of Object.entries(b as Record<string, unknown>)) out[k] = k in out ? merge(out[k], v) : v;
  return out;
}

async function load(): Promise<Fixture | null> {
  const file = name === null ? undefined : files[`../../fixtures/${name}.json`];
  if (file === undefined) return null;
  const f = (await file()) as Fixture;
  if (f.base !== "live") return f;
  return merge(await files["../../fixtures/live.json"](), f) as Fixture;
}

let fx: Fixture | null = null;
export const fixture: Promise<Fixture | null> = load().then((f) => (fx = f));
/** The loaded fixture, once `fixture` has settled (main.tsx awaits it before the first render). */
export const fixtureNow = (): Fixture | null => fx;

const never = <T,>(): Promise<T> => new Promise<T>(() => {});
const refused = <T,>(): Promise<T> => Promise.reject({ refusal: "Fixture" });

/** With a fixture: the slice it holds (what it lacks is refused as the Worker refuses what does not exist), a promise that never settles while loading. */
function from<T>(pick: (f: Fixture) => T | undefined, real: () => Promise<T>): Promise<T> {
  if (fx === null) return real();
  if (fx.loading) return never();
  const v = pick(fx);
  return v === undefined ? Promise.reject({ error: "not in the fixture", status: 404 }) : Promise.resolve(v);
}

// ---- requests ----
/** A refused read throws its HTTP status beside the body's `error` (lib/http.ts). */
const get = <T,>(path: string): Promise<T> => getJson<T>(API + path);

/** POST bodies come back whole, refusals included: the caller reads `refusal` and `error`. */
async function post<T>(path: string, body: unknown): Promise<T | Refusal> {
  const r = await fetch(API + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return (await r.json()) as T | Refusal;
}

export const spot = () => from((f) => f.spot, () => get<Spot>("/api/spot"));
export const market = (expiry?: string) =>
  expiry !== undefined && fx?.hang?.includes(expiry) === true
    ? never<Market>()
    : from((f) => f.market, () => get<Market>(expiry === undefined ? "/api/market" : `/api/market?expiry=${expiry}`));
type QuoteArgs = { expiry: string; side: Side; j: number; stake: string; tolPpm: number };
const quoteUrl = (a: QuoteArgs) => `/api/quote?expiry=${a.expiry}&side=${a.side}&j=${a.j}&stake=${a.stake}&tol_ppm=${a.tolPpm}`;
/** A fixture may hold a quote per named line, else per date, else one for every line. */
export const quote = (a: QuoteArgs) =>
  from((f) => f.lines?.[`${a.expiry}:${a.side}:${a.j}`] ?? f.quotes?.[a.expiry] ?? f.quote, () => get<Quote>(quoteUrl(a)));
/** The landing's quote for its line: the same request the Bet screen makes. */
export const lineQuote = quote;
export const positions = (owner: string) => from((f) => f.positions, () => get<PositionsResponse>(`/api/positions/${owner}`));
export const position = (id: string) => from((f) => f.position?.[id], () => get<PositionResponse>(`/api/position/${encodeURIComponent(id)}`));
export const house = () => from((f) => f.house, () => get<House>("/api/house"));
export const tape = () => from((f) => f.tape, () => get<Tape>("/api/tape"));
export const history = () => from((f) => f.history, () => get<History>("/api/history"));
export const build = (body: BuildBody) => (fx === null ? post<BuildOk>("/api/build", body) : refused<BuildOk | Refusal>());
export const send = (tx: string, turnstileToken?: string) =>
  fx === null ? post<SendOk>("/api/send", { tx, turnstileToken }) : refused<SendOk | Refusal>();
export const crank = () => (fx === null ? post<unknown>("/api/crank", {}) : refused<unknown>());

// ---- hooks ----
export type Polled<T> = { key: string | null; data: T | null; error: unknown; fetchedAt: number };

/**
 * Runs fn now and every ms while key is not null; a new key starts over. data keeps the last success (with the key it
 * was fetched for) and fetchedAt its time, so a source's own age is shown as age_s + (now - fetchedAt).
 */
export function usePoll<T>(key: string | null, fn: () => Promise<T>, ms: number): Polled<T> {
  const [state, setState] = useState<Polled<T>>({ key: null, data: null, error: null, fetchedAt: 0 });
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (key === null) return;
    let live = true;
    const run = () =>
      ref.current().then(
        (data) => live && setState({ key, data, error: null, fetchedAt: Date.now() }),
        (error) => live && setState((s) => ({ ...s, error })),
      );
    run();
    const id = setInterval(run, ms);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [key, ms]);
  return state;
}

/** The wall clock, ticking every ms, for the ages on screen. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}
