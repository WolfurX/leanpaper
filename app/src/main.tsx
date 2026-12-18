// Entry and shell (SPEC 7.1): the fixture settles first, then the wallet provider (Standard Wallets and the guest key
// of lib/guest.ts, no ConnectionProvider: the app never talks to an RPC), the wallet data and a router of six routes.
import { Component, useEffect, useState } from "react";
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

/** The id as the address spells it. An escape cut off mid way (a share link that lost its end) cannot be decoded: the
 *  raw text goes on as the id, and the Position page says there is no such position. */
function segment(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function Route() {
  const path = usePath();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);
  const p = path.match(POSITION);
  if (p !== null) return <Position id={segment(p[1])} />;
  if (path === "/positions") return <Positions />;
  if (path === "/stake") return <Stake />;
  if (path === "/how") return <How />;
  if (path === "/app") return <Bet />;
  return <Landing />;
}

/** The screens whose drawn objects stand where a headline would: each carries its name as a heading that is read out, not drawn. */
const UNSEEN = new Set(["/app", "/positions", "/stake"]);

/**
 * A page that throws while it draws gives its place to one line, so a fault in one page never empties the whole
 * screen. The shell keys it by the path: leaving the page is what clears it, and the bar above it still works.
 */
class Guard extends Component<{ line: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  render(): ReactNode {
    return this.state.failed ? <main>{this.props.line}</main> : this.props.children;
  }
}

/** The landing has its own top bar; every other route sits under the app's wallet header. */
function Shell() {
  const path = usePath();
  // set here, above the guard, so a page that failed to draw still carries its own name and not the last page's
  useEffect(() => {
    document.title = title(path);
  }, [path]);
  const unseen = UNSEEN.has(path);
  const Line = unseen ? "p" : "h1"; // a page has one heading: where the shell prints none, the line is it
  return (
    <>
      {/^\/(app|positions|stake|how|p\/[^/]+)$/.test(path) ? <Header /> : null}
      {unseen ? <h1 className="unseen">{NAMES[path]}</h1> : null}
      <Guard key={path} line={<Line className="display-sm">This page could not be shown. Reload to try again.</Line>}>
        <Route />
      </Guard>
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
