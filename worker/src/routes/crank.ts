// POST /api/crank and the passes the scheduled handler shares with it (SPEC 6.1, 6.3).
import { Hono } from "hono";
import { PublicKey } from "@solana/web3.js";
import type { Connection, Keypair, TransactionInstruction } from "@solana/web3.js";
import { groups, smilePoints, snapshot } from "../lib/deribit.ts";
import type { Group, Snapshot } from "../lib/deribit.ts";
import { feeWinI } from "../lib/fees.ts";
import { baseFor, stepFor } from "../lib/ladder.ts";
import { admitCrank, crankSol, day, ipHash, lock, spentToday, unlock } from "../lib/limits.ts";
import { claimRecord, digestFor, getPrint, putClaim, putDay, putPrint, reply } from "../lib/log.ts";
import {
  STATUS_OPEN,
  STATUS_VOIDED,
  TOKEN_2022,
  TOKEN_PROGRAM,
  ata,
  claim,
  claimedEvents,
  closeExpiry,
  confirm,
  createExpiry,
  decodeExpiry,
  decodePosition,
  keypair,
  legacyTx,
  listAccounts,
  pda,
  programFor,
  recordSettlePrint,
  rpc,
  settleExpiry,
  sweepDev,
  voidExpiry,
} from "../lib/program.ts";
import type { Env } from "../lib/program.ts";
import { fitSmile, sviSmile } from "../lib/smile.ts";
import { mintI } from "../lib/supply.ts";
import { RELAY_HEADROOM } from "../lib/relay.ts";
import { loadCore } from "./market.ts";
import type { App } from "./market.ts";

export type Pass = "record" | "settle" | "void" | "claim" | "close" | "create" | "sweep";
export type Sel = { onKey: Pass[]; selfPaid: Pass[]; claimCreatesAta: boolean };

const SCHEDULED: Pass[] = ["record", "settle", "void", "claim", "close", "create", "sweep"];
const VISITOR_SELF: Pass[] = ["record", "settle", "void", "claim", "close"];
const TX_MAX = 1232;
/** Rent of a token account: (bytes + 128) x 5,080 (SPEC 5.1): USDC 165 bytes, LEAN 174 bytes. */
const ATA_RENT = { usdc: (165n + 128n) * 5080n, lean: (174n + 128n) * 5080n };

export function selectPasses(a: {
  visitor: boolean;
  crankLamports: bigint;
  reserve: bigint;
  spentToday: bigint;
  budget: bigint;
  recordPaused: boolean;
  claimPaused: boolean;
}): Sel {
  const active = (p: Pass) => !(p === "record" && a.recordPaused) && !(p === "claim" && a.claimPaused);
  if (!a.visitor) {
    return {
      onKey: SCHEDULED.filter(active),
      selfPaid: [],
      claimCreatesAta: a.crankLamports > a.reserve + RELAY_HEADROOM && a.spentToday < a.budget,
    };
  }
  // A visitor spends the key only on record and settle, and only above the settlement reserve.
  const above = a.crankLamports > a.reserve;
  return {
    onKey: above ? (["record", "settle"] as Pass[]).filter(active) : [],
    selfPaid: VISITOR_SELF.filter((p) => active(p) && !(above && (p === "record" || p === "settle"))),
    claimCreatesAta: false,
  };
}

/** create_expiry for one Deribit date: the step and base come from the spot and the fit's ATM vol (SPEC 1.1). */
export async function createIxFor(program: ReturnType<typeof programFor>, volAuthority: PublicKey, g: Group, snap: Snapshot, S: number) {
  const T = (g.ts - snap.fetchedAt / 1000) / (365 * 86400);
  const { F, points } = smilePoints(g.rows, T);
  const fit = fitSmile(points, T);
  if (fit === null) return null;
  const step = stepFor(S, sviSmile(fit.params, T)(Math.log(S / F)), T);
  if (step === null) return null;
  const base = BigInt(Math.round(baseFor(S, step) * 1e8));
  return createExpiry(program, { volAuthority, ts: BigInt(g.ts), base, step: BigInt(Math.round(step * 1e8)) });
}

/**
 * The passes of a five-minute firing. The 08:15 daily firing owns its own minute. The top of each hour retries the
 * create pass, so a failed Deribit read costs an hour of listings and not a day; dates already on chain are skipped
 * before any fit, so a retry with nothing to list costs one book read.
 */
