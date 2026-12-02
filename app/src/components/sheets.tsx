// In-page <dialog> bottom sheets (SPEC 7.1 to 7.3): strike, date, amount, confirm, the (i) sheet and the wallet list.
// Sheets show what the parent passes; none of them prices anything.
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import type { Quote, Side } from "../lib/api.ts";
import { age, count, dateShort, hourUtc, lean, monthDay, pct, price, signedPct, timeLocal, timeUtc, usd, usdFloor, usdWhole, zoneName } from "../lib/format.ts";
import { Link } from "../main.tsx";
import { btn } from "./paper.tsx";
import { Key } from "./hardware.tsx";

export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (d === null) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={id}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {open && (
        <div className="sheet-in">
          <h2 id={id} className="sentence">
            {title}
          </h2>
          <div className="sheet-body">{children}</div>
          {footer}
        </div>
      )}
    </dialog>
  );
}

/** Dollars typed by a person (`84,000`, `$12.5`) in base units of `decimals`; null when it is not a number. */
export function parseAmount(text: string, decimals: number): bigint | null {
  const m = text.replace(/[$,\s]/g, "").match(/^(\d*)(?:\.(\d*))?$/);
  if (m === null || (m[1] === "" && (m[2] ?? "") === "")) return null;
  const frac = (m[2] ?? "").slice(0, decimals).padEnd(decimals, "0");
  return BigInt(m[1] === "" ? "0" : m[1]) * 10n ** BigInt(decimals) + BigInt(frac === "" ? "0" : frac);
}

// ---- strike ----
export function StrikeSheet(p: {
  open: boolean;
  onClose: () => void;
  spot: string | null;
  candidates: number[];
  j: number | null;
  strikeOf: (j: number) => bigint;
  chanceOf: (j: number) => string | null;
  multiple: string | null;
  step: string | null;
  onPick: (j: number) => void;
}) {
  const range = useRef<HTMLInputElement>(null);
  const frame = useRef<number | null>(null);
  const want = useRef(0);
  const [text, setText] = useState("");
  const last = p.candidates.length - 1;
  const idx = p.j === null ? 0 : Math.max(0, p.candidates.indexOf(p.j));
  useEffect(() => {
    if (range.current !== null && Number(range.current.value) !== idx) range.current.value = String(idx);
  }, [idx, p.open]);

  // The native thumb moves itself; the sentence follows once per animation frame.
  const commit = (i: number) => {
    want.current = Math.min(last, Math.max(0, i));
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      p.onPick(p.candidates[want.current]);
    });
  };
  const nearest = (u: bigint) =>
    p.candidates.reduce((best, c) => {
      const d = (x: number) => (p.strikeOf(x) > u ? p.strikeOf(x) - u : u - p.strikeOf(x));
      return d(c) < d(best) ? c : best;
    }, p.candidates[0]);
  const typed = (s: string) => {
    const u = parseAmount(s, 8);
    return u === null || p.candidates.length === 0 ? null : u;
  };

  const K = p.j === null ? null : p.strikeOf(p.j);
  const chance = p.j === null ? null : p.chanceOf(p.j);
  return (
    <Sheet open={p.open} onClose={p.onClose} title={`At what price? BTC is ${p.spot === null ? "" : price(p.spot)} now`}>
      <p className="display">
        {K === null ? <span className="ph">$00,000</span> : price(K)}{" "}
        <span className="muted sentence">{K !== null && p.spot !== null ? signedPct(K, p.spot) : ""}</span>
      </p>
      <label htmlFor="strike-range" className="label">
        Price
      </label>
      <input
        id="strike-range"
        ref={range}
        className="hw-slider"
        type="range"
        min={0}
        max={Math.max(0, last)}
        step={1}
        defaultValue={idx}
        disabled={p.candidates.length === 0}
        aria-valuetext={K === null ? undefined : price(K)}
        onInput={(e) => commit(Number(e.currentTarget.value))}
        onKeyDown={(e) => {
          if (e.key !== "PageUp" && e.key !== "PageDown") return;
          e.preventDefault();
          const next = Math.min(last, Math.max(0, Number(e.currentTarget.value) + (e.key === "PageUp" ? 5 : -5)));
          e.currentTarget.value = String(next);
          commit(next);
        }}
      />
      {p.candidates.length > 0 && (
        <div className="ends muted">
          <span>{price(p.strikeOf(p.candidates[0]))}</span>
          <span>{price(p.strikeOf(p.candidates[last]))}</span>
        </div>
      )}
      <p>
        {chance === null ? <span className="ph">00%</span> : pct(chance)} chance, pays{" "}
        {p.multiple === null ? <span className="ph">0.00x</span> : p.multiple}
      </p>
      <div className="lp-field">
        <label htmlFor="strike-type" className="label">
          Type a price
        </label>
        <span className="lp-field__box">
          <span className="lp-field__prefix" aria-hidden="true">
            $
          </span>
          <input
            id="strike-type"
            className="lp-field__input hw-input"
            type="text"
            inputMode="decimal"
            enterKeyHint="done"
            autoComplete="off"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              const u = typed(e.target.value);
              const hit = u === null ? undefined : p.candidates.find((c) => p.strikeOf(c) === u);
              if (hit !== undefined) p.onPick(hit);
            }}
            onBlur={() => {
              const u = typed(text);
              if (u !== null) p.onPick(nearest(u));
              setText("");
            }}
          />
        </span>
      </div>
      {p.step !== null && <p className="sub">Prices move in {price(p.step)} steps for this date.</p>}
    </Sheet>
  );
}

