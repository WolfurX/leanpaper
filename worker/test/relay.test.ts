import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Keypair, PublicKey, SystemInstruction, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import type { Connection, TransactionInstruction } from "@solana/web3.js";
import { PYTH_PUSH_ORACLE, pushAccountOf } from "../src/lib/program.ts";
import { PYTH_RECEIVER, VAA_SEED, VAA_START, WORMHOLE_RECEIVER, guardianSetOf, parseUpdate, parseVaa, relayIxs, relayOnce } from "../src/lib/relay.ts";
import type { SourceRpc } from "../src/lib/relay.ts";

// One BTC push of Pyth's pusher on Fogo mainnet (test/fixtures/fogo-push.json, written by scripts/capture-fogo-push.py):
// the two transactions as wire bytes and, under `chain`, what Fogo's push account stored for that push and the pusher's
// own instructions as the RPC's JSON encoding lists them. Expected values come from `chain`, from web3.js's own
// SystemInstruction decoder, from sha256 of the instruction names, or from devnet, never from the relay's parser.
const fx = JSON.parse(readFileSync(new URL("./fixtures/fogo-push.json", import.meta.url), "utf8"));
const updateTx = Buffer.from(fx.update_tx, "base64");
const vaaTx = Buffer.from(fx.vaa_tx, "base64");
const chain = fx.chain as {
  push_account_price: string;
  push_account_publish_time: string;
  update_ix_accounts: string[];
  update_ix_data: string;
  vaa_ix_data: [string, string, string];
  vaa_account_space: number;
  guardian_set: string;
};
/** The encoded VAA account the pusher made on Fogo for this push: the update instruction names it. */
const SOURCE_VAA = new PublicKey(chain.update_ix_accounts[2]!);
const ETH_FEED = "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace";
/** Seed "treasury", id 0 under the receiver; on devnet it held 2,002,014,461 lamports on 2026-12-02. */
const DEVNET_TREASURY_0 = "8hQfT7SVhkCrzUSgBq6u2wYEt1sH3xmofZ5ss3YaydZW";
/** treasury_id u8, shard_id u16, feed_id 32 close the update's data. */
const TREASURY_BYTE = chain.update_ix_data.length / 2 - 35;
const anchorDisc = (name: string) => createHash("sha256").update(`global:${name}`).digest().subarray(0, 8).toString("hex");
const hex = (ix: TransactionInstruction) => Buffer.from(ix.data).toString("hex");
const keysOf = (ix: TransactionInstruction) => ix.keys.map((k) => k.pubkey.toBase58());

const size = (payer: PublicKey, ixs: TransactionInstruction[]) =>
  new VersionedTransaction(
    new TransactionMessage({ payerKey: payer, recentBlockhash: PublicKey.default.toBase58(), instructions: ixs }).compileToLegacyMessage(),
  ).serialize().length;

async function built(leftover: Parameters<typeof relayIxs>[0]["leftover"] = null, rentLamports = 1_199_950) {
  const payer = Keypair.generate().publicKey;
  const vaaAccount = await PublicKey.createWithSeed(payer, VAA_SEED, WORMHOLE_RECEIVER);
  const ixs = relayIxs({ payer, vaaAccount, vaa: parseVaa(vaaTx, SOURCE_VAA)!, update: parseUpdate(updateTx)!, rentLamports, leftover });
  return { payer, vaaAccount, ...ixs };
}

test("the update read from a pusher transaction carries the price and publish time the chain stored for that push", () => {
  const u = parseUpdate(updateTx);
  assert.ok(u !== null);
  assert.equal(String(u.price), chain.push_account_price);
  assert.equal(String(u.publishTime), chain.push_account_publish_time);
  assert.equal(u.sourceVaa.toBase58(), chain.update_ix_accounts[2]);
  assert.equal(Buffer.from(u.data).toString("hex"), chain.update_ix_data);
});

test("the VAA read from the pusher's write transaction fills the account the pusher sized for it and names its guardian set", () => {
  const vaa = parseVaa(vaaTx, SOURCE_VAA);
  assert.ok(vaa !== null);
  assert.equal(vaa.length + VAA_START, chain.vaa_account_space);
  assert.equal(guardianSetOf(vaa).toBase58(), chain.guardian_set);
});

test("a transaction without a BTC shard-0 update gives no update, and one without a write gives no VAA", () => {
  assert.equal(parseUpdate(vaaTx), null);
  assert.equal(parseUpdate(updateTx, ETH_FEED), null);
  assert.equal(parseVaa(updateTx, SOURCE_VAA), null);
});

