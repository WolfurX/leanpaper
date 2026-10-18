#!/usr/bin/env node
// M5's number checks (SPEC 8 M5) from test-wallet.json; every line is `check | got | expected | ok`.
// (A) 50 random sentences: the /api/quote net the screen shows equals the /api/build simulation's net to the
// micro-USDC, and the min_payout floor the screen sends is accepted. (B) 20 random (date, side, strike) triples: the
// integer max_stake behind "Max $X" passes the caps (success, or only the token transfer's InsufficientFunds since no
// devnet wallet holds hundreds of USDC; open.rs runs the caps before the transfer) and max_stake + 1 is refused by a
// cap. (C) every listed strike simulated at min_stake. Each item runs between two reads of the push publish_time and
// the Expiry curve_ts at processed and is retried when either moved, then printed as raced.
// It reads and simulates, except post_curve from the vol authority (ensureFreshCurve): on Workers Free the Worker's
// own fit cannot run, so /api/build must never find a curve older than its 45 s. It sends, so it is not in the test
// command: run it by hand and log the output in deployments/devnet.md.
import { createRequire } from "node:module";
import { API, connection, ensureFreshCurve, loadKey, readState } from "./open-position.mjs";

const require = createRequire(new URL("../worker/package.json", import.meta.url));
const { ComputeBudgetProgram } = require("@solana/web3.js");
const P = await import("../worker/src/lib/program.ts");
const { parsePriceUpdate } = await import("../worker/src/lib/pyth.ts");
const { usd } = await import("../app/src/lib/format.ts");

const SENTENCES = 50;
const TRIPLES = 20;
const TRIES = 3;
const TOLS = [5_000, 10_000, 20_000];
const CAPS = ["TicketCap", "BucketFull", "ExpiryCapReached", "PoolCap"];

const conn = connection();
const program = P.programFor(conn);
const wallet = loadKey("test-wallet");
const volKey = loadKey("vol-authority");
const owner = wallet.publicKey;