// ---- date ----
export type DateRowView = { ts: string; day: string; time: string; chance: string | null; mult: string | null; from: string | null; closed: boolean; disabled: boolean };

export function DateSheet(p: { open: boolean; onClose: () => void; rows: DateRowView[]; current: string | null; cutoffS: string | null; onPick: (ts: string) => void }) {
  const ts = p.rows[0]?.ts ?? null;
  return (
    <Sheet open={p.open} onClose={p.onClose} title="On which date?">
      <div className="lp-ladder" role="radiogroup" aria-label="On which date?">
        <div className="lp-ladder__head label" aria-hidden="true">
          <span>Date</span>
          <span>Chance</span>
          <span>Pays</span>
        </div>
        {p.rows.map((r) => (
          <button
            key={r.ts}
            type="button"
            role="radio"
            aria-checked={r.ts === p.current}
            className="lp-ladder__row text"
            disabled={r.disabled}
            onClick={() => {
              p.onPick(r.ts);
              p.onClose();
            }}
          >
            <span>
              <span className="nw">{r.day},</span> <span className="nw">{r.time}</span>
              {r.from !== null && !r.closed && <span className="sub nw"> {r.from}</span>}
            </span>
            {r.closed ? (
              <span className="lp-ladder__wide">closed</span>
            ) : (
              <>
                <span>{r.chance ?? ""}</span>
                <span>{r.mult ?? ""}</span>
              </>
            )}
          </button>
        ))}
      </div>
      {ts !== null && p.cutoffS !== null && (
        <p className="sub">
          Each date settles at {hourUtc(ts)} UTC ({timeLocal(ts)} {zoneName(ts)}). New positions close {count(Number(p.cutoffS) / 3600, "hour", "hours")} before.
        </p>
      )}
    </Sheet>
  );
}

