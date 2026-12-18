#!/usr/bin/env node
// One stake of LEAN from test-wallet.json, self-paid, so the staking loop of SPEC 4.6 has a staker on the public
// record. Fees parked while nobody had staked (`staker_carry`) are distributed at the next settlement; CLAIM=1 then
// pays the stake's pending USDC to the wallet. Sends on devnet only: `stake`, or `claim_rewards` with CLAIM=1.
// LEAN=<whole tokens> sets the amount (default 1000). DRY=1 simulates and sends nothing.
// Each run prints the wallet's token line from /api/positions before and after, so the change can be read at the source.
import { createRequire } from "node:module";
import { API, connection, loadKey } from "./open-position.mjs";

const require = createRequire(new URL("../worker/package.json", import.meta.url));
require("@solana/web3.js");
const P = await import("../worker/src/lib/program.ts");

const DRY = process.env.DRY === "1";
const CLAIM = process.env.CLAIM === "1";
const amount = BigInt(process.env.LEAN ?? "1000") * 1_000_000n;

const conn = connection();
const program = P.programFor(conn);
const wallet = loadKey("test-wallet");
const owner = wallet.publicKey;
const tokenLine = async () => (await (await fetch(`${API}/api/positions/${owner.toBase58()}`)).json()).token;

console.log(`test wallet ${owner.toBase58()}`);
console.log("before", JSON.stringify(await tokenLine()));
const ix = CLAIM
  ? await P.claimRewards(program, { feePayer: owner, owner })
  : await P.stake(program, { feePayer: owner, owner, amount });
const tx = await P.legacyTx(conn, owner, [ix]);
tx.sign([wallet]);
const sim = await conn.simulateTransaction(tx, { sigVerify: false, commitment: "processed" });
if (sim.value.err !== null) {
  console.log(`refused in simulation: ${JSON.stringify(sim.value.err)} ${(sim.value.logs ?? []).slice(-3).join(" | ")}`);
  process.exit(1);
}
console.log(`${CLAIM ? "claim_rewards" : `stake ${amount / 1_000_000n} LEAN`} simulates clean, ${sim.value.unitsConsumed} CU`);
if (DRY) process.exit(0);
const { sig, status } = await P.sendAndConfirm(conn, tx, [wallet]);
console.log(`${status} ${sig}`);
await new Promise((done) => setTimeout(done, 20_000)); // the positions route keeps its answer for 15 s
console.log("after", JSON.stringify(await tokenLine()));
