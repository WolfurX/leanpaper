// The Position page (SPEC 7.5): the position is a receipt (components/receipt.tsx), at rest on the desk, with the chart
// under it. Under the receipt a small plate holds "Save receipt", a plain key that makes a PNG of the receipt as drawn
// (lib/snap.ts) for the share sheet or a download, and above it the claim as the lit key while a settled position is
// still on chain. A position that was just opened arrives from the Bet screen's printer with the record its receipt was
// printed from, so the same receipt is there at once.
import { useEffect, useRef, useState } from "react";
import { crank, history as getHistory, market, position, tape, useNow, usePoll } from "../lib/api.ts";
import type { History, PositionResponse, Row } from "../lib/api.ts";
import { statusOf } from "../lib/http.ts";
import { usd, usdWhole } from "../lib/format.ts";
import { Chart } from "../components/chart.tsx";
import { Key, Plate, Stage } from "../components/hardware.tsx";
import { claimOf, Receipt, subject } from "../components/receipt.tsx";
import type { Opened } from "../components/receipt.tsx";
import { receiptPng, shareOrSave } from "../lib/snap.ts";
import { useAct, useWalletData } from "../components/wallet.tsx";
import "../desk.css";

/** The way back to the list, where the reader starts: a small plain key over the receipt, in every state of the page. */
const back = (
  <div className="pos-back">
    <Key href="/positions" small plain lit={false} label="Open Positions" />
  </div>
);

/** A position's id is an account address: base58, 32 to 44 characters. Anything else names no position and is never asked for. */
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** What the Bet screen hands over with the route: the record its printer printed and the BTC price it showed. */
export type Printed = { id: string; res: PositionResponse; spot: string | null };

