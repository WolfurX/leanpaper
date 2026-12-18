// Builds the Lazer verify_message tx: [computeBudget?, ed25519 (index 0 in the lean layout), lazer verify_message].
// Message = SolanaMessage { magic, sig, pubkey, u16 len, payload }. If LAZER_MSG_B64 is set it is used, else a
// SYNTHETIC message signed by a throwaway key (program must answer NotTrustedSigner).
import fs from "node:fs";
import crypto from "node:crypto";
import web3 from "@solana/web3.js";
const { Connection, PublicKey, Keypair, Transaction, TransactionInstruction, SystemProgram, ComputeBudgetProgram, Ed25519Program, VersionedTransaction, TransactionMessage, SYSVAR_INSTRUCTIONS_PUBKEY } = web3;
import nacl from "tweetnacl";

const RPC = `https://devnet.helius-rpc.com/?api-key=${fs.readFileSync(process.env.HOME + "/.config/helius/api_key","utf8").trim()}`;
const redact = s => String(s).replace(/api-key=[^"&\s]*/g, "api-key=[REDACTED]");
const LAZER = new PublicKey("pytd2yyk641x7ak7mkaasSJVXh6YYZnC7wTmtgAyxPt");
const STORAGE = new PublicKey("3rdJbqfnagQ4yx9HXJViD4zc4xpiSqmFsKpPuSCQVyQL");
const TREASURY = new PublicKey("opsLibxVY7Vz5eYMmSfX8cLFCFVYTtH6fr6MiifMpA7"); // devnet storage.treasury
const ED25519 = new PublicKey("Ed25519SigVerify111111111111111111111111111");
const conn = new Connection(RPC, "confirmed");

function syntheticMessage() {
  const kp = nacl.sign.keyPair();
  // payload: PAYLOAD_MAGIC u32 LE, ts_us u64, channel u8, nfeeds u8, feed id u32, nprops u8, props
  const p = Buffer.alloc(4+8+1+1+4+1 + (1+8)+(1+2)+(1+8)+(1+2));
  let o=0; p.writeUInt32LE(2479346549,o);o+=4; p.writeBigUInt64LE(BigInt(Date.now())*1000n,o);o+=8;
  p[o++]=3; p[o++]=1; p.writeUInt32LE(1,o);o+=4; p[o++]=4;
  p[o++]=0; p.writeBigInt64LE(7800000000000n,o);o+=8;   // price (property 0)
  p[o++]=4; p.writeInt16LE(-8,o);o+=2;                  // exponent (4)
  p[o++]=5; p.writeBigInt64LE(1000000n,o);o+=8;         // confidence (5)
  p[o++]=3; p.writeUInt16LE(5,o);o+=2;                  // publisherCount (3)
  const sig = nacl.sign.detached(p, kp.secretKey);
  const m = Buffer.alloc(4+64+32+2+p.length);
  m.writeUInt32LE(2182742457,0); Buffer.from(sig).copy(m,4); Buffer.from(kp.publicKey).copy(m,68); m.writeUInt16LE(p.length,100); p.copy(m,102);
  return m;
}

export function buildIxs(payer, msg, { ed25519Index }) {
  // verify_message data: disc(8) + vec<u8> (u32 len + bytes) + u16 ed25519 ix index + u8 sig index
  const disc = crypto.createHash("sha256").update("global:verify_message").digest().subarray(0,8);
  const data = Buffer.concat([disc, Buffer.from(new Uint32Array([msg.length]).buffer), msg, Buffer.from(new Uint16Array([ed25519Index]).buffer), Buffer.from([0])]);
  const verifyIndex = ed25519Index + 1;
  const start = 8+4;                          // message offset inside verify ix data
  const sigOff = start+4, pkOff = sigOff+64, szOff = pkOff+32, dataOff = szOff+2;
  const size = msg.readUInt16LE(100);
  const ed = Buffer.alloc(2+14);
  ed[0]=1; ed[1]=0; ed.writeUInt16LE(sigOff,2); ed.writeUInt16LE(verifyIndex,4); ed.writeUInt16LE(pkOff,6); ed.writeUInt16LE(verifyIndex,8);
  ed.writeUInt16LE(dataOff,10); ed.writeUInt16LE(size,12); ed.writeUInt16LE(verifyIndex,14);
  return [
    new TransactionInstruction({ programId: ED25519, keys: [], data: ed }),
    new TransactionInstruction({ programId: LAZER, data, keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: STORAGE, isSigner: false, isWritable: false },
      { pubkey: TREASURY, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_INSTRUCTIONS_PUBKEY, isSigner: false, isWritable: false } ] }),
  ];
}

if (process.argv[1].endsWith("build-verify-tx.mjs")) {
  const mode = process.argv[2] ?? "simulate";
  const msg = process.env.LAZER_MSG_B64 ? Buffer.from(process.env.LAZER_MSG_B64,"base64") : syntheticMessage();
  console.log("message bytes", msg.length, process.env.LAZER_MSG_B64 ? "(real)" : "(SYNTHETIC)");
  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.HOME + "/projects/leanpaper/spike/keys/lazer.json","utf8"))));
  const payerPk = mode==="simulate-other" ? new PublicKey(process.argv[3]) : kp.publicKey;
  const bh = await conn.getLatestBlockhash();
  const ixs = [ComputeBudgetProgram.setComputeUnitLimit({units:200000}), ...buildIxs(payerPk, msg, { ed25519Index: 1 })];
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: payerPk, recentBlockhash: bh.blockhash, instructions: ixs }).compileToV0Message());
  console.log("tx bytes (1 sig, incl. compute-budget ix)", tx.serialize().length, "(1 sig)");
  // lean layout: ed25519 at index 0, no compute budget
  const ixs2 = buildIxs(payerPk, msg, { ed25519Index: 0 });
  const tx2 = new VersionedTransaction(new TransactionMessage({ payerKey: payerPk, recentBlockhash: bh.blockhash, instructions: ixs2 }).compileToV0Message());
  console.log("tx bytes lean layout (ed25519 at 0, no budget ix)", tx2.serialize().length);
  const sim = await conn.simulateTransaction(tx2, { sigVerify:false, replaceRecentBlockhash:true, commitment:"confirmed" }).catch(e=>({error:redact(e.message)}));
  console.log(redact(JSON.stringify(sim.value ?? sim, null, 1)));
  if (mode==="send") {
    tx2.sign([kp]); const before = await conn.getBalance(kp.publicKey);
    const sig = await conn.sendTransaction(tx2, {skipPreflight:false});
    await conn.confirmTransaction({signature:sig, ...bh}); const t = await conn.getTransaction(sig,{maxSupportedTransactionVersion:0});
    console.log("sig",sig,"fee",t.meta.fee,"CU",t.meta.computeUnitsConsumed,"balance delta",before-(await conn.getBalance(kp.publicKey)));
  }
}
