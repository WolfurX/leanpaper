// BigInt port of program/programs/leanpaper/src/math/supply.rs: SPEC 4.3.

export function supply(h: bigint, r0: bigint, hFlat: bigint, sP: bigint): bigint {
  if (h <= hFlat) return r0 * h;
  const x = h - hFlat;
  return r0 * hFlat + (r0 * sP * x) / (sP + x);
}

export function minted(h: bigint, bE: bigint, r0: bigint, hFlat: bigint, sP: bigint): bigint {
  return supply(h + bE, r0, hFlat, sP) - supply(h, r0, hFlat, sP);
}

export function rateE(mintedE: bigint, bE: bigint): bigint {
  return bE > 0n ? (mintedE << 32n) / bE : 0n;
}

export function mintI(rate: bigint, bI: bigint): bigint {
  return (rate * bI) >> 32n;
}

export function cap(r0: bigint, hFlat: bigint, sP: bigint): bigint {
  return r0 * (hFlat + sP);
}
