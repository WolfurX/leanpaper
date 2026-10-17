# lean paper

Binary options on Solana against one house pool. "BTC will be above/below $K on [date]", settled on one Pyth print at 08:00 UTC, priced from Deribit's smile plus a vol band, every payout reserved when the position opens. Losers mint LEAN (Token-2022, non-transferable); staked LEAN earns half of all fees in USDC. v1 is devnet with test money; `SPEC.md` is the single source of truth and wins over this file, the memo and the spike reports.

## Stack

Anchor 1.2.0 CLI, `anchor-lang =1.2.1`, `anchor-spl =1.2.1`, `pyth-solana-receiver-sdk 2.0.0`, `bytemuck` with `min_const_generics`, litesvm 0.10.0, Rust 1.89.0 pinned; `anchor build --arch v0` always. Cloudflare on Rizki's personal account (`bin/cf personal`, account id pinned in `worker/wrangler.toml`): one Hono Worker (API plus cron, Workers Paid), KV for the forward log, claim records, send counters and the crank lock (never for sub-minute caches: those live in isolate memory or the Cache API; KV has a 60 s TTL floor, one write per second per key and 1M writes a month on Paid), Pages for the app. App: Vite, React 19, TypeScript, plain CSS, `@solana/web3.js` 1.98.4, wallet-adapter with `wallets={[]}`. Node 26. Python 3.14 (`python3 -I`, `math.erfc`) is the reference for every number a test expects.

## Rules that every module follows

- Integers only. USDC in micro-USDC (u64), probabilities, fees and caps in ppm (u32), prices and strikes in Pyth units (exponent -8), tokens in base units (6 dp), time in unix seconds. Checked arithmetic, u128 where a product can exceed u64, the in-house U256 helpers where a u128 product can exceed u128 (the reward accumulator). TS uses BigInt for every formula in `SPEC.md` and must match the Rust output bit for bit; floats exist only inside the keeper fit (smile, band, lag), before the ppm rounding.
- The chain prices and reserves; the Worker fits and posts; the app shows. `pricing.ts` is a line-for-line port of `src/math/`, tested against the same Python vectors. The app never computes a price the program would not compute.
- Expected values in tests come from `vectors/*.json` (Python), never from the code under test. A fixture never holds the same value in two fields.
- Every number on screen carries its source and the source's own age (the push account's `publish_time`, Deribit's read time), never our fetch age passed off as the price's. "Options market" names only the Deribit-derived chance; the price is ours.
- Keys live in wrangler secrets (`FEE_PAYER_KEY`, `CRANK_KEY`, `VOL_AUTHORITY_KEY`, `HELIUS_API_KEY`, `TURNSTILE_SECRET`, `PYTH_API_KEY`). Nothing secret is a `VITE_` variable. The app calls `/api/*`, never an RPC or an upstream API. The admin key is cold, under `~/.config/leanpaper/`, never in the Worker. Keypairs never enter the repo.
- `/api/send` relays only transactions whose fee payer is the house key, whose every instruction is compute budget or our program, whose discriminator is on the allow-list, and that simulate clean; budgets fail closed. A user may always broadcast a self-paid transaction.
- Payouts, refunds and mints go only to the ATA derived on chain from `Position.owner`; destinations are never free arguments. A promise made at open is held: fee, carve and grace parameters are snapshotted into the Expiry at `create_expiry`, and every per-position fee rounds in the house's favour (`ceil`) while the expiry's aggregate rounds down, so claims never exceed what settlement booked.
- The money path (program plus `/api/send`) gets an independent adversarial review before anything is called done; every money-path fix carries a regression test that is red on the exact defect.
- Settlement never accepts a caller-supplied price, Partial verification, an unpinned feed, or `PushEarliest` on a `--no-default-features` build.
- Copy: plain sentences, terse, buttons start with a verb and name the outcome, one term per thing (`position`, `LEAN`, `house`), no "guaranteed" or "safe", no em or en dashes anywhere (copy, code, comments, commits). Mobile first, light theme, one accent, one radius, no cards, callouts, badges or pills; the ui-craft gates in `SPEC.md` 7.11 are the checklist.
- Commits plain-authored, no Co-Authored-By trailer. Push to main directly; the pre-push hook scans for secrets and `SKIP_SECRET_SCAN` is Rizki's, not mine.
- Rents at 5,080 lamports per byte (`solana rent <bytes> -u devnet --lamports`), never the local validator's 6,960. Every `solana` call carries `-u devnet` and `--keypair`; the default config points elsewhere.

## Layout

- `SPEC.md` the spec; `deployments/devnet.md` the address ledger and run log; `spike/` M0 artifacts, read-only.
- `program/` Anchor workspace: `programs/leanpaper/src/{lib,state,error,constants}.rs`; `src/math/{mod,ntab,curve,caps,supply,fees}.rs` pure functions, no Anchor types, unit-tested on the lib target; `src/instructions/*.rs` one file per instruction group; `tests/{world,fixtures,invariants,adversarial,flow,token,stake}.rs` litesvm, test names are behaviour sentences.
- `vectors/` `gen.py` and the JSON it writes; `spec_numbers.py`, the source of every `[C]` figure in `SPEC.md`; `smile/curves-2026-10-17.json` from the spike.
- `worker/` `wrangler.toml`, `src/index.ts` (routes and the scheduled handler), `src/routes/*.ts`, `src/lib/{pricing,caps,supply,fees,ladder,smile,program,allowlist,limits,log,pyth,deribit}.ts`, `test/*.test.ts` (`node --test`).
- `app/` Vite SPA: `src/routes/{bet,positions,position,stake,how}.tsx`, `src/components/{sentence,sheets,chart,wallet}.tsx`, `src/lib/{api,format}.ts`, `fixtures/worst.json`.
- `scripts/` `init-devnet.mjs` (idempotent), `verify-smile.mjs`, `open-position.mjs`, `check-invariants.mjs`, `forward-log.mjs`, `shot.sh`; each hits devnet or live APIs and prints values a human can check against the source.

## Verification

`anchor build --arch v0` (check `readelf -h target/deploy/leanpaper.so` Flags `0x0`) then `cargo test` in `program/` must pass, including the CU budget asserts and the `Expiry` size assertion. `npm run typecheck` and `npm test` (`node --test`) in `worker/`; `npm run typecheck` and `npm run build` in `app/`. `python3 -I vectors/gen.py` regenerates the vectors; a diff means the reference moved, which is a decision, not a fix. Screenshots through `bin/brave-shot` at 390 and 1280 and measurements through `bin/brave-eval`, viewed before delivery. Nothing is broadcast by tests; `scripts/open-position.mjs` is the only script that sends, on devnet, with a key under `~/.config/leanpaper/`.
