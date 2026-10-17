import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { ALLOWED, checkMessage, cuLimitOk } from "../src/lib/allowlist.ts";
import { PROGRAM_ID, claim, closeStake, kindOf, openPosition, programFor } from "../src/lib/program.ts";

const program = programFor(new Connection("http://localhost:1"));
const house = Keypair.generate().publicKey;
const owner = Keypair.generate().publicKey;
const blockhash = PublicKey.default.toBase58();
const CAP = 400_000;

const legacy = (ixs: TransactionInstruction[]): Uint8Array =>
  new VersionedTransaction(new Transaction({ feePayer: house, recentBlockhash: blockhash }).add(...ixs).compileMessage()).serialize();

const open = () =>
  openPosition(program, {
    feePayer: house,
    owner,
    expiry: Keypair.generate().publicKey,
    seq: 0n,
    side: 0,
    strikeIdx: 38,
    stake: 10_000_000n,
    minPayout: 0n,
  });

const disc = (name: string) => createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
const raw = (name: string) =>
  new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      // close_stake has no rent_payer: its owner comes first and the house has no slot.
      ...(name === "close_stake" ? [] : [{ pubkey: house, isSigner: true, isWritable: true }]),
      { pubkey: owner, isSigner: true, isWritable: false },
      ...Array.from({ length: 8 }, () => ({ pubkey: Keypair.generate().publicKey, isSigner: false, isWritable: false })),
    ],
    data: disc(name),
  });
const cu = (units: number) => ComputeBudgetProgram.setComputeUnitLimit({ units });
const budget = (data: number[]) =>
  new TransactionInstruction({ programId: ComputeBudgetProgram.programId, keys: [], data: Buffer.from(data) });
/** A SetComputeUnitLimit carrying a throwaway signer in its account list, which ComputeBudget ignores. */
const smuggled = (throwaway: PublicKey) =>
  new TransactionInstruction({
    programId: ComputeBudgetProgram.programId,
    keys: [{ pubkey: throwaway, isSigner: true, isWritable: false }],
    data: cu(100_000).data,
  });

test("a clean SetComputeUnitLimit plus open_position passes with the owner as signer and the written units", async () => {
  const got = checkMessage(legacy([cu(123_456), await open()]), house, CAP);
  assert.deepEqual(got, { kind: "open_position", signer: owner, position: null, cuUnits: 123_456 });
});

test("a v0 message without lookup tables passes", async () => {
  const msg = new TransactionMessage({ payerKey: house, recentBlockhash: blockhash, instructions: [await open()] });
  const got = checkMessage(new VersionedTransaction(msg.compileToV0Message()).serialize(), house, CAP);
  assert.equal("refusal" in got, false);
});

test("each allowed instruction passes under its own name, with the Anchor discriminator as the oracle", () => {
  for (const name of ALLOWED) {
    const got = checkMessage(legacy([raw(name)]), house, CAP);
    assert.equal("kind" in got && got.kind, name);
    assert.equal(kindOf(disc(name)), name);
  }
});

test("a set_params instruction is an UnknownInstruction", () => {
  assert.deepEqual(checkMessage(legacy([raw("set_params")]), house, CAP), { refusal: "UnknownInstruction" });
});

test("a foreign program instruction is a ForeignProgram", async () => {
  const memo = new TransactionInstruction({
    programId: new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"),
    keys: [{ pubkey: owner, isSigner: true, isWritable: false }],
    data: Buffer.from("hi"),
  });
  assert.deepEqual(checkMessage(legacy([memo, await open()]), house, CAP), { refusal: "ForeignProgram" });
});

test("a fee payer other than the house is a FeePayerNotHouse", async () => {
  const ix = await open();
  const tx = new Transaction({ feePayer: owner, recentBlockhash: blockhash }).add(ix);
  const bytes = new VersionedTransaction(tx.compileMessage()).serialize();
  assert.deepEqual(checkMessage(bytes, house, CAP), { refusal: "FeePayerNotHouse" });
});

test("three required signers is a SignerCount", async () => {
  const ix = await open();
  ix.keys.push({ pubkey: Keypair.generate().publicKey, isSigner: true, isWritable: false });
  assert.deepEqual(checkMessage(legacy([ix]), house, CAP), { refusal: "SignerCount" });
});

test("a v0 message with an address lookup table is a LookupTable", async () => {
  const ix = await open();
  const expiry = ix.keys[5].pubkey;
  const table = new AddressLookupTableAccount({
    key: Keypair.generate().publicKey,
    state: { deactivationSlot: 2n ** 64n - 1n, lastExtendedSlot: 0, lastExtendedSlotStartIndex: 0, addresses: [expiry] },
  });
  const msg = new TransactionMessage({ payerKey: house, recentBlockhash: blockhash, instructions: [ix] });
  const v0 = msg.compileToV0Message([table]);
  assert.equal(v0.addressTableLookups.length, 1);
  assert.deepEqual(checkMessage(new VersionedTransaction(v0).serialize(), house, CAP), { refusal: "LookupTable" });
});

