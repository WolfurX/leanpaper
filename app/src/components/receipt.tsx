// A position as a receipt (SPEC 7.5): a live Position from the chain or an ended one from its claim record, printed in
// its state: the head (when it was opened, Open or the stamp), the sentence, the big line, the lines of where each
// number came from, the claim button on the paper and the transaction at the foot. The Position page shows it at
// rest; the Bet screen's printer prints the same slip from the same record the moment a position is confirmed.
import { useState } from "react";
import type { ReactNode } from "react";
import type { ClaimRecord, Params, PositionResponse, Print, Row, Side } from "../lib/api.ts";
import { countdown, dateShort, dateTime, explorerTx, hourUtc, lean, pct, price, signedPct, timeLocal, timeUtc, usd, usdWhole } from "../lib/format.ts";
import { btn, Items, Stamp } from "./paper.tsx";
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

/** `BTC was $84,512.33 (Pyth, published 08:03:41 UTC).` as a line: the price, with its source and time under it. */
const printed = (p: Print | null | undefined, priceU?: string, at?: string): Item | null =>
  priceU !== undefined && at !== undefined && priceU !== "0"
    ? { label: "BTC was", value: price(priceU), note: `Pyth, published ${timeUtc(at)}` }
    : p?.price !== undefined && p.publish_time !== undefined
      ? { label: "BTC was", value: price(p.price), note: `Pyth, published ${timeUtc(p.publish_time)}` }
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

/** The claim of a settled position that is still on chain: the page owns the wallet, the receipt shows the button. */
export type Claim = { busy: boolean; failed: boolean; run: () => void };

export function Receipt(p: { id: string; res: PositionResponse; spot: string | null; params: Params | null; now: number; claim?: Claim }) {
  const [copied, setCopied] = useState(false);
  const { id, params } = p;
  const { row, rec, print, side, strike, ts, stake } = subject(p.res);
  const nowS = p.now / 1000;

  let big: ReactNode = null;
  let tone: "won" | "lost" | null = null;
  let corner: ReactNode = null;
  let stamp: StampKind | null = null;
  const subs: string[] = [];
  const facts: (Item | null)[] = [];
  let minted: string | null = null;
  let claim: string | null = null;
  let foot: { label: string; sig: string } | null = null;
  if (row !== null) {
    const settled = printed(null, row.settle_price, row.settle_publish_time);
    const settleTx = print?.settled_sig === undefined ? null : txItem("Settlement tx", print.settled_sig);
    if (row.open_tx !== undefined && row.open_tx !== null) foot = { label: "Open tx", sig: row.open_tx };
    if (row.state === "open") {
      big = (
        <>
          <span className="lp-mark">{usd(row.net)}</span>
          <span className="lp-receipt__if sentence">if right</span>
        </>
      );
      corner = (
        <>
          Open
          <br />
          {countdown(Number(row.expiry_ts) - nowS)}
        </>
      );
      facts.push(
        row.p_mid === null || row.p_mid === undefined
          ? { label: "Chance when you opened", value: pct(row.p_side_ppm) }
          : {
              label: "Chance now",
              value: pct(row.side === "Above" ? BigInt(row.p_mid) : 1_000_000n - BigInt(row.p_mid)),
              note: `when you opened ${pct(row.p_side_ppm)}`,
            },
      );
      if (p.spot !== null) facts.push({ label: "BTC now", value: price(p.spot), note: `needs ${signedPct(row.strike, p.spot)}` });
    } else if (row.state === "settling") {
      big = "Settling";
      const t = Number(row.expiry_ts);
      if (params !== null) {
        const window = Number(params.settle_window_s);
        if (print?.price !== undefined && print.publish_time !== undefined) {
          subs.push(`Pyth posted ${price(print.price)} at ${timeUtc(print.publish_time)}. Settling at ${hourUtc(t + window)}.`);
        } else if (nowS < t + window) {
          subs.push(`Waiting for a Pyth price at or after ${hourUtc(t)} UTC to be recorded. Usually settled by ${hourUtc(t + window + CRON_SPACING_S)}.`);
        } else {
          subs.push(`No price was recorded in the ${window / 60}-minute window, so every position on this date gets its stake back.`);
        }
      }
    } else if (row.state === "won") {
      big = `Won ${usd(row.net)}`;
      tone = "won";
      subs.push("Sending to your wallet.");
      facts.push(settled, settleTx);
      claim = `Claim ${usd(row.net)}`;
    } else if (row.state === "lost") {
      big = `Lost ${usdWhole(row.stake)}`;
      tone = "lost";
      stamp = "lost";
      subs.push(`${lean(row.mint ?? "0")} LEAN on the way.`);
      facts.push(settled);
      claim = `Claim ${lean(row.mint ?? "0")} LEAN`;
    } else {
      big = `Refunded ${usdWhole(row.stake)}`;
      stamp = "void";
      subs.push("No valid price for this date, so every position on it gets its stake back.", "Refund on the way.");
      claim = `Claim ${usdWhole(row.stake)}`;
    }
  } else if (rec !== null) {
    const settled = printed(print);
    const settleTx = print?.settled_sig === undefined ? null : txItem("Settlement tx", print.settled_sig);
    if (rec.outcome === "0") {
      big = `Won ${usd(rec.amount)}`;
      tone = "won";
      stamp = "paid";
      subs.push("Sent to your wallet.");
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
  const fee = row !== null ? BigInt(row.payout) - BigInt(row.net) : rec?.outcome === "0" ? BigInt(rec.payout) - BigInt(rec.amount) : null;

  return (
    <article className="lp-receipt lp-slip">
      <header className="lp-receipt__head">
        <div className="lp-receipt__id">
          <span className="lp-receipt__brand sentence-sm">lean paper</span>
          {row !== null && <span className="lp-receipt__opened label">Opened {dateTime(row.opened_ts)}</span>}
        </div>
        {stamp !== null ? <Stamp kind={stamp} /> : corner !== null && <span className="lp-receipt__open label">{corner}</span>}
      </header>
      <h1 className="lp-receipt__sentence sentence">
        {side !== null && strike !== null && ts !== null ? (
          `You think BTC will be ${side === "Above" ? "above" : "below"} ${price(strike)} at ${timeLocal(ts)} ${dateShort(ts)}.`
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
          row === null ? null : { label: "Price at open", value: `${price(row.spot_open)} (Pyth)` },
          fee === null ? null : { label: "Fee", value: row !== null ? `${pct(row.f_win_ppm)} of the profit (${usd(fee)})` : usd(fee) },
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
      {claim !== null && p.claim !== undefined && (
        <div className="lp-receipt__act">
          {p.claim.failed && (
            <p className="text">
              Couldn't claim this position. Nothing was sent.{" "}
              <button type="button" className="link" onClick={p.claim.run}>
                Try again
              </button>
            </p>
          )}
          <button type="button" className={btn("ink", true)} disabled={p.claim.busy} onClick={p.claim.run}>
            {claim}
          </button>
        </div>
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
