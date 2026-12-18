import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { ComputeBudgetProgram, Connection, Keypair, PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import type { TransactionInstruction } from "@solana/web3.js";
import { PROGRAM_ID, claim, faucet, programFor, stake } from "../src/lib/program.ts";
import type { Env } from "../src/lib/program.ts";
import { day } from "../src/lib/limits.ts";
import { send } from "../src/routes/send.ts";
import { memoryKv } from "./kv.ts";

const program = programFor(new Connection("http://localhost:1"));
const house = Keypair.generate();
const owner = Keypair.generate();
const BALANCE = 6_000_000_000;
const POSITION_RENT = 1_503_680;
const SIG = "5".repeat(64);

type Mock = {
  simErr?: unknown;
  fee?: number | null;
  returned?: unknown;
  siteverify?: boolean;
  position?: { key: PublicKey; data: Buffer | null };
  slowSendMs?: number;
};
let calls: Record<string, number>;
let setup: Mock;

const rpcResult = (method: string, params: any[]): unknown => {
  const context = { slot: 1 };
  switch (method) {
    case "getAccountInfo": {
      const p = setup.position;
      if (p === undefined || p.key.toBase58() !== params[0] || p.data === null) return { context, value: null };
      return {
        context,
        value: { data: [p.data.toString("base64"), "base64"], executable: false, lamports: 1, owner: PROGRAM_ID.toBase58(), rentEpoch: 0 },
      };
    }
    case "simulateTransaction":
      return {
        context,
        value: {
          err: setup.simErr ?? null,
          logs: [],
          unitsConsumed: 50_000,
          accounts: [setup.returned === undefined ? { lamports: BALANCE - POSITION_RENT, data: ["", "base64"], owner: PROGRAM_ID.toBase58(), executable: false, rentEpoch: 0 } : setup.returned],
        },
      };
    case "getFeeForMessage":
      return { context, value: setup.fee === undefined ? 10_000 : setup.fee };
    case "getBalance":
      return { context, value: BALANCE };
    case "sendTransaction":
      return SIG;
    case "getSignatureStatuses":
      return { context, value: [{ slot: 1, confirmations: null, err: null, confirmationStatus: "confirmed" }] };
    case "getTransaction":
      return {
        slot: 7,
        blockTime: 1,
        version: "legacy",
        meta: { err: null, fee: 10_000, preBalances: [0], postBalances: [0], logMessages: claimedLogs() },
        transaction: {
          signatures: [SIG],
          message: { accountKeys: [house.publicKey.toBase58()], header: { numRequiredSignatures: 1, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 0 }, instructions: [], recentBlockhash: SIG },
        },
      };
    default:
      throw new Error(`unmocked ${method}`);
  }
};

// A Claimed event with the Anchor discriminator, the owner and position set and seq 3.
let claimedFor: { owner: PublicKey; position: PublicKey } | null = null;
function claimedLogs(): string[] {
  const b = Buffer.alloc(8 + 96 + 8 + 1 + 8 + 16 + 8 + 8);
  Buffer.from([217, 192, 123, 72, 108, 150, 248, 33]).copy(b);
  claimedFor!.owner.toBuffer().copy(b, 8);
  claimedFor!.position.toBuffer().copy(b, 40);
  let o = 8 + 96;
  b.writeBigUInt64LE(3n, o);
  o += 8;
  b[o++] = 0;
  b.writeBigUInt64LE(35_372_975n, o);
  return [`Program ${PROGRAM_ID.toBase58()} invoke [1]`, `Program data: ${b.toString("base64")}`];
}

beforeEach(() => {
  calls = {};
  setup = {};
  claimedFor = null;
  mock.method(globalThis, "fetch", async (url: string | URL, init?: RequestInit) => {
    if (String(url).startsWith("https://challenges.cloudflare.com")) {
      calls.siteverify = (calls.siteverify ?? 0) + 1;
      return Response.json({ success: setup.siteverify ?? true });
    }
    const req = JSON.parse(String(init?.body));
    calls[req.method] = (calls[req.method] ?? 0) + 1;
    // a send that takes a moment to go out, so a second request reads the counters while the first is in flight
    if (req.method === "sendTransaction" && setup.slowSendMs !== undefined) await new Promise((r) => setTimeout(r, setup.slowSendMs));
    return Response.json({ jsonrpc: "2.0", id: req.id, result: rpcResult(req.method, req.params) });
  });
});
afterEach(() => mock.restoreAll());

function env(kv: KVNamespace): Env {
  return {
    LOG: kv,
    FEE_PAYER_KEY: JSON.stringify(Array.from(house.secretKey)),
    HELIUS_API_KEY: "test",
    TURNSTILE_SECRET: "secret",
    CU_LIMIT_MAX: "400000",
    SEND_WALLET_MAX: "20",
    SEND_WALLET_LAMPORTS: "50000000",
    SEND_IP_MAX: "60",
    SEND_GLOBAL_MAX: "1000",
    SEND_GLOBAL_LAMPORTS: "500000000",
  } as Env;
}

/** A transaction the owner signed and the house has not: what the app posts. */
function signedBy(signer: Keypair, ix: TransactionInstruction, units = 60_000): string {
  const msg = new Transaction({ feePayer: house.publicKey, recentBlockhash: PublicKey.default.toBase58() })
    .add(ComputeBudgetProgram.setComputeUnitLimit({ units }), ix)
    .compileMessage();
  const tx = new VersionedTransaction(msg);
  tx.sign([signer]);
  return Buffer.from(tx.serialize()).toString("base64");
}

const post = (kv: KVNamespace, body: object) =>
  send.request("/api/send", { method: "POST", body: JSON.stringify(body), headers: { "cf-connecting-ip": "203.0.113.9" } }, env(kv));

const faucetTx = () => faucet(program, { feePayer: house.publicKey, owner: owner.publicKey }).then((ix) => signedBy(owner, ix));

async function refused(res: Response, status: number, refusal: string) {
  assert.equal(res.status, status);
  assert.equal((await res.json<{ refusal: string }>()).refusal, refusal);
  assert.equal(calls.sendTransaction ?? 0, 0, "nothing was sent");
}

test("a faucet without a Turnstile token is refused before anything is verified", async () => {
  await refused(await post(memoryKv().kv, { tx: await faucetTx() }), 403, "TurnstileMissing");
  assert.equal(calls.siteverify ?? 0, 0);
});

test("a faucet whose token Turnstile rejects (a consumed token) is refused and nothing is sent", async () => {
  setup.siteverify = false;
  await refused(await post(memoryKv().kv, { tx: await faucetTx(), turnstileToken: "used" }), 403, "TurnstileFailed");
  assert.equal(calls.siteverify, 1);
});

test("a faucet with a fresh token lands after exactly one verification and charges the fee plus the drop", async () => {
  const res = await post(memoryKv().kv, { tx: await faucetTx(), turnstileToken: "fresh" });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { signature: SIG, charge: String(10_000 + POSITION_RENT), confirmed: true });
  assert.equal(calls.siteverify, 1);
  assert.equal(calls.sendTransaction, 1);
  assert.equal(calls.getSignatureStatuses, 1);
});