let bad = 0;
function row(name, got, expected, ok = String(got) === String(expected)) {
  console.log(`${name} | ${got} | ${expected} | ${ok ? "ok" : "MISMATCH"}`);
  if (!ok) bad++;
  return ok;
}
const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (path) => (await fetch(`${API}${path}`)).json();
const post = async (path, body) =>
  (await fetch(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
const expiryKey = (ts) => P.pda.expiry(P.pda.market(), BigInt(ts));
const quote = (ts, side, j, stake, tol = 10_000) => get(`/api/quote?expiry=${ts}&side=${side}&j=${j}&stake=${stake}&tol_ppm=${tol}`);

/** The push publish_time and the Expiry curve_ts at processed. */
async function mark(ts) {
  const [push, exp] = await conn.getMultipleAccountsInfo([P.pushAccountOf(), expiryKey(ts)], "processed");
  return `${parsePriceUpdate(push.data).publishTime}:${P.decodeExpiry(program, exp.data).curveTs}`;
}

/**
 * The curve is refreshed first (never between the quote and its simulation), then fn runs between two marks. The item
 * stands when both marks agree and the API answered from the same spot; otherwise it is retried, three times at most.
 */
async function guarded(ts, fn) {
  for (let n = 1; n <= TRIES; n++) {
    await ensureFreshCurve(conn, volKey, expiryKey(ts), 30);
    const before = await mark(ts);
    const out = await fn();
    const after = await mark(ts);
    if (out.retry === undefined && before === after && before.startsWith(`${out.publishTime}:`)) return out;
    console.log(`retry ${n} | ${out.retry ?? `moved: ${before} -> ${after}, api spot ${out.publishTime}`}`);
    if (out.retry !== undefined) await sleep(20_000);
  }
  return null;
}

let seq = 0n;
/** open_position from the test wallet (fee payer and owner) at min_payout 0, simulated at processed. */
async function simulateOpen(ts, side, j, stake) {
  const ix = await P.openPosition(program, { feePayer: owner, owner, expiry: expiryKey(ts), seq, side: side === "Above" ? 0 : 1, strikeIdx: j, stake, minPayout: 0n });
  const tx = await P.legacyTx(conn, owner, [ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ix]);
  const sim = await conn.simulateTransaction(tx, { sigVerify: false, commitment: "processed" });
  const code = sim.value.err?.InstructionError?.[1]?.Custom ?? null;
  return { err: sim.value.err, code, name: P.errorName(sim.value.err, sim.value.logs ?? []) };
}

// ---- setup: a fresh curve on every open expiry that can take one ----
const usdcInfo = await conn.getTokenAccountBalance(P.ata(owner, P.pda.musdc())).catch(() => null);
const walletUsdc = usdcInfo === null ? 0n : BigInt(usdcInfo.value.amount);
const first = await get("/api/market");
const minStake = BigInt(first.params.min_stake);
for (const e of first.expiries) {
  if (Date.now() / 1000 > Number(e.ts) - Number(first.params.cutoff_s)) {
    console.log(`expiry ${e.ts} skipped | EntryClosed`);
    continue;
  }
  try {
    await ensureFreshCurve(conn, volKey, expiryKey(e.ts), 30);
  } catch (err) {
    console.log(`expiry ${e.ts} skipped | ${err.message}`);
  }
}
const kept = (await get("/api/market")).expiries.filter((e) => e.listed.Above.length + e.listed.Below.length > 0);
console.log(`kept expiries | ${kept.map((e) => e.ts).join(", ") || "none"} | wallet USDC ${usd(walletUsdc)} | min stake ${minStake}`);
if (kept.length === 0) process.exit(1);
seq = (await readState(conn, expiryKey(kept[0].ts), owner)).seq;
const sides = (e) => ["Above", "Below"].filter((s) => e.listed[s].length > 0);

// ---- (A) 50 sentences ----
let aRan = 0;
for (let i = 1; i <= SENTENCES; i++) {
  const e = pick(kept);
  const side = pick(sides(e));
  const j = pick(e.listed[side]);
  const tol = pick(TOLS);
  const out = await guarded(e.ts, async () => {
    const q0 = await quote(e.ts, side, j, minStake);
    if (!q0.listed) return { retry: `quote at min_stake: ${q0.reason}` };
    const hi = BigInt(q0.max_stake) < walletUsdc ? BigInt(q0.max_stake) : walletUsdc;
    const stake = minStake + BigInt(Math.floor(Math.random() * Number(hi - minStake + 1n)));
    const q = await quote(e.ts, side, j, stake, tol);
    if (!q.listed) return { retry: `quote: ${q.reason}` };
    const b = await post("/api/build", {
      kind: "open",
      owner: owner.toBase58(),
      feePayer: "house",
      args: { expiry: e.ts, side, strike_idx: j, stake: String(stake), min_payout: q.min_payout },
    });
    return { publishTime: q.spot.publish_time, q, b, stake };
  });
  if (out === null) {
    row(`sentence ${i} ${e.ts} ${side} j ${j}`, "raced", "a clean item", false);
    continue;
  }
  aRan++;
  const { q, b, stake } = out;
  console.log(`sentence ${i} | ${e.ts} ${side} j ${j} stake ${stake} tol_ppm ${tol} | ${b.refusal === undefined ? "built" : `${b.refusal} ${b.error}`}`);
  row(`sentence ${i} net`, usd(q.net), b.net === undefined || b.net === null ? "none" : usd(b.net));
  row(`sentence ${i} net micro`, q.net, b.net ?? "none");
  row(`sentence ${i} min_payout accepted`, b.message !== undefined, true);
  const floor = BigInt(q.min_payout);
  row(`sentence ${i} min_payout is a cent floor <= net`, floor % 10_000n === 0n && floor <= BigInt(q.net), true);
}

// ---- (B) 20 triples ----
let bRan = 0;
for (let i = 1; i <= TRIPLES; i++) {
  const e = pick(kept);
  const side = pick(sides(e));
  const j = pick(e.listed[side]);
  const out = await guarded(e.ts, async () => {
    const q = await quote(e.ts, side, j, minStake);
    if (!q.listed) return { retry: `quote at min_stake: ${q.reason}` };
    const max = BigInt(q.max_stake);
    return { publishTime: q.spot.publish_time, max, at: await simulateOpen(e.ts, side, j, max), over: await simulateOpen(e.ts, side, j, max + 1n) };
  });
  if (out === null) {
    row(`triple ${i} ${e.ts} ${side} j ${j}`, "raced", "a clean item", false);
    continue;
  }
  bRan++;
  console.log(`triple ${i} | ${e.ts} ${side} j ${j} max_stake ${out.max} (${usd(out.max)}), wallet USDC ${usd(walletUsdc)} | at ${out.at.name ?? JSON.stringify(out.at.err)} | over ${out.over.name} ${out.over.code}`);
  row(`triple ${i} max_stake admitted`, out.at.err === null || out.at.name === "InsufficientFunds", true);
  row(`triple ${i} max_stake + 1 refused by a cap`, CAPS.includes(out.over.name), true);
}

// ---- (C) every listed strike at min_stake ----
let failing = 0;
let cMin = null;
for (const e of kept) {
  for (const side of sides(e)) {
    const out = await guarded(e.ts, async () => {
      const m = await get("/api/market");
      const listed = m.expiries.find((x) => x.ts === e.ts)?.listed[side] ?? [];
      const fails = [];
      for (const j of listed) {
        const s = await simulateOpen(e.ts, side, j, minStake);
        if (s.err !== null) fails.push(`${j} ${s.name ?? JSON.stringify(s.err)}`);
      }
      return { publishTime: m.spot.publish_time, n: listed.length, fails };
    });
    if (out === null) {
      row(`strikes ${e.ts} ${side}`, "raced", "a clean item", false);
      continue;
    }
    console.log(`strikes ${e.ts} ${side} | ${out.n} simulated | ${out.fails.join("; ") || "none failed"}`);
    failing += out.fails.length;
    cMin = cMin === null || out.n < cMin ? out.n : cMin;
  }
}
row("listed strikes failing simulation", failing, 0);

console.log("---");
row("(A) sentences checked", aRan, SENTENCES);
row("(B) triples checked", bRan, TRIPLES);
row("(C) strikes simulated per expiry and side", cMin ?? 0, ">= 1", (cMin ?? 0) >= 1);
console.log("note | the 1,900 USDC bucket case of SPEC 8 M5 is not reproducible on devnet: the faucet bounds a wallet to 100 USDC a day | n/a | n/a");
process.exit(bad === 0 ? 0 : 1);
