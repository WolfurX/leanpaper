import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { BN } from "@anchor-lang/core";
import idl from "../src/idl/leanpaper.json" with { type: "json" };
import { PROGRAM_ID, TOKEN_PROGRAM, pda, programFor, pushAccountOf } from "../src/lib/program.ts";
import type { Env } from "../src/lib/program.ts";
import { positions } from "../src/routes/positions.ts";
import { memoryKv } from "./kv.ts";

// GET /api/positions/:owner and /api/position/:id against a stub of the RPC node. Core accounts are zero-filled
// accounts with the right discriminator (they decode), with the two figures the owner page shows set apart.
const program = programFor(new Connection("http://localhost:1"));
const FAUCET_AMOUNT = 25_000_000n;
const FAUCET_COOLDOWN = 86_400n;
const FAUCET_AT = 1_796_000_000n;

const discriminator = (name: string): Buffer => Buffer.from((idl as any).accounts.find((a: any) => a.name.toLowerCase() === name).discriminator);
const blank = (name: string): Buffer => Buffer.concat([discriminator(name), Buffer.alloc(program.coder.accounts.size(name) - 8)]);
async function made(name: "config" | "user", patch: (decoded: any) => void): Promise<Buffer> {
  const decoded: any = program.coder.accounts.decode(name, blank(name));
  patch(decoded);
  return (program.coder.accounts as any).encode(name, decoded);
}

type Account = { owner: PublicKey; data: Buffer };
type Setup = {
  accounts: Map<string, Account>;
  sigs: number;
  /** the signature index whose transaction holds the Claimed event, none when null */
  claimedAt: number | null;
  txThrows: boolean;
};
let setup: Setup;
let calls: Record<string, number>;

const SIGS = Array.from({ length: 10 }, (_, n) => `sig${n}`);
const account = (a: Account | undefined) =>
  a === undefined ? null : { data: [a.data.toString("base64"), "base64"], executable: false, lamports: 1, owner: a.owner.toBase58(), rentEpoch: 0 };

// A Claimed event with the Anchor discriminator, for the position the page asked about.
let asked: { owner: PublicKey; position: PublicKey };
function claimedLogs(): string[] {
  const b = Buffer.alloc(8 + 96 + 8 + 1 + 8 + 16 + 8 + 8);
  Buffer.from([217, 192, 123, 72, 108, 150, 248, 33]).copy(b);
  asked.owner.toBuffer().copy(b, 8);
  asked.position.toBuffer().copy(b, 40);
  b.writeBigUInt64LE(2n, 8 + 96);
  return [`Program ${PROGRAM_ID.toBase58()} invoke [1]`, `Program data: ${b.toString("base64")}`];
}

const rpcResult = (method: string, params: any[]): unknown => {
  const context = { slot: 1 };
  switch (method) {
    case "getAccountInfo":
      return { context, value: account(setup.accounts.get(params[0])) };
    case "getMultipleAccounts":
      return { context, value: (params[0] as string[]).map((k) => account(setup.accounts.get(k))) };
    case "getProgramAccounts":
      return [];
    case "getSignaturesForAddress":
      // the node answers with ten whatever the limit asked for, so only the Worker's own cap shows in the counts
      return SIGS.slice(0, setup.sigs).map((signature, n) => ({ signature, slot: 100 - n, err: null, memo: null, blockTime: null }));
    case "getTransaction": {
      const n = SIGS.indexOf(params[0]);
      return {
        slot: 7,
        blockTime: 1,
        version: "legacy",
        meta: { err: null, fee: 10_000, preBalances: [0], postBalances: [0], logMessages: setup.claimedAt === n ? claimedLogs() : [] },
        transaction: {
          signatures: [params[0]],
          message: { accountKeys: [asked.owner.toBase58()], header: { numRequiredSignatures: 1, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 0 }, instructions: [], recentBlockhash: "5".repeat(64) },
        },
      };
    }
    default:
      throw new Error(`unmocked ${method}`);
  }
};

