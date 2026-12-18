// The Bet screen (SPEC 7.2 to 7.4): the chart on a monitor standing behind the receipt printer, the sentence on the
// slip in the printer's slot in front of it, over /api/market and /api/quote. The state table of 7.2 in priority order decides what the printer shows:
// its key is the screen's one button, its glass holds the BTC price and the state line, its light the state. The
// confirm flow runs through /api/build and /api/send with one failure line per program error. A confirmed position is
// printed from its own record (/api/position) and then routes to /p/:id, which is handed that record.
import { useEffect, useRef, useState } from "react";
import { fixtureNow, history as getHistory, market as getMarket, position as getPosition, quote as getQuote, useNow, usePoll } from "../lib/api.ts";
import type { ExpiryRow, History, Market, PositionResponse, Quote, Side } from "../lib/api.ts";
import { ago, multiple, old, pct, price, timeLocal, usd, usdFloor, usdWhole } from "../lib/format.ts";
import { Chart } from "../components/chart.tsx";
import { Printer } from "../components/printer.tsx";
import type { Light } from "../components/printer.tsx";
import { Receipt } from "../components/receipt.tsx";
import { Sentence } from "../components/sentence.tsx";
import { AmountSheet, ConfirmSheet, DateSheet, InfoSheet, LADDER, StrikeSheet } from "../components/sheets.tsx";
import type { ConfirmStep, DateRowView, Failure } from "../components/sheets.tsx";
import { useAct, useWalletData } from "../components/wallet.tsx";
import { navigate } from "../main.tsx";

const PPM = 1_000_000n;
const TOLS = [5_000, 10_000, 20_000];
const DAY = 86_400;
// The confirm sheet is off the screen this long after it closes: the print starts once the machine is in view.
const SHEET_MS = 300;
// A confirmed position that cannot be read in this time is not printed: the route to it goes ahead.
const READ_MS = 4_000;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** The record of a position that was just confirmed, tried twice; null when it cannot be read in time. */
const justOpened = (id: string): Promise<PositionResponse | null> =>
  Promise.race([
    getPosition(id).catch(() => wait(600).then(() => getPosition(id))).catch(() => null),
    wait(READ_MS).then(() => null),
  ]);

/** Listed strikes for the side, else every j the market prices: a stale curve lists nothing but still prices. */
function candidates(e: ExpiryRow, side: Side): number[] {
  if (e.listed[side].length > 0) return e.listed[side];
  return e.p_mid.flatMap((p, j) => (p === null ? [] : [j]));
}
const pSideOf = (pMid: string, side: Side) => (side === "Above" ? BigInt(pMid) : PPM - BigInt(pMid));
const strikeOf = (e: ExpiryRow, j: number) => BigInt(e.base) + BigInt(j) * BigInt(e.step);
const dist = (a: bigint, b: bigint) => (a > b ? a - b : b - a);
// The date tray shows up to this many dates, one calendar leaf each.
const LEAVES = 8;
/** A date's quote with a fresh chance: the figures a leaf prints. */
const priced = (q: Quote | null | undefined): boolean =>
  q !== null && q !== undefined && q.p_mid !== undefined && q.net !== undefined && q.reason !== "CurveStale" && q.reason !== "OddsPaused";
/** A quote with no fresh chance that a post of the date's curve may mend (the keeper's pause and opening paused it does not). */
const unpriced = (q: Quote | null): boolean =>
  !priced(q) && (q === null || q.reason === "CurveStale" || (q.p_mid === undefined && q.reason !== "OddsPaused" && q.reason !== "Paused"));
/** How long the date tray waits on one date's curve before it asks for the next. */
const ASK_MS = 20_000;
/** Inside the cutoff before its settlement: closed to new positions. */
const shut = (e: ExpiryRow, p: Market["params"], nowMs = Date.now()) => nowMs / 1000 > Number(e.ts) - Number(p.cutoff_s);
/** A leaf of the date tray: the date's quote, and whether its curve has been asked for in this opening. */
type Leaf = { q: Quote | null; asked: boolean };

function closest(list: number[], score: (j: number) => bigint): number | null {
  let best: number | null = null;
  for (const j of list) if (best === null || score(j) < score(best)) best = j;
  return best;
}
/** The candidate whose chance on this side is nearest 25%. */
const defaultJ = (e: ExpiryRow, side: Side) => closest(candidates(e, side), (j) => dist(pSideOf(e.p_mid[j]!, side), 250_000n));
/** The candidate on this ladder nearest the strike k. */
const jFor = (e: ExpiryRow, side: Side, k: bigint) => closest(candidates(e, side), (j) => dist(strikeOf(e, j), k));