// ---- amount ----
export function AmountSheet(p: {
  open: boolean;
  onClose: () => void;
  stake: bigint;
  onStake: (micro: bigint) => void;
  maxStake: string | null;
  usdc: string | null;
  minStake: string | null;
}) {
  const [text, setText] = useState("");
  useEffect(() => {
    if (p.open) setText(usdWhole(p.stake).slice(1));
  }, [p.open]);
  const errors = [
    p.minStake !== null && p.stake < BigInt(p.minStake) ? `Minimum ${usdWhole(p.minStake)}.` : null,
    p.maxStake !== null && p.stake > BigInt(p.maxStake) ? `Max ${usdFloor(p.maxStake)} for this one right now.` : null,
    p.usdc !== null && p.stake > BigInt(p.usdc) ? `Your wallet has ${usd(p.usdc)} USDC.` : null,
  ].filter((x) => x !== null);
  return (
    <Sheet open={p.open} onClose={p.onClose} title="How much do you put in?">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          p.onClose();
        }}
        className="lp-field"
      >
        <label htmlFor="amount" className="label">
          Amount in USDC
        </label>
        <span className="lp-field__box">
          <span className="lp-field__prefix" aria-hidden="true">
            $
          </span>
          <input
            id="amount"
            className="lp-field__input hw-input"
            type="text"
            inputMode="decimal"
            enterKeyHint="done"
            autoComplete="off"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              const v = parseAmount(e.target.value, 6);
              if (v !== null && v > 0n) p.onStake(v);
            }}
          />
        </span>
      </form>
      <div className="presets">
        {[5, 10, 25, 50, 100].map((d) => (
          <Key
            key={d}
            small
            plain
            lit={false}
            label={usdWhole(BigInt(d) * 1_000_000n)}
            onClick={() => {
              p.onStake(BigInt(d) * 1_000_000n);
              p.onClose();
            }}
          />
        ))}
      </div>
      <p className="pair sub">
        {p.maxStake !== null && <span>Max {usdFloor(p.maxStake)} for this one</span>}
        {p.usdc !== null && <span>Wallet {usd(p.usdc)} USDC</span>}
      </p>
      {errors.map((e) => (
        <p key={e}>{e}</p>
      ))}
    </Sheet>
  );
}

// ---- confirm ----
export type Failure = { line: string; fix: { label: string; run: () => void } | null };
export type ConfirmStep = "idle" | "build" | "sign" | "send" | "done";
/** What is happening while a position opens: the confirm sheet's button says it, and so does the printer's glass. */
export const LADDER: Record<Exclude<ConfirmStep, "idle">, string> = {
  build: "Getting a fresh price",
  sign: "Sign in your wallet",
  send: "Opening",
  done: "Opened",
};

export function ConfirmSheet(p: {
  open: boolean;
  onClose: () => void;
  side: Side;
  strike: bigint;
  ts: string;
  stake: bigint;
  quote: Quote | null;
  fWinPpm: string;
  settleWindowS: string;
  tol: number;
  tols: number[];
  onTol: (t: number) => void;
  step: ConfirmStep;
  onSign: () => void;
  failure: Failure | null;
}) {
  const q = p.quote;
  const pSide = q?.p_mid === undefined ? null : p.side === "Above" ? BigInt(q.p_mid) : 1_000_000n - BigInt(q.p_mid);
  const ph = (v: string | undefined, f: (x: string) => string, holder: string) => (v === undefined ? <span className="ph">{holder}</span> : f(v));
  return (
    <Sheet
      open={p.open}
      onClose={p.onClose}
      title="Check your position"
      footer={
        <>
          {p.failure !== null && (
            <>
              <p>{p.failure.line}</p>
              {p.failure.fix !== null && (
                <button type="button" className={btn("quiet", true)} disabled={q === null} onClick={p.failure.fix.run}>
                  {p.failure.fix.label}
                </button>
              )}
            </>
          )}
          <Key
            label={p.step === "idle" ? `Sign and put in ${usdWhole(p.stake)}` : LADDER[p.step]}
            lit={p.step !== "idle" || (q !== null && q.listed)}
            held={p.step !== "idle"}
            onClick={p.onSign}
          />
          <p className="sub">One wallet signature per position. No SOL needed, we pay the network fee.</p>
        </>
      }
    >
      <p>
        BTC {p.side === "Above" ? "at or above" : "below"} {price(p.strike)} at {timeLocal(p.ts)} {dateShort(p.ts)} ({hourUtc(p.ts)} UTC).
      </p>
      <div>
        <div className="row">
          <span>You put in</span>
          <span>{usd(p.stake)} USDC</span>
        </div>
        <div className="row">
          <span>
            You get if right
            <br />
            <span className="sub">At least {ph(q?.min_payout, usdFloor, "$00.00")} if the price moves while sending.</span>
          </span>
          <span>{ph(q?.net, usd, "$00.00")}</span>
        </div>
        <div className="row">
          <label htmlFor="tol" className="text">
            Tolerance
          </label>
          <select id="tol" className="hw-input" value={p.tol} onChange={(e) => p.onTol(Number(e.target.value))}>
            {p.tols.map((t) => (
              <option key={t} value={t}>
                {pct(t, t % 10_000 === 0 ? 0 : 1)}
              </option>
            ))}
          </select>
        </div>
        <div className="row">
          <span>You get if not</span>
          <span>$0 and about {ph(q?.mint_if_lost, lean, "000")} LEAN</span>
        </div>
        <div className="row wide">
          <span>Chance</span>
          <span>
            {pSide === null ? <span className="ph">00.0%</span> : pct(pSide, 1)} options market, priced at {ph(q?.q, (x) => pct(x, 1), "00.0%")}
          </span>
        </div>
        <div className="row wide">
          <span>Fee</span>
          <span>
            {pct(p.fWinPpm)} of the profit, {ph(q?.fee_win, usd, "$0.00")}, to LEAN stakers and the dev wallet
          </span>
        </div>
        <div className="row wide">
          <span>Settles on</span>
          <span>
            Pyth BTC/USD, the earliest price recorded on chain at or after {timeUtc(p.ts)}, within {count(Number(p.settleWindowS) / 60, "minute", "minutes")}
          </span>
        </div>
        <div className="row wide">
          <span>Reserved</span>
          <span>
            {ph(q?.y, usd, "$00.00")} is reserved in the pool now: your {ph(q?.net, usd, "$00.00")} and the {ph(q?.fee_win, usd, "$0.00")} fee.
          </span>
        </div>
        <div className="row wide">
          <span>Close early</span>
          <span>Not available. It settles on {monthDay(p.ts)}.</span>
        </div>
      </div>
    </Sheet>
  );
}

