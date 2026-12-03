import { test } from "node:test";
import assert from "node:assert/strict";
import { inTurn } from "../src/lib/turn.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// The bound is one the test cannot outwait: a turn that is never given back fails it instead of passing by takeover.
test("two callers of one key run one after the other, and the turn is given back when the first ends", { timeout: 2_000 }, async () => {
  const seen: string[] = [];
  const job = (name: string, ms: number) => async () => {
    seen.push(`${name} in`);
    await wait(ms);
    seen.push(`${name} out`);
    return name;
  };
  const out = await Promise.all([inTurn("k1", 60_000, job("a", 60)), inTurn("k1", 60_000, job("b", 5))]);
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

test("a turn is given back when its work throws", { timeout: 2_000 }, async () => {
  await assert.rejects(inTurn("k5", 60_000, async () => Promise.reject(new Error("no"))), /no/);
  assert.equal(await inTurn("k5", 60_000, async () => "next"), "next");
});

test("a holder that was taken over is told so, and its late end does not give away the newer holder's turn", { timeout: 5_000 }, async () => {
  const seen: string[] = [];
  let stillMineAtEnd: boolean | null = null;
  // a ends at 250 ms. b waits 100 ms for it, takes over and runs to about 500 ms. c comes at 300 ms, after a has
  // ended, with a bound it cannot outwait: it must wait for b.
  const a = inTurn("k6", 100, async (mine) => {
    await wait(250);
    stillMineAtEnd = mine();
    seen.push("a out");
  });
  await wait(20);
  const b = inTurn("k6", 100, async (mine) => {
    seen.push("b in");
    await wait(400);
    seen.push(`b out, mine ${mine()}`);
  });
  await wait(280);
  const c = inTurn("k6", 60_000, async () => {
    seen.push("c in");
  });
  await Promise.all([a, b, c]);
  assert.equal(stillMineAtEnd, false);
  assert.deepEqual(seen, ["b in", "a out", "b out, mine true", "c in"]);
});
