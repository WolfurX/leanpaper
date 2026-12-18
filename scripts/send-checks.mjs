#!/usr/bin/env node
// M4's /api/send and /api/crank checks from test-wallet.json (SPEC 8 M4). Every line is `check | got | expected | ok`.
// usage: node scripts/send-checks.mjs [all | below-reserve | stale-curve]. Run it before open-position.mjs: the
// faucet send here funds the wallet, and the faucet has a 24 h cooldown.
// SELF_FUNDED=1 skips the Turnstile widget (it needs a human in a real browser; headless browsers fail it): the wallet
// funds itself with a self-paid faucet (not a counted send) and the two Turnstile rows print `pending a human
// Turnstile solve`; the opens then run until the wallet's counter reads 20 and the next 10 are 429.
// Checks that need the Worker's own fit (Workers Paid) print `waits for Workers Paid`; checks that need a due or
// final expiry print `pending the first settlement`.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { ensureExpiry, ensureFreshCurve, API, connection, defaultDate, loadKey, pickStrike, readState } from "./open-position.mjs";

const require = createRequire(new URL("../worker/package.json", import.meta.url));
const { ComputeBudgetProgram, Keypair, PublicKey, TransactionInstruction, VersionedMessage, VersionedTransaction } = require("@solana/web3.js");
const P = await import("../worker/src/lib/program.ts");

const phase = process.argv[2] ?? "all";
const HOME = homedir();
const conn = connection();
const program = P.programFor(conn);
const wallet = loadKey("test-wallet");
const volKey = loadKey("vol-authority");
const house = loadKey("fee-payer").publicKey;
const owner = wallet.publicKey;
const today = new Date().toISOString().slice(0, 10);
const worker = new URL("../worker/", import.meta.url).pathname;

const tally = new Map();
function row(name, got, expected, group = name) {
  const ok = String(got) === String(expected);
  console.log(`${name} | ${got} | ${expected} | ${ok ? "ok" : "MISMATCH"}`);
  tally.set(group, ok ? "ok" : "MISMATCH");
  return ok;
}
const pending = (name) => {
  console.log(`${name} | pending the first settlement | n/a | pending`);
  tally.set(name, "pending");
};
const human = (name) => {
  console.log(`${name} | pending a human Turnstile solve | n/a | pending`);
  tally.set(name, "pending");
};
const paid = (name) => {
  console.log(`${name} | waits for Workers Paid | n/a | Paid`);
  tally.set(name, "Paid");
};

