// The chain interface: the only module that imports @anchor-lang/core. PDAs, account decoders, one instruction
// builder per instruction the Worker sends, the event decoder and a fetch-only confirmation poll.
import { BN, EventParser, Program } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import type { GetProgramAccountsFilter, Signer, TransactionInstruction } from "@solana/web3.js";
import idl from "../idl/leanpaper.json" with { type: "json" };
import type { Leanpaper } from "../idl/leanpaper.ts";

export type Env = {
  LOG: KVNamespace;
  FEE_PAYER_KEY: string;
  CRANK_KEY: string;
  VOL_AUTHORITY_KEY: string;
  HELIUS_API_KEY: string;
  TURNSTILE_SECRET: string;
  PYTH_API_KEY: string;
  PROGRAM_ID: string;
  CLUSTER: string;
  USDC_MINT: string;
  TOKEN_MINT: string;
  PUSH_ACCOUNT: string;
  APP_ORIGIN: string;
  CRANK_SOL_BUDGET_LAMPORTS: string;
  CRANK_RESERVE_LAMPORTS: string;
  CRANK_CLAIM_PAUSED: string;
  CRANK_RECORD_PAUSED: string;
  LAZY_POST_PAUSED: string;
  RELAY_PAUSED: string;
  RELAY_SOURCE_RPC: string;
  DERIBIT_ORIGIN?: string;
  DERIBIT_ORIGIN_KEY?: string;
  FIT_LOG_EVERY_MIN?: string;
  FEE_PAYER_LOW_LAMPORTS: string;
  CU_LIMIT_MAX: string;
  CLAIM_BATCH: string;
  SEND_WALLET_MAX: string;
  SEND_WALLET_LAMPORTS: string;
  SEND_IP_MAX: string;
  SEND_GLOBAL_MAX: string;
  SEND_GLOBAL_LAMPORTS: string;
};

export const PROGRAM_ID = new PublicKey(idl.address);
export const PYTH_PUSH_ORACLE = new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
export const BTC_FEED = "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
export const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
export const COMPUTE_BUDGET = new PublicKey("ComputeBudget111111111111111111111111111111");
export const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const TOKEN_2022 = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
export const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

/** The PROGRAM_ID var of wrangler.toml must be the address of the IDL copied into src/idl. */
export function assertProgramId(env: Pick<Env, "PROGRAM_ID">): void {
  if (env.PROGRAM_ID !== idl.address) {
    throw new Error(`wrangler.toml PROGRAM_ID ${env.PROGRAM_ID} is not the IDL address ${idl.address}`);
  }
}

const seed = (s: string) => Buffer.from(s);
const i64le = (n: bigint | number) => new BN(n.toString()).toArrayLike(Buffer, "le", 8);
const find = (seeds: Uint8Array[], program = PROGRAM_ID) => PublicKey.findProgramAddressSync(seeds, program)[0];

export const pda = {
  config: () => find([seed("config")]),
  pool: () => find([seed("pool")]),
  vault: () => find([seed("vault")]),
  musdc: () => find([seed("musdc")]),
  lean: () => find([seed("lean")]),
  market: () => find([seed("market"), seed("BTC")]),
  expiry: (market: PublicKey, ts: bigint | number) => find([seed("expiry"), market.toBytes(), i64le(ts)]),
  user: (owner: PublicKey) => find([seed("user"), owner.toBytes()]),
  position: (owner: PublicKey, seq: bigint | number) => find([seed("pos"), owner.toBytes(), i64le(seq)]),
  stake: (owner: PublicKey) => find([seed("stake"), owner.toBytes()]),
  programData: () => find([PROGRAM_ID.toBytes()], LOADER),
};

export function ata(owner: PublicKey, mint: PublicKey, tokenProgram: PublicKey = TOKEN_PROGRAM): PublicKey {
  return find([owner.toBytes(), tokenProgram.toBytes(), mint.toBytes()], ATA_PROGRAM);
}

export function rpc(env: Env): Connection {
  return new Connection(`https://devnet.helius-rpc.com/?api-key=${env.HELIUS_API_KEY}`, {
    commitment: "confirmed",
    fetch: (u, i) => globalThis.fetch(u, i),
  });
}

export function keypair(json: string): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(json)));
}

export function programFor(connection: Connection): Program<Leanpaper> {
  return new Program<Leanpaper>(idl as Leanpaper, { connection });
}

