// Positions (SPEC 7.6): Open from the owner's Position accounts, Ended from the claim records, 50 rows a page.
import { useState } from "react";
import type { ReactNode } from "react";
import type { ClaimRecord, Row } from "../lib/api.ts";
import { count, dateShort, lean, pct, price, usd, usdWhole } from "../lib/format.ts";
import { Trunc, useWalletData } from "../components/wallet.tsx";
import { Link } from "../main.tsx";

const PAGE = 50;

const what = (side: string, strike: string, ts: string) => `BTC ${side === "Above" ? "above" : "below"} ${price(strike)} · ${dateShort(ts)}`;

function openSub(r: Row): string {
  switch (r.state) {
    case "open":
      return r.p_mid === null || r.p_mid === undefined ? "Open" : `${pct(r.side === "Above" ? BigInt(r.p_mid) : 1_000_000n - BigInt(r.p_mid))} now`;
    case "settling":
      return "Settling";
    case "won":
      return `Won ${usd(r.net)} · sending`;
    case "lost":
      return `Lost ${usdWhole(r.stake)} · LEAN on the way`;
    default:
      return `Refunded ${usdWhole(r.stake)}`;
  }
}

function endedRow(r: ClaimRecord): [ReactNode, string, string] {
  const left =
    r.side === null || r.strike === null || r.expiry_ts === null ? (
      <>
        Position <Trunc s={r.position} />
      </>
    ) : (
      what(r.side === "0" ? "Above" : "Below", r.strike, r.expiry_ts)
    );
  if (r.outcome === "0") return [left, `${usdWhole(r.stake)} → ${usd(r.amount)}`, `Won ${usd(r.amount)}`];
  if (r.outcome === "1") return [left, `${usdWhole(r.stake)} → $0`, `Lost ${usdWhole(r.stake)} · +${lean(r.mint)} LEAN`];
  return [left, `${usdWhole(r.stake)} → ${usd(r.amount)}`, `Refunded ${usdWhole(r.amount)}`];
}

function Group({ title, rows }: { title: string; rows: { key: string; left: ReactNode; right: string; sub: string }[] }) {
  const [shown, setShown] = useState(PAGE);
  if (rows.length === 0) return null;
  return (
    <section>
      <h2>{title}</h2>
      <ul className="list">
        {rows.slice(0, shown).map((r) => (
          <li key={r.key}>
            <Link href={`/p/${r.key}`} className="item">
              <span>{r.left}</span>
              <span>{r.right}</span>
              <span className="sub">{r.sub}</span>
            </Link>
          </li>
        ))}
      </ul>
      {rows.length > shown && (
        <button type="button" className="btn-plain" onClick={() => setShown((n) => n + PAGE)}>
          Show {PAGE} more
        </button>
      )}
    </section>
  );
}

export function Positions() {
  const { owner, data, openList } = useWalletData();
  if (owner === null) {
    return (
      <main>
        <p>Connect a wallet to see your positions.</p>
        <button type="button" className="btn" onClick={openList}>
          Connect
        </button>
      </main>
    );
  }
  if (data === null) {
    return (
      <main>
        <p className="ph">0 open · $00 in · up to $00.00 back</p>
      </main>
    );
  }
  if (data.open.length === 0 && data.ended.length === 0) {
    return (
      <main>
        <p>No positions yet. Make one from the sentence.</p>
        <Link href="/" className="btn">
          Make one
        </Link>
      </main>
    );
  }
  const stakes = data.open.reduce((a, r) => a + BigInt(r.stake), 0n);
  const back = data.open.reduce((a, r) => a + BigInt(r.net), 0n);
  return (
    <main>
      <div>
        <p>
          {count(data.open.length, "open", "open")} · {usdWhole(stakes)} in · up to {usd(back)} back
        </p>
        <p className="muted">LEAN {lean(data.token.lean)}</p>
      </div>
      <Group
        title="Open"
        rows={data.open.map((r) => ({ key: r.position, left: what(r.side, r.strike, r.expiry_ts), right: `${usdWhole(r.stake)} → ${usd(r.net)}`, sub: openSub(r) }))}
      />
      <Group
        title="Ended (30 days)"
        rows={data.ended.map((r) => {
          const [left, right, sub] = endedRow(r);
          return { key: r.position, left, right, sub };
        })}
      />
    </main>
  );
}
