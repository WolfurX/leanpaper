// GET /api/house (SPEC 6.1): the How page numbers, the three key balances with their low lines, the forward log's
// edges and the day's remaining send budget.
import { Hono } from "hono";
import type { Connection, PublicKey } from "@solana/web3.js";
import { day } from "../lib/limits.ts";
import { countPostsToday, getPrint, reply } from "../lib/log.ts";
import {
  STATUS_OPEN,
  decodeExpiry,
  kindOf,
  keypair,
  listAccounts,
  pda,
  programFor,
  rpc,
  upgradeAuthority,
} from "../lib/program.ts";
import type { Env } from "../lib/program.ts";
import { cap } from "../lib/supply.ts";
import { loadCore } from "./market.ts";
import type { App } from "./market.ts";

export const house = new Hono<App>();

const CREATE_EXPIRY_RENT = 17_434_560n;
const VOL_LOW = 200_000_000n;
const SETTLEMENTS = 30;

type Balance = { key: string; lamports: bigint; low: string | null; below_settlement_reserve?: boolean; refill: string };

function balances(env: Env, lamports: [bigint, bigint, bigint], keys: [PublicKey, PublicKey, PublicKey]): Record<string, Balance> {
  const feeLow = BigInt(env.FEE_PAYER_LOW_LAMPORTS);
  const reserve = BigInt(env.CRANK_RESERVE_LAMPORTS);
  const crankLow = reserve + BigInt(env.CRANK_SOL_BUDGET_LAMPORTS);
  const [fee, crank, vol] = lamports;
  return {
    fee_payer: {
      key: keys[0].toBase58(),
      lamports: fee,
      low: fee < feeLow ? "The key that pays network fees is below 1 SOL: two days of the global send budget are left" : null,
      refill: "Rizki tops it back to 6 SOL",
    },
    crank: {
      key: keys[1].toBase58(),
      lamports: crank,
      low: crank < crankLow ? "The key that settles and pays out is below its settlement reserve plus a day of its budget" : null,
      below_settlement_reserve: crank < reserve,
      refill: "Rizki tops it back to 3.05 SOL",
    },
    vol_authority: {
      key: keys[2].toBase58(),
      lamports: vol,
      low: vol < VOL_LOW ? "The key that posts the chance is below 0.2 SOL: about four days of worst-case posts" : null,
      refill: "Rizki tops it back to 1.6 SOL",
    },
  };
}

