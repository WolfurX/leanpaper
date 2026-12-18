// GET /api/market, /api/spot, /api/quote, /api/history, plus the keeper (fit and lazy post) that /api/build and the
// scheduled handler reuse (SPEC 6.1, 3.2, 3.5).
import { Hono } from "hono";
import type { Context } from "hono";
import type { Connection, PublicKey } from "@solana/web3.js";
import { groups, history1W, smilePoints, snapshot } from "../lib/deribit.ts";
import { inTurn } from "../lib/turn.ts";
import type { Snapshot } from "../lib/deribit.ts";
import { addTicket, admit, caps, exposure } from "../lib/caps.ts";
import type { Caps } from "../lib/caps.ts";
import { ladderFor, fitSmile, refuseReasons, sviSmile } from "../lib/smile.ts";
import { u64 } from "../lib/input.ts";
import { day } from "../lib/limits.ts";
import { putPost, reply } from "../lib/log.ts";
import {
  PPM,
  delta,
  keeperW,
  midPpm,
  minPayoutFloor,
  postCurveCheck,
  price,
  quote,
} from "../lib/pricing.ts";
import type { Side } from "../lib/pricing.ts";
import {
  decodeConfig,
  decodeExpiry,
  decodeMarket,
  decodePool,
  keypair,
  legacyTx,
  listAccounts,
  pda,
  postCurve,
  programFor,
  pushAccountOf,
  rpc,
  sendAndConfirm,
  STATUS_OPEN,
} from "../lib/program.ts";
import type { Config, Env, Expiry, Market, Pool } from "../lib/program.ts";
import { parsePriceUpdate, readSpot, spotRefusal } from "../lib/pyth.ts";
import type { Spot } from "../lib/pyth.ts";
import { mintI } from "../lib/supply.ts";

export const LAZY_THRESHOLD_S = 45;
const SNAPSHOT_MAX_AGE_MS = 60_000;
export const NSTRIKE = 64;

export type App = { Bindings: Env };
export const market = new Hono<App>();

// ---- shared reads ----
export type Core = { config: Config; pool: Pool; market: Market; spot: Spot; slot: number; extra: (Buffer | null)[] };

/** Config, Pool, Market and the push account at one slot, plus any extra accounts in the same call. */
export async function loadCore(conn: Connection, extra: PublicKey[] = []): Promise<Core> {
  const program = programFor(conn);
  const keys = [pda.config(), pda.pool(), pda.market(), pushAccountOf(), ...extra];
  const { context, value } = await conn.getMultipleAccountsInfoAndContext(keys);
  const [c, p, m, s] = value;
  if (!c || !p || !m || !s) throw new Error("program accounts missing");
  return {
    config: decodeConfig(program, c.data),
    pool: decodePool(program, p.data),
    market: decodeMarket(program, m.data),
    spot: parsePriceUpdate(s.data, context.slot),
    slot: context.slot,
    extra: value.slice(4).map((v) => (v ? v.data : null)),
  };
}

const nowSec = () => Math.floor(Date.now() / 1000);

// ---- the fit ----
export type FitResult = {
  mid: bigint[];
  w: bigint[];
  sRef: bigint;
  postable: boolean;
  reasons: string[];
  record: Record<string, unknown>;
};

