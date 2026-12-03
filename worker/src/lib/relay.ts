// The devnet print relay (SPEC 6.1). Pyth ended its sponsored BTC push on Solana in November 2026 and still pushes the
// same signed update on Fogo mainnet about once a minute; the Worker copies the newest one onto the pinned shard-0
// account, which anyone may write with a signed update. Only signed bytes travel: every program id and account below is
// ours and every loop over the source's answers is capped, so a wrong answer from the source RPC costs at most a failed
// simulation or, when the VAA is good and the update is not, the first transaction's fee.
import { PublicKey, SystemProgram, TransactionInstruction, VersionedTransaction } from "@solana/web3.js";
import type { Connection, Keypair } from "@solana/web3.js";
import { BTC_FEED, PYTH_PUSH_ORACLE, confirm, legacyTx, pushAccountOf } from "./program.ts";
import { parsePriceUpdate } from "./pyth.ts";

export const PYTH_RECEIVER = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
export const WORMHOLE_RECEIVER = new PublicKey("HDwcJBJXjL9FpJ7UBsYBtaDjsBUhuLCUYoz3zr8SWWaQ");
/** Anchor discriminators: sha256("global:<name>")[0..8]. */
const DISC = {
  update: "1c095d965699bc73", // update_price_feed
  init: "d1c1ad195bcab5da", // init_encoded_vaa
  write: "c7d06eb1964c762a", // write_encoded_vaa
  verify: "6738b1e5f0674449", // verify_encoded_vaa_v1
  close: "30ddaec6e7079826", // close_encoded_vaa
};
/** Header of an encoded VAA account before the VAA bytes. */
export const VAA_START = 46;
/** The relay's one VAA account: created with this seed on the payer, so a run that died leaves an address we can close. */
export const VAA_SEED = "lp-vaa";
/**
 * The treasury the update names is ours to pick: the id is outside the signed bytes, and the receiver makes the payer
 * fund a treasury that holds nothing. Treasury 0 is funded on devnet (2.002 SOL on 2026-12-02; the update fee is 0).
 */
export const TREASURY_ID = 0;
/** Bytes after the Merkle proof in `update_price_feed` data: treasury_id u8, shard_id u16, feed_id 32. */
const UPDATE_TAIL = 35;
const TX_MAX = 1232;
/** Two transactions of one signature each. */
const FEES = 10_000n;
/**
 * What a push can hold on the payer while it runs: the rent of the largest VAA account one transaction can write (at
 * the higher of the two rent rates seen, 6,960 lamports a byte) and both fees. The crank's claim pass keeps the key
 * this far above the settlement reserve, so paying for token accounts can never stop the print (M7, 2026-12-03).
 */
export const RELAY_HEADROOM = BigInt((TX_MAX + VAA_START + 128) * 6960) + FEES;
/** A transaction may cost the payer this much more than its rent and fee before the relay refuses to send it. */
const SLACK = 2_000_000n;
const disc = (name: keyof typeof DISC) => Buffer.from(DISC[name], "hex");
const find = (seeds: Uint8Array[], program: PublicKey) => PublicKey.findProgramAddressSync(seeds, program)[0];

export type Update = {
  /** the instruction data as the pusher sent it: message, Merkle proof, treasury id, shard 0, feed id */
  data: Uint8Array;
  price: bigint;
  publishTime: bigint;
  /** the encoded VAA account on the source chain, the handle to the transaction that wrote the VAA */
  sourceVaa: PublicKey;
};

/** The BTC shard-0 `update_price_feed` instruction of a pusher transaction, or null when it carries none. */
export function parseUpdate(wire: Uint8Array, feedHex: string = BTC_FEED): Update | null {
  const m = VersionedTransaction.deserialize(wire).message;
  const keys = m.staticAccountKeys;
  const feedAccount = pushAccountOf(feedHex);
  for (const ix of m.compiledInstructions) {
    const at = (i: number): PublicKey | undefined => keys[ix.accountKeyIndexes[i] ?? -1];
    if (!keys[ix.programIdIndex]?.equals(PYTH_PUSH_ORACLE) || ix.accountKeyIndexes.length !== 7) continue;
    const sourceVaa = at(2);
    if (sourceVaa === undefined || at(5)?.equals(feedAccount) !== true) continue;
    const b = Buffer.from(ix.data.buffer, ix.data.byteOffset, ix.data.byteLength);
    if (b.length < 16 || !b.subarray(0, 8).equals(disc("update"))) continue;
    // borsh: message (u32 length, bytes), proof (u32 count, 20-byte nodes), then the tail
    const proofAt = 12 + b.readUInt32LE(8);
    if (b.length < proofAt + 4) continue;
    const tail = proofAt + 4 + 20 * b.readUInt32LE(proofAt);
    if (b.length !== tail + UPDATE_TAIL) continue;
    // PriceFeedMessage, big-endian: tag 0, feed id, price i64, conf u64, exponent i32, publish_time i64, ...
    const msg = b.subarray(12, proofAt);
    if (msg.length < 85 || msg[0] !== 0 || msg.subarray(1, 33).toString("hex") !== feedHex) continue;
    if (b.readUInt16LE(tail + 1) !== 0 || b.subarray(tail + 3).toString("hex") !== feedHex) continue;
    return { data: ix.data, price: msg.readBigInt64BE(33), publishTime: msg.readBigInt64BE(53), sourceVaa };
  }
  return null;
}