/** The line the landing showed, read once from the address: side, strike in Pyth units and date in unix seconds. */
type Asked = { side: Side; k: bigint; d: string };
const ASKED = ["side", "k", "d"];
function askedLine(): Asked | null {
  const q = new URLSearchParams(location.search);
  const side = q.get("side");
  const k = q.get("k");
  const d = q.get("d");
  if ((side !== "Above" && side !== "Below") || k === null || d === null || !/^\d{1,20}$/.test(k) || !/^\d{1,12}$/.test(d)) return null;
  return { side, k: BigInt(k), d };
}

function savedStake(): bigint {
  try {
    const v = localStorage.getItem("stake");
    if (v !== null && /^\d+$/.test(v) && BigInt(v) > 0n) return BigInt(v);
  } catch {
    // storage blocked: the default stands
  }
  return 10_000_000n;
}

function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v);
  useEffect(() => {
    const id = setTimeout(() => setD(v), ms);
    return () => clearTimeout(id);
  }, [v, ms]);
  return d;
}

/** A state of the table: the glass line, the key, and the amount field flashed (`amount`) or a "Use" key (`use`, the max). */
type View = { line: string | null; label: string; disabled: boolean; dim: boolean; loading?: true; onClick?: () => void; amount?: true; use?: bigint };

