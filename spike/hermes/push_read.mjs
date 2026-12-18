import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import pkg from "@pythnetwork/pyth-solana-receiver"; const { PythSolanaReceiver } = pkg;
import { readFileSync } from "node:fs";
const key = readFileSync(process.env.HOME + "/.config/helius/api_key","utf8").trim();
const conn = new Connection(`https://devnet.helius-rpc.com/?api-key=${key}`, "confirmed");
const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(process.env.HOME + "/projects/leanpaper/spike/keys/hermes.json","utf8"))));
const wallet = { publicKey: kp.publicKey, signTransaction: async t=>{t.partialSign(kp);return t}, signAllTransactions: async ts=>ts.map(t=>{t.partialSign(kp);return t}) };
const r = new PythSolanaReceiver({ connection: conn, wallet });
const BTC = "0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
const addr = r.getPriceFeedAccountAddress(0, BTC);
console.log("push-oracle shard0 BTC/USD PDA", addr.toBase58());
const info = await conn.getAccountInfo(addr);
console.log("exists on devnet:", !!info, info && info.data.length, info && info.owner.toBase58());
if (info) {
  const acc = await r.receiver.account.priceUpdateV2.fetch(addr);
  console.log(JSON.stringify({verification: acc.verificationLevel, publish_time: acc.priceMessage.publishTime.toString(), prev_publish_time: acc.priceMessage.prevPublishTime.toString(), price: acc.priceMessage.price.toString(), conf: acc.priceMessage.conf.toString(), expo: acc.priceMessage.exponent, posted_slot: acc.postedSlot.toString(), now: Math.floor(Date.now()/1000)}));
}
console.log("receiver program", r.receiver.programId.toBase58(), "wormhole", r.wormhole.programId.toBase58());