async function api(path, body) {
  const res = await fetch(`${API}${path}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  const cpu = res.status === 503 && /1102/.test(text);
  if (cpu) console.log(`${path} | exceededCpu (Workers Free) | n/a | Paid`);
  return { status: res.status, json, text, cpu };
}

/** The Turnstile widget on localhost:8790 (not 8787, wrangler dev's port); the server closes the moment a token arrives. */
function collectToken() {
  const sitekey = JSON.parse(readFileSync(`${HOME}/.config/leanpaper/turnstile.json`, "utf8")).sitekey;
  const page = `<!doctype html><title>solve</title><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
<div class="cf-turnstile" data-sitekey="${sitekey}" data-callback="done"></div>
<script>function done(t){fetch('/token',{method:'POST',body:t}).then(()=>document.body.append(' sent'))}</script>`;
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      if (req.method === "POST" && req.url === "/token") {
        let token = "";
        req.on("data", (d) => (token += d));
        req.on("end", () => {
          res.end("ok");
          setImmediate(() => {
            server.close();
            server.closeAllConnections();
            resolve(token);
          });
        });
      } else {
        res.setHeader("content-type", "text/html");
        res.end(page);
      }
    });
    server.listen(8790, "127.0.0.1");
    console.log("open http://localhost:8790 and solve");
  });
}

const sign = (messageB64, signer) => {
  const tx = new VersionedTransaction(VersionedMessage.deserialize(Buffer.from(messageB64, "base64")));
  tx.sign([signer]);
  return Buffer.from(tx.serialize()).toString("base64");
};
const post = (txB64, extra = {}) => api("/api/send", { tx: txB64, ...extra });
const signedB64 = async (payer, ixs, signers) => {
  const tx = await P.legacyTx(conn, payer, ixs);
  tx.sign(signers);
  return Buffer.from(tx.serialize()).toString("base64");
};

const kvGet = (key) => {
  try {
    const out = execFileSync(process.env.HOME + "/wiki/bin/cf", ["personal", "npx", "wrangler@4", "kv", "key", "get", key, "--binding", "LOG", "--remote"], { cwd: worker, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return JSON.parse(out.split("\n").filter((l) => l.startsWith("{")).pop());
  } catch {
    return null;
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const ts = await defaultDate();
  const expiryKey = await ensureExpiry(conn, volKey, ts);
  const STAKE = 1_000_000n;
  const counterKey = `rl:w:${owner.toBase58()}:${today}`;

  if (phase === "stale-curve") {
    paid("stale-curve recovery (LAZY_POST_PAUSED=1 then 0)");
    return;
  }

  if (phase === "below-reserve") {
    const crankBefore = await conn.getBalance(loadKey("crank").publicKey);
    const crank = await api("/api/crank", { payer: owner.toBase58() });
    row("below the reserve: crank signatures", crank.json?.ran?.length, 0);
    row("below the reserve: crank key balance unchanged", (await conn.getBalance(loadKey("crank").publicKey)) === crankBefore, true);
    pending("self-paid record and settle messages (below the reserve)");
    return;
  }

  // send 1 and the consumed token
  await ensureFreshCurve(conn, volKey, expiryKey, 30);
  // sends the wallet already made today count toward its 20
  let landed = kvGet(counterKey)?.n ?? 0;
  const selfFunded = process.env.SELF_FUNDED === "1";
  const usdc = await conn.getTokenAccountBalance(P.ata(owner, P.pda.musdc())).catch(() => null);
  if (selfFunded && usdc !== null && BigInt(usdc.value.amount) >= 25_000_000n) {
    console.log("the wallet already holds its faucet USDC");
    human("send 1: house-paid faucet with a fresh Turnstile token");
    human("the same token again");
  } else if (selfFunded) {
    const tx = await P.legacyTx(conn, owner, [await P.faucet(program, { feePayer: owner, owner })]);
    tx.sign([wallet]);
    const { sig, status } = await P.sendAndConfirm(conn, tx, [wallet]);
    console.log(`self-paid faucet ${sig} ${JSON.stringify(status)}`);
    human("send 1: house-paid faucet with a fresh Turnstile token");
    human("the same token again");
  } else {
    const token = await collectToken();
    const faucetBuild = await api("/api/build", { kind: "faucet", owner: owner.toBase58(), feePayer: "house", turnstileToken: token });
    const faucet = await post(sign(faucetBuild.json.message, wallet), { turnstileToken: faucetBuild.json.turnstileToken });
    if (row("send 1: house-paid faucet with a fresh Turnstile token", faucet.json?.signature ? "signature" : `${faucet.status} ${faucet.json?.refusal}`, "signature", "fresh Turnstile faucet")) landed++;
    const replay = await post(sign(faucetBuild.json.message, wallet), { turnstileToken: token });
    row("the same token again", `${replay.status} ${replay.json?.refusal}`, "403 TurnstileFailed", "consumed Turnstile token");
  }

  // send 2: the measured open
  const openBuild = async (side, j, stake) => {
    await ensureFreshCurve(conn, volKey, expiryKey, 30);
    return api("/api/build", { kind: "open", owner: owner.toBase58(), feePayer: "house", args: { expiry: ts, side, strike_idx: j, stake: String(stake), min_payout: "0" } });
  };
  const { j } = pickStrike((await readState(conn, expiryKey, owner)).ctx, STAKE);
  const houseOpen = async () => {
    const b = await openBuild("Above", j, STAKE);
    if (b.json?.message === undefined) return b;
    return post(sign(b.json.message, wallet));
  };
  const before = kvGet(counterKey);
  const open2 = await houseOpen();
  if (row("send 2: house-paid open", open2.json?.signature ? "signature" : `${open2.status} ${open2.json?.refusal}`, "signature", "send 2")) landed++;
  const charge = Number(open2.json?.charge);
  row("send 2 charge in [1,513,680, 1,523,680]", charge >= 1_513_680 && charge <= 1_523_680, true);
  let after = before;
  for (let n = 0; n < 12 && (after === null || after.lamports === before?.lamports); n++) {
    await sleep(8000);
    after = kvGet(counterKey);
  }
  row("rl:w lamports growth equals the response charge", (after?.lamports ?? 0) - (before?.lamports ?? 0), charge);

  // refused sends, not counted
  await ensureFreshCurve(conn, volKey, expiryKey, 30);
  const refused = async (name, payer, ixs, expected, signer = wallet) => {
    const r = await post(await signedB64(payer, ixs, signer === null ? [] : [signer]));
    row(`refused: ${name}`, `${r.status} ${r.json?.refusal}`, expected, `refusal ${name}`);
  };
  const cu = (units) => ComputeBudgetProgram.setComputeUnitLimit({ units });
  const open = await P.openPosition(program, { feePayer: house, owner, expiry: expiryKey, seq: (await readState(conn, expiryKey, owner)).seq, side: 0, strikeIdx: j, stake: STAKE, minPayout: 0n });
  const memo = new TransactionInstruction({ programId: new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"), keys: [{ pubkey: owner, isSigner: true, isWritable: false }], data: Buffer.from("x") });
  await refused("Memo instruction", house, [cu(100_000), memo, open], "400 ForeignProgram");
  const selfOpen = await P.openPosition(program, { feePayer: owner, owner, expiry: expiryKey, seq: (await readState(conn, expiryKey, owner)).seq, side: 0, strikeIdx: j, stake: STAKE, minPayout: 0n });
  await refused("fee payer is the test wallet", owner, [cu(100_000), selfOpen], "400 FeePayerNotHouse");
  await refused("SetComputeUnitPrice", house, [cu(100_000), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1 }), open], "400 ComputeBudgetKind");
  await refused("RequestHeapFrame", house, [cu(100_000), ComputeBudgetProgram.requestHeapFrame({ bytes: 65_536 }), open], "400 ComputeBudgetKind");
  await refused("SetLoadedAccountsDataSizeLimit", house, [cu(100_000), new TransactionInstruction({ programId: ComputeBudgetProgram.programId, keys: [], data: Buffer.from([4, 160, 134, 1, 0]) }), open], "400 ComputeBudgetKind");
  await refused("two SetComputeUnitLimit", house, [cu(100_000), cu(100_000), open], "400 TwoCuLimits");
  await refused("units above 1.2x simulated", house, [cu(399_000), open], "400 CuLimit");
  await refused("two open_position instructions", house, [cu(100_000), open, open], "400 OneInstruction");
  // NotOwner and the unsigned claim, on the wallet's own Position
  const seq = (await readState(conn, expiryKey, owner)).seq;
  const positionKey = P.pda.position(owner, seq - 1n);
  const stranger = Keypair.generate();
  const claimBy = (who, ownerSigns) => P.claim(program, { feePayer: house, owner: who.publicKey, expiry: expiryKey, position: positionKey, positionRentPayer: house, lost: false, ownerSigns });
  await refused("claim signed by a second random keypair", house, [await claimBy(stranger, true)], "403 NotOwner", stranger);
  await refused("claim without the owner's signature", house, [await claimBy(wallet, false)], "400 SignerCount", null);
  pending("claim by the owner on a final expiry");

  // sends 3 to 20, then 21 to 30
  while (landed < 20) {
    const r = await houseOpen();
    if (!r.json?.signature) {
      console.log(`send ${landed + 1} | ${r.status} ${r.json?.refusal} ${JSON.stringify(r.json?.detail)} | signature`);
      break;
    }
    landed++;
  }
  row("sends 1 to 20 landed", landed, 20, "sends ok");
  let tooMany = 0;
  for (let n = 21; n <= 30; n++) {
    const r = await houseOpen();
    if (r.status === 429 && r.json?.detail === "wallet-sends") tooMany++;
    else console.log(`send ${n} | ${r.status} ${r.json?.refusal} | 429 wallet-sends`);
  }
  row("sends 21 to 30 are 429 wallet-sends", tooMany, 10, "429s");

  // the crank
  const crank = await api("/api/crank", { payer: owner.toBase58() });
  const names = [...(crank.json?.ran ?? []), ...(crank.json?.selfPaid ?? [])].map((x) => x.pass);
  row("POST /api/crank: ran", JSON.stringify(crank.json?.ran), "[]");
  row("POST /api/crank: self-paid", JSON.stringify(crank.json?.selfPaid), "[]");
  row("POST /api/crank: no create pass", names.includes("create"), false);
  for (const name of ["record on the crank key", "settle on the crank key", "self-paid void, claim and close messages"]) pending(name);

  // /api/house beside the chain
  const hs = await api("/api/house");
  if (!hs.cpu && hs.json?.balances) {
    for (const [name, field] of [["fee payer", "fee_payer"], ["crank", "crank"], ["vol authority", "vol_authority"]]) {
      const b = hs.json.balances[field];
      const real = await conn.getBalance(new PublicKey(b.key));
      console.log(`/api/house ${name} | ${b.lamports} lamports, low ${b.low} | chain ${real}`);
      row(`/api/house ${name} within one fee`, Math.abs(Number(b.lamports) - real) <= 10_000, true);
    }
  }
  paid("curve age p99, vol authority 5,000 per lazy post, scheduled handler, cpuTime");
  paid("stale-curve recovery (LAZY_POST_PAUSED=1 then 0)");
}

await main();
console.log("---");
console.log(`sends ok ${tally.get("sends ok") === "ok" ? 20 : "MISMATCH"}`);
console.log(`429s ${tally.get("429s") === "ok" ? 10 : "MISMATCH"}`);
for (const [name, state] of tally) if (name.startsWith("refusal ") || ["fresh Turnstile faucet", "consumed Turnstile token"].includes(name)) console.log(`${name}: ${state}`);
for (const [name, state] of tally) if (state === "pending" || state === "Paid") console.log(`${name}: ${state}`);
