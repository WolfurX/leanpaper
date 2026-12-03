// The Position page (SPEC 7.5): the position is a receipt (components/receipt.tsx), at rest on the desk, with the chart
// under it. Under the receipt a small plate holds "Save receipt", a plain key that makes a PNG of the receipt as drawn
// (lib/snap.ts) for the share sheet or a download, and above it the claim as the lit key while a settled position is
// still on chain. A position that was just opened arrives from the Bet screen's printer with the record its receipt was
// printed from, so the same receipt is there at once.
import { useEffect, useRef, useState } from "react";
import { crank, history as getHistory, market, position, useNow, usePoll } from "../lib/api.ts";
import type { History, PositionResponse, Row } from "../lib/api.ts";
import { usd, usdWhole } from "../lib/format.ts";
import { Chart } from "../components/chart.tsx";
import { Key, Plate, Stage } from "../components/hardware.tsx";
import { claimOf, Receipt, subject } from "../components/receipt.tsx";
import { receiptPng, shareOrSave } from "../lib/snap.ts";
import { useAct, useWalletData } from "../components/wallet.tsx";
import "../desk.css";

/** The way back to the list, where the reader starts: a small plain key over the receipt, in every state of the page. */
const back = (
  <div className="pos-back">
    <Key href="/positions" small plain lit={false} label="Open Positions" />
  </div>
);

/** What the Bet screen hands over with the route: the record its printer printed and the BTC price it showed. */
export type Printed = { id: string; res: PositionResponse; spot: string | null };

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
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const cranked = useRef(false);
  // The hand-over belongs to the arrival, not to the address: it leaves the history entry once it is read, so a
  // reload or a walk back and forward reads the position afresh.
  const [handed] = useState(() => (history.state as { printed?: Printed } | null)?.printed ?? null);
  useEffect(() => {
    if (handed !== null) history.replaceState(null, "", location.href);
  }, [handed]);
  useEffect(() => {
    getHistory().then(setHist, () => {});
  }, []);

  const printed = handed?.id === id ? handed : null;
  const res = polled.data ?? printed?.res ?? null;
  const row: Row | null = res !== null && "position" in res ? res.position : null;

  // A visitor on a settling page is the fallback crank (SPEC 6.1): one POST, the Worker decides what is due.
  useEffect(() => {
    if (row?.state !== "settling" || cranked.current) return;
    cranked.current = true;
    crank().catch(() => {});
  }, [row?.state]);

  if (res === null) {
    if (polled.error !== null) {
      return (
        <main>
          {back}
          <h1 className="display-sm">No position with this id.</h1>
        </main>
      );
    }
    // the paper's place is held while the position is read
    return (
      <main>
        {back}
        <div className="lp-slip">
          <h1 className="lp-receipt__sentence sentence ph">You think BTC will be above $00,000.</h1>
        </div>
      </main>
    );
  }

  const { side, strike, ts, stake, net } = subject(res);
  const claim = claimOf(res);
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
      <Receipt id={id} res={res} spot={mk.data?.spot.price ?? printed?.spot ?? null} params={mk.data?.params ?? null} now={now} />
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
        <Chart history={hist} strike={BigInt(strike)} endTs={ts} side={side} pays={net === null ? null : `Pays ${usd(net)}`} lose={`Lose ${usdWhole(stake)}`} ends />
      )}
    </main>
  );
}
