// Formatting only, no pricing (SPEC 7.10): integers in (micro-USDC, ppm, Pyth units at exponent -8, LEAN base units,
// unix seconds), strings out. Every amount goes through Intl.NumberFormat behind a guard (SPEC 7.11).

type Num = bigint | number | string;

const nf = typeof Intl !== "undefined" && Intl.NumberFormat ? new Intl.NumberFormat("en-US") : null;
const plural = typeof Intl !== "undefined" && Intl.PluralRules ? new Intl.PluralRules("en-US") : null;

const big = (v: Num): bigint => (typeof v === "bigint" ? v : BigInt(v));
const group = (n: bigint): string => (nf !== null ? nf.format(n) : String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ","));
const pad = (n: bigint | number, w = 2): string => String(n).padStart(w, "0");
const cents = (c: bigint): string => `$${group(c / 100n)}.${pad(c % 100n)}`;

/** Rounded half up to the cent: `$35.37`. */
export const usd = (micro: Num): string => cents((big(micro) + 5_000n) / 10_000n);

/** Floored to the cent, for `Max` and `At least`: the floor shown is never above the integer behind it. */
export const usdFloor = (micro: Num): string => cents(big(micro) / 10_000n);

/** `$10` when the cents are zero, else usd: amounts inside sentences. */
export function usdWhole(micro: Num): string {
  const c = (big(micro) + 5_000n) / 10_000n;
  return c % 100n === 0n ? `$${group(c / 100n)}` : cents(c);
}

/** ppm as a percent, rounded half up: `25%`, `25.4%`. */
export function pct(ppm: Num, digits = 0): string {
  const scale = 10n ** BigInt(digits);
  const v = (big(ppm) * scale + 5_000n) / 10_000n;
  return digits === 0 ? `${group(v)}%` : `${group(v / scale)}.${pad(v % scale, digits)}%`;
}

/** A Pyth price at exponent -8: `$81,470` for whole dollars, `$84,512.33` otherwise. */
export function price(pythU: Num): string {
  const c = (big(pythU) + 500_000n) / 1_000_000n;
  return c % 100n === 0n ? `$${group(c / 100n)}` : cents(c);
}

/** (k - s) / s as a signed percent with one decimal: `+3.1%`. */
export function signedPct(k: Num, s: Num): string {
  const d = big(k) - big(s);
  const tenths = ((d < 0n ? -d : d) * 2_000n / big(s) + 1n) / 2n;
  return `${d < 0n ? "-" : "+"}${group(tenths / 10n)}.${tenths % 10n}%`;
}

/** net / stake to two decimals: `3.54x`. */
export function multiple(net: Num, stake: Num): string {
  const h = (big(net) * 200n / big(stake) + 1n) / 2n;
  return `${group(h / 100n)}.${pad(h % 100n)}x`;
}

/** Whole LEAN from base units (6 dp): `110`, `12,200,000`. */
export const lean = (base: Num): string => group(big(base) / 1_000_000n);

/** Lamports in SOL to six decimals, floored: `5.969726 SOL`. */
export const sol = (lamports: Num): string => `${group(big(lamports) / 1_000_000_000n)}.${pad((big(lamports) % 1_000_000_000n) / 1_000n, 6)} SOL`;

export const age = (s: number): string => `${group(BigInt(Math.max(0, Math.floor(s))))} s ago`;
/** The price's age on a glass: `47 s ago` under 90 s, `2 min ago` from there. */
export const ago = (s: number): string => (s < 90 ? age(s) : `${group(BigInt(Math.round(s / 60)))} min ago`);
export const old = (s: number): string => `${group(BigInt(Math.max(0, Math.floor(s))))} s old`;

/** `5 d 22 h left`, `22 h 4 m left` under a day, `4 m left` under an hour. */
export function countdown(s: number): string {
  const t = Math.max(0, Math.floor(s));
  const d = Math.floor(t / 86_400);
  const h = Math.floor((t % 86_400) / 3_600);
  const m = Math.floor((t % 3_600) / 60);
  if (d > 0) return `${group(BigInt(d))} d ${h} h left`;
  return h > 0 ? `${h} h ${m} m left` : `${m} m left`;
}

