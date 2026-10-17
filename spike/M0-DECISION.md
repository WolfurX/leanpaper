# M0 decision: lean paper devnet spike (judge, 2026-10-17, 06:20 UTC)

Inputs: the six lane reports under `/home/rizki/projects/leanpaper/spike/*/REPORT.md` (anchor, hermes, lazer, push, smile, worker), memo sections 1.3, 1.4, 1.6, 1.7 and the build plan (`/home/rizki/wiki/artifacts/solana-options-2026-10-17/memo.md`), and the judge re-runs listed in section 9. Labels: **[V lane]** measured by that lane, **[V judge]** re-measured by me today, **[I]** inferred, **[C]** computed (`python3 -I`).

Rizki's decisions carried in: full stack on Cloudflare (Pages + one Worker with cron, no box, no Vercel); the user signs every bet with their own wallet, the house co-signs as fee payer (no session keys, no allowance, no deposit balance); Papertrade's fee schedule and tokenomics copied with three adjustments.

## 0. Verdict in eight lines

1. The toolchain works: Anchor 1.2.0 + litesvm 0.10.0 + pyth-solana-receiver-sdk 2.0.0, with `anchor build --arch v0` and a direct `bytemuck` dependency with `min_const_generics`. 6 of 6 litesvm tests pass (re-run: 0.90 s). Nothing was deployed to devnet: the faucet refused every lane and the judge (`429 airdrop limit reached or faucet dry`, 06:10 UTC retry too). All five lane keys hold 0 SOL.
2. The Pyth key on this box authenticates and holds **no grant for any feed** (403 Not entitled on Hermes latest, Hermes at T, Benchmarks, Lazer WS/HTTP, 22 asset classes; re-verified by the judge). Lazer at open and Hermes settlement are therefore **unbuildable on devnet today**; both need a Pyth plan (Starter $500/month, Pro from $2,500/month; Free has no API access).
3. **Spot at open: the sponsored push account on devnet** (shard 0 PDA `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`, 5.3 min cadence, age folded into the spread at the age cap), with the Lazer path coded behind a per-Market enum and switched on at the mainnet gate. Lazer's on-chain cost is settled: 1 lamport fee, 10,000 lamports of signatures for 1+1, 516-byte lean tx, 13,337 CU to the signer check.
4. **Settlement: Market.settle_mode enum fixed at create.** `HermesUnique` (`prev_publish_time < T <= publish_time`, Full) is the mainnet rule; its on-chain check is testable on fixtures now, its off-chain fetch is paywalled. `PushEarliest` (earliest recorded `publish_time >= T` within `[T, T+900]`, recorded by a Worker cron that fires every minute 08:00 to 08:10) is devnet only and may never be chosen for a mainnet Market.
5. **Cloudflare: yes, on Workers Paid ($5/month).** The anon account is on Workers Free and the 10 ms CPU limit is enforced after one grace: 20 heavy requests all returned 503 `error code: 1102`; the tail shows the first allowed 602 ms, every later one killed at 10 ms. The smile fit (1.1 ms per fit, 3 to 6 ms with parse) fits Free; the Pyth post builder (23 to 70 ms) and cold web3 paths (48 ms) do not.
6. The smile is real and the quadratic is not: SVI fits 0.08 to 1.15 vol points on every expiry of 1 day or more; naive N(d2) is 2.5 to 3.7 points low at the forward and up to 7.9 points off on listed strikes; a 2.3 h expiry cannot be fitted (2 two-sided quotes of 30) so a refuse-to-post rule is mandatory.
7. Rent on live clusters is 5,080 lamports per byte, not 6,960: every memo rent figure is 27% high; the 196 KB program costs 0.998 SOL of rent (2.0 SOL peak during deploy).
8. Devnet needs about 2.5 SOL that this box cannot obtain; that, the Pyth plan and the Cloudflare plan are the three things only Rizki can clear.

## 1. Spot source at open

**Decision: devnet (M2 to M6) reads the sponsored push account; mainnet uses Lazer in the same transaction once a granted key exists; the delayed fill stays rejected. `Market.spot_source` is an enum fixed at create: `PushAccount { max_age_s, max_conf_bp }` or `Lazer { feed_id, window_s }`. Both compile from M2; only `PushAccount` is exercisable until a key with a crypto-spot grant exists.**

Evidence behind the choice:

