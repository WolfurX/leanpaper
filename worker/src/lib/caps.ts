// BigInt port of program/programs/leanpaper/src/math/caps.rs: the caps, the five array adds, the exposure with the
// carve, and the admission checks of SPEC 2.1 and 2.2.
import { carveI } from "./fees.ts";

const PPM = 1_000_000n;

export type Side = "Above" | "Below";
export type Refusal = "TicketCap" | "BucketFull" | "ExpiryCapReached" | "PoolCap";
export type Caps = { cap1: bigint; cap2: bigint; cap3: bigint; cap4: bigint };

export function caps(eRef: bigint, gamma: bigint, kappa: bigint, alpha: bigint, beta: bigint): Caps {
  const of = (ppm: bigint) => (ppm * eRef) / PPM;
  return { cap1: of(gamma), cap2: of(kappa), cap3: of(alpha), cap4: of(beta) };
}

/**
 * The adds of SPEC 2.1 after the caller did premiums += stake and total_basis += b, in place on the arrays
 * (lengths 65, 65, 65, 64). bucket is the side's bucket_above or bucket_below.
 */
export function addTicket(
  liab: bigint[],
  winBasis: bigint[],
  winStake: bigint[],
  bucket: bigint[],
  side: Side,
  j: number,
  y: bigint,
  b: bigint,
  stake: bigint,
): void {
  const [from, to] = side === "Above" ? [j + 1, 64] : [0, j];
  for (let i = from; i <= to; i++) {
    liab[i] += y;
    winBasis[i] += b;
    winStake[i] += stake;
  }
  bucket[j] += y;
}

/** max(0, max_i(liab[i] + carve_i) - premiums), premiums the post-add value. */
export function exposure(liab: bigint[], winStake: bigint[], premiums: bigint, cLoss: bigint): bigint {
  let top = 0n;
  for (let i = 0; i < 65; i++) {
    const reserved = liab[i] + carveI(cLoss, premiums, winStake[i]);
    if (reserved > top) top = reserved;
  }
  return top > premiums ? top - premiums : 0n;
}

/**
 * The four checks of SPEC 2.2 in order. bucketBefore is the side's bucket at j before this ticket's add; a
 * risk-reducing ticket bypasses cap3 and cap4, never cap1 or cap2.
 */
export function admit(
  y: bigint,
  bucketBefore: bigint,
  exposureBefore: bigint,
  exposureAfter: bigint,
  r: bigint,
  c: Caps,
): "ok" | Refusal {
  const riskReducing = exposureAfter <= exposureBefore;
  if (y > c.cap1) return "TicketCap";
  if (bucketBefore + y > c.cap2) return "BucketFull";
  if (!riskReducing && exposureAfter > c.cap3) return "ExpiryCapReached";
  if (!riskReducing && r - exposureBefore + exposureAfter > c.cap4) return "PoolCap";
  return "ok";
}
