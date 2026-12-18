// Devnet driver for lean_spike. Secrets are read into memory only and never printed.
import fs from "node:fs";
import * as anchor from "@anchor-lang/core";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";

const ROOT = process.env.HOME + "/projects/leanpaper/spike/anchor";
const hk = fs.readFileSync(process.env.HOME + "/.config/helius/api_key", "utf8").trim();
const RPC = process.env.RPC_URL ?? `https://devnet.helius-rpc.com/?api-key=${hk}`;
const redact = (s) => String(s).split(hk).join("[REDACTED]");
const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.HOME + "/projects/leanpaper/spike/keys/anchor.json", "utf8"))));
const conn = new Connection(RPC, "confirmed");
const wallet = new anchor.Wallet(kp);
const provider = new anchor.AnchorProvider(conn, wallet, { commitment: "confirmed" });
const idl = JSON.parse(fs.readFileSync(`${ROOT}/target/idl/lean_spike.json`, "utf8"));
const program = new anchor.Program(idl, provider);
const BN = anchor.BN;

const fx = fs.readFileSync(`${ROOT}/programs/lean_spike/tests/fixture.rs`, "utf8");
const MID = JSON.parse(fx.match(/MID: \[u32; 64\] = (\[[^\]]*\])/)[1]);
const W = Array(64).fill(8000);
const TS = 1792224000n;
const tsBuf = Buffer.alloc(8); tsBuf.writeBigInt64LE(TS);
const [expiry] = PublicKey.findProgramAddressSync([Buffer.from("expiry"), tsBuf], program.programId);
const [core] = PublicKey.findProgramAddressSync([Buffer.from("core")], program.programId);
const PUSH = new PublicKey("4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo");

async function sim(tx, label) {
  tx.feePayer = kp.publicKey;
  tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  tx.sign(kp);
  const r = await conn.simulateTransaction(tx);
  console.log(label, "sim err:", JSON.stringify(r.value.err), "unitsConsumed:", r.value.unitsConsumed);
  for (const l of r.value.logs ?? []) if (/consumption|Error|failed/i.test(l)) console.log("  ", redact(l));
  return r;
}
async function sendAndMeta(tx, label) {
  const sig = await provider.sendAndConfirm(tx, [kp]);
  const t = await conn.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  console.log(label, "sig:", sig, "computeUnitsConsumed:", t.meta.computeUnitsConsumed, "fee:", t.meta.fee, "err:", JSON.stringify(t.meta.err));
  for (const l of t.meta.logMessages ?? []) if (/consumption/.test(l)) console.log("  ", l);
  return t;
}

const step = process.argv[2];
if (step === "init") {
  if (await conn.getAccountInfo(expiry)) { console.log("expiry exists"); }
  else {
    const tx = await program.methods
      .initExpiry(new BN(TS.toString()), MID, W, new BN("81470000000"), new BN("65000000000"), new BN("500000000"), new BN("1000000000"))
      .accounts({ payer: kp.publicKey, expiry, systemProgram: SystemProgram.programId }).transaction();
    await sendAndMeta(tx, "init_expiry");
  }
} else if (step === "sum") {
  const mk = (side, idx, k) => program.methods
    .sumLiab({ s: new BN("81470000000"), k: new BN(k), side, strikeIdx: idx, stake: new BN(10_000_000), secs: new BN(535680), m: new BN(20000), exposureAfterPpm: new BN(0) })
    .accounts({ signer: kp.publicKey, expiry }).transaction();
  await sim(await mk(0, 38, "84000000000"), "sum_liab above 84000 idx38");
  await sendAndMeta(await mk(0, 38, "84000000000"), "sum_liab above 84000 idx38");
  await sendAndMeta(await mk(1, 30, "80000000000"), "sum_liab below 80000 idx30");
  const ai = await conn.getAccountInfo(expiry);
  const d = ai.data; const liab = []; for (let j = 0; j < 65; j++) liab.push(d.readBigUInt64LE(8 + j * 8).toString());
  console.log("liab[0], liab[30], liab[31], liab[38], liab[39], liab[64]:", [0, 30, 31, 38, 39, 64].map((j) => liab[j]).join(", "));
} else if (step === "core") {
  const mk = () => program.methods.readCore().accounts({ payer: kp.publicKey, priceUpdate: PUSH, result: core, systemProgram: SystemProgram.programId }).transaction();
  await sim(await mk(), "read_core (push account)");
  await sendAndMeta(await mk(), "read_core (push account)");
  const r = await program.account.coreResult.fetch(core);
  console.log("CoreResult:", { publish_time: r.publishTime.toString(), prev_publish_time: r.prevPublishTime.toString(), price: r.price.toString(), conf: r.conf.toString(), expo: r.expo });
  console.log("now:", Math.floor(Date.now() / 1000));
}
