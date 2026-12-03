// How (SPEC 7.9): one plain list, then the live numbers of /api/house and /api/market, each with its source. The
// pool's own figures read on one glass at the top with the age of the read; the caps and the rest are flat on the
// desk below, where the list says they are.
import type { ReactNode } from "react";
import { house, market, useNow, usePoll } from "../lib/api.ts";
import { age, atBothSec, dateShort, lean, monthDay, pct, price, sol, timeLocal, usd, usdWhole } from "../lib/format.ts";
import { explorerAccount, explorerTx } from "../lib/format.ts";
import { PayoutBook, busiest } from "../components/book.tsx";
import { Glass } from "../components/hardware.tsx";
import { Trunc } from "../components/wallet.tsx";
import "../desk.css";

// The program's keys by what they do, in plain words.
const KEY_NAMES: Record<string, string> = {
  admin: "Admin",
  guardian: "Guardian",
  vol_authority: "Chance poster",
  dev_wallet: "Dev wallet",
  treasury: "Treasury",
};

const signedUsd = (v: string) => (v.startsWith("-") ? `-${usd(v.slice(1))}` : usd(v));

function Line({ k, children, wide }: { k: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "row wide" : "row"}>
      <span>{k}</span>
      <span>{children}</span>
    </div>
  );
}

function Key({ k, v }: { k: string; v: string | null }) {
  return (
    <Line k={k} wide>
      {v === null ? (
        "none"
      ) : (
        <a className="link id" href={explorerAccount(v)} target="_blank" rel="noreferrer">
          {v}
        </a>
      )}
    </Line>
  );
}