/** The SPEC 3.2 fold over the ladder of the expiry's own base and step, and the refuse rules of SPEC 3.5. */
export function fitExpiry(expiry: Expiry, config: Config, mkt: Market, spot: Spot, snap: Snapshot, nowMs = Date.now()): FitResult {
  const ts = Number(expiry.ts);
  const g = groups(snap).find((x) => x.ts === ts);
  const empty = { mid: [], w: [], sRef: 0n };
  if (g === undefined) {
    const reasons = ["expiry not listed on Deribit"];
    return { ...empty, postable: false, reasons, record: { post_ok: false, refuse_reason: reasons } };
  }
  const T = (ts - snap.fetchedAt / 1000) / (365 * 86400);
  const { F, points } = smilePoints(g.rows, T);
  const fit = fitSmile(points, T);
  const nTwo = points.filter((p) => p.quote === "two-sided").length;
  if (fit === null) {
    const reasons = refuseReasons(points, fit, []);
    return { ...empty, postable: false, reasons, record: { F, T_years: T, n_two_sided: nTwo, post_ok: false, refuse_reason: reasons } };
  }
  const iv = sviSmile(fit.params, T);
  const rows = ladderFor(iv, F, T, Number(expiry.base) / 1e8, Number(expiry.step) / 1e8);
  const S = Number(spot.price) / 1e8;
  const sigmaAtm = iv(Math.log(S / F));
  const d = delta(Number(spot.conf) / Number(spot.price), sigmaAtm, Number(mkt.spotSource.pushAccount?.maxAgeS ?? 0n));
  const wMax = Number(config.params.wMaxPpm);
  const midA = rows.map((r) => midPpm(r.p));
  const wA = rows.map((r, j) => keeperW(r.w, (r.lag * d) / 5e-4, midA[j], wMax));
  const sRef = BigInt(Math.round(snap.index * 1e8));
  const reasons = refuseReasons(points, fit, rows);
  if (nowMs - snap.fetchedAt > SNAPSHOT_MAX_AGE_MS) reasons.push("Deribit snapshot older than 60 s");
  const spotWhy = spotRefusal(spot, mkt, BigInt(Math.floor(nowMs / 1000)));
  if (spotWhy !== null) reasons.push(`push spot: ${spotWhy}`);
  const diff = sRef > spot.price ? sRef - spot.price : spot.price - sRef;
  if (diff * PPM > spot.price * 5_000n) reasons.push("Deribit index more than 0.5% from the push spot");
  const record = {
    F,
    T_years: T,
    params: fit.params,
    rmse_vp: fit.rmseVolPts,
    n_two_sided: nTwo,
    post_ok: reasons.length === 0,
    refuse_reason: reasons,
    delta_bp: d * 1e4,
    ladder: rows.map((r, j) => ({
      K: r.K,
      sigma: r.sigma,
      dsig_dK: r.dsigDK,
      naive: r.naive,
      p: r.p,
      w: wA[j],
      q_above: midA[j] + wA[j],
      q_below: 1_000_000 - midA[j] + wA[j],
    })),
  };
  return { mid: midA.map(BigInt), w: wA.map(BigInt), sRef, postable: reasons.length === 0, reasons, record };
}

// ---- the lazy post ----
export type PostOutcome = { posted: string } | { skipped: string };
// A fit, a post and its confirmation usually take a few seconds. An attempt still marked after this long went with its
// request (lib/turn.ts), or is a live post waiting on its confirmation: then a second attempt runs beside it, skipped by
// the re-read at processed below once the first has landed, and otherwise a second post at one fee, the cost 6.1 already
// accepts across isolates.
const POST_MS = 8_000;

/**
 * Fit and post when the curve is older than 45 s. Two callers in one isolate take turns: the second finds the curve
 * the first posted and skips.
 */
export function lazyPost(env: Env, conn: Connection, expiryKey: PublicKey): Promise<PostOutcome> {
  return inTurn(`post:${expiryKey.toBase58()}`, POST_MS, () => lazyPostOnce(env, conn, expiryKey));
}

async function lazyPostOnce(env: Env, conn: Connection, expiryKey: PublicKey): Promise<PostOutcome> {
  if (env.LAZY_POST_PAUSED === "1") return { skipped: "LAZY_POST_PAUSED" };
  const program = programFor(conn);
  const info = await conn.getAccountInfo(expiryKey);
  if (info === null) return { skipped: "no such expiry" };
  const expiry = decodeExpiry(program, info.data);
  if (expiry.status !== STATUS_OPEN) return { skipped: "not open" };
  if (expiry.curveTs > 0n && nowSec() - Number(expiry.curveTs) <= LAZY_THRESHOLD_S) return { skipped: "curve fresh" };

  const core = await loadCore(conn);
  // The options feed is a third party's: when Deribit refuses or times out, the post is skipped and the page keeps the
  // curve on chain, which is what /api/market and /api/build already do with a skipped post.
  let fit: FitResult;
  try {
    fit = fitExpiry(expiry, core.config, core.market, core.spot, await snapshot());
  } catch (e) {
    console.warn("lazy post feed", e);
    return { skipped: "options feed unavailable" };
  }
  if (!fit.postable) return { skipped: fit.reasons.join("; ") };

  // Another isolate may have landed a post since the read above: re-read curve_ts at processed.
  const fresh = await conn.getAccountInfo(expiryKey, "processed");
  const now = nowSec();
  const current = fresh === null ? expiry : decodeExpiry(program, fresh.data);
  if (current.curveTs > 0n && now - Number(current.curveTs) < LAZY_THRESHOLD_S) return { skipped: "posted by another isolate" };
  const old: [bigint[], bigint[], bigint] | null =
    current.curveTs === 0n ? null : [current.mid, current.w, BigInt(now) - current.curveTs];
  const check = postCurveCheck(fit.mid, fit.w, core.config.params.wMaxPpm, old, core.config.params.rateLimitPpm);
  if (check !== "ok") return { skipped: check };

  const vol = keypair(env.VOL_AUTHORITY_KEY);
  const ix = await postCurve(program, { volAuthority: vol.publicKey, expiry: expiryKey, mid: fit.mid, w: fit.w, sRef: fit.sRef });
  const tx = await legacyTx(conn, vol.publicKey, [ix]);
  tx.sign([vol]);
  const sim = await conn.simulateTransaction(tx, { sigVerify: false, commitment: "processed" });
  if (sim.value.err !== null) return { skipped: `simulation: ${JSON.stringify(sim.value.err)}` };
  const { sig, status } = await sendAndConfirm(conn, tx, [vol]);
  if (status !== "confirmed") return { skipped: `post ${sig} ${JSON.stringify(status)}` };
  // The curve is on chain at this point; a failed log write (the KV write cap of Workers Free) must not turn the
  // page's /api/market answer into a 500.
  try {
    await putPost(env.LOG, Number(expiry.ts), sig, { curve_ts: now, s_ref: fit.sRef, mid: fit.mid, w: fit.w }, { day: day(Date.now()) });
  } catch (e) {
    console.error("putPost", e);
  }
  return { posted: sig };
}

