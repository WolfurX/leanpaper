// Wallet plumbing (SPEC 7.7): the owner (a fixture's pretend owner in dev), /api/positions polled while connected,
// one build -> sign -> send path for every action, the header button and the Wallet sheet.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { VersionedMessage, VersionedTransaction } from "@solana/web3.js";
import { build, fixtureNow, positions, send, usePoll } from "../lib/api.ts";
import type { BuildBody, PositionsResponse } from "../lib/api.ts";
import { GUEST } from "../lib/guest.ts";
import { dateShort, lean, num, timeLocal, trunc, usd, usdWhole } from "../lib/format.ts";
import { Link } from "../main.tsx";
import { btn } from "./paper.tsx";
import { Key } from "./hardware.tsx";
import { Sheet, WalletListSheet } from "./sheets.tsx";

const SITEKEY = "0x4AAAAAAFZd41H61bAfAIpf";

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        o: { sitekey: string; theme: "dark"; callback: (token: string) => void; "error-callback"?: () => void; "expired-callback"?: () => void },
      ) => string;
      remove: (id: string) => void;
    };
  }
}

type Ctx = {
  owner: string | null;
  data: PositionsResponse | null;
  refresh: () => void;
  openList: () => void;
  openWallet: () => void;
};
const WalletCtx = createContext<Ctx>({ owner: null, data: null, refresh: () => {}, openList: () => {}, openWallet: () => {} });
export const useWalletData = () => useContext(WalletCtx);

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

/** The base64 message of /api/build, signed by the wallet, as the base64 transaction /api/send takes. */
export function useSign(): (message: string) => Promise<string> {
  const { signTransaction } = useWallet();
  return useCallback(
    async (message: string) => {
      if (signTransaction === undefined) throw new Error("no wallet");
      const signed = await signTransaction(new VersionedTransaction(VersionedMessage.deserialize(unb64(message))));
      return b64(signed.serialize());
    },
    [signTransaction],
  );
}

/** ok, or the name that keys the failure lines: a program error, WalletRejected, Unconfirmed or Other. */
export type ActResult = { ok: true; signature: string; position: string | null } | { ok: false; error: string };
export type Step = "build" | "sign" | "send";

export function useAct(): (body: BuildBody, onStep?: (s: Step) => void, turnstileToken?: string) => Promise<ActResult> {
  const sign = useSign();
  return useCallback(
    async (body: BuildBody, onStep: (s: Step) => void = () => {}, turnstileToken?: string): Promise<ActResult> => {
      try {
        onStep("build");
        const built = await build(body);
        if (!("message" in built)) return { ok: false, error: built.error ?? "Other" };
        onStep("sign");
        let signed: string;
        try {
          signed = await sign(built.message);
        } catch (e) {
          const err = e as { name?: string; message?: string } | null;
          // The failure line stays plain; the wallet's own words go to the console so a failed sign can be diagnosed.
          console.error("lean paper: the wallet did not sign", err?.name, err?.message, e);
          // A wallet set to another Solana network refuses our devnet blockhash before it shows anything (Brave Wallet
          // on mainnet: "Blockhash is invalid or can not be validated").
          if (/blockhash/i.test(String(err?.message))) return { ok: false, error: "WrongNetwork" };
          const rejected = err?.name === "WalletSignTransactionError" || /reject|denied|cancel/i.test(String(err?.message));
          return { ok: false, error: rejected ? "WalletRejected" : "Other" };
        }
        onStep("send");
        // From here the transaction may be out. Only a refusal says nothing was sent; a dropped connection or any
        // other answer without a signature may have landed, so it reads as unconfirmed, never as "nothing was opened".
        let sent: Awaited<ReturnType<typeof send>>;
        try {
          sent = await send(signed, turnstileToken);
        } catch (e) {
          console.error("lean paper: no answer to the send", e);
          return { ok: false, error: "Unconfirmed" };
        }
        if (!("signature" in sent)) return { ok: false, error: "refusal" in sent ? (sent.error ?? "Other") : "Unconfirmed" };
        if (!sent.confirmed) return { ok: false, error: sent.error ?? (sent.err === undefined ? "Unconfirmed" : "Other") };
        return { ok: true, signature: sent.signature, position: built.position };
      } catch (e) {
        console.error("lean paper: the send failed", e);
        return { ok: false, error: "Other" };
      }
    },
    [sign],
  );
}

