// Section 3 of the landing: what happens to $10 between signing and payout, told as one chart lit on the glass of the
// Bet screen's monitor (hardware.tsx), larger. The past is the real BTC history (/api/history) ending at the price now;
// the strike is the one canary line; the date's 08:00 UTC print is the vertical line where only one price decides.
// Between now and the date nothing is drawn as data: the two dashed endings are drawings, not prices, and two latching
// keys on the monitor pick which one is lit. Three captions are engraved in the bezel under the same time axis. Every
// figure is the quote's, passed in by the landing.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { history as getHistory, useNow } from "../lib/api.ts";
import type { History } from "../lib/api.ts";
import { age, atBoth, old, price, timeLocal } from "../lib/format.ts";
import { Key, Monitor } from "../components/hardware.tsx";
import { SourceLine } from "../components/paper.tsx";

export type StoryData = {
  weekday: string;
  expTs: number;
  nowTs: number;
  strike: bigint;
  spot: bigint;
  spotAge: number;
  payout: string;
  stake: string;
  lean: string | null;
  curveAge: string | null;
  readAt: number;
};

// Local dates and times first, UTC once in brackets where the settle time is named.
const dowFmt = new Intl.DateTimeFormat("en-US", { weekday: "short" });
const mdFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const when = (ts: number) => new Date(ts * 1000);
/** The viewer's local calendar day of ts, as a count of days, and the noon of a day so counted. */
const dayOf = (ts: number) => {
  const d = when(ts);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
};
const noonOf = (day: number) => {
  const u = new Date(day * 86_400_000);
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), 12).getTime() / 1000;
};
const ADV = 8.4; // advance of a 12 px character in the face at its widest axis
const LH = 16;
const T = 34; // the band above the plot holds the date's label
const B = 30; // the band under it holds the axis labels

type Box = { x0: number; y0: number; x1: number; y1: number };
const hit = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const tag = (x: number, y: number, s: string, end = false): Box => {
  const w = s.length * ADV + 8;
  const x0 = end ? x - w + 4 : x - 4;
  return { x0, x1: x0 + w, y0: y - 12, y1: y + 5 };
};
function wrap(text: string, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const w of text.split(" ")) {
    if (line !== "" && line.length + 1 + w.length > max) {
      out.push(line);
      line = w;
    } else line = line === "" ? w : `${line} ${w}`;
  }
  return line === "" ? out : [...out, line];
}
function gridValues(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 3;
  const st = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000].find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / st) * st; v <= hi; v += st) out.push(v);
  return out;
}

/** Everything the chart and its captions place, from the measured width. */
function geo(W: number, d: StoryData, h: History) {
  const H = W < 560 ? 300 : 380;
  const t0 = h.ticks[0];
  const tNow = Math.max(h.ticks[h.ticks.length - 1], d.nowTs * 1000);
  const tExp = d.expTs * 1000;
  const tEnd = tExp + (tExp - t0) * 0.05;
  const K = Number(d.strike) / 1e8;
  const S = Number(d.spot) / 1e8;
  const lo0 = Math.min(K, S, ...h.close);
  const hi0 = Math.max(K, S, ...h.close);
  const pad = (hi0 - lo0) * 0.14 || 1;
  const lo = lo0 - pad;
  const hi = hi0 + pad;
  const x = (t: number) => Math.round(((t - t0) / (tEnd - t0)) * W * 10) / 10;
  const y = (v: number) => Math.round((T + ((hi - v) / (hi - lo)) * (H - T - B)) * 10) / 10;
  const xNow = x(tNow);
  const xExp = x(tExp);
  const yK = y(K);
  const yNow = y(S);
  const axisY = H - B;
  const max = Math.max(17, Math.floor((xExp - 16 - xNow) / ADV)); // the text stays right of the now tick, clear of the history
  const right = [`Paid ${d.payout}`];
  const wrong = [...wrap(`Lost. The ${d.stake} stays with the house.`, max), ...(d.lean === null ? [] : wrap(`You earn ${d.lean} LEAN.`, max))];
  const widest = (ls: string[]) => Math.max(...ls.map((l) => l.length)) * ADV;
  const gapPx = W < 560 ? 36 : 56;
  const yR = Math.max(Math.min(yK, yNow) - gapPx, T + 22 + (right.length - 1) * LH);
  const yW = Math.min(Math.max(yK, yNow) + gapPx, axisY - 26 - (wrong.length - 1) * LH - 8);
  const rBox: Box = { x0: xExp - 10 - widest(right) - 4, x1: xExp - 6, y0: yR - 10 - (right.length - 1) * LH - 12, y1: yR - 5 };
  const wBox: Box = { x0: xExp - 10 - widest(wrong) - 4, x1: xExp - 6, y0: yW + 10, y1: yW + 22 + (wrong.length - 1) * LH + 5 };
  const strikeText = `above ${price(d.strike)}`;
  const kBox = tag(4, yK - 8, strikeText);
  const grid = gridValues(lo, hi)
    .map((v) => ({ v, y: y(v), s: price(BigInt(Math.round(v)) * 100_000_000n) }))
    .filter((g) => ![kBox, rBox, wBox].some((b) => hit(tag(4, g.y - 5, g.s), b)) && g.y > T + 4 && g.y < axisY - 4);
  const pts = h.ticks.map((t, i) => `${i === 0 ? "M" : "L"}${x(t)} ${y(h.close[i])}`).join(" ") + ` L${xNow} ${yNow}`;
  const curve = (yd: number) => {
    const dx = xExp - xNow;
    return `M${xNow} ${yNow} C${xNow + dx * 0.55} ${yNow} ${xExp - dx * 0.45} ${yd} ${xExp} ${yd}`;
  };
  return { H, t0, tNow, xNow, xExp, yK, yNow, axisY, right, wrong, rBox, wBox, yR, yW, strikeText, grid, pts, cR: curve(yR), cW: curve(yW) };
}

