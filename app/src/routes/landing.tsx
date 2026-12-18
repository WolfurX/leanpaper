// The landing, the `/` route: one page on the Night desk that says what the app does, with every figure read through
// lib/api.ts. The line it shows is the latest open date, the listed Above strike whose chance is nearest 30% and a
// $10 stake, quoted by /api/quote; the board, the reserve and the last settlement come from /api/market and
// /api/house. The sentence stands on the paper in the hero's receipt printer (components/printer.tsx), whose glass
// reads the BTC price and the page's state line; the reserve reads on two gauges and the closing band holds the
// printer's key on a plate. With no open date nothing here shows a figure: the sentence keeps its blanks and one plain
// line says so.
import { useEffect, useLayoutEffect, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { house as getHouse, lineQuote, market as getMarket, useNow, usePoll } from "../lib/api.ts";
import type { ExpiryRow, House, Market, Quote, Spot } from "../lib/api.ts";
import { age, ago, atBoth, atBothSec, dateShort, explorerAccount, lean, multiple, nextOpen, num, old, pct, price, usd, usdWhole, weekday } from "../lib/format.ts";
import { Items, SourceLine } from "../components/paper.tsx";
import { Glass, Key, Plate } from "../components/hardware.tsx";
import { PayoutBook, busiest } from "../components/book.tsx";
import { Printer } from "../components/printer.tsx";
import { Spike, useTape } from "../components/spike.tsx";
import type { Light } from "../components/printer.tsx";
import { useCue, useRolled } from "../components/sentence.tsx";
import { Link } from "../main.tsx";
import { Story } from "./story.tsx";
import type { StoryData } from "./story.tsx";
import "../landing.css";

const STAKE = "10000000"; // $10 in micro-USDC, the stake the page shows
const TOL_PPM = 10_000;
const TARGET_PPM = 300_000n; // the line is the listed strike whose chance is nearest this
const PPM = 1_000_000n;

// ---- dates: the viewer's local date and time first, UTC once in brackets where a settle time is named; the weekday
// in a heading is the same local date the sentence names ----

// ---- the line the page shows ----
type Pick = { exp: ExpiryRow; j: number };
const strikeOf = (e: ExpiryRow, j: number) => BigInt(e.base) + BigInt(j) * BigInt(e.step);
const dist = (a: bigint, b: bigint) => (a > b ? a - b : b - a);

const latestFirst = (es: ExpiryRow[]) => [...es].sort((a, b) => (BigInt(a.ts) < BigInt(b.ts) ? 1 : -1));

/** The latest open date that has a price, and its listed Above strike nearest 30%. A date the keeper cannot price yet
 * (the weekly, days out) is passed over while an earlier date has one. */
function pick(m: Market): Pick | null {
  for (const exp of latestFirst(m.expiries)) {
    let j: number | null = null;
    for (const c of exp.listed.Above) {
      const p = exp.p_mid[c];
      if (p === null || p === undefined) continue;
      if (j === null || dist(BigInt(p), TARGET_PPM) < dist(BigInt(exp.p_mid[j]!), TARGET_PPM)) j = c;
    }
    if (j !== null) return { exp, j };
  }
  return null;
}

type Fig = { k: string; get: string; ch: string; at: string; x: string; fee: string };
type Row = { id: string; strike: string; up: string; down: string; on: boolean };
type View = {
  weekday: string;
  date: string;
  a: Fig;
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
  feePct: "0%",
  above: rows0(5, "a"),
  below: rows0(4, "b"),
  count: "00",
};

const NONE = {
  closed: `No date is open right now. New dates open after ${atBoth(nextOpen())}.`,
  unlisted: "No price is listed for the open date right now. Try again in a minute.",
  error: "Prices could not be loaded. Try again in a minute.",
};
type Status = "loading" | "ready" | keyof typeof NONE;

function fig(e: ExpiryRow, j: number, q: Quote): Fig | null {
  if (q.net === undefined || q.p_mid === undefined || q.q === undefined || q.fee_win === undefined) return null;
  return { k: price(strikeOf(e, j)), get: usd(q.net), ch: pct(q.p_mid, 1), at: pct(q.q, 1), x: multiple(q.net, STAKE), fee: usd(q.fee_win) };
}

function build(p: Pick, q1: Quote): View | null {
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
    weekday: weekday(ts),
    date: dateShort(ts),
    a,
    feePct: pct(e.f_win_ppm),
    above: up.slice(-Math.min(up.length, Math.max(5, reach))).map(row),
    below: down.slice(0, 4).map(row),
    count: num(e.listed.Above.length),
  };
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
  // The date asked for is the latest one the keeper has not come back from without a price: the weekly, days out,
  // is refused by the fit while the nearer dates are priced, and the page shows a nearer date instead of nothing.
  const [unpriced, setUnpriced] = useState<string[]>([]);
  const want = m === null ? null : (latestFirst(m.expiries).find((e) => !unpriced.includes(e.ts))?.ts ?? null);
  useEffect(() => {
    if (want !== null) setFar(want);
  }, [want]);
  useEffect(() => {
    if (far === null || m === null || mk.key !== `market:${far}` || unpriced.includes(far)) return;
    const e = m.expiries.find((x) => x.ts === far);
    if (e !== undefined && e.listed.Above.length === 0 && e.listed.Below.length === 0) setUnpriced((u) => [...u, far]);
  }, [far, m, mk.key, unpriced]);
  const H: House | null = hs.data;
  const tp = useTape();
  const farExp = m === null || latest === null ? null : (m.expiries.find((e) => e.ts === latest) ?? null);
  const sel = m === null ? null : pick(m);
  const bookExp = m === null ? null : busiest(m.expiries, sel?.exp ?? farExp);
  const k1 = sel === null ? null : `${sel.exp.ts}|${sel.j}`;
  const ask = (k: string) => () => {
    const [expiry, j] = k.split("|");
    return lineQuote({ expiry, side: "Above", j: Number(j), stake: STAKE, tolPpm: TOL_PPM });
  };
  const p1 = usePoll(k1, k1 === null ? () => Promise.reject() : ask(k1), 30_000);
  const q1 = k1 !== null && p1.key === k1 ? p1.data : null;

  // The page scrolls as a document; the app's shell is a fixed-height grid.
  useLayoutEffect(() => {
    document.documentElement.classList.add("on-landing");
    return () => document.documentElement.classList.remove("on-landing");
  }, []);

  const status: Status =
    m === null ? (mk.error !== null ? "error" : "loading")
    : m.expiries.length === 0 ? "closed"
    : sel === null ? (want !== null ? "loading" : "unlisted")
    : q1 === null ? (p1.error !== null ? "unlisted" : "loading")
    : fig(sel.exp, sel.j, q1) === null ? "unlisted"
    : "ready";
  const v: View | null = status === "ready" ? build(sel!, q1!) : status === "loading" ? SKELETON : null;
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

  const spotS = q1 !== null ? q1.spot : m !== null ? m.spot : null;
  const spotAt = q1 !== null ? p1.fetchedAt : mk.fetchedAt;
  const P = m?.params ?? null;
  const minStake = P === null ? null : usdWhole(P.min_stake);
  const stake = usdWhole(STAKE);
  // the house section is about the date its book is drawn for: the one with the most stakes, else the sentence's own
  // The board is the sentence's date; the reserve and its book are the busiest date's, which can be another day.
  const w = v === null ? null : v.weekday;
  const wBook = v === null ? null : bookExp === null ? v.weekday : weekday(Number(bookExp.ts));
  const empty = v === null;

  // The four values on the paper are its fields: each goes to the app, and they roll as the cue under the ready light.
  const words = { side: "above", strike: v === null ? "a price" : v.a.k, date: v === null ? "a date" : v.date, amount: stake };
  const fields = [useRolled(words.side, false), useRolled(words.strike, false), useRolled(words.date, false), useRolled(words.amount, false)];
  const ready = status === "ready";
  // Every way into the app carries the line on the paper: its side, strike (Pyth units) and date, as the API has them.
  const to = ready && sel !== null ? `/app?side=Above&k=${strikeOf(sel.exp, sel.j)}&d=${sel.exp.ts}` : "/app";
  useCue(ready, fields);
  const light: Light = ready ? "ready" : loading ? "off" : "stopped";

  return (
    <div className={`landing${empty ? " is-empty" : ""}`} aria-busy={loading}>
      <header className="lp-topbar hw-bar">
        <div className="top wrap">
          <span className="lp-brand">
            <span className="lp-brand__word display">lean paper</span>
          </span>
          <nav aria-label="Main">
            <Key href="/how" small plain lit={false} className="how" label="How it works" />
            <Key href={to} small plain lit={false} label="Open the app" />
          </nav>
        </div>
      </header>

      <main className="lpl-main">
        <div className="hero wrap">
          <div className="pitch">
            <h1 className="head">A prediction market on where BTC will be.</h1>
            <p className="lede text">Pick a price and a date on Solana. The payout is fixed before you sign, reserved the moment you do.</p>
            <p className="act note text-sm">Test money on Solana devnet.</p>
          </div>

          <Spike polled={tp} limit={3} more="/positions" className="tape--hero" />

          <figure className="papers" aria-label="The app: the sentence you sign">
            <Machine to={to} spot={spotS} readAt={spotAt} line={none} light={light} label={status === "closed" ? null : "Make this prediction"}>
              <p className={`lp-sentence sentence${v === null || loading ? " lp-sentence--pending" : ""}`}>
                I think BTC will be <Field to={to} r={fields[0]} v={words.side} name="Side" />{" "}
                <Field to={to} r={fields[1]} v={words.strike} ph={loading} name={v === null ? undefined : "Strike"} /> on{" "}
                <Field to={to} r={fields[2]} v={words.date} ph={loading} name={v === null ? undefined : "Date"} />. If I put{" "}
                <Field to={to} r={fields[3]} v={words.amount} name="Amount" /> I&nbsp;get{" "}
                <span className={`lp-mark${loading ? " ph" : ""}`}>{v === null ? "a payout" : v.a.get}</span>.
              </p>
              {v !== null && (
                <Items
                  items={[
                    { label: "Chance", value: F(`${v.a.ch} options market`), note: F(`priced at ${v.a.at}`) },
                    { label: "Pays", value: F(v.a.x) },
                    { label: "Fee", value: F(`${v.feePct} of the profit, ${v.a.fee}`) },
                  ]}
                />
              )}
            </Machine>
          </figure>
        </div>

        <section className="tapesec wrap" aria-label="Everyone's latest positions">
          <div className="in">
            <Spike polled={tp} limit={3} more="/positions" />
          </div>
        </section>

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
              <p>One Pyth BTC/USD print at {farExp === null ? "08:00\u00a0UTC" : atBoth(farExp.ts)} decides every position on the date.</p>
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
                  <caption className="label">
                    {F(v.date)}, settles {sel === null ? "08:00\u00a0UTC" : atBoth(sel.exp.ts)}. The options market's chance at each price.
                  </caption>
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
                <Link href={to} className="more text">
                  See all {F(v.count)} prices
                </Link>
              </>
            )}
          </div>
        </section>

        <section className="sec wrap" aria-labelledby="house-h">
          <h2 className="display-sm" id="house-h">
            {wBook === null ? "Every payout is reserved." : <>Every payout is reserved. Here is {F(`${wBook}'s`)}.</>}
          </h2>
          <div className="body">
            {v === null && <p className="text note">{none}</p>}
            {v !== null && sel !== null && m !== null ? (
              <Reserve m={m} exp={bookExp ?? sel.exp} date={bookExp === null ? v.date : dateShort(bookExp.ts)} readAt={mk.fetchedAt}>
                {bookExp !== null && <PayoutBook exp={bookExp} spot={spotS?.price ?? null} day={dateShort(bookExp.ts)} readAt={mk.fetchedAt} sourced={false} />}
              </Reserve>
            ) : (
              bookExp !== null && <PayoutBook exp={bookExp} spot={spotS?.price ?? null} day={dateShort(bookExp.ts)} readAt={mk.fetchedAt} />
            )}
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
              <p>No. It is test USDC on Solana devnet for now, free from the faucet in the wallet menu.</p>
            </details>
            <details>
              <summary className="sentence-sm">Do I need a wallet?</summary>
              <p>No. Use a guest key, made and kept in this browser. Phantom, Solflare and Backpack work too, set to Devnet.</p>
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
            <Plate className="lp-plate" keycap={{ label: "Make a prediction", lit: true, href: to }} />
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
          <a href="https://github.com/WolfurX/leanpaper" target="_blank" rel="noreferrer">
            Source
          </a>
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

