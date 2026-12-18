// POST /api/build (SPEC 6.1): exactly one program instruction behind at most one capped SetComputeUnitLimit, simulated
// at processed. The Turnstile token of a faucet build passes through unverified (SPEC 6.5).
import { Hono } from "hono";
import { ComputeBudgetProgram, PublicKey } from "@solana/web3.js";
import type { TransactionInstruction } from "@solana/web3.js";
import { feeWinI } from "../lib/fees.ts";
import { readJson, u64 } from "../lib/input.ts";
import { reply } from "../lib/log.ts";
import {
  PROGRAM_ID,
  STATUS_OPEN,
  STATUS_VOIDED,
  claim,
  claimRewards,
  closeStake,
  decodeExpiry,
  decodePosition,
  decodeStake,
  decodeUser,
  errorName,
  faucet,
  keypair,
  legacyTx,
  openPosition,
  pda,
  programFor,
  rpc,
  stake,
  unstake,
} from "../lib/program.ts";
import type { Position } from "../lib/program.ts";
import { lazyPost, LAZY_THRESHOLD_S, NSTRIKE } from "./market.ts";
import type { App } from "./market.ts";

export const build = new Hono<App>();

const bad = (detail: string) => reply({ refusal: "BadRequest", detail }, 400);

build.post("/api/build", async (c) => {
  const read = await readJson(c);
  if (read instanceof Response) return read;
  const body = read as {
    kind: string;
    owner: string;
    feePayer: string;
    args?: Record<string, string | number>;
    turnstileToken?: string;
  };
  let owner: PublicKey;
  try {
    owner = new PublicKey(body.owner);
  } catch {
    return bad("owner is not a public key");
  }
  const args = body.args ?? {};
  const house = keypair(c.env.FEE_PAYER_KEY).publicKey;
  const payer = body.feePayer === "self" ? owner : body.feePayer === "house" ? house : null;
  if (payer === null) return bad("feePayer is house or self");
  const conn = rpc(c.env);
  const program = programFor(conn);

  let ix: TransactionInstruction;
  let positionKey: PublicKey | null = null;
  let feeWinPpm = 0n;
  let stakeAmount = 0n;
  switch (body.kind) {
    case "open": {
      const ts = u64(args.expiry);
      const amount = u64(args.stake);
      const minPayout = u64(args.min_payout ?? 0);
      if (ts === null || amount === null || minPayout === null) return bad("expiry, stake and min_payout are unsigned integers");
      // the app and the scripts send a JSON number, a decimal string is as good; the program's strike index is a u8 under NSTRIKE
      const strikeIdx = u64(args.strike_idx);
      if (strikeIdx === null || strikeIdx >= BigInt(NSTRIKE)) return bad(`strike_idx is an integer from 0 to ${NSTRIKE - 1}`);
      const expiryKey = pda.expiry(pda.market(), ts);
      const info = await conn.getAccountInfo(expiryKey);
      if (info === null) return bad("no such expiry");
      let expiry = decodeExpiry(program, info.data);
      if (expiry.status === STATUS_OPEN && Math.floor(Date.now() / 1000) - Number(expiry.curveTs) > LAZY_THRESHOLD_S) {
        await lazyPost(c.env, conn, expiryKey);
        expiry = decodeExpiry(program, (await conn.getAccountInfo(expiryKey, "processed"))!.data);
      }
      feeWinPpm = expiry.fWinPpm;
      stakeAmount = amount;
      const userInfo = await conn.getAccountInfo(pda.user(owner));
      const seq = userInfo === null ? 0n : decodeUser(program, userInfo.data).nextSeq;
      positionKey = pda.position(owner, seq);
      ix = await openPosition(program, {
        feePayer: payer,
        owner,
        expiry: expiryKey,
        seq,
        side: args.side === "Below" || args.side === 1 ? 1 : 0,
        strikeIdx: Number(strikeIdx),
        stake: stakeAmount,
        minPayout,
      });
      break;
    }
    case "claim": {
      let position: PublicKey;
      try {
        position = new PublicKey(String(args.position ?? ""));
      } catch {
        return bad("position is not a public key");
      }
      const info = await conn.getAccountInfo(position);
      if (info === null || !info.owner.equals(PROGRAM_ID)) return bad("no such position");
      let p: Position;
      try {
        p = decodePosition(program, info.data);
      } catch {
        return bad("no such position");
      }
      const e = decodeExpiry(program, (await conn.getAccountInfo(p.expiry))!.data);
      const won = p.side === 0n ? e.iStar > p.strikeIdx : e.iStar <= p.strikeIdx;
      ix = await claim(program, {
        feePayer: payer,
        owner: p.owner,
        expiry: p.expiry,
        position,
        positionRentPayer: p.rentPayer,
        lost: e.status !== STATUS_VOIDED && !won,
        ownerSigns: true,
      });
      break;
    }
    case "stake": {
      const amount = u64(args.amount);
      if (amount === null) return bad("amount is an unsigned integer");
      ix = await stake(program, { feePayer: payer, owner, amount });
      break;
    }
    case "unstake": {
      const amount = u64(args.amount);
      if (amount === null) return bad("amount is an unsigned integer");
      ix = await unstake(program, { feePayer: payer, owner, amount });
      break;
    }
    case "claim_rewards":
      ix = await claimRewards(program, { feePayer: payer, owner });
      break;
    case "close_stake": {
      const info = await conn.getAccountInfo(pda.stake(owner));
      if (info === null) return bad("no stake account");
      ix = await closeStake(program, { owner, stakeRentPayer: decodeStake(program, info.data).rentPayer });
      break;
    }
    case "faucet":
      ix = await faucet(program, { feePayer: payer, owner });
      break;
    default:
      return bad("kind is open, claim, stake, unstake, claim_rewards, close_stake or faucet");
  }

  const { blockhash } = await conn.getLatestBlockhash("confirmed");
  const limit = BigInt(c.env.CU_LIMIT_MAX);
  const probe = await legacyTx(conn, payer, [ComputeBudgetProgram.setComputeUnitLimit({ units: Number(limit) }), ix], blockhash);
  const sim = await conn.simulateTransaction(probe, {
    sigVerify: false,
    commitment: "processed",
    ...(positionKey === null ? {} : { accounts: { addresses: [positionKey.toBase58()], encoding: "base64" as const } }),
  });
  if (sim.value.err !== null) {
    return reply({ refusal: "Simulation", detail: sim.value.err, error: errorName(sim.value.err, sim.value.logs ?? []), logs: sim.value.logs?.slice(-6) }, 400);
  }
  const used = BigInt(sim.value.unitsConsumed ?? 0);
  // 1.1x, not the allow-list's 1.2x: the send-time simulation can consume a few units fewer than this one (the
  // envelope's integer square roots and the clock move), and a limit sitting exactly on 1.2x would be refused.
  const cu = (11n * used + 9n) / 10n < limit ? (11n * used + 9n) / 10n : limit;
  const tx = await legacyTx(conn, payer, [ComputeBudgetProgram.setComputeUnitLimit({ units: Number(cu) }), ix], blockhash);

  let q: bigint | null = null;
  let y: bigint | null = null;
  let net: bigint | null = null;
  const data = sim.value.accounts?.[0]?.data[0];
  if (positionKey !== null && data) {
    const pos = decodePosition(program, Buffer.from(data, "base64"));
    q = pos.qPpm;
    y = pos.payout;
    net = pos.payout - feeWinI(feeWinPpm, pos.payout, stakeAmount);
  }
  return reply({
    message: Buffer.from(tx.message.serialize()).toString("base64"),
    q,
    Y: y,
    net,
    position: positionKey?.toBase58() ?? null,
    cu,
    turnstileToken: body.turnstileToken ?? null,
  });
});
