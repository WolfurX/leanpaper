// GET /api/positions/:owner and /api/position/:id (SPEC 6.1): Position accounts with the live chance, ended positions
// from the claim records, and the claim indexer's backfill by signature for positions with neither.
import { Hono } from "hono";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import type { Connection } from "@solana/web3.js";
import { feeWinI, sync } from "../lib/fees.ts";
import { claimRecord, getClaim, getPrint, listClaims, putClaim, reply } from "../lib/log.ts";
import type { ClaimRecord } from "../lib/log.ts";
import { lerp, ladderT } from "../lib/pricing.ts";
import {
  PROGRAM_ID,
  STATUS_OPEN,
  STATUS_VOIDED,
  TOKEN_2022,
  ata,
  claimedEvents,
  decodeExpiry,
  decodePosition,
  decodeStake,
  decodeUser,
  listAccounts,
  pda,
  programFor,
  rpc,
} from "../lib/program.ts";
import type { Expiry, Position } from "../lib/program.ts";
import { mintI } from "../lib/supply.ts";
import { loadCore } from "./market.ts";
import type { App, Core } from "./market.ts";

export const positions = new Hono<App>();

const BACKFILL_MAX = 20;
// The closing transaction of a Position is the newest one on its address (getSignaturesForAddress answers newest
// first), so a few signatures are enough and an address with a long history costs no more than a short one.
const BACKFILL_SIGS = 3;

/**
 * The claim record of a Position that is gone, from the Claimed event in its closing transaction. A node that fails
 * answers null (no record found), so a page reads 404 or an empty list instead of a 500.
 */