export function Position({ id }: { id: string }) {
  const { owner, data: mine, openList } = useWalletData();
  const act = useAct();
  const now = useNow();
  const [n, setN] = useState(0);
  const named = ADDRESS.test(id);
  const polled = usePoll(named ? `${id}:${n}` : null, () => position(id), 15_000);
  const mk = usePoll(named ? "market" : null, () => market(), 30_000);
  const [hist, setHist] = useState<History | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const cranked = useRef(false);
  // The hand-over belongs to the arrival, not to the address: it leaves the history entry once it is read, so a
  // reload or a walk back and forward reads the position afresh.
  const [handed] = useState(() => (history.state as { printed?: Printed } | null)?.printed ?? null);
  useEffect(() => {
    if (handed !== null) history.replaceState(null, "", location.href);
  }, [handed]);
  // The week of prices under the receipt is one read; a failed one is asked again every 5 s until it answers.
  useEffect(() => {
    if (!named) return;
    let live = true;
    let again = 0;
    const week = () =>
      getHistory().then(
        (h) => live && setHist(h),
        () => {
          if (live) again = window.setTimeout(week, 5_000);
        },
      );
    week();
    return () => {
      live = false;
      clearTimeout(again);
    };
  }, [named]);

  const printed = handed?.id === id ? handed : null;
  const res = named ? (polled.data ?? printed?.res ?? null) : null;
  const row: Row | null = res !== null && "position" in res ? res.position : null;

  // The position's opening lines, kept from the last live read, so its ended record still says when and at what it opened.
  const seen = useRef<Opened | null>(null);
  if (row !== null) seen.current = { opened_ts: row.opened_ts, spot_open: row.spot_open };
  // Whose position it is: the claim record's owner, the row's when the Worker sends it, the wallet's own list, else the
  // public tape (where a position opened from the spike comes from). Unknown, it reads as the viewer's.
  const [taped, setTaped] = useState<string | null>(null);
  const known = res === null ? null : "ended" in res ? res.ended.owner : (row?.owner ?? (mine?.open.some((r) => r.position === id) ? mine.owner : null));
  useEffect(() => {
    if (res === null || known !== null || taped !== null) return;
    tape().then((t) => setTaped(t.rows.find((r) => r.position === id)?.owner ?? null), () => {});
  }, [res === null, known]);
  const whose = known ?? taped;
  const stranger = whose !== null && whose !== owner;

  // A visitor on a settling page is the fallback crank (SPEC 6.1): one POST, the Worker decides what is due.
  useEffect(() => {
    if (row?.state !== "settling" || cranked.current) return;
    cranked.current = true;
    crank().catch(() => {});
  }, [row?.state]);

  if (res === null) {
    // No such position: an id that is no address, or the Worker's own word for it (404, or 400 for a key it cannot read).
    const status = statusOf(polled.error);
    if (!named || status === 404 || status === 400) {
      return (
        <main>
          {back}
          <h1 className="display-sm">No position with this id.</h1>
          <Stage>
            <Plate keycap={{ label: "Make a prediction", lit: true, href: "/app" }} />
          </Stage>
        </main>
      );
    }
    // the paper's place is held while the position is read; a read that failed is said, and the poll asks again
    return (
      <main>
        {back}
        <div className="lp-slip">
          <h1 className="lp-receipt__sentence sentence">
            <span className="ph">You think BTC will be above $00,000.</span>
          </h1>
        </div>
        {polled.error !== null && (
          <p className="text" role="status">
            Could not load this position. Trying again.
          </p>
        )}
      </main>
    );
  }

  const { side, strike, ts, stake, net, print } = subject(res);
  // a decided position: its settle print (none for a refund) and its own dates on the chart
  const decided = row !== null ? row.state === "won" || row.state === "lost" || row.state === "refunded" : true;
  const sPrice = row?.settle_price !== undefined && row.settle_price !== "0" ? row.settle_price : (print?.price ?? null);
  const sTime = row?.settle_publish_time !== undefined && row.settle_publish_time !== "0" ? row.settle_publish_time : (print?.publish_time ?? null);
  const from = Number(row?.opened_ts ?? seen.current?.opened_ts ?? (ts === null ? 0 : Number(ts) - 7 * 86_400));
  const refunded = row?.state === "refunded" || ("ended" in res && res.ended.outcome === "2");
  const settled = decided ? { price: refunded || sPrice === null ? null : BigInt(sPrice), ts: refunded || sTime === null ? null : Number(sTime), from } : undefined;
  const claim = stranger ? null : claimOf(res);
  const runClaim = async () => {
    if (owner === null) return openList();
    setBusy(true);
    setFailed(false);
    const r = await act({ kind: "claim", owner, feePayer: "house", args: { position: id } });
    setBusy(false);
    if (r.ok) setN((x) => x + 1);
    else setFailed(true);
  };

  const save = async () => {
    const el = document.querySelector<HTMLElement>("main .lp-receipt");
    if (el === null) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      await shareOrSave(await receiptPng(el), `lean-paper-${id.slice(0, 6)}.png`);
    } catch {
      setSaveFailed(true);
    }
    setSaving(false);
  };
  const saveKey = { label: "Save receipt", lit: false, held: saving, onClick: () => void save() };

  return (
    <main>
      {back}
      <Receipt
        id={id}
        res={res}
        spot={mk.data?.spot.price ?? printed?.spot ?? null}
        params={mk.data?.params ?? null}
        now={now}
        who={stranger ? whose : null}
        claimable={claim !== null}
        opened={seen.current}
      />
      {claim !== null && failed && (
        <p className="text">
          Couldn't claim this position. Nothing was sent.{" "}
          <button type="button" className="link" onClick={() => void runClaim()}>
            Try again
          </button>
        </p>
      )}
      {saveFailed && <p className="text">Couldn't make the image of this receipt.</p>}
      <Stage>
        {claim !== null ? (
          <Plate keycap={{ label: claim, lit: true, held: busy, onClick: () => void runClaim() }} also={saveKey} />
        ) : (
          <Plate keycap={{ ...saveKey, plain: true }} />
        )}
      </Stage>
      {strike !== null && side !== null && (
        <Chart
          history={hist}
          strike={BigInt(strike)}
          endTs={ts}
          side={side}
          pays={net === null ? null : `Pays ${usd(net)}`}
          lose={`Lose ${usdWhole(stake)}`}
          ends
          settled={settled}
        />
      )}
    </main>
  );
}
