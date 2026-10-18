// Read-only chart from /api/history (SPEC 7.10): Deribit's hourly closes for a week, the goal line at the strike and
// the two zones to the expiry, labelled in text so the zones are never colour-only. Deribit's own last tick time is
// the age shown; there is no client clock in it.
import type { History, Side } from "../lib/api.ts";
import { price, timeLocal } from "../lib/format.ts";

export function Chart(p: { history: History | null; strike: bigint | null; endTs: string | null; side: Side; pays: string | null; lose: string; ends?: boolean }) {
  const h = p.history;
  if (h === null || h.ticks.length < 2 || p.strike === null) {
    return (
      <div>
        <div className="chart" aria-hidden="true" />
        <p className="sub ph">Deribit BTC-PERPETUAL, hourly closes</p>
      </div>
    );
  }
  const t0 = h.ticks[0];
  const tLast = h.ticks[h.ticks.length - 1];
  const tEnd = p.endTs === null ? tLast : Math.max(tLast, Number(p.endTs) * 1000);
  const k = Number(p.strike) / 1e8;
  const lo0 = Math.min(k, ...h.close);
  const hi0 = Math.max(k, ...h.close);
  const pad = (hi0 - lo0) * 0.12 || 1;
  const [lo, hi] = [lo0 - pad, hi0 + pad];
  const x = (t: number) => ((t - t0) / (tEnd - t0)) * 100;
  const y = (v: number) => (1 - (v - lo) / (hi - lo)) * 100;
  const path = h.ticks.map((t, i) => `${i === 0 ? "M" : "L"}${x(t).toFixed(2)} ${y(h.close[i]).toFixed(2)}`).join(" ");
  const yk = y(k);
  const zx = x(tLast);
  const up = p.side === "Above" ? p.pays : p.lose;
  const down = p.side === "Above" ? p.lose : p.pays;
  const hatch = "repeating-linear-gradient(45deg, var(--hair) 0 2px, transparent 2px 7px)";
  const tint = "rgba(143, 83, 6, .08)";
  const zone = { left: `${zx}%`, width: `${100 - zx}%` };
  const ex = p.endTs === null ? null : x(Number(p.endTs) * 1000);
  return (
    <div>
      <div className="chart" role="img" aria-label={`BTC over one week with the goal at ${price(p.strike)}`}>
        {zx < 100 && (
          <>
            <div style={{ position: "absolute", top: 0, height: `${yk}%`, ...zone, background: p.side === "Above" ? tint : hatch }} />
            <div style={{ position: "absolute", top: `${yk}%`, bottom: 0, ...zone, background: p.side === "Above" ? hatch : tint }} />
            {up !== null && (
              <span className="lbl" style={{ right: 4, bottom: `calc(${100 - yk}% + 4px)` }}>
                {up}
              </span>
            )}
            {down !== null && (
              <span className="lbl" style={{ right: 4, top: `calc(${yk}% + 4px)` }}>
                {down}
              </span>
            )}
          </>
        )}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d={path} fill="none" stroke="var(--ink)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        <div style={{ position: "absolute", left: 0, right: 0, top: `${yk}%`, borderTop: "2px dashed var(--accent)" }} />
        <span className="lbl" style={{ left: 0, bottom: `calc(${100 - yk}% + 4px)`, color: "var(--accent)" }}>
          {price(p.strike)}
        </span>
        {p.ends && ex !== null && ex >= 0 && ex <= 100 && (
          <>
            <div style={{ position: "absolute", top: 0, bottom: 0, left: `${ex}%`, borderLeft: "1px solid var(--line)" }} />
            <span className="lbl" style={{ right: `calc(${100 - ex}% + 4px)`, bottom: 0 }}>
              Ends
            </span>
          </>
        )}
      </div>
      <p className="sub">
        {h.source}, hourly closes to {timeLocal(tLast / 1000)}
      </p>
    </div>
  );
}
