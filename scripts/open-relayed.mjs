#!/usr/bin/env node
// One $5 position from test-wallet.json through the app's own path: GET /api/quote, POST /api/build, the wallet signs,
// POST /api/send, so the house pays the fee. The check to run after a Worker deploy: it shows build and send still
// produce and land a transaction. Devnet only; one house-paid send, charged to the test wallet's daily budget.
// TS=<expiry unix time> picks the date (default: the latest date with a priced strike). DRY=1 stops after the build.
import { createRequire } from "node:module";
import { API, loadKey } from "./open-position.mjs";

const require = createRequire(new URL("../worker/package.json", import.meta.url));
const { VersionedTransaction, VersionedMessage } = require("@solana/web3.js");

const ORIGIN = "https://leanpaper.pages.dev";
const api = async (path, body) => {
  const r = await fetch(`${API}${path}`, body === undefined ? { headers: { Origin: ORIGIN } } : { method: "POST", headers: { Origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null) };
};

const wallet = loadKey("test-wallet");
const owner = wallet.publicKey.toBase58();
const stake = "5000000";
let ts = process.env.TS;
let listed = [];
const dates = ts === undefined ? (await api("/api/market")).json.expiries.map((e) => e.ts).reverse() : [ts];
for (const t of dates) {
  const m = (await api(`/api/market?expiry=${t}`)).json;
  listed = m.expiries.find((e) => e.ts === t)?.listed?.Above ?? [];
  if (listed.length > 0) {
    ts = t;
    break;
  }
}
if (listed.length === 0) {
  console.log("no date has a priced strike right now");
  process.exit(1);
}
const j = listed[Math.floor(listed.length / 2)];
const q = (await api(`/api/quote?expiry=${ts}&side=Above&j=${j}&stake=${stake}&tol_ppm=10000`)).json;
const b = await api("/api/build", { kind: "open", owner, feePayer: "house", args: { expiry: ts, side: "Above", strike_idx: j, stake, min_payout: q.min_payout } });
console.log(`date ${new Date(Number(ts) * 1000).toISOString().slice(0, 10)} strike index ${j}; quote min_payout ${q.min_payout}; build ${b.status} position ${b.json?.position}`);
if (b.json?.message === undefined) {
  console.log(JSON.stringify(b.json));
  process.exit(1);
}
if (process.env.DRY === "1") process.exit(0);
const tx = new VersionedTransaction(VersionedMessage.deserialize(Buffer.from(b.json.message, "base64")));
tx.sign([wallet]);
const sent = await api("/api/send", { tx: Buffer.from(tx.serialize()).toString("base64") });
console.log(`send ${sent.status} ${JSON.stringify(sent.json)}`);
await new Promise((done) => setTimeout(done, 20_000));
const p = await api(`/api/position/${b.json.position}`);
console.log(`position read ${p.status} ${JSON.stringify(p.json).slice(0, 220)}`);