const at = (ts: Num) => new Date(Number(ts) * 1000);
const dayFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" });
const dayUtcFmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
const monthDayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
const timeFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
const zoneFmt = new Intl.DateTimeFormat("en-US", { timeZoneName: "short" });
// A time is one word on a line: its digits and its "am", "pm" or "UTC" are joined by a no-break space, so neither is
// left alone at a line's end or start. The face holds U+00A0.
const NBSP = "\u00a0";
// The space a runtime prints before the day period is 0x20 in Node and may be U+202F in a browser; either becomes U+00A0.
const lower = (f: Intl.DateTimeFormat, ts: Num) =>
  f
    .formatToParts(at(ts))
    .map((p, i, all) => (p.type === "dayPeriod" ? p.value.toLowerCase() : p.type === "literal" && all[i + 1]?.type === "dayPeriod" && /^\s+$/.test(p.value) ? NBSP : p.value))
    .join("");

/** `Fri, Oct 23` in the viewer's zone. */
export const dateShort = (ts: Num): string => dayFmt.format(at(ts));
/** A calendar leaf's three lines in the viewer's zone: `Fri`, `23`, `Oct`. */
export function leafOf(ts: Num): { weekday: string; day: string; month: string } {
  const parts = dayFmt.formatToParts(at(ts));
  const part = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? "";
  return { weekday: part("weekday"), day: part("day"), month: part("month") };
}
/** `Fri, Oct 23` on the UTC calendar: the day of an 08:00 UTC settlement wherever the viewer is. */
export const dayUtc = (ts: Num): string => dayUtcFmt.format(at(ts));
/** `Oct 23`. */
export const monthDay = (ts: Num): string => monthDayFmt.format(at(ts));
/** `Oct 17, 11:04 am`. */
export const dateTime = (ts: Num): string => lower(dateTimeFmt, ts);
/** `3:00 pm`. */
export const timeLocal = (ts: Num): string => lower(timeFmt, ts);
/** The viewer's zone name at ts: `GMT+7`. */
export const zoneName = (ts: Num): string => zoneFmt.formatToParts(at(ts)).find((p) => p.type === "timeZoneName")?.value ?? "";
const weekdayFmt = new Intl.DateTimeFormat("en-US", { weekday: "long" });
const timeSecFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true });
// The time rule: a settle or record time is the viewer's local time first, then UTC once in brackets.
/** `3:00 pm (08:00 UTC)`; a line may break before the bracket only. */
export const atBoth = (ts: Num): string => `${timeLocal(ts)} (${clockUtc(ts)})`;
/** `3:03:41 pm (08:03:41 UTC)`, for a price's own publish time. */
export const atBothSec = (ts: Num): string => `${lower(timeSecFmt, ts)} (${timeUtc(ts)})`;
/** `Sun, Dec 6, 3:00 pm (08:00 UTC)`. */
export const whenBoth = (ts: Num): string => `${dateShort(ts)}, ${atBoth(ts)}`;
/** `Sunday` in the viewer's zone: the weekday of the same local date the sentence names. */
export const weekday = (ts: Num): string => weekdayFmt.format(at(ts));
/** `08:03:41 UTC`. */
export function timeUtc(ts: Num): string {
  const d = at(ts);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}${NBSP}UTC`;
}
/** `08:15`. */
export function hourUtc(ts: Num): string {
  const d = at(ts);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
/** `08:15 UTC`. */
export const clockUtc = (ts: Num): string => `${hourUtc(ts)}${NBSP}UTC`;

/** Head and tail for a two-span middle truncation: the first 3 and the last 2 characters. */
export const trunc = (s: string): [string, string] => (s.length <= 5 ? [s, ""] : [s.slice(0, 3), s.slice(-2)]);

/** A count: `1,000`. */
export const num = (n: number): string => group(BigInt(n));

/** `1 open`, `2 open`, through Intl.PluralRules. */
export const count = (n: number, one: string, many: string): string =>
  `${group(BigInt(n))} ${(plural !== null ? plural.select(n) : n === 1 ? "one" : "other") === "one" ? one : many}`;

export const explorerTx = (sig: string): string => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const explorerAccount = (key: string): string => `https://explorer.solana.com/address/${key}?cluster=devnet`;

/** The next time the keeper lists dates: 08:15 UTC each day, and the top of every hour while a date is missing. */
export function nextOpen(nowMs = Date.now()): number {
  const d = new Date(nowMs);
  d.setUTCHours(8, 15, 0, 0);
  if (d.getTime() <= nowMs) d.setUTCDate(d.getUTCDate() + 1);
  const hour = (Math.floor(nowMs / 3_600_000) + 1) * 3_600_000;
  return Math.min(d.getTime(), hour) / 1000;
}
