// Positions (SPEC 7.6): a column of stubs, each a receipt in a list. Open from the owner's Position accounts first,
// Ended from the claim records, 50 stubs a page. The summary reads on a small glass set in the desk. Beside your stubs
// (under them on a phone) everyone's latest receipts stand on the spike (components/spike.tsx, /api/tape): the screen's
// one drawn object, with or without a wallet.
import { useState } from "react";
import type { ReactNode } from "react";
import type { ClaimRecord, Row } from "../lib/api.ts";
import { count, dateShort, lean, pct, price, usd, usdWhole } from "../lib/format.ts";
import { btn, Stamp } from "../components/paper.tsx";
import type { StampKind } from "../components/paper.tsx";
import { Glass, Plate, Stage } from "../components/hardware.tsx";
import { Spike, useTape } from "../components/spike.tsx";
import { Trunc, useWalletData } from "../components/wallet.tsx";
import { Link } from "../main.tsx";
import "../desk.css";

const PAGE = 50;

/** What the stub prints: the position, stake and payout, the date with a LEAN note, and Open words or a stamp. */
type Stub = { key: string; what: ReactNode; amount: string; date: string | null; lean: string | null; word: string | null; stamp: StampKind | null };

/** Still open: not yet decided (open, or settling). A decided position still on chain is settled, not yet paid. */
export const isOpen = (r: Row): boolean => r.state === "open" || r.state === "settling";

const what = (side: string, strike: string) => `BTC ${side === "Above" ? "above" : "below"} ${price(strike)}`;

function openStub(r: Row): Stub {
  const base = { key: r.position, what: what(r.side, r.strike), amount: `${usdWhole(r.stake)} → ${usd(r.net)}`, date: dateShort(r.expiry_ts), lean: null, word: null, stamp: null };
  switch (r.state) {
    case "open":
      return { ...base, word: r.p_mid === null || r.p_mid === undefined ? "Open" : `${pct(r.side === "Above" ? BigInt(r.p_mid) : 1_000_000n - BigInt(r.p_mid), 1)} now` };
    case "settling":
      return { ...base, word: "Settling" };
    case "won":
      return { ...base, word: `Pays ${usd(r.net)}` };
    case "lost":
      return { ...base, lean: `+${lean(r.mint ?? "0")} LEAN`, stamp: "lost" };
    default:
      return { ...base, stamp: "void" };
  }
}

function endedStub(r: ClaimRecord): Stub {
  const named = r.side !== null && r.strike !== null && r.expiry_ts !== null;
  const base = {
    key: r.position,
    what: named ? (
      what(r.side === "0" ? "Above" : "Below", r.strike!)
    ) : (
      <>
        Position <Trunc s={r.position} />
      </>
    ),
    date: named ? dateShort(r.expiry_ts!) : null,
    lean: null,
    word: null,
  };
  if (r.outcome === "0") return { ...base, amount: `${usdWhole(r.stake)} → ${usd(r.amount)}`, stamp: "paid" };
  if (r.outcome === "1") return { ...base, amount: `${usdWhole(r.stake)} → $0`, lean: `+${lean(r.mint)} LEAN`, stamp: "lost" };
  return { ...base, amount: `${usdWhole(r.stake)} → ${usd(r.amount)}`, stamp: "void" };
}

function Group({ title, rows }: { title: string; rows: Stub[] }) {
  const [shown, setShown] = useState(PAGE);
  if (rows.length === 0) return null;
  return (
    <section className="group">
      <h2 className="label">{title}</h2>
      <ul className="stubs">
        {rows.slice(0, shown).map((r) => (
          <li key={r.key}>
            <Link href={`/p/${r.key}`} className="lp-stub lp-slip">
              <span className="lp-stub__row">
                <span className="lp-stub__what sentence-sm">{r.what}</span>
                <span className="lp-stub__amount sentence-sm">{r.amount}</span>
              </span>
              <span className="lp-stub__row">
                <span className="lp-stub__sub text-sm">
                  {r.date}
                  {r.lean !== null && <span className="lp-stub__lean"> {r.lean}</span>}
                </span>
                {r.stamp !== null ? <Stamp kind={r.stamp} small /> : <span className="lp-stub__state lp-stub__open label">{r.word}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {rows.length > shown && (
        <button type="button" className={btn("quiet", true)} onClick={() => setShown((n) => n + PAGE)}>
          Show {PAGE} more
        </button>
      )}
    </section>
  );
}

/** Your stubs, and everyone's on the spike. */
function Page({ children }: { children: ReactNode }) {
  const tp = useTape();
  const { owner } = useWalletData();
  return (
    <main>
      <div className="pos">
        <div className="pos__mine">{children}</div>
        <section className="pos__all" aria-labelledby="all-h">
          <h2 className="label" id="all-h">
            Everyone, latest
          </h2>
          <Spike polled={tp} not={owner} />
        </section>
      </div>
    </main>
  );
}

export function Positions() {
  const { owner, data, openList } = useWalletData();
  if (owner === null) {
    return (
      <Page>
        <p>Connect a wallet to see your positions.</p>
        <Stage>
          <Plate keycap={{ label: "Connect", lit: true, onClick: openList }} />
        </Stage>
      </Page>
    );
  }
  if (data === null) {
    return (
      <Page>
        <p className="ph">0 open, $00 in, up to $00.00 back</p>
      </Page>
    );
  }
  if (data.open.length === 0 && data.ended.length === 0) {
    return (
      <Page>
        <p>No positions yet. Make one from the sentence.</p>
        <Stage>
          <Plate keycap={{ label: "Make one", lit: true, href: "/app" }} />
        </Stage>
      </Page>
    );
  }
  const open = data.open.filter(isOpen);
  const unpaid = data.open.filter((r) => !isOpen(r));
  const stakes = open.reduce((a, r) => a + BigInt(r.stake), 0n);
  const back = open.reduce((a, r) => a + BigInt(r.net), 0n);
  return (
    <Page>
      <div className="tally">
        <Glass className="tally__glass">
          <p className="text">
            {count(open.length, "open", "open")}, {usdWhole(stakes)} in, up to {usd(back)} back
          </p>
          <p className="text-sm hw-dim">LEAN {lean(data.token.lean)}</p>
        </Glass>
      </div>
      <Group title="Open" rows={open.map(openStub)} />
      <Group title="Settled, not yet paid" rows={unpaid.map(openStub)} />
      <Group title="Ended (30 days)" rows={data.ended.map(endedStub)} />
    </Page>
  );
}
