// The landing, the `/` route: one page on the Night desk that says what the app does, with every figure read through
// lib/api.ts. The line it shows is the latest open date, the listed Above strike whose chance is nearest 30% and a
// $10 stake, quoted by /api/quote; the board, the reserve and the last settlement come from /api/market and
// /api/house. With no open date nothing here shows a figure: the sentence keeps its blanks and one plain line says so.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { house as getHouse, lineQuote, market as getMarket, useNow, usePoll } from "../lib/api.ts";
import type { ExpiryRow, House, Market, Quote, Spot } from "../lib/api.ts";
import { age, explorerAccount, lean, multiple, num, old, pct, price, timeUtc, usd, usdWhole } from "../lib/format.ts";
import { btn, Items, SourceLine } from "../components/paper.tsx";
import { Link } from "../main.tsx";
import { Story } from "./story.tsx";
import type { StoryData } from "./story.tsx";
import "../landing.css";

const STAKE = "10000000"; // $10 in micro-USDC, the stake the page shows
const TOL_PPM = 10_000;
const TARGET_PPM = 300_000n; // the line is the listed strike whose chance is nearest this
const PPM = 1_000_000n;

// ---- dates, always UTC: the page says 08:00 UTC and the weekday must be the same day's ----
const utc = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o });
const dayFmt = utc({ weekday: "short", month: "short", day: "numeric" });
const weekdayFmt = utc({ weekday: "long" });
const when = (ts: number) => new Date(ts * 1000);

// ---- the line the page shows ----
type Pick = { exp: ExpiryRow; j: number; j2: number | null };
const strikeOf = (e: ExpiryRow, j: number) => BigInt(e.base) + BigInt(j) * BigInt(e.step);
const dist = (a: bigint, b: bigint) => (a > b ? a - b : b - a);

/** The latest open date, its listed Above strike nearest 30%, and the next listed strike above it. */
function pick(m: Market): Pick | null {
  let exp: ExpiryRow | null = null;
  for (const e of m.expiries) if (exp === null || BigInt(e.ts) > BigInt(exp.ts)) exp = e;
  if (exp === null) return null;
  let j: number | null = null;
  for (const c of exp.listed.Above) {
    const p = exp.p_mid[c];
    if (p === null || p === undefined) continue;
    if (j === null || dist(BigInt(p), TARGET_PPM) < dist(BigInt(exp.p_mid[j]!), TARGET_PPM)) j = c;
  }
  if (j === null) return null;
  let j2: number | null = null;
  for (const c of exp.listed.Above) if (c > j && (j2 === null || c < j2)) j2 = c;
  return { exp, j, j2 };
}

type Fig = { k: string; get: string; ch: string; at: string; x: string; fee: string };
type Row = { id: string; strike: string; up: string; down: string; on: boolean };
type View = {
  weekday: string;
  date: string;
  a: Fig;
  b: Fig | null;
  feePct: string;
  above: Row[];
  below: Row[];
  count: string;
};

const FIG0: Fig = { k: "$00,000", get: "$00.00", ch: "00.0%", at: "00.0%", x: "0.00x", fee: "$0.00" };
const rows0 = (n: number, tag: string): Row[] => Array.from({ length: n }, (_, i) => ({ id: `${tag}${i}`, strike: "$00,000", up: "00.0%", down: "00.0%", on: false }));
/** What the loading page prints: the same shapes and lengths as the figures, so the layout does not move. */
const SKELETON: View = {
  weekday: "Wednesday",
  date: "Wed, Oct 00",
  a: FIG0,
  b: FIG0,
  feePct: "0%",
  above: rows0(5, "a"),
  below: rows0(4, "b"),
  count: "00",
};

const NONE = {
  closed: "No date is open right now. New dates open after 08:15 UTC.",
  unlisted: "No price is listed for the open date right now. Try again in a minute.",
  error: "Prices could not be loaded. Try again in a minute.",
};
type Status = "loading" | "ready" | keyof typeof NONE;

