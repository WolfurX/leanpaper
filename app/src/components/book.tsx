// The house's payout book for one date (/api/market's liab and premiums, lib/book.ts): what the house pays at 08:00 UTC
// for every price BTC could print, as a step chart lit behind a glass set in the desk. Bars per band of equal payout,
// the step line over them, the stakes taken in as a dashed level, the worst case as a level, the reserve the chain booked
// (`exposure`) as the canary hatch above the stakes, BTC now as a line. A tap on a bar or the slider picks a band and the
// readout under the chart says what the house pays there. With no position on the date: the frame and one plain line.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { ExpiryRow } from "../lib/api.ts";
import { book, bandOf } from "../lib/book.ts";
import type { Band, Book } from "../lib/book.ts";
import { age, atBoth, price, usd } from "../lib/format.ts";
import { useNow } from "../lib/api.ts";
import { Glass } from "./hardware.tsx";
import { SourceLine } from "./paper.tsx";
import "../instruments.css";

const r1 = (v: number) => Math.round(v * 10) / 10;
const dollars = (pyth: bigint) => Number(pyth) / 1e8;
const cents = (micro: bigint) => Number(micro) / 1e6;
const ADV = 8.4; // the face's advance at 12 px and wdth 100 (8.2 px measured), a little over, for the tags behind labels

/** The date whose book is worth showing first: the one that has taken the most in stakes; `fallback` when none has any. */
export function busiest(expiries: ExpiryRow[], fallback: ExpiryRow | null): ExpiryRow | null {
  const top = expiries.reduce<ExpiryRow | null>((a, e) => (BigInt(e.premiums ?? "0") > BigInt(a?.premiums ?? "0") ? e : a), null);
  return top ?? fallback;
}

export function bandText(b: Band): string {
  if (b.lo === null && b.hi === null) return "anywhere";
  if (b.lo === null) return `below ${price(b.hi!)}`;
  if (b.hi === null) return `at ${price(b.lo)} or above`;
  return `from ${price(b.lo)} to under ${price(b.hi)}`;
}

/** A round step for an axis: 1, 2 or 5 times a power of ten, at least `raw`. */
function nice(raw: number): number {
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}

type Label = { s: string; cls: string; size: number; adv: number; spots: [number, number, boolean][] };
type Box = { l: number; r: number; t: number; b: number };

/**
 * Labels on tags of the glass, so lines under them do not cross the words. Each takes the first of its spots (x, y
 * baseline, anchored at its end) whose box lies inside the plot (`area`) and clear of the labels placed before it, else
 * its first spot.
 */
function place(labels: Label[], taken: Box[], area: Box): ReactNode[] {
  const out: ReactNode[] = [];
  for (const lb of labels) {
    const w = Math.ceil(lb.s.length * lb.adv) + 8;
    const boxOf = ([x, y, end]: [number, number, boolean]): Box => ({ l: end ? x - w + 4 : x - 4, r: end ? x + 4 : x - 4 + w, t: y - lb.size, b: y + 6 });
    const hit = (a: Box) => a.l < area.l || a.r > area.r || a.t < area.t || a.b > area.b || taken.some((o) => a.l < o.r && o.l < a.r && a.t < o.b && o.t < a.b);
    const spot = lb.spots.find((p) => !hit(boxOf(p))) ?? lb.spots[0];
    const bx = boxOf(spot);
    taken.push(bx);
    out.push(
      <g key={`${lb.cls}${lb.s}`}>
        <rect className="bk-tag" x={bx.l} y={bx.t} width={w} height={lb.size + 6} />
        <text className={lb.cls} x={spot[0]} y={spot[1]} textAnchor={spot[2] ? "end" : undefined}>
          {lb.s}
        </text>
      </g>,
    );
  }
  return out;
}