async function backfill(env: App["Bindings"], conn: Connection, position: PublicKey): Promise<ClaimRecord | null> {
  try {
    const program = programFor(conn);
    for (const s of (await conn.getSignaturesForAddress(position, { limit: BACKFILL_SIGS })).slice(0, BACKFILL_SIGS)) {
      if (s.err !== null) continue;
      const t = await conn.getTransaction(s.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
      const ev = claimedEvents(program, t?.meta?.logMessages ?? []).find((x) => x.position.equals(position));
      if (ev === undefined) continue;
      const record = claimRecord(ev, s.signature, s.slot, null);
      await putClaim(env.LOG, record);
      return record;
    }
  } catch (e) {
    console.error("backfill", position.toBase58(), e);
  }
  return null;
}

type Row = Record<string, unknown>;

function row(key: PublicKey, p: Position, e: Expiry, core: Core, print: unknown): Row {
  const strikeU = e.base + p.strikeIdx * e.step;
  const base: Row = {
    position: key.toBase58(),
    owner: p.owner.toBase58(),
    seq: p.seq,
    expiry_ts: e.ts,
    side: p.side === 0n ? "Above" : "Below",
    strike_idx: p.strikeIdx,
    strike: strikeU,
    stake: p.stake,
    payout: p.payout,
    q_ppm: p.qPpm,
    p_side_ppm: p.pSidePpm,
    spot_open: p.spotOpen,
    f_win_ppm: e.fWinPpm,
    net: p.payout - feeWinI(e.fWinPpm, p.payout, p.stake),
    opened_ts: p.openedTs,
  };
  if (e.status === STATUS_OPEN) {
    const t = e.curveTs === 0n ? "OutsideLadder" : ladderT(strikeU, e.sRef, core.spot.price, e.base, e.step);
    const settling = BigInt(Math.floor(Date.now() / 1000)) >= e.ts;
    return { ...base, state: settling ? "settling" : "open", print: settling ? print : undefined, p_mid: typeof t === "string" ? null : lerp(e.mid, t) };
  }
  const final = { ...base, print, settle_price: e.settlePrice, settle_publish_time: e.settlePublishTime };
  if (e.status === STATUS_VOIDED) return { ...final, state: "refunded", amount: p.stake };
  const won = p.side === 0n ? e.iStar > p.strikeIdx : e.iStar <= p.strikeIdx;
  return won
    ? { ...final, state: "won" }
    : { ...final, state: "lost", mint: mintI(e.rateE, p.basis) };
}

// One answer per owner per isolate for 15 s: each answer lists the owner's KV claim records, and Workers KV is billed
// per list beyond the plan's included amount.
const ownerMemo = new Map<string, { at: number; body: string }>();
const OWNER_TTL_MS = 15_000;

positions.get("/api/positions/:owner", async (c) => {
  const memoKey = c.req.param("owner");
  const memo = ownerMemo.get(memoKey);
  if (memo !== undefined && Date.now() - memo.at < OWNER_TTL_MS) {
    return new Response(memo.body, { headers: { "content-type": "application/json" } });
  }
  let owner: PublicKey;
  try {
    owner = new PublicKey(c.req.param("owner"));
  } catch {
    return reply({ error: "owner is not a public key" }, 400);
  }
  const conn = rpc(c.env);
  const program = programFor(conn);
  const lean = ata(owner, pda.lean(), TOKEN_2022);
  const [core, mine, [userInfo, stakeInfo, leanInfo, usdcInfo]] = await Promise.all([
    loadCore(conn),
    listAccounts(conn, program, "position", decodePosition, [{ memcmp: { offset: 8, bytes: owner.toBase58() } }]),
    conn.getMultipleAccountsInfo([pda.user(owner), pda.stake(owner), lean, ata(owner, pda.musdc())]),
  ]);
  const expiryKeys = [...new Set(mine.map((m) => m.account.expiry.toBase58()))].map((k) => new PublicKey(k));
  // An owner with no User account has no claim records (they are written only for a position, and no instruction
  // closes a User), so the KV list waits for the first batch and runs beside the expiry read, only for an owner who
  // has one. The daily KV list cap reads as no ended positions rather than a failed page.
  type Claims = Awaited<ReturnType<typeof listClaims>>;
  const [infos, ended] = await Promise.all([
    expiryKeys.length === 0 ? [] : conn.getMultipleAccountsInfo(expiryKeys),
    userInfo === null ? ([] as Claims) : listClaims(c.env.LOG, owner.toBase58()).catch((): Claims => []),
  ]);
  const expiries = new Map(expiryKeys.map((k, n) => [k.toBase58(), infos[n] === null ? null : decodeExpiry(program, infos[n]!.data)]));
  const open: Row[] = [];
  for (const { pubkey, account: p } of mine) {
    const e = expiries.get(p.expiry.toBase58());
    if (e) open.push(row(pubkey, p, e, core, await getPrint(c.env.LOG, Number(e.ts))));
  }

  // seq below User.next_seq with neither an account nor a record: a claim made outside the Worker.
  const have = new Set([...mine.map((m) => String(m.account.seq)), ...ended.map((r) => r.seq)]);
  const user = userInfo === null ? null : decodeUser(program, userInfo.data);
  const nextSeq = user === null ? 0n : user.nextSeq;
  let tried = 0;
  for (let seq = 0n; seq < nextSeq && tried < BACKFILL_MAX; seq++) {
    if (have.has(String(seq))) continue;
    tried++;
    const r = await backfill(c.env, conn, pda.position(owner, seq));
    if (r !== null) ended.push(r);
  }

  const stake = stakeInfo === null ? null : decodeStake(program, stakeInfo.data);
  const leanBalance = leanInfo === null ? 0n : leanInfo.data.readBigUInt64LE(64);
  const res = reply({
    owner: owner.toBase58(),
    open,
    ended,
    token: {
      lean: leanBalance,
      // When faucet() accepts this owner again: User.faucet_at plus the cooldown, 0 for an owner who never took any.
      faucet_amount: core.config.params.faucetAmount,
      faucet_next_ts: user === null || user.faucetAt === 0n ? 0n : user.faucetAt + core.config.params.faucetCooldownS,
      staked: stake?.amount ?? 0n,
      pending: stake === null ? 0n : sync(stake.amount, core.pool.accRewardPerToken, stake.accSnapshot, stake.pending)[0],
      usdc: usdcInfo === null ? 0n : usdcInfo.data.readBigUInt64LE(64),
    },
  });
  if (ownerMemo.size > 2_000) ownerMemo.clear();
  ownerMemo.set(memoKey, { at: Date.now(), body: await res.clone().text() });
  return res;
});

positions.get("/api/position/:id", async (c) => {
  let key: PublicKey;
  try {
    key = new PublicKey(c.req.param("id"));
  } catch {
    return reply({ error: "id is not a public key" }, 400);
  }
  const conn = rpc(c.env);
  const program = programFor(conn);
  const info = await conn.getAccountInfo(key);
  if (info !== null && info.owner.equals(PROGRAM_ID)) {
    let p: Position;
    try {
      p = decodePosition(program, info.data);
    } catch {
      return reply({ error: "no such position" }, 404);
    }
    const [core, ex, sigs] = await Promise.all([loadCore(conn), conn.getAccountInfo(p.expiry), conn.getSignaturesForAddress(key, { limit: 10 })]);
    if (ex === null) return reply({ error: "no such position" }, 404);
    const e = decodeExpiry(program, ex.data);
    const openTx = sigs.length === 0 ? null : sigs[sigs.length - 1].signature;
    return reply({ position: { ...row(key, p, e, core, await getPrint(c.env.LOG, Number(e.ts))), open_tx: openTx } });
  }
  // An account that exists and is neither the program's nor a System-owned empty one cannot be a closed Position (that
  // address is a PDA of the program; anyone can only send it lamports), so there is nothing to walk.
  if (info !== null && !(info.owner.equals(SystemProgram.programId) && info.data.length === 0)) return reply({ error: "no such position" }, 404);
  const record = (await getClaim(c.env.LOG, key.toBase58())) ?? (await backfill(c.env, conn, key));
  if (record === null) return reply({ error: "no such position" }, 404);
  return reply({ ended: record, print: record.expiry_ts === null ? null : await getPrint(c.env.LOG, Number(record.expiry_ts)) });
});
