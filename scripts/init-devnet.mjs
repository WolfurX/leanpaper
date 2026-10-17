#!/usr/bin/env node
// Idempotent devnet init (SPEC 8 M4): build, deploy once, initialize, hand the admin to the cold key, the dev and
// treasury ATAs, set_keys, create_market, and deployments/devnet.md. Every step prints "did" or "skipped".
// `--keys` prints the six public keys and exits. Nothing secret is ever printed or written.
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const HOME = homedir();
process.env.PATH = `${HOME}/.cargo/bin:${HOME}/.local/share/solana/install/active_release/bin:${process.env.PATH}`;

const root = fileURLToPath(new URL("..", import.meta.url));
const require = createRequire(new URL("../worker/package.json", import.meta.url));
const { ComputeBudgetProgram, Keypair, PublicKey, SystemProgram, TransactionInstruction } = require("@solana/web3.js");
const { BN } = require("@anchor-lang/core");
const P = await import("../worker/src/lib/program.ts");

const dir = `${HOME}/.config/leanpaper`;
const load = (name) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(`${dir}/${name}.json`, "utf8"))));
const keys = {
  deployer: load("deployer"),
  fee_payer: load("fee-payer"),
  crank: load("crank"),
  vol_authority: load("vol-authority"),
  admin: load("admin"),
  test_wallet: load("test-wallet"),
};
const { deployer, admin } = keys;

if (process.argv.includes("--keys")) {
  for (const [name, kp] of Object.entries(keys)) console.log(`${name} ${kp.publicKey.toBase58()}`);
  process.exit(0);
}

const heliusKey = readFileSync(`${HOME}/.config/helius/api_key`, "utf8").trim();
const redact = (s) => s.split(heliusKey).join("<helius>");
const conn = P.rpc({ HELIUS_API_KEY: heliusKey });
const program = P.programFor(conn);
const SOLANA = ["-u", "devnet", "--keypair", `${dir}/deployer.json`];

const lines = [];
const note = (kind, step, detail) => {
  const line = `${kind} ${step}: ${detail}`;
  lines.push(line);
  console.log(line);
};
const did = (step, detail) => note("did", step, detail);
const skipped = (step, detail) => note("skipped", step, detail);
const stop = (message) => {
  console.error(redact(message));
  process.exit(1);
};
const run = (cmd, args, cwd = root) => {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
  return { ok: r.status === 0, out: redact(`${r.stdout ?? ""}${r.stderr ?? ""}`) };
};
const has = async (key) => (await conn.getAccountInfo(key)) !== null;

/** The deploy transaction is the oldest signature on the program id. */
async function oldestSignature() {
  let before;
  let last = "unknown";
  for (;;) {
    const page = await conn.getSignaturesForAddress(P.PROGRAM_ID, { before, limit: 1000 });
    if (page.length === 0) return last;
    last = page.at(-1).signature;
    if (page.length < 1000) return last;
    before = last;
  }
}

/** Simulates (a refusal costs nothing), signs, sends and polls one transaction; returns the signature. */
async function send(step, payer, ixs, signers = [payer]) {
  const tx = await P.legacyTx(conn, payer.publicKey, ixs);
  tx.sign(signers);
  const sim = await conn.simulateTransaction(tx, { sigVerify: false, commitment: "processed" });
  if (sim.value.err !== null) stop(`${step} refused in simulation: ${JSON.stringify(sim.value.err)}\n${(sim.value.logs ?? []).slice(-8).join("\n")}`);
  const { sig, status } = await P.sendAndConfirm(conn, tx, signers);
  if (status !== "confirmed") stop(`${step} ${sig} did not confirm: ${JSON.stringify(status)}`);
  return sig;
}

const pk = (k) => k.publicKey;
const pdas = {
  config: P.pda.config(),
  pool: P.pda.pool(),
  vault: P.pda.vault(),
  musdc: P.pda.musdc(),
  lean: P.pda.lean(),
  market: P.pda.market(),
};
const devAta = P.ata(pk(admin), pdas.musdc);
const treasuryAta = P.ata(pk(deployer), pdas.musdc);
const PARAMS = {
  alphaPpm: 40000, betaPpm: 100000, gammaPpm: 10000, kappaPpm: 20000, pMinPpm: 80000, pMaxPpm: 920000,
  wMaxPpm: 150000, fWinPpm: 20000, cLossPpm: 20000, cutoffS: 21600, curveMaxAgeS: 90, rateLimitPpm: 30000,
  settleGraceS: 604800, faucetCooldownS: 86400, lStar: new BN("105000000000"), minStake: new BN("1000000"),
  r0: new BN(100), sP: new BN("120000000000"), hFlat: new BN("2000000000"), faucetAmount: new BN("100000000"),
};
const SEED = new BN("100000000000");
const bufferClose = `solana program close --buffers ${SOLANA.join(" ")}`;