function Chart({ bk, sel, spot, day, at, width, onPick }: { bk: Book; sel: number; spot: bigint | null; day: string; at: string; width: number; onPick: (i: number) => void }) {
  const W = width;
  const small = W < 520;
  const XT = `BTC/USD at ${at},`;
  const R = 6;
  const T = 44;
  // the price axis: every bound the bands have, BTC now, and a margin either side
  const edges = bk.bands.flatMap((b) => [b.lo, b.hi]).filter((v): v is bigint => v !== null).map(dollars);
  const now = spot === null ? null : dollars(spot);
  const pts = now === null ? edges : [...edges, now];
  const mid = pts.length === 0 ? 0 : (Math.min(...pts) + Math.max(...pts)) / 2;
  const span = pts.length < 2 ? Math.max(mid * 0.08, 1) : Math.max(...pts) - Math.min(...pts);
  const X0 = (pts.length === 0 ? 0 : Math.min(...pts)) - Math.max(span * 0.14, mid * 0.006);
  const X1 = (pts.length === 0 ? 1 : Math.max(...pts)) + Math.max(span * 0.14, mid * 0.006);
  const x = (v: number) => r1(L + ((v - X0) / (X1 - X0)) * (W - L - R));
  // the payout axis, in dollars, from 0 to a round top over the worst case and the reserve
  const top = Math.max(cents(bk.worst), cents(bk.premiums + bk.exposure), cents(bk.premiums), 1);
  const yStep = Math.max(1, nice(top / 4));
  const YMAX = Math.ceil((top * 1.08) / yStep) * yStep;
  // the left margin holds the longest payout label
  const yLabels: number[] = [];
  for (let v = 0; !bk.empty && v <= YMAX + 1e-9; v += yStep) yLabels.push(v);
  const yText = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
  const L = Math.max(52, Math.ceil(Math.max(0, ...yLabels.map((v) => yText(v).length)) * ADV) + 12);
  // the axis title, wrapped at words to the room right of the left margin: one line where it fits, else two or three
  const room = Math.max(8, Math.floor((W - L) / ADV));
  const xt: string[] = [];
  for (const word of `${XT} ${day}`.split(" ")) {
    const last = xt[xt.length - 1];
    if (last !== undefined && last.length + 1 + word.length <= room) xt[xt.length - 1] = `${last} ${word}`;
    else xt.push(word);
  }
  const extra = (xt.length - 1) * 16;
  const H = (small ? 300 : 360) + extra;
  const B = 50 + extra;
  const y =(v: number) => r1(T + ((YMAX - v) / YMAX) * (H - T - B));
  const y0 = y(0);
  const out: ReactNode[] = [];

  // with nothing booked the frame has no scale to read: the axes, the price ticks and one line
  for (const v of yLabels) {
    if (v > 0) out.push(<line key={`g${v}`} className="bk-grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} />);
    out.push(
      <text key={`yl${v}`} x={L - 8} y={y(v) + 4} textAnchor="end">
        {yText(v)}
      </text>,
    );
  }
  out.push(
    <text key="yt" x={0} y={14}>
      House pays
    </text>,
  );

  // x ticks every round step that leaves room for a label
  const xStep = nice(((X1 - X0) * 68) / (W - L - R));
  const ticks: number[] = [];
  for (let k = Math.ceil(X0 / xStep) * xStep; k <= X1; k += xStep) ticks.push(k);

  if (!bk.empty) {
    let path = "";
    let pick: ReactNode = null;
    bk.bands.forEach((b, i) => {
      const a = x(b.lo === null ? X0 : dollars(b.lo));
      const z = x(b.hi === null ? X1 : dollars(b.hi));
      const t = y(cents(b.pays));
      out.push(<rect key={`b${i}`} className={i === sel ? "bk-bar on" : "bk-bar"} x={a} y={t} width={r1(z - a)} height={r1(y0 - t)} />);
      path += `${i === 0 ? `M${a} ` : "V"}${t}H${z}`;
      if (i === sel) pick = <rect key="pick" className="bk-pick" x={a} y={t} width={r1(z - a)} height={Math.max(r1(y0 - t), 1)} />;
    });
    const yS = y(cents(bk.premiums));
    const yW = y(cents(bk.worst));
    const yR = y(cents(bk.premiums + bk.exposure));
    if (bk.exposure > 0n) out.push(<rect key="hatch" x={L} y={yR} width={W - R - L} height={r1(yS - yR)} fill="url(#bk-hatch)" />);
    out.push(<path key="step" className="bk-step" d={path} />);
    out.push(<line key="ax" className="bk-axis" x1={L} x2={W - R} y1={y0} y2={y0} />);
    out.push(<line key="ls" className="bk-level dash" x1={L} x2={W - R} y1={yS} y2={yS} />);
    out.push(<line key="lw" className="bk-level" x1={L} x2={W - R} y1={yW} y2={yW} />);
    out.push(pick);
    // the reserve's brace at the left with its figure inside the hatch when it fits, the stakes under or over their
    // line, the worst case at the right; each label takes the first clear spot
    const bx = L + (small ? 10 : 18);
    const lx = bk.exposure > 0n ? bx + 10 : L + 6;
    const rx = W - R - 4;
    const labels: Label[] = [
      { s: `Worst case ${usd(bk.worst)}`, cls: "on", size: 12, adv: ADV, spots: [[rx, yW - 7, true], [rx, yW + 18, true], [lx, yW - 7, false], [lx, yW + 18, false]] },
    ];
    if (bk.exposure > 0n) {
      out.push(<path key="brace" className="bk-brace" d={`M${bx - 4} ${yR}H${bx + 4}M${bx} ${yR}V${yS}M${bx - 4} ${yS}H${bx + 4}`} />);
      const res = `${usd(bk.exposure)} reserved`;
      const inside: [number, number, boolean][] = yS - yR >= 44 ? [[lx, yR + 21, false]] : [];
      labels.push({ s: res, cls: "res", size: 15, adv: 9.2, spots: [...inside, [lx, yR - 8, false], [rx, yR - 8, true], [lx, yR - 30, false], [rx, yR - 30, true]] });
    }
    labels.push({
      s: `Stakes taken in ${usd(bk.premiums)}`,
      cls: "on",
      size: 12,
      adv: ADV,
      spots: [[lx, yS - 7, false], [rx, yS - 7, true], [lx, yS + 18, false], [rx, yS + 18, true]],
    });
    out.push(...place(labels, [], { l: 0, r: W, t: 22, b: y0 + 1 }));
  } else {
    out.push(<line key="ax" className="bk-axis" x1={L} x2={W - R} y1={y0} y2={y0} />);
    // one plain line, set on two where the plot is narrow (13 px at wdth 85 is about 8.6 px a character)
    const none = `No position is open on ${day}.`;
    const cx = L + (W - L - R) / 2;
    out.push(
      none.length * 8.8 > W - L - R ? (
        <text key="none" className="bk-none" x={cx} y={r1((T + y0) / 2 - 8)} textAnchor="middle">
          <tspan x={cx}>No position is open</tspan>
          <tspan x={cx} dy={18}>{`on ${day}.`}</tspan>
        </text>
      ) : (
        <text key="none" className="bk-none" x={cx} y={r1((T + y0) / 2)} textAnchor="middle">
          {none}
        </text>
      ),
    );
  }

  if (now !== null) {
    const nx = Math.min(Math.max(x(now), L), W - R);
    const label = `BTC now ${price(spot!)}`;
    const half = (label.length * ADV) / 2;
    const lx = Math.min(Math.max(nx, 10 * ADV + 12 + half), W - R - half);
    out.push(<line key="now" className="bk-now" x1={nx} x2={nx} y1={22} y2={y0} />);
    out.push(
      <text key="nowl" className="on" x={lx} y={14} textAnchor="middle">
        {label}
      </text>,
    );
  }

  for (const k of ticks.filter((k) => x(k) + 30 <= W && x(k) - 30 >= L - 24)) {
    out.push(<line key={`t${k}`} className="bk-axis" x1={x(k)} x2={x(k)} y1={y0} y2={y0 + 6} />);
    out.push(
      <text key={`tl${k}`} x={x(k)} y={y0 + 21} textAnchor="middle">
        {price(BigInt(Math.round(k * 1e8)))}
      </text>,
    );
  }
  out.push(
    <text key="xt" x={L} y={H - 6 - extra}>
      {xt.map((line, i) => (
        <tspan key={i} x={L} dy={i === 0 ? 0 : 16}>
          {line}
        </tspan>
      ))}
    </text>,
  );

  if (!bk.empty) {
    bk.bands.forEach((b, i) => {
      const a = x(b.lo === null ? X0 : dollars(b.lo));
      const z = x(b.hi === null ? X1 : dollars(b.hi));
      out.push(<rect key={`h${i}`} className="bk-hit" data-i={i} x={a} y={T} width={r1(z - a)} height={r1(y0 - T + 8)} onClick={() => onPick(i)} />);
    });
  }

  const label = bk.empty
    ? `Step chart of what the house pays at ${at} on ${day}: no position is open.`
    : `Step chart of what the house pays at ${at} on ${day} by where BTC prints, at most ${usd(bk.worst)}, against ${usd(bk.premiums)} of stakes taken in`;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      <defs>
        <pattern id="bk-hatch" width="8" height="8" patternUnits="userSpaceOnUse">
          <path className="bk-hatch" d="M-2 2 L2 -2 M0 8 L8 0 M6 10 L10 6" />
        </pattern>
      </defs>
      {out}
    </svg>
  );
}

