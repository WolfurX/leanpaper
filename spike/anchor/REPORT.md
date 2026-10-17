# Lane ANCHOR TOOLCHAIN: report (2026-10-17, ~05:30-06:10 UTC)

Workspace: `/home/rizki/projects/leanpaper/spike/anchor/` (program `lean_spike`, id `7j7qt71tQBz6ATK2sNHT2dJaTdEfqgaAneVMyZf22fYc`, spike key pubkey `4dtZY3w8dZtymqrRtSc1WbVC8jmiVxDdUutwr5mmzwEs`, key file `/home/rizki/projects/leanpaper/spike/keys/anchor.json`).

## Verdict

**Anchor 1.2.0 + litesvm + pyth-solana-receiver-sdk works, with three conditions:** `anchor build --arch v0` (the default arch is v3, which litesvm 0.10 cannot load and which no live cluster accepts yet), a direct `bytemuck` dependency with `min_const_generics` for zero_copy, and litesvm pinned at the crumbs-proven 0.10.0. Build, litesvm tests (6 pass), local deploy and TS client all verified. **The devnet deploy and devnet CU numbers are NOT done**: the devnet faucet was closed to this box the whole session (details below). Local-validator numbers are the same bytecode and are identical to litesvm to the unit, so I expect devnet to match, but that is INFERRED.

## What was built

- `anchor init lean_spike --no-install --no-git --test-template litesvm` (Anchor 1.2.0 CLI) then moved into the lane dir. Template defaults: `--test-template litesvm`, `--anchor-version v1`, program layout `multiple`. **Yes, Anchor 1.2's stock template uses litesvm** (`litesvm = "0.10.0"`, `solana-message 3.0.1`, `solana-transaction 3.0.2`, `solana-signer 3.0.0`, `solana-keypair 3.0.1`), `[scripts] test = "cargo test"`, `skip_local_validator = true`; the test `include_bytes!`s `target/deploy/lean_spike.so` through `CARGO_TARGET_TMPDIR/../deploy`. Same shape as crumbs.
- `rust-toolchain.toml` 1.89.0 (template default, same as crumbs); the box rustc is 1.99.1 but rustup honours the pin.
- Instructions (`programs/lean_spike/src/instructions/`):
  - `init_expiry(ts, mid[64] u32, w[64] u32, s_ref, base, step, cap)`: creates the zero_copy `Expiry` PDA (seeds `["expiry", ts le]`), 8 + 1072 bytes.
  - `read_core()`: `Account<PriceUpdateV2>`, requires `verification_level.gte(Full)`, requires `price_message.feed_id` == BTC/USD `e62df6c8...5b43`, writes `publish_time`, `prev_publish_time`, `price`, `conf`, `expo` into the `CoreResult` PDA (`init_if_needed`).
  - `sum_liab(OpenArgs)`: memo 1.3 shape. x = K*s_ref/S, two lerps (mid, w) over the u32[64] arrays, listing band 80k..920k, `q = ceil(p_adv*(1e6+m_eff)/1e6)`, payout, sanity band = two `p_above_q32` evaluations (15% and 150% vol) widened by 50,000 ppm must bracket `p_mid`, then Above adds payout on `liab[i+1..=64]` / Below on `liab[0..=i]` (checked u64 adds), then a 65-entry scan (max <= cap, sum bound). `Expiry` = `liab[65] u64`, `mid[64] u32`, `w[64] u32`, cap, s_ref, base, step, n_open.
  - `math.rs` is the lane-math section 7 code verbatim (isqrt, ln_ratio, n_cdf, p_above_q32) plus `lerp_u32`; `ntab.rs` is the 1025-entry Q32 table I generated with python `math.erfc` (lane-math says it lives in `ntab.rs` but the file was not in the artifacts dir).