| Fact | Value | Source |
|---|---|---|
| Lazer verify fee | 1 lamport per `verify_message`, same on devnet and mainnet (storage PDA `3rdJbqfnagQ4yx9HXJViD4zc4xpiSqmFsKpPuSCQVyQL` decoded) | [V lazer] getAccountInfo both nets |
| Lazer tx network fee | 10,000 lamports for 1 tx signature + 1 ed25519 precompile signature (simulation `fee: 10000`); 15,000 for user + house + ed25519 | [V judge] `node build-verify-tx.mjs simulate-other 9B5X...` re-run; 15,000 is [I] |
| Lazer tx bytes | 516 lean (ed25519 at 0, verify at 1, 1 sig, no budget ix), 556 with a compute-budget ix; a second signature adds 64; 1,232 limit leaves about 650 B for our instruction and accounts, ALT recommended | [V judge] same re-run |
| Lazer CU | 13,337 of 203,000 consumed to the `NotTrustedSigner` rejection after the 1-lamport transfer ran; success path 14 to 16k | [V judge] same re-run; success path [I] |
| Lazer message | 145 B synthetic with price, exponent, confidence, publisherCount; real size unmeasured | [V lazer] built; real [I] |
| Lazer access | `403 Not entitled: feed 1 (no grant accepts this feed (asset type 'crypto', instrument type 'spot'))` on HTTP latest_price, /v1/price, WS, 3 hosts, 4 channels, 22 asset classes | [V lazer], [V judge] re-run of latest_price |
| Push devnet cadence | 11 pushes in 60 min from one payer, gaps p50 322 s, p90 337 s, max 337 s, min 312 s | [V push] `node history.cjs devnet 60` |
| Push devnet age | 41 samples over 600 s: p50 179.5 s, p90 299.9 s, max 340.6 s | [V push] `node sample.cjs devnet 605`; [V judge] 4 reads 20 s apart: age 172 -> 235 s, no update, publish_time 1792217150, prev 1792217149 |
| Push mainnet cadence and age | gaps 52 to 54 s (17 pushes in 14 min); age p50 27.5 s, p90 49.0 s, max 51.2 s | [V push] `node sample.cjs mainnet 305`, `node history.cjs mainnet 15` |
| Push vs Coinbase | mainnet dev p50 0.8 bp, max 1.6 bp; devnet p50 3.2 bp, max 5.5 bp (staleness plus venue basis) | [V push] |
| Push conf | 70 to 81 USD, about 9 to 10 bp of price | [V push], [V judge] conf 71.52 at 81,448.58 |
| Push account shape | 134 B, owner `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`, verification Full, feed `e62df6c8...5b43`, PDA seeds `[shard u16 LE, feed_id]` under `pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT`; shards 1 and 2 exist on devnet and are 42 and 927 days stale | [V push] |
| Reading it in-program | `read_core` on the real account cloned from devnet: deserialises, passes Full and feed checks, 14,693 CU including `init_if_needed` of the result PDA | [V anchor] local validator with `--clone` |
| Staleness as probability error (ATM binary, one sigma of spot drift over the age) | 322 s: 2.4 pp at 24 h, 4.9 pp at 6 h, 11.9 pp at 1 h; 53 s: 1.0 pp at 24 h, 2.0 pp at 6 h, 4.8 pp at 1 h | [C] from push lane's 45% vol assumption; judge recomputed: 0.3989 x sqrt(age/T) |
| Staleness as spot spread | 322 s: 14.4 bp one sigma, 28.8 bp two sigma; 53 s: 5.8 bp and 11.7 bp | [C] |

Why the push account on devnet: it is the only spot source this box can read today, it is already decoded by the spike program, and test money tolerates a 2 to 5 pp spread. Why not on mainnet as the primary: at 53 s the adverse-selection term alone (5.8 bp one sigma, 2 to 3.5 points at 1 day ATM for a 2 to 3 sigma guard) is 2 to 3x the memo's Lazer lag term (5 bp delta, 1.0 pt at 1 day [memo 1.3 C]), and conf is already 9 to 10 bp, so any fixed spread under 10 bp is inside the oracle's own uncertainty [V push pitfall 7]. Whether $500/month of Pyth beats 1 to 2 extra points of spread is a volume question for the mainnet gate, not for M1.

Rules the program must enforce for `PushAccount` (M2): pin shard 0, derive and check the PDA, require owner = receiver program, verification Full (`VerificationLevel::Full`, not `gte(Partial)`), feed id, `clock - publish_time <= max_age_s` (devnet 400, mainnet 90), `conf x 10_000 / price <= max_conf_bp`; use the SDK's `get_price_no_older_than` rather than hand-comparing. The keeper computes `w` at the age cap (worst case) so the on-chain check stays `age <= max_age`; a per-open age term on chain is not worth 4k CU for test money. Devnet `cutoff` param: 6 h, not 1 h (under 6 h the staleness term exceeds the listing band's resolution [V push verdict a]).

## 2. Settlement rule

**Decision: `Market.settle_mode` enum fixed at `create_market`: `HermesUnique` for mainnet, `PushEarliest` for devnet. Settle is lazy and valid for 7 days; `void_expiry` by anyone after that. Partial verification, caller-supplied prices and unpinned feeds are never accepted. The Lazer-tick mode is not implemented in v1.**