export function Story({ data, loading, none }: { data: StoryData | null; loading: boolean; none: string | null }) {
  const now = useNow();
  const [hist, setHist] = useState<History | null>(null);
  const [bad, setBad] = useState(false);
  const [end, setEnd] = useState<"right" | "wrong">("right");
  const [say, setSay] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);

  useEffect(() => {
    let live = true;
    getHistory().then((h) => live && setHist(h), () => live && setBad(true));
    return () => {
      live = false;
    };
  }, []);
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null) return;
    const set = () => setW(Math.round(el.clientWidth));
    set();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, [data === null]);

  const head = data === null ? "What happens to $10 between now and the date" : `What happens to ${data.stake} between now and ${data.weekday}`;
  const ready = data !== null && hist !== null && hist.ticks.length >= 2;
  const g = ready ? geo(W, data, hist) : null;
  const choose = (e: "right" | "wrong") => {
    if (data === null || e === end) return;
    setEnd(e);
    setSay(
      e === "right"
        ? `Paid ${data.payout}.`
        : `Lost. The ${data.stake} stays with the house.${data.lean === null ? "" : ` You earn ${data.lean} LEAN.`}`,
    );
  };

  if (data === null && !loading) {
    return (
      <section className="story wrap" aria-labelledby="story-h">
        <div className="in">
          <h2 className="display-sm" id="story-h">
            {head}
          </h2>
          <p className="text note">{none}</p>
        </div>
      </section>
    );
  }

  const strike = data === null ? "$00,000" : price(data.strike);
  const dNow = data === null ? 0 : dayOf(data.nowTs);
  const dExp = data === null ? 0 : dayOf(data.expTs);
  const gap =
    data === null ? "Sun to Thu"
    : dExp - dNow < 2 ? "Until then"
    : dExp - dNow === 2 ? dowFmt.format(when(noonOf(dNow + 1)))
    : `${dowFmt.format(when(noonOf(dNow + 1)))} to ${dowFmt.format(when(noonOf(dExp - 1)))}`;
  const ph = (c: string) => (data === null ? <span className="ph">{c}</span> : c);
  const wide = W >= 1000 && g !== null;
  const cols = wide ? { gridTemplateColumns: `${Math.round(g.xNow)}px minmax(0, 1fr) 250px` } : undefined;
  const payout = data === null ? "$00.00" : data.payout;
  const elapsed = data === null ? 0 : Math.max(0, now - data.readAt) / 1000;

  return (
    <section className="story wrap" aria-labelledby="story-h">
      <div className="in">
        <h2 className="display-sm" id="story-h">
          {head}
        </h2>
        <p className="legend text-sm note">Two ways it can end. They are drawings, not prices.</p>
        <p className="sr" aria-live="polite">
          {say}
        </p>
        <Monitor
          className="story__monitor"
          glassClassName="story__glass"
          controls={
            <div className="switch" role="group" aria-label={data === null ? "Where BTC prints" : `Where BTC prints on ${data.weekday}`}>
              <Key small plain lit={false} down={end === "right"} onClick={() => choose("right")} label={<>If BTC is {ph(strike)} or more</>} />
              <Key small plain lit={false} down={end === "wrong"} onClick={() => choose("wrong")} label={<>If BTC is under {ph(strike)}</>} />
            </div>
          }
          foot={
            <div className={wide ? "caps wide" : "caps"} style={cols}>
              <p className="cap cap--now">
                <span className="label hw-engraved-quiet">
                  {data === null ? <span className="ph">Sat 0:00 pm, now</span> : `${dowFmt.format(when(data.nowTs))} ${timeLocal(data.nowTs)}, now`}
                </span>
                <span className="sentence-sm hw-engraved">You sign. {ph(payout)} is reserved in the same transaction.</span>
              </p>
              <p className="cap cap--gap">
                <span className="label hw-engraved-quiet">{ph(gap)}</span>
                <span className="sentence-sm hw-engraved">BTC moves. The {ph(payout)} stays reserved.</span>
              </p>
              <p className="cap cap--date">
                <span className="label hw-engraved-quiet">
                  {data === null ? <span className="ph">Tue 0:00 pm (08:00 UTC)</span> : `${dowFmt.format(when(data.expTs))} ${atBoth(data.expTs)}`}
                </span>
                <span className="sentence-sm hw-engraved">One Pyth price decides. Paid by about {data === null ? ph("0:00 pm (08:20 UTC)") : atBoth(data.expTs + 20 * 60)}.</span>
              </p>
            </div>
          }
        >
          <div className="chart" ref={box}>
            {g === null || data === null ? (
              bad ? (
                <p className="text note">The price history could not be loaded. Try again in a minute.</p>
              ) : (
                <div className="chart-ph" aria-hidden="true" />
              )
            ) : (
              <svg
                width={W}
                height={g.H}
                viewBox={`0 0 ${W} ${g.H}`}
                role="img"
                aria-label={`BTC over the last week up to ${price(data.spot)} now, the strike at ${strike}, and the Pyth print at ${atBoth(data.expTs)} on ${dowFmt.format(when(data.expTs))}, ${mdFmt.format(when(data.expTs))} that decides it. Right pays ${data.payout}, wrong loses ${data.stake}.`}
              >
                {g.grid.map((l) => (
                  <line key={l.v} className="st-grid" x1="0" x2={W} y1={l.y} y2={l.y} />
                ))}
                <line className="st-axis" x1="0" x2={W} y1={g.axisY} y2={g.axisY} />
                <path className="st-line" d={g.pts} />
                {g.grid.map((l) => (
                  <g key={l.v}>
                    <rect className="st-tag" x={tag(4, l.y - 5, l.s).x0} y={l.y - 17} width={l.s.length * ADV + 8} height="17" />
                    <text x="4" y={l.y - 5}>
                      {l.s}
                    </text>
                  </g>
                ))}
                <line className="st-vline" x1={g.xExp} x2={g.xExp} y1={T - 8} y2={g.axisY} />
                <text className="st-lead" x={g.xExp - 6} y="16" textAnchor="end">
                  {dowFmt.format(when(data.expTs))} {atBoth(data.expTs)}
                </text>
                <line className="st-axis" x1={g.xNow} x2={g.xNow} y1={g.axisY} y2={g.axisY + 6} />
                <line className="st-axis" x1={g.xExp} x2={g.xExp} y1={g.axisY} y2={g.axisY + 6} />
                <circle className="st-dot" cx={g.xNow} cy={g.yNow} r="4" />
                <g className={end === "right" ? "st-end" : "st-end dim"}>
                  <path className="st-curve" d={g.cR} />
                  <circle className="st-dot" cx={g.xExp} cy={g.yR} r="4" />
                </g>
                <g className={end === "wrong" ? "st-end" : "st-end dim"}>
                  <path className="st-curve" d={g.cW} />
                  <circle className="st-dot" cx={g.xExp} cy={g.yW} r="4" />
                </g>
                <line className="st-strike" x1="0" x2={W} y1={g.yK} y2={g.yK} />
                <rect className="st-tag" x={tag(4, g.yK - 8, g.strikeText).x0} y={g.yK - 20} width={g.strikeText.length * ADV + 8} height="17" />
                <text className="st-lead st-canary" x="4" y={g.yK - 8}>
                  {g.strikeText}
                </text>
                <rect className="st-tag" x={(end === "right" ? g.rBox : g.wBox).x0} y={(end === "right" ? g.rBox : g.wBox).y0} width={(end === "right" ? g.rBox : g.wBox).x1 - (end === "right" ? g.rBox : g.wBox).x0} height={(end === "right" ? g.rBox : g.wBox).y1 - (end === "right" ? g.rBox : g.wBox).y0} />
                {end === "right"
                  ? g.right.map((l, i) => (
                      <text key={l} className="st-won" x={g.xExp - 10} y={g.yR - 10 - (g.right.length - 1 - i) * LH} textAnchor="end">
                        {l}
                      </text>
                    ))
                  : g.wrong.map((l, i) => (
                      <text key={l} className="st-lost" x={g.xExp - 10} y={g.yW + 22 + i * LH} textAnchor="end">
                        {l}
                      </text>
                    ))}
                <text x="0" y={g.axisY + 22}>
                  {mdFmt.format(when(g.t0 / 1000))}
                </text>
                <text x={g.xNow} y={g.axisY + 22} textAnchor="middle">
                  now
                </text>
              </svg>
            )}
          </div>
          {hist !== null && hist.ticks.length >= 2 ? (
            <SourceLine source={`${hist.source}, hourly closes`} age={`${mdFmt.format(when(hist.ticks[0] / 1000))} to ${timeLocal(hist.ticks[hist.ticks.length - 1] / 1000)}`} />
          ) : (
            <SourceLine className="ph" source="Deribit BTC-PERPETUAL, hourly closes" />
          )}
        </Monitor>
        {data === null ? (
          <SourceLine className="ph" value="BTC $00,000" source="Pyth" age="000 s ago" />
        ) : (
          <>
            <SourceLine value={`BTC ${price(data.spot)}`} source="Pyth" age={age(data.spotAge + elapsed)} />
            {data.curveAge !== null && <SourceLine source="Payout from the quote, options curve" age={old(Number(data.curveAge) + elapsed)} />}
          </>
        )}
      </div>
    </section>
  );
}
