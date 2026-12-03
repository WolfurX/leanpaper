// In-page <dialog> bottom sheets (SPEC 7.1 to 7.3): strike, date, amount, confirm, the (i) sheet and the wallet list.
// Sheets show what the parent passes; none of them prices anything.
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import type { Quote, Side } from "../lib/api.ts";
import { GUEST, guestIsNew } from "../lib/guest.ts";
import { age, atBoth, atBothSec, count, dateShort, hourUtc, leafOf, lean, monthDay, pct, price, signedPct, timeLocal, usd, usdFloor, usdWhole } from "../lib/format.ts";
import { Link } from "../main.tsx";
import { btn } from "./paper.tsx";
import { Key } from "./hardware.tsx";

// An open tray is a history entry, so the browser's back closes it before it leaves the page. One entry serves the
// trays open at once and one that opens in the place of another; it goes with the last tray to close.
const TRAY = "lpTray";
let trays = 0;
/** Whether the current history entry is a tray's. */
export const onTrayEntry = (): boolean => (history.state as Record<string, unknown> | null)?.[TRAY] === true;
// A reload keeps the entry's state but no tray is open: the entry is the page's again. Forward onto a tray's entry
// steps back off it, since its tray is gone.
if (onTrayEntry()) {
  const { [TRAY]: _, ...rest } = history.state as Record<string, unknown>;
  history.replaceState(Object.keys(rest).length > 0 ? rest : null, "", location.href);
}
addEventListener("popstate", () => {
  if (trays === 0 && onTrayEntry()) history.back();
});
// The control last pressed, for the browsers that do not focus a button on a press: focus goes back to it.
let pressed: HTMLElement | null = null;
document.addEventListener(
  "pointerdown",
  (e) => {
    pressed = e.target instanceof Element ? e.target.closest<HTMLElement>("button, a[href], input, select") : null;
  },
  true,
);