/**
 * A value the app lets you change, on the shade of a field; its own box rolls inside it. It goes to the app. Its name is
 * the Bet screen's for the same field, the role word and then the value ("Strike $47,000"); a value still loading is
 * not read, and with no date open the words on the paper ("a price", "a date") are the name.
 */
function Field({ v, r, ph, to, name }: { v: string; r: RefObject<HTMLSpanElement | null>; ph?: boolean; to: string; name?: string }) {
  return (
    <Link href={to} className="lp-blank hw-field" ariaLabel={name === undefined ? undefined : ph ? name : `${name} ${v}`}>
      <span className={`lp-blank__v${ph ? " ph" : ""}`} ref={r}>
        {v}
      </span>
    </Link>
  );
}

/** The hero's printer: its glass reads the BTC price with Pyth and the price's own age, and the page's state line. */
function Machine({ to, spot, readAt, line, light, label, children }: { to: string; spot: Spot | null; readAt: number; line: string | null; light: Light; label: string | null; children: ReactNode }) {
  const now = useNow();
  return (
    <Printer
      light={light}
      display={
        spot === null
          ? { value: "BTC $00,000", source: "Pyth", age: "000 s ago", pending: true, line }
          : { value: `BTC ${price(spot.price)}`, source: "Pyth", age: ago(spot.age_s + Math.max(0, now - readAt) / 1000), line }
      }
      keycap={label === null ? undefined : { label, lit: light === "ready", href: to }}
    >
      {children}
    </Printer>
  );
}

