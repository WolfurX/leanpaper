#!/usr/bin/env node
// set_params from the admin key, changing only the faucet's two values (both are read live at each faucet call):
//   node scripts/set-faucet.mjs <amount in USDC> <cooldown in seconds>
// Program bounds: amount 1 to 10,000 USDC, cooldown 3,600 to 604,800 s. Every other parameter is sent back as it is
// on chain. DRY=1 prints the change and sends nothing. Devnet only.
import { createRequire } from "node:module";
import { connection, loadKey } from "./open-position.mjs";

const require = createRequire(new URL("../worker/package.json", import.meta.url));
const { BN } = require("@anchor-lang/core");
const P = await import("../worker/src/lib/program.ts");

const [amountArg, cooldownArg] = process.argv.slice(2);
const amount = BigInt(amountArg ?? "") * 1_000_000n;
const cooldown = Number(cooldownArg);
if (amount < 1_000_000n || amount > 10_000_000_000n || !Number.isInteger(cooldown) || cooldown < 3_600 || cooldown > 604_800) {
  console.error("usage: set-faucet.mjs <amount 1..10000 USDC> <cooldown 3600..604800 s>");
  process.exit(2);
}

const conn = connection();
const program = P.programFor(conn);
const admin = loadKey("admin");
const read = async () => program.coder.accounts.decode("config", (await conn.getAccountInfo(P.pda.config())).data);
const before = await read();
if (!before.admin.equals(admin.publicKey)) throw new Error(`admin on chain is ${before.admin.toBase58()}, the key file holds ${admin.publicKey.toBase58()}`);
const show = (p) => `${Number(p.faucetAmount) / 1e6} USDC every ${p.faucetCooldownS} s`;
const params = { ...before.params, faucetAmount: new BN(amount.toString()), faucetCooldownS: cooldown };
console.log(`faucet now: ${show(before.params)}; to set: ${show(params)}`);
if (process.env.DRY === "1") process.exit(0);

const ix = await program.methods.setParams(params).accounts({ admin: admin.publicKey }).instruction();
const tx = await P.legacyTx(conn, admin.publicKey, [ix]);
tx.sign([admin]);
const sim = await conn.simulateTransaction(tx, { sigVerify: false, commitment: "processed" });
if (sim.value.err !== null) throw new Error(`refused in simulation: ${JSON.stringify(sim.value.err)} ${(sim.value.logs ?? []).slice(-3).join(" | ")}`);
const { sig, status } = await P.sendAndConfirm(conn, tx, [admin]);
console.log(`set_params ${status} ${sig}`);
const after = await read();
console.log(`faucet on chain: ${show(after.params)}`);
for (const k of Object.keys(before.params)) {
  if (k !== "faucetAmount" && k !== "faucetCooldownS" && String(before.params[k]) !== String(after.params[k])) throw new Error(`${k} changed: ${before.params[k]} to ${after.params[k]}`);
}
console.log("every other parameter unchanged");