function fig(e: ExpiryRow, j: number, q: Quote): Fig | null {
  if (q.net === undefined || q.p_mid === undefined || q.q === undefined || q.fee_win === undefined) return null;
  return { k: price(strikeOf(e, j)), get: usd(q.net), ch: pct(q.p_mid, 1), at: pct(q.q, 1), x: multiple(q.net, STAKE), fee: usd(q.fee_win) };
}

function build(p: Pick, q1: Quote, q2: Quote | null): View | null {
  const e = p.exp;
  const a = fig(e, p.j, q1);
  if (a === null) return null;
  const ts = Number(e.ts);
  const spotP = BigInt(q1.spot.price);
  const ks = e.listed.Above.filter((c) => e.p_mid[c] !== null && e.p_mid[c] !== undefined);
  const up = ks.filter((c) => strikeOf(e, c) > spotP).sort((x, y) => y - x);
  const down = ks.filter((c) => strikeOf(e, c) <= spotP).sort((x, y) => y - x);
  const reach = up.length - up.indexOf(p.j);
  const row = (c: number): Row => ({
    id: String(c),
    strike: price(strikeOf(e, c)),
    up: pct(e.p_mid[c]!, 1),
    down: pct(PPM - BigInt(e.p_mid[c]!), 1),
    on: c === p.j,
  });
  return {
    weekday: weekdayFmt.format(when(ts)),
    date: dayFmt.format(when(ts)),
    a,
    b: p.j2 === null || q2 === null ? null : fig(e, p.j2, q2),
    feePct: pct(e.f_win_ppm),
    above: up.slice(-Math.min(up.length, Math.max(5, reach))).map(row),
    below: down.slice(0, 4).map(row),
    count: num(e.listed.Above.length),
  };
}

/** A word the demo changes: both values share one cell, so nothing reflows when the shown one swaps. */
function Sw({ a, b, on }: { a: string; b?: string; on: number }) {
  return (
    <span className="sw">
      <span className={on === 0 || b === undefined ? "o" : "o off"}>{a}</span>
      {b !== undefined && (
        <span className={on === 1 ? "o" : "o off"} aria-hidden="true">
          {b}
        </span>
      )}
    </span>
  );
}

/** The spot line: the price, Pyth, and the push account's own age, counted on from when it was read. */
function SpotLine({ s, readAt, from }: { s: Spot | null; readAt: number; from: string }) {
  const now = useNow();
  if (s === null) return <SourceLine className="ph" value="BTC $00,000" source={from} age="000 s ago" />;
  return <SourceLine value={`BTC ${price(s.price)}`} source={from} age={age(s.age_s + Math.max(0, now - readAt) / 1000)} />;
}

const link = (id: string) => (
  <a className="text-sm" href={explorerAccount(id)} target="_blank" rel="noreferrer">
    {id}
  </a>
);