const TICKS = Array.from({ length: 11 }, (_, i) => i);
/**
 * One level against its whole, as an instrument: a label line, a gauge, a foot line. The gauge is a well in the desk
 * with glass over it; behind the glass the level is lit for the share, in percent of the scale, over ticks at tenths.
 * At zero nothing is lit: the level is not drawn, so its light is not thrown on the glass either.
 */
function Gauge({ head, value, share, left, right }: { head: string; value: string; share: number; left: string; right: string }) {
  return (
    <div className="meter">
      <p className="meter__head text">
        <span>{head}</span>
        <span>{value}</span>
      </p>
      <Glass wellClassName="gauge" className="gauge__glass" over ariaHidden>
        <span className="gauge__scale">{share > 0 && <span className="gauge__level" style={{ width: `${share}%` }} />}</span>
        <span className="gauge__ticks">
          {TICKS.map((i) => (
            <i key={i} className={i % 5 === 0 ? "gauge__tick gauge__tick--major" : "gauge__tick"} style={{ left: `${i * 10}%` }} />
          ))}
        </span>
      </Glass>
      <p className="meter__foot text-sm">
        <span>{left}</span>
        <span>{right}</span>
      </p>
    </div>
  );
}

/**
 * The reserve, from the fields /api/market returns: the pool's reserved and free, and this date's exposure against its
 * cap; then the date's payout book (children), and the one source line of the read they all come from.
 */
