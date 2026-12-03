// Stake (SPEC 7.8): LEAN in the wallet, staked, dividends to take; each action one wallet signature, the house pays.
// LEAN is a points card on the desk, of the printer's plastic: what you hold on its glass with the dividends as the
// lit figure, the amount in its well, and the three actions as its keys, Stake the lit one.
import { useState } from "react";
import { market, usePoll } from "../lib/api.ts";
import type { BuildBody } from "../lib/api.ts";
import { lean, usd, usdWhole } from "../lib/format.ts";
import { Body, Glass, Key, Nameplate, Plate, Stage } from "../components/hardware.tsx";
import { parseAmount } from "../components/sheets.tsx";
import { useAct, useWalletData } from "../components/wallet.tsx";
import "../desk.css";

export function Stake() {
  const { owner, data, refresh, openList } = useWalletData();
  const mk = usePoll("market", () => market(), 60_000);
  const act = useAct();
  const [text, setText] = useState("");
  const [running, setRunning] = useState<"stake" | "unstake" | "take" | null>(null);
  const busy = running !== null;
  const [failed, setFailed] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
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
        <Stage>
          <Plate keycap={{ label: "Connect", lit: true, onClick: openList }} />
        </Stage>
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
  // Each action holds its key while it works, then says in one line what it did.
  const run = async (body: BuildBody, what: "stake" | "unstake" | "take", result: string) => {
    setRunning(what);
    setFailed(null);
    setDone(null);
    const r = await act(body);
    setRunning(null);
    if (r.ok) {
      setText("");
      setDone(result);
      refresh();
    } else setFailed(what);
  };
  const all = text.trim() === "";
  const empty = t !== null && wallet === 0n && staked === 0n && pending === 0n;
  const ph = (v: string) => <span className="ph">{v}</span>;
  return (
    <main>
      {line}
      {empty ? (
        <>
          <p>No LEAN yet. Lost positions mint it.</p>
          <Stage>
            <Plate keycap={{ label: "Make a prediction", lit: true, href: "/app" }} />
          </Stage>
        </>
      ) : (
        <>
          <Stage>
            <Body className="card">
              <Nameplate mark="lean paper" />
              <Glass className="card__glass">
                <dl className="hw-rows text">
                  <div>
                    <dt>LEAN in wallet</dt>
                    <dd className="sentence-sm">{t === null ? ph("00") : lean(t.lean)}</dd>
                  </div>
                  <div>
                    <dt>Staked</dt>
                    <dd className="sentence-sm">{t === null ? ph("00") : lean(t.staked)}</dd>
                  </div>
                  <div>
                    <dt>Dividends to take</dt>
                    <dd className="sentence-sm hw-lit">{t === null ? ph("$0.00") : usd(t.pending)}</dd>
                  </div>
                </dl>
              </Glass>
              <div className="lp-field card__field">
                <label htmlFor="lean-amount" className="label">
                  Amount of LEAN
                </label>
                <div className="lp-field__row">
                  <input
                    id="lean-amount"
                    className="lp-field__input hw-input"
                    type="text"
                    inputMode="decimal"
                    enterKeyHint="done"
                    autoComplete="off"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                  <Key small plain lit={false} label="All" onClick={() => setText(`${wallet / 1_000_000n}.${String(wallet % 1_000_000n).padStart(6, "0")}`)} />
                </div>
              </div>
              <Key
                label={`Stake ${all ? "all " : ""}${lean(stakeAmt)} LEAN`}
                lit={running === "stake" || !(busy || stakeAmt === 0n || stakeAmt > wallet)}
                held={running === "stake"}
                onClick={() => void run({ kind: "stake", owner, feePayer: "house", args: { amount: String(stakeAmt) } }, "stake", `Staked ${lean(stakeAmt)} LEAN`)}
              />
              <div className="card__keys">
                <Key
                  plain
                  lit={false}
                  disabled={busy || unstakeAmt === 0n || unstakeAmt > staked}
                  held={running === "unstake"}
                  label={`Unstake ${all ? "all " : ""}${lean(unstakeAmt)} LEAN`}
                  onClick={() => void run({ kind: "unstake", owner, feePayer: "house", args: { amount: String(unstakeAmt) } }, "unstake", `Unstaked ${lean(unstakeAmt)} LEAN`)}
                />
                <Key
                  plain
                  lit={false}
                  disabled={busy || pending === 0n}
                  held={running === "take"}
                  label={`Take ${usd(pending)}`}
                  onClick={() => void run({ kind: "claim_rewards", owner, feePayer: "house" }, "take", `Took ${usd(pending)}`)}
                />
              </div>
            </Body>
          </Stage>
          {done !== null && <p role="status">{done}</p>}
          {failed !== null && <p>Couldn't {failed === "take" ? "take the dividends" : `${failed} LEAN`}. Nothing was sent.</p>}
          <p className="sub">LEAN cannot be transferred for now; it can be staked and unstaked.</p>
        </>
      )}
    </main>
  );
}
