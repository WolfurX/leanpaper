// GET /api/tape: the receipt spike, what everyone is doing, read only. The newest positions across all wallets, at most
// 30: the open ones (and the settled ones not yet claimed) from the Position accounts, and the ended ones from the claim
// records that /api/send and the crank write from each Claimed event (SPEC 6.2). Owners travel in full; the app shortens
// them on screen.
//
// Cost. The answer is kept 10 s in isolate memory and a burst takes turns on one read, so a read is at most two RPC calls
// (getProgramAccounts on Position, getMultipleAccountsInfo on their expiries) every 10 s per isolate, and only while
// someone has a spike on screen (30 s until 2026-12-04, when the RPC plan's allowance grew tenfold). The claim records
// are listed once a minute per isolate (one KV list page in practice, at most LIST_PAGES), ranked by the expiration
// the list returns (each record is written with the same 30-day TTL, so expiration less 30 days is when it was written),
// and only the newest 30 are read; a record never changes, so each is read once per isolate. The other way, Claimed
// events from the program's recent transactions, costs a getTransaction per transaction and still needs these records
// for the side and strike, which the event does not carry and the closed Position no longer holds.
import { Hono } from "hono";
import type { Connection } from "@solana/web3.js";
import { PublicKey } from "@solana/web3.js";
import { feeWinI } from "../lib/fees.ts";
import { inTurn } from "../lib/turn.ts";
import { reply } from "../lib/log.ts";
import type { ClaimRecord } from "../lib/log.ts";
import { STATUS_OPEN, STATUS_VOIDED, decodeExpiry, decodePosition, listAccounts, programFor, rpc } from "../lib/program.ts";
import type { Env, Expiry, Position } from "../lib/program.ts";
import { mintI } from "../lib/supply.ts";
import type { App } from "./market.ts";

export const tape = new Hono<App>();

export const ROWS = 30;
const TTL_MS = 10_000;
const LIST_TTL_MS = 60_000;
const LIST_PAGES = 5;
const CLAIM_TTL_S = 30 * 86_400;
const MEMO_MAX = 2_000;

export type TapeRow = {
  position: string;
  owner: string;
  side: "Above" | "Below" | null;
  strike: bigint | null;
  expiry_ts: bigint | null;
  stake: bigint;
  /** What the position pays if right (open), or what its claim paid (ended): the net payout, the refund, 0 when lost. */
  net: bigint;
  /** LEAN base units a lost position minted or will mint. */
  mint: bigint | null;
  state: "open" | "settling" | "won" | "lost" | "refunded";
  /** True once claimed: the Position account is closed and the row is the claim record. */
  ended: boolean;
  /** Unix seconds: when it was opened, or when its claim record was written. */
  at: bigint;
};

export type Tape = { source: string; read_at: number; rows: TapeRow[] };

/** A Position account as a row, in its expiry's state; null when its expiry is gone. */
export function openRow(key: PublicKey, p: Position, e: Expiry | null, nowS: number): TapeRow | null {
  if (e === null) return null;
  const base = {
    position: key.toBase58(),
    owner: p.owner.toBase58(),
    side: p.side === 0n ? ("Above" as const) : ("Below" as const),
    strike: e.base + p.strikeIdx * e.step,
    expiry_ts: e.ts,
    stake: p.stake,
    net: p.payout - feeWinI(e.fWinPpm, p.payout, p.stake),
    mint: null,
    ended: false,
    at: p.openedTs,
  };
  if (e.status === STATUS_OPEN) return { ...base, state: BigInt(nowS) >= e.ts ? "settling" : "open" };
  if (e.status === STATUS_VOIDED) return { ...base, net: p.stake, state: "refunded" };
  const won = p.side === 0n ? e.iStar > p.strikeIdx : e.iStar <= p.strikeIdx;
  return won ? { ...base, state: "won" } : { ...base, net: 0n, mint: mintI(e.rateE, p.basis), state: "lost" };
}

/** A claim record as a row. A record the signature backfill wrote has no side, strike or date, and keeps them null. */
export function endedRow(r: ClaimRecord, at: number): TapeRow {
  const opt = (v: string | null) => (v === null ? null : BigInt(v));
  return {
    position: r.position,
    owner: r.owner,
    side: r.side === "0" ? "Above" : r.side === "1" ? "Below" : null,
    strike: opt(r.strike),
    expiry_ts: opt(r.expiry_ts),
    stake: BigInt(r.stake),
    net: BigInt(r.amount),
    mint: r.outcome === "1" ? BigInt(r.mint) : null,
    state: r.outcome === "0" ? "won" : r.outcome === "1" ? "lost" : "refunded",
    ended: true,
    at: BigInt(at),
  };
}