beforeEach(async () => {
  calls = {};
  asked = { owner: Keypair.generate().publicKey, position: Keypair.generate().publicKey };
  setup = { accounts: new Map(), sigs: 10, claimedAt: null, txThrows: false };
  // the four accounts loadCore reads
  const config = await made("config", (c) => {
    c.params.faucetAmount = new BN(FAUCET_AMOUNT.toString());
    c.params.faucetCooldownS = new BN(FAUCET_COOLDOWN.toString());
  });
  const set = (key: PublicKey, name: string, data: Buffer = blank(name)) => setup.accounts.set(key.toBase58(), { owner: PROGRAM_ID, data });
  set(pda.config(), "config", config);
  set(pda.pool(), "pool");
  set(pda.market(), "market");
  setup.accounts.set(pushAccountOf().toBase58(), { owner: PROGRAM_ID, data: Buffer.alloc(134) });
  mock.method(globalThis, "fetch", async (_url: string | URL, init?: RequestInit) => {
    const req = JSON.parse(String(init?.body));
    calls[req.method] = (calls[req.method] ?? 0) + 1;
    if (req.method === "getTransaction" && setup.txThrows) return Response.json({ jsonrpc: "2.0", id: req.id, error: { code: -32005, message: "node is behind" } });
    return Response.json({ jsonrpc: "2.0", id: req.id, result: rpcResult(req.method, req.params) });
  });
});
afterEach(() => mock.restoreAll());

const env = (kv: KVNamespace) => ({ LOG: kv, HELIUS_API_KEY: "test" }) as Env;
const ownerPage = (kv: KVNamespace) => positions.request(`/api/positions/${asked.owner.toBase58()}`, {}, env(kv));
const onePage = (kv: KVNamespace, id = asked.position) => positions.request(`/api/position/${id.toBase58()}`, {}, env(kv));
const foreign = (owner: PublicKey, size = 165): Account => ({ owner, data: Buffer.alloc(size, 7) });
const claimRow = (position: PublicKey, seq: string) => ({
  owner: asked.owner.toBase58(), position: position.toBase58(), expiry_ts: "1796025600", seq, side: "0", strike: "6200000000000", stake: "10000000",
  payout: "33500000", outcome: "0", amount: "33030000", mint: "0", sig: "kvsig", slot: 9, opened_ts: null, spot_open: null,
});

// ---- /api/positions/:owner ----

test("an owner with no User account lists no claim records and answers the same body", async () => {
  const { kv, count } = memoryKv();
  const res = await ownerPage(kv);
  assert.equal(res.status, 200);
  assert.equal(count.lists, 0);
  assert.deepEqual(await res.json(), {
    owner: asked.owner.toBase58(),
    open: [],
    ended: [],
    token: { lean: "0", faucet_amount: FAUCET_AMOUNT.toString(), faucet_next_ts: "0", staked: "0", pending: "0", usdc: "0" },
  });
});

test("an owner with a User account still gets the claim records, and the faucet cooldown from the User", async () => {
  const key = Keypair.generate().publicKey;
  setup.accounts.set(pda.user(asked.owner).toBase58(), {
    owner: PROGRAM_ID,
    data: await made("user", (u) => {
      u.nextSeq = new BN(1);
      u.faucetAt = new BN(FAUCET_AT.toString());
    }),
  });
  const row = claimRow(key, "0");
  const { kv, count } = memoryKv({ [`claim:${asked.owner.toBase58()}:0`]: JSON.stringify(row), [`claim:${key.toBase58()}`]: JSON.stringify(row) });
  const body: any = await (await ownerPage(kv)).json();
  assert.equal(count.lists, 1);
  assert.deepEqual(body.ended, [row]);
  assert.equal(body.token.faucet_next_ts, (FAUCET_AT + FAUCET_COOLDOWN).toString());
  assert.equal(calls.getSignaturesForAddress, undefined);
});

test("a claim read that throws leaves the owner page up with no ended positions, not a 500", async () => {
  // seq 0 to 2 exist, no record: the page walks their signatures, and every transaction read fails
  setup.accounts.set(pda.user(asked.owner).toBase58(), { owner: PROGRAM_ID, data: await made("user", (u) => (u.nextSeq = new BN(3))) });
  setup.txThrows = true;
  const res = await ownerPage(memoryKv().kv);
  assert.equal(res.status, 200);
  assert.deepEqual(((await res.json()) as any).ended, []);
  assert.equal(calls.getSignaturesForAddress, 3);
});