| Mode | Rule on chain | Off-chain feed | Status |
|---|---|---|---|
| `HermesUnique` | a Full-verified `PriceUpdateV2` for the pinned feed with `prev_publish_time < T <= publish_time`, `conf x 1e4 / price <= 100` bp else void; written once | crank fetches `/v2/updates/price/{T}` and posts via the receiver SDK (2 txs, 20,000 lamports base, 7.05M lamports rent float refunded with `closeUpdateAccounts: true` [V push] `node sdkcost.cjs` on a synthetic update) | on-chain check testable on fixtures from M2 (the anchor lane built `PriceUpdateV2` fixtures with `AccountSerialize::try_serialize`); the fetch is 403 today [V judge]; the "first update at or after T" semantics are [I] from Pyth docs, untested |
| `PushEarliest` | the earliest recorded `(price, publish_time)` from the pinned shard-0 account with `T <= publish_time <= T + 900`, Full, feed id; `record_settle_print` is permissionless and first-writer-wins on a lower publish_time; settle reads the recorded print | Worker cron `0-10 8 * * *` (one trigger, 11 firings) reads the account each minute and calls `record_settle_print` when `publish_time >= T`; any visitor may do the same | devnet only; pick-able by anyone who can post a newer Pythnet-signed update, which needs Hermes access [V push verdict b]; `create_market` on a mainnet build rejects it (compile-time `cfg` plus a runtime check) |
| Lazer tick at `timestamp_us == T x 1e6` | not implemented | `POST /v1/price` with a microsecond timestamp is documented ("Historical feed updates", 404 when none, 503 when the history service is off) [V lazer OpenAPI]; retention and exact-tick semantics unknown | dropped from v1: paywalled like Hermes and less verified |

Why the push account cannot carry the unique-print rule even on devnet: the account's `prev_publish_time` is Pythnet's previous one-second aggregate (`publish_time - 1` on every read: 1792215573/572 [V hermes], 1792216512/511 [V anchor], 1792217150/149 [V judge]), so `prev < T <= publish` holds only if the sponsored pusher lands on second T exactly, about 1 in 320 days at devnet cadence [C]. Hence `publish_time >= T` earliest recorded, hence pick-able, hence devnet only.

Timing evidence: a Worker cron fires at a fixed :33.357 s past the minute (05:50:33.357Z, 05:55:33.357Z [V worker]), and the first devnet push after 08:00:00 lands anywhere in `[0, 337]` s, so a single 08:00:33 read sees `publish_time >= T` with probability about 0.1 [C]; the 11-minute cron window covers the max gap of 337 s twice over. Chain clock versus wall clock: `local_midpoint - blockTime` median 0.97 s, max 1.55 s (n=20 [V hermes] `node drift.mjs`); judge re-run median 1.20 s, max 1.92 s, mean 1.23 s with 1.2 to 1.4 s round trips; about 0.5 s is integer truncation and about half the RTT is measurement, so the chain is within about 1 s of wall time and `clock >= T` is safe to the second. Devnet slots ran at about 238 ms (618 slots in 147 s), not 400 ms [V hermes].

Mainnet consequence stated plainly: with `HermesUnique` the house holds the only key that can produce the settle print, so a lapsed Pyth plan means no settlement for anyone until `void_expiry` after 7 days. The How page says so (memo 1.4 already does).

## 3. Toolchain pins for M1 and M2

Rust and Solana (all from `/home/rizki/projects/leanpaper/spike/anchor/Cargo.lock`, verified by `cargo test` 6/6 and `readelf -h target/deploy/lean_spike.so` Flags `0x0` [V judge]):

| Item | Pin | Why |
|---|---|---|
| rust-toolchain.toml | `1.89.0` | template default, rustup honours it over the box's 1.99.1 |
| anchor-cli (avm) | `1.2.0` | installed; `anchor init --test-template litesvm` ships the crumbs shape |
| anchor-lang | `=1.2.1`, features `init-if-needed` | the caret on 1.2.0 resolved 1.2.1 and worked with CLI 1.2.0; pin the exact tested value |
| pyth-solana-receiver-sdk | `2.0.0` | do **not** list `pyth-solana-receiver-sdk/idl-build` in the `idl-build` feature: that feature does not exist and cargo refuses to resolve [V anchor error 2]. Pulls pythnet-sdk 3.0.0 and solana-program 5.1.0 next to anchor's solana 3.x; no conflict |
| bytemuck | `1.25.2`, features `derive`, `min_const_generics` | without `min_const_generics` `[u64; 65]` is not `Pod` and `#[account(zero_copy)]` fails on `liab[65]` and `win_basis[65]` [V anchor error 3] |
| litesvm | `0.10.0` | 0.18.0 `add_program` accepts v0 and v3 ELFs but sits on Agave 4.3 crates that do not match anchor-lang's solana 3.x types; migration not attempted [V anchor probe18]. The memo's "litesvm with `precompiles`" is replaced by the stock 0.10.0 |
| solana-message / solana-transaction / solana-signer / solana-keypair / solana-account | `3.1.0` / `3.1.0` / `3.0.1` / `3.1.2` / `3.4.0` | resolved from the template's `3.0.x` requests |
| solana-define-syscall | `3.0.0` | only for `sol_log_compute_units_()` checkpoints; `anchor_lang::solana_program` is a slim shim with only `msg`, `sol_log`, `sol_log_data` [V anchor error 6]; strip for release |
| solana-cli / platform-tools | `3.1.10` / `v1.57` (anchor default) | |
| build line | `anchor build --arch v0`, check `readelf -h target/deploy/*.so` Flags `0x0` | default `--arch v3` produces an ELF litesvm 0.10 rejects (`InvalidAccountData`) and no live cluster runs: feature `BUwGLeF3Lxyfv1J1wY8biFHBB2hrk2QhbNftQf3VV3cC` (SIMD-0178/0179/0189) is **inactive on devnet and mainnet** [V judge] `solana feature status ... -u devnet` and `-u mainnet-beta` |
| test hygiene | `svm.expire_blockhash()` between identical sends | litesvm dedups identical signed txs (`AlreadyProcessed`) [V anchor error 5] |
| program size | 196,288 B at the default release profile; `opt-level = "z"` saves 3% of bytes for +11% CU, not worth it | [V anchor] |