function Reserve({ m, exp, date, readAt, children }: { m: Market; exp: ExpiryRow; date: string; readAt: number; children?: ReactNode }) {
  const now = useNow();
  const e = BigInt(m.pool.e);
  const share = e === 0n ? 0 : Number((BigInt(m.pool.r) * 10_000n) / e) / 100;
  return (
    <figure className="pay">
      <figcaption>What the house has set aside against open positions.</figcaption>
      <Gauge head="House pool" value={usd(m.pool.e)} share={share} left={`Reserved ${usd(m.pool.r)}`} right={`Free ${usd(m.pool.free)}`} />
      <Gauge
        head={`Reserved on ${date}`}
        value={usd(exp.exposure)}
        share={Number(exp.utilisation_ppm) / 10_000}
        left={`${pct(exp.utilisation_ppm, 1)} of the cap`}
        right={`Cap ${usd(m.caps.cap3)}`}
      />
      {children}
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
        s === undefined ? null : { label: "Last settlement", value: `${dateShort(s.ts)} at ${atBothSec(s.publish_time!)}, Pyth BTC/USD ${price(s.price!)}` },
        H === null ? null : { label: "Program", value: link(H.program.id) },
        H === null ? null : { label: "Vault", value: link(H.program.vault.key) },
      ]}
    />
  );
}