export function Landing() {
  // The first read lists the dates and never fits (as on the Bet screen); once the page knows its date it asks for
  // that date, which is what makes the keeper fit and post its curve. The last answer stays on screen meanwhile.
  const [far, setFar] = useState<string | null>(null);
  const mk = usePoll(far === null ? "market" : `market:${far}`, () => getMarket(far ?? undefined), 30_000);
  const hs = usePoll("house", () => getHouse(), 60_000);
  const m: Market | null = mk.data;
  const latest = m === null ? null : m.expiries.reduce<string | null>((a, e) => (a === null || BigInt(e.ts) > BigInt(a) ? e.ts : a), null);
  useEffect(() => {
    if (latest !== null) setFar(latest);
  }, [latest]);
  const H: House | null = hs.data;
  const sel = m === null ? null : pick(m);
  const k1 = sel === null ? null : `${sel.exp.ts}|${sel.j}`;
  const k2 = sel === null || sel.j2 === null ? null : `${sel.exp.ts}|${sel.j2}`;
  const ask = (k: string) => () => {
    const [expiry, j] = k.split("|");
    return lineQuote({ expiry, side: "Above", j: Number(j), stake: STAKE, tolPpm: TOL_PPM });
  };
  const p1 = usePoll(k1, k1 === null ? () => Promise.reject() : ask(k1), 30_000);
  const p2 = usePoll(k2, k2 === null ? () => Promise.reject() : ask(k2), 30_000);
  const q1 = k1 !== null && p1.key === k1 ? p1.data : null;
  const q2 = k2 !== null && p2.key === k2 ? p2.data : null;

  // The page scrolls as a document; the app's shell is a fixed-height grid.
  useLayoutEffect(() => {
    document.documentElement.classList.add("on-landing");
    return () => document.documentElement.classList.remove("on-landing");
  }, []);

  const status: Status =
    m === null ? (mk.error !== null ? "error" : "loading")
    : m.expiries.length === 0 ? "closed"
    : sel === null ? "unlisted"
    : q1 === null ? (p1.error !== null ? "unlisted" : "loading")
    : fig(sel.exp, sel.j, q1) === null ? "unlisted"
    : "ready";
  const v: View | null = status === "ready" ? build(sel!, q1!, q2) : status === "loading" ? SKELETON : null;
  const loading = status === "loading";
  const none = v === null ? NONE[status as keyof typeof NONE] : null;
  const story: StoryData | null =
    status === "ready" && sel !== null && q1 !== null && v !== null
      ? {
          weekday: v.weekday,
          expTs: Number(sel.exp.ts),
          nowTs: Number(q1.spot.publish_time),
          strike: strikeOf(sel.exp, sel.j),
          spot: BigInt(q1.spot.price),
          spotAge: q1.spot.age_s,
          payout: v.a.get,
          stake: usdWhole(STAKE),
          lean: q1.mint_if_lost === undefined ? null : lean(q1.mint_if_lost),
          curveAge: q1.curve_age_s,
          readAt: p1.fetchedAt,
        }
      : null;
  const F = (c: ReactNode) => (loading ? <span className="ph">{c}</span> : c);

  // ---- the hero demonstration: once per load, after the data is in; any press, key or wheel ends it ----
  const [step, setStep] = useState(0);
  const [motion] = useState(() => typeof matchMedia !== "function" || !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [pressed, setPressed] = useState(false);
  const ran = useRef(false);
  const timers = useRef<number[]>([]);
  const hasB = v !== null && v.b !== null && !loading;
  useEffect(() => {
    if (status !== "ready" || ran.current || !motion) return;
    ran.current = true;
    const rest = () => {
      timers.current.forEach(clearTimeout);
      timers.current = [];
      setStep(0);
      setPressed(false);
    };
    const at = (ms: number, f: () => void) => timers.current.push(window.setTimeout(f, ms));
    if (hasB) at(1200, () => setStep(1));
    if (hasB) at(2500, () => setStep(0));
    at(3300, () => setPressed(true));
    at(3560, () => setPressed(false));
    const ends = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const t of ends) window.addEventListener(t, rest, { capture: true, passive: true, once: true });
  }, [status]);
  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
    },
    [],
  );

  const spotS = q1 !== null ? q1.spot : m !== null ? m.spot : null;
  const spotAt = q1 !== null ? p1.fetchedAt : mk.fetchedAt;
  const P = m?.params ?? null;
  const minStake = P === null ? null : usdWhole(P.min_stake);
  const stake = usdWhole(STAKE);
  const w = v === null ? null : v.weekday;
  const empty = v === null;

  const prediction = (cls: string, label: string) => (
    <Link href="/app" className={cls}>
      {label}
    </Link>
  );

  return (
    <div className={`landing${loading ? " is-loading" : ""}${empty ? " is-empty" : ""}`} aria-busy={loading}>
      <header className="lp-topbar">
        <div className="top wrap">
          <span className="lp-brand">
            <span className="lp-brand__word display">lean paper</span>
          </span>
          <nav className="text" aria-label="Main">
            <Link href="/how" className="how">
              How it works
            </Link>
            <Link href="/app">Open the app</Link>
          </nav>
        </div>
      </header>

      <main className="lpl-main">
        <div className="hero wrap">
          <div className="pitch">
            <h1 className="head">A prediction market on where BTC will be.</h1>
            <p className="lede text">Pick a price and a date on Solana. The payout is fixed before you sign, reserved the moment you do.</p>
            <div className="act">
              {prediction(btn("primary", false), "Make a prediction")}
              <p className="note text-sm">Test money on Solana devnet.</p>
            </div>
          </div>

          <figure className="papers" aria-label="The app: the sentence you sign">
            <div className="form">
              <div className="lp-slip">
                {v === null ? (
                  <p className="lp-sentence sentence">
                    I think BTC will be <span className="lp-blank">above</span> <span className="lp-blank">a price</span> on <span className="lp-blank">a date</span>. If I put{" "}
                    <span className="lp-blank">{stake}</span> I&nbsp;get <span className="lp-blank">a payout</span>.
                  </p>
                ) : (
                  <p className={`lp-sentence sentence${loading ? " lp-sentence--pending" : ""}`}>
                    I think BTC will be <span className="lp-blank">above</span>{" "}
                    <span className="lp-blank">
                      <Sw a={v.a.k} b={v.b?.k} on={step} />
                    </span>{" "}
                    on <span className="lp-blank">{v.date}</span>. If I put <span className="lp-blank">{stake}</span> I&nbsp;get{" "}
                    <span className="lp-mark">
                      <Sw a={v.a.get} b={v.b?.get} on={step} />
                    </span>
                    .
                  </p>
                )}
                {v === null ? (
                  <p className="text">{none}</p>
                ) : (
                  <Items
                    items={[
                      {
                        label: "Chance",
                        value: (
                          <>
                            <Sw a={v.a.ch} b={v.b?.ch} on={step} /> options market
                          </>
                        ),
                        note: (
                          <>
                            priced at <Sw a={v.a.at} b={v.b?.at} on={step} />
                          </>
                        ),
                      },
                      { label: "Pays", value: <Sw a={v.a.x} b={v.b?.x} on={step} /> },
                      {
                        label: "Fee",
                        value: (
                          <>
                            {v.feePct} of the profit, <Sw a={v.a.fee} b={v.b?.fee} on={step} />
                          </>
                        ),
                      },
                    ]}
                  />
                )}
              </div>
              <SpotLine s={spotS} readAt={spotAt} from="Pyth" />
              {v !== null && (
                <Link href="/app" className={`${btn("primary", true)}${pressed ? " is-pressed" : ""}`}>
                  {`Sign and put in ${stake}`}
                </Link>
              )}
            </div>
          </figure>
        </div>

        <Story data={story} loading={loading} none={none} />

        <section className="sec wrap" aria-labelledby="why-h">
          <h2 className="display-sm" id="why-h">
            Why it is not an order book
          </h2>
          <div className="body">
            <div className="item">
              <h3 className="sentence-sm">One house pool</h3>
              <p>
                The program runs one pool that takes the other side. Any listed price fills at once{minStake === null ? "" : <>, from {F(minStake)}</>}, with nobody to wait for.
              </p>
            </div>
            <div className="item">
              <h3 className="sentence-sm">Fixed when you sign</h3>
              <p>You see the payout before you sign, and the house reserves it in the vault in that same transaction.</p>
            </div>
            <div className="item">
              <h3 className="sentence-sm">One print settles it</h3>
              <p>One Pyth BTC/USD print at 08:00 UTC decides every position on the date.</p>
            </div>
            <div className="item">
              <h3 className="sentence-sm">The chance has a source</h3>
              <p>The chance comes from the options market. The house adds a small spread, and the fee is shown in dollars.</p>
            </div>
          </div>
        </section>

        <section className="sec wrap" aria-labelledby="board-h">
          <h2 className="display-sm" id="board-h">
            {w === null ? "The board, around BTC now" : <>{F(`${w}'s`)} board, around BTC now</>}
          </h2>
          <div className="body">
            {v === null ? (
              <p className="text note">{none}</p>
            ) : (
              <>
                <table className="board text">
                  <caption className="label">{F(v.date)}, settles 08:00 UTC. The options market's chance at each price.</caption>
                  <thead>
                    <tr>
                      <th className="label" scope="col">
                        Price
                      </th>
                      <th className="label" scope="col">
                        Chance above
                      </th>
                      <th className="label" scope="col">
                        Chance below
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.above.map((r) => (
                      <BoardRow key={r.id} r={r} loading={loading} />
                    ))}
                    <tr className="here">
                      <td colSpan={3}>
                        <SpotLine s={spotS} readAt={spotAt} from="now, Pyth" />
                      </td>
                    </tr>
                    {v.below.map((r) => (
                      <BoardRow key={r.id} r={r} loading={loading} />
                    ))}
                  </tbody>
                </table>
                <CurveLine curveAge={sel === null ? null : sel.exp.curve_age_s} readAt={mk.fetchedAt} loading={loading} />
                <Link href="/app" className="more text">
                  See all {F(v.count)} prices
                </Link>
              </>
            )}
          </div>
        </section>

        <section className="sec wrap" aria-labelledby="house-h">
          <h2 className="display-sm" id="house-h">
            {w === null ? "Every payout is reserved." : <>Every payout is reserved. Here is {F(`${w}'s`)}.</>}
          </h2>
          <div className="body">
            {v === null && <p className="text note">{none}</p>}
            {v !== null && sel !== null && m !== null && <Reserve m={m} exp={sel.exp} date={v.date} readAt={mk.fetchedAt} />}
            {m !== null && <Ledger m={m} H={H} />}
          </div>
        </section>

        <section className="sec wrap" aria-labelledby="faq-h">
          <h2 className="display-sm" id="faq-h">
            Questions
          </h2>
          <div className="body faq">
            <details>
              <summary className="sentence-sm">Is it real money?</summary>
              <p>No. It is test USDC on Solana devnet for now; the faucet gives 100 a day.</p>
            </details>
            <details>
              <summary className="sentence-sm">Who is on the other side?</summary>
              <p>One house pool run by the program. Anyone can add to it.</p>
            </details>
            <details>
              <summary className="sentence-sm">Where does the chance come from?</summary>
              <p>Deribit's options prices for that date. The house adds a small spread, and both are shown before you sign.</p>
            </details>
            <details>
              <summary className="sentence-sm">What does it cost?</summary>
              <p>
                {v === null ? "A fee on the profit, shown in dollars before you sign, when you are right." : <>{F(v.feePct)} of the profit when you are right.</>} Nothing extra when you are wrong.
              </p>
            </details>
            <details>
              <summary className="sentence-sm">What if no price is recorded?</summary>
              <p>If no Pyth print is recorded in the settlement window, every position on that date is refunded.</p>
            </details>
            <details>
              <summary className="sentence-sm">What is LEAN?</summary>
              <p>Points you earn when a position loses. Stake them for a share of the fees.</p>
            </details>
            <details>
              <summary className="sentence-sm">How small or large can a position be?</summary>
              <p>
                {m === null || minStake === null ? (
                  "The smallest and the largest are shown in the app before you sign."
                ) : (
                  <>
                    The smallest position is {minStake}. The largest payout the house accepts right now is {usd(m.caps.cap1)}.
                  </>
                )}
              </p>
            </details>
          </div>
        </section>

        <section className="band wrap" aria-labelledby="band-h">
          <div className="in">
            <h2 className="head" id="band-h">
              {w === null ? "Say where BTC will be." : <>Say where BTC will be on {F(w)}.</>}
            </h2>
            {prediction(btn("primary", false), "Make a prediction")}
          </div>
        </section>
      </main>

      <footer className="foot wrap text-sm">
        {H === null ? (
          <span className="prog">Solana devnet</span>
        ) : (
          <a className="prog" href={explorerAccount(H.program.id)} target="_blank" rel="noreferrer">
            Program <span className="id">{H.program.id}</span> on Solana devnet
          </a>
        )}
        <nav aria-label="More">
          <Link href="/how">How it works</Link>
        </nav>
      </footer>
    </div>
  );
}