TypeScript (from `/home/rizki/projects/leanpaper/spike/worker/package.json` and the Node lanes):

| Item | Pin | Why |
|---|---|---|
| node | `26.11.1` | [V judge] |
| @solana/web3.js | `1.98.4` everywhere, plus `"overrides": {"@solana/web3.js": "$@solana/web3.js"}` in package.json | `@pythnetwork/solana-utils` -> `jito-ts@3.0.1` drags a nested web3.js 1.77.4 that `require`s `rpc-websockets/dist/lib/client`; breaks `import` on Node 26 and the wrangler bundle alike [V worker, V hermes, V push]. `npm pkg set` cannot write this key; edit the JSON. 1.99.0 was tested in Node only |
| @pythnetwork/pyth-solana-receiver | `0.16.0` | bundles on workerd after the override and built a post-price-update tx on the deployed edge [V worker]; 0.13.0 was the Node lanes' version |
| @pythnetwork/hermes-client | `3.1.0` | constructor takes `{headers: {Authorization: "Bearer ..."}}`; no apiKey field [V hermes on 2.1.0] |
| @pythnetwork/pyth-lazer-sdk | `5.2.0` | idle until a granted key |
| @anchor-lang/core | `1.2.1` | TS client against the generated IDL worked [V anchor app] |
| wrangler / hono / typescript / @cloudflare/workers-types | `4.151.1` / `4.13.13` / `7.0.2` / `5.20261016.1` | [V worker] |
| wrangler.toml | `compatibility_date = "2026-10-01"`, `compatibility_flags = ["nodejs_compat"]` | builds and runs locally without the flag; the deployed edge was only tested with it; keep it |
| Python reference | 3.14, `math.erfc`, no numpy or scipy on this box | `smile.py` SVI with 24 Nelder-Mead starts; vectors in `curves-2026-10-17.json` |

## 4. Cloudflare verdict

**Pages + one Worker with cron is the right shape for this product, on Workers Paid. The anon account is on Workers Free and the 10 ms CPU limit is enforced.**

Measured [V judge, 06:12 UTC, `wrangler tail --format json` while curling the deployed spike]:

| Request | outcome | cpuTime ms | HTTP |
|---|---|---|---|
| `/smile?loops=1000` first of 20 | exceededCpu | 602 | 503 `error code: 1102` |
| `/smile?loops=1000` the other 19 | exceededCpu | 10 | 503 |
| `/cron-log` | ok | 0 to 1 | 200 |
| `/smile` (944 Deribit rows, 5 quadratic fits) | ok | 3 to 6 | 200 |
| `/smile?loops=3` | ok | 14 | 200 |
| `/smile?loops=10` | ok | 16 | 200 |
| `/smile?loops=20` | exceededCpu | 11 | 503 |
| `/smile?loops=100` | exceededCpu | 10 | 503 |

So the worker lane's 44 to 1083 ms "ok" results were the one-time grace Cloudflare gives before enforcing; after it the ceiling is 10 ms with a few ms of slack. Account facts [V judge, API]: `GET /accounts/{id}/subscriptions` returns `[]`; account type `standard`, created 2026-09-04; `default_usage_model: standard`; one script `leanpaper-spike`; KV namespaces LOG, ration-census, jobless-ledger.

Lane measurements that stand [V worker]: bundle 62.69 KiB (Hono + smile) -> 738.66 KiB with web3.js -> 1,549.30 KiB raw / 287.41 KiB gzip with the Pyth receiver SDK; startup 26 ms (limit 1 s, size limit 64 MiB); `/pyth` 70 ms cold / 23 ms warm CPU; `/sim` 48 cold / 5 warm; cron handler 1 ms; cron fires at :33.357 s past the minute, first firing about 9 min after deploy; 1-minute granularity; `performance.now()` and `Date.now()` do not advance during CPU work on the deployed edge (measure CPU only from `cpuTime`).

Plan limits (developers.cloudflare.com, limits page dated 2026-10-12, pricing page fetched 2026-10-17 [V judge]): Free 10 ms CPU per request or cron, 50 subrequests, 100,000 requests/day, 5 cron triggers, KV 1,000 writes/day. Paid: **$5/month minimum**, 10M requests and 30M CPU-ms included, +$0.30 per extra million requests, +$0.02 per extra million CPU-ms, 30 s CPU default (configurable to 5 min), 250 cron triggers, KV writes unmetered by day. Durable Objects exist on Free (100,000 requests/day) with alarms; untested here.