test("a write into another VAA account is not taken for ours", () => {
  assert.equal(parseVaa(vaaTx, Keypair.generate().publicKey), null);
});

test("the first transaction creates the VAA account at the pusher's size and repeats the pusher's init, write and verify bytes", async () => {
  const { payer, vaaAccount, first } = await built();
  assert.equal(first.length, 4);
  const create = SystemInstruction.decodeCreateWithSeed(first[0]!);
  assert.equal(create.fromPubkey.toBase58(), payer.toBase58());
  assert.equal(create.basePubkey.toBase58(), payer.toBase58());
  assert.equal(create.newAccountPubkey.toBase58(), vaaAccount.toBase58());
  assert.equal(create.seed, VAA_SEED);
  assert.equal(create.space, chain.vaa_account_space);
  assert.equal(create.lamports, 1_199_950);
  assert.equal(create.programId.toBase58(), WORMHOLE_RECEIVER.toBase58());
  assert.deepEqual(first.slice(1).map(hex), chain.vaa_ix_data);
  assert.deepEqual(first.slice(1).map(keysOf), [
    [payer.toBase58(), vaaAccount.toBase58()],
    [payer.toBase58(), vaaAccount.toBase58()],
    [payer.toBase58(), vaaAccount.toBase58(), chain.guardian_set],
  ]);
});

test("the second transaction is the pusher's update with our payer, our VAA account and treasury 0, then the close", async () => {
  const { payer, vaaAccount, second } = await built();
  assert.equal(second.length, 2);
  const upd = second[0]!;
  assert.equal(upd.programId.toBase58(), PYTH_PUSH_ORACLE.toBase58());
  const accounts = [...chain.update_ix_accounts];
  accounts[0] = payer.toBase58();
  accounts[2] = vaaAccount.toBase58();
  accounts[4] = DEVNET_TREASURY_0;
  assert.deepEqual(keysOf(upd), accounts);
  assert.equal(accounts[1], PYTH_RECEIVER.toBase58());
  assert.equal(accounts[5], pushAccountOf().toBase58());
  // the pusher's bytes, except the treasury id, which this capture must not already hold as 0
  const data = Buffer.from(chain.update_ix_data, "hex");
  assert.notEqual(data[TREASURY_BYTE], 0);
  data[TREASURY_BYTE] = 0;
  assert.equal(hex(upd), data.toString("hex"));
  assert.equal(hex(second[1]!), anchorDisc("close_encoded_vaa"));
  assert.deepEqual(keysOf(second[1]!), [payer.toBase58(), vaaAccount.toBase58()]);
});

test("every instruction runs a pinned program, only the payer signs, and only our four accounts are writable", async () => {
  for (const leftover of [null, { kind: "encoded" as const }, { kind: "funded" as const, lamports: 5 }]) {
    const { payer, vaaAccount, first, second } = await built(leftover);
    const writable = new Set([payer.toBase58(), vaaAccount.toBase58(), DEVNET_TREASURY_0, pushAccountOf().toBase58()]);
    for (const ix of [...first, ...second]) {
      assert.ok([SystemProgram.programId.toBase58(), WORMHOLE_RECEIVER.toBase58(), PYTH_PUSH_ORACLE.toBase58()].includes(ix.programId.toBase58()));
      for (const k of ix.keys) {
        if (k.isSigner) assert.equal(k.pubkey.toBase58(), payer.toBase58());
        if (k.isWritable) assert.ok(writable.has(k.pubkey.toBase58()));
      }
    }
    for (const ixs of [first, second]) assert.ok(size(payer, ixs) <= 1232);
  }
});

test("an encoded VAA a dead run left is closed before the create", async () => {
  const { payer, vaaAccount, first } = await built({ kind: "encoded" });
  assert.equal(first.length, 5);
  assert.equal(hex(first[0]!), anchorDisc("close_encoded_vaa"));
  assert.deepEqual(keysOf(first[0]!), [payer.toBase58(), vaaAccount.toBase58()]);
  assert.equal(SystemInstruction.decodeInstructionType(first[1]!), "CreateWithSeed");
});