type BookProps = { exp: ExpiryRow; spot: string | null; day: string; readAt: number; sourced?: boolean };

/**
 * The book of `exp` on its glass: `day` names the date as the page does, `readAt` is when /api/market was read. `sourced`
 * false leaves the source line to the page, where one right above already names the same read. Nothing is drawn when
 * /api/market does not carry the book (a Worker deployed before it).
 */
export function PayoutBook(p: BookProps) {
  const { liab, premiums } = p.exp;
  if (liab === undefined || premiums === undefined) return null;
  return <Instrument {...p} bk={book(liab, premiums, p.exp.exposure, p.exp.base, p.exp.step)} />;
}

function Instrument({ exp, spot, day, readAt, sourced = true, bk }: BookProps & { bk: Book }) {
  const now = useNow();
  const spotU = spot === null ? null : BigInt(spot);
  const [picked, setPicked] = useState<{ ts: string; i: number } | null>(null);
  const sel = Math.min(picked !== null && picked.ts === exp.ts ? picked.i : spotU === null ? 0 : bandOf(bk, spotU), bk.bands.length - 1);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (box.current !== null) setWidth(box.current.clientWidth);
  }, []);
  useEffect(() => {
    const el = box.current;
    if (el === null) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const b = bk.bands[sel];
  const said = `If BTC settles ${bandText(b)}, the house pays ${usd(b.pays)}.`;
  const pick = (i: number) => setPicked({ ts: exp.ts, i });
  const at = atBoth(exp.ts);
  return (
    <figure className="book">
      <figcaption className="text">
        What the house pays at {at} on {day}, by where BTC prints.
      </figcaption>
      <Glass className="book__glass">
        <div className="book__plot" ref={box}>
          {width > 0 && <Chart bk={bk} sel={sel} spot={spotU} day={day} at={at} width={width} onPick={pick} />}
        </div>
        {!bk.empty && (
          <p className="book__read sentence-sm" aria-live="polite">
            {said}
          </p>
        )}
      </Glass>
      {!bk.empty && (
        <p className="book__cover text">
          Worst case {usd(bk.worst)} is covered by {usd(bk.premiums)} of stakes taken in
          {bk.exposure > 0n ? ` and ${usd(bk.exposure)} reserved` : ""}.
        </p>
      )}
      {!bk.empty && bk.bands.length > 1 && (
        <input
          type="range"
          className="hw-slider"
          min={0}
          max={bk.bands.length - 1}
          step={1}
          value={sel}
          aria-label="Where BTC settles"
          aria-valuetext={said}
          onChange={(e) => pick(Number(e.target.value))}
        />
      )}
      {sourced && <SourceLine source="Read from the chain through /api/market" age={age(Math.max(0, now - readAt) / 1000)} />}
    </figure>
  );
}
