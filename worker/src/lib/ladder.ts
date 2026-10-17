// The ladder rule of SPEC 1.1 (floats): the Worker chooses, the chain checks only that step is in the set.

const STEPS = [100, 250, 500, 1000, 2500];

/** The smallest step >= S * sigma_atm * sqrt(tau_years) / 8; null when none qualifies (the caller refuses to post). */
export function stepFor(S: number, sigmaAtm: number, tauYears: number): number | null {
  const raw = (S * sigmaAtm * Math.sqrt(tauYears)) / 8;
  return STEPS.find((s) => s >= raw) ?? null;
}

/** The ladder centred on spot: round(S / step) * step - 32 * step. */
export function baseFor(S: number, step: number): number {
  return Math.round(S / step) * step - 32 * step;
}