test("a stake lands without any Turnstile call", async () => {
  const ix = await stake(program, { feePayer: house.publicKey, owner: owner.publicKey, amount: 1n });
  const res = await post(memoryKv().kv, { tx: signedBy(owner, ix) });
  assert.equal(res.status, 200);
  assert.equal(calls.siteverify ?? 0, 0);
});

const claimIx = (position: PublicKey) =>
  claim(program, { feePayer: house.publicKey, owner: owner.publicKey, expiry: Keypair.generate().publicKey, position, positionRentPayer: house.publicKey, lost: false, ownerSigns: true });

function positionBytes(posOwner: PublicKey): Buffer {
  const b = Buffer.alloc(168);
  Buffer.from([170, 188, 143, 228, 122, 64, 247, 208]).copy(b);
  posOwner.toBuffer().copy(b, 8);
  Keypair.generate().publicKey.toBuffer().copy(b, 40);
  return b;
}

test("a claim signed by a key that is not the Position owner is a NotOwner", async () => {
  const position = Keypair.generate().publicKey;
  setup.position = { key: position, data: positionBytes(Keypair.generate().publicKey) };
  await refused(await post(memoryKv().kv, { tx: signedBy(owner, await claimIx(position)) }), 403, "NotOwner");
});

test("a claim on a Position that does not exist is a NotOwner", async () => {
  const position = Keypair.generate().publicKey;
  setup.position = { key: position, data: null };
  await refused(await post(memoryKv().kv, { tx: signedBy(owner, await claimIx(position)) }), 403, "NotOwner");
});

