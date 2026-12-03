// The sentence builder of SPEC 7.2 and its three lines, as the content of a slip: four values that can be changed and
// the marked figure. Every number is the quote's (/api/quote), shown, not computed. A value that can be changed sits
// on a shaded field and rolls into it: when it changes, and as the cue, which is the only notice the page gives that
// the four can be changed.
import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import type { Quote, Side } from "../lib/api.ts";
import { dateShort, multiple, pct, price, usd, usdWhole } from "../lib/format.ts";
import { Items } from "./paper.tsx";

const CUE_FIRST_MS = 900;
const CUE_IDLE_MS = 5000;
const CUE_APART_MS = 150;

/** A value rolls up into its field, as a wheel clicks to its next face. Nothing moves under reduced motion. */
function roll(el: HTMLElement | null, delay = 0): void {
  if (el === null || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  el.animate([{ transform: "translateY(42%)", opacity: 0.15 }, { transform: "none", opacity: 1 }], { duration: 180, delay, easing: "cubic-bezier(.23, 1, .32, 1)" });
}

/** The value's own box, which rolls when the value changes. While `hold` (a sheet covers the paper) it waits. */
export function useRolled(value: string | null, hold: boolean): RefObject<HTMLSpanElement | null> {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  useEffect(() => {
    if (hold) return;
    if (shown.current !== null && value !== null && shown.current !== value) roll(ref.current);
    shown.current = value;
  }, [value, hold]);
  return ref;
}

/**
 * The cue: the values roll one after another. First about a second after `on` is first true, then after every 5 s
 * with no press and no key; any input starts the wait over. It is skipped while `on` is false, a sheet is open or the
 * tab is hidden.
 */
export function useCue(on: boolean, values: RefObject<HTMLSpanElement | null>[]): void {
  const live = useRef(on);
  live.current = on;
  const arm = useRef<(ms: number) => void>(() => {});
  const started = useRef(false);
  useEffect(() => {
    let timer = 0;
    arm.current = (ms) => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (live.current && !document.hidden && document.querySelector("dialog[open]") === null) values.forEach((v, i) => roll(v.current, i * CUE_APART_MS));
        arm.current(CUE_IDLE_MS);
      }, ms);
    };
    const again = () => {
      if (started.current) arm.current(CUE_IDLE_MS);
    };
    addEventListener("pointerdown", again, { passive: true });
    addEventListener("keydown", again, { passive: true });
    return () => {
      clearTimeout(timer);
      removeEventListener("pointerdown", again);
      removeEventListener("keydown", again);
    };
  }, []);
  useEffect(() => {
    if (!on || started.current) return;
    started.current = true;
    arm.current(CUE_FIRST_MS);
  }, [on]);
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
  /** The amount's field flashes once (the amount is over what the wallet holds). */
  flashAmount?: boolean;
  dim: boolean;
  /** The values roll as the cue while this holds. */
  cue: boolean;
  /** A sheet covers the paper: a changed value rolls once the sheet is gone. */
  covered: boolean;
  onSide: () => void;
  onStrike: () => void;
  onDate: () => void;
  onAmount: () => void;
  onInfo: () => void;
}) {
  const q = p.quote;
  const ph = p.loading ? "stale" : "";
  const word = p.side === "Above" ? "above" : "below";
  const strike = p.strike === null ? null : price(p.strike);
  const date = p.dateTs === null ? null : dateShort(p.dateTs);
  const amount = usdWhole(p.stake);
  const pSide = q?.p_mid === undefined ? null : p.side === "Above" ? BigInt(q.p_mid) : 1_000_000n - BigInt(q.p_mid);
  const pending = q?.net === undefined || p.loading;
  const values = [useRolled(word, p.covered), useRolled(strike, p.covered), useRolled(date, p.covered), useRolled(amount, p.covered)];
  useCue(p.cue, values);
  return (
    <>
      <p className={`lp-sentence sentence${pending ? " lp-sentence--pending" : ""}${p.dim ? " dim" : ""}`}>
        I think BTC will be{" "}
        <button type="button" className="lp-blank hw-field" aria-label={`Side ${word}`} onClick={p.onSide}>
          <span className="lp-blank__v" ref={values[0]}>
            {word}
          </span>
        </button>{" "}
        <button type="button" className={`lp-blank hw-field${p.flash ? " flash" : ""}`} aria-label={`Strike ${strike ?? ""}`} onClick={p.onStrike}>
          <span className={`lp-blank__v${strike === null ? " ph" : ""}`} ref={values[1]}>
            {strike ?? "$00,000"}
          </span>
        </button>{" "}
        on{" "}
        <button type="button" className="lp-blank hw-field" aria-label={`Date ${date ?? ""}`} onClick={p.onDate}>
          <span className={`lp-blank__v${date === null ? " ph" : ""}`} ref={values[2]}>
            {date ?? "Fri, Oct 00"}
          </span>
        </button>
        . If I put{" "}
        <button type="button" className={`lp-blank hw-field${p.flashAmount ? " flash" : ""}`} aria-label={`Amount ${amount}`} onClick={p.onAmount}>
          <span className="lp-blank__v" ref={values[3]}>
            {amount}
          </span>
        </button>{" "}
        I&nbsp;get <span className={`lp-mark${q?.net === undefined ? " ph" : p.loading ? " stale" : ""}`}>{q?.net === undefined ? "$00.00" : usd(q.net)}</span>.
      </p>
      <Items
        className={p.dim ? "dim" : undefined}
        items={[
          {
            label: "Chance",
            value: <span className={pSide === null ? "ph" : ph}>{pSide === null ? "00.0%" : pct(pSide, 1)} options market</span>,
            note: (
              <>
                <span className={q?.q === undefined ? "ph" : ph}>priced at {q?.q === undefined ? "00.0%" : pct(q.q, 1)}</span>{" "}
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
    </>
  );
}
