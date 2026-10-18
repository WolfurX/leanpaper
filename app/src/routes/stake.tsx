// Stake (SPEC 7.8): LEAN in the wallet, staked, dividends to take; each action one wallet signature, the house pays.
import { useState } from "react";
import { market, usePoll } from "../lib/api.ts";
import type { BuildBody } from "../lib/api.ts";
import { lean, usd, usdWhole } from "../lib/format.ts";
import { parseAmount } from "../components/sheets.tsx";
import { useAct, useWalletData } from "../components/wallet.tsx";

export function Stake() {
  const { owner, data, refresh, openList } = useWalletData();
  const mk = usePoll("market", () => market(), 60_000);
  const act = useAct();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const lStar = mk.data?.pool.l_star ?? null;
  const line = (
    <p>
      Staked LEAN earns half of every fee the house collects, paid in USDC at each settlement, plus any pool equity above{" "}
      {lStar === null ? <span className="ph">$000,000</span> : usdWhole(lStar)}.
    </p>
  );
  if (owner === null) {
    return (
      <main>
        {line}
        <p>Connect a wallet to stake LEAN.</p>
        <button type="button" className="btn" onClick={openList}>
          Connect
        </button>
      </main>
    );
  }
  const t = data?.token ?? null;
  const wallet = t === null ? 0n : BigInt(t.lean);
  const staked = t === null ? 0n : BigInt(t.staked);
  const pending = t === null ? 0n : BigInt(t.pending);
  const typed = parseAmount(text, 6);
  const stakeAmt = typed ?? wallet;
  const unstakeAmt = typed ?? staked;
  const run = async (body: BuildBody, what: string) => {
    setBusy(true);
    setFailed(null);
    const r = await act(body);
    setBusy(false);
    if (r.ok) {
      setText("");
      refresh();
    } else setFailed(what);
  };
  const empty = t !== null && wallet === 0n && staked === 0n && pending === 0n;
  return (
    <main>
      {line}
      {empty ? (
        <p>No LEAN yet. Lost positions mint it.</p>
      ) : (
        <>
          <div>
            <div className="row">
              <span>LEAN in wallet</span>
              <span>{t === null ? <span className="ph">00</span> : lean(t.lean)}</span>
            </div>
            <div className="row">
              <span>Staked</span>
              <span>{t === null ? <span className="ph">00</span> : lean(t.staked)}</span>
            </div>
            <div className="row">
              <span>Dividends to take</span>
              <span>{t === null ? <span className="ph">$0.00</span> : usd(t.pending)}</span>
            </div>
          </div>
          <div>
            <label htmlFor="lean-amount">Amount of LEAN</label>
            <div className="presets">
              <input id="lean-amount" type="text" inputMode="decimal" enterKeyHint="done" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} style={{ flex: "1 1 8rem", width: "auto" }} />
              <button type="button" className="btn-plain" onClick={() => setText(`${wallet / 1_000_000n}.${String(wallet % 1_000_000n).padStart(6, "0")}`)}>
                All
              </button>
            </div>
          </div>
          <button
            type="button"
            className="btn"
            disabled={busy || stakeAmt === 0n || stakeAmt > wallet}
            onClick={() => void run({ kind: "stake", owner, feePayer: "house", args: { amount: String(stakeAmt) } }, "stake")}
          >
            Stake {lean(stakeAmt)} LEAN
          </button>
          <button
            type="button"
            className="btn-plain"
            disabled={busy || unstakeAmt === 0n || unstakeAmt > staked}
            onClick={() => void run({ kind: "unstake", owner, feePayer: "house", args: { amount: String(unstakeAmt) } }, "unstake")}
          >
            Unstake {lean(unstakeAmt)} LEAN
          </button>
          <button type="button" className="btn-plain" disabled={busy || pending === 0n} onClick={() => void run({ kind: "claim_rewards", owner, feePayer: "house" }, "take")}>
            Take {usd(pending)}
          </button>
          {failed !== null && <p>Couldn't {failed === "take" ? "take the dividends" : `${failed} LEAN`}. Nothing was sent.</p>}
          <p className="sub">LEAN cannot be transferred for now; it can be staked and unstaked.</p>
        </>
      )}
    </main>
  );
}
