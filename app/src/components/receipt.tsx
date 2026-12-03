// A position as a receipt (SPEC 7.5): a live Position from the chain or an ended one from its claim record, printed in
// its state: the head (when it was opened, Open or the stamp), the sentence, the big line, the lines of where each
// number came from and the transaction at the foot. The claim is not printed: the Position page sets its key on a
// plate under the receipt. The Position page shows it at rest; the Bet screen's printer prints the same slip from the
// same record the moment a position is confirmed.
import { useState } from "react";
import type { ReactNode } from "react";
import type { ClaimRecord, Params, PositionResponse, Print, Row, Side } from "../lib/api.ts";
import { atBoth, atBothSec, countdown, dateShort, dateTime, explorerTx, hourUtc, lean, pct, price, signedPct, timeLocal, usd, usdWhole } from "../lib/format.ts";
import { Items, Stamp } from "./paper.tsx";
import type { Item, StampKind } from "./paper.tsx";
import { Trunc } from "./wallet.tsx";

const CRON_SPACING_S = 300;

function Tx({ sig, children }: { sig: string; children: ReactNode }) {
  return (
    <a className="link" href={explorerTx(sig)} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

const txItem = (label: string, sig: string): Item => ({ label, value: <Tx sig={sig}><Trunc s={sig} /></Tx> });

/** `BTC was $84,512.33` as a line, with its source and its publish time (local, then UTC) under it. */
const printed = (p: Print | null | undefined, priceU?: string, at?: string): Item | null =>
  priceU !== undefined && at !== undefined && priceU !== "0"
    ? { label: "BTC was", value: price(priceU), note: `Pyth, published ${atBothSec(at)}` }
    : p?.price !== undefined && p.publish_time !== undefined
      ? { label: "BTC was", value: price(p.price), note: `Pyth, published ${atBothSec(p.publish_time)}` }
      : null;

/** What a position is about, from either record: the page's chart is drawn from the same reading as the receipt. */
export function subject(res: PositionResponse) {
  const row: Row | null = "position" in res ? res.position : null;
  const rec: ClaimRecord | null = "ended" in res ? res.ended : null;
  const side: Side | null = row?.side ?? (rec?.side === "0" ? "Above" : rec?.side === "1" ? "Below" : null);
  return {
    row,
    rec,
    print: row?.print ?? ("ended" in res ? res.print : null),
    side,
    strike: row?.strike ?? rec?.strike ?? null,
    ts: row?.expiry_ts ?? rec?.expiry_ts ?? null,
    stake: row?.stake ?? rec!.stake,
    net: row?.net ?? (rec?.outcome === "0" ? rec.amount : null),
  };
}

/** What claiming a settled position that is still on chain gets: the key's words on the Position page, else null. */
export function claimOf(res: PositionResponse): string | null {
  const row = "position" in res ? res.position : null;
  if (row === null) return null;
  if (row.state === "won") return `Claim ${usd(row.net)}`;
  if (row.state === "lost") return `Claim ${lean(row.mint ?? "0")} LEAN`;
  if (row.state === "refunded") return `Claim ${usdWhole(row.stake)}`;
  return null;
}

/** A live position's own lines, kept by the page that saw it: an ended receipt keeps "Opened" and "Price at open". */
export type Opened = { opened_ts: string; spot_open: string };

/**
 * `who` names the position's owner when the viewer is someone else (the heading says "4xQ..9f thinks", not "You think");
 * `claimable` says whether a Claim key stands under the receipt, so the lines never offer a claim that is not there.
 * `opened` carries the opening lines of a position this page saw live, for its ended record.
 */
export function Receipt(p: { id: string; res: PositionResponse; spot: string | null; params: Params | null; now: number; who?: string | null; claimable?: boolean; opened?: Opened | null }) {
  const [copied, setCopied] = useState(false);
  const { id, params } = p;
  const { row, rec, print, side, strike, ts, stake } = subject(p.res);
  const nowS = p.now / 1000;
  const name = p.who === undefined || p.who === null ? null : p.who;
  const opened = name === null ? "when you opened" : "when opened";
  const claimNow = p.claimable !== false ? " You can also claim it now." : "";
  const open = row ?? (rec?.opened_ts !== undefined && rec.spot_open !== undefined ? { opened_ts: rec.opened_ts, spot_open: rec.spot_open } : (p.opened ?? null));

  let big: ReactNode = null;
  let tone: "won" | "lost" | null = null;
  let corner: ReactNode = null;
  let stamp: StampKind | null = null;
  const subs: string[] = [];
  const facts: (Item | null)[] = [];
  let minted: string | null = null;
  let foot: { label: string; sig: string } | null = null;
  // The fee row is the fee on a win; a lost or refunded position paid none.
  let fee: bigint | null = null;
  let profit: bigint | null = null;
  const ifRight = (net: string) => (
    <>
      <span className="lp-mark">{usd(net)}</span>
      <span className="lp-receipt__if sentence">if right</span>
    </>
  );
  if (row !== null) {
    const settled = printed(null, row.settle_price, row.settle_publish_time);
    const settleTx = print?.settled_sig === undefined ? null : txItem("Settlement tx", print.settled_sig);
    if (row.open_tx !== undefined && row.open_tx !== null) foot = { label: "Open tx", sig: row.open_tx };
    if (row.state === "open" || row.state === "settling") fee = BigInt(row.payout) - BigInt(row.net);
    if (row.state === "open") {
      big = ifRight(row.net);
      corner = (
        <>
          Open
          <br />
          {countdown(Number(row.expiry_ts) - nowS)}
        </>
      );
      facts.push(
        row.p_mid === null || row.p_mid === undefined
          ? { label: name === null ? "Chance when you opened" : "Chance when opened", value: pct(row.p_side_ppm, 1) }
          : {
              label: "Chance now",
              value: pct(row.side === "Above" ? BigInt(row.p_mid) : 1_000_000n - BigInt(row.p_mid), 1),
              note: `${opened} ${pct(row.p_side_ppm, 1)}`,
            },
      );
      if (p.spot !== null) facts.push({ label: "BTC now", value: price(p.spot), note: `needs ${signedPct(row.strike, p.spot)}` });
    } else if (row.state === "settling") {
      // what it pays stays on the receipt until it is decided
      big = ifRight(row.net);
      corner = "Settling";
      const t = Number(row.expiry_ts);
      if (params !== null) {
        const window = Number(params.settle_window_s);
        if (print?.price !== undefined && print.publish_time !== undefined) {
          subs.push(`Pyth posted ${price(print.price)} at ${atBothSec(print.publish_time)}. Settling at ${atBoth(t + window)}.`);
        } else if (nowS < t + window) {
          subs.push(`Waiting for a Pyth price at or after ${atBoth(t)} to be recorded. Usually settled by ${atBoth(t + window + CRON_SPACING_S)}.`);
        } else {
          subs.push(`No price was recorded in the ${window / 60}-minute window, so every position on this date gets its stake back.`);
        }
      }
    } else if (row.state === "won") {
      big = `Pays ${usd(row.net)}`;
      tone = "won";
      fee = BigInt(row.payout) - BigInt(row.net);
      profit = BigInt(row.net) - BigInt(row.stake);
      subs.push(`The house sends it within minutes.${claimNow}`);
      facts.push(settled, settleTx);
    } else if (row.state === "lost") {
      big = `Lost ${usdWhole(row.stake)}`;
      tone = "lost";
      stamp = "lost";
      subs.push(`The house sends your LEAN within minutes.${claimNow}`);
      facts.push(settled, { label: "LEAN", value: `+${lean(row.mint ?? "0")}` });
    } else {
      big = `Refunded ${usdWhole(row.stake)}`;
      stamp = "void";
      subs.push("No valid price for this date, so every position on it gets its stake back.", `The house sends it within minutes.${claimNow}`);
    }
  } else if (rec !== null) {
    const settled = printed(print);
    const settleTx = print?.settled_sig === undefined ? null : txItem("Settlement tx", print.settled_sig);
    if (rec.outcome === "0") {
      big = `Paid ${usd(rec.amount)}`;
      tone = "won";
      stamp = "paid";
      fee = BigInt(rec.payout) - BigInt(rec.amount);
      profit = BigInt(rec.amount) - BigInt(rec.stake);
      subs.push(name === null ? "Sent to your wallet." : "Sent to the owner's wallet.");
      facts.push(settled, settleTx);
      foot = { label: "Payout tx", sig: rec.sig };
    } else if (rec.outcome === "1") {
      big = `Lost ${usdWhole(rec.stake)}`;
      tone = "lost";
      stamp = "lost";
      facts.push(settled);
      minted = lean(rec.mint);
      foot = { label: "Claim tx", sig: rec.sig };
    } else {
      big = `Refunded ${usdWhole(rec.amount)}`;
      stamp = "void";
      subs.push("No valid price for this date, so every position on it got its stake back.");
      foot = { label: "Refund tx", sig: rec.sig };
    }
  }
  const feePpm = row?.f_win_ppm ?? null;

  return (
    <article className="lp-receipt lp-slip">
      <header className="lp-receipt__head">
        <div className="lp-receipt__id">
          <span className="lp-receipt__brand sentence-sm">lean paper</span>
          {open !== null && <span className="lp-receipt__opened label">Opened {dateTime(open.opened_ts)}</span>}
        </div>
        {stamp !== null ? <Stamp kind={stamp} /> : corner !== null && <span className="lp-receipt__open label">{corner}</span>}
      </header>
      <h1 className="lp-receipt__sentence sentence">
        {side !== null && strike !== null && ts !== null ? (
          <>
            {name === null ? "You think" : <><Trunc s={name} /> thinks</>} BTC will be {side === "Above" ? "above" : "below"} {price(strike)} at {timeLocal(ts)}{" "}
            {dateShort(ts)} ({hourUtc(ts)} UTC).
          </>
        ) : (
          <>
            Position <Trunc s={id} />
          </>
        )}
      </h1>
      <div className="lp-receipt__state">
        <p className={`lp-receipt__figure display${tone === null ? "" : ` lp-receipt__figure--${tone}`}`}>{big}</p>
        {subs.map((s) => (
          <p key={s} className="text">
            {s}
          </p>
        ))}
      </div>
      <hr className="lp-receipt__rule" />
      <Items
        items={[
          ...facts,
          { label: "Put in", value: usd(stake) },
          profit === null ? null : { label: "Profit", value: usd(profit) },
          open === null ? null : { label: "Price at open", value: `${price(open.spot_open)} (Pyth)` },
          fee === null ? null : { label: "Fee", value: feePpm !== null ? `${pct(feePpm)} of the profit (${usd(fee)})` : usd(fee) },
          {
            label: (
              <>
                Position <Trunc s={id} />
              </>
            ),
            value: (
              <button type="button" className="link" onClick={() => navigator.clipboard.writeText(id).then(() => setCopied(true), () => setCopied(false))}>
                {copied ? "Copied" : "Copy"}
              </button>
            ),
          },
        ]}
      />
      {minted !== null && (
        <>
          <hr className="lp-receipt__rule" />
          <div className="lp-receipt__lean">
            <span className="lp-receipt__lean-label text">LEAN minted</span>
            <span className="display-sm">+{minted}</span>
          </div>
        </>
      )}
      {foot !== null && (
        <>
          <hr className="lp-receipt__rule" />
          <footer className="lp-receipt__sig">
            <span className="label">{foot.label}</span>
            <a className="lp-receipt__sig-value text-sm id" href={explorerTx(foot.sig)} target="_blank" rel="noreferrer">
              {foot.sig}
            </a>
          </footer>
        </>
      )}
    </article>
  );
}