// ---- pricing over live accounts ----
export type Ctx = { config: Config; pool: Pool; expiry: Expiry; market: Market; spot: Spot; now: bigint };
export type Eval = {
  listed: boolean;
  reason: string | null;
  pMid?: bigint;
  w?: bigint;
  q?: bigint;
  y?: bigint;
  feeWinI?: bigint;
  net?: bigint;
  b?: bigint;
  bandEdge?: bigint;
  carveIfLost?: bigint;
};

const capsOf = (c: Ctx): Caps => {
  const p = c.config.params;
  return caps(c.pool.eRef, p.gammaPpm, p.kappaPpm, p.alphaPpm, p.betaPpm);
};

/** The four caps of SPEC 2.2 on copies of the arrays, as open.rs runs them. */
function capsAdmit(c: Ctx, side: Side, j: number, y: bigint, b: bigint, stake: bigint): "ok" | string {
  const e = c.expiry;
  const liab = e.liab.slice();
  const winBasis = e.winBasis.slice();
  const winStake = e.winStake.slice();
  const bucket = (side === "Above" ? e.bucketAbove : e.bucketBelow).slice();
  const before = bucket[j];
  addTicket(liab, winBasis, winStake, bucket, side, j, y, b, stake);
  const after = exposure(liab, winStake, e.premiums + stake, e.cLossPpm);
  return admit(y, before, e.exposure, after, c.pool.r, capsOf(c));
}

/** listed is the conjunction of every gate open.rs applies before the transfer (SPEC 3.3, 2.2). */
export function evaluate(c: Ctx, side: Side, j: number, stake: bigint): Eval {
  const e = c.expiry;
  const p = c.config.params;
  const tau = e.ts - c.now;
  const priced = tau > 0n
    ? price(
        { mid: e.mid, w: e.w, sRef: e.sRef, baseU: e.base, stepU: e.step },
        { pMinPpm: p.pMinPpm, pMaxPpm: p.pMaxPpm, fWinPpm: e.fWinPpm, cLossPpm: e.cLossPpm },
        c.spot.price,
        tau,
        side,
        j,
        stake,
      )
    : "EntryClosed";
  const out: Eval = { listed: false, reason: null };
  if (typeof priced !== "string") {
    const q = priced.quote;
    Object.assign(out, { pMid: q.pMid, w: q.w, q: q.q, y: q.y, feeWinI: q.feeWinI, net: q.net, b: q.b, bandEdge: q.bandEdge, carveIfLost: q.carveIfLost });
  }
  const spotWhy = spotRefusal(c.spot, c.market, c.now);
  const gates: [boolean, string][] = [
    [c.config.pausedOpen, "Paused"],
    [e.oddsPaused !== 0n, "OddsPaused"],
    [e.status !== STATUS_OPEN, "AlreadySettled"],
    [c.now > e.ts - p.cutoffS, "EntryClosed"],
    [e.curveTs === 0n || c.now - e.curveTs > p.curveMaxAgeS, "CurveStale"],
    [spotWhy !== null, spotWhy ?? ""],
    [typeof priced === "string", typeof priced === "string" ? priced : ""],
    [stake < p.minStake, "StakeTooSmall"],
  ];
  const hit = gates.find(([bad]) => bad);
  if (hit !== undefined) return { ...out, reason: hit[1] };
  if (typeof priced === "string") return { ...out, reason: priced };
  const capsWhy = capsAdmit(c, side, j, priced.quote.y, priced.quote.b, stake);
  if (capsWhy !== "ok") return { ...out, reason: capsWhy };
  return { ...out, listed: true };
}