// (1) and (2) build and deploy, only while the program is not on chain
if (await has(P.PROGRAM_ID)) {
  skipped("build", "program already on chain");
  skipped("deploy", `${P.PROGRAM_ID.toBase58()} exists`);
} else {
  const built = run("anchor", ["build", "--arch", "v0"], `${root}/program`);
  if (!built.ok) stop(`anchor build failed\n${built.out.slice(-1500)}`);
  const flags = run("readelf", ["-h", `${root}/program/target/deploy/leanpaper.so`]).out;
  if (!/Flags:\s+0x0\b/.test(flags)) stop("leanpaper.so is not Flags 0x0");
  const soBytes = readFileSync(`${root}/program/target/deploy/leanpaper.so`).length;
  did("build", `anchor build --arch v0, leanpaper.so ${soBytes} bytes, Flags 0x0`);

  // anchor deploy keeps its buffer keypair after a failure and resumes it on the next run; any other buffer is a leak.
  const resuming = existsSync(`${root}/program/target/deploy/leanpaper-upgrade-buffer.json`);
  const buffers = run("solana", ["program", "show", "--buffers", ...SOLANA]).out;
  const listed = buffers.split("\n").some((l) => /^[1-9A-HJ-NP-Za-km-z]{32,44}\s*\|/.test(l.trim()));
  if (listed && !resuming) stop(`a leftover buffer holds about 3.9 SOL; close it first:\n! ${bufferClose}`);
  const need = BigInt(soBytes + 45 + 128) * 5080n + 20_000_000n;
  const have = BigInt(await conn.getBalance(pk(deployer)));
  if (!resuming && have < need) {
    stop(`the deployer holds ${have} lamports and the deploy needs ${need}\n! transfer ${need - have} lamports to ${pk(deployer).toBase58()}`);
  }
  // The IDL upload is on by default in anchor-cli 1.2.0; its metadata account is rent the budget does not have.
  const url = `https://devnet.helius-rpc.com/?api-key=${heliusKey}`;
  const deployed = run("anchor", ["deploy", "--no-idl", "--provider.cluster", url], `${root}/program`);
  const printed = /Signature: (\w+)/.exec(deployed.out)?.[1];
  if (!deployed.ok || !(await has(P.PROGRAM_ID))) {
    // anchor deploy retries three times itself and keeps its buffer keypair, so the same command resumes it.
    stop(`anchor deploy failed. Re-running this script resumes the buffer; to give the SOL back instead:\n! ${bufferClose}\n${deployed.out.slice(-1500)}`);
  }
  did("deploy", `${P.PROGRAM_ID.toBase58()} signature ${printed ?? (await oldestSignature())}`);
}

