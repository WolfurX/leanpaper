// The push account reader (SPEC 1.3, 6.2): the PriceUpdateV2 layout without an SDK import, a 1 s isolate-memory cache
// and the refusals read_spot applies on chain.
import type { Connection } from "@solana/web3.js";
import type { PublicKey } from "@solana/web3.js";
import { pushAccountOf } from "./program.ts";
import type { Market } from "./program.ts";

export { pushAccountOf as pushAccount };

export type Spot = {
  price: bigint;
  conf: bigint;
  publishTime: bigint;
  expo: number;
  full: boolean;
  feed: string;
  postedSlot: bigint;
  /** the RPC context slot of the read */
  slot: number;
  /** wall clock ms of the read */
  readAt: number;
};

/** 8 disc, 32 write_authority, 1 verification tag (Full = 1; Partial = 0 is followed by one more byte), then the message. */
export function parsePriceUpdate(data: Uint8Array, slot = 0, readAt = Date.now()): Spot {
  const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const full = b[40] === 1;
  let o = full ? 41 : 42;
  const feed = b.subarray(o, o + 32).toString("hex");
  o += 32;
  const price = b.readBigInt64LE(o);
  const conf = b.readBigUInt64LE(o + 8);
  const expo = b.readInt32LE(o + 16);
  const publishTime = b.readBigInt64LE(o + 20);
  // prev_publish_time 28, ema_price 36, ema_conf 44
  const postedSlot = b.readBigUInt64LE(o + 52);
  return { price, conf, publishTime, expo, full, feed, postedSlot, slot, readAt };
}

let cached: { at: number; spot: Spot } | null = null;

export async function readSpot(conn: Connection, account: PublicKey = pushAccountOf(), nowMs = Date.now()): Promise<Spot> {
  if (cached !== null && nowMs - cached.at < 1000) return cached.spot;
  const { context, value } = await conn.getAccountInfoAndContext(account);
  if (value === null) throw new Error("push account missing");
  const spot = parsePriceUpdate(value.data, context.slot, nowMs);
  cached = { at: nowMs, spot };
  return spot;
}

/** read_spot of the chain: Full, the pinned feed, age, exponent, a positive price and the conf cap. */
export function spotRefusal(spot: Spot, market: Market, now: bigint): string | null {
  const src = market.spotSource.pushAccount;
  if (src === undefined) return "ModeNotAllowed";
  if (!spot.full) return "NotFullyVerified";
  if (spot.feed !== Buffer.from(market.coreFeedId).toString("hex")) return "WrongFeed";
  if (now - spot.publishTime > src.maxAgeS) return "SpotStale";
  if (BigInt(spot.expo) !== market.expo) return "WrongFeed";
  if (spot.price <= 0n) return "PriceNotPositive";
  if (spot.conf * 10_000n > spot.price * src.maxConfBp) return "SpotConfWide";
  return null;
}
