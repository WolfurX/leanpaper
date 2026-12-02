import { test } from "node:test";
import assert from "node:assert/strict";
import { PER_MINUTE, admit, resetGuard } from "../src/lib/guard.ts";

test("a client is admitted up to the per-minute allowance and refused after it", () => {
  resetGuard();
  const t0 = 1_000_000;
  for (let n = 0; n < PER_MINUTE; n++) assert.equal(admit("a", t0 + n), true);
  assert.equal(admit("a", t0 + PER_MINUTE), false);
});

test("the allowance comes back after a minute, and clients are counted apart", () => {
  resetGuard();
  const t0 = 2_000_000;
  for (let n = 0; n <= PER_MINUTE; n++) admit("a", t0);
  assert.equal(admit("a", t0 + 1), false);
  assert.equal(admit("b", t0 + 1), true);
  assert.equal(admit("a", t0 + 60_000), true);
});
