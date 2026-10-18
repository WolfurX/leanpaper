// The sentence builder of SPEC 7.2 and its three lines. Every number is the quote's (/api/quote), shown, not computed.
import type { Quote, Side } from "../lib/api.ts";
import { dateShort, multiple, pct, price, usd, usdWhole } from "../lib/format.ts";

function Chev() {
  return (
    <svg className="chev" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M1 3l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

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
  return (
    <div>
      <p className={`sentence display${p.dim ? " dim" : ""}`}>
        I think BTC will be{" "}
        <button type="button" className="ctl" aria-label={`Side ${word}`} onClick={p.onSide}>
          {word}
          <span className={`arrow${p.side === "Below" ? " below" : ""}`} aria-hidden="true">
            &#8599;
          </span>
        </button>{" "}
        <button
          type="button"
          className={`ctl${p.flash ? " flash" : ""}`}
          aria-label={`Strike ${p.strike === null ? "" : price(p.strike)}`}
          onClick={p.onStrike}
        >
          {p.strike === null ? <span className="ph">$00,000</span> : price(p.strike)}
          <Chev />
        </button>{" "}
        on{" "}
        <button type="button" className="ctl" aria-label={`Date ${p.dateTs === null ? "" : dateShort(p.dateTs)}`} onClick={p.onDate}>
          {p.dateTs === null ? <span className="ph">Fri, Oct 00</span> : dateShort(p.dateTs)}
          <Chev />
        </button>
        . If I put{" "}
        <button type="button" className="ctl" aria-label={`Amount ${usdWhole(p.stake)}`} onClick={p.onAmount}>
          {usdWhole(p.stake)}
          <Chev />
        </button>{" "}
        I&nbsp;get <span className={q?.net === undefined ? "ph" : ph}>{q?.net === undefined ? "$00.00" : usd(q.net)}</span>.
      </p>
      <div className={`lines${p.dim ? " dim" : ""}`}>
        <div className="line">
          <span>Chance</span>
          <span className={pSide === null || q?.q === undefined ? "ph" : ph}>
            {pSide === null ? "00%" : pct(pSide)} options market · priced at {q?.q === undefined ? "00%" : pct(q.q)}
          </span>
          <button type="button" className="link" aria-label="How the chance is priced" onClick={p.onInfo}>
            (i)
          </button>
        </div>
        <div className="line">
          <span>Pays</span>
          <span className={q?.net === undefined ? "ph" : ph}>{q?.net === undefined ? "0.00x" : multiple(q.net, p.stake)}</span>
        </div>
        <div className="line">
          <span>Fee</span>
          <span className={q?.fee_win === undefined || p.fWinPpm === null ? "ph" : ph}>
            {p.fWinPpm === null ? "0%" : pct(p.fWinPpm)} of the profit, {q?.fee_win === undefined ? "$0.00" : usd(q.fee_win)}
          </span>
        </div>
      </div>
    </div>
  );
}
