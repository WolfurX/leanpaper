// The sentence builder of SPEC 7.2 and its three lines, on a slip: four blanks and the marked figure. Every number is
// the quote's (/api/quote), shown, not computed.
import type { Quote, Side } from "../lib/api.ts";
import { dateShort, multiple, pct, price, usd, usdWhole } from "../lib/format.ts";
import { Items } from "./paper.tsx";

export function Sentence(p: {
  side: Side;
  strike: bigint | null;
  dateTs: string | null;
  stake: bigint;
  quote: Quote | null;
  loading: boolean;
  fWinPpm: string | null;
  flash: boolean;
  dim: boolean;
  onSide: () => void;
  onStrike: () => void;
  onDate: () => void;
  onAmount: () => void;
  onInfo: () => void;
}) {
  const q = p.quote;
  const ph = p.loading ? "ph" : "";
  const word = p.side === "Above" ? "above" : "below";
  const pSide = q?.p_mid === undefined ? null : p.side === "Above" ? BigInt(q.p_mid) : 1_000_000n - BigInt(q.p_mid);
  const pending = q?.net === undefined || p.loading;
  return (
    <div className="lp-slip lp-form">
      <p className={`lp-sentence sentence${pending ? " lp-sentence--pending" : ""}${p.dim ? " dim" : ""}`}>
        I think BTC will be{" "}
        <button type="button" className="lp-blank" aria-label={`Side ${word}`} onClick={p.onSide}>
          {word}
        </button>{" "}
        <button
          type="button"
          className={`lp-blank${p.flash ? " flash" : ""}`}
          aria-label={`Strike ${p.strike === null ? "" : price(p.strike)}`}
          onClick={p.onStrike}
        >
          {p.strike === null ? <span className="ph">$00,000</span> : price(p.strike)}
        </button>{" "}
        on{" "}
        <button type="button" className="lp-blank" aria-label={`Date ${p.dateTs === null ? "" : dateShort(p.dateTs)}`} onClick={p.onDate}>
          {p.dateTs === null ? <span className="ph">Fri, Oct 00</span> : dateShort(p.dateTs)}
        </button>
        . If I put{" "}
        <button type="button" className="lp-blank" aria-label={`Amount ${usdWhole(p.stake)}`} onClick={p.onAmount}>
          {usdWhole(p.stake)}
        </button>{" "}
        I&nbsp;get <span className={`lp-mark${pending ? " ph" : ""}`}>{q?.net === undefined ? "$00.00" : usd(q.net)}</span>.
      </p>
      <Items
        className={p.dim ? "dim" : undefined}
        items={[
          {
            label: "Chance",
            value: <span className={pSide === null ? "ph" : ph}>{pSide === null ? "00%" : pct(pSide)} options market</span>,
            note: (
              <>
                <span className={q?.q === undefined ? "ph" : ph}>priced at {q?.q === undefined ? "00%" : pct(q.q)}</span>{" "}
                <button type="button" className="link info" aria-label="How the chance is priced" onClick={p.onInfo}>
                  (i)
                </button>
              </>
            ),
          },
          { label: "Pays", value: <span className={q?.net === undefined ? "ph" : ph}>{q?.net === undefined ? "0.00x" : multiple(q.net, p.stake)}</span> },
          {
            label: "Fee",
            value: (
              <span className={q?.fee_win === undefined || p.fWinPpm === null ? "ph" : ph}>
                {p.fWinPpm === null ? "0%" : pct(p.fWinPpm)} of the profit, {q?.fee_win === undefined ? "$0.00" : usd(q.fee_win)}
              </span>
            ),
          },
        ]}
      />
    </div>
  );
}
