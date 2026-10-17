#!/usr/bin/env node
// One $10 position from test-wallet.json, self-paid (SPEC 8 M4): the simulation's q, Y and net must equal pricing.ts
// and the chain, and /api/quote must list exactly what the chain accepts. Run scripts/send-checks.mjs first: its
// faucet send funds the wallet (the faucet has a 24 h cooldown, so this script has none).
// ensureExpiry and ensureFreshCurve are also used by send-checks.mjs: on Workers Free the Worker's own fit cannot run,
// so the vol authority posts the curve from here through the same worker libs.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const require = createRequire(new URL("../worker/package.json", import.meta.url));
const { Keypair } = require("@solana/web3.js");
const P = await import("../worker/src/lib/program.ts");
const { groups, snapshot } = await import("../worker/src/lib/deribit.ts");
const { feeWinI } = await import("../worker/src/lib/fees.ts");
const { postCurveCheck } = await import("../worker/src/lib/pricing.ts");
const { createIxFor } = await import("../worker/src/routes/crank.ts");
const { evaluate, fitExpiry, loadCore } = await import("../worker/src/routes/market.ts");

export const API = process.env.API ?? "https://leanpaper-api.leanpaper.workers.dev";
const HOME = homedir();

export const loadKey = (name) =>
  Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(`${HOME}/.config/leanpaper/${name}.json`, "utf8"))));
export const connection = () => P.rpc({ HELIUS_API_KEY: readFileSync(`${HOME}/.config/helius/api_key`, "utf8").trim() });

/** The first Deribit 08:00 UTC date at least `days` days out. */
export async function defaultDate(days = 5) {
  const snap = await snapshot();
  const g = groups(snap).find((x) => x.days >= days);
  if (g === undefined) throw new Error("no Deribit expiry that far out");
  return g.ts;
}

async function sendOne(conn, payer, ixs, label) {
  const tx = await P.legacyTx(conn, payer.publicKey, ixs);
  tx.sign([payer]);
  const sim = await conn.simulateTransaction(tx, { sigVerify: false, commitment: "processed" });
  if (sim.value.err !== null) throw new Error(`${label} refused in simulation: ${JSON.stringify(sim.value.err)} ${(sim.value.logs ?? []).slice(-4).join(" | ")}`);
  const { sig, status } = await P.sendAndConfirm(conn, tx, [payer]);
  if (status !== "confirmed") throw new Error(`${label} ${sig} ${JSON.stringify(status)}`);
  return sig;
}

/** create_expiry signed and paid by the vol authority when the PDA is empty; returns the Expiry key. */
export async function ensureExpiry(conn, volKey, ts) {
  const key = P.pda.expiry(P.pda.market(), BigInt(ts));
  if ((await conn.getAccountInfo(key)) !== null) return key;
  const core = await loadCore(conn);
  const snap = await snapshot();
  const g = groups(snap).find((x) => x.ts === ts);
  if (g === undefined) throw new Error(`Deribit lists no expiry at ${ts}`);
  const ix = await createIxFor(P.programFor(conn), volKey.publicKey, g, snap, Number(core.spot.price) / 1e8);
  if (ix === null) throw new Error("no ladder step fits this expiry");
  const sig = await sendOne(conn, volKey, [ix], "create_expiry");
  console.log(`create_expiry ${new Date(ts * 1000).toISOString()} ${key.toBase58()} ${sig}`);
  return key;
}

/** post_curve from the vol authority unless the curve is younger than maxAgeS (5,000 lamports a post). */
export async function ensureFreshCurve(conn, volKey, expiryKey, maxAgeS = 60) {
  const program = P.programFor(conn);
  const info = await conn.getAccountInfo(expiryKey);
  const expiry = P.decodeExpiry(program, info.data);
  const now = Math.floor(Date.now() / 1000);
  if (expiry.curveTs > 0n && now - Number(expiry.curveTs) < maxAgeS) return null;
  const core = await loadCore(conn);
  const fit = fitExpiry(expiry, core.config, core.market, core.spot, await snapshot());
  if (!fit.postable) throw new Error(`curve not postable: ${fit.reasons.join("; ")}`);
  const old = expiry.curveTs === 0n ? null : [expiry.mid, expiry.w, BigInt(now) - expiry.curveTs];
  const check = postCurveCheck(fit.mid, fit.w, core.config.params.wMaxPpm, old, core.config.params.rateLimitPpm);
  if (check !== "ok") throw new Error(`post_curve would be refused: ${check}`);
  const ix = await P.postCurve(program, { volAuthority: volKey.publicKey, expiry: expiryKey, mid: fit.mid, w: fit.w, sRef: fit.sRef });
  const sig = await sendOne(conn, volKey, [ix], "post_curve");
  console.log(`post_curve ${sig} fee 5000 lamports`);
  return sig;
}

/** Config, Pool, Market, the push spot and the Expiry at one slot, plus the owner's next Position seq. */
export async function readState(conn, expiryKey, owner) {
  const program = P.programFor(conn);
  const core = await loadCore(conn, [expiryKey, P.pda.user(owner)]);
  const expiry = P.decodeExpiry(program, core.extra[0]);
  const seq = core.extra[1] === null ? 0n : P.decodeUser(program, core.extra[1]).nextSeq;
  const ctx = { config: core.config, pool: core.pool, expiry, market: core.market, spot: core.spot, now: BigInt(Math.floor(Date.now() / 1000)) };
  return { ctx, seq };
}

