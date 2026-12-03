// The receipt spike (GET /api/tape): what everyone is doing, from the chain. A narrow column of stubs in the Positions
// look, skewered on a steel spike that stands on a small graphite foot, the newest on top. A stub that a poll brings
// slides on from the top once; nothing else moves. Each stub opens its position's receipt.
import { useRef } from "react";
import type { CSSProperties } from "react";
import { tape as getTape, useNow, usePoll } from "../lib/api.ts";
import type { Polled } from "../lib/api.ts";
import type { Tape, TapeRow } from "../lib/api.ts";
import { age, dateShort, price, usd, usdWhole } from "../lib/format.ts";
import { SourceLine, Stamp } from "./paper.tsx";
import type { StampKind } from "./paper.tsx";
import { Trunc } from "./wallet.tsx";
import { Link } from "../main.tsx";
import "../instruments.css";

/** The tape, polled as often as the Worker reads it. */
export const useTape = (): Polled<Tape> => usePoll("tape", getTape, 10_000);

// Each slip sits a little askew on the rod, the same way every time.
const LAY = [
  [0, -0.6],
  [2, 0.5],
  [-2, -0.3],
  [1, 0.7],
  [-1, -0.5],
  [2, 0.2],
  [-2, 0.6],
];

function stamp(r: TapeRow): StampKind | null {
  if (r.state === "lost") return "lost";
  if (r.state === "refunded") return "void";
  if (r.state === "won" && r.ended) return "paid";
  return null;
}
const WORD = { open: "Open", settling: "Settling", won: "Won, sending", lost: "", refunded: "" };

function Stub({ r, fresh, i }: { r: TapeRow; fresh: boolean; i: number }) {
  const [dx, rot] = LAY[i % LAY.length];
  const st = stamp(r);
  const what =
    r.side !== null && r.strike !== null ? (
      `BTC ${r.side === "Above" ? "above" : "below"} ${price(r.strike)}`
    ) : (
      <>
        Position <Trunc s={r.position} />
      </>
    );
  const amount = `${usdWhole(r.stake)} → ${r.state === "lost" ? "$0" : usd(r.net)}`;
  return (
    <li className={fresh ? "tape__item is-new" : "tape__item"} style={{ "--dx": `${dx}px`, "--r": `${rot}deg` } as CSSProperties}>
      <Link href={`/p/${r.position}`} className="lp-stub lp-slip tape__stub">
        <span className="lp-stub__row">
          <span className="lp-stub__what sentence-sm">{what}</span>
          <span className="lp-stub__amount sentence-sm">{amount}</span>
        </span>
        <span className="lp-stub__row">
          <span className="lp-stub__sub text-sm">
            {r.expiry_ts !== null && <>{dateShort(r.expiry_ts)}, </>}
            <Trunc s={r.owner} />
          </span>
          {st !== null ? <Stamp kind={st} small /> : <span className="lp-stub__state lp-stub__open label">{WORD[r.state]}</span>}
        </span>
      </Link>
    </li>
  );
}

/**
 * The spike with the newest `limit` receipts on it (all of them when unset), its source line, and a link to the rest
 * when `more` is given; `not` leaves out one owner's (yours, on Positions, where they are listed already). Rows new to
 * an answer since the first one this spike showed slide on.
 */
export function Spike({ polled, limit, more, not, className }: { polled: Polled<Tape>; limit?: number; more?: string; not?: string | null; className?: string }) {
  const now = useNow();
  const t = polled.data;
  const all = t === null ? null : not === undefined || not === null ? t.rows : t.rows.filter((r) => r.owner !== not);
  const rows = all === null ? null : limit === undefined ? all : all.slice(0, limit);
  const seen = useRef<Set<string> | null>(null);
  const last = useRef<TapeRow[] | null>(null);
  const fresh = useRef<Set<string>>(new Set());
  if (rows !== null && t!.rows !== last.current) {
    last.current = t!.rows;
    if (seen.current === null) {
      seen.current = new Set(t!.rows.map((r) => r.position));
    } else {
      fresh.current = new Set(t!.rows.filter((r) => !seen.current!.has(r.position)).map((r) => r.position));
      for (const r of t!.rows) seen.current.add(r.position);
    }
  }
  // a tape that cannot be read (a Worker deployed before /api/tape) leaves no placeholder on the desk
  if (t === null && polled.error !== null) return null;
  return (
    <figure className={`tape${className === undefined ? "" : ` ${className}`}`} aria-label="Everyone's latest positions">
      <div className="tape__spike">
        <span className="tape__rod" aria-hidden="true" />
        {rows === null ? (
          <ul className="tape__stubs" aria-hidden="true">
            {[0, 1, 2].slice(0, limit ?? 3).map((i) => (
              <li key={i} className="tape__item" style={{ "--dx": `${LAY[i][0]}px`, "--r": `${LAY[i][1]}deg` } as CSSProperties}>
                <span className="lp-stub lp-slip tape__stub ph">
                  <span className="lp-stub__row">
                    <span className="lp-stub__what sentence-sm">BTC above $00,000</span>
                  </span>
                  <span className="lp-stub__row">
                    <span className="lp-stub__sub text-sm">Fri, Dec 00</span>
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : rows.length === 0 ? (
          <p className="tape__none text">No positions yet.</p>
        ) : (
          <ul className="tape__stubs">
            {rows.map((r, i) => (
              <Stub key={r.position} r={r} i={i} fresh={fresh.current.has(r.position)} />
            ))}
          </ul>
        )}
        <span className="tape__foot" aria-hidden="true" />
      </div>
      <figcaption className="tape__cap">
        {t === null ? (
          <SourceLine className="ph" source="Read from the chain" age="00 s ago" />
        ) : (
          <SourceLine source="Read from the chain" age={age(t.age_s + Math.max(0, now - polled.fetchedAt) / 1000)} />
        )}
        {more !== undefined && all !== null && all.length > (limit ?? Infinity) && (
          <Link href={more} className="tape__more text">
            See all
          </Link>
        )}
      </figcaption>
    </figure>
  );
}
