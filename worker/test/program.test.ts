import { test } from "node:test";
import assert from "node:assert/strict";
import { errorName } from "../src/lib/program.ts";

// Codes from the declaration order of program/programs/leanpaper/src/error.rs, Paused = 6000.
test("a custom program error maps to its name in error.rs", () => {
  assert.equal(errorName({ InstructionError: [1, { Custom: 6012 }] }), "PayoutBelowMin");
  assert.equal(errorName({ InstructionError: [1, { Custom: 6016 }] }), "ExpiryCapReached");
});

test("Custom 1 with the token program's insufficient funds log is InsufficientFunds", () => {
  assert.equal(errorName({ InstructionError: [1, { Custom: 1 }] }, ["Program log: Error: insufficient funds"]), "InsufficientFunds");
});

test("Custom 1 without that log has no name", () => {
  assert.equal(errorName({ InstructionError: [1, { Custom: 1 }] }), null);
});

test("a non-custom error and no error have no name", () => {
  assert.equal(errorName({ InstructionError: [1, "InvalidAccountData"] }), null);
  assert.equal(errorName(null), null);
});
