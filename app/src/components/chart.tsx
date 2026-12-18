// Read-only chart from /api/history (SPEC 7.10), drawn as the system's PriceChart lit on a glass: Deribit's hourly
// closes for a week as a lit line, the strike as the canary line and the two zones to the expiry, lit hatching where it
// pays and dim dotting where it loses, each labelled in text so the zones are never colour-only. Under the plot the
// week's first day and the date's settle time, then the source line. Deribit's own last tick time is the age shown;
// there is no client clock in it. A label keeps to the plot: on a low plot (the Bet screen gives the chart the room
// that is left) one that would leave it stays at the edge, over its line. With history and no strike (nothing is
// offered on the line) the glass shows the price line alone; placeholders are for a chart still being read.
// On the Bet screen the glass stands in a monitor (hardware.tsx) behind the printer; elsewhere it is set in the desk.
import { useId } from "react";
import type { ReactNode, Ref } from "react";
import type { History, Side } from "../lib/api.ts";
import { atBoth, monthDay, price, timeLocal } from "../lib/format.ts";
import { Glass, Monitor } from "./hardware.tsx";
import { SourceLine } from "./paper.tsx";

/** Where the price line of a chart with no strike ends, in hundredths of the plot's width. */
const BARE_TO = 97;

export function Chart(p: {
  history: History | null;
  strike: bigint | null;
  endTs: string | null;
  side: Side;
  pays: string | null;
  lose: string;
  ends?: boolean;
  /** Stand the glass in a monitor (the Bet screen) instead of setting it in the desk. */
  housed?: boolean;
  /** The figure, for the printer in front of it: its paper moves the monitor (components/printer.tsx). */
  ref?: Ref<HTMLElement>;
  /**
   * A settled position: what it paid is decided, so there is no Pays and Lose; the settle print is marked (price and
   * publish time, null for a refund) and the axis runs over the position's own dates, from `from` to the settlement.
   */
  settled?: { price: bigint | null; ts: number | null; from: number };
}) {
  const id = `chart${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const done = p.settled ?? null;
  // a settled position's window: from a little before it opened to a little after it settled
  const h0 = p.history;
  const h =
    h0 === null || done === null || p.endTs === null
      ? h0
      : (() => {
          const lo = (done.from - 6 * 3600) * 1000;
          const hi = (Number(p.endTs) + 6 * 3600) * 1000;
          const keep = h0.ticks.flatMap((t, i) => (t >= lo && t <= hi ? [i] : []));
          return { ...h0, ticks: keep.map((i) => h0.ticks[i]), close: keep.map((i) => h0.close[i]) };
        })();
  const frame = (inner: ReactNode) => (
    <figure ref={p.ref} className={p.housed ? "lp-chart lp-chart--housed" : "lp-chart"}>
      {p.housed ? <Monitor glassClassName="lp-chart__glass">{inner}</Monitor> : <Glass className="lp-chart__glass">{inner}</Glass>}
    </figure>
  );
  if (done !== null && h !== null && h.ticks.length < 2 && p.strike !== null) {
    return frame(
      <>
        <p className="text-sm">The week of BTC prices shown here no longer reaches this date.</p>
        <SourceLine source={h.source} />
      </>,
    );
  }
  // An open line with no strike (no date is open, or the chosen date lists no price): the week's price line alone, to
  // its last close a little short of the glass's edge so the dot is whole. Nothing is offered, so nothing else is drawn.
  if (done === null && h !== null && h.ticks.length >= 2 && p.strike === null) {
    const t0 = h.ticks[0];
    const tLast = h.ticks[h.ticks.length - 1];
    const lo0 = Math.min(...h.close);
    const hi0 = Math.max(...h.close);
    const pad = (hi0 - lo0) * 0.18 || 1;
    const [lo, hi] = [lo0 - pad, hi0 + pad];
    const x = (t: number) => ((t - t0) / (tLast - t0)) * BARE_TO;
    const y = (v: number) => (1 - (v - lo) / (hi - lo)) * 100;
    return frame(
      <>
        <div className="lp-chart__plot" role="img" aria-label="BTC over one week">
          <svg className="lp-chart__layer lp-chart__layer--line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path className="lp-chart__line" d={h.ticks.map((t, i) => `${i === 0 ? "M" : "L"}${x(t).toFixed(2)} ${y(h.close[i]).toFixed(2)}`).join(" ")} vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="lp-chart__last" style={{ left: `${BARE_TO}%`, top: `${y(h.close[h.close.length - 1])}%` }} />
        </div>
        <div className="lp-chart__axis label" aria-hidden="true">
          <span>{monthDay(t0 / 1000)}</span>
        </div>
        <SourceLine source={h.source} age={`hourly closes to ${timeLocal(tLast / 1000)}`} />
      </>,
    );
  }
  if (h === null || h.ticks.length < 2 || p.strike === null) {
    return frame(
      <>
        <div className="lp-chart__plot" aria-hidden="true" />
        <div className="lp-chart__axis label ph" aria-hidden="true">
          <span>Oct 00</span>
          <span>Fri, Oct 00, 0:00 pm</span>
        </div>
        <SourceLine className="ph" source="Deribit BTC-PERPETUAL, hourly closes" />
      </>,
    );
  }
  const t0 = h.ticks[0];
  const tLast = h.ticks[h.ticks.length - 1];
  const tEnd = p.endTs === null ? tLast : Math.max(tLast, Number(p.endTs) * 1000);
  const k = Number(p.strike) / 1e8;
  const sv = done?.price === null || done?.price === undefined ? null : Number(done.price) / 1e8;
  const lo0 = Math.min(k, ...h.close, ...(sv === null ? [] : [sv]));
  const hi0 = Math.max(k, ...h.close, ...(sv === null ? [] : [sv]));
  const pad = (hi0 - lo0) * 0.18 || 1;
  const [lo, hi] = [lo0 - pad, hi0 + pad];
  const x = (t: number) => ((t - t0) / (tEnd - t0)) * 100;
  const y = (v: number) => (1 - (v - lo) / (hi - lo)) * 100;
  const path = h.ticks.map((t, i) => `${i === 0 ? "M" : "L"}${x(t).toFixed(2)} ${y(h.close[i]).toFixed(2)}`).join(" ");
  const yk = y(k);
  // a settled chart has no zones ahead: the history runs to its settlement
  const zx = done !== null ? 100 : x(tLast);
  const above = p.side === "Above";
  const up = above ? p.pays : p.lose;
  const down = above ? p.lose : p.pays;
  const paysFill = `url(#${id}-pays)`;
  const loseFill = `url(#${id}-lose)`;
  const ex = p.endTs === null ? null : x(Number(p.endTs) * 1000);
  const edge = tEnd / 1000;
  return frame(
    <>
      <div className="lp-chart__plot" role="img" aria-label={`BTC over one week with the goal at ${price(p.strike)}`}>
        {zx < 100 && (
          <>
            <svg className="lp-chart__layer" aria-hidden="true">
              <defs>
                <pattern id={`${id}-pays`} width="8" height="8" patternUnits="userSpaceOnUse">
                  <path className="lp-chart__hatch" d="M-2 2 L2 -2 M0 8 L8 0 M6 10 L10 6" />
                </pattern>
                <pattern id={`${id}-lose`} width="8" height="8" patternUnits="userSpaceOnUse">
                  <rect className="lp-chart__dot" x="3" y="3" width="2" height="2" />
                </pattern>
              </defs>
              <rect x={`${zx}%`} y="0" width={`${100 - zx}%`} height={`${yk}%`} fill={above ? paysFill : loseFill} />
              <rect x={`${zx}%`} y={`${yk}%`} width={`${100 - zx}%`} height={`${100 - yk}%`} fill={above ? loseFill : paysFill} />
            </svg>
            <div className="lp-chart__now" style={{ left: `${zx}%` }} />
          </>
        )}
        <svg className="lp-chart__layer lp-chart__layer--line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path className="lp-chart__line" d={path} vectorEffect="non-scaling-stroke" />
        </svg>
        {done === null && <div className="lp-chart__last" style={{ left: `${zx}%`, top: `${y(h.close[h.close.length - 1])}%` }} />}
        {done !== null && sv !== null && done.ts !== null && (
          <>
            <div className="lp-chart__last" style={{ left: `${x(done.ts * 1000)}%`, top: `${y(sv)}%` }} />
            <span
              className="lp-chart__tag label"
              style={{ right: `calc(${100 - x(done.ts * 1000)}% + 8px)`, [y(sv) > 50 ? "bottom" : "top"]: y(sv) > 50 ? `calc(${100 - y(sv)}% + 6px)` : `calc(${y(sv)}% + 6px)` }}
            >
              Settled {price(done.price!)}
            </span>
          </>
        )}
        <div className="lp-chart__strike" style={{ top: `${yk}%` }} />
        <span className="lp-chart__tag lp-chart__tag--strike label" style={{ left: 0, bottom: `min(calc(${100 - yk}% + 5px), calc(100% - 1rem))` }}>
          {price(p.strike)}
        </span>
        {zx < 100 && up !== null && (
          <span className={`lp-chart__tag label lp-chart__tag--${above ? "pays" : "lose"}`} style={{ right: 0, bottom: `min(calc(${100 - yk}% + 5px), calc(100% - 1rem))` }}>
            {up}
          </span>
        )}
        {zx < 100 && down !== null && (
          <span className={`lp-chart__tag label lp-chart__tag--${above ? "lose" : "pays"}`} style={{ right: 0, top: `min(calc(${yk}% + 6px), calc(100% - 1rem))` }}>
            {down}
          </span>
        )}
        {p.ends && ex !== null && ex >= 0 && ex <= 100 && (
          <>
            <div className="lp-chart__end" style={{ left: `${ex}%` }} />
            <span className="lp-chart__tag lp-chart__tag--lose label" style={{ right: `calc(${100 - ex}% + 4px)`, [yk > 50 ? "top" : "bottom"]: 0 }}>
              Ends
            </span>
          </>
        )}
      </div>
      <div className="lp-chart__axis label" aria-hidden="true">
        <span>{monthDay(t0 / 1000)}</span>
        <span>{done !== null && done.ts !== null ? `${monthDay(done.ts)}, ${atBoth(done.ts)}` : `${monthDay(edge)}, ${atBoth(edge)}`}</span>
      </div>
      <SourceLine source={h.source} age={`hourly closes to ${timeLocal(tLast / 1000)}`} />
    </>,
  );
}
