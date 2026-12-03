#!/usr/bin/env node
// Gives a guest key (app/src/lib/guest.ts) 1,000 test USDC without the faucet's Turnstile check, which a headless
// browser cannot pass: the faucet instruction, self-paid by test-wallet.json and signed by the guest key. For the
// screen checks and captures that open a position from a guest key. Devnet only. The key is made on the first run and
// kept, mode 600, at the path given (default ~/.cache/rook-tmp/lp-guest/guest.json), in the shape the app stores.
import { createRequire } from "node:module";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { connection, loadKey } from "./open-position.mjs";

const require = createRequire(new URL("../worker/package.json", import.meta.url));
const { Keypair } = require("@solana/web3.js");
const P = await import("../worker/src/lib/program.ts");

const path = process.argv[2] ?? `${process.env.HOME}/.cache/rook-tmp/lp-guest/guest.json`;
let guest;
if (existsSync(path)) guest = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));
else {
  guest = Keypair.generate();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify([...guest.secretKey]), { mode: 0o600 });
  chmodSync(path, 0o600);
}

const conn = connection();
const program = P.programFor(conn);
const payer = loadKey("test-wallet");
const ix = await P.faucet(program, { feePayer: payer.publicKey, owner: guest.publicKey });
const tx = await P.legacyTx(conn, payer.publicKey, [ix]);
tx.sign([payer, guest]);
const sim = await conn.simulateTransaction(tx, { sigVerify: false, commitment: "processed" });
if (sim.value.err !== null) {
  console.log(`refused: ${JSON.stringify(sim.value.err)} ${(sim.value.logs ?? []).slice(-2).join(" | ")}`);
  process.exit(1);
}
const { sig, status } = await P.sendAndConfirm(conn, tx, [payer, guest]);
const bal = await conn.getTokenAccountBalance(P.ata(guest.publicKey, P.pda.musdc())).catch(() => null);
console.log(`${status} ${sig}`);
console.log(`guest ${guest.publicKey.toBase58()} holds ${bal === null ? "?" : bal.value.uiAmountString} USDC`);