/** The settle_expiry signature of an expiry the Worker did not settle, from the signatures on the Expiry account. */
async function settleSig(conn: Connection, expiry: PublicKey): Promise<string | null> {
  for (const s of await conn.getSignaturesForAddress(expiry, { limit: 20 })) {
    if (s.err !== null) continue;
    const t = await conn.getTransaction(s.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    const ixs = t?.transaction.message.compiledInstructions ?? [];
    if (ixs.some((ix) => kindOf(ix.data) === "settle_expiry")) return s.signature;
  }
  return null;
}

// One answer per isolate per minute: the page polls this every 60 s from every open tab, and each answer costs two KV
// lists plus one per open date (Workers Free allows 1,000 lists a day) and a dozen RPC reads.
const HOUSE_TTL_MS = 60_000;
let houseMemo: { at: number; body: string } | null = null;
/** A KV list that cannot be served (the daily list cap) reads as empty, so the page loses a count, not its answer. */
const safeList = (kv: KVNamespace, prefix: string): Promise<KVNamespaceListResult<unknown>> =>
  kv.list({ prefix }).catch((e) => {
    console.error("kv list", prefix, String(e));
    return { keys: [], list_complete: true, cacheStatus: null } as KVNamespaceListResult<unknown>;
  });

house.get("/api/house", async (c) => {
  if (houseMemo !== null && Date.now() - houseMemo.at < HOUSE_TTL_MS) {
    return new Response(houseMemo.body, { headers: { "content-type": "application/json" } });
  }
  const conn = rpc(c.env);
  const program = programFor(conn);
  const kps = [keypair(c.env.FEE_PAYER_KEY), keypair(c.env.CRANK_KEY), keypair(c.env.VOL_AUTHORITY_KEY)].map((k) => k.publicKey) as [PublicKey, PublicKey, PublicKey];
  const d = day(Date.now());
  const [core, all, bal, authority, supply, vault, prints, days, global] = await Promise.all([
    loadCore(conn),
    listAccounts(conn, program, "expiry", decodeExpiry),
    Promise.all(kps.map((k) => conn.getBalance(k))),
    upgradeAuthority(conn),
    conn.getTokenSupply(pda.lean()),
    conn.getTokenAccountBalance(pda.vault()),
    safeList(c.env.LOG, "print:"),
    safeList(c.env.LOG, "day:"),
    c.env.LOG.get<{ n: number; lamports: number }>(`rl:g:${d}`, "json"),
  ]);

  const final = all.filter(({ account }) => account.status !== STATUS_OPEN);
  const printTs = prints.keys.map((k) => Number(k.name.slice("print:".length)));
  const tsList = [...new Set([...printTs, ...final.map(({ account }) => Number(account.ts))])].sort((a, b) => b - a).slice(0, SETTLEMENTS);
  let lookups = 0;
  const settlements = [];
  for (const ts of tsList) {
    const print = await getPrint(c.env.LOG, ts);
    const acct = final.find(({ account }) => Number(account.ts) === ts);
    let tx = print?.settled_sig ?? null;
    if (tx === null && acct !== undefined && lookups++ < 5) tx = await settleSig(conn, acct.pubkey);
    settlements.push({
      ts,
      // a print the record pass wrote for a date that is still open has not settled anything yet
      status: acct !== undefined ? (acct.account.status === 1n ? "settled" : "voided") : all.some(({ account }) => Number(account.ts) === ts) ? "recorded" : "closed",
      price: print?.price ?? acct?.account.settlePrice,
      publish_time: print?.publish_time ?? acct?.account.settlePublishTime,
      i_star: print?.i_star ?? acct?.account.iStar,
      tx,
    });
  }

  let model = 0n;
  let realised = 0n;
  const digests = await Promise.all(
    days.keys.slice(-SETTLEMENTS).map((k) => c.env.LOG.get<{ expiries: { model_edge: string; realised_edge: string }[] }>(k.name, "json")),
  );
  for (const dg of digests) {
    for (const e of dg?.expiries ?? []) {
      model += BigInt(e.model_edge);
      realised += BigInt(e.realised_edge);
    }
  }

  const open = all.filter(({ account }) => account.status === STATUS_OPEN);
  const posts: Record<string, number> = {};
  for (const { account } of open) posts[String(account.ts)] = await countPostsToday(c.env.LOG, Number(account.ts), d).catch(() => -1);
  const { params: p } = core.config;
  const sendsLeft = BigInt(c.env.SEND_GLOBAL_MAX) - BigInt(global?.n ?? 0);
  const lamportsLeft = BigInt(c.env.SEND_GLOBAL_LAMPORTS) - BigInt(global?.lamports ?? 0);
  const res = reply({
    balances: balances(c.env, [BigInt(bal[0]), BigInt(bal[1]), BigInt(bal[2])], kps),
    vol_authority: { create_expiry_rent_in_flight: core.pool.nOpenExpiries * CREATE_EXPIRY_RENT, posts_today: posts },
    send_budget_today: { sends_left: sendsLeft < 0n ? 0n : sendsLeft, lamports_left: lamportsLeft < 0n ? 0n : lamportsLeft },
    pool: { e: core.pool.e, r: core.pool.r, e_ref: core.pool.eRef, unclaimed: core.pool.unclaimed, staker_pool: core.pool.stakerPool, dev_accrued: core.pool.devAccrued },
    settlements,
    edge_30d: { model, realised },
    program: {
      id: program.programId.toBase58(),
      upgrade_authority: authority?.toBase58() ?? null,
      vault: { key: pda.vault().toBase58(), amount: vault.value.amount },
      keys: {
        admin: core.config.admin.toBase58(),
        guardian: core.config.guardian.toBase58(),
        vol_authority: core.config.volAuthority.toBase58(),
        dev_wallet: core.config.devWallet.toBase58(),
        treasury: core.config.treasury.toBase58(),
      },
    },
    token: { supply: supply.value.amount, staked: core.pool.stakedTotal, cap: cap(p.r0, p.hFlat, p.sP), h: core.pool.h, l_star: p.lStar },
  });
  houseMemo = { at: Date.now(), body: await res.clone().text() };
  return res;
});