test("lamports somebody sent to the bare VAA address are moved to the payer before the create", async () => {
  const { payer, vaaAccount, first } = await built({ kind: "funded", lamports: 890_880 });
  assert.equal(first.length, 5);
  const t = SystemInstruction.decodeTransferWithSeed(first[0]!);
  assert.equal(t.fromPubkey.toBase58(), vaaAccount.toBase58());
  assert.equal(t.basePubkey.toBase58(), payer.toBase58());
  assert.equal(t.toPubkey.toBase58(), payer.toBase58());
  assert.equal(t.lamports, 890_880n);
  assert.equal(t.seed, VAA_SEED);
  assert.equal(t.programId.toBase58(), WORMHOLE_RECEIVER.toBase58());
  assert.equal(SystemInstruction.decodeInstructionType(first[1]!), "CreateWithSeed");
});

/** A 134-byte push account holding only what the relay reads: the Full tag and the publish time. */
function pushAccount(publishTime: bigint) {
  const data = Buffer.alloc(134);
  data[40] = 1;
  data.writeBigInt64LE(publishTime, 41 + 32 + 20);
  return { data, owner: PYTH_RECEIVER, lamports: 1, executable: false };
}

const RESERVE = 50_000_000n;
const RENT = 1_199_950;
const PUBLISHED = BigInt(chain.push_account_publish_time);

function fakes(a: { held: bigint; balance: number; simErr?: unknown; source?: SourceRpc }) {
  const log: string[] = [];
  const sourceCalls: string[] = [];
  const conn = {
    getMultipleAccountsInfo: async () => [pushAccount(a.held), null],
    getBalance: async () => a.balance,
    getMinimumBalanceForRentExemption: async () => RENT,
    getLatestBlockhash: async () => ({ blockhash: PublicKey.default.toBase58(), lastValidBlockHeight: 1 }),
    simulateTransaction: async () => {
      log.push("simulate");
      return { value: { err: a.simErr ?? null } };
    },
    sendRawTransaction: async () => {
      log.push("send");
      return `signature ${log.filter((x) => x === "send").length}`;
    },
    getSignatureStatuses: async () => ({ value: [{ err: null, confirmationStatus: "confirmed" }] }),
  } as unknown as Connection;
  // slot 1 holds the update transaction, slot 2 the one that wrote its VAA
  const pusher: SourceRpc = async (method, params) => {
    if (method === "getSignaturesForAddress") {
      return params[0] === pushAccountOf().toBase58() ? [{ signature: "update", slot: 1, err: null }] : [{ signature: "vaa", slot: 2, err: null }];
    }
    if (method === "getBlock") return { transactions: [{ transaction: [params[0] === 1 ? fx.update_tx : fx.vaa_tx, "base64"] }] };
    return { transaction: [params[0] === "update" ? fx.update_tx : fx.vaa_tx, "base64"] };
  };
  const source: SourceRpc = (method, params) => {
    sourceCalls.push(method);
    return (a.source ?? pusher)(method, params);
  };
  return { conn, source, log, sourceCalls };
}

test("a newer source print is simulated and sent as two transactions", async () => {
  const f = fakes({ held: PUBLISHED - 60n, balance: 3_000_000_000 });
  assert.deepEqual(await relayOnce(f.conn, f.source, Keypair.generate(), RESERVE), {
    pushed: true,
    publish_time: chain.push_account_publish_time,
    price: chain.push_account_price,
    signatures: ["signature 1", "signature 2"],
  });
  assert.deepEqual(f.log, ["simulate", "send", "simulate", "send"]);
});

test("a source print no newer than the one the account holds is not pushed", async () => {
  const f = fakes({ held: PUBLISHED, balance: 3_000_000_000 });
  assert.deepEqual(await relayOnce(f.conn, f.source, Keypair.generate(), RESERVE), { pushed: false, why: "not newer" });
  assert.deepEqual(f.log, []);
});

test("nothing is sent unless the payer stays above the settlement reserve with the VAA rent and both fees out", async () => {
  const atTheLine = Number(RESERVE) + RENT + 10_000;
  const f = fakes({ held: PUBLISHED - 60n, balance: atTheLine });
  assert.deepEqual(await relayOnce(f.conn, f.source, Keypair.generate(), RESERVE), { pushed: false, why: "below the settlement reserve" });
  assert.deepEqual(f.log, []);
  const g = fakes({ held: PUBLISHED - 60n, balance: atTheLine + 1 });
  assert.equal((await relayOnce(g.conn, g.source, Keypair.generate(), RESERVE)).pushed, true);
});

