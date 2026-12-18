// What the routes accept from a caller. Before, each input refused here got past the route's checks: to a 500, a garbage
// or ignored value, or a later refusal. The expected statuses come from the request: a body that is not an object is a
// 400, a number outside 0..63 is no strike, an unsigned argument is a decimal under 2^64 and an expiry a decimal under
// 2^63 (it is an i64 in the program's seeds).
import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import type { Env } from "../src/lib/program.ts";
import { u64 } from "../src/lib/input.ts";
import { build } from "../src/routes/build.ts";
import { market } from "../src/routes/market.ts";
import { memoryKv } from "./kv.ts";

const house = Keypair.generate();
const owner = Keypair.generate();
const env = (): Env => ({ LOG: memoryKv().kv, FEE_PAYER_KEY: JSON.stringify(Array.from(house.secretKey)), HELIUS_API_KEY: "test" }) as Env;

// Every RPC call is counted and answered with an account that does not exist: a request that gets this far is not
// refused on its input.
let rpcCalls: string[];
beforeEach(() => {
  rpcCalls = [];
  mock.method(globalThis, "fetch", async (_url: string | URL, init?: RequestInit) => {
    const req = JSON.parse(String(init?.body));
    rpcCalls.push(req.method);
    return Response.json({ jsonrpc: "2.0", id: req.id, result: { context: { slot: 1 }, value: req.method === "getMultipleAccounts" ? [null, null, null, null] : null } });
  });
});
afterEach(() => mock.restoreAll());

test("u64 takes a decimal string or number under 2^64 and nothing else", () => {
  assert.equal(u64(""), null);
  assert.equal(u64("abc"), null);
  assert.equal(u64("-1"), null);
  assert.equal(u64("1.5"), null);
  assert.equal(u64("1".repeat(21)), null);
  assert.equal(u64("18446744073709551616"), null);
  assert.equal(u64("18446744073709551615"), 18446744073709551615n);
  assert.equal(u64(0), 0n);
  assert.equal(u64("007"), 7n);
  assert.equal(u64(undefined), null);
});

const postBuild = (body: string, headers: Record<string, string> = {}) =>
  build.request("/api/build", { method: "POST", body, headers }, env());
const open = (args: object) => JSON.stringify({ kind: "open", owner: owner.publicKey.toBase58(), feePayer: "house", args: { expiry: "1792396800", stake: "10000000", side: "Above", ...args } });

test("a build body that is not JSON, not an object or empty is a 400 with no RPC call", async () => {
  for (const raw of ["not json", "", "[]", "7", "null", '"x"']) {
    const res = await postBuild(raw);
    assert.equal(res.status, 400, `body ${JSON.stringify(raw)}`);
    assert.equal((await res.json<{ refusal: string }>()).refusal, "BadRequest");
  }
  assert.equal((await postBuild("{}")).status, 400);
  assert.deepEqual(rpcCalls, []);
});

test("a build body over 8,192 bytes is a 413, by its declared length and by its text", async () => {
  assert.equal((await postBuild("{}", { "content-length": "9000" })).status, 413);
  assert.equal((await postBuild(JSON.stringify({ pad: "x".repeat(9000) }))).status, 413);
  assert.deepEqual(rpcCalls, []);
});

test("a strike_idx that is not an integer from 0 to 63 is a 400 before any RPC call", async () => {
  for (const strike_idx of ["abc", 64, -1, 1.5, "64", "-1", "1.5", "", null, true, undefined]) {
    const res = await postBuild(open({ strike_idx }));
    assert.equal(res.status, 400, `strike_idx ${JSON.stringify(strike_idx)}`);
    const body = await res.json<{ refusal: string; detail: string }>();
    assert.equal(body.refusal, "BadRequest");
    assert.match(body.detail, /strike_idx/);
  }
  assert.deepEqual(rpcCalls, []);
});

test("a strike_idx of 0 and 63 as a JSON number (the app, send-checks) or a string gets past the check", async () => {
  for (const strike_idx of [0, 12, 63, "0", "12", "63"]) {
    rpcCalls = [];
    const res = await postBuild(open({ strike_idx }));
    // the stub holds no expiry account: the route asks for it and says so
    assert.equal(res.status, 400);
    assert.equal((await res.json<{ detail: string }>()).detail, "no such expiry", `strike_idx ${JSON.stringify(strike_idx)}`);
    assert.deepEqual(rpcCalls, ["getAccountInfo"]);
  }
});

const get = (path: string) => market.request(path, {}, env());
const quote = (over: Record<string, string>) =>
  get(`/api/quote?${new URLSearchParams({ expiry: "1792396800", side: "Above", j: "5", stake: "10000000", tol_ppm: "10000", ...over })}`);

test("/api/quote refuses a tol_ppm that is not a number, a stake over u64 and an expiry over 2^63 with a 400 and no RPC call", async () => {
  for (const over of [{ tol_ppm: "abc" }, { tol_ppm: "-1" }, { stake: "1".repeat(21) }, { stake: "18446744073709551616" }, { expiry: "9".repeat(26) }, { expiry: "9223372036854775808" }]) {
    const res = await quote(over);
    assert.equal(res.status, 400, JSON.stringify(over));
    assert.ok(typeof (await res.json<{ error: string }>()).error === "string");
  }
  assert.deepEqual(rpcCalls, []);
});

test("/api/quote reads the chain for the largest stake and expiry that fit and for a missing tol_ppm", async () => {
  for (const over of [{ stake: "18446744073709551615" }, { expiry: "9223372036854775807" }, { tol_ppm: "0" }]) {
    rpcCalls = [];
    await quote(over);
    assert.ok(rpcCalls.length > 0, JSON.stringify(over));
  }
  rpcCalls = [];
  await get("/api/quote?expiry=1792396800&side=Above&j=5&stake=10000000");
  assert.ok(rpcCalls.length > 0);
});

test("/api/market refuses an expiry that is not a decimal under 2^63 and asks the chain for one that is", async () => {
  for (const expiry of ["9".repeat(26), "abc", "-5", "9223372036854775808"]) {
    const res = await get(`/api/market?expiry=${expiry}`);
    assert.equal(res.status, 400, expiry);
    assert.ok(typeof (await res.json<{ error: string }>()).error === "string");
  }
  assert.deepEqual(rpcCalls, []);
  await get("/api/market?expiry=1792396800");
  assert.ok(rpcCalls.length > 0);
});