/**
 * The VAA a pusher transaction wrote into `account` with `write_encoded_vaa`, its chunks joined in order; null when it
 * wrote none there. The account is named because a block holds other pushers' writes too.
 */
export function parseVaa(wire: Uint8Array, account: PublicKey): Uint8Array | null {
  const m = VersionedTransaction.deserialize(wire).message;
  const chunks: { index: number; bytes: Buffer }[] = [];
  for (const ix of m.compiledInstructions) {
    if (!m.staticAccountKeys[ix.programIdIndex]?.equals(WORMHOLE_RECEIVER)) continue;
    if (m.staticAccountKeys[ix.accountKeyIndexes[1] ?? -1]?.equals(account) !== true) continue;
    const b = Buffer.from(ix.data.buffer, ix.data.byteOffset, ix.data.byteLength);
    if (b.length < 16 || !b.subarray(0, 8).equals(disc("write"))) continue;
    if (b.length !== 16 + b.readUInt32LE(12)) return null;
    chunks.push({ index: b.readUInt32LE(8), bytes: b.subarray(16) });
  }
  chunks.sort((x, y) => x.index - y.index);
  let end = 0;
  for (const c of chunks) {
    if (c.index !== end) return null;
    end += c.bytes.length;
  }
  // version 1, guardian set index u32, signature count u8, then 66 bytes a signature
  return end > 6 ? Buffer.concat(chunks.map((c) => c.bytes)) : null;
}

/** The guardian set account a VAA names (seed "GuardianSet", index big-endian). */
export function guardianSetOf(vaa: Uint8Array): PublicKey {
  return find([Buffer.from("GuardianSet"), vaa.subarray(1, 5)], WORMHOLE_RECEIVER);
}

/**
 * What already sits at the VAA address: an encoded VAA a dead run left (closed by its write authority, us), or lamports
 * somebody sent to the bare address, which would block the create (moved to the payer with the same seed).
 */
export type Leftover = { kind: "encoded" } | { kind: "funded"; lamports: number } | null;

const closeIx = (payer: PublicKey, vaaAccount: PublicKey) =>
  new TransactionInstruction({
    programId: WORMHOLE_RECEIVER,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: vaaAccount, isSigner: false, isWritable: true },
    ],
    data: disc("close"),
  });

/**
 * The two transactions of one push. First: (clear what sits at the VAA address,) create, init, write, verify. Second:
 * the update on shard 0, then close, so the VAA account's rent comes back in the same run.
 */