test("a claim by the owner lands and writes the claim record under both keys", async () => {
  const position = Keypair.generate().publicKey;
  setup.position = { key: position, data: positionBytes(owner.publicKey) };
  claimedFor = { owner: owner.publicKey, position };
  const { kv, store } = memoryKv();
  const res = await post(kv, { tx: signedBy(owner, await claimIx(position)) });
  assert.equal(res.status, 200);
  assert.deepEqual([...store.keys()].filter((k) => k.startsWith("claim:")).sort(), [`claim:${owner.publicKey.toBase58()}:3`, `claim:${position.toBase58()}`].sort());
  assert.equal(JSON.parse(store.get(`claim:${position.toBase58()}`)!).amount, "35372975");
});

test("a simulation error is refused", async () => {
  setup.simErr = { InstructionError: [1, { Custom: 6000 }] };
  await refused(await post(memoryKv().kv, { tx: await faucetTx(), turnstileToken: "t" }), 400, "Simulation");
  assert.equal(calls.siteverify, 1, "the token is verified before the simulation, so a replay is told apart from a cooldown");
});

test("a null fee fails closed", async () => {
  setup.fee = null;
  await refused(await post(memoryKv().kv, { tx: await faucetTx(), turnstileToken: "t" }), 400, "FailClosed");
});

test("a null simulated fee payer account fails closed", async () => {
  setup.returned = null;
  await refused(await post(memoryKv().kv, { tx: await faucetTx(), turnstileToken: "t" }), 400, "FailClosed");
});

test("the 21st send of a wallet in a day is a 429 wallet-sends", async () => {
  const { kv } = memoryKv({ [`rl:w:${owner.publicKey.toBase58()}:${day(Date.now())}`]: JSON.stringify({ n: 20, lamports: 0 }) });
  const res = await post(kv, { tx: await faucetTx(), turnstileToken: "t" });
  await refused(res.clone(), 429, "Budget");
  assert.equal((await res.json<{ detail: string }>()).detail, "wallet-sends");
});

test("a message the allow-list refuses never reaches the network", async () => {
  const memo = new (await import("@solana/web3.js")).TransactionInstruction({
    programId: new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"),
    keys: [{ pubkey: owner.publicKey, isSigner: true, isWritable: false }],
    data: Buffer.from("x"),
  });
  await refused(await post(memoryKv().kv, { tx: signedBy(owner, memo) }), 400, "ForeignProgram");
  assert.deepEqual(calls, {});
});

// ---- M7 (2026-12-03): the budget is charged before the send, one admission at a time ----
/** A KV whose put fails for keys with this prefix, as a 429 or an outage would. */
function failingKv(prefix: string, initial: Record<string, string> = {}) {
  const m = memoryKv(initial);
  const put = m.kv.put.bind(m.kv);
  (m.kv as { put: unknown }).put = async (key: string, ...rest: unknown[]) => {
    if (key.startsWith(prefix)) throw new Error("KV PUT failed: 429 Too Many Requests");
    return (put as (...a: unknown[]) => Promise<void>)(key, ...rest);
  };
  return m;
}

