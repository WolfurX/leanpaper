// The forward log and the claim records on KV binding LOG (SPEC 6.2, 6.6). Values are JSON; bigints travel as strings.
import { STATUS_SETTLED } from "./program.ts";
import type { ClaimedEvent, Expiry } from "./program.ts";

const DAYS_90 = 90 * 86_400;
const DAYS_30 = 30 * 86_400;

export const json = (v: unknown): string => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));

export const reply = (body: unknown, status = 200): Response =>
  new Response(json(body), { status, headers: { "content-type": "application/json" } });

export function putFit(kv: KVNamespace, ts: number, minute: number, record: unknown): Promise<void> {
  return kv.put(`fit:${ts}:${minute}`, json(record), { expirationTtl: DAYS_90 });
}

export function putPost(
  kv: KVNamespace,
  ts: number,
  sig: string,
  record: { curve_ts: number; s_ref: bigint; mid: bigint[]; w: bigint[] },
  metadata: { day: string },
): Promise<void> {
  return kv.put(`post:${ts}:${sig}`, json(record), { expirationTtl: DAYS_90, metadata });
}

export type Print = {
  price?: string;
  conf?: string;
  publish_time?: string;
  recorded_sig?: string;
  settled_sig?: string;
  i_star?: number;
};

export function getPrint(kv: KVNamespace, ts: number): Promise<Print | null> {
  return kv.get<Print>(`print:${ts}`, "json");
}

/** Merges into the print record: it is written about three times an expiry (record, settle, void). */
export async function putPrint(kv: KVNamespace, ts: number, patch: Print): Promise<void> {
  await kv.put(`print:${ts}`, json({ ...(await getPrint(kv, ts)), ...patch }));
}

export function putDay(kv: KVNamespace, d: string, digest: unknown): Promise<void> {
  return kv.put(`day:${d}`, json(digest));
}

export type ClaimRecord = {
  owner: string;
  position: string;
  expiry_ts: string | null;
  seq: string;
  side: string | null;
  strike: string | null;
  stake: string;
  payout: string;
  outcome: string;
  amount: string;
  mint: string;
  sig: string;
  slot: number;
  /** When it opened and the price it opened on, on records written while the Position was still in hand. */
  opened_ts?: string;
  spot_open?: string;
};

/** From the Claimed event; side and strike come from the Position and the Expiry when the caller still has them. */
export function claimRecord(
  e: ClaimedEvent,
  sig: string,
  slot: number,
  info: { expiryTs: bigint; side: bigint; strike: bigint; openedTs: bigint; spotOpen: bigint } | null,
): ClaimRecord {
  return {
    owner: e.owner.toBase58(),
    position: e.position.toBase58(),
    expiry_ts: info === null ? null : String(info.expiryTs),
    seq: String(e.seq),
    side: info === null ? null : String(info.side),
    strike: info === null ? null : String(info.strike),
    stake: String(e.stake),
    payout: String(e.payout),
    outcome: String(e.outcome),
    amount: String(e.amount),
    mint: String(e.mint),
    sig,
    slot,
    ...(info === null ? {} : { opened_ts: String(info.openedTs), spot_open: String(info.spotOpen) }),
  };
}

export async function putClaim(kv: KVNamespace, r: ClaimRecord): Promise<void> {
  const opts = { expirationTtl: DAYS_30 };
  await Promise.all([kv.put(`claim:${r.owner}:${r.seq}`, json(r), opts), kv.put(`claim:${r.position}`, json(r), opts)]);
}

export function getClaim(kv: KVNamespace, position: string): Promise<ClaimRecord | null> {
  return kv.get<ClaimRecord>(`claim:${position}`, "json");
}

export async function listClaims(kv: KVNamespace, owner: string): Promise<ClaimRecord[]> {
  const out: ClaimRecord[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await kv.list({ prefix: `claim:${owner}:`, cursor });
    const rows = await Promise.all(page.keys.map((k) => kv.get<ClaimRecord>(k.name, "json")));
    for (const r of rows) if (r !== null) out.push(r);
    if (page.list_complete) return out;
    cursor = page.cursor;
  }
}

/** Posts landed today on one expiry, counted from the list metadata alone (no reads, no extra writes). */
export async function countPostsToday(kv: KVNamespace, ts: number, d: string): Promise<number> {
  let n = 0;
  let cursor: string | undefined;
  for (;;) {
    const page = await kv.list<{ day: string }>({ prefix: `post:${ts}:`, cursor });
    n += page.keys.filter((k) => k.metadata?.day === d).length;
    if (page.list_complete) return n;
    cursor = page.cursor;
  }
}

/**
 * The daily digest by expiry. Model edge = total_basis - c_loss_ppm x premiums / 1e6, which equals the sum of the
 * band edges up to the per-ticket floors (under n_open micro-USDC); realised edge = premiums - liab[i_star] - carve.
 * Both come from the Expiry alone, so no Position has to survive the claim pass.
 */
export function digestFor(expiries: { ts: bigint; e: Expiry }[]) {
  const rows = expiries
    .filter(({ e }) => e.status === STATUS_SETTLED)
    .map(({ ts, e }) => ({
      ts,
      i_star: e.iStar,
      stakes: e.premiums,
      payouts: e.liab[Number(e.iStar)],
      model_edge: e.totalBasis - (e.cLossPpm * e.premiums) / 1_000_000n,
      realised_edge: e.premiums - e.liab[Number(e.iStar)] - e.carve,
    }));
  return { settlements: rows.length, expiries: rows };
}