export function relayIxs(a: {
  payer: PublicKey;
  vaaAccount: PublicKey;
  vaa: Uint8Array;
  update: Update;
  rentLamports: number;
  leftover: Leftover;
  feedHex?: string;
}): { first: TransactionInstruction[]; second: TransactionInstruction[] } {
  const authority = { pubkey: a.payer, isSigner: true, isWritable: false };
  const draft = { pubkey: a.vaaAccount, isSigner: false, isWritable: true };
  const head = Buffer.alloc(8);
  head.writeUInt32LE(0, 0);
  head.writeUInt32LE(a.vaa.length, 4);
  const clear =
    a.leftover === null
      ? []
      : a.leftover.kind === "encoded"
        ? [closeIx(a.payer, a.vaaAccount)]
        : [
            SystemProgram.transfer({
              fromPubkey: a.vaaAccount,
              basePubkey: a.payer,
              toPubkey: a.payer,
              lamports: a.leftover.lamports,
              seed: VAA_SEED,
              programId: WORMHOLE_RECEIVER,
            }),
          ];
  const first = [
    ...clear,
    SystemProgram.createAccountWithSeed({
      fromPubkey: a.payer,
      newAccountPubkey: a.vaaAccount,
      basePubkey: a.payer,
      seed: VAA_SEED,
      lamports: a.rentLamports,
      space: VAA_START + a.vaa.length,
      programId: WORMHOLE_RECEIVER,
    }),
    new TransactionInstruction({ programId: WORMHOLE_RECEIVER, keys: [authority, draft], data: disc("init") }),
    new TransactionInstruction({ programId: WORMHOLE_RECEIVER, keys: [authority, draft], data: Buffer.concat([disc("write"), head, a.vaa]) }),
    new TransactionInstruction({
      programId: WORMHOLE_RECEIVER,
      keys: [authority, draft, { pubkey: guardianSetOf(a.vaa), isSigner: false, isWritable: false }],
      data: disc("verify"),
    }),
  ];
  const data = Buffer.from(a.update.data);
  data[data.length - UPDATE_TAIL] = TREASURY_ID;
  const second = [
    new TransactionInstruction({
      programId: PYTH_PUSH_ORACLE,
      keys: [
        { pubkey: a.payer, isSigner: true, isWritable: true },
        { pubkey: PYTH_RECEIVER, isSigner: false, isWritable: false },
        { pubkey: a.vaaAccount, isSigner: false, isWritable: false },
        { pubkey: find([Buffer.from("config")], PYTH_RECEIVER), isSigner: false, isWritable: false },
        { pubkey: find([Buffer.from("treasury"), Buffer.from([TREASURY_ID])], PYTH_RECEIVER), isSigner: false, isWritable: true },
        { pubkey: pushAccountOf(a.feedHex), isSigner: false, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data,
    }),
    closeIx(a.payer, a.vaaAccount),
  ];
  return { first, second };
}

export type RelayResult = { pushed: true; publish_time: string; price: string; signatures: [string, string] } | { pushed: false; why: string };

export type SourceRpc = (method: string, params: unknown[]) => Promise<unknown>;

/** JSON-RPC to the source chain over fetch, 8 s a call. */
export function sourceRpc(url: string): SourceRpc {
  return async (method, params) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(8000),
    });
    const body = (await res.json()) as { result?: unknown; error?: unknown };
    if (body.error !== undefined) throw new Error(`source rpc ${method}: ${JSON.stringify(body.error)}`);
    return body.result;
  };
}

type SigRow = { signature: string; slot: number; err: unknown };
type SourceTx = { transaction: [string, string] };

/**
 * The first of at most `maxRows` rows whose transaction parses. Each row is read as its whole block (`getBlock` of the
 * row's slot; Fogo's blocks hold a handful of transactions), because the public source RPC answers null to
 * `getTransaction` for transactions between about 30 and 120 s old while it serves their block every time (28 of 28
 * against 17 of 28, 2026-12-02). When a block is not served the row's own transaction is asked for once. Two calls a
 * row at most, whatever the source returns; a row that errors or does not decode is skipped.
 */
async function firstParsed<T>(source: SourceRpc, rows: unknown, maxRows: number, parse: (wire: Uint8Array) => T | null): Promise<T | null> {
  const list = (Array.isArray(rows) ? (rows as SigRow[]) : []).filter((r) => r.err === null).slice(0, maxRows);
  const seen = new Set<number>();
  const opts = { encoding: "base64", commitment: "confirmed", maxSupportedTransactionVersion: 0 };
  const tryAll = (txs: SourceTx[]): T | null => {
    for (const t of txs) {
      try {
        const parsed = parse(Buffer.from(t.transaction[0], "base64"));
        if (parsed !== null) return parsed;
      } catch {
        // not a transaction we can read: the next one
      }
    }
    return null;
  };
  for (const r of list) {
    if (Number.isInteger(r.slot) && !seen.has(r.slot)) {
      seen.add(r.slot);
      try {
        const block = (await source("getBlock", [r.slot, { ...opts, transactionDetails: "full", rewards: false }])) as { transactions?: SourceTx[] } | null;
        if (block !== null && Array.isArray(block.transactions)) {
          const parsed = tryAll(block.transactions.slice(0, 64));
          if (parsed !== null) return parsed;
          continue;
        }
      } catch {
        // the block was not served: the transaction itself
      }
    }
    try {
      const t = (await source("getTransaction", [r.signature, opts])) as SourceTx | null;
      const parsed = t === null ? null : tryAll([t]);
      if (parsed !== null) return parsed;
    } catch {
      // this row is no use: the next one
    }
  }
  return null;
}

/**
 * One relay run: at most one push, and none unless the source print is newer than the one the account holds. The cost
 * is two fees on the payer (10,000 lamports); the VAA account's rent is returned by the second transaction. Both
 * transactions are sized before either is sent and each is simulated before it is sent. Nothing is written to KV: the
 * cron cadence is the spend bound.
 */