test("a send whose budget counter cannot be written is refused with nothing sent", async () => {
  const ix = await stake(program, { feePayer: house.publicKey, owner: owner.publicKey, amount: 1n });
  const res = await post(failingKv("rl:g:").kv, { tx: signedBy(owner, ix) });
  await refused(res, 429, "FailClosed");
});

test("two sends at once that together pass the global budget: one goes out, one is refused", async () => {
  const other = Keypair.generate();
  setup.slowSendMs = 40;
  const charge = 10_000 + POSITION_RENT;
  const { kv } = memoryKv({ [`rl:g:${day(Date.now())}`]: JSON.stringify({ n: 0, lamports: 500_000_000 - charge }) });
  const a = signedBy(owner, await stake(program, { feePayer: house.publicKey, owner: owner.publicKey, amount: 1n }));
  const b = signedBy(other, await stake(program, { feePayer: house.publicKey, owner: other.publicKey, amount: 1n }));
  const [ra, rb] = await Promise.all([post(kv, { tx: a }), post(kv, { tx: b })]);
  assert.deepEqual([ra.status, rb.status].sort(), [200, 429]);
  assert.equal(calls.sendTransaction, 1);
});

test("a claim that landed answers with its signature even when its record cannot be written", async () => {
  const position = Keypair.generate().publicKey;
  setup.position = { key: position, data: positionBytes(owner.publicKey) };
  claimedFor = { owner: owner.publicKey, position };
  const res = await post(failingKv("claim:").kv, { tx: signedBy(owner, await claimIx(position)) });
  assert.equal(res.status, 200);
  assert.equal((await res.json<{ signature: string; confirmed: boolean }>()).signature, SIG);
});

// Input that is no transaction at all: refused before a key is read or an RPC call is made.
const postRaw = (kv: KVNamespace, body: string, headers: Record<string, string> = {}) =>
  send.request("/api/send", { method: "POST", body, headers: { "cf-connecting-ip": "203.0.113.9", ...headers } }, env(kv));

test("a body that is not JSON, not an object, or has no tx string is a 400 BadRequest and nothing is called", async () => {
  for (const raw of ["not json", "{}", '{"tx":123}', '{"tx":null}', "[]", "null", ""]) {
    const res = await postRaw(memoryKv().kv, raw);
    assert.equal(res.status, 400, `body ${JSON.stringify(raw)}`);
    assert.equal((await res.json<{ refusal: string }>()).refusal, "BadRequest");
  }
  assert.deepEqual(calls, {}, "no RPC call and no siteverify");
});

test("a tx of 2,201 characters is a 400 and one of 2,200 is read as a transaction", async () => {
  const long = await postRaw(memoryKv().kv, JSON.stringify({ tx: "A".repeat(2201) }));
  assert.equal(long.status, 400);
  assert.equal((await long.json<{ refusal: string }>()).refusal, "BadRequest");
  assert.deepEqual(calls, {});
  // 2,200 characters that decode to nothing: past the length check, refused by the allow-list as no transaction
  const edge = await postRaw(memoryKv().kv, JSON.stringify({ tx: "!".repeat(2200) }));
  assert.equal((await edge.json<{ refusal: string }>()).refusal, "BadMessage");
});

test("a body declared over 8,192 bytes is a 413, and so is one whose text is", async () => {
  const declared = await postRaw(memoryKv().kv, "{}", { "content-length": "9000" });
  assert.equal(declared.status, 413);
  const long = await postRaw(memoryKv().kv, JSON.stringify({ tx: "A", turnstileToken: "t".repeat(9000) }));
  assert.equal(long.status, 413);
  assert.deepEqual(calls, {});
});

test("a body of 8,192 bytes is read", async () => {
  const pad = "x".repeat(8192 - JSON.stringify({ tx: await faucetTx(), turnstileToken: "" }).length);
  const res = await postRaw(memoryKv().kv, JSON.stringify({ tx: await faucetTx(), turnstileToken: pad }));
  assert.equal(res.status, 200);
});