/** The listed Above strike whose chance is nearest 25%. */
export function pickStrike(ctx, stake) {
  let best = null;
  for (let j = 0; j < 64; j++) {
    const ev = evaluate(ctx, "Above", j, stake);
    const gap = Math.abs(Number(ev.pMid) - 250_000);
    if (ev.listed && (best === null || gap < best.gap)) best = { j, gap, ev };
  }
  if (best === null) throw new Error("no listed Above strike");
  return best;
}

const bad = (cond) => (cond ? "ok" : "MISMATCH");

async function main() {
  const conn = connection();
  const program = P.programFor(conn);
  const wallet = loadKey("test-wallet");
  const volKey = loadKey("vol-authority");
  const usdcAta = P.ata(wallet.publicKey, P.pda.musdc());
  const bal = await conn.getTokenAccountBalance(usdcAta).catch(() => null);
  if (bal === null || BigInt(bal.value.amount) < 10_000_000n) {
    console.log("run scripts/send-checks.mjs first: the wallet holds less than 10 USDC");
    process.exit(1);
  }
  const ts = await defaultDate(Number(process.env.DAYS ?? 5));
  const expiryKey = await ensureExpiry(conn, volKey, ts);
  await ensureFreshCurve(conn, volKey, expiryKey, 30);

  const STAKE = 10_000_000n;
  const read = () => readState(conn, expiryKey, wallet.publicKey);
  const openIx = (seq, side, j) =>
    P.openPosition(program, { feePayer: wallet.publicKey, owner: wallet.publicKey, expiry: expiryKey, seq, side: side === "Above" ? 0 : 1, strikeIdx: j, stake: STAKE, minPayout: 0n });
  const simulate = async (seq, side, j) => {
    const tx = await P.legacyTx(conn, wallet.publicKey, [await openIx(seq, side, j)]);
    const position = P.pda.position(wallet.publicKey, seq);
    const sim = await conn.simulateTransaction(tx, {
      sigVerify: false,
      commitment: "processed",
      accounts: { addresses: [position.toBase58()], encoding: "base64" },
    });
    const data = sim.value.accounts?.[0]?.data[0];
    return { err: sim.value.err, position: sim.value.err === null && data ? P.decodePosition(program, Buffer.from(data, "base64")) : null };
  };

  // the strike nearest a 25% chance on the Above side
  let { ctx, seq } = await read();
  const { j, ev } = pickStrike(ctx, STAKE);
  console.log(`expiry ${new Date(ts * 1000).toISOString()} Above j ${j} stake 10 USDC, chance ${Number(ev.pMid) / 1e4}%`);

  const show = (label, got) => {
    const want = { q: ev.q, y: ev.y, net: ev.net };
    const have = { q: got.qPpm, y: got.payout, net: got.payout - feeWinI(ctx.expiry.fWinPpm, got.payout, got.stake) };
    for (const k of ["q", "y", "net"]) console.log(`${label} ${k} ${have[k]} | pricing.ts ${want[k]} ${bad(have[k] === want[k])}`);
  };
  const simulated = await simulate(seq, "Above", j);
  if (simulated.position === null) throw new Error(`open refused in simulation: ${JSON.stringify(simulated.err)}`);
  show("simulation", simulated.position);

  const balanceBefore = await conn.getBalance(wallet.publicKey);
  const sig = await sendOne(conn, wallet, [await openIx(seq, "Above", j)], "open_position");
  const real = P.decodePosition(program, (await conn.getAccountInfo(P.pda.position(wallet.publicKey, seq))).data);
  console.log(`open_position ${sig}`);
  show("chain", real);
  console.log(`wallet SOL fell by ${balanceBefore - (await conn.getBalance(wallet.publicKey))} lamports (fee 5000 plus Position rent 1503680)`);

  // /api/quote against the chain's own verdict over the ladder
  await ensureFreshCurve(conn, volKey, expiryKey, 30);
  let mismatches = 0;
  let counted = 0;
  console.log("j side sim api local");
  for (const side of ["Above", "Below"]) {
    for (let k = 0; k < 64; k += 3) {
      if (counted % 8 === 0) await ensureFreshCurve(conn, volKey, expiryKey, 30);
      const state = await read();
      const sim = (await simulate(state.seq, side, k)).err === null;
      const local = evaluate(state.ctx, side, k, STAKE).listed;
      const res = await fetch(`${API}/api/quote?expiry=${ts}&side=${side}&j=${k}&stake=${STAKE}`);
      const text = await res.text();
      let api = "n/a";
      if (res.status === 503 && /1102/.test(text)) api = "exceededCpu (Workers Free)";
      else if (res.ok) api = String(JSON.parse(text).listed);
      const verdict = api === "n/a" || api.startsWith("exceeded") ? local : api === "true";
      counted++;
      if (verdict !== sim) mismatches++;
      console.log(`${k} ${side} ${sim} ${api} ${local}${verdict !== sim ? " MISMATCH" : ""}`);
    }
  }
  console.log(`mismatches ${mismatches} of ${counted}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