/** The largest stake the caps admit at this line (spec_numbers.py section 19): binary search over [0, cap1 x 1e6 / q + 1]. */
export function maxStake(c: Ctx, side: Side, j: number, pMid: bigint, w: bigint): bigint {
  const e = c.expiry;
  const pSide = side === "Above" ? pMid : PPM - pMid;
  let lo = 0n;
  let hi = (capsOf(c).cap1 * PPM) / (pSide + w) + 1n;
  while (lo < hi) {
    const mid = (lo + hi + 1n) / 2n;
    const q = quote(pMid, w, side, mid, e.fWinPpm, e.cLossPpm);
    if (typeof q !== "string" && capsAdmit(c, side, j, q.y, q.b, mid) === "ok") lo = mid;
    else hi = mid - 1n;
  }
  return lo;
}

/** Tokens per micro-USDC of basis in Q32 at the current h: r0 while flat, else r0 x (s_p / (s_p + x))^2. */
export function rateNow(pool: Pool, p: Config["params"]): bigint {
  if (pool.h <= p.hFlat) return p.r0 << 32n;
  const x = pool.h - p.hFlat;
  return ((p.r0 << 32n) * p.sP * p.sP) / ((p.sP + x) * (p.sP + x));
}

// ---- cache ----
async function cached(c: Context<App>, ttl: number, produce: () => Promise<Response>): Promise<Response> {
  const cache = typeof caches === "undefined" ? null : caches.default;
  const key = new Request(c.req.url);
  const hit = cache === null ? undefined : await cache.match(key);
  if (hit !== undefined) return hit;
  const res = await produce();
  res.headers.set("cache-control", `max-age=${ttl}`);
  if (cache !== null && res.ok) c.executionCtx.waitUntil(cache.put(key, res.clone()));
  return res;
}

const specSpot = (s: Spot, now: number) => ({
  price: s.price,
  conf: s.conf,
  expo: s.expo,
  publish_time: s.publishTime,
  age_s: now - Number(s.publishTime),
  source: "Pyth push account",
  slot: s.slot,
});

/** An expiry argument: a decimal under 2^63, since the program's seed holds it as an i64. */
const expiryArg = (v: string | undefined): bigint | null => {
  const n = u64(v);
  return n !== null && n < 1n << 63n ? n : null;
};

// ---- routes ----
market.get("/api/spot", async (c) => {
  const spot = await readSpot(rpc(c.env));
  return reply(specSpot(spot, nowSec()));
});

market.get("/api/history", (c) =>
  cached(c, 300, async () => reply(await history1W())),
);

market.get("/api/quote", (c) =>
  cached(c, 2, async () => {
    const q = c.req.query();
    const side = q.side === "Below" ? "Below" : q.side === "Above" ? "Above" : null;
    const j = Number(q.j);
    const stake = u64(q.stake);
    const expiryTs = expiryArg(q.expiry);
    const tol = q.tol_ppm === undefined ? 10_000n : u64(q.tol_ppm);
    if (side === null || !Number.isInteger(j) || j < 0 || j >= NSTRIKE || stake === null || expiryTs === null) {
      return reply({ error: "side, j, stake and expiry are required" }, 400);
    }
    if (tol === null) return reply({ error: "tol_ppm is an unsigned integer" }, 400);
    const conn = rpc(c.env);
    const program = programFor(conn);
    const expiryKey = pda.expiry(pda.market(), expiryTs);
    const core = await loadCore(conn, [expiryKey]);
    if (core.extra[0] === null) return reply({ error: "no such expiry" }, 404);
    const now = BigInt(nowSec());
    const ctx: Ctx = { config: core.config, pool: core.pool, expiry: decodeExpiry(program, core.extra[0]), market: core.market, spot: core.spot, now };
    const ev = evaluate(ctx, side, j, stake);
    return reply({
      listed: ev.listed,
      reason: ev.reason,
      p_mid: ev.pMid,
      w: ev.w,
      q: ev.q,
      y: ev.y,
      fee_win: ev.feeWinI,
      net: ev.net,
      b: ev.b,
      band_edge: ev.bandEdge,
      carve_if_lost: ev.carveIfLost,
      mint_if_lost: ev.b === undefined ? undefined : mintI(rateNow(core.pool, core.config.params), ev.b),
      max_stake: ev.pMid === undefined ? undefined : maxStake(ctx, side, j, ev.pMid, ev.w!),
      min_payout: ev.net === undefined ? undefined : minPayoutFloor(ev.net, tol),
      curve_age_s: ctx.expiry.curveTs === 0n ? null : now - ctx.expiry.curveTs,
      spot: specSpot(core.spot, Number(now)),
    });
  }),
);