function BoardRow({ r, loading }: { r: Row; loading: boolean }) {
  const f = (c: string) => (loading ? <span className="ph">{c}</span> : c);
  return (
    <tr className={r.on ? "on" : undefined}>
      <th scope="row">{f(r.strike)}</th>
      <td>{f(r.up)}</td>
      <td>{f(r.down)}</td>
    </tr>
  );
}

/** The options market's curve and its own age, counted on from when the market was read. */
function CurveLine({ curveAge, readAt, loading }: { curveAge: string | null; readAt: number; loading: boolean }) {
  const now = useNow();
  if (loading) return <SourceLine className="ph" source="Options market" age="00 s old" />;
  if (curveAge === null) return null;
  return <SourceLine source="Options market" age={old(Number(curveAge) + Math.max(0, now - readAt) / 1000)} />;
}

/** One bar against its whole: a label line, the track, a foot line. The fill is a share of the track in percent. */
function Meter({ head, value, share, left, right }: { head: string; value: string; share: number; left: string; right: string }) {
  return (
    <div className="meter">
      <p className="meter__head text">
        <span>{head}</span>
        <span>{value}</span>
      </p>
      <div className="meter__track" aria-hidden="true">
        <span className="meter__fill" style={{ width: `${share}%` }} />
      </div>
      <p className="meter__foot text-sm">
        <span>{left}</span>
        <span>{right}</span>
      </p>
    </div>
  );
}

