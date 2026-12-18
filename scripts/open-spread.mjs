#!/usr/bin/env node
// A spread of small test-money positions from test-wallet.json, self-paid, so settled receipts of both kinds build up
// on the public record (Rizki, 2026-12-03: daily until 2026-12-08). For each open date that is still before its entry
// cutoff it opens the lines of PLAN: a side, the listed strike nearest a target chance, a stake. Above and Below near
// the middle on one date guarantee one won and one lost receipt at that date's settlement. Sends on devnet only:
// post_curve from the vol authority when the Worker left a date's curve older than 60 s, open_position from the test wallet, and
// the faucet for the test wallet when it holds less than the plan costs.
// DRY=1 prints what it would open and sends nothing.
import { createRequire } from "node:module";
import { API, connection, ensureFreshCurve, loadKey, readState } from "./open-position.mjs";

const require = createRequire(new URL("../worker/package.json", import.meta.url));
require("@solana/web3.js");
const P = await import("../worker/src/lib/program.ts");
const { evaluate, loadCore } = await import("../worker/src/routes/market.ts");

// [side, the curve's Above chance at the strike in ppm, stake in USDC], cycled over the open dates in order. Both sides
// aim by the Above chance, so a pair with one target shares a strike and one of the two wins.
const PLAN = [
  [["Above", 480_000, 10], ["Below", 480_000, 10]],
  [["Above", 300_000, 5], ["Below", 620_000, 20]],
  [["Below", 350_000, 15], ["Above", 560_000, 5]],
];
const DRY = process.env.DRY === "1";
const usd = (micro) => (Number(micro) / 1e6).toFixed(2);

const conn = connection();
const program = P.programFor(conn);
const wallet = loadKey("test-wallet");
const volKey = loadKey("vol-authority");
const core = await loadCore(conn);
const now = Math.floor(Date.now() / 1000);
const cutoff = Number(core.config.params.cutoffS);
const dates = (await P.listAccounts(conn, program, "expiry", P.decodeExpiry))
  .filter(({ account: e }) => e.status === P.STATUS_OPEN && now <= Number(e.ts) - cutoff - 600)
  .sort((a, b) => Number(a.account.ts - b.account.ts));
const bal = await conn.getTokenAccountBalance(P.ata(wallet.publicKey, P.pda.musdc())).catch(() => null);
let left = bal === null ? 0n : BigInt(bal.value.amount);
console.log(`test wallet ${wallet.publicKey.toBase58()} holds ${usd(left)} USDC, ${(await conn.getBalance(wallet.publicKey)) / 1e9} SOL; ${dates.length} date(s) open before cutoff`);
// the whole plan costs about $25 a date; under that the wallet takes the faucet's 1,000 first (self-paid, once an hour)
if (!DRY && left < BigInt(dates.length) * 25_000_000n) {
  const tx = await P.legacyTx(conn, wallet.publicKey, [await P.faucet(program, { feePayer: wallet.publicKey, owner: wallet.publicKey })]);
  tx.sign([wallet]);
  const sim = await conn.simulateTransaction(tx, { sigVerify: false, commitment: "processed" });
  if (sim.value.err !== null) console.log(`faucet refused: ${JSON.stringify(sim.value.err)} ${(sim.value.logs ?? []).slice(-2).join(" | ")}`);
  else {
    const { sig, status } = await P.sendAndConfirm(conn, tx, [wallet]);
    const after = await conn.getTokenAccountBalance(P.ata(wallet.publicKey, P.pda.musdc()));
    left = BigInt(after.value.amount);
    console.log(`faucet ${status} ${sig}; the wallet holds ${usd(left)} USDC`);
  }
}

let opened = 0;
for (const [n, { pubkey, account }] of dates.entries()) {
  const lines = PLAN[n % PLAN.length];
  for (const [side, target, dollars] of lines) {
    const stake = BigInt(dollars) * 1_000_000n;
    if (stake > left) {
      console.log(`skip ${side} $${dollars}: the wallet holds ${usd(left)} USDC`);
      continue;
    }
    // The Worker posts the curve first (its reads reach Deribit through the relay; this machine's network may not),
    // so the fit here runs only when the Worker left a curve older than a minute.
    if (!DRY) await fetch(`${API}/api/market?expiry=${account.ts}`).catch(() => null);
    if (!DRY) await ensureFreshCurve(conn, volKey, pubkey, 60).catch((e) => console.log(`curve ${new Date(Number(account.ts) * 1000).toISOString().slice(0, 10)}: ${e.message}`));
    const { ctx, seq } = await readState(conn, pubkey, wallet.publicKey);
    let best = null;
    for (let j = 0; j < 64; j++) {
      const ev = evaluate(ctx, side, j, stake);
      const gap = Math.abs(Number(ev.pMid) - target);
      if (ev.listed && (best === null || gap < best.gap)) best = { j, gap, ev };
    }
    const day = new Date(Number(account.ts) * 1000).toISOString().slice(0, 10);
    if (best === null) {
      console.log(`skip ${day} ${side}: no listed strike (curve too old or outside the band)`);
      continue;
    }
    const strike = (Number(ctx.expiry.base) + best.j * Number(ctx.expiry.step)) / 1e8;
    const line = `${day} ${side} $${strike} stake $${dollars} chance ${((side === "Above" ? Number(best.ev.pMid) : 1e6 - Number(best.ev.pMid)) / 1e4).toFixed(1)}% net $${usd(best.ev.net)}`;
    if (DRY) {
      console.log(`would open ${line}`);
      continue;
    }
    const ix = await P.openPosition(program, { feePayer: wallet.publicKey, owner: wallet.publicKey, expiry: pubkey, seq, side: side === "Above" ? 0 : 1, strikeIdx: best.j, stake, minPayout: 0n });
    const tx = await P.legacyTx(conn, wallet.publicKey, [ix]);
    tx.sign([wallet]);
    const sim = await conn.simulateTransaction(tx, { sigVerify: false, commitment: "processed" });
    if (sim.value.err !== null) {
      console.log(`refused ${line}: ${JSON.stringify(sim.value.err)} ${(sim.value.logs ?? []).slice(-2).join(" | ")}`);
      continue;
    }
    const { sig, status } = await P.sendAndConfirm(conn, tx, [wallet]);
    console.log(`${status === "confirmed" ? "opened" : "UNCONFIRMED"} ${line} ${sig}`);
    if (status === "confirmed") {
      opened++;
      left -= stake;
    }
  }
}
console.log(`${DRY ? "dry run" : `opened ${opened}`}; ${usd(left)} USDC left`);