test("a transaction whose simulation fails is not sent", async () => {
  const f = fakes({ held: PUBLISHED - 60n, balance: 3_000_000_000, simErr: { InstructionError: [1, "Custom"] } });
  const r = await relayOnce(f.conn, f.source, Keypair.generate(), RESERVE);
  assert.equal(r.pushed, false);
  assert.deepEqual(f.log, ["simulate"]);
});

test("a source that answers with thousands of rows and no update costs a capped number of calls", async () => {
  const flood: SourceRpc = async (method) => {
    if (method === "getSignaturesForAddress") return Array.from({ length: 5000 }, (_, i) => ({ signature: `row ${i}`, slot: i, err: null }));
    if (method === "getBlock") return { transactions: Array.from({ length: 5000 }, () => ({ transaction: [fx.vaa_tx, "base64"] })) };
    return { transaction: [fx.vaa_tx, "base64"] };
  };
  const f = fakes({ held: PUBLISHED - 60n, balance: 3_000_000_000, source: flood });
  assert.deepEqual(await relayOnce(f.conn, f.source, Keypair.generate(), RESERVE), { pushed: false, why: "no update on the source chain" });
  assert.deepEqual(f.sourceCalls, ["getSignaturesForAddress", ...Array(6).fill("getBlock")]);
  assert.deepEqual(f.log, []);
});

test("a source row that errors or does not decode is skipped for the next one", async () => {
  const rough: SourceRpc = async (method, params) => {
    if (method === "getSignaturesForAddress") {
      if (params[0] !== pushAccountOf().toBase58()) return [{ signature: "vaa", slot: 2, err: null }];
      return [
        { signature: "failed on chain", slot: 9, err: { InstructionError: [0, "Custom"] } },
        { signature: "throws", slot: 8, err: null },
        { signature: "garbage", slot: 7, err: null },
        { signature: "update", slot: 1, err: null },
      ];
    }
    assert.notEqual(params[0], "failed on chain");
    assert.notEqual(params[0], 9);
    if (params[0] === "throws" || params[0] === 8) throw new Error(`source rpc ${method}: version`);
    if (params[0] === 7) return { transactions: [{ transaction: ["AAAA", "base64"] }] };
    if (method === "getBlock") return { transactions: [{ transaction: [params[0] === 1 ? fx.update_tx : fx.vaa_tx, "base64"] }] };
    return { transaction: [params[0] === "update" ? fx.update_tx : fx.vaa_tx, "base64"] };
  };
  const f = fakes({ held: PUBLISHED - 60n, balance: 3_000_000_000, source: rough });
  assert.equal((await relayOnce(f.conn, f.source, Keypair.generate(), RESERVE)).pushed, true);
});

test("the update is read from its block, and from the transaction itself when the source does not serve the block", async () => {
  const blocks: SourceRpc = async (method, params) => {
    if (method === "getSignaturesForAddress") {
      return params[0] === pushAccountOf().toBase58() ? [{ signature: "update", slot: 1, err: null }] : [{ signature: "vaa", slot: 2, err: null }];
    }
    if (method === "getBlock") return params[0] === 1 ? null : { transactions: [{ transaction: [fx.vaa_tx, "base64"] }] };
    assert.equal(params[0], "update");
    return { transaction: [fx.update_tx, "base64"] };
  };
  const f = fakes({ held: PUBLISHED - 60n, balance: 3_000_000_000, source: blocks });
  assert.equal((await relayOnce(f.conn, f.source, Keypair.generate(), RESERVE)).pushed, true);
  assert.deepEqual(f.sourceCalls, ["getSignaturesForAddress", "getBlock", "getTransaction", "getSignaturesForAddress", "getBlock"]);
});

// ---- M7 (2026-12-03): the relay does not assume the receiver's update fee stays zero ----
test("a transaction whose simulation shows the payer losing far more than rent and fees is not sent", async () => {
  const f = fakes({ held: PUBLISHED - 60n, balance: 3_000_000_000 });
  (f.conn as unknown as { simulateTransaction: unknown }).simulateTransaction = async () => {
    f.log.push("simulate");
    return { value: { err: null, accounts: [{ lamports: 2_000_000_000, data: ["", "base64"], owner: "11111111111111111111111111111111", executable: false }] } };
  };
  const r = await relayOnce(f.conn, f.source, Keypair.generate(), RESERVE);
  assert.equal(r.pushed, false);
  assert.deepEqual(f.log, ["simulate"]);
});
