// The /api/send allow-list of SPEC 6.3 as pure functions over the serialized transaction. The owner comparison on a
// claim and the Turnstile check on a faucet need the network and stay in routes/send.ts.
import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import { COMPUTE_BUDGET, PROGRAM_ID, kindOf } from "./program.ts";

export const ALLOWED = ["open_position", "claim", "stake", "unstake", "claim_rewards", "close_stake", "faucet"];
/** Index of `position` in claim's account list (claim.rs). */
const CLAIM_POSITION_AT = 7;
/** Slots the house may hold: every rent_payer (0), Claim.position_rent_payer (8), CloseStake.stake_rent_payer (2). */
const HOUSE_AT: Record<string, number[]> = {
  open_position: [0],
  claim: [0, 8],
  stake: [0],
  unstake: [0],
  claim_rewards: [0],
  close_stake: [2],
  faucet: [0],
};

export type Allowed = { kind: string; signer: PublicKey; position: PublicKey | null; cuUnits: number | null };
export type Refused = { refusal: string };

export function checkMessage(bytes: Uint8Array, house: PublicKey, cuLimitMax: number): Allowed | Refused {
  let tx: VersionedTransaction;
  try {
    tx = VersionedTransaction.deserialize(bytes);
  } catch {
    return { refusal: "BadMessage" };
  }
  if (tx.version !== "legacy" && tx.version !== 0) return { refusal: "BadVersion" };
  const m = tx.message;
  if (m.addressTableLookups.length > 0) return { refusal: "LookupTable" };
  const keys = m.staticAccountKeys;
  if (!keys[0].equals(house)) return { refusal: "FeePayerNotHouse" };
  if (m.header.numRequiredSignatures !== 2) return { refusal: "SignerCount" };

  let cuUnits: number | null = null;
  let program: { kind: string | null; accounts: number[] } | null = null;
  for (const ix of m.compiledInstructions) {
    const id = keys[ix.programIdIndex];
    if (id === undefined) return { refusal: "ForeignProgram" };
    if (id.equals(COMPUTE_BUDGET)) {
      // SetComputeUnitLimit (2) is the only admitted kind: 0, 1, 3, 4 and any unknown byte refuse.
      if (ix.data.length !== 5 || ix.data[0] !== 2) return { refusal: "ComputeBudgetKind" };
      if (cuUnits !== null) return { refusal: "TwoCuLimits" };
      cuUnits = Buffer.from(ix.data).readUInt32LE(1);
    } else if (id.equals(PROGRAM_ID)) {
      if (program !== null) return { refusal: "OneInstruction" };
      program = { kind: kindOf(ix.data), accounts: ix.accountKeyIndexes };
    } else {
      return { refusal: "ForeignProgram" };
    }
  }
  if (program === null) return { refusal: "OneInstruction" };
  if (program.kind === null || !ALLOWED.includes(program.kind)) return { refusal: "UnknownInstruction" };
  // The house signs the whole message, so in an owner slot it would sign as the owner.
  const slots = HOUSE_AT[program.kind];
  if (program.accounts.some((k, i) => keys[k]?.equals(house) && !slots.includes(i))) return { refusal: "HouseMisplaced" };
  if (cuUnits !== null && cuUnits > cuLimitMax) return { refusal: "CuLimit" };

  const at = program.accounts[CLAIM_POSITION_AT];
  const position = program.kind === "claim" ? (keys[at] ?? null) : null;
  if (program.kind === "claim" && position === null) return { refusal: "UnknownInstruction" };
  return { kind: program.kind, signer: keys[1], position, cuUnits };
}

/** units <= min(ceil(1.2 x simulated), cap), integers only. */
export function cuLimitOk(units: bigint, simulated: bigint, cap: bigint): boolean {
  const limit = (12n * simulated + 9n) / 10n;
  return units <= (limit < cap ? limit : cap);
}
