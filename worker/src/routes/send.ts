// POST /api/send (SPEC 6.1, 6.3, 6.5): the allow-list, the owner rule on a claim, the single Turnstile check on a
// faucet, a clean simulation, the charge against three budgets, then sign as the house, send and confirm.
import { Hono } from "hono";
import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import { checkMessage, cuLimitOk } from "../lib/allowlist.ts";
import { admitSend, charge, day, ipHash, readCounters, recordSend, sendKeys } from "../lib/limits.ts";
import { claimRecord, putClaim, reply } from "../lib/log.ts";
import { PROGRAM_ID, claimedEvents, confirm, decodeExpiry, decodePosition, errorName, keypair, programFor, rpc } from "../lib/program.ts";
import type { App } from "./market.ts";

export const send = new Hono<App>();

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const refuse = (refusal: string, detail: unknown, status = 400, error?: string | null) => reply({ refusal, detail, error }, status);

send.post("/api/send", async (c) => {
  const body = await c.req.json<{ tx: string; turnstileToken?: string }>();
  const house = keypair(c.env.FEE_PAYER_KEY);
  const bytes = Buffer.from(body.tx, "base64");
  const checked = checkMessage(bytes, house.publicKey, Number(c.env.CU_LIMIT_MAX));
  if ("refusal" in checked) return refuse(checked.refusal, null);
  const conn = rpc(c.env);
  const program = programFor(conn);

  let positionData: Buffer | null = null;
  if (checked.kind === "claim") {
    // The program lets anyone claim; the house pays the ATA rent, so only the owner may ask for it.
    const info = await conn.getAccountInfo(checked.position!);
    if (info === null || !info.owner.equals(PROGRAM_ID) || !new PublicKey(info.data.subarray(8, 40)).equals(checked.signer)) {
      return refuse("NotOwner", null, 403);
    }
    positionData = info.data;
  }
  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  if (checked.kind === "faucet") {
    // The one verification of a single-use token. It runs before the simulation so that a replay is told apart from
    // a faucet the cooldown refuses; a token spent on a refused send is the cost, the user solves again.
    if (!body.turnstileToken) return refuse("TurnstileMissing", null, 403);
    const r = await fetch(SITEVERIFY, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret: c.env.TURNSTILE_SECRET, response: body.turnstileToken, remoteip: ip }),
    });
    const verdict = await r.json<{ success: boolean }>();
    if (!verdict.success) return refuse("TurnstileFailed", null, 403);
  }

  const tx = VersionedTransaction.deserialize(bytes);
  tx.sign([house]);
  const [sim, fee, balance] = await Promise.all([
    conn.simulateTransaction(tx, {
      sigVerify: true,
      commitment: "processed",
      accounts: { addresses: [house.publicKey.toBase58()], encoding: "base64" },
    }),
    conn.getFeeForMessage(tx.message, "processed"),
    conn.getBalance(house.publicKey, "processed"),
  ]);
  if (sim.value.err !== null) return refuse("Simulation", sim.value.err, 400, errorName(sim.value.err, sim.value.logs ?? []));
  if (checked.cuUnits !== null && !cuLimitOk(BigInt(checked.cuUnits), BigInt(sim.value.unitsConsumed ?? 0), BigInt(c.env.CU_LIMIT_MAX))) {
    return refuse("CuLimit", null);
  }
  const returned = sim.value.accounts?.[0] ?? null;
  const owed = charge(fee.value === null ? null : BigInt(fee.value), BigInt(balance), returned === null ? null : BigInt(returned.lamports));
  if (owed === "FailClosed") return refuse("FailClosed", null);

  const keys = sendKeys(checked.signer.toBase58(), await ipHash(ip), day(Date.now()));
  const admitted = admitSend(await readCounters(c.env.LOG, keys), owed, c.env);
  if (admitted !== "ok") return refuse(admitted.refusal, admitted.which, 429);

  const signature = await conn.sendRawTransaction(tx.serialize(), { maxRetries: 3, preflightCommitment: "processed" });
  const status = await confirm(conn, signature);
  // A failed transaction still paid its fee, so any signature that went out is charged.
  await recordSend(c.env.LOG, keys, owed);

  if (checked.kind === "claim" && status === "confirmed") {
    const t = await conn.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    const events = claimedEvents(program, t?.meta?.logMessages ?? []);
    const p = decodePosition(program, positionData!);
    const ex = await conn.getAccountInfo(p.expiry);
    const e = ex === null ? null : decodeExpiry(program, ex.data);
    const info = e === null ? null : { expiryTs: e.ts, side: p.side, strike: e.base + p.strikeIdx * e.step };
    for (const ev of events) await putClaim(c.env.LOG, claimRecord(ev, signature, t?.slot ?? 0, info));
  }
  return reply({
    signature,
    charge: owed,
    confirmed: status === "confirmed",
    ...(typeof status === "object" ? { err: status.err, error: errorName(status.err) } : {}),
  });
});