// ---- (i) ----
export function InfoSheet(p: {
  open: boolean;
  onClose: () => void;
  ts: string;
  curveAge: number | null;
  pSide: bigint | null;
  q: string | null;
  spotMaxAgeS: string | null;
  fWinPpm: string;
  cLossPpm: string;
  mintIfLost: string | null;
}) {
  return (
    <Sheet open={p.open} onClose={p.onClose} title="How the chance is priced">
      <p>
        Deribit's BTC option prices for {dateShort(p.ts)}
        {p.curveAge === null ? "" : ` (read ${age(p.curveAge)})`} put the chance at {p.pSide === null ? "" : pct(p.pSide, 1)}. We price it at{" "}
        {p.q === null ? "" : pct(p.q, 1)}: the difference covers how far the options market's own prices disagree about this strike and the age of
        the Pyth price we used at open{p.spotMaxAgeS === null ? "" : ` (up to ${p.spotMaxAgeS} s on devnet)`}. If you win, {pct(p.fWinPpm)} of the
        profit goes to LEAN stakers and the dev wallet. If you lose, the house passes {pct(p.cLossPpm)} of your stake to them, and you receive about{" "}
        {p.mintIfLost === null ? "" : lean(p.mintIfLost)} LEAN. The house's realised edge over the last 30 days is{" "}
        <Link href="/how" className="inline" onClick={p.onClose}>
          on the How page
        </Link>
        .
      </p>
    </Sheet>
  );
}

// ---- wallet list ----
export function WalletListSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { wallets, select } = useWallet();
  const found = wallets.filter((w) => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable);
  return (
    <Sheet open={open} onClose={onClose} title="Connect a wallet">
      {found.length === 0 ? (
        <p>No Solana wallet found in this browser.</p>
      ) : (
        found.map((w) => (
          <button
            key={w.adapter.name}
            type="button"
            className={btn("quiet", true)}
            onClick={() => {
              select(w.adapter.name);
              onClose();
            }}
          >
            Connect {w.adapter.name}
          </button>
        ))
      )}
    </Sheet>
  );
}
