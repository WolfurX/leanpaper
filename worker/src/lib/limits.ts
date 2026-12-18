// Send budgets and crank counters (SPEC 6.2, 6.3). Pure except the KV calls; every TTL here is at least 60 s.
import { clientKey } from "./guard.ts";
import type { Env } from "./program.ts";
import { inTurn } from "./turn.ts";

const TTL_S = 172_800;
const LOCK_TTL_S = 60;
export const CRANK_CALLS_PER_DAY = 20;

export type Counter = { n: number; lamports: number };
export type SendKeys = { wallet: string; ip: string; global: string };
export type Refusal = { refusal: "Budget"; which: string };

/** fee + max(0, balance - simulated); "FailClosed" when the fee or the simulated account is missing. */
export function charge(fee: bigint | null, balance: bigint, simulated: bigint | null): bigint | "FailClosed" {
  if (fee === null || simulated === null) return "FailClosed";
  return fee + (balance > simulated ? balance - simulated : 0n);
}

export function day(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/** The sha256 hex of the client's key (guard.ts clientKey): the address for IPv4, the /64 for IPv6. */
export async function ipHash(ip: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(clientKey(ip)));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function sendKeys(owner: string, hash: string, d: string): SendKeys {
  return { wallet: `rl:w:${owner}:${d}`, ip: `rl:ip:${hash}:${d}`, global: `rl:g:${d}` };
}

export async function readCounter(kv: KVNamespace, key: string): Promise<Counter> {
  return (await kv.get<Counter>(key, "json")) ?? { n: 0, lamports: 0 };
}

export async function readCounters(kv: KVNamespace, keys: SendKeys) {
  const [wallet, ip, global] = await Promise.all([keys.wallet, keys.ip, keys.global].map((k) => readCounter(kv, k)));
  return { wallet, ip, global };
}

/** Admits while n < MAX and lamports + charge <= LAMPORTS, wallet first, then the IP, then the global budget. */
export function admitSend(
  c: { wallet: Counter; ip: Counter; global: Counter },
  amount: bigint,
  env: Env,
): "ok" | Refusal {
  const over = (x: Counter, max: string) => x.n >= Number(max);
  const poor = (x: Counter, max: string) => BigInt(x.lamports) + amount > BigInt(max);
  if (over(c.wallet, env.SEND_WALLET_MAX)) return { refusal: "Budget", which: "wallet-sends" };
  if (poor(c.wallet, env.SEND_WALLET_LAMPORTS)) return { refusal: "Budget", which: "wallet-lamports" };
  if (over(c.ip, env.SEND_IP_MAX)) return { refusal: "Budget", which: "ip-sends" };
  if (over(c.global, env.SEND_GLOBAL_MAX)) return { refusal: "Budget", which: "global-sends" };
  if (poor(c.global, env.SEND_GLOBAL_LAMPORTS)) return { refusal: "Budget", which: "global-lamports" };
  return "ok";
}

export async function recordSend(kv: KVNamespace, keys: SendKeys, amount: bigint): Promise<void> {
  const c = await readCounters(kv, keys);
  const put = (key: string, x: Counter) =>
    kv.put(key, JSON.stringify({ n: x.n + 1, lamports: x.lamports + Number(amount) }), { expirationTtl: TTL_S });
  await Promise.all([put(keys.wallet, c.wallet), put(keys.ip, c.ip), put(keys.global, c.global)]);
}

// ---- admission (M7 review, 2026-12-03) ----
// The budget is charged before the transaction goes out, one admission at a time in this isolate, so two sends that
// arrive together cannot both be admitted against the same reading, and a counter that cannot be written refuses the
// send with nothing sent. A KV read can lag this isolate's own write, so what it wrote in the last 90 s wins over what
// it reads. Across isolates the counters are still last-write-wins: the strict bound is a Durable Object (SPEC 6.2).
const OWN_MS = 90_000;
const own = new WeakMap<object, Map<string, { c: Counter; at: number }>>();

function ownOf(kv: KVNamespace): Map<string, { c: Counter; at: number }> {
  let m = own.get(kv);
  if (m === undefined) own.set(kv, (m = new Map()));
  if (m.size > 5_000) m.clear();
  return m;
}

async function current(kv: KVNamespace, keys: SendKeys, now: number) {
  const read = await readCounters(kv, keys);
  const m = ownOf(kv);
  const pick = (key: string, c: Counter): Counter => {
    const mine = m.get(key);
    return mine !== undefined && now - mine.at < OWN_MS ? mine.c : c;
  };
  return { wallet: pick(keys.wallet, read.wallet), ip: pick(keys.ip, read.ip), global: pick(keys.global, read.global) };
}

/**
 * Writes the three counters; false when the turn was taken over meanwhile (lib/turn.ts). A writer that lost its turn
 * read the counters before the sends admitted since, so what it wrote is older than what they wrote: it leaves this
 * isolate's own record alone and puts the newer value back over its own.
 */
async function write(kv: KVNamespace, keys: SendKeys, c: { wallet: Counter; ip: Counter; global: Counter }, dn: number, amount: number, now: number, mine: () => boolean): Promise<boolean> {
  const m = ownOf(kv);
  const put = async (key: string, x: Counter) => {
    const next = { n: Math.max(0, x.n + dn), lamports: Math.max(0, x.lamports + amount) };
    await kv.put(key, JSON.stringify(next), { expirationTtl: TTL_S });
    if (mine()) {
      m.set(key, { c: next, at: now });
      return;
    }
    const newer = m.get(key);
    if (newer !== undefined) await kv.put(key, JSON.stringify(newer.c), { expirationTtl: TTL_S });
  };
  await Promise.all([put(keys.wallet, c.wallet), put(keys.ip, c.ip), put(keys.global, c.global)]);
  return mine();
}

// An admission is a few KV reads and writes. One still marked after this long was dropped with its request (lib/turn.ts)
// and the next send takes the turn. A live one that slow has lost its turn: it fails closed, nothing is sent for it,
// and its late write does not stand over the charges admitted since (review of 517c67b, 2026-12-03: it did, and set
// the global counter back by every send admitted while it ran).
const ADMIT_MS = 3_000;
const admitTurn = <T>(f: (mine: () => boolean) => Promise<T>): Promise<T> => inTurn("send", ADMIT_MS, f);

/** Admit and charge in one step: "ok" once the three counters hold this send, a Budget refusal, or "FailClosed". */
export function reserveSend(kv: KVNamespace, keys: SendKeys, amount: bigint, env: Env, now = Date.now()): Promise<"ok" | Refusal | "FailClosed"> {
  return admitTurn(async (mine) => {
    try {
      const c = await current(kv, keys, now);
      if (!mine()) return "FailClosed" as const;
      const admitted = admitSend(c, amount, env);
      if (admitted !== "ok") return admitted;
      if (!(await write(kv, keys, c, 1, Number(amount), now, mine))) return "FailClosed" as const;
      return "ok" as const;
    } catch {
      return "FailClosed" as const;
    }
  });
}

/** Give a reservation back when the transaction never went out. Best effort: a failure leaves the send charged. */
export function releaseSend(kv: KVNamespace, keys: SendKeys, amount: bigint, now = Date.now()): Promise<void> {
  return admitTurn(async (mine) => {
    try {
      const c = await current(kv, keys, now);
      // a release that lost its turn gives nothing back: the send stays charged
      if (mine()) await write(kv, keys, c, -1, -Number(amount), now, mine);
    } catch {
      // stays charged
    }
  });
}

export const crankKey = (hash: string, d: string) => `rl:crank:${hash}:${d}`;
export const crankSol = (d: string) => `crank:sol:${d}`;

/** Visitor calls today against CRANK_CALLS_PER_DAY; counts this one when it admits. */
export async function admitCrank(kv: KVNamespace, hash: string, d: string): Promise<boolean> {
  const key = crankKey(hash, d);
  const n = Number((await kv.get(key)) ?? 0);
  if (n >= CRANK_CALLS_PER_DAY) return false;
  await kv.put(key, String(n + 1), { expirationTtl: TTL_S });
  return true;
}

export async function spentToday(kv: KVNamespace, d: string): Promise<bigint> {
  return BigInt((await kv.get(crankSol(d))) ?? 0);
}

export async function lock(kv: KVNamespace): Promise<boolean> {
  if ((await kv.get("crank:lock")) !== null) return false;
  await kv.put("crank:lock", "1", { expirationTtl: LOCK_TTL_S });
  return true;
}

export async function unlock(kv: KVNamespace): Promise<void> {
  await kv.delete("crank:lock");
}
