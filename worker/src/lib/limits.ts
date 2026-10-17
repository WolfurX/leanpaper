// Send budgets and crank counters (SPEC 6.2, 6.3). Pure except the KV calls; every TTL here is at least 60 s.
import type { Env } from "./program.ts";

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

export async function ipHash(ip: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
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
