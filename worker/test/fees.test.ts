import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bandEdge, carve, carveI, carveIfLost, distribute, feeWin, feeWinI, sync } from "../src/lib/fees.ts";

const load = (path: string) => JSON.parse(readFileSync(new URL(`../../vectors/${path}`, import.meta.url), "utf8"));

test("fee lines match python on 1,000 cases", () => {
  const { cases } = load("fees.json");
  assert.equal(cases.length, 1000);
  cases.forEach((c: any, n: number) => {
    const [f, cl] = [BigInt(c.f_win_ppm), BigInt(c.c_loss_ppm)];
    const [stake, y, pSide] = [BigInt(c.stake), BigInt(c.y), BigInt(c.p_side)];
    const [premiums, w, ws] = [BigInt(c.premiums), BigInt(c.W), BigInt(c.WS)];
    const lost = carveIfLost(cl, stake);
    const got = [
      feeWinI(f, y, stake),
      feeWin(f, w, ws),
      carve(cl, premiums - ws),
      carveI(cl, premiums, BigInt(c.win_stake_i)),
      bandEdge(stake, pSide, y),
      lost,
      lost + bandEdge(stake, pSide, y),
    ].map(String);
    const want = [c.fee_win_i, c.fee_win, c.carve, c.carve_i, c.band_edge, c.carve_if_lost, c.b];
    assert.deepEqual(got, want, `case ${n}`);
  });
});

test("accumulator sync and distribute match python big ints on 1,000 steps", () => {
  const { steps } = load("accumulator.json");
  assert.equal(steps.length, 1000);
  let stakedZero = 0;
  let stakedOne = 0;
  let carried = 0;
  for (const s of steps) {
    if (s.kind === "sync") {
      const [pending, snap] = sync(BigInt(s.amount), BigInt(s.acc), BigInt(s.snap), BigInt(s.pending));
      assert.deepEqual([String(pending), String(snap)], [s.pending_after, s.acc]);
    } else {
      const [acc, carry] = distribute(BigInt(s.amount), BigInt(s.carry), BigInt(s.staked_total), BigInt(s.acc));
      assert.deepEqual([String(acc), String(carry)], [s.acc_after, s.carry_after]);
      if (s.staked_total === "0") stakedZero++;
      if (s.staked_total === "1") stakedOne++;
      if (s.staked_total !== "0" && carry !== 0n) carried++;
    }
  }
  assert.ok(stakedZero >= 30 && stakedOne >= 50 && carried >= 30, `${stakedZero} ${stakedOne} ${carried}`);
});

test("the I10 vector claims 59,999,999 of 60,000,000", () => {
  const { i10 } = load("accumulator.json");
  const stakes: Record<string, { amount: bigint; snap: bigint; pending: bigint }> = {
    A: { amount: 0n, snap: 0n, pending: 0n },
    B: { amount: 0n, snap: 0n, pending: 0n },
  };
  let acc = 0n;
  let carry = 0n;
  let stakedTotal = 0n;
  let distributed = 0n;
  let bAfterStake = -1n;
  const claims: Record<string, bigint> = {};
  for (const op of i10.ops) {
    if (op.op === "distribute") {
      [acc, carry] = distribute(BigInt(op.amount), carry, stakedTotal, acc);
      distributed += BigInt(op.amount);
      continue;
    }
    const st = stakes[op.who];
    [st.pending, st.snap] = sync(st.amount, acc, st.snap, st.pending);
    if (op.op === "stake") {
      st.amount += BigInt(op.amount);
      stakedTotal += BigInt(op.amount);
      if (op.who === "B") bAfterStake = st.pending;
    } else if (op.op === "unstake") {
      st.amount -= BigInt(op.amount);
      stakedTotal -= BigInt(op.amount);
    } else {
      claims[op.who] = st.pending;
      st.pending = 0n;
    }
  }
  assert.equal(String(bAfterStake), i10.b_pending_after_stake);
  assert.equal(String(claims.B), i10.b_claim);
  assert.equal(String(claims.A), i10.a_claim);
  assert.equal(String(distributed), i10.distributed);
  assert.equal(String(distributed - claims.A - claims.B), i10.dust);
});