What this means per piece:
- API (quotes, ladders, pool state): fine on either plan if the smile is cached (KV or Cache API) and fitted at most once per minute per expiry; an SVI port will cost more than the 1.1 ms quadratic (python: 3.4 s CPU for 6 fits x 24 starts, so about 0.5 s per expiry in Python; the TS figure is unmeasured) and must run in the cron or lazily, never per request.
- Keeper (post_curve): lazy from `/api/market` when a date has a viewer (memo 1.7) is the primary; cron is the 1-minute backstop at :33. `curve_max_age` 60 s in the memo is incompatible with a cron-only keeper; keep lazy posting primary and raise the on-chain max age to 90 s.
- Settle crank: `0-10 8 * * *` plus a daily `15 8 * * *` sweep for claims and `close_expiry`; idempotent; on Free the Pyth post builder (23 to 70 ms) would be killed, so the crank is the piece that forces Paid.
- Hot keys: `WORKER_KEY` as a wrangler secret, loaded with `Keypair.fromSecretKey(JSON.parse(env.WORKER_KEY))`, works [V worker]; the vol_authority and the fee payer are two secrets with small balances.
- Answer to "is full stack on Cloudflare a good idea": yes for this shape (static UI, thin API, one crank a day, one keeper tick a minute, no process that must be awake at a given second). The two things it cannot do, sub-minute cron and CPU-heavy requests on Free, are not needed once the fit is cached and the plan is Paid. The cost is $5/month plus pennies.

## 5. Numbers table

| Number | Value | Lane and command |
|---|---|---|
| Rent per byte, live clusters | 5,080 lamports (`solana rent 1000 --lamports` = 5,730,240 on devnet and mainnet; `solana rent 0` = 650,240) | [V judge]; local `solana-test-validator` 3.1.10 uses 6,960 [V anchor] |
| Program rent, 196,288 B | 0.99802 SOL (`solana rent 196333 -u devnet`) + 0.00083 program account; about 2.0 SOL peak while the buffer exists | [V judge], [V anchor] |
| Account rents at 5,080 | Expiry 1,080 B: 0.00614 SOL; memo Expiry 1.7 KB: 0.00929; Position 190 B: 0.00162; Config 400 B: 0.00268; PriceUpdateV2 134 B: 0.00133 (RPC says 1,330,960) | [C], [V push] |
| `sum_liab` CU | 12,511 Above idx 38 / 12,308 Below idx 30 / worst 12,401 and 12,437 (64 adds); 11,835 to 11,963 without the 4 checkpoint logs; sanity band is about 8,060 of it (two `p_above_q32` at about 4,000 each); liab adds + 65-scan about 1,950 | [V anchor] litesvm, local validator `simulateTransaction` and `getTransaction` agree to the unit |
| `read_core` CU | 14,693 (with `init_if_needed`) | [V anchor] |
| `init_expiry` CU | 9,922 (1,080 B zero_copy) | [V anchor] |
| `p_above_q32` vs `math.erfc` | max diff 3.0e-6 on 5 vectors | [V anchor] |
| Lazer verify | fee 1 lamport; tx fee 10,000 (1+1 sigs); 516 B lean / 556 B with budget ix; 13,337 CU to NotTrustedSigner | [V judge] `node build-verify-tx.mjs simulate-other 9B5X...` |
| Pyth entitlement | 401 no key; 403 Not entitled with Bearer on Hermes latest, Hermes at T=1792137600, Lazer feed 1; `x-api-key`, `x-token`, `?token=` are 401 (unrecognised) | [V judge] curl; [V hermes, lazer, push, worker] |
| Push devnet | gaps p50 322 / p90 337 / max 337 s; age p50 179.5 / p90 299.9 / max 340.6 s; 268 pushes/day; pusher fee 10,500 lamports/tx, 2 feeds per tx | [V push] `history.cjs devnet 60`, `sample.cjs devnet 605` |
| Push mainnet | gaps 50 to 54 s; age p50 27.5 / p90 49.0 / max 51.2 s; 1,630 pushes/day; fee 5,000; vs Coinbase p50 0.8 bp max 1.6 bp | [V push] |
| Receiver fee | `single_update_fee_in_lamports` = 0 on both nets (config PDA `DaWUKXCyXsnzcvLUyeJRWou8KTn7XtadgTsdhJ6RHS7b`, min signatures 3) | [V push] `config.cjs` |
| Self-post via SDK | Full: 2 txs (1,149 + 1,102 B), 20,000 lamports base, 7.05M lamports rent float; partial: 1 tx, 1,186 B, 10,000 lamports, 1.33M float | [V push] `sdkcost.cjs`, synthetic update |
| Clock drift | median 0.97 s, max 1.55 s (hermes); median 1.20 s, max 1.92 s, rtt 1.2 to 1.4 s (judge); slots about 238 ms | [V hermes] `drift.mjs`, [V judge] re-run |
| Smile fit rmse (SVI, vol points) | 18OCT26 1.15, 19OCT26 0.66, 20OCT26 0.35, 23OCT26 0.63, 6NOV26 0.08; 17OCT26 (2.3 h) refused: 2 two-sided of 30, 4.60 vp | [V judge] replay `smile.py --snapshot`, bit-identical to the lane |
| Smile vs naive at the forward | 18OCT26 -0.55, 19OCT26 +3.27, 20OCT26 +3.52, 23OCT26 +3.65, 6NOV26 +2.55 pt; max on listed strikes 5.8 to 7.9 pt | [V smile] |
| Closed form vs numeric -dC/dK | 9e-8 at 1 d, 2e-10 at 20 d | [V judge] replay |
| 19OCT26 at 81,000 | market (call-mark spreads) about 69%, smile 69.18%, naive 63.05% | [V judge] replay row 32 |
| Derive v3 vs Deribit, |k| <= 3% | max 0.18 to 0.67 vp for expiries >= 1 d; 6.07 vp at 2.3 h | [V smile] |
| Hunch | vertical spread at Derive mark x 1.0025: Above 100k 7.07x / Hunch 7.0x; Below 65k 6.37x / 6.4x; chance shown = naive N(d2) (5.12% vs smile 1.85% for Below 65k) | [V smile] |
| Memo example corrected | "Above 87,000 = 8.3%" at flat 37 vol is 4.2% on the real smile, outside the 8 to 92% band | [V smile] |
| Worker CPU | /smile 3 to 6 ms warm, 11 cold; fit 1.1 ms marginal; /pyth 23 / 70 ms; /sim 5 / 48 ms; cron 1 ms; Free limit 10 ms enforced | [V worker] tail, [V judge] probe |
| Worker bundle | 1,549.30 KiB raw / 287.41 KiB gzip; startup 26 ms | [V worker] `wrangler deploy --dry-run` |
| Cron offset | :33.357 s; first firing 9 min after deploy | [V worker] |
| Prices | Pyth Free $0 (no API), Starter $500/month, Pro from $2,500/month (plus tax); Workers Paid $5/month minimum | [V judge] pyth.network/pricing, developers.cloudflare.com/workers/platform/pricing |
| Faucet | 429 "airdrop limit reached or faucet dry" on 33 attempts per lane; Helius `Internal server error` x33; judge retry 06:10 UTC "rate limit"; devnet-pow has no faucets; five lane keys at 0 SOL | [V anchor, lazer, worker], [V judge] |