export function fiveMinutePasses(at: Date): Pass[] {
  if (at.getUTCHours() === 8 && at.getUTCMinutes() === 15) return [];
  const passes: Pass[] = ["settle", "void", "claim", "close"];
  if (at.getUTCMinutes() === 0) passes.push("create");
  return passes;
}

/**
 * An ATA is created only while the pass leaves the key above the reserve plus what the print relay needs on the same
 * key (its VAA rent and fees: without it no print lands and the date voids), and the day's budget has room.
 */
export function ataAllowed(start: bigint, inPass: bigint, reserve: bigint, today: bigint, budget: bigint): boolean {
  return start - inPass > reserve + RELAY_HEADROOM && today + inPass < budget;
}

export type Ran = { pass: Pass; signature: string; claims?: number; events?: number; match?: boolean };
export type PassResult = { ran: Ran[]; selfPaid: { pass: Pass; message: string }[]; errors: { pass: Pass; error: string }[] };

/** The record, settle, void, claim, close, create and sweep passes; each transaction is simulated before it is sent. */
export async function runPasses(env: Env, conn: Connection, sel: Sel, payer?: PublicKey): Promise<PassResult> {
  const out: PassResult = { ran: [], selfPaid: [], errors: [] };
  const program = programFor(conn);
  const crank = keypair(env.CRANK_KEY);
  const vol = keypair(env.VOL_AUTHORITY_KEY);
  const core = await loadCore(conn);
  const all = (await listAccounts(conn, program, "expiry", decodeExpiry)).sort((a, b) => Number(a.account.ts - b.account.ts));
  const nowMs = Date.now();
  const now = BigInt(Math.floor(nowMs / 1000));
  const todayTs = (now / 86_400n) * 86_400n + 28_800n;
  const d = day(nowMs);
  const window = core.market.settleWindowS;
  const pushEarliest = core.market.settleMode.pushEarliest !== undefined;
  const reserve = BigInt(env.CRANK_RESERVE_LAMPORTS);
  const budget = BigInt(env.CRANK_SOL_BUDGET_LAMPORTS);
  const startLamports = BigInt(await conn.getBalance(crank.publicKey));
  const spentBefore = await spentToday(env.LOG, d);
  let spentInPass = 0n;

  /** Simulate, then either send on the key or hand the unsigned message to the visitor. */
  const submit = async (pass: Pass, ixs: TransactionInstruction[], signer: Keypair): Promise<Ran | null> => {
    const onKey = sel.onKey.includes(pass);
    if (!onKey && !(sel.selfPaid.includes(pass) && payer !== undefined)) return null;
    const tx = await legacyTx(conn, onKey ? signer.publicKey : payer!, ixs);
    if (tx.serialize().length > TX_MAX) return null;
    if (onKey) tx.sign([signer]);
    const sim = await conn.simulateTransaction(tx, { sigVerify: false, commitment: "processed" });
    if (sim.value.err !== null) return null;
    if (!onKey) {
      out.selfPaid.push({ pass, message: Buffer.from(tx.message.serialize()).toString("base64") });
      return null;
    }
    const signature = await conn.sendRawTransaction(tx.serialize(), { maxRetries: 3, preflightCommitment: "processed" });
    if ((await confirm(conn, signature)) !== "confirmed") return null;
    const ran: Ran = { pass, signature };
    out.ran.push(ran);
    return ran;
  };
  const guard = async (pass: Pass, f: () => Promise<void>) => {
    try {
      await f();
    } catch (e) {
      out.errors.push({ pass, error: String(e) });
    }
  };
  const wanted = (p: Pass) => sel.onKey.includes(p) || (sel.selfPaid.includes(p) && payer !== undefined);

  if (wanted("record") && pushEarliest) {
    await guard("record", async () => {
      const s = core.spot;
      for (const { pubkey, account: e } of all) {
        if (e.status !== STATUS_OPEN || e.ts !== todayTs || now > e.ts + window) continue;
        if (s.publishTime < e.ts || s.publishTime > e.ts + window) continue;
        if (e.recordPublishTime !== 0n && s.publishTime >= e.recordPublishTime) continue;
        const ran = await submit("record", [await recordSettlePrint(program, pubkey)], crank);
        if (ran !== null) {
          await putPrint(env.LOG, Number(e.ts), {
            price: String(s.price),
            conf: String(s.conf),
            publish_time: String(s.publishTime),
            recorded_sig: ran.signature,
          });
        }
      }
    });
  }

  if (wanted("settle") && pushEarliest) {
    await guard("settle", async () => {
      for (const { pubkey, account: e } of all) {
        if (e.status !== STATUS_OPEN || e.recordPublishTime === 0n || now < e.ts + window) continue;
        const ran = await submit("settle", [await settleExpiry(program, pubkey)], crank);
        if (ran !== null) {
          const after = decodeExpiry(program, (await conn.getAccountInfo(pubkey))!.data);
          await putPrint(env.LOG, Number(e.ts), { settled_sig: ran.signature, i_star: Number(after.iStar) });
        }
      }
    });
  }

  if (wanted("void") && pushEarliest) {
    await guard("void", async () => {
      for (const { pubkey, account: e } of all) {
        if (e.status !== STATUS_OPEN || now <= e.ts + window || e.recordPublishTime !== 0n) continue;
        await submit("void", [await voidExpiry(program, pubkey)], crank);
      }
    });
  }

  const claimed = new Map<string, number>();
  if (wanted("claim")) {
    await guard("claim", async () => {
      const onKey = sel.onKey.includes("claim");
      const usdc = pda.musdc();
      const lean = pda.lean();
      const created = new Set<string>();
      // Whatever happens below, the rent this pass paid is counted against the day (M7).
      try {
      for (const { pubkey, account: e } of all) {
        if (e.status === STATUS_OPEN) continue;
        const positions = await listAccounts(conn, program, "position", decodePosition, [
          { memcmp: { offset: 40, bytes: pubkey.toBase58() } },
        ]);
        const rows = positions.map(({ pubkey: key, account: p }) => {
          const won = p.side === 0n ? e.iStar > p.strikeIdx : e.iStar <= p.strikeIdx;
          const lost = e.status !== STATUS_VOIDED && !won;
          return { key, p, lost, ata: lost ? ata(p.owner, lean, TOKEN_2022) : ata(p.owner, usdc, TOKEN_PROGRAM) };
        });
        const present = new Set<string>();
        for (let i = 0; i < rows.length; i += 100) {
          const chunk = rows.slice(i, i + 100);
          const infos = await conn.getMultipleAccountsInfo(chunk.map((r) => r.ata));
          infos.forEach((info, n) => info !== null && present.add(chunk[n].ata.toBase58()));
        }
        const batch: typeof rows = [];
        const flush = async () => {
          while (batch.length > 0) {
            const feePayer = onKey ? crank.publicKey : payer!;
            const build = (rs: typeof rows) =>
              Promise.all(
                rs.map((r) =>
                  claim(program, { feePayer, owner: r.p.owner, expiry: pubkey, position: r.key, positionRentPayer: r.p.rentPayer, lost: r.lost, ownerSigns: false }),
                ),
              );
            // As many claims as fit one transaction, at most CLAIM_BATCH.
            let take = batch.length;
            while (take > 1 && (await legacyTx(conn, feePayer, await build(batch.slice(0, take)), PublicKey.default.toBase58())).serialize().length > TX_MAX) take--;
            const mine = batch.splice(0, take);
            const ran = await submit("claim", await build(mine), crank);
            if (ran === null) {
              for (const r of mine) if (created.delete(r.ata.toBase58())) spentInPass -= r.lost ? ATA_RENT.lean : ATA_RENT.usdc;
              continue;
            }
            claimed.set(pubkey.toBase58(), (claimed.get(pubkey.toBase58()) ?? 0) + mine.length);
            const t = await conn.getTransaction(ran.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
            const events = claimedEvents(program, t?.meta?.logMessages ?? []);
            ran.claims = mine.length;
            ran.events = events.length;
            ran.match = true;
            for (const r of mine) {
              const fee = feeWinI(e.fWinPpm, r.p.payout, r.p.stake);
              const amount = e.status === STATUS_VOIDED ? r.p.stake : r.lost ? 0n : r.p.payout - fee;
              const mint = r.lost ? mintI(e.rateE, r.p.basis) : 0n;
              const ev = events.find((x) => x.position.equals(r.key));
              ran.match &&= ev !== undefined && ev.amount === amount && ev.mint === mint && ev.owner.equals(r.p.owner);
              const record = claimRecord(
                { owner: r.p.owner, position: r.key, expiry: pubkey, seq: r.p.seq, outcome: BigInt(e.status === STATUS_VOIDED ? 2 : r.lost ? 1 : 0), amount, mint, stake: r.p.stake, payout: r.p.payout },
                ran.signature,
                t?.slot ?? 0,
                { expiryTs: e.ts, side: r.p.side, strike: e.base + r.p.strikeIdx * e.step, openedTs: r.p.openedTs, spotOpen: r.p.spotOpen },
              );
              await putClaim(env.LOG, record);
            }
          }
        };
        for (const r of rows) {
          const key = r.ata.toBase58();
          if (!present.has(key) && !created.has(key) && onKey) {
            const rent = r.lost ? ATA_RENT.lean : ATA_RENT.usdc;
            if (!sel.claimCreatesAta || !ataAllowed(startLamports, spentInPass + rent, reserve, spentBefore, budget)) continue;
            created.add(key);
            spentInPass += rent;
          }
          batch.push(r);
          if (batch.length >= Number(env.CLAIM_BATCH)) await flush();
        }
        await flush();
      }
      } finally {
        if (onKey && spentInPass > 0n) {
          await env.LOG.put(crankSol(d), String(spentBefore + spentInPass), { expirationTtl: 172_800 }).catch((e) => console.error("crank:sol", e));
        }
      }
    });
  }

  if (wanted("close")) {
    await guard("close", async () => {
      for (const { pubkey, account: e } of all) {
        const left = e.nOpen - BigInt(claimed.get(pubkey.toBase58()) ?? 0);
        if (e.status === STATUS_OPEN || left !== 0n) continue;
        await submit("close", [await closeExpiry(program, { expiry: pubkey, volAuthority: core.config.volAuthority })], crank);
      }
    });
  }

  if (sel.onKey.includes("create")) {
    await guard("create", async () => {
      const snap = await snapshot();
      const S = Number(core.spot.price) / 1e8;
      const have = new Set(all.map((x) => Number(x.account.ts)));
      for (const g of groups(snap)) {
        if (have.has(g.ts) || g.ts % 86_400 !== 28_800 || g.ts <= Number(now) || g.ts > Number(now) + 8 * 86_400) continue;
        const ix = await createIxFor(program, vol.publicKey, g, snap, S);
        if (ix === null) continue;
        await submit("create", [ix], vol);
      }
    });
  }

  if (wanted("sweep")) {
    await guard("sweep", async () => {
      if (core.pool.devAccrued > 0n && !core.config.devWallet.equals(PublicKey.default)) {
        await submit("sweep", [await sweepDev(program, core.config.devWallet)], crank);
      }
    });
  }
  return out;
}

/** The daily digest of today's 08:00 expiry, written once by the 15 8 firing. */
export async function writeDigest(env: Env, conn: Connection): Promise<void> {
  const program = programFor(conn);
  const nowMs = Date.now();
  const todayTs = BigInt(Math.floor(nowMs / 1000 / 86_400) * 86_400 + 28_800);
  const all = await listAccounts(conn, program, "expiry", decodeExpiry);
  const today = all.filter(({ account }) => account.ts === todayTs).map(({ account }) => ({ ts: account.ts, e: account }));
  if (today.length > 0) await putDay(env.LOG, day(nowMs), { ...digestFor(today), prints: await getPrint(env.LOG, Number(todayTs)) });
}

export const crank = new Hono<App>();

crank.post("/api/crank", async (c) => {
  const body = await c.req.json<{ payer?: string }>().catch(() => ({}) as { payer?: string });
  let payer: PublicKey | undefined;
  try {
    payer = body.payer === undefined ? undefined : new PublicKey(body.payer);
  } catch {
    return reply({ refusal: "BadRequest", detail: "payer is not a public key" }, 400);
  }
  const hash = await ipHash(c.req.header("cf-connecting-ip") ?? "unknown");
  const d = day(Date.now());
  if (!(await admitCrank(c.env.LOG, hash, d))) return reply({ refusal: "RateLimit" }, 429);
  if (!(await lock(c.env.LOG))) return reply({ refusal: "Locked" }, 409);
  try {
    const conn = rpc(c.env);
    const sel = selectPasses({
      visitor: true,
      crankLamports: BigInt(await conn.getBalance(keypair(c.env.CRANK_KEY).publicKey)),
      reserve: BigInt(c.env.CRANK_RESERVE_LAMPORTS),
      spentToday: await spentToday(c.env.LOG, d),
      budget: BigInt(c.env.CRANK_SOL_BUDGET_LAMPORTS),
      recordPaused: c.env.CRANK_RECORD_PAUSED === "1",
      claimPaused: c.env.CRANK_CLAIM_PAUSED === "1",
    });
    const res = await runPasses(c.env, conn, sel, payer);
    return reply({ ran: res.ran, selfPaid: res.selfPaid, errors: res.errors });
  } finally {
    await unlock(c.env.LOG);
  }
});
