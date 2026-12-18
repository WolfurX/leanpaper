// The guest key (SPEC 7.7): a wallet for a visitor who has none. One keypair made in this browser and kept in its
// localStorage, so the same visitor comes back to the same positions. It only ever holds devnet test money. It signs
// the message of /api/build like any wallet; the house still pays the fee and signs after it.
import { BaseSignerWalletAdapter, WalletNotConnectedError, WalletReadyState } from "@solana/wallet-adapter-base";
import type { WalletName } from "@solana/wallet-adapter-base";
import { Keypair } from "@solana/web3.js";
import type { PublicKey, Transaction, TransactionVersion, VersionedTransaction } from "@solana/web3.js";

export const GUEST = "Guest key" as WalletName<"Guest key">;
const STORE = "lp:guest";

const kept = (): string | null => {
  try {
    return localStorage.getItem(STORE);
  } catch {
    return null;
  }
};

/** Whether this browser has no guest key yet, so the next connect makes one. */
export const guestIsNew = (): boolean => kept() === null;

/** The kept key. A kept value that is no key (cut short, edited) is replaced by a fresh one; a key that reads is never rewritten. */
function load(): Keypair {
  const k = kept();
  if (k !== null) {
    try {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(k) as number[]));
    } catch {
      // not a key: a fresh one takes its place below
    }
  }
  const made = Keypair.generate();
  try {
    localStorage.setItem(STORE, JSON.stringify([...made.secretKey]));
  } catch {
    // storage is off (a private window that refuses it): the key lasts as long as the page
  }
  return made;
}

export class GuestAdapter extends BaseSignerWalletAdapter<"Guest key"> {
  name = GUEST;
  url = "https://leanpaper.pages.dev";
  icon = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";
  supportedTransactionVersions: ReadonlySet<TransactionVersion> = new Set<TransactionVersion>(["legacy", 0]);
  // Loadable, not Installed: wallet-adapter reads an Installed adapter as a desktop wallet and drops the phone's own.
  readyState = WalletReadyState.Loadable;
  connecting = false;
  private key: Keypair | null = null;

  get publicKey(): PublicKey | null {
    return this.key?.publicKey ?? null;
  }

  async connect(): Promise<void> {
    if (this.key !== null) return;
    this.key = load();
    this.emit("connect", this.key.publicKey);
  }

  /** The key stays in the browser: connecting again brings the same one back. */
  async disconnect(): Promise<void> {
    this.key = null;
    this.emit("disconnect");
  }

  async signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T> {
    if (this.key === null) throw new WalletNotConnectedError();
    if ("version" in tx) tx.sign([this.key]);
    else tx.partialSign(this.key);
    return tx;
  }
}