- Tests (`programs/lean_spike/tests/spike.rs`, `fixture.rs`): 6 tests, all pass under `cargo test`. Expected values come from python, not from the program: the mid curve (flat 37% vol, S 81,470, 6.2 d) and the expected `q`/payout (`q=268,439, payout=37,252,411` for Above 84,000; `q=377,264, payout=26,506,637` for Below 80,000) were computed in python and hard-coded; the asserts check exact `liab[]` cells. `p_above_q32` vs python erfc on 5 vectors: max difference 3.0e-6 (lane-math claims 7.4e-6 worst case). Negative tests: cap breach (error 6005), sanity-band failure (6003), partial verification (6000), wrong feed (6001), wrong account owner (3007 `AccountOwnedByWrongProgram`).
- `read_core` mock: the `PriceUpdateV2` account is built with the SDK structs (`PriceUpdateV2`, `PriceFeedMessage`, `VerificationLevel`), serialised with `AccountSerialize::try_serialize` (writes the Anchor discriminator), owner set to the receiver `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`, installed with `svm.set_account`. Not hard at all. **Beyond the mock, `read_core` also ran against a real account**: the Pyth-sponsored devnet push account `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` (found in lane hermes' POSTED.json), cloned into a local validator with `--clone` (read-only RPC fetch from devnet). It deserialised, passed Full + feed checks, and wrote publish_time 1792216512, prev_publish_time 1792216511, price 8145903304975 (expo -8, $81,459.03), conf 7496712187 ($74.97). The account was 206 s old at read time (publish_time vs wall clock), consistent with the memo's push-staleness number.

## Version pins that worked (Cargo.lock)

| Crate | Requested | Resolved |
|---|---|---|
| anchor-lang | `1.2.0` + feature `init-if-needed` | **1.2.1** (caret picked the newer patch; CLI is 1.2.0, no mismatch problem seen) |
| pyth-solana-receiver-sdk | `2.0.0` | 2.0.0 (needs anchor-lang ^1.0.2; resolves fine with 1.2.1). Uses `pythnet-sdk 3.0.0`, which pulls `solana-program 5.1.0` and `solana-pubkey 4.4.0` next to anchor's `solana-pubkey 3.0.0`: two solana crate generations in one tree, no conflict because the SDK's `PriceFeedMessage` holds no Pubkey |
| bytemuck | `1` features `derive`, `min_const_generics` | 1.25.2 |
| solana-define-syscall | `3` (only for the CU checkpoints) | 3.0.0 |
| litesvm | `0.10.0` | 0.10.0 |
| solana-message / transaction / signer / keypair / account | 3.0.1 / 3.0.2 / 3.0.0 / 3.0.1 / 3 | 3.1.0 / 3.1.0 / 3.0.1 / 3.1.2 / 3.4.0 |
| solana-cli / platform-tools | 3.1.10 | `anchor build` downloaded platform-tools **v1.57** (default `--tools-version`); v1.52 was already cached |
| TS | `@anchor-lang/core@1.2.1`, `@solana/web3.js@1.99.0` | installed under `app/` (works with node 26) |

`anchor-spl` is not needed. The `idl-build` feature must NOT list `pyth-solana-receiver-sdk/idl-build`: that feature does not exist in 2.0.0 and cargo refuses to resolve (the crumbs-style feature block needs this edit). IDL generation still works, `Account<'info, PriceUpdateV2>` appears in the IDL without that feature; the SDK's only feature is `pro-compatible`.

## Build facts

- Cold `anchor build` (deps download + host + SBF + IDL test-profile compile): **12 min 05 s** (first attempt, failed at the end on the bytemuck error, so the real figure for a clean success is a few minutes more of rebuild: 3 min 04 s). Warm rebuild after a source edit: **45-50 s**. `cargo test` after build: 5 s warm, 1 m 47 s when it had to compile the test profile.
- `anchor build` also compiles the test profile (that is where the IDL comes from), so it is slower than `cargo build-sbf` alone.
- **`--arch` IS needed.** `anchor build --help` says `--arch <ARCH> ... [default: v3]` and `--tools-version [default: v1.57]`. The default output has ELF flags `0x3` (SBPFv3); litesvm 0.10.0 `add_program` rejects it with `Instruction(InvalidAccountData)` and every litesvm test panics at setup. `anchor build --arch v0` gives flags `0x0` and everything loads. This is the same reason the crumbs README says `anchor build --arch v0`.
- Is SBPFv3 usable elsewhere? `solana feature status -u devnet` and `-u mainnet-beta` (CLI 3.1.10's feature list, read-only): `BUwGLeF3Lxyfv1J1wY8biFHBB2hrk2QhbNftQf3VV3cC` (SIMD-0178/0179/0189 "Enable deployment and execution of SBPFv3 programs") is **inactive on both**. So the default-arch build cannot be deployed to devnet or mainnet today; `--arch v0` is required for deploy as well as tests. (VERIFIED the feature status; I did not attempt a v3 deploy. A newer feature id I am not aware of would not appear in 3.1.10's list: U.)
- litesvm 0.18.0 (probe crate `probe18/`, standalone): `add_program` returns Ok for both the v0 and the v3 `.so`. So the litesvm upgrade path exists for the v3 default later, but 0.18 sits on the Agave 4.3 crates while anchor-lang 1.2.x uses the solana 3.x types, so the test code needs type-path changes (not attempted; INFERRED). Probe build: 3 m 11 s.
- Program size: **196,288 bytes** (default release profile: lto fat, no opt-level override, includes four `sol_log_compute_units` calls). With `opt-level = "z"`: 190,696 bytes but CU +11% (12.4k -> 13.8k for sum_liab, read_core 14.7k -> 22.0k). Not worth it. Without the logs the .so is a little smaller (not measured).
- Deploy cost on the live clusters: **rent is 5,080 lamports per byte (account bytes + 128), not 6,960.** `solana rent 1000 --lamports` returns 5,730,240 on both `-u devnet` and `-u mainnet-beta` (= 1,128 x 5,080; `solana rent 0` returns 650,240 = 128 x 5,080), while my local test validator (Agave 3.1.10) uses 6,960. The memo's "(len + 128) x 6960 [C]" is stale for live clusters: 27% too high. For this program (196,288 B): programdata `(196,333+128) x 5,080 = 0.99802 SOL` + program account `164 x 5,080 = 0.00083 SOL` = **0.99885 SOL rent** (`solana rent 196333 -u devnet` = 0.99802188 SOL, `solana rent 36 -u devnet` = 0.00083312 SOL), plus about 0.001 SOL in fees (about 200 write transactions at 5,000 lamports). Peak balance needed is about **2.0 SOL** (buffer account + programdata exist together before the buffer is closed and refunded). My local deploy cost 1.36954 SOL (20 -> 18.63046) at the local 6,960 rate, which does not apply to devnet. Not deployed on devnet, so the 0.9989 SOL is computed from the CLI's rent query (VERIFIED rate, INFERRED total).
- Account rents at 5,080: Expiry (1,080 B) 1,208 x 5,080 = 0.00614 SOL; CoreResult (45 B) 173 x 5,080 = 0.00088 SOL; a 134 B PriceUpdateV2 262 x 5,080 = 0.00133 SOL (memo says 0.0018).

## Compute units (litesvm, local validator and simulate all agree exactly)

| Call | CU |
|---|---|
| `sum_liab` Above 84,000 (idx 38, 26 adds) | 12,511 (with 4 checkpoint logs; 12,038 without) |
| `sum_liab` Below 80,000 (idx 30, 31 adds) | 12,308 (11,835 without) |
| `sum_liab` worst case, 64 adds (Above idx 0 / Below idx 63) | 12,401 / 12,437 (11,928 / 11,963 without) |
| `read_core`, first call (`init_if_needed` creates the PDA, real or mocked account) | 14,693 (14,700 in an earlier build) |
| `init_expiry` (creates the 1,080 B zero_copy account) | 9,922 |

Split of `sum_liab` from the checkpoints (each checkpoint costs 100 CU plus the log): entry + account load ~950; two lerps + listing + pricing arithmetic ~1,040; **sanity band (2 x `p_above_q32`) ~8,060, so about 4,000 CU per evaluation**; liab adds + 65-scan + invariants ~1,950; exit ~210. The sanity band is two thirds of the instruction. The liab update is cheap and nearly independent of the number of adds (26 vs 64 adds differ by under 100 CU). A third evaluation (the sigma* peak case) would add about 4k, still about 17k total, far under 200k. Memo's guess "5k-40k CU" holds; the true figure is **12.4k**.

## Devnet: NOT DONE (faucet)

- `solana airdrop 2/1/0.5/0.2/0.1/0.01 -u devnet -k anchor.json`: all `Error: airdrop request failed`. Raw JSON-RPC `requestAirdrop` on `https://api.devnet.solana.com`: `{"code": 429, "message": "You've either reached your airdrop limit today or the airdrop faucet has run dry. Please visit https://faucet.solana.com ..."}` on every attempt (33 attempts across 8.5 minutes in a retry loop, amounts 2/1/0.5 SOL, 11 rounds 45 s apart). Helius devnet `requestAirdrop`: `Internal server error` on every attempt (33 of 33). `devnet-pow` could not help: it needs a fee payer with SOL, and its reward is 0.0000001 SOL per solve against a 0.000005 SOL fee. The other lanes' keypairs (worker, hermes, lazer, push) all hold 0 SOL as well. The key I generated has 0 SOL on devnet; no devnet transaction was sent by this lane.
- What is ready for a one-line retry when SOL is available (needs about 2.1 SOL at peak: buffer + program data):
  1. `export PATH=/home/rizki/.local/share/solana/install/active_release/bin:$PATH`
  2. `cd /home/rizki/projects/leanpaper/spike/anchor && anchor build --arch v0`
  3. `anchor deploy --provider.cluster devnet --provider.wallet /home/rizki/projects/leanpaper/spike/keys/anchor.json --no-idl` (drop `--no-idl` to also upload the IDL as Program Metadata; untested, costs more SOL)
  4. `cd app && node run.mjs init && node run.mjs sum && node run.mjs core` (reads the Helius key from `~/.config/helius/api_key`, redacts it from output; `RPC_URL=` overrides for local).
  The local run of exactly these steps against `solana-test-validator` (Agave 3.1.10, port 18899, push account cloned from devnet) passed: init, two `sum_liab` sends, `liab` cells read back = python values, `read_core` against the real cloned account.

## Errors hit and fixes (in order)

1. `anchor init` template leaves an empty `app/` dir and uses `wallet = "~/.config/solana/id.json"`, `cluster = "localnet"`: edited to the spike key and `devnet`, `[programs.localnet]` -> `[programs.devnet]` (a bare `anchor deploy` would have used the template wallet).
2. `package lean_spike depends on pyth-solana-receiver-sdk with feature idl-build but ... does not have that feature`: removed `pyth-solana-receiver-sdk/idl-build` from the `idl-build` feature list.
3. `error[E0433]: cannot find bytemuck in the crate root` + `Expiry: bytemuck::Pod is not satisfied`: `#[account(zero_copy)]` in Anchor 1.2.1 needs `bytemuck` as a direct dependency **with `min_const_generics`**, because without it bytemuck only implements Pod for arrays of selected lengths and `[u64; 65]` is not one of them. Fix: `bytemuck = { version = "1", features = ["derive", "min_const_generics"] }`. This hits the memo's `liab[65]` and `win_basis[65]` directly.
4. `cargo test` panics at `svm.add_program` with `Instruction(InvalidAccountData)`: the default v3 ELF; rebuild with `--arch v0`.
5. Test 'above again' failed with `AlreadyProcessed`: litesvm dedups identical signed transactions; `svm.expire_blockhash()` between identical sends.
6. `use anchor_lang::solana_program::log::sol_log_compute_units`: not in Anchor 1.x's slimmed `solana_program` shim (only `msg`, `sol_log`, `sol_log_data`). Used `solana-define-syscall = "3"` and `definitions::sol_log_compute_units_()`. The memo should not assume `anchor_lang::solana_program` is the full old crate (also missing: `sysvar::instructions`-style helpers need the separate `solana-instructions-sysvar` crate).
7. `anchor deploy` prints `'anchor deploy' is deprecated. Use 'anchor program deploy' instead.` (still works).

## VERIFIED vs INFERRED

VERIFIED (ran it): all builds, 6 passing litesvm tests, exact liab cells vs python, `p_above_q32` vs erfc, negative paths, CU numbers (litesvm, `simulateTransaction`, `getTransaction` meta on the local validator), local `anchor deploy` and its cost, TS client with `@anchor-lang/core` 1.2.1 against IDL, `read_core` on a real devnet-cloned Pyth account, v3 vs v0 litesvm behaviour (0.10 rejects v3; 0.18 `add_program` accepts both), devnet faucet refusals, SBPFv3 feature inactive on devnet and mainnet per CLI 3.1.10.
INFERRED: devnet CU equal to local CU (same bytecode, same Agave CU model; devnet runs Agave 4.4.0-beta.0, mainnet 4.3.0, my local validator 3.1.10); devnet accepts a v0 ELF built by platform-tools v1.57 (v0 programs are the norm; crumbs ships v0 to Cookie Chain); litesvm 0.18 would run the program, not just load it; stock `anchor init` template fails the same way under `anchor build && cargo test` (my own test makes the same `add_program` call, I did not run the untouched template).

## Pitfalls for M1

1. Build line is `anchor build --arch v0`, always. Put it in the README and CI. Check `readelf -h target/deploy/*.so | grep Flags` is `0x0`.
2. Add `bytemuck` with `min_const_generics` the moment a zero_copy struct has an array whose length is not a power of two or small (liab[65] qualifies).
3. `#[account(zero_copy)] #[repr(C)]` struct sizes must have no implicit padding; mine is 1072 B (multiple of 8) and loads fine. Add a size assertion test.
4. Devnet faucet access is a real scheduling risk. A deploy needs about 2.0 SOL peak (1.0 SOL net) for a ~196 KB program. Fund a deployer from a faucet that works (Rizki's own web faucet login, or a funded wallet) before the M1 devnet day; do not count on `solana airdrop`. Shrinking the .so helps linearly (rent is about 5,080 lamports per byte, 5.08 SOL per MB): hunt for what makes 196 KB (borsh 0.9 + 1.x both in the tree, solana-program 5.x via pythnet-sdk).
5. Keep `crumbs`-style pins for litesvm 0.10.0 + solana 3.x test crates; moving to litesvm 0.18 is a type-path migration. Re-check when SBPFv3 activates (feature `BUwGLeF3...`).
6. `anchor-lang = "1.2.0"` resolves to 1.2.1 on a fresh lock; CLI stays 1.2.0 (works). Pin `=1.2.0` in Cargo.toml if reproducibility against the CLI matters.
7. litesvm dedups identical transactions; tests that repeat an instruction need `expire_blockhash()` or a differing memo/CU price.
8. `Account<'info, PriceUpdateV2>` already enforces the receiver program as owner (error 3007 on a foreign owner), but not the feed id and not the verification level: the program must check both (tests cover them). Also `get_price_no_older_than` was not used here; M1 should use it for the staleness window rather than hand-comparing `publish_time`.
9. **Rent rate on live clusters is 5,080 lamports/byte, local `solana-test-validator` 3.1.10 uses 6,960.** Use `solana rent <bytes> -u devnet --lamports` for budgets, never the 6960 formula, and never a local-validator deploy balance. Memo section 1.6 rents (Expiry 0.0125 SOL, Position 0.0022 SOL, Config 0.0037 SOL) are about 27% high: recompute with 5,080.
10. `anchor build` re-runs `cargo test --no-run`-style IDL compilation (extra 20-170 s on a cold target).