export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const close = useRef(onClose);
  close.current = onClose;
  const isOpen = useRef(open);
  isOpen.current = open;
  useEffect(() => {
    const d = ref.current;
    if (d === null || !open) return;
    const active = document.activeElement;
    const opener = active instanceof HTMLElement && active !== document.body ? active : pressed;
    if (!d.open) d.showModal();
    trays += 1;
    if (!onTrayEntry()) history.pushState({ ...(history.state ?? {}), [TRAY]: true }, "", location.href);
    const back = () => {
      if (!onTrayEntry()) close.current();
    };
    addEventListener("popstate", back);
    return () => {
      removeEventListener("popstate", back);
      trays -= 1;
      if (d.open) d.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
      setTimeout(() => {
        if (trays === 0 && onTrayEntry()) history.back();
      }, 0);
    };
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={id}
      // Escape, or the close of a tray that has already been put away (its event comes a task later)
      onClose={() => {
        if (isOpen.current) close.current();
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose();
      }}
    >
      {open && (
        <div className="sheet-in">
          <div className="sheet-head">
            <h2 id={id} className="sentence">
              {title}
            </h2>
            <Key small plain lit={false} label="Close" onClick={onClose} />
          </div>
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
      {p.candidates.length > 1 && p.spot !== null && (
        // where BTC is now on the slider's scale (the thumb's centre runs from 22 px to the width less 22 px)
        <div className="now-mark" aria-hidden="true">
          <span
            className="now-mark__at label"
            style={{
              left: `clamp(2rem, calc(22px + ${Math.min(1, Math.max(0, (Number(p.spot) - Number(p.strikeOf(p.candidates[0]))) / (Number(p.strikeOf(p.candidates[last])) - Number(p.strikeOf(p.candidates[0])))))} * (100% - 44px)), calc(100% - 2rem))`,
            }}
          >
            BTC now
          </span>
        </div>
      )}
      {p.candidates.length > 0 && (
        <div className="ends muted">
          <span>{price(p.strikeOf(p.candidates[0]))}</span>
          <span>{price(p.strikeOf(p.candidates[last]))}</span>
        </div>
      )}
      <p>
        {chance === null ? <span className="ph">00.0%</span> : pct(chance, 1)} chance, pays{" "}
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
/**
 * A date as its leaf shows it: closed (cannot be picked), pricing (its curve is being asked for), priced (the chance and
 * what it pays at the current price), or paused (the keeper could not price it).
 */
export type DateRowView = { ts: string; state: "closed" | "pricing" | "priced" | "paused"; chance: string | null; mult: string | null; from: string | null };

/** The date tray: a desk calendar, one leaf of paper per open date, bound at its head by two steel rings. */
export function DateSheet(p: { open: boolean; onClose: () => void; rows: DateRowView[]; current: string | null; cutoffS: string | null; onPick: (ts: string) => void }) {
  const ts = p.rows[0]?.ts ?? null;
  const [focused, setFocused] = useState<string | null>(null);
  const can = (r: DateRowView | undefined) => r !== undefined && r.state !== "closed";
  // one leaf takes Tab: the one last focused, else the chosen one, else the first that can be picked
  const tab = [focused, p.current].map((t) => p.rows.find((r) => r.ts === t)).find(can)?.ts ?? p.rows.find(can)?.ts ?? null;
  // arrows move between the leaves that can be picked, a row at a time up and down; Enter or Space picks
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const by: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1, Home: -Infinity, End: Infinity };
    if (!(e.key in by)) return;
    const leaves = [...e.currentTarget.querySelectorAll<HTMLButtonElement>(".lp-cal__leaf")];
    const i = leaves.findIndex((l) => l === document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const cols = leaves.filter((l) => l.offsetTop === leaves[0].offsetTop).length;
    const open = leaves.map((l, k) => (l.disabled ? -1 : k)).filter((k) => k >= 0);
    let to = i;
    if (by[e.key] === -Infinity) to = open[0] ?? i;
    else if (by[e.key] === Infinity) to = open[open.length - 1] ?? i;
    else {
      const d = by[e.key] * (e.key === "ArrowUp" || e.key === "ArrowDown" ? cols : 1);
      for (let k = i + d; k >= 0 && k < leaves.length; k += d) {
        if (!leaves[k].disabled) {
          to = k;
          break;
        }
      }
    }
    leaves[to].focus();
  };
  return (
    <Sheet open={p.open} onClose={p.onClose} title="On which date?">
      <div className="lp-cal" role="radiogroup" aria-label="On which date?" onKeyDown={move}>
        {p.rows.map((r) => {
          const l = leafOf(r.ts);
          const said =
            r.state === "closed" ? "closed"
            : r.state === "pricing" ? "pricing"
            : r.state === "paused" ? "chance paused"
            : `${r.chance ?? ""} chance, pays ${r.mult ?? ""}${r.from === null ? "" : `, ${r.from}`}`;
          return (
            <button
              key={r.ts}
              type="button"
              role="radio"
              aria-checked={r.ts === p.current}
              aria-label={`${dateShort(r.ts)}, ${timeLocal(r.ts)}: ${said}`}
              tabIndex={r.ts === tab ? 0 : -1}
              className="lp-cal__leaf"
              data-state={r.state}
              disabled={r.state === "closed"}
              onFocus={() => setFocused(r.ts)}
              onClick={() => {
                p.onPick(r.ts);
                p.onClose();
              }}
            >
              <span className="lp-cal__paper lp-slip" aria-hidden="true">
                <span className="lp-cal__band label">{l.weekday}</span>
                <span className="lp-cal__day display-sm">{l.day}</span>
                <span className="lp-cal__month label">{l.month}</span>
                <span className="lp-cal__rule" />
                <span className="lp-cal__foot text-sm">
                  <span>{timeLocal(r.ts)}</span>
                  {r.state === "closed" ? (
                    <span>closed</span>
                  ) : r.state === "paused" ? (
                    <span>Chance paused</span>
                  ) : r.state === "pricing" ? (
                    <>
                      <span className="ph">00%</span>
                      <span className="ph">0.00x</span>
                    </>
                  ) : (
                    <>
                      <span>{r.chance ?? ""}</span>
                      <span>{r.mult ?? ""}</span>
                      {r.from !== null && <span className="lp-cal__from">{r.from}</span>}
                    </>
                  )}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {ts !== null && p.cutoffS !== null && (
        <p className="sub">
          Each date settles at {atBoth(ts)}. New positions close {count(Number(p.cutoffS) / 3600, "hour", "hours")} before.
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
  const over = p.maxStake !== null && p.stake > BigInt(p.maxStake);
  // the max floored to the cent, the amount "Use" sets
  const cap = p.maxStake === null ? 0n : (BigInt(p.maxStake) / 10_000n) * 10_000n;
  const errors = [
    p.minStake !== null && p.stake < BigInt(p.minStake) ? `Minimum ${usdWhole(p.minStake)}.` : null,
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
      {over && (
        <div className="use-row">
          <p>Max {usdFloor(cap)} for this one right now.</p>
          <Key
            small
            plain
            lit={false}
            label={`Use ${usdFloor(cap)}`}
            onClick={() => {
              p.onStake(cap);
              setText(usdWhole(cap).slice(1));
            }}
          />
        </div>
      )}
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
        BTC {p.side === "Above" ? "above" : "below"} {price(p.strike)} at {timeLocal(p.ts)} {dateShort(p.ts)} ({hourUtc(p.ts)} UTC).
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
            Pyth BTC/USD, the earliest price recorded on chain at or after {atBothSec(p.ts)}, within {count(Number(p.settleWindowS) / 60, "minute", "minutes")}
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
// The guest key (lib/guest.ts) is always offered: first when the browser has no wallet, after the wallets it has.
// With no wallet in the browser the list names three. On a desktop each links to its install page; on a phone (a coarse
// pointer and no hover, never the user agent) Phantom and Solflare open this page inside their own browser by their
// documented browse links (docs.phantom.com and docs.solflare.com, "other methods: browse", url and ref encoded);
// Backpack documents no browse link, so it keeps its install page.
const here = () => encodeURIComponent(location.href);
const ref = () => encodeURIComponent(location.origin);
const WALLETS: { name: string; install: string; browse: (() => string) | null }[] = [
  { name: "Phantom", install: "https://phantom.com/download", browse: () => `https://phantom.com/ul/browse/${here()}?ref=${ref()}` },
  { name: "Solflare", install: "https://solflare.com/download", browse: () => `https://solflare.com/ul/v1/browse/${here()}?ref=${ref()}` },
  { name: "Backpack", install: "https://backpack.app/download", browse: null },
];
const onPhone = () => matchMedia("(pointer: coarse) and (hover: none)").matches;

/** `onFirstGuest`: this browser's guest key is being made, so it holds nothing yet; the parent closes the list. */
export function WalletListSheet({ open, onClose, onFirstGuest }: { open: boolean; onClose: () => void; onFirstGuest: () => void }) {
  const { wallets, select } = useWallet();
  const found = wallets.filter(
    (w) => w.adapter.name !== GUEST && (w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable),
  );
  const phone = open && onPhone();
  const guest = (
    <>
      <button
        type="button"
        className={btn("quiet", true)}
        onClick={() => {
          const made = guestIsNew();
          select(GUEST);
          if (made) onFirstGuest();
          else onClose();
        }}
      >
        Use a guest key
      </button>
      <p className="sub">A key made and kept in this browser. No wallet needed.</p>
    </>
  );
  return (
    <Sheet open={open} onClose={onClose} title="Connect a wallet">
      {found.length === 0 ? (
        <>
          {guest}
          {WALLETS.map((w) => (
            <a
              key={w.name}
              className={btn("quiet", true)}
              href={phone && w.browse !== null ? w.browse() : w.install}
              target={phone && w.browse !== null ? undefined : "_blank"}
              rel="noreferrer"
            >
              {phone && w.browse !== null ? `Open in ${w.name}` : `Install ${w.name}`}
            </a>
          ))}
          <p className="sub">lean paper runs on Solana Devnet with test money. Set your wallet to Devnet.</p>
        </>
      ) : (
        <>
          {found.map((w) => (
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
          ))}
          {guest}
        </>
      )}
    </Sheet>
  );
}
