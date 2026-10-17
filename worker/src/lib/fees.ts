// BigInt port of program/programs/leanpaper/src/math/fees.rs: the fee lines of SPEC 2.3, 3.3 and 4.2 and the reward
// accumulator of SPEC 4.6 in its snapshot form.

const PPM = 1_000_000n;
const U128_MAX = 2n ** 128n - 1n;

const ceilDiv = (a: bigint, b: bigint): bigint => (a + b - 1n) / b;

/** Per-position win fee, ceil; 0 when y <= stake. */
export function feeWinI(fWinPpm: bigint, y: bigint, stake: bigint): bigint {
  return y > stake ? ceilDiv(fWinPpm * (y - stake), PPM) : 0n;
}

/** The expiry's aggregate win fee, floor; 0 when w <= ws. */
export function feeWin(fWinPpm: bigint, w: bigint, ws: bigint): bigint {
  return w > ws ? (fWinPpm * (w - ws)) / PPM : 0n;
}

/** The expiry's aggregate carve on the losers' stakes ls, floor. */
export function carve(cLossPpm: bigint, ls: bigint): bigint {
  return (cLossPpm * ls) / PPM;
}

/** The reserved carve of interval i, ceil. */
export function carveI(cLossPpm: bigint, premiums: bigint, winStakeI: bigint): bigint {
  return ceilDiv(cLossPpm * (premiums - winStakeI), PPM);
}

export function bandEdge(stake: bigint, pSidePpm: bigint, y: bigint): bigint {
  return stake - (pSidePpm * y) / PPM;
}

export function carveIfLost(cLossPpm: bigint, stake: bigint): bigint {
  return carve(cLossPpm, stake);
}

/** pending += (amount * (acc - snap)) >> 64; returns [pending, snapshot = acc]. */
export function sync(amount: bigint, acc: bigint, snap: bigint, pending: bigint): [bigint, bigint] {
  return [pending + ((amount * (acc - snap)) >> 64n), acc];
}

/** Never an error: what the accumulator cannot take is parked in the carry. Returns [acc, carry]. */
export function distribute(amount: bigint, carry: bigint, stakedTotal: bigint, acc: bigint): [bigint, bigint] {
  if (stakedTotal > 0n) {
    const inc = ((amount + carry) << 64n) / stakedTotal;
    if (acc + inc <= U128_MAX) return [acc + inc, 0n];
  }
  return [acc, carry + amount];
}
