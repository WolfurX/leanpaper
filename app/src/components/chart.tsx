// Read-only chart from /api/history (SPEC 7.10), drawn as the system's PriceChart: Deribit's hourly closes for a
// week, the dashed goal line at the strike and the two zones to the expiry, hatched where it pays and dotted where it
// loses, each labelled in text so the zones are never colour-only. Deribit's own last tick time is the age shown;
// there is no client clock in it. A label keeps to the plot: on a low plot (the Bet screen gives the chart the room that
// is left) one that would leave it stays at the edge, over its line.
import { useId } from "react";
import type { History, Side } from "../lib/api.ts";
import { dateShort, monthDay, price, timeLocal } from "../lib/format.ts";
import { SourceLine } from "./paper.tsx";

export function Chart(p: { history: History | null; strike: bigint | null; endTs: string | null; side: Side; pays: string | null; lose: string; ends?: boolean }) {
  const id = `chart${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const h = p.history;
  if (h === null || h.ticks.length < 2 || p.strike === null) {
    return (
      <figure className="lp-chart">
        <div className="lp-chart__plot" aria-hidden="true" />
        <figcaption>
          <SourceLine className="ph" source="Deribit BTC-PERPETUAL, hourly closes" />
        </figcaption>
      </figure>
    );
  }
  const t0 = h.ticks[0];
  const tLast = h.ticks[h.ticks.length - 1];
  const tEnd = p.endTs === null ? tLast : Math.max(tLast, Number(p.endTs) * 1000);
  const k = Number(p.strike) / 1e8;
  const lo0 = Math.min(k, ...h.close);
  const hi0 = Math.max(k, ...h.close);
  const pad = (hi0 - lo0) * 0.18 || 1;
  const [lo, hi] = [lo0 - pad, hi0 + pad];
  const x = (t: number) => ((t - t0) / (tEnd - t0)) * 100;
  const y = (v: number) => (1 - (v - lo) / (hi - lo)) * 100;
  const path = h.ticks.map((t, i) => `${i === 0 ? "M" : "L"}${x(t).toFixed(2)} ${y(h.close[i]).toFixed(2)}`).join(" ");
  const yk = y(k);
  const zx = x(tLast);
  const above = p.side === "Above";
  const up = above ? p.pays : p.lose;
  const down = above ? p.lose : p.pays;
  const paysFill = `url(#${id}-pays)`;
  const loseFill = `url(#${id}-lose)`;
  const ex = p.endTs === null ? null : x(Number(p.endTs) * 1000);
  const edge = tEnd / 1000;
  return (
    <figure className="lp-chart">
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
        <svg className="lp-chart__layer" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path className="lp-chart__line" d={path} vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="lp-chart__last" style={{ left: `${zx}%`, top: `${y(h.close[h.close.length - 1])}%` }} />
        <div className="lp-chart__strike" style={{ top: `${yk}%` }} />
        <span className="lp-chart__tag lp-chart__tag--strike label" style={{ left: 0, bottom: `min(calc(${100 - yk}% + 5px), calc(100% - 1rem))` }}>
          {price(p.strike)}
        </span>
        {zx < 100 && up !== null && (
          <span className={`lp-chart__tag label lp-chart__tag--${above ? "pays" : "lose"}`} style={{ right: 8, bottom: `min(calc(${100 - yk}% + 5px), calc(100% - 1rem))` }}>
            {up}
          </span>
        )}
        {zx < 100 && down !== null && (
          <span className={`lp-chart__tag label lp-chart__tag--${above ? "lose" : "pays"}`} style={{ right: 8, top: `min(calc(${yk}% + 6px), calc(100% - 1rem))` }}>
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
        <span>
          {dateShort(edge)}, {timeLocal(edge)}
        </span>
      </div>
      <figcaption>
        <SourceLine source={h.source} age={`hourly closes to ${timeLocal(tLast / 1000)}`} />
      </figcaption>
    </figure>
  );
}