test("every compute-budget kind but SetComputeUnitLimit is a ComputeBudgetKind", async () => {
  const kinds = [
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 25_000_000_000n }),
    ComputeBudgetProgram.requestHeapFrame({ bytes: 65_536 }),
    budget([4, 160, 134, 1, 0]),
    ComputeBudgetProgram.requestUnits({ units: 200_000, additionalFee: 0 }),
    budget([7, 0, 0, 0, 0]),
  ];
  assert.deepEqual(kinds.map((k) => k.data[0]), [3, 1, 4, 0, 7]);
  for (const k of kinds) {
    assert.deepEqual(checkMessage(legacy([cu(200_000), k, await open()]), house, CAP), { refusal: "ComputeBudgetKind" });
  }
});

test("two SetComputeUnitLimit is a TwoCuLimits", async () => {
  assert.deepEqual(checkMessage(legacy([cu(100_000), cu(100_000), await open()]), house, CAP), { refusal: "TwoCuLimits" });
});

test("units above CU_LIMIT_MAX is a CuLimit", async () => {
  assert.deepEqual(checkMessage(legacy([cu(CAP + 1), await open()]), house, CAP), { refusal: "CuLimit" });
});

test("two open_position instructions, or none, is a OneInstruction", async () => {
  assert.deepEqual(checkMessage(legacy([await open(), await open()]), house, CAP), { refusal: "OneInstruction" });
  const signed = new TransactionInstruction({
    programId: ComputeBudgetProgram.programId,
    keys: [{ pubkey: owner, isSigner: true, isWritable: false }],
    data: cu(100_000).data,
  });
  assert.deepEqual(checkMessage(legacy([signed]), house, CAP), { refusal: "OneInstruction" });
});

test("a house-paid claim built by program.ts passes with the owner as signer and the Position key", async () => {
  const position = Keypair.generate().publicKey;
  const ix = await claim(program, {
    feePayer: house,
    owner,
    expiry: Keypair.generate().publicKey,
    position,
    positionRentPayer: house,
    lost: false,
    ownerSigns: true,
  });
  const got = checkMessage(legacy([cu(90_000), ix]), house, CAP);
  assert.deepEqual(got, { kind: "claim", signer: owner, position, cuUnits: 90_000 });
});

test("the house in open_position's owner slot, with a throwaway signer as keys[1], is a HouseMisplaced", async () => {
  const throwaway = Keypair.generate().publicKey;
  const ix = await openPosition(program, {
    feePayer: house,
    owner: house,
    expiry: Keypair.generate().publicKey,
    seq: 0n,
    side: 0,
    strikeIdx: 38,
    stake: 10_000_000n,
    minPayout: 0n,
  });
  assert.ok(ix.keys[1].pubkey.equals(house));
  const bytes = legacy([smuggled(throwaway), ix]);
  assert.ok(VersionedTransaction.deserialize(bytes).message.staticAccountKeys[1].equals(throwaway));
  assert.deepEqual(checkMessage(bytes, house, CAP), { refusal: "HouseMisplaced" });
});

test("the house in claim's owner slot (index 9) is a HouseMisplaced", async () => {
  const ix = await claim(program, {
    feePayer: house,
    owner: house,
    expiry: Keypair.generate().publicKey,
    position: Keypair.generate().publicKey,
    positionRentPayer: Keypair.generate().publicKey,
    lost: false,
    ownerSigns: true,
  });
  assert.ok(ix.keys[9].pubkey.equals(house));
  assert.deepEqual(checkMessage(legacy([smuggled(Keypair.generate().publicKey), ix]), house, CAP), { refusal: "HouseMisplaced" });
});

test("a close_stake returning a house-paid Stake's rent to the house (index 2) passes with the owner as signer", async () => {
  const ix = await closeStake(program, { owner, stakeRentPayer: house });
  assert.ok(ix.keys[2].pubkey.equals(house));
  const got = checkMessage(legacy([ix]), house, CAP);
  assert.deepEqual(got, { kind: "close_stake", signer: owner, position: null, cuUnits: null });
});

test("the house in close_stake's owner slot (index 0) is a HouseMisplaced", async () => {
  const ix = await closeStake(program, { owner: house, stakeRentPayer: Keypair.generate().publicKey });
  assert.ok(ix.keys[0].pubkey.equals(house));
  assert.deepEqual(checkMessage(legacy([smuggled(Keypair.generate().publicKey), ix]), house, CAP), { refusal: "HouseMisplaced" });
});

test("cuLimitOk is ceil(1.2 x simulated) capped, integers only", () => {
  assert.equal(cuLimitOk(60_000n, 50_000n, 400_000n), true);
  assert.equal(cuLimitOk(60_001n, 50_000n, 400_000n), false);
  assert.equal(cuLimitOk(400_001n, 1_000_000n, 400_000n), false);
  assert.equal(cuLimitOk(400_000n, 1_000_000n, 400_000n), true);
});