## 6. Changes M1 to M7 must make versus the memo

Cross-cutting
- Rent: every figure recomputed at 5,080 lamports per byte (`solana rent <bytes> -u devnet --lamports`), never 6,960 and never a local-validator deploy balance.
- Funding path: **the user signs every `open_position` with their wallet; the house co-signs as fee payer and pays Position rent (`rent_payer` recorded, refunded to it at close).** Remove `open_session`, `end_session`, `User.session`, `User.session_expires`, the SPL `approve`/revoke, invariant I6, the "session from another wallet", "expired session" and "allowance exhausted" adversarial tests, and the `/api/send` allow-list entries for SPL approve. The stake moves by `transfer_checked` with the owner as authority inside `open_position`. `User` shrinks to `owner, next_seq, points, faucet_at`.
- Keys and plans: the Worker holds vol_authority and the fee payer as wrangler secrets; the Pyth key stays configured but unused until it has a grant.
- Fees and tokenomics: Rizki's instruction is Papertrade's schedule and tokenomics with three adjustments. The lane-papertrade schedule is: 2% win fee on the gain (user keeps 98%), 2% loss carve from the LP's gain, deadband 0.2 bp and the impact curve (both tied to a live exit mid, so neither applies to a fixed-payout binary), flat 100 PAPER per $1 of loss until H = $2M then a tail decaying with S = $120M, half of fees to stakers and half to dev. The memo's three departures are: (a) mint basis `b = edge / (1 - p_side)` instead of gross loss (wash pairs otherwise buy points 2.5 to 3x cheaper), (b) a hard supply cap through `Supply(H) = r0 S_p H / (S_p + H)` (Papertrade's tail has no cap), (c) a non-transferable ledger with no staking dividends in v1. **[I] that these are "the three"; M1's spec must state the final list before any math is coded**, and must say how Papertrade's 2% win fee maps onto the memo's `m = 2%` markup (they are the same number applied at different times: at open in the memo, at close in Papertrade).

M1 (math crate + TS port)
- Add the push-age term: `delta = conf + sigma x sqrt(age_cap)` folded into `w` on the keeper side; the program checks only `age <= spot_max_age`. Vectors for devnet (age cap 400 s) and mainnet (90 s).
- Fix the ladder step rule (the smile lane used a flat 500; the memo says "step from the set"); the 64-strike ladder from base 65,000 at step 500 reaches only 96,500.
- Smile port is SVI with the lane's guards (outlier trim first, skew clamp 0.20, PAVA, p clipped), fitted on `mark_iv` of the OTM leg, refuse-to-post when two-sided quotes < 6 or weighted rmse > 1.5 vp; test against `curves-2026-10-17.json` (`ladder[*].sigma, dsig_dK, naive, skew_raw, p_raw, p, w, lag, q_*`, `info.F`, `info.T_years`). The quadratic in the Worker spike is rejected (rmse 6.6 vp at 1 d, 9.9 vp at 2.3 h).
- Q32 `p_above_q32` and the 1,025-entry table are proven (3.0e-6 vs erfc); the sanity envelope costs about 4,000 CU per evaluation.

M2 (program core)
- `Market` gains `spot_source` and `settle_mode` enums fixed at create; `PushAccount` pins shard 0 of `pythWSnsw...` for feed `e62df6c8...5b43`; the mainnet feature build rejects `PushEarliest`.
- New `record_settle_print` (permissionless, first lower `publish_time >= T` within `[T, T+900]` wins) for `PushEarliest`; `settle_expiry` reads it. For `HermesUnique` the settle account is a fresh `PriceUpdateV2` with `prev_publish_time < T <= publish_time`.
- Build: `anchor build --arch v0`; `bytemuck` with `min_const_generics`; no `pyth-solana-receiver-sdk/idl-build`; `expire_blockhash()` in repeated sends; size assertion on every zero_copy struct (Expiry is 1,072 B of payload, a multiple of 8, no implicit padding).
- CU check: `open_position` budget 60k (the memo's "fail if > 200k" is far too loose: sum_liab + sanity band is 12.4k, the push read 14.7k, an SPL CPI a few k).
- Lazer path: coded, tested in litesvm by dumping the Lazer program (`solana program dump pytd2y... -u devnet`) and installing a storage PDA whose trusted signer is a test key (`svm.set_account`); untestable on devnet until a key exists. Account order and offsets are in `/home/rizki/projects/leanpaper/spike/lazer/build-verify-tx.mjs`.
- `create_expiry` and `post_curve` attest `base` and `s_ref` against the push account (within 0.5%, age cap) instead of a Lazer price.

M3 (sessions, allowance, faucet, points) shrinks to faucet + points: 1 session, not 1 to 2. Turnstile only on `faucet`.

M4 (devnet deploy + API)
- The API is a Hono Worker, not Next API routes: `/api/market` (lazy `post_curve` when the viewed expiry's curve is older than 45 s, Deribit cached 15 s in KV, SVI fit in the Worker), `/api/spot` (push account, 1 s cache), `/api/build` (open tx: compute budget + `open_position`; no ed25519 ix on devnet), `/api/send` (allow-list = compute budget + our program; fee-payer signature; per-wallet, per-IP and global daily SOL budgets; the user may broadcast the signed tx themselves), `/api/crank`, `/api/history`.
- Secrets via `command cat <file> | cf anon npx wrangler@4 secret put NAME`; each put makes a version, so put secrets before the first deploy.
- The memo's check "a script opens a $10 position against live Lazer" becomes "against the push account, and the simulation's q equals `pricing.ts`".
- Forward log: KV Free allows 1,000 writes/day (1,440 per-minute writes do not fit); on Paid it is unmetered; or log curves to R2 in one object per hour.
- Deploy needs about 2.0 SOL peak on the deployer plus a float for the fee payer; the one-line recipe is in the anchor report (`anchor deploy --provider.cluster devnet --provider.wallet .../keys/anchor.json --no-idl`, deprecated alias of `anchor program deploy`, still works).

M5 (UI) on Cloudflare Pages: remove the allowance and approve screens; every bet is one wallet prompt (name this UX cost in the sketch round); the fee copy stands; strikes shown are only those the posted curve lists (8 to 92%), which drops lines like "Above 87,000" that the memo's flat-vol table showed.

M6 (crank + soak): the GitHub Actions cron is gone; Worker cron `0-10 8 * * *` records the print and settles, `15 8 * * *` sweeps claims and `close_expiry`; the "deliberately skipped cron run" test is done by removing the trigger for one day and watching the visitor fallback. Cron propagation is up to 15 min after deploy (9 observed).

M7 (review + publish): `cf anon npx wrangler@4 deploy` and `pages deploy` replace the Vercel import; Rizki's `!` lines shrink to funding the deployer and creating the Turnstile widget. Delete or rotate the spike Worker `leanpaper-spike` (it is public at `leanpaper-spike.heruyosi.workers.dev` with three secrets set) before M4 reuses the name.

## 7. Blockers only Rizki can clear

1. **Devnet SOL, about 2.5 SOL** (0.998 SOL program rent, 2.0 SOL peak during deploy, plus test traffic; Position rent 0.00162 SOL each, refunded). The faucet has refused this box since 05:30 UTC (`solana airdrop` 2/1/0.5 x 33 per lane, Helius x33, judge retry 06:10 UTC). faucet.solana.com needs a GitHub login, or he sends from a wallet that holds devnet SOL to `4dtZY3w8dZtymqrRtSc1WbVC8jmiVxDdUutwr5mmzwEs` (anchor deployer) and `8ZMSHEMzdHZEWjDfohLKWSQgYTqqjPj11vDxyjbeguKX` (worker fee payer). Nothing in M4 to M6 runs without it.
2. **Pyth plan.** The key in `~/.config/pyth/api_key` (file dated 2026-09-19) authenticates and has zero grants. pyth.network/pricing today: Free $0 with no API access, Starter $500/month plus tax, Pro from $2,500/month. First check the key's plan in Pyth Terminal (pythdata.app): it may be a lapsed free trial that can be renewed. Decides Lazer at open and Hermes settlement, both mainnet-only needs; devnet proceeds without. Whether Starter grants crypto spot on Hermes and Lazer is unknown.
3. **Cloudflare Workers Paid, $5/month**, on the account that hosts the venue. Required from M4 (the Pyth post builder and cold web3 paths exceed the enforced 10 ms Free limit; KV Free caps writes at 1,000/day). Also his call which account: the spike lives on `anon` (faceless, matches the project's public face).
4. **The spike Worker** `leanpaper-spike` on `anon` holds `HELIUS_API_KEY`, `PYTH_API_KEY` and `WORKER_KEY` as secrets and answers publicly: keep as the M4 base or delete (`cf anon npx wrangler@4 delete leanpaper-spike`). The routes do not print secrets, but `/sim` and `/pyth` spend Helius quota on anyone's request.
5. **Turnstile widget** for the faucet (M4): a dashboard action on the same account.

## 8. Unresolved

- Hermes `/v2/updates/price/{T}` semantics (first update with `publish_time >= T` and `prev_publish_time < T`) and history depth: inferred from docs, untestable at 403.
- Lazer: real message size and property ids, success-path CU, `/v1/price` retention and exact-tick behaviour, whether Starter covers it.
- Real Hermes update post: transaction count (2 inferred from the SDK on a synthetic VAA), sizes, and whether the open tx with a Lazer message plus about 16 accounts needs an ALT (516 of 1,232 bytes are gone before our instruction).
- Devnet CU equal to local CU: inferred (same bytecode; devnet runs Agave 4.4.0-beta.0, mainnet 4.3.0, local 3.1.10). Devnet acceptance of a v0 ELF from platform-tools v1.57: inferred. The devnet deploy itself: not done.
- litesvm 0.18 running (not just loading) the program; the type-path migration from solana 3.x to Agave 4.3 crates.
- The deployed Worker without `nodejs_compat` (only local workerd tested); SVI fit CPU in TypeScript on the edge (python 0.5 s per expiry; must be measured against the 10 ms and the Paid budget).
- Smile: wing extrapolation beyond the quoted range for expiries under 6 days (Derive holds a flat IV there, so no reference); time-series stability of the fit (one 05:41 UTC snapshot); whether `mark_iv` is what a hedger could trade; the 5% band and 5 bp lag sizes are arithmetic, not calibration.
- Push: no volatile-minute sample (moves of 0.2 to 2.2 bp per update in quiet markets); the spread rule assumes 45% vol.
- Deribit's 30-minute settlement average versus our single 08:00:00 print; the discrete TWAP stays the later fix.
- The exact three Papertrade adjustments, the devnet daily faucet reset time, demand, mainnet identity, seed, audit, licence.

## 9. Judge re-runs (2026-10-17, 06:08 to 06:16 UTC, devnet or read-only, no secrets printed)

- `solana rent 1000 --lamports -u devnet` and `-u mainnet-beta`: 5,730,240 both; `solana rent 0 --lamports -u devnet`: 650,240; `solana rent 196333 -u devnet`: 0.99802188 SOL.
- `solana feature status BUwGLeF3Lxyfv1J1wY8biFHBB2hrk2QhbNftQf3VV3cC -u devnet` and `-u mainnet-beta`: inactive, activation slot NA.
- `curl -H "Authorization: Bearer $H" https://hermes.pyth.network/v2/updates/price/latest?ids[]=e62d...` and `/1792137600`: 403 Not entitled; no key: 401 unauthorized; `POST https://pyth-lazer-0.dourolabs.app/v1/latest_price` feed 1: 403 Not entitled.
- Push account `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` via Helius devnet, 4 reads 20 s apart: 134 B, owner `rec5EK...`, Full, price 81,448.58, conf 71.52, publish_time 1792217150, prev 1792217149, age 172.2 -> 234.9 s with no update.
- `cd spike/anchor && cargo test`: 6 passed in 0.90 s (8.2 s wall); `readelf -h target/deploy/lean_spike.so`: Flags 0x0, 196,288 B.
- `python3 -I smile.py --snapshot snapshot-2026-10-17.json --out <scratch> --rows`: fits and ladders identical to the lane (rmse 4.60 / 1.15 / 0.66 / 0.35 / 0.63 / 0.08 vp; 17OCT26 POST REFUSED; 19OCT26 K 81,000 naive 63.053% smile 69.178%).
- `node build-verify-tx.mjs simulate-other 9B5X...`: 145 B synthetic message, 556 / 516 B tx, fee 10,000, `NotTrustedSigner` after 13,337 of 203,000 CU.
- `solana airdrop 1 -u devnet -k keys/anchor.json`: "airdrop request failed ... rate limit"; all five lane keys 0 SOL.
- `node drift.mjs` (hermes lane script): n=20, min 0.56, median 1.20, max 1.92, mean 1.23 s.
- Cloudflare: 20 x `GET /smile?loops=1000` all 503 `error code: 1102`; tail cpuTime 602 then 10 ms with `outcome: exceededCpu`; `/smile?loops=3` 14 ms ok, `loops=10` 16 ms ok, `loops=20` killed at 11 ms; `GET /accounts/{id}/subscriptions` empty; account type standard.
- Prices: pyth.network/pricing (Free $0, Starter $500/month, Pro from $2,500/month); developers.cloudflare.com/workers/platform/pricing ($5/month minimum, 10M requests and 30M CPU-ms included).
