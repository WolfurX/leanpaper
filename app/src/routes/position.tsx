// The Position page (SPEC 7.5): a live Position from the chain or an ended one from its claim record, the big line by
// state, the rows of where each number came from, and the claim button through /api/build and /api/send.
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { crank, history as getHistory, market, position, useNow, usePoll } from "../lib/api.ts";
import type { ClaimRecord, History, Print, Row, Side } from "../lib/api.ts";
import { countdown, dateShort, dateTime, explorerTx, hourUtc, lean, pct, price, signedPct, timeLocal, timeUtc, usd, usdWhole } from "../lib/format.ts";
import { Chart } from "../components/chart.tsx";
import { Trunc, useAct, useWalletData } from "../components/wallet.tsx";

const CRON_SPACING_S = 300;

function Tx({ sig, children }: { sig: string; children: ReactNode }) {
  return (
    <a className="link" href={explorerTx(sig)} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

const printed = (p: Print | null | undefined, priceU?: string, at?: string) =>
  priceU !== undefined && at !== undefined && priceU !== "0"
    ? `BTC was ${price(priceU)} (Pyth, published ${timeUtc(at)}).`
    : p?.price !== undefined && p.publish_time !== undefined
      ? `BTC was ${price(p.price)} (Pyth, published ${timeUtc(p.publish_time)}).`
      : null;

export function Position({ id }: { id: string }) {
  const { owner, openList } = useWalletData();
  const act = useAct();
  const now = useNow();
  const [n, setN] = useState(0);
  const polled = usePoll(`${id}:${n}`, () => position(id), 15_000);
  const mk = usePoll("market", () => market(), 30_000);
  const [hist, setHist] = useState<History | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const cranked = useRef(false);
  useEffect(() => {
    getHistory().then(setHist, () => {});
  }, []);

  const res = polled.data;
  const row: Row | null = res !== null && "position" in res ? res.position : null;
  const rec: ClaimRecord | null = res !== null && "ended" in res ? res.ended : null;
  const print = row?.print ?? (res !== null && "ended" in res ? res.print : null);
  const params = mk.data?.params ?? null;

  // A visitor on a settling page is the fallback crank (SPEC 6.1): one POST, the Worker decides what is due.
  useEffect(() => {
    if (row?.state !== "settling" || cranked.current) return;
    cranked.current = true;
    crank().catch(() => {});
  }, [row?.state]);

  if (res === null) {
    return (
      <main>
        <h1 className="display">{polled.error === null ? <span className="ph">You think BTC will be above $00,000.</span> : "No position with this id."}</h1>
      </main>
    );
  }

  const side: Side | null = row?.side ?? (rec?.side === "0" ? "Above" : rec?.side === "1" ? "Below" : null);
  const strike = row?.strike ?? rec?.strike ?? null;
  const ts = row?.expiry_ts ?? rec?.expiry_ts ?? null;
  const stake = row?.stake ?? rec!.stake;
  const nowS = now / 1000;

  let big: ReactNode = null;
  const subs: ReactNode[] = [];
  let claim: string | null = null;
  if (row !== null) {
    const settled = printed(null, row.settle_price, row.settle_publish_time);
    const settleTx = print?.settled_sig === undefined ? null : <Tx sig={print.settled_sig}>Settlement tx</Tx>;
    if (row.state === "open") {
      const spot = mk.data?.spot.price ?? null;
      big = `${usd(row.net)} if right`;
      subs.push(`Open · ${countdown(Number(row.expiry_ts) - nowS)}`);
      subs.push(
        row.p_mid === null || row.p_mid === undefined
          ? `Chance when you opened ${pct(row.p_side_ppm)}`
          : `Chance now ${pct(row.side === "Above" ? BigInt(row.p_mid) : 1_000_000n - BigInt(row.p_mid))} · when you opened ${pct(row.p_side_ppm)}`,
      );
      if (spot !== null) subs.push(`BTC now ${price(spot)} · needs ${signedPct(row.strike, spot)}`);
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
      big = <span className="good">Won {usd(row.net)}</span>;
      subs.push("Sending to your wallet.", settled, settleTx);
      claim = `Claim ${usd(row.net)}`;
    } else if (row.state === "lost") {
      big = <span className="bad">Lost {usdWhole(row.stake)}</span>;
      subs.push(settled, `${lean(row.mint ?? "0")} LEAN on the way.`);
      claim = `Claim ${lean(row.mint ?? "0")} LEAN`;
    } else {
      big = `Refunded ${usdWhole(row.stake)}`;
      subs.push("No valid price for this date, so every position on it gets its stake back.", "Refund on the way.");
      claim = `Claim ${usdWhole(row.stake)}`;
    }
  } else if (rec !== null) {
    const settled = printed(print);
    const settleTx = print?.settled_sig === undefined ? null : <Tx sig={print.settled_sig}>Settlement tx</Tx>;
    if (rec.outcome === "0") {
      big = <span className="good">Won {usd(rec.amount)}</span>;
      subs.push(
        "Sent to your wallet.",
        settled,
        <>
          {settleTx} <Tx sig={rec.sig}>Payout tx</Tx>
        </>,
      );
    } else if (rec.outcome === "1") {
      big = <span className="bad">Lost {usdWhole(rec.stake)}</span>;
      subs.push(settled, `+${lean(rec.mint)} LEAN`, <Tx sig={rec.sig}>Claim tx</Tx>);
    } else {
      big = `Refunded ${usdWhole(rec.amount)}`;
      subs.push("No valid price for this date, so every position on it got its stake back.", <Tx sig={rec.sig}>Refund tx</Tx>);
    }
  }

  const runClaim = async () => {
    if (owner === null) return openList();
    setBusy(true);
    setFailed(false);
    const r = await act({ kind: "claim", owner, feePayer: "house", args: { position: id } });
    setBusy(false);
    if (r.ok) setN((x) => x + 1);
    else setFailed(true);
  };
  const net = row?.net ?? (rec?.outcome === "0" ? rec.amount : null);
  const fee = row !== null ? BigInt(row.payout) - BigInt(row.net) : rec?.outcome === "0" ? BigInt(rec.payout) - BigInt(rec.amount) : null;

  return (
    <>
      <main>
        <h1 className="display">
          {side !== null && strike !== null && ts !== null ? (
            `You think BTC will be ${side === "Above" ? "above" : "below"} ${price(strike)} at ${timeLocal(ts)} ${dateShort(ts)}.`
          ) : (
            <>
              Position <Trunc s={id} />
            </>
          )}
        </h1>
        <div>
          <p className="big display">{big}</p>
          {subs
            .filter((s) => s !== null)
            .map((s, i) => (
              <p key={i} className="muted">
                {s}
              </p>
            ))}
        </div>
        <div>
          <div className="row">
            <span>Put in</span>
            <span>{usd(stake)}</span>
          </div>
          {row !== null && (
            <div className="row">
              <span>Opened</span>
              <span>{dateTime(row.opened_ts)}</span>
            </div>
          )}
          {row?.open_tx !== undefined && row.open_tx !== null && (
            <div className="row">
              <span>Open tx</span>
              <Tx sig={row.open_tx}>
                <Trunc s={row.open_tx} />
              </Tx>
            </div>
          )}
          {row !== null && (
            <div className="row">
              <span>Price at open</span>
              <span>{price(row.spot_open)} (Pyth)</span>
            </div>
          )}
          {fee !== null && (
            <div className="row">
              <span>Fee</span>
              <span>{row !== null ? `${pct(row.f_win_ppm)} of the profit (${usd(fee)})` : usd(fee)}</span>
            </div>
          )}
          <div className="row">
            <span>
              Position <Trunc s={id} />
            </span>
            <button type="button" className="link" onClick={() => navigator.clipboard.writeText(id).then(() => setCopied(true), () => setCopied(false))}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
        {strike !== null && side !== null && (
          <Chart history={hist} strike={BigInt(strike)} endTs={ts} side={side} pays={net === null ? null : `Pays ${usd(net)}`} lose={`Lose ${usdWhole(stake)}`} ends />
        )}
      </main>
      {claim !== null && (
        <div className="bottom">
          {failed && (
            <p>
              Couldn't claim this position. Nothing was sent.{" "}
              <button type="button" className="link" onClick={() => void runClaim()}>
                Try again
              </button>
            </p>
          )}
          <button type="button" className="btn" disabled={busy} onClick={() => void runClaim()}>
            {claim}
          </button>
        </div>
      )}
    </>
  );
}