// ---- decoders: every integer becomes a bigint, so the pricing code never mixes number and bigint ----
const RAW = new Set(["coreFeedId", "symbol"]);

function big(v: unknown, key = ""): any {
  if (BN.isBN(v)) return BigInt((v as BN).toString());
  if (typeof v === "number") return BigInt(v);
  if (Array.isArray(v)) return RAW.has(key) ? v : v.map((x) => big(x));
  if (v !== null && typeof v === "object" && !(v instanceof PublicKey)) {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, big(x, k)]));
  }
  return v;
}

export type Params = {
  alphaPpm: bigint; betaPpm: bigint; gammaPpm: bigint; kappaPpm: bigint; pMinPpm: bigint; pMaxPpm: bigint;
  wMaxPpm: bigint; fWinPpm: bigint; cLossPpm: bigint; cutoffS: bigint; curveMaxAgeS: bigint; rateLimitPpm: bigint;
  settleGraceS: bigint; faucetCooldownS: bigint; lStar: bigint; minStake: bigint; r0: bigint; sP: bigint;
  hFlat: bigint; faucetAmount: bigint;
};
export type Config = {
  admin: PublicKey; pendingAdmin: PublicKey; guardian: PublicKey; volAuthority: PublicKey; devWallet: PublicKey;
  usdcMint: PublicKey; vault: PublicKey; tokenMint: PublicKey; treasury: PublicKey; params: Params;
  pausedOpen: boolean; bump: bigint;
};
export type Pool = {
  e: bigint; r: bigint; eRef: bigint; premiumsOpen: bigint; unclaimed: bigint; stakerPool: bigint;
  stakerCarry: bigint; devAccrued: bigint; h: bigint; totalMinted: bigint; stakedTotal: bigint;
  accRewardPerToken: bigint; nOpenExpiries: bigint; nLiveExpiries: bigint; bump: bigint;
};
export type Market = {
  symbol: number[]; coreFeedId: number[]; pushAccount: PublicKey; lazerFeedId: bigint;
  spotSource: { pushAccount?: { maxAgeS: bigint; maxConfBp: bigint }; lazer?: { windowS: bigint } };
  settleMode: { hermesUnique?: object; pushEarliest?: object };
  settleMaxConfBp: bigint; settleWindowS: bigint; expo: bigint; bump: bigint;
};
export type Expiry = {
  liab: bigint[]; winBasis: bigint[]; winStake: bigint[]; bucketAbove: bigint[]; bucketBelow: bigint[];
  mid: bigint[]; w: bigint[]; ts: bigint; base: bigint; step: bigint; sRef: bigint; curveTs: bigint;
  premiums: bigint; exposure: bigint; totalBasis: bigint; settlePrice: bigint; settlePublishTime: bigint;
  settleConf: bigint; rateE: bigint; feeWin: bigint; carve: bigint; recordPrice: bigint;
  recordPublishTime: bigint; recordConf: bigint; owed: bigint; nOpen: bigint; fWinPpm: bigint; cLossPpm: bigint;
  settleGraceS: bigint; reserved: bigint; status: bigint; oddsPaused: bigint; iStar: bigint; bump: bigint;
  market: PublicKey;
};
export type Position = {
  owner: PublicKey; expiry: PublicKey; rentPayer: PublicKey; stake: bigint; payout: bigint; qPpm: bigint;
  pSidePpm: bigint; wPpm: bigint; basis: bigint; spotOpen: bigint; openedTs: bigint; seq: bigint; side: bigint;
  strikeIdx: bigint; status: bigint; bump: bigint;
};
export type User = { owner: PublicKey; nextSeq: bigint; faucetAt: bigint; bump: bigint };
export type Stake = {
  owner: PublicKey; amount: bigint; accSnapshot: bigint; pending: bigint; rentPayer: PublicKey; bump: bigint;
};

const decoder = <T>(name: string) => (program: Program<Leanpaper>, data: Buffer | Uint8Array): T =>
  big(program.coder.accounts.decode(name, Buffer.from(data)));

export const decodeConfig = decoder<Config>("config");
export const decodePool = decoder<Pool>("pool");
export const decodeMarket = decoder<Market>("market");
export const decodeExpiry = decoder<Expiry>("expiry");
export const decodePosition = decoder<Position>("position");
export const decodeUser = decoder<User>("user");
export const decodeStake = decoder<Stake>("stake");