market.get("/api/market", (c) =>
  cached(c, 2, async () => {
    const conn = rpc(c.env);
    const program = programFor(conn);
    const want = c.req.query("expiry");
    let lazy: PostOutcome | null = null;
    if (want !== undefined) {
      const ts = expiryArg(want);
      if (ts === null) return reply({ error: "expiry is a unix time in seconds" }, 400);
      lazy = await lazyPost(c.env, conn, pda.expiry(pda.market(), ts));
    }
    // A post that did not land is the cause of a stale chance on screen: keep its reason in the Worker's log.
    if (lazy !== null && "skipped" in lazy && lazy.skipped !== "curve fresh" && lazy.skipped !== "posted by another isolate") console.warn("lazy post", want, lazy.skipped);
    const [core, all] = await Promise.all([loadCore(conn), listAccounts(conn, program, "expiry", decodeExpiry)]);
    const now = BigInt(nowSec());
    const cp = caps(core.pool.eRef, core.config.params.gammaPpm, core.config.params.kappaPpm, core.config.params.alphaPpm, core.config.params.betaPpm);
    const expiries = all
      .filter(({ account: e }) => e.status === STATUS_OPEN)
      .sort((a, b) => Number(a.account.ts - b.account.ts))
      .map(({ pubkey, account: e }) => {
        const ctx: Ctx = { config: core.config, pool: core.pool, expiry: e, market: core.market, spot: core.spot, now };
        const evalsAbove = [...Array(NSTRIKE).keys()].map((j) => evaluate(ctx, "Above", j, core.config.params.minStake));
        const evalsBelow = [...Array(NSTRIKE).keys()].map((j) => evaluate(ctx, "Below", j, core.config.params.minStake));
        const listed = (evals: Eval[]) => [...Array(NSTRIKE).keys()].filter((j) => evals[j].listed);
        return {
          ts: e.ts,
          key: pubkey.toBase58(),
          status: "Open",
          mid: e.mid,
          w: e.w,
          s_ref: e.sRef,
          curve_ts: e.curveTs,
          curve_age_s: e.curveTs === 0n ? null : now - e.curveTs,
          odds_paused: e.oddsPaused !== 0n,
          base: e.base,
          step: e.step,
          listed: { Above: listed(evalsAbove), Below: listed(evalsBelow) },
          p_mid: evalsAbove.map((v) => v.pMid ?? null),
          f_win_ppm: e.fWinPpm,
          c_loss_ppm: e.cLossPpm,
          exposure: e.exposure,
          // the house's payout book: gross micro-USDC owed if the print lands in interval i of the ladder (SPEC 2.1),
          // and the stakes taken in
          liab: e.liab,
          premiums: e.premiums,
          utilisation_ppm: cp.cap3 === 0n ? 0n : (e.exposure * PPM) / cp.cap3,
        };
      });
    return reply({
      spot: specSpot(core.spot, Number(now)),
      pool: { e: core.pool.e, r: core.pool.r, free: core.pool.e - core.pool.r, e_ref: core.pool.eRef, l_star: core.config.params.lStar },
      caps: cp,
      params: {
        cutoff_s: core.config.params.cutoffS,
        curve_max_age_s: core.config.params.curveMaxAgeS,
        min_stake: core.config.params.minStake,
        spot_max_age_s: core.market.spotSource.pushAccount?.maxAgeS ?? null,
        settle_window_s: core.market.settleWindowS,
      },
      lazy_post: lazy,
      expiries,
    });
  }),
);