// ---- /api/position/:id ----

test("a transaction read that throws answers 404 for an unknown position, not 500", async () => {
  setup.txThrows = true;
  const res = await onePage(memoryKv().kv);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: "no such position" });
});

test("ten signatures for an unknown key cost at most 3 transaction reads", async () => {
  const res = await onePage(memoryKv().kv);
  assert.equal(res.status, 404);
  assert.equal(calls.getSignaturesForAddress, 1);
  assert.equal(calls.getTransaction, 3);
});

test("the Claimed event in the third newest signature is found and kept, one in the fourth is not read", async () => {
  setup.claimedAt = 2;
  const { kv, store } = memoryKv();
  const found: any = await (await onePage(kv)).json();
  assert.equal(found.ended.position, asked.position.toBase58());
  assert.equal(found.ended.sig, "sig2");
  assert.equal(calls.getTransaction, 3);
  assert.ok(store.has(`claim:${asked.position.toBase58()}`));

  setup.claimedAt = 3;
  calls = {};
  asked.position = Keypair.generate().publicKey;
  assert.equal((await onePage(memoryKv().kv)).status, 404);
  assert.equal(calls.getTransaction, 3);
});

test("an existing account the program does not own answers 404 with no signature walk", async () => {
  setup.accounts.set(asked.position.toBase58(), foreign(TOKEN_PROGRAM));
  const { kv, count } = memoryKv();
  const res = await onePage(kv);
  assert.equal(res.status, 404);
  assert.equal(calls.getSignaturesForAddress, undefined);
  assert.equal(calls.getTransaction, undefined);
  assert.equal(count.gets, 0);
});

test("the system program and an account with no data under another owner answer 404 with no signature walk", async () => {
  const loader = new PublicKey("NativeLoader1111111111111111111111111111111");
  setup.accounts.set(SystemProgram.programId.toBase58(), { owner: loader, data: Buffer.alloc(0) });
  const res = await onePage(memoryKv().kv, SystemProgram.programId);
  assert.equal(res.status, 404);
  assert.equal(calls.getSignaturesForAddress, undefined);
});

test("a System-owned empty account (a closed position that was sent lamports) still walks its signatures", async () => {
  setup.accounts.set(asked.position.toBase58(), { owner: SystemProgram.programId, data: Buffer.alloc(0) });
  setup.claimedAt = 0;
  const res = await onePage(memoryKv().kv);
  assert.equal(res.status, 200);
  assert.equal(((await res.json()) as any).ended.position, asked.position.toBase58());
  assert.equal(calls.getSignaturesForAddress, 1);

  // and one with no event anywhere walks and answers 404
  setup.claimedAt = null;
  calls = {};
  asked.position = Keypair.generate().publicKey;
  setup.accounts.set(asked.position.toBase58(), { owner: SystemProgram.programId, data: Buffer.alloc(0) });
  assert.equal((await onePage(memoryKv().kv)).status, 404);
  assert.equal(calls.getSignaturesForAddress, 1);
});

test("a System-owned empty account with a claim record answers from the record without a walk", async () => {
  setup.accounts.set(asked.position.toBase58(), { owner: SystemProgram.programId, data: Buffer.alloc(0) });
  const row = claimRow(asked.position, "5");
  const { kv } = memoryKv({ [`claim:${asked.position.toBase58()}`]: JSON.stringify(row) });
  const res: any = await (await onePage(kv)).json();
  assert.deepEqual(res.ended, row);
  assert.equal(calls.getSignaturesForAddress, undefined);
});

test("two reads of an unknown id in a row both reach the node (no remembered 404)", async () => {
  const { kv } = memoryKv();
  assert.equal((await onePage(kv)).status, 404);
  assert.equal((await onePage(kv)).status, 404);
  assert.equal(calls.getAccountInfo, 2);
});