/** The reserve, from the fields /api/market returns: the pool's reserved and free, and this date's exposure against its cap. */
function Reserve({ m, exp, date, readAt }: { m: Market; exp: ExpiryRow; date: string; readAt: number }) {
  const now = useNow();
  const e = BigInt(m.pool.e);
  const share = e === 0n ? 0 : Number((BigInt(m.pool.r) * 10_000n) / e) / 100;
  return (
    <figure className="pay">
      <figcaption>What the house has set aside against open positions.</figcaption>
      <Meter head="House pool" value={usd(m.pool.e)} share={share} left={`Reserved ${usd(m.pool.r)}`} right={`Free ${usd(m.pool.free)}`} />
      <Meter
        head={`Reserved on ${date}`}
        value={usd(exp.exposure)}
        share={Number(exp.utilisation_ppm) / 10_000}
        left={`${pct(exp.utilisation_ppm, 1)} of the cap`}
        right={`Cap ${usd(m.caps.cap3)}`}
      />
      <SourceLine source="Read from the chain through /api/market" age={age(Math.max(0, now - readAt) / 1000)} />
    </figure>
  );
}

/** The figures that are not about one date, and where the program and its vault are. */
function Ledger({ m, H }: { m: Market; H: House | null }) {
  const s = H?.settlements.find((x) => (x.status === "settled" || x.status === "closed") && x.price !== undefined && x.publish_time !== undefined && x.publish_time !== "0");
  return (
    <Items
      className="ledger"
      items={[
        { label: "House pool", value: usd(m.pool.e) },
        { label: "Reserved across all open dates", value: usd(m.pool.r) },
        { label: "Largest payout accepted now", value: usd(m.caps.cap1) },
        { label: "Most one price and side can pay", value: usd(m.caps.cap2) },
        { label: "Most reserved on one date", value: usd(m.caps.cap3) },
        { label: "Most reserved across all dates", value: usd(m.caps.cap4) },
        s === undefined ? null : { label: "Last settlement", value: `${dayFmt.format(when(s.ts))} at ${timeUtc(s.publish_time!)}, Pyth BTC/USD ${price(s.price!)}` },
        H === null ? null : { label: "Program", value: link(H.program.id) },
        H === null ? null : { label: "Vault", value: link(H.program.vault.key) },
      ]}
    />
  );
}