export function WalletData({ children }: { children: ReactNode }) {
  const { publicKey } = useWallet();
  const fx = fixtureNow();
  const owner = fx !== null ? (fx.wallet?.owner ?? null) : (publicKey?.toBase58() ?? null);
  const [n, setN] = useState(0);
  const polled = usePoll(owner === null ? null : `${owner}:${n}`, () => positions(owner!), 15_000);
  const [list, setList] = useState(false);
  const [sheet, setSheet] = useState(false);
  // A new guest key holds nothing, so its wallet tray (the faucet) opens in the place of the list: the list stays up
  // until the owner is here and both change in one render, or the list's history entry would go and take the tray
  // with it.
  useEffect(() => {
    if (owner !== null) setList(false);
  }, [owner]);
  const value: Ctx = {
    owner,
    data: owner !== null && polled.data?.owner === owner ? polled.data : null,
    refresh: () => setN((x) => x + 1),
    openList: () => setList(true),
    openWallet: () => setSheet(true),
  };
  return (
    <WalletCtx.Provider value={value}>
      {children}
      <WalletListSheet open={list && owner === null} onClose={() => setList(false)} onFirstGuest={() => setSheet(true)} />
      <WalletSheet open={sheet && owner !== null} onClose={() => setSheet(false)} />
    </WalletCtx.Provider>
  );
}

/** A middle-truncated identifier in two spans: `4xQ..9f`. */
export function Trunc({ s }: { s: string }) {
  const [head, tail] = trunc(s);
  return (
    <span className="trunc">
      <span>{tail === "" ? head : `${head}..`}</span>
      <span>{tail}</span>
    </span>
  );
}

/** The wallet in the top bar, a small plain key: Connect, or the address and the whole dollars of USDC. */
export function HeaderWallet() {
  const { owner, data, openList, openWallet } = useWalletData();
  if (owner === null) {
    return <Key className="lp-topbar__wallet" small plain lit={false} label="Connect" onClick={openList} />;
  }
  const usdc = data === null ? null : BigInt(data.token.usdc);
  return (
    <Key
      className="lp-topbar__wallet"
      small
      plain
      lit={false}
      ariaLabel="Wallet"
      onClick={openWallet}
      label={
        <>
          <Trunc s={owner} />
          {usdc !== null && <span>&nbsp;{usdWhole(usdc - (usdc % 1_000_000n))}</span>}
        </>
      }
    />
  );
}

function WalletSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { owner, data, refresh } = useWalletData();
  const { disconnect, wallet } = useWallet();
  const act = useAct();
  const box = useRef<HTMLDivElement>(null);
  const [round, setRound] = useState(0);
  const [token, setToken] = useState<string | null>(null);
  const [sending, setSending] = useState<"take" | "faucet" | null>(null);
  const busy = sending !== null;
  const [failed, setFailed] = useState<"take" | "faucet" | null>(null);
  const [wrongNet, setWrongNet] = useState(false);
  const [unsure, setUnsure] = useState(false);
  const [copied, setCopied] = useState(false);
  // What the faucet key's line says: the check is pending or failed, or test USDC was added.
  const [check, setCheck] = useState<"waiting" | "failed">("waiting");
  const [added, setAdded] = useState(false);
  // The faucet gives once per day per wallet (SPEC 6.5): while it cools the key is unlit and the line says when.
  const [cooled, setCooled] = useState(false);
  const nextTs = Number(data?.token.faucet_next_ts ?? 0);
  const cooling = nextTs > Date.now() / 1000;
  // What one take gives, as the chain has it (a fixture older than the field reads 100).
  const take = num(Number(BigInt(data?.token.faucet_amount ?? "100000000") / 1_000_000n));

  // One Turnstile token per faucet send: a used or failed token is replaced by rendering the widget again.
  useEffect(() => {
    if (!open || cooling || box.current === null || window.turnstile === undefined) return;
    setCheck("waiting");
    const id = window.turnstile.render(box.current, {
      sitekey: SITEKEY,
      theme: "dark",
      callback: setToken,
      "error-callback": () => setCheck("failed"),
      "expired-callback": () => setToken(null),
    });
    return () => {
      window.turnstile?.remove(id);
      setToken(null);
    };
  }, [open, round, cooling]);
  useEffect(() => {
    if (!open) setAdded(false);
  }, [open]);

  if (owner === null) return null;
  const run = async (kind: "take" | "faucet") => {
    setSending(kind);
    setFailed(null);
    setAdded(false);
    const r =
      kind === "take"
        ? await act({ kind: "claim_rewards", owner, feePayer: "house" })
        : await act({ kind: "faucet", owner, feePayer: "house", turnstileToken: token ?? undefined }, undefined, token ?? undefined);
    setSending(null);
    if (kind === "faucet") setRound((x) => x + 1);
    if (r.ok) {
      refresh();
      if (kind === "faucet") setAdded(true);
    }
    else {
      setWrongNet(r.error === "WrongNetwork");
      setUnsure(r.error === "Unconfirmed");
      setCooled(r.error === "FaucetCooldown");
      if (r.error === "FaucetCooldown") refresh();
      setFailed(kind);
    }
  };
  const copy = () => navigator.clipboard.writeText(owner).then(() => setCopied(true), () => setCopied(false));

  return (
    <Sheet open={open} onClose={onClose} title="Wallet">
      <div className="row">
        <span className="id">{owner}</span>
        <button type="button" className="link" onClick={copy}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {wallet?.adapter.name === GUEST && <p className="sub">Guest key, kept in this browser.</p>}
      <div className="row">
        <span>USDC</span>
        <span>{data === null ? <span className="ph">$00.00</span> : usd(data.token.usdc)}</span>
      </div>
      <div className="row">
        <span>LEAN {data === null ? "" : `${lean(data.token.lean)}, ${lean(data.token.staked)} staked`}</span>
        <Link href="/stake" className="link" onClick={onClose}>
          Stake
        </Link>
      </div>
      <div className="row">
        <span>Dividends {data === null ? "" : usd(data.token.pending)}</span>
        <button type="button" className="link" disabled={busy || data === null || BigInt(data.token.pending) === 0n} onClick={() => run("take")}>
          Take
        </button>
      </div>
      <div ref={box} className="turnstile" />
      <Key label={data === null ? "Get test USDC" : `Get ${take} test USDC`} lit={sending === "faucet" || (!busy && !cooling && token !== null)} held={sending === "faucet"} onClick={() => run("faucet")} />
      <p className="sub" role="status">
        {added
          ? `Added ${take} test USDC`
          : cooling
            ? `The next ${take} test USDC is ready at ${timeLocal(nextTs)}, ${dateShort(nextTs)}.`
          : busy || failed !== null
            ? ""
            : token !== null
              ? ""
              : check === "failed"
                ? (
                    <>
                      The check failed.{" "}
                      <button type="button" className="link" onClick={() => setRound((x) => x + 1)}>
                        Try again
                      </button>
                      .
                    </>
                  )
                : "Waiting for the check"}
      </p>
      {failed !== null && !(cooled && cooling) && (
        <p>
          {cooled
            ? "This wallet took test USDC too recently. Nothing was sent."
            : unsure
            ? "Couldn't confirm it. Check your balance before trying again."
            : wrongNet
            ? "Your wallet is on another Solana network. Switch it to Devnet. Nothing was sent."
            : failed === "take"
              ? "Couldn't take the dividends. Nothing was sent."
              : "Couldn't get test USDC. Nothing was sent."}{" "}
          {!cooled && (
            <button type="button" className="link" onClick={() => (failed === "take" ? run("take") : setFailed(null))}>
              Try again
            </button>
          )}
        </p>
      )}
      <button
        type="button"
        className={btn("quiet", true)}
        onClick={() => {
          onClose();
          disconnect().catch(() => {});
        }}
      >
        Disconnect
      </button>
    </Sheet>
  );
}