export function How() {
  const now = useNow();
  const h = usePoll("house", () => house(), 60_000);
  const mk = usePoll("market", () => market(), 60_000);
  const H = h.data;
  const m = mk.data;
  const e = m === null ? null : (m.expiries.find((x) => Number(x.ts) - now / 1000 >= 5 * 86_400) ?? m.expiries[0] ?? null);
  const bookExp = m === null ? null : busiest(m.expiries, e);
  const ph = (v: string | null | undefined, f: (x: string) => string, holder: string) => (v === null || v === undefined ? <span className="ph">{holder}</span> : f(v));
  const window = m === null ? null : Number(m.params.settle_window_s) / 60;
  return (
    <main>
      <h1 className="display-sm">How it works</h1>
      <Glass className="board-glass">
        <dl className="hw-rows text">
          {(
            [
              ["Pool", H?.pool.e],
              ["Reserved", H?.pool.r],
              ["Free", H === null ? undefined : String(BigInt(H.pool.e) - BigInt(H.pool.r))],
            ] as const
          ).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd className="sentence-sm">{ph(v, usd, "$000,000.00")}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm hw-dim">{H === null ? <span className="ph">Read 00 s ago</span> : `Read ${age((now - h.fetchedAt) / 1000)} from the chain through /api/house`}</p>
      </Glass>
      <ol className="how">
        <li>Every position is against the house, one pool run by this program, not against other people. There is no order book.</li>
        <li>
          The chance is the options market's (Deribit) for that date and price. Our price adds a spread for the market's own disagreement about that
          strike and for the age of the price we open on, shown inside "chance" before you confirm. If you win, {ph(e?.f_win_ppm, pct, "0%")} of the
          profit goes to LEAN stakers and the dev wallet; if you lose, the house passes {ph(e?.c_loss_ppm, pct, "0%")} of your stake to them.
        </li>
        <li>
          Your payout and the fee split are reserved by the house when you open. The house only takes positions it can pay in the worst case; the caps
          are below. Anyone can add to the house pool; anything above its cap ({ph(H?.token.l_star, usdWhole, "$000,000")}) goes to LEAN stakers at the
          next settlement.
        </li>
        <li>
          Settlement. Devnet: the earliest Pyth BTC/USD price recorded on chain at or after {e === null ? "" : `${timeLocal(e.ts)} `}(08:00:00 UTC),
          within {window ?? ""} minutes. Pyth no longer
          publishes BTC on Solana devnet, so each minute we copy the price Pyth signs and publishes on Fogo to the devnet price account, where
          Pyth's program checks the signatures, and record it. A price we do not copy is skipped, and if none is recorded in the window every
          position on the date is refunded. Anyone with Pyth access could post an earlier price, which is why this mode is devnet only. Mainnet: the
          unique Pyth update with the first publish time at or after {e === null ? "" : `${timeLocal(e.ts)} `}(08:00:00 UTC), valid for 7 days from the expiry; after that every position on the
          date is refunded. We hold the only key that can fetch the mainnet print.
        </li>
        <li>Winnings go to your wallet when the house sends them, minutes after settlement, or when you claim from the position page. No early close.</li>
        <li>
          Lost positions mint LEAN on the fees the house kept on that position, at a rate that falls as the total grows; hard cap{" "}
          {ph(H?.token.cap, lean, "00,000,000")}. LEAN cannot be transferred for now. Staked LEAN earns half of all fees in USDC, plus pool equity
          above the cap. Devnet LEAN is test money: it never converts or migrates to a mainnet token.
        </li>
        <li>
          Who can do what: admin (parameters, which bind new expiries and new positions only, keys, pool deposits, withdrawals of free cash to the
          treasury, program upgrades; a multisig behind a timelock on mainnet), guardian (pause new positions), chance poster (posts each date's chance
          inside the bounds, pauses a date's chance). The upgrade authority can change anything.
        </li>
        <li>The numbers below, read from the chain and the house's own log through our server.</li>
      </ol>

      {bookExp !== null && m !== null && <PayoutBook exp={bookExp} spot={m.spot.price} day={dateShort(bookExp.ts)} readAt={mk.fetchedAt} />}

      {H !== null && (
        <>
          <section className="rows">
            <h2 className="label muted">Pool</h2>
            <Line k="Pool cap">{usd(H.token.l_star)}</Line>
            <Line k="Pool the caps are sized on">{usd(H.pool.e_ref)}</Line>
            {m?.expiries.map((x) => (
              <Line key={x.ts} k={`${monthDay(x.ts)} cap used`}>
                {pct(x.utilisation_ppm, 1)}
              </Line>
            ))}
          </section>
          <section className="rows">
            <h2 className="label muted">Last {H.settlements.length} settlements</h2>
            {H.settlements.length === 0 && <p className="muted">None yet.</p>}
            {H.settlements.map((s) => (
              <div key={s.ts} className="row">
                <span>
                  {dateShort(s.ts)}
                  <br />
                  <span className="sub">
                    {s.status === "voided" ? "Refunded, no price" : s.price === undefined ? s.status : s.status === "recorded" ? `${price(s.price)}, settling` : `${price(s.price)}`}
                    {s.publish_time === undefined || s.publish_time === "0" ? "" : `, published ${atBothSec(s.publish_time)}`}
                  </span>
                </span>
                {s.tx === null ? (
                  <span />
                ) : (
                  <a className="link" href={explorerTx(s.tx)} target="_blank" rel="noreferrer">
                    <Trunc s={s.tx} />
                  </a>
                )}
              </div>
            ))}
          </section>
          <section className="rows">
            <h2 className="label muted">House edge, 30 days</h2>
            <Line k="Realised">{signedUsd(H.edge_30d.realised)}</Line>
            <Line k="Model">{signedUsd(H.edge_30d.model)}</Line>
          </section>
          <section className="rows">
            <h2 className="label muted">Program</h2>
            <Key k="Program id" v={H.program.id} />
            <Key k="Upgrade authority" v={H.program.upgrade_authority} />
            <Key k="Vault" v={H.program.vault.key} />
            <Line k="Vault holds">{usd(H.program.vault.amount)}</Line>
            {Object.entries(H.program.keys).map(([k, v]) => (
              <Key key={k} k={KEY_NAMES[k] ?? k.replace(/_/g, " ")} v={v} />
            ))}
          </section>
          <section className="rows">
            <h2 className="label muted">LEAN</h2>
            <Line k="Supply">{lean(H.token.supply)}</Line>
            <Line k="Staked">{lean(H.token.staked)}</Line>
            <Line k="Cap">{lean(H.token.cap)}</Line>
            <Line k="h, basis minted on">{usd(H.token.h)}</Line>
          </section>
          <section className="rows">
            <h2 className="label muted">For the curious</h2>
            <p className="sub">What the house spends in SOL to run: the network fees it pays for you, settling and paying out, and posting the chance.</p>
            {(
              [
                ["Pays network fees", H.balances.fee_payer],
                ["Settles and pays out", H.balances.crank],
                ["Posts the chance", H.balances.vol_authority],
              ] as const
            ).map(([k, b]) => (
              <div key={k}>
                <Line k={k}>{sol(b.lamports)}</Line>
                {b.low !== null && (
                  <p>
                    {b.low}. {b.refill}.
                  </p>
                )}
              </div>
            ))}
            <Line k="Transactions it still pays for today">
              {H.send_budget_today.sends_left}, up to {sol(H.send_budget_today.lamports_left)}
            </Line>
          </section>
        </>
      )}
    </main>
  );
}