/** Newest first, at most n; a claimed position never also has an account, so the two lists do not overlap. */
export function newest(rows: TapeRow[], n = ROWS): TapeRow[] {
  return [...rows].sort((a, b) => (a.at === b.at ? (a.position < b.position ? -1 : 1) : a.at > b.at ? -1 : 1)).slice(0, n);
}

/** The claim:{position} keys (one colon; claim:{owner}:{seq} has two) with when each was written, newest first. */
export function claimKeys(keys: { name: string; expiration?: number }[]): { name: string; at: number }[] {
  return keys
    .filter((k) => k.name.split(":").length === 2 && typeof k.expiration === "number")
    .map((k) => ({ name: k.name, at: k.expiration! - CLAIM_TTL_S }))
    .sort((a, b) => b.at - a.at);
}

// ---- isolate memory ----
let listMemo: { at: number; keys: { name: string; at: number }[] } | null = null;
const records = new Map<string, ClaimRecord | null>();
let memo: { at: number; tape: Tape } | null = null;
// Two RPC calls and a few KV reads; a read still marked after this long went with its request (lib/turn.ts).
const READ_MS = 15_000;

/** Test hooks: the connection the route reads through, and a clean isolate. */
export const io = { connect: (env: Env): Connection => rpc(env) };
export function resetTape(): void {
  listMemo = null;
  records.clear();
  memo = null;
}

async function listed(kv: KVNamespace, nowMs: number): Promise<{ name: string; at: number }[]> {
  if (listMemo !== null && nowMs - listMemo.at < LIST_TTL_MS) return listMemo.keys;
  const all: { name: string; expiration?: number }[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < LIST_PAGES; page++) {
    const res = await kv.list({ prefix: "claim:", cursor });
    all.push(...res.keys);
    if (res.list_complete) break;
    cursor = res.cursor;
  }
  listMemo = { at: nowMs, keys: claimKeys(all) };
  return listMemo.keys;
}

/** One read of the tape: the Position accounts and their expiries, and the newest claim records. */
export async function readTape(conn: Connection, kv: KVNamespace, nowMs = Date.now()): Promise<Tape> {
  const program = programFor(conn);
  const nowS = Math.floor(nowMs / 1000);
  const [positions, keys] = await Promise.all([
    listAccounts(conn, program, "position", decodePosition),
    // the daily KV list cap reads as no ended positions rather than a failed answer
    listed(kv, nowMs).catch((e): { name: string; at: number }[] => {
      console.error("tape list", String(e));
      return [];
    }),
  ]);
  const expiryKeys = [...new Set(positions.map((p) => p.account.expiry.toBase58()))].map((k) => new PublicKey(k));
  const expiries = new Map<string, Expiry | null>();
  for (let i = 0; i < expiryKeys.length; i += 100) {
    const chunk = expiryKeys.slice(i, i + 100);
    const infos = await conn.getMultipleAccountsInfo(chunk);
    chunk.forEach((k, n) => expiries.set(k.toBase58(), infos[n] === null ? null : decodeExpiry(program, infos[n]!.data)));
  }
  const open: TapeRow[] = [];
  for (const { pubkey, account: p } of positions) {
    const row = openRow(pubkey, p, expiries.get(p.expiry.toBase58()) ?? null, nowS);
    if (row !== null) open.push(row);
  }

  const top = keys.slice(0, ROWS);
  const unread = top.filter((k) => !records.has(k.name));
  // a record never changes, so a read is kept; a failed read is not, and is tried again on the next read
  const got = await Promise.all(unread.map((k) => kv.get<ClaimRecord>(k.name, "json").then((r) => ({ r }), () => null)));
  if (records.size + unread.length > MEMO_MAX) records.clear();
  unread.forEach((k, n) => {
    const g = got[n];
    if (g !== null) records.set(k.name, g.r);
  });
  const ended: TapeRow[] = [];
  for (const k of top) {
    const r = records.get(k.name);
    if (r !== null && r !== undefined) ended.push(endedRow(r, k.at));
  }
  return {
    source: "Solana devnet: Position accounts, and the claim records written from each Claimed event",
    read_at: nowS,
    rows: newest([...open, ...ended]),
  };
}

tape.get("/api/tape", async (c) => {
  const stale = () => memo === null || Date.now() - memo.at >= TTL_MS;
  // A burst takes turns: the first reads, the rest find its answer.
  if (stale()) {
    await inTurn("tape", READ_MS, async () => {
      if (!stale()) return;
      const t = await readTape(io.connect(c.env), c.env.LOG, Date.now());
      memo = { at: Date.now(), tape: t };
    });
  }
  const t = memo!.tape;
  return reply({ ...t, age_s: Math.max(0, Math.floor(Date.now() / 1000) - t.read_at) });
});
