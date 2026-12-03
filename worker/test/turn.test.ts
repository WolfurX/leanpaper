import { test } from "node:test";
import assert from "node:assert/strict";
import { inTurn } from "../src/lib/turn.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("callers of one key run one at a time, in the order they came", async () => {
  const seen: string[] = [];
  const job = (name: string, ms: number) => async () => {
    seen.push(`${name} in`);
    await wait(ms);
    seen.push(`${name} out`);
    return name;
  };
  const out = await Promise.all([inTurn("k1", 5_000, job("a", 60)), inTurn("k1", 5_000, job("b", 5))]);
  assert.deepEqual(out, ["a", "b"]);
  assert.deepEqual(seen, ["a in", "a out", "b in", "b out"]);
});

test("callers of different keys do not wait for each other", async () => {
  const seen: string[] = [];
  await Promise.all([
    inTurn("k2", 5_000, async () => {
      await wait(60);
      seen.push("slow");
    }),
    inTurn("k3", 5_000, async () => {
      seen.push("quick");
    }),
  ]);
  assert.deepEqual(seen, ["quick", "slow"]);
});

test("a turn whose holder never answers is taken over once it is older than the bound", { timeout: 5_000 }, async () => {
  void inTurn("k4", 150, () => new Promise<never>(() => {}));
  const t0 = Date.now();
  assert.equal(await inTurn("k4", 150, async () => "mine"), "mine");
  assert.ok(Date.now() - t0 >= 140, "it waited out the bound first");
});

test("a turn is given back when its work throws", async () => {
  await assert.rejects(inTurn("k5", 5_000, async () => Promise.reject(new Error("no"))), /no/);
  assert.equal(await inTurn("k5", 5_000, async () => "next"), "next");
});
