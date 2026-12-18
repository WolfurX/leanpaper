// Entry and shell (SPEC 7.1): the fixture settles first, then the wallet provider (Standard Wallets and the guest key
// of lib/guest.ts, no ConnectionProvider: the app never talks to an RPC), the wallet data and a router of six routes.
import { useEffect, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { WalletProvider } from "@solana/wallet-adapter-react";
import { fixture } from "./lib/api.ts";
import { GuestAdapter } from "./lib/guest.ts";
import { num } from "./lib/format.ts";
import { Key } from "./components/hardware.tsx";
import { onTrayEntry } from "./components/sheets.tsx";
import { HeaderWallet, WalletData, useWalletData } from "./components/wallet.tsx";
import { Bet } from "./routes/bet.tsx";
import { How } from "./routes/how.tsx";
import { Landing } from "./routes/landing.tsx";
import { Position } from "./routes/position.tsx";
import type { Printed } from "./routes/position.tsx";
import { isOpen, Positions } from "./routes/positions.tsx";
import { Stake } from "./routes/stake.tsx";
import "./styles.css";

// ---- router ----
const NAV = "lp:navigate";

/**
 * `state` rides the history entry: the Bet screen hands the Position page the record its printer just printed. A page
 * reached from an open tray takes the tray's entry (components/sheets.tsx), so back from it never lands on a tray.
 */
export function navigate(path: string, state: { printed: Printed } | null = null): void {
  if (onTrayEntry()) history.replaceState(state, "", path);
  else history.pushState(state, "", path);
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

export function Link({
  href,
  className,
  children,
  onClick,
  ariaLabel,
  ariaCurrent,
}: {
  href: string;
  className?: string;
  children: ReactNode;
  onClick?: () => void;
  ariaLabel?: string;
  ariaCurrent?: "page";
}) {
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onClick?.();
    navigate(href);
  };
  return (
    <a href={href} className={className} onClick={go} aria-label={ariaLabel} aria-current={ariaCurrent}>
      {children}
    </a>
  );
}

// ---- shell ----
/**
 * The top bar: a strip of the body's graphite along the far edge of the desk. The wordmark is debossed in it and goes to
 * the landing, "test money" engraved small, the links are small latching keys of plain plastic (the page you are on
 * stays down; Predict is the Bet screen), and the wallet is a small plain key. Nothing in it is lit: where connecting
 * is the next step (the Bet screen, Positions,
 * Stake, a claim) the screen's own key already leads to the wallet list lit, one lit key a screen; where it is not
 * (How, a position with nothing to claim), a lit cap in the bar is seen before the page.
 */
function Header() {
  const { owner, data } = useWalletData();
  const path = usePath();
  return (
    <header className="lp-topbar hw-bar">
      <div className="lp-topbar__in">
        <Link href="/" className="lp-brand">
          <span className="lp-brand__word display">lean paper</span>
        </Link>
        <span className="lp-topbar__money label">test money</span>
        <nav className="lp-topbar__nav" aria-label="Main">
          <Key href="/app" small plain lit={false} down={path === "/app"} label="Predict" />
          <Key
            href="/positions"
            small
            plain
            lit={false}
            down={path === "/positions"}
            label={owner !== null && data !== null ? `Positions ${num(data.open.filter(isOpen).length)}` : "Positions"}
          />
          <Key href="/stake" small plain lit={false} down={path === "/stake"} className="lp-topbar__stake" label="Stake" />
          <Key href="/how" small plain lit={false} down={path === "/how"} label="How" />
        </nav>
        <HeaderWallet />
      </div>
    </header>
  );
}

/** What the tab, the history and a screen reader call each page: the page's name, then the product's. */
const NAMES: Record<string, string> = { "/app": "Predict", "/positions": "Positions", "/stake": "Stake", "/how": "How it works" };
const POSITION = /^\/p\/([^/]+)$/;

function title(path: string): string {
  const name = POSITION.test(path) ? "Position" : NAMES[path];
  return name === undefined ? "lean paper" : `${name}, lean paper`;
}

function Route() {
  const path = usePath();
  useEffect(() => {
    document.title = title(path);
    window.scrollTo(0, 0);
  }, [path]);
  const p = path.match(POSITION);
  if (p !== null) return <Position id={decodeURIComponent(p[1])} />;
  if (path === "/positions") return <Positions />;
  if (path === "/stake") return <Stake />;
  if (path === "/how") return <How />;
  if (path === "/app") return <Bet />;
  return <Landing />;
}

/** The screens whose drawn objects stand where a headline would: each carries its name as a heading that is read out, not drawn. */
const UNSEEN = new Set(["/app", "/positions", "/stake"]);

/** The landing has its own top bar; every other route sits under the app's wallet header. */
function Shell() {
  const path = usePath();
  return (
    <>
      {/^\/(app|positions|stake|how|p\/[^/]+)$/.test(path) ? <Header /> : null}
      {UNSEEN.has(path) ? <h1 className="unseen">{NAMES[path]}</h1> : null}
      <Route />
    </>
  );
}

const WALLETS = [new GuestAdapter()];

await fixture;
createRoot(document.getElementById("root")!).render(
  <WalletProvider wallets={WALLETS} autoConnect>
    <WalletData>
      <Shell />
    </WalletData>
  </WalletProvider>,
);
