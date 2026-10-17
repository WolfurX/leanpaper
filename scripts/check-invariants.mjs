#!/usr/bin/env node
// I1 to I3 and I13 at one block, read-only (SPEC 5.3, 8 M4; M6 runs it daily). Prints the slot and one line per
// invariant with the figures it compared; exits 1 on any FAIL.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";

const require = createRequire(new URL("../worker/package.json", import.meta.url));
const P = await import("../worker/src/lib/program.ts");
const { carveI, feeWinI } = await import("../worker/src/lib/fees.ts");

const conn = P.rpc({ HELIUS_API_KEY: readFileSync(`${homedir()}/.config/helius/api_key`, "utf8").trim() });
const program = P.programFor(conn);

/** The keys of every account of one type, no data. */
async function keysOf(name) {
  const m = program.coder.accounts.memcmp(name);
  const rows = await conn.getProgramAccounts(P.PROGRAM_ID, {
    dataSlice: { offset: 0, length: 0 },
    filters: [{ dataSize: program.coder.accounts.size(name) }, { memcmp: { offset: m.offset, bytes: m.bytes } }],
  });
  return rows.map((r) => r.pubkey);
}

/** Every key read in batches of 100; the batches must share one context slot, else read again. */
async function readAll(keys) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const slots = new Set();
    const values = [];
    for (let i = 0; i < keys.length; i += 100) {
      const { context, value } = await conn.getMultipleAccountsInfoAndContext(keys.slice(i, i + 100), "confirmed");
      slots.add(context.slot);
      values.push(...value);
    }
    if (slots.size === 1) return { slot: [...slots][0], values };
  }
  throw new Error("could not read every account at one slot");
}

const expiryKeys = await keysOf("expiry");
const positionKeys = await keysOf("position");
const all = [P.pda.pool(), P.pda.vault(), ...expiryKeys, ...positionKeys];
const { slot, values } = await readAll(all);
console.log(`slot ${slot}`);

const pool = P.decodePool(program, values[0].data);
const vaultAmount = values[1].data.readBigUInt64LE(64);
const expiries = expiryKeys.map((key, n) => ({ key, e: P.decodeExpiry(program, values[2 + n].data) }));
const positions = positionKeys.map((key, n) => ({ key, p: P.decodePosition(program, values[2 + expiryKeys.length + n].data) }));
const open = expiries.filter(({ e }) => e.status === P.STATUS_OPEN);
const final = expiries.filter(({ e }) => e.status !== P.STATUS_OPEN);

let failed = false;
const report = (name, ok, detail) => {
  console.log(`${name} ${ok ? "ok" : "FAIL"} ${detail}`);
  if (!ok) failed = true;
};

const held = pool.e + pool.premiumsOpen + pool.unclaimed + pool.stakerPool + pool.devAccrued;
report("I1", vaultAmount >= held, `vault ${vaultAmount} >= e ${pool.e} + premiums_open ${pool.premiumsOpen} + unclaimed ${pool.unclaimed} + staker_pool ${pool.stakerPool} + dev_accrued ${pool.devAccrued} = ${held}`);

const exposureSum = open.reduce((a, { e }) => a + e.exposure, 0n);
report("I2", pool.r === exposureSum && pool.r <= pool.e, `r ${pool.r} == sum exposure over ${open.length} open expiries ${exposureSum}, r <= e ${pool.e}`);

let i3 = true;
for (const { key, e } of open) {
  for (let i = 0; i <= 64; i++) {
    const reserved = e.liab[i] + carveI(e.cLossPpm, e.premiums, e.winStake[i]);
    if (reserved > e.premiums + e.exposure || e.winStake[i] > e.premiums || e.winBasis[i] > e.totalBasis) {
      i3 = false;
      console.log(`  I3 broken at ${key.toBase58()} interval ${i}`);
    }
  }
}
report("I3", i3, `${open.length} open expiries, 65 intervals each: liab + carve <= premiums + exposure, win_stake <= premiums, win_basis <= total_basis`);

let i13 = true;
let owedSum = 0n;
for (const { key, e } of final) {
  owedSum += e.owed;
  let due = 0n;
  for (const { p } of positions.filter(({ p: x }) => x.expiry.equals(key))) {
    if (e.status === P.STATUS_VOIDED) due += p.stake;
    else if (p.side === 0n ? e.iStar > p.strikeIdx : e.iStar <= p.strikeIdx) due += p.payout - feeWinI(e.fWinPpm, p.payout, p.stake);
  }
  if (e.owed < due) {
    i13 = false;
    console.log(`  I13 broken at ${key.toBase58()}: owed ${e.owed} < due ${due}`);
  }
}
report("I13", i13 && pool.unclaimed === owedSum, `${final.length} final expiries: owed >= unclaimed positions' net or stake, Pool.unclaimed ${pool.unclaimed} == sum owed ${owedSum}`);

process.exit(failed ? 1 : 0);
