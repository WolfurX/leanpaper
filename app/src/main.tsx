// Entry and shell (SPEC 7.1): the fixture settles first, then the wallet provider (Standard Wallets only, no
// ConnectionProvider: the app never talks to an RPC), the wallet data and a router of five routes.
import { useEffect, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { WalletProvider } from "@solana/wallet-adapter-react";
import { fixture } from "./lib/api.ts";
import { num } from "./lib/format.ts";
import { HeaderWallet, WalletData, useWalletData } from "./components/wallet.tsx";
import { Bet } from "./routes/bet.tsx";
import { How } from "./routes/how.tsx";
import { Position } from "./routes/position.tsx";
import { Positions } from "./routes/positions.tsx";
import { Stake } from "./routes/stake.tsx";
import "./styles.css";

// ---- router ----
const NAV = "lp:navigate";

export function navigate(path: string): void {
  history.pushState(null, "", path);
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

export function Link({ href, className, children, onClick }: { href: string; className?: string; children: ReactNode; onClick?: () => void }) {
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onClick?.();
    navigate(href);
  };
  return (
    <a href={href} className={className} onClick={go}>
      {children}
    </a>
  );
}

// ---- shell ----
function Header() {
  const { owner, data } = useWalletData();
  return (
    <header className="top">
      <span>
        <Link href="/" className="link display">
          lean paper
        </Link>
        <span className="muted">test money</span>
      </span>
      <nav>
        <Link href="/positions" className="link">
          {owner !== null && data !== null ? `Positions ${num(data.open.length)}` : "Positions"}
        </Link>
        <HeaderWallet />
      </nav>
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
  return <Bet />;
}

await fixture;
createRoot(document.getElementById("root")!).render(
  <WalletProvider wallets={[]} autoConnect>
    <WalletData>
      <Header />
      <Route />
    </WalletData>
  </WalletProvider>,
);