export function Bet() {
  const fx = fixtureNow();
  const { owner, data: mine, refresh, openList, openWallet } = useWalletData();
  const act = useAct();
  const now = useNow();
  const [mkt, setMkt] = useState<{ m: Market; at: number } | null>(null);
  const [hist, setHist] = useState<History | null>(null);
  const [dateTs, setDateTs] = useState<string | null>(null);
  const [side, setSide] = useState<Side>("Above");
  const [j, setJ] = useState<number | null>(null);
  const [stake, setStake] = useState<bigint>(() => (fx?.stake !== undefined ? BigInt(fx.stake) : savedStake()));
  const [tol, setTol] = useState(10_000);
  const [nonce, setNonce] = useState(0);
  const [flash, setFlash] = useState(false);
  const [flashAmount, setFlashAmount] = useState(false);
  const [sheet, setSheet] = useState<null | "strike" | "date" | "amount" | "confirm" | "info">(null);
  const [step, setStep] = useState<ConfirmStep>("idle");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [leaves, setLeaves] = useState<Record<string, Leaf>>({});
  const [print, setPrint] = useState<{ id: string; res: PositionResponse } | null>(null);
  const [asked] = useState(askedLine);
  const monitor = useRef<HTMLElement>(null);
  const dateRef = useRef(dateTs);
  dateRef.current = dateTs;
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  // A fixture can run the print of one of its positions, or hold the printer on one frame of it (the shots).
  useEffect(() => {
    const id = fx?.print?.position;
    if (id !== undefined) getPosition(id).then((res) => setPrint({ id, res }), () => {});
  }, []);

  // The first read lists the dates and never fits (it works without Workers Paid). Once the date is known it is asked
  // for at once (/api/market?expiry=, the request that has the keeper fit and post its curve), and every 30 s after.
  // Until that first answer for a date is back the chance is on its way, not paused.
  // A list read that fails while no list is held is kept (the state table says so) and asked again every 5 s until
  // one answers. Only that bare read is retried: a read for a date can have the keeper post a curve, so it keeps to
  // its own times.
  const [answered, setAnswered] = useState<Record<string, true>>({});
  const heard = (ts: string) => setAnswered((a) => (a[ts] ? a : { ...a, [ts]: true }));
  const [listFailed, setListFailed] = useState(false);
  const held = useRef(false);
  held.current = mkt !== null;
  useEffect(() => {
    let live = true;
    let retry = 0;
    const run = (expiry?: string) =>
      getMarket(expiry).then(
        (m) => {
          if (!live) return;
          setMkt({ m, at: Date.now() });
          setListFailed(false);
          if (expiry !== undefined) heard(expiry);
        },
        () => {
          if (!live) return;
          if (expiry !== undefined) return heard(expiry);
          if (held.current) return;
          setListFailed(true);
          clearTimeout(retry);
          retry = window.setTimeout(() => !held.current && run(), 5_000);
        },
      );
    run();
    const id = setInterval(() => run(dateRef.current ?? undefined), 30_000);
    // The week of prices behind the chart is one read; a failed one is asked again every 5 s until it answers.
    let again = 0;
    const week = () =>
      getHistory().then(
        (h) => live && setHist(h),
        () => {
          if (live) again = window.setTimeout(week, 5_000);
        },
      );
    week();
    return () => {
      live = false;
      clearInterval(id);
      clearTimeout(retry);
      clearTimeout(again);
    };
  }, []);
  useEffect(() => {
    if (dateTs === null || answered[dateTs]) return;
    let live = true;
    const ts = dateTs;
    // Only an answer (or a refusal) ends the wait: until then the chance is on its way, whatever its age.
    void getMarket(ts).then(
      (m2) => {
        if (!live) return;
        setMkt({ m: m2, at: Date.now() });
        // the quote is asked again, so the chance it carries is the curve this answer posted
        setNonce((n) => n + 1);
        heard(ts);
      },
      () => live && heard(ts),
    );
    return () => {
      live = false;
    };
  }, [dateTs]);
  useEffect(() => {
    if (fx !== null) return;
    try {
      localStorage.setItem("stake", String(stake));
    } catch {
      // storage blocked: the amount is not remembered
    }
  }, [stake]);

  const m = mkt?.m ?? null;
  const exp = m?.expiries.find((e) => e.ts === dateTs) ?? null;
  const cands = exp === null ? [] : candidates(exp, side);
  const K = exp !== null && j !== null ? strikeOf(exp, j) : null;

  // The line the landing showed, when the address carries one: that side and date, and the listed strike of that side
  // nearest the one shown (the same one unless it has left the list). Otherwise, or when that date or side lists
  // nothing now, the defaults: the first date at least 5 days out that prices anything, the strike nearest 25% on that
  // side. The address then drops the line, once it has been read.
  useEffect(() => {
    if (m === null || dateTs !== null) return;
    const a = asked === null ? undefined : m.expiries.find((x) => x.ts === asked.d);
    const aj = a === undefined ? null : closest(a.listed[asked!.side], (c) => dist(strikeOf(a, c), asked!.k));
    if (asked !== null) {
      const u = new URL(location.href);
      ASKED.forEach((n) => u.searchParams.delete(n));
      history.replaceState(history.state, "", u.pathname + u.search + u.hash);
    }
    if (a !== undefined && aj !== null) {
      setSide(asked!.side);
      setDateTs(a.ts);
      setJ(aj);
      return;
    }
    const nowS = Date.now() / 1000;
    const priced = m.expiries.filter((e) => candidates(e, "Above").length > 0);
    const e = priced.find((x) => Number(x.ts) - nowS >= 5 * DAY) ?? priced[priced.length - 1] ?? m.expiries[0];
    if (e === undefined) return;
    setDateTs(e.ts);
    setJ(fx?.j ?? defaultJ(e, "Above"));
  }, [m, dateTs]);

  // A strike that leaves the listed set snaps to the nearest listed one and the control flashes once.
  useEffect(() => {
    if (exp === null) return;
    if (j === null) {
      const d = defaultJ(exp, side);
      if (d !== null) setJ(d);
      return;
    }
    if (cands.length === 0 || cands.includes(j)) return;
    setJ(closest(cands, (c) => BigInt(Math.abs(c - j))));
    if (exp.listed[side].length > 0) setFlash(true);
  }, [exp, side, j]);
  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(false), 1200);
    return () => clearTimeout(id);
  }, [flash]);

  const qKey = dateTs !== null && j !== null ? `${dateTs}|${side}|${j}|${stake}|${tol}|${nonce}` : null;
  const dKey = useDebounced(qKey, 250);
  const polled = usePoll(
    dKey,
    () => {
      const [expiry, s, jj, st, t] = dKey!.split("|");
      return getQuote({ expiry, side: s as Side, j: Number(jj), stake: st, tolPpm: Number(t) });
    },
    5_000,
  );
  // The last quote that came, kept while the next is on its way (the paper shows it faded). A line with no key (a date
  // that lists no price) has no quote of its own: the paper and the chart are given none, never another date's.
  const q = polled.data;
  const fresh = q !== null && polled.key === qKey;

  const pickDate = (ts: string) => {
    const e = m?.expiries.find((x) => x.ts === ts);
    if (e === undefined) return;
    setDateTs(ts);
    setJ(K === null ? defaultJ(e, side) : jFor(e, side, K));
  };
  // A date inside its cutoff moves the sentence to the next open date.
  useEffect(() => {
    if (!fresh || q.reason !== "EntryClosed" || m === null || dateTs === null) return;
    const next = m.expiries.find((e) => Number(e.ts) > Number(dateTs) && candidates(e, side).length > 0);
    if (next !== undefined) pickDate(next.ts);
  }, [fresh, q]);

  // The date tray's leaves. When it opens, one quote per date at the current strike, all at once; then, one date at a
  // time in date order, each open date whose quote has no fresh chance is asked for the way the screen asks for its
  // own date (/api/market?expiry=, the request that has the keeper post that date's curve), once per opening, and
  // quoted again. Its leaf shows as pricing until then.
  const lineNow = useRef({ m, side, K, stake, tol });
  lineNow.current = { m, side, K, stake, tol };
  useEffect(() => {
    const { m: m0, side: s, K: k, stake: st, tol: t } = lineNow.current;
    if (sheet !== "date" || m0 === null) return;
    let live = true;
    const ask = (e: ExpiryRow) => {
      const jj = k === null ? defaultJ(e, s) : jFor(e, s, k);
      return jj === null ? Promise.resolve(null) : getQuote({ expiry: e.ts, side: s, j: jj, stake: String(st), tolPpm: t }).catch(() => null);
    };
    const put = (ts: string, leaf: Leaf) => live && setLeaves((d) => ({ ...d, [ts]: leaf }));
    setLeaves({});
    const dates = m0.expiries.slice(0, LEAVES);
    const first = dates.map((e) => ask(e).then((q) => (put(e.ts, { q, asked: shut(e, m0.params) || !unpriced(q) }), q)));
    void (async () => {
      for (const [i, e] of dates.entries()) {
        const q = await first[i];
        if (!live) return;
        if (shut(e, m0.params) || !unpriced(q)) continue;
        const m2 = await Promise.race([getMarket(e.ts).catch(() => null), wait(ASK_MS).then(() => null)]);
        if (!live) return;
        if (m2 !== null) {
          setMkt({ m: m2, at: Date.now() });
          heard(e.ts);
        }
        put(e.ts, { q: await ask(m2?.expiries.find((x) => x.ts === e.ts) ?? e), asked: true });
      }
    })();
    return () => {
      live = false;
    };
  }, [sheet === "date"]);

  // The chart is given the week of prices once the line is known: with its strike, or with none for good (no date is
  // open, or the chosen date lists no price on this side). Until then it holds its place, so a load never draws the
  // line twice; after that it keeps the prices through every change of the line.
  const noStrike = m !== null && (m.expiries.length === 0 || (exp !== null && cands.length === 0));
  const lineKnown = useRef(false);
  if (K !== null || noStrike) lineKnown.current = true;

  const P = m?.params ?? null;
  const elapsed = (at: number) => Math.max(0, now - at) / 1000;
  const sp = q !== null ? { s: q.spot, at: polled.fetchedAt } : mkt !== null ? { s: mkt.m.spot, at: mkt.at } : null;
  const spotAge = sp === null ? null : sp.s.age_s + elapsed(sp.at);
  const curveAge =
    q !== null && fresh ? (q.curve_age_s === null ? null : Number(q.curve_age_s) + elapsed(polled.fetchedAt))
    : exp !== null && exp.curve_age_s !== null && mkt !== null ? Number(exp.curve_age_s) + elapsed(mkt.at)
    : null;
  const maxStake = q?.max_stake === undefined ? null : BigInt(q.max_stake);
  const minStake = P === null ? 1_000_000n : BigInt(P.min_stake);

  const confirm = () => {
    setFailure(null);
    setStep("idle");
    setSheet("confirm");
  };
  const fail = (error: string): Failure => {
    const to = (s: typeof sheet) => () => {
      setFailure(null);
      setSheet(s);
    };
    const retry = { label: "Try again", run: () => void open() };
    switch (error) {
      case "PayoutBelowMin":
        return { line: "The price moved past your limit. Nothing was opened.", fix: { label: "See the new payout", run: () => (setFailure(null), setNonce((n) => n + 1)) } };
      case "ExpiryCapReached":
      case "PoolCap":
        return { line: "This date is full on this side right now. Try a smaller amount or another date.", fix: { label: "Change amount", run: to("amount") } };
      case "BucketFull":
        return { line: "This price is full on this side right now. Try the next strike.", fix: { label: "Change price", run: to("strike") } };
      case "TicketCap": {
        const cap = ((maxStake ?? 0n) / 10_000n) * 10_000n;
        return { line: `Max ${usdFloor(cap)} for this one right now.`, fix: { label: `Use ${usdFloor(cap)}`, run: () => (setFailure(null), setStake(cap)) } };
      }
      case "CurveStale":
      case "OddsPaused":
        return { line: "Chance is paused. Nothing was opened.", fix: retry };
      case "SpotStale":
      case "SpotConfWide":
        return { line: "The BTC price was too old. Nothing was opened.", fix: retry };
      case "EntryClosed":
        return {
          line: `This date closed for new positions at ${dateTs === null || P === null ? "" : timeLocal(Number(dateTs) - Number(P.cutoff_s))}.`,
          fix: { label: "Pick another date", run: to("date") },
        };
      case "OutsideBand":
      case "OutsideLadder":
      case "EnvelopeFail":
        return { line: "This price is not offered right now.", fix: { label: "Change price", run: to("strike") } };
      case "StakeTooSmall":
        return { line: `Minimum ${usdWhole(minStake)}.`, fix: { label: `Use ${usdWhole(minStake)}`, run: () => (setFailure(null), setStake(minStake)) } };
      case "InsufficientFunds":
        return { line: "Not enough USDC in your wallet.", fix: { label: "Get test USDC", run: () => (setFailure(null), setSheet(null), openWallet()) } };
      case "Paused":
        return { line: "Opening is paused. Your open positions still settle.", fix: null };
      case "WrongNetwork":
        return { line: "Your wallet is on another Solana network. Switch it to Devnet. Nothing was opened.", fix: retry };
      case "WalletRejected":
        return { line: "You cancelled in your wallet. Nothing was opened.", fix: retry };
      case "Unconfirmed":
        return { line: "Couldn't confirm the transaction. Check Positions before trying again.", fix: { label: "Open Positions", run: () => navigate("/positions") } };
      default:
        return { line: "Couldn't open this position. Nothing was opened.", fix: retry };
    }
  };
  async function open() {
    if (!fresh) return;
    if (owner === null || dateTs === null || j === null || q?.min_payout === undefined) return;
    setFailure(null);
    const r = await act(
      { kind: "open", owner, feePayer: "house", args: { expiry: dateTs, side, strike_idx: j, stake: String(stake), min_payout: q.min_payout } },
      setStep,
    );
    if (!r.ok) {
      setStep("idle");
      setFailure(fail(r.error));
      return;
    }
    setStep("done");
    refresh();
    const id = r.position;
    // Nothing prints before this point. Under reduced motion nothing prints at all: confirm, then the route.
    // No id in the answer: the position exists but cannot be named here, so the list shows it.
    if (id === null) {
      setTimeout(() => navigate("/positions"), 600);
      return;
    }
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setTimeout(() => navigate(`/p/${id}`), 600);
      return;
    }
    setSheet(null);
    const [res] = await Promise.all([justOpened(id), wait(SHEET_MS)]);
    if (!here.current) return;
    if (res === null) navigate(`/p/${id}`);
    else setPrint({ id, res });
  }

  // The 7.2 state table, first match wins. The key says what it will do: put money in, connect a wallet or get test
  // USDC. A chance not yet asked for is on its way (light off), never paused; paused is an answer that came back old.
  const putIn = `Sign and put in ${usdWhole(stake)}`;
  const oddsPaused = q?.reason === "OddsPaused" || exp?.odds_paused === true;
  const usdc = mine === null ? null : BigInt(mine.token.usdc);
  const overMax = (maxStake !== null && stake > maxStake) || q?.reason === "TicketCap";
  const overWallet = usdc !== null && usdc > 0n && stake > usdc && (maxStake === null || usdc < maxStake || !overMax);
  const cap = ((maxStake ?? 0n) / 10_000n) * 10_000n;
  // A read that failed with nothing to show in its place: the list while none is held, or the quote while none has come.
  const failed = (m === null && listFailed) || (j !== null && q === null && polled.error !== null);
  let v: View;
  if (failed) v = { line: "Prices could not be loaded. Try again in a minute.", label: "Waiting for prices", disabled: true, dim: false };
  else if (m === null || P === null || (j !== null && q === null)) v = { line: null, label: "Loading prices", disabled: true, dim: false, loading: true };
  else if (q?.reason === "Paused") v = { line: "Opening is paused. Open positions still settle.", label: putIn, disabled: true, dim: false };
  else if (spotAge !== null && P.spot_max_age_s !== null && spotAge > Number(P.spot_max_age_s)) {
    v = { line: `BTC price is ${old(spotAge)}. Waiting for a fresh one.`, label: "Waiting for a fresh price", disabled: true, dim: true };
  } else if (j === null || oddsPaused || q?.reason === "CurveStale" || curveAge === null || curveAge > Number(P.curve_max_age_s)) {
    if (!oddsPaused && dateTs !== null && !answered[dateTs]) v = { line: "Getting a fresh chance", label: putIn, disabled: true, dim: false, loading: true };
    else {
      const line = oddsPaused
        ? "Chance paused by the keeper."
        : dateTs === null
          ? "No date is open right now."
          : curveAge === null
            ? "Chance paused: no options feed for this date yet."
            : `Chance paused: the options feed is ${old(curveAge)}.`;
      v = { line, label: putIn, disabled: true, dim: true };
    }
  } else if (q?.reason === "EntryClosed") v = { line: null, label: putIn, disabled: true, dim: false };
  else if (owner === null) v = { line: null, label: "Connect a wallet", disabled: false, dim: false, onClick: openList };
  else if (usdc === 0n) v = { line: null, label: "Get test USDC", disabled: false, dim: false, onClick: openWallet };
  else if (overWallet) v = { line: `You have ${usd(usdc!)}. Change the amount.`, label: putIn, disabled: true, dim: false, amount: true };
  else if (overMax) v = { line: `Max ${usdFloor(cap)} for this one right now.`, label: putIn, disabled: true, dim: false, use: cap };
  else if (q !== null && !q.listed) v = { line: fail(q.reason ?? "").line, label: putIn, disabled: true, dim: false };
  else v = { line: null, label: putIn, disabled: !fresh, dim: false, onClick: confirm };

  // The amount field flashes once each time the amount comes to be over what the wallet holds.
  const overNow = v.amount === true;
  const wasOver = useRef(false);
  useEffect(() => {
    if (overNow && !wasOver.current) setFlashAmount(true);
    wasOver.current = overNow;
  }, [overNow]);
  useEffect(() => {
    if (!flashAmount) return;
    const id = setTimeout(() => setFlashAmount(false), 1200);
    return () => clearTimeout(id);
  }, [flashAmount]);

  // What the printer shows of it. From the press that asks the wallet until the print ends the key is held down, the
  // light is busy and the glass says what is happening in the confirm sheet's words; while the receipt prints the key
  // is held unlit and says Opened. Otherwise the light is ready while the key is lit (it opens a position, or the
  // wallet list or the test USDC on the way to one), stopped where a state line holds the key, and off while prices
  // load or the chance is on its way. The values roll as the cue only under the ready light.
  const busy = step !== "idle" || print !== null;
  const light: Light = busy ? "busy" : v.loading ? "off" : !v.disabled ? "ready" : v.line !== null ? "stopped" : "off";
  const line = busy ? LADDER[step === "idle" ? "done" : step] : v.line;

  const dateRows: DateRowView[] = (m?.expiries.slice(0, LEAVES) ?? []).map((e) => {
    const jj = K === null ? defaultJ(e, side) : jFor(e, side, K);
    const leaf = leaves[e.ts];
    const dq = leaf?.q ?? null;
    const here = jj === null ? null : strikeOf(e, jj);
    const state: DateRowView["state"] =
      dq?.reason === "EntryClosed" || (P !== null && shut(e, P, now)) ? "closed"
      : priced(dq) ? "priced"
      : leaf === undefined || !leaf.asked ? "pricing"
      : "paused";
    return {
      ts: e.ts,
      state,
      chance: dq?.p_mid === undefined ? null : pct(pSideOf(dq.p_mid, side), 1),
      mult: dq?.net === undefined ? null : multiple(dq.net, stake),
      from: here !== null && K !== null && here !== K ? `from ${price(here)}` : null,
    };
  });

  return (
    <>
      <main className="bet">
        <Chart
          history={lineKnown.current ? hist : null}
          strike={K}
          endTs={dateTs}
          side={side}
          pays={qKey === null || q?.net === undefined ? null : `Pays ${usd(q.net)}`}
          lose={`Lose ${usdWhole(stake)}`}
          housed
          ref={monitor}
        />
        <Printer
          light={light}
          display={
            sp === null || spotAge === null
              ? { value: "BTC $00,000", source: "Pyth", age: "000 s ago", pending: true, line }
              : { value: `BTC ${price(sp.s.price)}`, source: "Pyth", age: ago(spotAge), line }
          }
          keycap={print !== null ? { label: LADDER.done, lit: false, held: true } : { label: v.label, lit: !v.disabled, held: busy, onClick: v.onClick }}
          use={!busy && v.use !== undefined ? { label: `Use ${usdFloor(v.use)}`, onClick: () => setStake(v.use!) } : undefined}
          print={print === null ? null : <Receipt id={print.id} res={print.res} spot={sp?.s.price ?? null} params={P} now={now} />}
          frame={fx?.print?.frame}
          behind={monitor}
          onPrinted={() => print !== null && navigate(`/p/${print.id}`, { printed: { id: print.id, res: print.res, spot: sp?.s.price ?? null } })}
        >
          <Sentence
            side={side}
            strike={K}
            dateTs={dateTs}
            stake={stake}
            quote={qKey === null ? null : q}
            loading={!fresh}
            fWinPpm={exp?.f_win_ppm ?? null}
            flash={flash}
            flashAmount={flashAmount}
            dim={v.dim}
            cue={light === "ready" && sheet === null}
            covered={sheet !== null}
            onSide={() => {
              // The price stays where it is when the other side lists it; else it moves to the nearest listed one and
              // its field flashes once.
              const next: Side = side === "Above" ? "Below" : "Above";
              setSide(next);
              if (exp === null) return setJ(null);
              const there = candidates(exp, next);
              if (j !== null && there.includes(j)) return;
              const to = K === null ? defaultJ(exp, next) : jFor(exp, next, K);
              setJ(to);
              if (to !== null && to !== j) setFlash(true);
            }}
            onStrike={() => setSheet("strike")}
            onDate={() => setSheet("date")}
            onAmount={() => setSheet("amount")}
            onInfo={() => setSheet("info")}
          />
        </Printer>
      </main>
      <StrikeSheet
        open={sheet === "strike"}
        onClose={() => setSheet(null)}
        spot={sp?.s.price ?? null}
        candidates={cands}
        j={j}
        strikeOf={(jj) => (exp === null ? 0n : strikeOf(exp, jj))}
        chanceOf={(jj) => {
          const pm = exp?.p_mid[jj];
          return pm === undefined || pm === null ? null : String(pSideOf(pm, side));
        }}
        multiple={fresh && q.net !== undefined ? multiple(q.net, stake) : null}
        step={exp?.step ?? null}
        onPick={setJ}
      />
      <DateSheet open={sheet === "date"} onClose={() => setSheet(null)} rows={dateRows} current={dateTs} cutoffS={P?.cutoff_s ?? null} onPick={pickDate} />
      <AmountSheet
        open={sheet === "amount"}
        onClose={() => setSheet(null)}
        stake={stake}
        onStake={setStake}
        maxStake={q?.max_stake ?? null}
        usdc={mine?.token.usdc ?? null}
        minStake={P?.min_stake ?? null}
      />
      {exp !== null && K !== null && P !== null && (
        <>
          <ConfirmSheet
            open={sheet === "confirm"}
            onClose={() => setSheet(null)}
            side={side}
            strike={K}
            ts={exp.ts}
            stake={stake}
            quote={fresh ? q : null}
            fWinPpm={exp.f_win_ppm}
            settleWindowS={P.settle_window_s}
            tol={tol}
            tols={TOLS}
            onTol={setTol}
            step={step}
            onSign={() => void open()}
            failure={failure}
          />
          <InfoSheet
            open={sheet === "info"}
            onClose={() => setSheet(null)}
            ts={exp.ts}
            curveAge={curveAge}
            pSide={q?.p_mid === undefined ? null : pSideOf(q.p_mid, side)}
            q={q?.q ?? null}
            spotMaxAgeS={P.spot_max_age_s}
            fWinPpm={exp.f_win_ppm}
            cLossPpm={exp.c_loss_ppm}
            mintIfLost={q?.mint_if_lost ?? null}
          />
        </>
      )}
    </>
  );
}
