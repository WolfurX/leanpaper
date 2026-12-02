// Entry and shell (SPEC 7.1): the fixture settles first, then the wallet provider (Standard Wallets only, no
// ConnectionProvider: the app never talks to an RPC), the wallet data and a router of six routes.
import { useEffect, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { WalletProvider } from "@solana/wallet-adapter-react";
import { fixture } from "./lib/api.ts";
import { num } from "./lib/format.ts";
import { HeaderWallet, WalletData, useWalletData } from "./components/wallet.tsx";
import { Bet } from "./routes/bet.tsx";
import { How } from "./routes/how.tsx";
import { Landing } from "./routes/landing.tsx";
import { Position } from "./routes/position.tsx";
import type { Printed } from "./routes/position.tsx";
import { Positions } from "./routes/positions.tsx";
import { Stake } from "./routes/stake.tsx";
import "./styles.css";

// ---- router ----
const NAV = "lp:navigate";

/** `state` rides the history entry: the Bet screen hands the Position page the record its printer just printed. */
export function navigate(path: string, state: { printed: Printed } | null = null): void {
  history.pushState(state, "", path);
  window.dispatchEvent(new Event(NAV));
}

export function usePath(): string {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    window.addEventListener("popstate", on);
    window.addEventListener(NAV, on);
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener(NAV, on);
    };
  }, []);
  return path;
}

export function Link({ href, className, children, onClick, ariaLabel }: { href: string; className?: string; children: ReactNode; onClick?: () => void; ariaLabel?: string }) {
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onClick?.();
    navigate(href);
  };
  return (
    <a href={href} className={className} onClick={go} aria-label={ariaLabel}>
      {children}
    </a>
  );
}

// ---- shell ----
/**
 * The top bar: the wordmark, test money, the links, and the wallet as a small key of plain plastic. It is never lit:
 * where connecting is the next step (the Bet screen, Positions, Stake, a claim) the screen's own key already leads to
 * the wallet list lit, one lit key a screen; where it is not (How, a position with nothing to claim), a lit cap in the
 * bar is seen before the page.
 */
function Header() {
  const { owner, data } = useWalletData();
  return (
    <header className="lp-topbar">
      <div className="lp-topbar__in">
        <Link href="/app" className="lp-brand lp-topbar__brand">
          <img className="lp-brand__mark" src="/favicon.svg" alt="" width="24" height="24" />
          <span className="lp-brand__word display">lean paper</span>
        </Link>
        <span className="lp-topbar__rest">
          <span className="lp-topbar__money text">test money</span>
          <nav className="lp-topbar__nav text" aria-label="Main">
            <Link href="/positions" className="lp-topbar__link">
              {owner !== null && data !== null ? `Positions ${num(data.open.length)}` : "Positions"}
            </Link>
            <Link href="/stake" className="lp-topbar__link lp-topbar__stake">
              Stake
            </Link>
            <Link href="/how" className="lp-topbar__link">
              How
            </Link>
          </nav>
        </span>
        <HeaderWallet />
      </div>
    </header>
  );
}

function Route() {
  const path = usePath();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);
  const p = path.match(/^\/p\/([^/]+)$/);
  if (p !== null) return <Position id={decodeURIComponent(p[1])} />;
  if (path === "/positions") return <Positions />;
  if (path === "/stake") return <Stake />;
  if (path === "/how") return <How />;
  if (path === "/app") return <Bet />;
  return <Landing />;
}

/** The landing has its own top bar; every other route sits under the app's wallet header. */
function Shell() {
  const path = usePath();
  return (
    <>
      {/^\/(app|positions|stake|how|p\/[^/]+)$/.test(path) ? <Header /> : null}
      <Route />
    </>
  );
}

await fixture;
createRoot(document.getElementById("root")!).render(
  <WalletProvider wallets={[]} autoConnect>
    <WalletData>
      <Shell />
    </WalletData>
  </WalletProvider>,
);