export async function relayOnce(conn: Connection, source: SourceRpc, payer: Keypair, reserveLamports: bigint): Promise<RelayResult> {
  const feedAccount = pushAccountOf();
  const vaaAccount = await PublicKey.createWithSeed(payer.publicKey, VAA_SEED, WORMHOLE_RECEIVER);
  const [feedInfo, vaaInfo] = await conn.getMultipleAccountsInfo([feedAccount, vaaAccount]);
  if (feedInfo === null || feedInfo === undefined) return { pushed: false, why: "push account missing" };
  const held = parsePriceUpdate(feedInfo.data).publishTime;

  // Readers of the feed account share its signature list with the pusher, hence eight rows of which six are read.
  const rows = await source("getSignaturesForAddress", [feedAccount.toBase58(), { limit: 8, commitment: "confirmed" }]);
  const update = await firstParsed(source, rows, 6, (wire) => parseUpdate(wire));
  if (update === null) return { pushed: false, why: "no update on the source chain" };
  if (update.publishTime <= held) return { pushed: false, why: "not newer" };

  // The VAA account's oldest transactions are the ones that created and wrote it.
  const vaaRows = await source("getSignaturesForAddress", [update.sourceVaa.toBase58(), { limit: 25, commitment: "confirmed" }]);
  const sourceVaa = update.sourceVaa;
  const vaa = await firstParsed(source, Array.isArray(vaaRows) ? [...vaaRows].reverse() : [], 3, (wire) => parseVaa(wire, sourceVaa));
  if (vaa === null) return { pushed: false, why: "VAA not found on the source chain" };

  let leftover: Leftover = null;
  if (vaaInfo !== null && vaaInfo !== undefined) {
    if (vaaInfo.owner.equals(WORMHOLE_RECEIVER)) leftover = { kind: "encoded" };
    else if (vaaInfo.owner.equals(SystemProgram.programId) && vaaInfo.data.length === 0) leftover = { kind: "funded", lamports: vaaInfo.lamports };
    else return { pushed: false, why: "VAA address taken" };
  }
  const rentLamports = await conn.getMinimumBalanceForRentExemption(VAA_START + vaa.length);
  // The key stays above the settlement reserve while the VAA account's rent is out.
  const balance = BigInt(await conn.getBalance(payer.publicKey));
  if (balance <= reserveLamports + BigInt(rentLamports) + FEES) {
    return { pushed: false, why: "below the settlement reserve" };
  }

  const { first, second } = relayIxs({ payer: payer.publicKey, vaaAccount, vaa, update, rentLamports, leftover });
  const { blockhash } = await conn.getLatestBlockhash("confirmed");
  const txs = [await legacyTx(conn, payer.publicKey, first, blockhash), await legacyTx(conn, payer.publicKey, second, blockhash)];
  if (txs.some((tx) => tx.serialize().length > TX_MAX)) return { pushed: false, why: "transaction too large" };
  const signatures: string[] = [];
  for (const [i, tx] of txs.entries()) {
    const name = i === 0 ? "first" : "second";
    tx.sign([payer]);
    const sim = await conn.simulateTransaction(tx, {
      sigVerify: false,
      commitment: "confirmed",
      accounts: { addresses: [payer.publicKey.toBase58()], encoding: "base64" },
    });
    if (sim.value.err !== null) return { pushed: false, why: `${name} simulation: ${JSON.stringify(sim.value.err)}` };
    // The receiver's update fee is 0 today. If it, or anything else, starts taking more from the payer than the VAA
    // rent and the fee (plus slack for a crank pass spending on the same key), the push stops instead of paying.
    const after = sim.value.accounts?.[0]?.lamports;
    const most = (i === 0 ? BigInt(rentLamports) : 0n) + FEES + SLACK;
    if (after !== undefined && balance - BigInt(after) > most) {
      return { pushed: false, why: `${name} simulation: the payer would lose ${balance - BigInt(after)} lamports` };
    }
    const signature = await conn.sendRawTransaction(tx.serialize(), { maxRetries: 3, preflightCommitment: "confirmed" });
    const status = await confirm(conn, signature, 4);
    if (status !== "confirmed") return { pushed: false, why: `${name} transaction ${signature}: ${JSON.stringify(status)}` };
    signatures.push(signature);
  }
  return { pushed: true, publish_time: String(update.publishTime), price: String(update.price), signatures: [signatures[0]!, signatures[1]!] };
}