// (3) initialize
if (await has(pdas.config)) {
  skipped("initialize", `config ${pdas.config.toBase58()} exists`);
} else {
  const ix = await program.methods
    .initialize(PARAMS, SEED)
    .accountsStrict({
      authority: pk(deployer),
      program: P.PROGRAM_ID,
      programData: P.pda.programData(),
      config: pdas.config,
      pool: pdas.pool,
      usdcMint: pdas.musdc,
      vault: pdas.vault,
      tokenMint: pdas.lean,
      tokenProgram: P.TOKEN_PROGRAM,
      token2022Program: P.TOKEN_2022,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
  const sig = await send("initialize", deployer, [ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ix]);
  did("initialize", `seed 100000 mock USDC, signature ${sig}`);
}

const readConfig = async () => P.decodeConfig(program, (await conn.getAccountInfo(pdas.config)).data);

// (4) admin handover: initialize makes the deployer the admin
let config = await readConfig();
if (config.admin.equals(pk(admin))) {
  skipped("admin", `${pk(admin).toBase58()} is the admin`);
} else {
  if (!config.pendingAdmin.equals(pk(admin))) {
    const ix = await program.methods.proposeAdmin(pk(admin)).accountsStrict({ admin: pk(deployer), config: pdas.config }).instruction();
    await send("propose_admin", deployer, [ix]);
  }
  const ix = await program.methods.acceptAdmin().accountsStrict({ pendingAdmin: pk(admin), config: pdas.config }).instruction();
  const sig = await send("accept_admin", admin, [ix]);
  did("admin", `${pk(admin).toBase58()} accepted, signature ${sig}`);
}

// (5) the dev wallet and treasury ATAs, the admin paying; two owners because one owner has one ATA per mint
const ataIx = (owner, account) =>
  new TransactionInstruction({
    programId: P.ATA_PROGRAM,
    keys: [
      { pubkey: pk(admin), isSigner: true, isWritable: true },
      { pubkey: account, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: pdas.musdc, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: P.TOKEN_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
const missing = [];
if (!(await has(devAta))) missing.push(ataIx(pk(admin), devAta));
if (!(await has(treasuryAta))) missing.push(ataIx(pk(deployer), treasuryAta));
if (missing.length === 0) {
  skipped("atas", `dev ${devAta.toBase58()} and treasury ${treasuryAta.toBase58()} exist`);
} else {
  const sig = await send("create ATAs", admin, missing);
  did("atas", `dev ${devAta.toBase58()}, treasury ${treasuryAta.toBase58()}, signature ${sig}`);
}

// (6) set_keys
config = await readConfig();
const keysOk =
  config.guardian.equals(pk(admin)) &&
  config.volAuthority.equals(pk(keys.vol_authority)) &&
  config.devWallet.equals(devAta) &&
  config.treasury.equals(treasuryAta);
if (keysOk) {
  skipped("set_keys", "guardian, vol authority, dev wallet and treasury are set");
} else {
  const ix = await program.methods
    .setKeys(pk(admin), pk(keys.vol_authority))
    .accountsStrict({ admin: pk(admin), config: pdas.config, usdcMint: pdas.musdc, devWallet: devAta, treasury: treasuryAta })
    .instruction();
  const sig = await send("set_keys", admin, [ix]);
  did("set_keys", `guardian ${pk(admin).toBase58()}, vol authority ${pk(keys.vol_authority).toBase58()}, signature ${sig}`);
}

// (7) create_market: BTC on the push source, PushEarliest settlement (seven arguments, as lib.rs and the IDL define)
if (await has(pdas.market)) {
  skipped("create_market", `market ${pdas.market.toBase58()} exists`);
} else {
  const ix = await program.methods
    .createMarket(
      { pushAccount: { maxAgeS: 400, maxConfBp: 50 } },
      { pushEarliest: {} },
      Array.from(Buffer.from(P.BTC_FEED, "hex")),
      1,
      -8,
      100,
      900,
    )
    .accountsStrict({ admin: pk(admin), config: pdas.config, market: pdas.market, systemProgram: SystemProgram.programId })
    .instruction();
  const sig = await send("create_market", admin, [ix]);
  did("create_market", `BTC, push account ${P.pushAccountOf().toBase58()}, signature ${sig}`);
}

// (8) deployments/devnet.md
const kvId = /^id = "(\w+)"/m.exec(readFileSync(`${root}/worker/wrangler.toml`, "utf8"))?.[1] ?? "unset";
const authority = await P.upgradeAuthority(conn);
const market = P.decodeMarket(program, (await conn.getAccountInfo(pdas.market)).data);
const addresses = [
  ["program id", P.PROGRAM_ID],
  ["program data", P.pda.programData()],
  ["upgrade authority", authority],
  ["config", pdas.config],
  ["pool", pdas.pool],
  ["vault", pdas.vault],
  ["mock USDC mint", pdas.musdc],
  ["LEAN mint", pdas.lean],
  ["market (BTC)", pdas.market],
  ["push account", market.pushAccount],
  ["dev wallet ATA (owner admin)", devAta],
  ["treasury ATA (owner deployer)", treasuryAta],
  ...Object.entries(keys).map(([name, kp]) => [name.replace("_", " "), kp.publicKey]),
]
  .map(([name, key]) => `| ${name} | \`${key.toBase58()}\` |`)
  .join("\n");
const sol = async (key) => `${(Number(await conn.getBalance(key)) / 1e9).toFixed(6)} SOL`;
const balances = (await Promise.all(Object.entries(keys).map(async ([name, kp]) => `| ${name.replace("_", " ")} | ${await sol(kp.publicKey)} |`))).join("\n");
const vaultAmount = (await conn.getTokenAccountBalance(pdas.vault)).value.uiAmountString;

const table = (head, rows) => `| ${head[0]} | ${head[1]} |\n|---|---|\n${rows}`;
const block = (tag, body) => `<!-- ${tag} -->\n${body}\n<!-- /${tag} -->`;
const template = `# lean paper: devnet ledger and run log

Public data only: addresses, transaction signatures and balances. No key material is ever written here.

## Addresses

${block("addresses", "")}

## Balances

${block("balances", "")}

## Run log

${block("runlog", "")}
`;
mkdirSync(`${root}/deployments`, { recursive: true });
const file = `${root}/deployments/devnet.md`;
let md = existsSync(file) ? readFileSync(file, "utf8") : template;
const replace = (tag, body) => {
  const re = new RegExp(`<!-- ${tag} -->[\\s\\S]*?<!-- /${tag} -->`);
  md = md.replace(re, () => block(tag, body));
};
replace("addresses", `${table(["name", "address"], addresses)}\n\nKV namespace LOG: \`${kvId}\``);
replace("balances", `${table(["key", "balance"], balances)}\n\nVault: ${vaultAmount} mock USDC`);
const entry = `### Run ${new Date().toISOString()}\n\n${lines.map((l) => `- ${l}`).join("\n")}\n`;
md = md.replace("<!-- /runlog -->", () => `${entry}\n<!-- /runlog -->`);
writeFileSync(file, md);
did("devnet.md", "addresses, balances and run log written");