export const STATUS_OPEN = 0n;
export const STATUS_SETTLED = 1n;
export const STATUS_VOIDED = 2n;
export const OUTCOME_WON = 0;
export const OUTCOME_LOST = 1;
export const OUTCOME_VOID = 2;

// ---- instruction builders; every account is explicit, every optional account is null unless named ----
type Pk = PublicKey;

export function openPosition(
  program: Program<Leanpaper>,
  a: { feePayer: Pk; owner: Pk; expiry: Pk; seq: bigint; side: number; strikeIdx: number; stake: bigint; minPayout: bigint },
): Promise<TransactionInstruction> {
  const config = pda.config();
  const market = pda.market();
  const usdc = pda.musdc();
  return program.methods
    .openPosition(a.side, a.strikeIdx, new BN(a.stake.toString()), new BN(a.minPayout.toString()), Buffer.alloc(0))
    .accountsStrict({
      rentPayer: a.feePayer,
      owner: a.owner,
      config,
      pool: pda.pool(),
      market,
      expiry: a.expiry,
      priceUpdate: pushAccountOf(),
      lazerProgram: null,
      lazerStorage: null,
      lazerTreasury: null,
      instructionsSysvar: null,
      user: pda.user(a.owner),
      position: pda.position(a.owner, a.seq),
      usdcMint: usdc,
      ownerUsdc: ata(a.owner, usdc),
      vault: pda.vault(),
      tokenProgram: TOKEN_PROGRAM,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

/** Spot source pin of the BTC market (SPEC 1.3): shard 0 of the push oracle for the BTC feed. */
export function pushAccountOf(feedHex: string = BTC_FEED): Pk {
  return find([new Uint8Array([0, 0]), Buffer.from(feedHex, "hex")], PYTH_PUSH_ORACLE);
}

/**
 * claim.rs declares `owner` as an UncheckedAccount, so Anchor leaves it unsigned; the allow-list of SPEC 6.3 needs the
 * owner's signature on a house-paid claim, so `ownerSigns` sets the flag (the crank's own claims leave it off). A loss
 * mints LEAN, every other outcome pays USDC.
 */
export function claim(
  program: Program<Leanpaper>,
  a: { feePayer: Pk; owner: Pk; expiry: Pk; position: Pk; positionRentPayer: Pk; lost: boolean; ownerSigns: boolean },
): Promise<TransactionInstruction> {
  const usdc = pda.musdc();
  const lean = pda.lean();
  return program.methods
    .claim()
    .accountsStrict({
      rentPayer: a.feePayer,
      config: pda.config(),
      pool: pda.pool(),
      vault: pda.vault(),
      usdcMint: usdc,
      tokenMint: lean,
      expiry: a.expiry,
      position: a.position,
      positionRentPayer: a.positionRentPayer,
      owner: a.owner,
      ownerUsdc: a.lost ? null : ata(a.owner, usdc),
      ownerLean: a.lost ? ata(a.owner, lean, TOKEN_2022) : null,
      tokenProgram: TOKEN_PROGRAM,
      token2022Program: TOKEN_2022,
      associatedTokenProgram: ATA_PROGRAM,
      systemProgram: SystemProgram.programId,
    })
    .instruction()
    .then((ix) => {
      ix.keys[9].isSigner = a.ownerSigns;
      return ix;
    });
}

export function stake(program: Program<Leanpaper>, a: { feePayer: Pk; owner: Pk; amount: bigint }) {
  const lean = pda.lean();
  return program.methods
    .stake(new BN(a.amount.toString()))
    .accountsStrict({
      rentPayer: a.feePayer,
      owner: a.owner,
      config: pda.config(),
      pool: pda.pool(),
      tokenMint: lean,
      stake: pda.stake(a.owner),
      ownerLean: ata(a.owner, lean, TOKEN_2022),
      token2022Program: TOKEN_2022,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export function unstake(program: Program<Leanpaper>, a: { feePayer: Pk; owner: Pk; amount: bigint }) {
  const lean = pda.lean();
  return program.methods
    .unstake(new BN(a.amount.toString()))
    .accountsStrict({
      rentPayer: a.feePayer,
      owner: a.owner,
      config: pda.config(),
      pool: pda.pool(),
      tokenMint: lean,
      stake: pda.stake(a.owner),
      ownerLean: ata(a.owner, lean, TOKEN_2022),
      token2022Program: TOKEN_2022,
      associatedTokenProgram: ATA_PROGRAM,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export function claimRewards(program: Program<Leanpaper>, a: { feePayer: Pk; owner: Pk }) {
  const usdc = pda.musdc();
  return program.methods
    .claimRewards()
    .accountsStrict({
      rentPayer: a.feePayer,
      owner: a.owner,
      config: pda.config(),
      pool: pda.pool(),
      usdcMint: usdc,
      vault: pda.vault(),
      stake: pda.stake(a.owner),
      ownerUsdc: ata(a.owner, usdc),
      tokenProgram: TOKEN_PROGRAM,
      associatedTokenProgram: ATA_PROGRAM,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export function closeStake(program: Program<Leanpaper>, a: { owner: Pk; stakeRentPayer: Pk }) {
  return program.methods
    .closeStake()
    .accountsStrict({ owner: a.owner, stake: pda.stake(a.owner), stakeRentPayer: a.stakeRentPayer })
    .instruction();
}

export function faucet(program: Program<Leanpaper>, a: { feePayer: Pk; owner: Pk }) {
  const usdc = pda.musdc();
  return program.methods
    .faucet()
    .accountsStrict({
      rentPayer: a.feePayer,
      owner: a.owner,
      config: pda.config(),
      pool: pda.pool(),
      usdcMint: usdc,
      user: pda.user(a.owner),
      ownerUsdc: ata(a.owner, usdc),
      tokenProgram: TOKEN_PROGRAM,
      associatedTokenProgram: ATA_PROGRAM,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export function recordSettlePrint(program: Program<Leanpaper>, expiry: Pk) {
  return program.methods
    .recordSettlePrint()
    .accountsStrict({ market: pda.market(), expiry, priceUpdate: pushAccountOf() })
    .instruction();
}

/** price_update is the push account in both modes; PushEarliest ignores it (program README). */
export function settleExpiry(program: Program<Leanpaper>, expiry: Pk) {
  return program.methods
    .settleExpiry()
    .accountsStrict({
      config: pda.config(),
      pool: pda.pool(),
      market: pda.market(),
      expiry,
      priceUpdate: pushAccountOf(),
    })
    .instruction();
}

export function voidExpiry(program: Program<Leanpaper>, expiry: Pk) {
  return program.methods.voidExpiry().accountsStrict({ pool: pda.pool(), market: pda.market(), expiry }).instruction();
}

export function closeExpiry(program: Program<Leanpaper>, a: { expiry: Pk; volAuthority: Pk }) {
  return program.methods
    .closeExpiry()
    .accountsStrict({ config: pda.config(), pool: pda.pool(), volAuthority: a.volAuthority, expiry: a.expiry })
    .instruction();
}

export function createExpiry(
  program: Program<Leanpaper>,
  a: { volAuthority: Pk; ts: bigint; base: bigint; step: bigint },
) {
  return program.methods
    .createExpiry(new BN(a.ts.toString()), new BN(a.base.toString()), new BN(a.step.toString()), Buffer.alloc(0))
    .accountsStrict({
      volAuthority: a.volAuthority,
      config: pda.config(),
      market: pda.market(),
      priceUpdate: pushAccountOf(),
      lazerProgram: null,
      lazerStorage: null,
      lazerTreasury: null,
      instructionsSysvar: null,
      pool: pda.pool(),
      expiry: pda.expiry(pda.market(), a.ts),
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export function postCurve(
  program: Program<Leanpaper>,
  a: { volAuthority: Pk; expiry: Pk; mid: bigint[]; w: bigint[]; sRef: bigint },
) {
  return program.methods
    .postCurve(
      a.mid.map((x) => Number(x)),
      a.w.map((x) => Number(x)),
      new BN(a.sRef.toString()),
    )
    .accountsStrict({
      volAuthority: a.volAuthority,
      config: pda.config(),
      market: pda.market(),
      priceUpdate: pushAccountOf(),
      expiry: a.expiry,
    })
    .instruction();
}

export function sweepDev(program: Program<Leanpaper>, devWallet: Pk) {
  const usdc = pda.musdc();
  return program.methods
    .sweepDev()
    .accountsStrict({
      config: pda.config(),
      pool: pda.pool(),
      usdcMint: usdc,
      vault: pda.vault(),
      devWallet,
      tokenProgram: TOKEN_PROGRAM,
    })
    .instruction();
}

/** Every account of one type, decoded; `extra` narrows it (a memcmp on owner or expiry, offsets after the discriminator). */
export async function listAccounts<T>(
  conn: Connection,
  program: Program<Leanpaper>,
  name: "expiry" | "position" | "stake" | "user",
  decode: (program: Program<Leanpaper>, data: Buffer | Uint8Array) => T,
  extra: GetProgramAccountsFilter[] = [],
): Promise<{ pubkey: PublicKey; account: T }[]> {
  const m = program.coder.accounts.memcmp(name);
  const rows = await conn.getProgramAccounts(PROGRAM_ID, {
    filters: [{ dataSize: program.coder.accounts.size(name) }, { memcmp: { offset: m.offset, bytes: m.bytes } }, ...extra],
  });
  return rows.map((r) => ({ pubkey: r.pubkey, account: decode(program, r.account.data) }));
}

/** One legacy message, unsigned, on a fresh blockhash. */
export async function legacyTx(conn: Connection, payer: PublicKey, ixs: TransactionInstruction[], blockhash?: string) {
  blockhash ??= (await conn.getLatestBlockhash("confirmed")).blockhash;
  const message = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: ixs });
  return new VersionedTransaction(message.compileToLegacyMessage());
}

/** Signs, sends with maxRetries 3 (SPEC 6.3) and polls the status. */
export async function sendAndConfirm(conn: Connection, tx: VersionedTransaction, signers: Signer[]) {
  tx.sign(signers);
  const sig = await conn.sendRawTransaction(tx.serialize(), { maxRetries: 3, preflightCommitment: "processed" });
  return { sig, status: await confirm(conn, sig) };
}

// ---- instruction names ----
/** Discriminator bytes by instruction name, from the IDL the program was built with. */
export const DISC: Record<string, Uint8Array> = Object.fromEntries(
  idl.instructions.map((i) => [i.name, Uint8Array.from(i.discriminator)]),
);

export function kindOf(data: Uint8Array): string | null {
  for (const [name, d] of Object.entries(DISC)) {
    if (d.every((b, i) => data[i] === b)) return name;
  }
  return null;
}

// ---- error names ----
/**
 * The name behind a failed simulation or confirmation: a Custom code of 6000 and up from the IDL, and Custom 1 as
 * InsufficientFunds only when a log line says so (the token program's transfer error; the system program's stays null).
 */
export function errorName(err: unknown, logs: string[] = []): string | null {
  const failed = (err as { InstructionError?: [number, unknown] } | null)?.InstructionError;
  const code = (failed?.[1] as { Custom?: number } | undefined)?.Custom;
  if (typeof code !== "number") return null;
  if (code >= 6000) return idl.errors.find((e) => e.code === code)?.name ?? null;
  if (code === 1 && logs.some((l) => /insufficient funds/i.test(l))) return "InsufficientFunds";
  return null;
}

// ---- events, upgrade authority, confirmation ----
export type ClaimedEvent = {
  owner: PublicKey; position: PublicKey; expiry: PublicKey; seq: bigint; outcome: bigint; amount: bigint;
  mint: bigint; stake: bigint; payout: bigint;
};

export function claimedEvents(program: Program<Leanpaper>, logs: string[]): ClaimedEvent[] {
  const parser = new EventParser(PROGRAM_ID, program.coder);
  const out: ClaimedEvent[] = [];
  for (const ev of parser.parseLogs(logs)) if (ev.name === "claimed") out.push(big(ev.data));
  return out;
}

/** UpgradeableLoaderState::ProgramData: tag u32, slot u64, Option<Pubkey> tag u8, key 32. */
export async function upgradeAuthority(conn: Connection): Promise<PublicKey | null> {
  const info = await conn.getAccountInfo(pda.programData());
  if (info === null || info.data[12] !== 1) return null;
  return new PublicKey(info.data.subarray(13, 45));
}

/**
 * A bounded getSignatureStatuses poll: at once, then every 2 s, 15 polls (30 s, under the blockhash lifetime).
 * Connection.confirmTransaction waits on a websocket subscription and is never used.
 */
export async function confirm(conn: Connection, sig: string, tries = 15): Promise<"confirmed" | { err: unknown } | "unconfirmed"> {
  for (let n = 0; n < tries; n++) {
    if (n > 0) await new Promise((r) => setTimeout(r, 2000));
    const { value } = await conn.getSignatureStatuses([sig]);
    const s = value[0];
    if (s === null || s === undefined) continue;
    if (s.err !== null) return { err: s.err };
    if (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized") return "confirmed";
  }
  return "unconfirmed";
}
