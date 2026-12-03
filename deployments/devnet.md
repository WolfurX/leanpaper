# lean paper: devnet ledger and run log

Public data only: addresses, transaction signatures and balances. No key material is ever written here.

## Addresses

<!-- addresses -->
| name | address |
|---|---|
| program id | `FTcSzguz6RgGBZ5MsVwCL66h7zjLqJDQiULbudojQUMn` |
| program data | `DV3eHWH4qr7Lmqc9xtGm6oLjTX3y43tQc4LgWRDHy2dN` |
| upgrade authority | `4dtZY3w8dZtymqrRtSc1WbVC8jmiVxDdUutwr5mmzwEs` |
| config | `GjzJtPCGTZr1TD6xSQPcREA6NNBqWpuHigKfoBzcBwYp` |
| pool | `D2bkkV953RQfqjC81a7iJEUjMKogawntBB9qw4e9mDw7` |
| vault | `9jbWx3ey5Y989hxMnu3myonYJTyETWdWbEj3HSQX1hAr` |
| mock USDC mint | `EbBtwX75Rmn9A36FQ6TtNFot58U7iXd4xzvJQe8eagtT` |
| LEAN mint | `8vR8FQDrzq2uHvk1bDNtr1oz72MGRsnCNSoCxXeegeXy` |
| market (BTC) | `FVDcJpQDaZUzdBwEZDrqEFxeiitDwKRTLTJc4F71fima` |
| push account | `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` |
| dev wallet ATA (owner admin) | `Cd7EKLEzzamicuoVLJTnfVSos6X5iKjpiuS7t6HF2THz` |
| treasury ATA (owner deployer) | `3FZkXA9mMheuy38y6C9EbLYY2Wos2QRFCKafzuxa1J9q` |
| deployer | `4dtZY3w8dZtymqrRtSc1WbVC8jmiVxDdUutwr5mmzwEs` |
| fee payer | `8ZMSHEMzdHZEWjDfohLKWSQgYTqqjPj11vDxyjbeguKX` |
| crank | `8KncCuzjucDbsV8gGwPKBjg6XDYsxv7XHownQvCBasDF` |
| vol authority | `Duu3D4TRBVAoJRyrJctMFUrVXKh7HsLHLpWYEtKKCbM9` |
| admin | `7FJEaLBqgQ8jBBFRcPfBwWrBSkkUzxuCbKABNn5enWNU` |
| test wallet | `AHLftGzidCGrTVsxXcuE3BCxcUT5NyTRLP6Jz7femtcy` |

KV namespace LOG: `1a1c57f6d7b64c48aa975dfe82ac9716`
<!-- /addresses -->

## Balances

<!-- balances -->
| key | balance |
|---|---|
| deployer | 0.081565 SOL |
| fee payer | 5.969726 SOL |
| crank | 3.050000 SOL |
| vol authority | 1.582485 SOL |
| admin | 0.045809 SOL |
| test wallet | 0.496058 SOL |

Vault: 100030 mock USDC
<!-- /balances -->

## Run log

<!-- runlog -->

### Run 2026-10-17T20:48:29.458Z

- did build: anchor build --arch v0, leanpaper.so 768624 bytes, Flags 0x0
- did deploy: FTcSzguz6RgGBZ5MsVwCL66h7zjLqJDQiULbudojQUMn signature 62WjRAC7aqnEa2VN2AsPUvSxuQW96aMKNqj5EmSXvQT9WuSu4UXrDegqa9WFDMrBrQKNNw8zp8Qo49u6CsVNdT9X (anchor deploy --no-idl, slot 512199150)
- did initialize: seed 100000 mock USDC, signature 5VCrGFZmPAkCoWY6kgAhHq35b2r6fNiPpemiqLBoeiC61fGEMtSpFUjZA468EC7GiTDgXNB9rfSFgyTabjNYPNh6
- did admin: 7FJEaLBqgQ8jBBFRcPfBwWrBSkkUzxuCbKABNn5enWNU accepted, signature hamZkAyxWpJZqAiMnvYJtm6f2dyJFtvN5Q1HEPLVmZgtEas795yTy98p2EgyGpnjynb5hoLdqB4x6vDKFb5ncYE
- did atas: dev Cd7EKLEzzamicuoVLJTnfVSos6X5iKjpiuS7t6HF2THz, treasury 3FZkXA9mMheuy38y6C9EbLYY2Wos2QRFCKafzuxa1J9q, signature vEW8TZJ8UGBb3V5b83MTJ1rmu7pC1Ragn97Khu8XmqqVa46P1NGxAGPg2DvbPEaUw8VpEi6ccHbNWiFP21a7vFe
- did set_keys: guardian 7FJEaLBqgQ8jBBFRcPfBwWrBSkkUzxuCbKABNn5enWNU, vol authority Duu3D4TRBVAoJRyrJctMFUrVXKh7HsLHLpWYEtKKCbM9, signature XQMajQ21kNwvtbck5YKWrUWfmhwBNVYUaqtpL7Cq5qTrndAMQo1AkSFDhvQAAhyHDdL3A8xVK22z7w52PLiWhwo
- did create_market: BTC, push account 4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo, signature 3YhKZjpREQYPAx3ZWRj9bQycu1vZ8tCTQALLdNCntUiN23f224hffEXuArqz1M1zikVTKSCA8NpBn5Xzo8BPLpmb

### Run 2026-10-17T20:49:13.482Z

- skipped build: program already on chain
- skipped deploy: FTcSzguz6RgGBZ5MsVwCL66h7zjLqJDQiULbudojQUMn exists
- skipped initialize: config GjzJtPCGTZr1TD6xSQPcREA6NNBqWpuHigKfoBzcBwYp exists
- skipped admin: 7FJEaLBqgQ8jBBFRcPfBwWrBSkkUzxuCbKABNn5enWNU is the admin
- skipped atas: dev Cd7EKLEzzamicuoVLJTnfVSos6X5iKjpiuS7t6HF2THz and treasury 3FZkXA9mMheuy38y6C9EbLYY2Wos2QRFCKafzuxa1J9q exist
- skipped set_keys: guardian, vol authority, dev wallet and treasury are set
- skipped create_market: market FVDcJpQDaZUzdBwEZDrqEFxeiitDwKRTLTJc4F71fima exists

### Run 2026-10-17T21:24:51.982Z

- skipped build: program already on chain
- skipped deploy: FTcSzguz6RgGBZ5MsVwCL66h7zjLqJDQiULbudojQUMn exists
- skipped initialize: config GjzJtPCGTZr1TD6xSQPcREA6NNBqWpuHigKfoBzcBwYp exists
- skipped admin: 7FJEaLBqgQ8jBBFRcPfBwWrBSkkUzxuCbKABNn5enWNU is the admin
- skipped atas: dev Cd7EKLEzzamicuoVLJTnfVSos6X5iKjpiuS7t6HF2THz and treasury 3FZkXA9mMheuy38y6C9EbLYY2Wos2QRFCKafzuxa1J9q exist
- skipped set_keys: guardian, vol authority, dev wallet and treasury are set
- skipped create_market: market FVDcJpQDaZUzdBwEZDrqEFxeiitDwKRTLTJc4F71fima exists

<!-- /runlog -->

## Worker

- Name `leanpaper-api`, account `0a547f88f72555c1912b4f1b38471de6`, KV namespace LOG `1a1c57f6d7b64c48aa975dfe82ac9716`.
- The six secrets are put (`FEE_PAYER_KEY`, `CRANK_KEY`, `VOL_AUTHORITY_KEY`, `HELIUS_API_KEY`, `TURNSTILE_SECRET`, `PYTH_API_KEY`; `wrangler secret list` shows exactly these). Published 2026-10-18 after Rook created the account's workers.dev subdomain `leanpaper` through the API (`PUT /accounts/{id}/workers/subdomain`): URL `https://leanpaper-api.leanpaper.workers.dev`, version `962d5fff-6bc0-47b8-848b-0f236259c6b6` (after the review fixes; the first published version was ca1726cd), the three crons registered (`0-14 8 * * *`, `15 8 * * *`, `*/5 * * * *`). The first M4 run on 2026-10-17 had stopped after the upload because the subdomain did not exist.
- Every route and the scheduled handler ran from a local Node harness of the same `app` and `scheduled` code against real devnet, the real Helius RPC and the real KV namespace (not workerd, not the edge). The rows below say so where it matters.
- Workers Free allows 10 ms CPU, so the Worker's own fit cannot run there; `send-checks.mjs` and `open-position.mjs` post the curve with the vol authority key through the same worker libs and refresh it under 30 s so the Worker's 45 s lazy fit never fires.
- 2026-10-18, version `b3f93c8c-d386-4846-9099-6283d98e61e8` for M5: `/api/market` adds per-expiry `p_mid` (64 entries, null outside the band), `f_win_ppm` and `c_loss_ppm` and a top-level `params` (cutoff, curve and spot max ages, min stake, settle window); `/api/positions/:owner` and `/api/position/:id` add `net`, `p_side_ppm`, `spot_open`, `f_win_ppm`, `settle_price` and `settle_publish_time` on final expiries, `print` on every non-open row, `token.usdc`, `open_tx` on a live Position and `print` beside an ended record; `/api/build` returns `position` and an `error` name on a Simulation refusal; `/api/send` now returns an `error` name beside `detail` on a Simulation refusal and beside `err` on a failed confirm, a money-path response change for the M7 reviewer to see. Checked live the same day: `params.cutoff_s` 21600, `settle_window_s` 900, `f_win_ppm` 20000 on every expiry, `p_mid[36]` 236839 on 1792742400 equal to `/api/quote` j 36 while `listed` was empty (CurveStale), `token.usdc` 60000000 for the test wallet, `open_tx` on its seq 7 Position, and after a post_curve (3dsZ1p6vFsws1f2mcEij58ZXqhdiTy9azxY631NtXwubTwr1VzTHodrVhi5kLWQppV1HkhpsBQWxuKT5WP7iUD4Z) a build with `min_payout` 999999999 refused `Simulation` with `error` PayoutBelowMin and one with 0 returned `message`, `net` 3673157 and `position`.

## ! for Rizki

1. Done by Rook 2026-10-18: the workers.dev subdomain `leanpaper` was created through the API and the Worker published; the `API` constant of `scripts/open-position.mjs` carries the URL.
2. Workers Paid on the personal account (the fit takes tens of ms of CPU; Free stops at 10 ms).
3. Solve the Turnstile widget in a real browser when `node scripts/send-checks.mjs` prints `open http://localhost:8790 and solve` (headless browsers fail the widget). The test wallet already used its 24 h faucet cooldown on 2026-10-17 through a self-paid faucet, so that run is possible from 2026-10-18 20:57 UTC.
4. Resolved: the spike Worker `leanpaper-spike` on the anon account was deleted on 2026-10-17 (the anon account lists no Workers as of 2026-10-18), so nothing outside this repo holds the fee payer key.
5. The deployer holds 0.08 SOL after the 3.905 SOL program rent (the test-money .so is 768,624 bytes, not the 320 KB of SPEC 5.1). Any upgrade needs the deployer topped up to about 3.95 SOL first.

## Open before M6 (from the M4 review, 2026-10-18)

- `/api/crank` gates record, settle and void on `PushEarliest`, so a `HermesUnique` market never settles through the Worker; unreachable on devnet (the market is fixed at create), named for the mainnet gate.
- `send-checks.mjs` prints ok for "crank signatures == 0" and "ran == []" on a day with nothing due; it should assert on a due expiry or print "nothing due".
- `/api/house` hardcodes the low-line and refill copy ("1 SOL", "6 SOL", "3.05 SOL", "0.2 SOL") while the thresholds are env vars.
- `/api/house` lists every `post:{ts}:*` key per open date per request (up to 1,920 a day at the spec's worst case); a per-day counter later.
- Charge and counters: the fee payer balance is read concurrently with the simulation and counters are written after confirmation, both as SPEC 6.3 states; Turnstile is verified before the budget check, so an exhausted wallet's faucet consumes its token.
- 13 of the M4 check rows ran against a local Node harness of the Worker code, not the edge; the Worker is published since 2026-10-18 and `/api/house`, `/api/market`, `/api/quote`, `/api/positions/:owner` and a stranger's `POST /api/crank` were exercised live by Rook (balances equal the chain, the curve served, quote `CurveStale` at 402 s pending Workers Paid, crank `ran [] selfPaid []`).

## M4 checks

`got | expected`, status ok, pending the first settlement (needs a due or final expiry, the first is 2026-10-18 08:00 UTC on a date with a position, none opened yet), waits for Workers Paid, or waits for the deploy (needs the published Worker). Rows marked local ran against the local harness of the same code.

| check | got | expected | status |
|---|---|---|---|
| init-devnet.mjs twice, same end state | second run skipped every chain step, address block byte-identical, no leftover buffers | same | ok |
| program deploy | one `anchor deploy --no-idl`, signature above, deployer upgrade authority | same | ok |
| verify-smile.mjs | fits for 5 expiries, mean abs fit vs Deribit call-spread 0.71 to 0.79 pt for 1 d and longer, 1.61 pt for the 11 h expiry | within a few points | ok |
| open-position.mjs q, Y, net | 292124 / 34232038 / 33747397 in the simulation, on chain and in pricing.ts | equal | ok |
| /api/quote listed false where the chain refuses | 0 mismatches of 44 sampled lines (api, simulation and local pricing.ts agree) | 0 | ok (local) |
| foreign instruction, fee payer not the house | 400 ForeignProgram, 400 FeePayerNotHouse | refused | ok (local) |
| SetComputeUnitPrice, RequestHeapFrame, SetLoadedAccountsDataSizeLimit, second SetComputeUnitLimit | 400 ComputeBudgetKind x3, 400 TwoCuLimits | refused | ok (local) |
| units above 1.2x simulated | 400 CuLimit | refused | ok (local) |
| two open_position instructions | 400 OneInstruction | refused | ok (local) |
| wallet counter growth after one house-paid open | 1,523,680 | [1,513,680, 1,523,680] | ok (local) |
| sends 1 to 20 land, 21 to 30 are 429 | 20 landed (counter read 20), 10 x 429 wallet-sends | 20 and 10 | ok (local, wallet funded by a self-paid faucet) |
| claim without the owner's signature | 400 SignerCount | refused | ok (local) |
| claim signed by a second keypair | 403 NotOwner | refused | ok (local) |
| POST /api/crank from a stranger IP | ran [], selfPaid [], no create pass, one rl:crank key | same | ok (local) |
| /api/house balances and low lines | fee payer, crank and vol authority equal the chain, no low line | equal | ok (local) |
| no KV key with a TTL under 60 s | rl keys expire about 172,800 s out, fit keys 90 d | at least 60 s | ok |
| */5 handler writes fit:* | one fit:{ts}:{minute} key written by a manual run of the handler | keys appear every 5 min | ok (local), cron registration waits for the deploy |
| fresh Turnstile faucet is send 1, consumed token refused | send.test.ts covers the four Turnstile cases against mocks | 200 then 403 TurnstileFailed | pending a human Turnstile solve |
| below the reserve: key signs nothing, self-paid record and settle | script phase written | ran [] | waits for the deploy |
| record and settle on the crank key, self-paid void, claim and close | none due | per SPEC 6.1 | pending the first settlement |
| 5-claim batch decodes five Claimed events | none final | records equal events | pending the first settlement |
| claim appears in /api/positions after the Position is gone | none claimed | present | pending the first settlement |
| lazy fit and post, /api/market under 500 ms | one lazy post ran locally (6.9 s wall, 5,000 lamports) | under 500 ms cpuTime | waits for Workers Paid |
| vol authority falls 5,000 per lazy post | 5,000 per post_curve in the scripts | 5,000 | waits for Workers Paid |
| stale-curve recovery with LAZY_POST_PAUSED | n/a | lists again within 90 s | waits for Workers Paid |
| curve age p99 under 50 s | n/a | under 50 s | waits for Workers Paid |
| wrangler tail cpuTime per route, scheduled handler | n/a | 50 ms p99, 5 s | waits for Workers Paid |

### Run 2026-10-17T22:05Z (Rook, by hand)

- `DAYS=0 node scripts/open-position.mjs`: create_expiry 2026-10-18T08:00Z `4vbVHn9gBm11ZUXNhxH4drzHRJsNdzCGhdN99jpp6XM3` (signature 4anEVH1CeTpWCvezw1HnUzC5GhYXm9w7pVTSD71pr6Lo7ySXtUYtcdPMkc4kT2URNm7HWZjsaFmQYL9tHSZKb8nj), then the smile fit refused the 10-hour tenor (weighted rmse 2.79 vp against the 1.5 bound, SPEC 3.5 as designed): no curve, no positions; the 08:00 crank should record and settle an empty expiry.
- `DAYS=1 node scripts/open-position.mjs`: the 2026-10-19T08:00Z expiry created, curve posted, one $10 position opened (q, Y, net equal pricing.ts; 44 quote samples, 0 mismatches). First settlement with a position at stake: 2026-10-19 08:00 UTC.

## Pages

- 2026-10-18, project `leanpaper` on the personal account, production branch `main`, URL https://leanpaper.pages.dev (first deployment `https://d0110aff.leanpaper.pages.dev`, 4 files: index.html, the JS and CSS bundles, favicon.svg). `wrangler@4 pages project create` (4.151.1) now delegates to the Workers-based Pages and failed with nothing created; the project was created on Cloudflare Pages with `--force`, as wrangler's own notice says, which assigned leanpaper.pages.dev (the Worker's APP_ORIGIN and the Turnstile hostname). Deploys are `cd app && npm run build && bin/cf personal npx wrangler@4 pages deploy dist --project-name leanpaper --branch main --commit-dirty=true`, no `--force`.
- No `_redirects`: with no 404.html in the build, Pages serves index.html for unknown paths (`/positions` and `/p/:id` answer 200 text/html).
- 2026-10-18, after the M5 review fixes: Worker version `0737b796-34cd-487a-907a-4c61e80824b8` (positions `net` once, `refuse` with an error slot), Pages production deployment `69568b86` on branch `main` (the repo branch is `master`, so `pages deploy` needs `--branch main` or it lands as a preview alias; `af8c5453` was such a preview), bundle `index-B1zKhRWt.js`. Fixes: selectable addresses on How, `worst50.json` (an Ended group of exactly 50), the copy gate no longer skips `bet.tsx`, `open()` returns while the quote is not fresh and the fix buttons disable, the position rows join stake and payout with the arrow character.

## M5 checks

`got | expected | status`. The app's numbers come from `/api/quote` and `/api/build` only; `scripts/quote-checks.mjs` compares them with the program's simulation, `scripts/shot.sh` takes the screenshots and runs the brave-eval and grep gates.

| check | got | expected | status |
|---|---|---|---|
| (A) 50 random sentences: screen net (`usd(quote.net)`) and micro-USDC net against `/api/build`'s simulated Position | 50 of 50 equal (27 on 1792396800, 23 on 1792742400, stakes 2.18 to 59.83 USDC, tolerance 0.5, 1 or 2%) | equal | ok |
| (A) the shown min_payout floor sent to `/api/build` | 50 of 50 built a message; every floor a cent multiple at or under net | accepted | ok |
| (B) 20 random (date, side, strike) triples: integer max_stake | 20 of 20 passed the caps and stopped only at the token transfer (InsufficientFunds: the test wallet holds 60 USDC, max_stake 116.57 to 932.35 USDC; open.rs runs the caps before the transfer) | admitted by the caps | ok |
| (B) max_stake + 1 micro-USDC | 20 of 20 refused with TicketCap (6014) | a cap error 6014 to 6017 | ok |
| (B) the 1,900 USDC bucket variant of SPEC 8 M5 | not run: no devnet wallet can hold it (faucet 100 USDC a day) | C2 binds | carried to M7: cover the `[C 19]` figure with a litesvm simulation against a pre-filled bucket |
| (C) every listed strike at min_stake | 0 failing of 58 (12 Above and 12 Below on 1792396800, 17 and 17 on 1792742400) | 0 | ok |
| race guard (push publish_time and curve_ts read before and after each item) | 2 retries (the Worker answered from a spot one push older), 0 raced | 0 raced | ok |
| computed font-size of input, textarea, select at 360 x 780 | 16 px minimum over 4 fields with the strike, date, amount and confirm sheets open; 16 px on /stake | >= 16 | ok |
| worst fixture at 320 x 780 and 390 x 844 on /, /positions, /p/<worst id>, /stake, /how | scrollWidth - clientWidth 0, largest rect right equal to the width, 0 clipped overflow:hidden boxes at root 32 px | 0, at most the width, 0 | ok |
| tap targets at 390 on /, /positions, /p/<open id>, /stake, /how | 0 buttons or links under 44 x 44 | 0 | ok |
| computed contrast on the ground | muted text 4.85, input border 3.33, primary button 6.16 | >= 4.5, >= 3, >= 4.5 | ok |
| SPEC 7.11 pre-flight greps and the copy greps over app/src, app/index.html, app/public | 0 for dashes, maximum-scale or user-scalable, 100vh, userAgent or ontouchstart or maxTouchPoints, the worst fixture param, outline none, word-break break-all, transition all, bet or trade or odds, guaranteed or safe | 0 | ok |
| screenshots at 390, 1280, 320 | 98 PNGs: the 12 Bet states (live, spot stale, stale, keeper, paused, closed, off band, over max, no wallet, loading, empty, the live API), the 10 Position states of live.json and the worst one, Positions, Stake and How in live, empty and worst, and the 7 sheets; viewed | every 7.2 and 7.5 state | ok |
| `npm run typecheck`, `npm test`, `npm run build` in app | pass, 4 format tests, one 631 kB bundle with no fixture in it | pass | ok |
| `npm run typecheck`, `npm test` in worker | pass, 78 tests (4 new for errorName) | pass | ok |
| Pages deploy | https://leanpaper.pages.dev serves the app; `/favicon.svg` 200 image/svg+xml; `/positions` 200 text/html; the Worker's CORS answers that origin | serves | ok |
| the deployed app on the live API | chance-paused line with a strike in the sentence while the curve is stale, `BTC $81,144.23 · Pyth · 191 s ago` | 7.2 stale state | ok |
| How numbers against `/api/house` in the same minute | vault $100,040.00 and 100040000000; fee payer 5.969726 SOL and 5969726400 lamports | equal | ok |
| Turnstile faucet in a browser | headless browsers fail the widget | a human solve on leanpaper.pages.dev | pending a human Turnstile solve |
| won, lost, refunded from KV claim records | fixture records only (no settlement yet) | real records | pending the first settlement (M6) |
| motion and touch | verified from code only | a phone recording | pending Rizki's phone |

### Run 2026-10-17T23:34Z (by hand)

- `node scripts/quote-checks.mjs`, a sending run: it posts the curve from the vol authority (like `open-position.mjs`) so `/api/build` never needs the Worker's own fit on Workers Free. CLAUDE.md lists it as the fourth sending script (Rook, 2026-10-18). Expiry 1792310400 skipped (curve not postable: weighted rmse 3.30 vp > 1.5). 15 post_curve sends from the vol authority, 75,000 lamports: 38wSoLkKF1Ng4Y6en8rwfwA7xrP1Bp3RjQZtPyMUYujr79TPfs9YVjbNjuJ4xA8jnKVQWrm7LY4AoBy72a4uofMP, T2YiFgcshf3Rep85RCm5SYohgBcEagpRMNR1AMbyichUVw13N1z5V8FGjYh2mNN5SvazGveGBuX8pNGnyMwTDug, 236YuLjhKDTZNkVXJrtxkdAEKgt42V1mfdVss8R5kD637S6eWmErZjHNPWLRdPH8dqkBuS4HZYc1WrhaJqNYuP2C, 4ofjWijDZf55hwxyru6uM7uzGaqsX26zSWXHetUb2jL9nPN8FNPRt5XgHW66jqJAwLXvtPyYhRSFQ9FJpcKkRZCP, 4fQpdk9CjchoCgMJ6XTJv5k4oS33MzrSeh9u5TLv5F1LGayi9pjUKunkQ1esxQsrz7nT4XhnrQho22hUQ5Cntavw, 35mzawx7nM2rorELG19NzSbXN9bce6pM9GmHygfz5yMV8WiczW35R4LqBvT3eNpLf9g6p4y8BbwQZwcMpYnXnLcf, CvaJxC1WtyeVCiGXRbreVYm5N563BGnF2xrVUuDhvECVz9PCWAsAYSqNnhHRhVNDm1WYdp4R5tBpYR9icCJzVXn, 4Xiw7bQ324kHDqSF7W3m6hJH3uSyyXrYENcefe7tg8JN9dLNNY2bEP4yWV13fJHfFCHU5kaLbz7Y2JrqNjUpKSyn, 3xZfVT5yUunAReJ3diPhUKyT64f3J5LsoDnApMQWXCnzfe6w2EprJF8xpRnQRGsQPqKLQeHxtLvgJwGgzBDfQAi6, DayBugQhTJ5XmrLyc57P2MXns2ftNGuZHCA3qSXUuxfetQ43oCKf2uKk5qC5poyRogKRLZ8DmjzGq5tS214aZ7N, mnfEgyCvjF1KfrFuE6udncEV1bqpFxjijGi3dL78epv3j54h4bsD3jgr1mJeF9PjozYkYgwsK4exerCm4FLKJhU, 2bb1grUf1zmxNUhMgSdZvswkRAL67gyS4sG51QXhje42CJQ7nj6eo4HG17xd2kERGmoLeTDy8T92J1bdDSCbm3Gu, PvAQQmamPizSNV8NVupk8wecrCGkKeQMSANixJwscrkrhSsLdp4D3Nk1BhpxiEsWq4uWJNMmdQY8iBjhjDG1nfp, 5XqgtyWro1SqGL8N8zAVy1XsSgU9DBTgV4UVmwQJrXbgn6c3wrExGjqJ8m9mpkLcPSEhS5oSPyfH1fzFM4172Gaf, 3tNyWvpR1gAKyt88zPSRXsABGXFet6FX2E8Vfa2aG4rnA7oFWrgFPUMvcbWbdrAZNq6oyavJxNJg3wgy6nyiQzKA. No open_position was sent: every open was a `/api/build` or `simulateTransaction` simulation. Exit 0, 244 ok rows, 0 mismatches.

## M6 soak plan (written 2026-10-18 by Rook; one row per calendar day, filled as it happens)

The crons run on the Free plan: the record, settle, void, claim, close and sweep passes need no fit, so they run; only the `*/5` fit fails (10 ms CPU) until Workers Paid. Each day's check: `print:*` recorded inside [08:00, 08:15] UTC, `settle_expiry` landed by 08:15:33 or the next `*/5` pass, every claim cranked, `node scripts/check-invariants.mjs` true at a sampled block, Positions shows the result states, crank balance above the reserve, no low line.

| day (UTC) | expiry | positions | what is tested | result |
|---|---|---|---|---|
| 2026-10-18 | 1792310400 (created, no curve: the 10 h fit was refused) | 0 | the record and settle passes on an empty expiry, close_expiry rent return | |
| 2026-10-19 | 1792396800 | 1 ($10 Above 81,750) | the first real settlement, a Won or Lost claim with LEAN, the claim indexer, I1 to I3 and I13 | |
| 2026-10-20 | to open | | the `0-14 8` trigger removed before 07:40 UTC, a visitor's `POST /api/crank` at about 08:07 records, the 08:15:33 settle | |
| 2026-10-21 | to open | | `CRANK_RECORD_PAUSED=1` from before 08:00: the 08:15:33 void, every position Refunded | |
| 2026-10-22 | to open | | `CRANK_CLAIM_PAUSED=1`: one position left unclaimed shows `Sending to your wallet` and the owner's claim through `/api/send` lands | |
| 2026-10-23 | 1792742400 | 21 | the five-claim batches, Claimed events equal the records | |
| 2026-12-03 | 1796284800 | 1 ($10 Above 60,500, test wallet) | the first settlement on the relayed print: record, settle, a Lost claim with LEAN, close, all by the cron | record `5moKLuAx...` in the 08:01Z firing: price 56,038.57584387, `publish_time` 1796284817 (08:00:17Z, 17 s into the window); `settle_expiry` `4TqLG49v...` by 08:16Z, `i_star` 16; claim `5BQxmyE4...` at 08:15:4xZ: Lost, 0 USDC, mint 160.4866 LEAN (the token's whole supply); expiry closed by 08:21Z. Crank 3.03765 to 3.03665 SOL over the day's passes. `/api/tape` showed the row from 08:15:42Z, missed it for one read at 08:21:37Z (an isolate whose claim list was up to a minute old, as designed) and has it since. Not run: `check-invariants.mjs`. |
- 2026-10-20, Pages production deployment `d92a49ef`: `app/functions/_middleware.ts` gates every path behind a password cookie (`lp_gate` = sha256 of the Pages secret `GATE_KEY`, 90 days; POST `/__gate`; 401 with a form otherwise, `noindex` on every response). Key at `~/.config/leanpaper/gate.key`. The Worker API is not gated (CORS to the app origin only). Public again: delete the file, redeploy, `wrangler pages secret delete GATE_KEY`.
- 2026-10-20, paused (Rizki): the Worker's three cron triggers removed (`PUT .../workers/scripts/leanpaper-api/schedules` with `[]`) and its workers.dev address disabled (`POST .../subdomain` `{"enabled":false,"previews_enabled":false}`; the PUT form answers 10405 with a bearer token). The API now answers 404, the site stays gated. Open devnet positions do not settle while paused; expiries that miss their record window void and refund once resumed. Resume: `cd worker && bin/cf personal npx wrangler@4 deploy` re-registers the crons and workers.dev from wrangler.toml (secrets persist).
- 2026-12-02 00:55Z, resumed (Rizki, after the hackathon rules allowed existing projects): `cd worker && bin/cf personal npx wrangler@4 deploy`, version `efa33c52-36cb-4ad5-9017-ae029382e8a1`; crons `0-14 8 * * *`, `15 8 * * *`, `*/5 * * * *` registered, workers.dev on, preview URLs on by default (not set in wrangler.toml). `/api/house` 200, `/api/market` 200, Pages 401 (gate kept). The sponsored devnet Pyth BTC push account last published 2026-11-27T08:00:36Z (`age_s` 406508 at deploy): records cannot take a fresh print until it moves.
- 2026-12-02 02:30Z, oracle read (no send): the devnet BTC push is retired, not late. Pyth ended the sponsored Solana pushes of BTC/USD and ETH/USD (notice 2026-10-21, effective 11-15; devnet shard 0 last moved 2026-11-27T08:00:36Z) and Hermes takes a paid key since 2026-08-26. `read_spot` refuses the print in `create_expiry`, `post_curve` and `open_position`, and no print can fall in a record window: no expiry exists and none can be created. The four October expiries voided at 01:05Z (`VoidExpiry` x4 on the crank), refunds claimed by 02:00Z (`unclaimed` 0), crank 3.04988 SOL. Probe: Pyth's pusher `4p16wya1...` lands BTC/USD on Fogo mainnet shard 0 (same address) every 65 s; its VAA transaction replayed on devnet simulates clean (84,442 CU), and the Wormhole receiver, Pyth receiver and push oracle binaries, the signer set and the data source are the same on both chains. The `UpdatePriceFeed` half was not simulated (needs the VAA account on chain). Nothing built; the choice of fix is with Rizki.
- 2026-12-02 02:47Z, the print relay (Rizki: "Relay now, mainnet later"): Worker version `1a005c00-6ccb-4569-903a-b82c4fcfef5e` (repo 6a28cef), crons `* * * * *`, `15 8 * * *`, `*/5 * * * *` (the every-minute trigger replaces `0-14 8`: relay, then the record pass in the 08:00 to 08:14 firings), vars `RELAY_PAUSED=0`, `RELAY_SOURCE_RPC=https://mainnet.fogo.io`. The new cron first fired about 10 minutes after the deploy. First print 02:57:25Z: `5JEsRa6DnZMzDAvB1LLYLd8ZBUSjHazwY2mmpmG8dCWm2USezZ2kdRAyoVWZwLWuSqJnd8zBZfAr6eZ6gdbEeMHy` (create with seed, `InitEncodedVaa`, `WriteEncodedVaa`, `VerifyEncodedVaaV1`) and `U6bPW4r3CCeBZQKzA6ZvyakGrCPoaj47i8i9gWVjNpB6KD14rt6G7jHuedWhVNKUbuDVqUseyRkrbcepw7grUnv` (`UpdatePriceFeed`, `CloseEncodedVaa`), 5,000 lamports each, crank 3.04988 to 3.04987 SOL, VAA account `GdpcZAL8Mk45aQNoeeDaApwAAamWC2mLbiJj5xKcBpB3` gone after the run; `/api/spot` $59,645.37, `publish_time` 1796180061. That run was the first execution of the `UpdatePriceFeed` half and of treasury 0. With three tries on the newest source transaction two runs in three answered `not newer` (nodes of the public Fogo RPC return null for a transaction a minute old), a print every 3 minutes, `age_s` up to 230. Version `3b0733da-4c1c-4778-9e4e-b9cf1215cb07` (repo 9d2ef17, 03:09Z) asks six times: 4 pushes in 6 firings from 03:10 to 03:15Z, the other two `not newer`, `age_s` 189 at the worst sample. Firings ran 3.5 to 11.9 s wall, 6 to 99 ms CPU on Workers Free, outcome ok. Not yet seen: a record pass behind the relay (first at 08:00Z on a date with an expiry; the 08:15Z create pass of 2026-12-02 makes the first expiries), the leftover close and the funded-address sweep (unit tests only). The account is on Workers Free (no subscription listed), so the 50-subrequest cap is shared by the relay (41 at the worst) and the record pass of the same firing.
- 2026-12-02 05:28Z, Pages production deployment `e87a5c1c` on branch `main` (Rizki: "implement live. and for the app too"; repo faea7e7): the landing at `/`, the Bet screen at `/app`, the Night desk app (872526f, never deployed before), the How sentence on the relay. Bundle `index-DuwQ8f6B.js` (660 kB), `index-BAPT5sqO.css`, the self-hosted Martian Mono. The gate is kept (`/` answers 401 with the form without the cookie, `noindex` on every response). With the cookie: `/`, `/app`, `/how`, `/positions` 200, the bundle holds the landing headline, the chart legend and the How sentence, no fixture data; the Worker answers the site origin (`access-control-allow-origin: https://leanpaper.pages.dev`). Not looked at in a browser on the live URL: the page with a date open (none exists until the 08:15Z create pass), the hero demonstration in motion.
- 2026-12-02 10:30Z, first dates and position on the relayed print: the 08:15Z create pass made expiries 2026-12-03 to 2026-12-06 (vol authority 1.5643 SOL after the rents, crank 3.04735); `/api/spot` `age_s` 99 at 10:22Z. One position on Rizki's word ("Open it"): `DAYS=0 node scripts/open-position.mjs`, test wallet, expiry 2026-12-03T08:00Z, Above j 33, stake 10 USDC, chance 26.8255%, q 312101 ppm, gross 32.040909, net 31.600090 USDC; simulation, chain and `pricing.ts` equal; `open_position` `2E2cNv9wjbVJHihvH1PJXGshrKqw1oGZD46sUfFzLVHL3gefdoLmGG4PwT55ARoe3DBF5Qg7y24fTnDGmUS4DVMW`; wallet SOL fell by 767,200 lamports (the script's printed expectation of 1,503,680 rent plus fee is stale); two `post_curve` sends from the vol authority (`c4TATEoD...`, `5mFDPbcZ...`); `/api/quote` against the chain over the ladder, 0 mismatches of 44. Expected next: record at 08:00 to 08:02Z on 2026-12-03 behind the relay, `settle_expiry` at 08:15:33Z, the claim.
- 2026-12-02 10:40Z, relay reads blocks: Worker version `b3711f9e-65ae-4816-94b0-edfa1b5e9da1` (repo c1d5ab6), Workers Logs on. Before it, from about 10:05 to 10:27Z, pushes came 60 to 240 s apart and `/api/spot` `age_s` reached 299 (cap 400); every run that pushed was fine, the others had found nothing newer. Measured on the source: `getTransaction` null for 11 of 28 recent pusher transactions (those 35 to 115 s old), `getBlock` of the same slots served 28 of 28 (7 transactions, about 10 kB). After the deploy, 36 samples of `/api/spot` over 12 minutes: `age_s` 26 to 128, one run in twelve without a push. Pages production deployment `75d5bfdb` (bundle `index-DWIPsa8i.js`): the landing asks `/api/market` for its date (the furthest open one), so the keeper fits and posts it; before that the live landing showed its no-price line with four dates open. Seen against the live API through the dev proxy at 10:26Z: above $61,000 on Sun, Dec 6, $10 gets $31.24, chance 28.9%, the chart on the week from Nov 25. KV on Workers Free at 10:45Z: 162 writes today (cap 1,000 a day); the `*/5` fit log writes one key per open date, about 1,150 a day with four dates.
- 2026-12-03 05:35 WIB (22:35Z 12-02), Pages production `01c53036` from branch `skeuo-app` (130f344 plus master): the skeuomorphic Bet screen and landing, on Rizki's word ("Deploy now, you test"). Gate kept (401 without the cookie). Rollback: re-promote `75d5bfdb` (the flat build) in the Pages dashboard or `git switch master && cd app && npm run build && wrangler pages deploy dist --project-name leanpaper --branch main`. Worker, same night, from master: `aa66ad6b` (putPost guarded), `7b23b42c` then the type fix and `a785a027` (house: one answer per isolate per minute, KV list failures degrade; positions claim list degrades; fit log every 30 minutes, `FIT_LOG_EVERY_MIN`). Cause: `/api/house` answered 500 from about 21:00Z 12-02, "KV list() limit exceeded for the day" (Workers Free, 1,000 lists a day; the landing polls it each minute per tab, two lists plus one per open date each time). Rizki chose Workers Paid (he enables it in the dashboard).
- 2026-12-03 06:20 WIB, Workers Paid on (Rizki, "turned on $5. make sure you put a cap"; subscriptions show `workers_paid` at $5 monthly). Worker `2d6c83cf` from master 4470885: a per-client limit of 120 requests a minute per isolate on `/api/*` (429 before any route runs, in memory, no KV), a 15 s per-owner memo on `/api/positions/:owner` (one KV list each), `[limits] cpu_ms = 5000` (the fit runs 0.8 to 1.8 s), fit log back to every 5 minutes. Cloudflare facts (docs read 2026-12-03): the Workers spending limit covers requests and CPU after included usage, not KV; when reached, every invocation is refused, crons included (relay and settlement stop) until it is raised or the billing period renews; dashboard limits have no email until one is added through the API or `cf` CLI with Billing Edit. Expected monthly use stays inside the included amounts (10M requests, 30M CPU ms, 1M KV writes and lists, 10M reads). The account limit is his to set in the dashboard (Billing, Spend Management, Workers).
- 2026-12-03 07:55 WIB (00:55Z), the site pass and three features in production behind the gate: Worker `e75bb3bb` (adds `GET /api/tape` and `liab`, `premiums` on `/api/market`; spend guards kept), then Pages `2d4f1cd5` (bundle `index-BmBJiuff.js`), both from `skeuo-app` 5018518. Checked live: `/api/tape` 22 rows (the open 12-03 position and the October refunds claimed 12-02, so ended rows read real KV), `/api/market` 65 `liab` values per date; gate 401 without the cookie, all five routes 200 with it. `shot.sh` 201 ok before the deploy. Rollback: Pages `01c53036` (printer only) or `75d5bfdb` (flat); Worker `2d6c83cf` (guards, no tape).
- 2026-12-03 08:30 WIB, his faucet failure diagnosed in his Brave through the browser extension: the build answered (three `POST /api/build` 200 in the Worker log at 01:03 to 01:04Z), the wallet refused before any popup with `WalletSignTransactionError: Blockhash is invalid or can not be validated`: Brave Wallet was set to Solana mainnet and validates the devnet blockhash there. Fix on his side: Brave Wallet network to Solana Devnet. App: a wrong-network failure line in the wallet tray and on Bet (Pages `d8b2c451`), the wallet's own error logged to the console (Pages `fca23707`), a lazy post that does not land logged by the Worker (`80e655e5`). The stale chance he saw (101 s) was one failed post: over three minutes of polling afterwards the curve was posted every minute and never older than 41 s.
- 2026-12-03 09:00 WIB (02:00Z), M7 fixes live: Worker `95533526` from `skeuo-app` 04dc289 (review notes `deployments/review-m7.md`). After it the relay landed a print each minute for three minutes (`age_s` 44 to 98), so the new simulation with the payer account returned works against the real RPC. The app half (a send with no clear answer reads as unconfirmed) ships with the next Pages deploy.
- 2026-12-03 09:55 WIB (02:55Z), Pages production from `skeuo-app` 05cbe12: the chart as a monitor behind the printer, the graphite top bar, the landing's $10 story on the monitor; also the app halves of M7 (a send with no clear answer reads as unconfirmed) and the wrong-network line. `shot.sh` 253 ok before it. Gate kept. Rollback: Pages `d8b2c451`.
- 2026-12-03 10:30 WIB (03:30Z), test activity on Rizki's standing word ("Yes, daily until 12-08"): `node scripts/open-spread.mjs` from the test wallet (110.46 USDC before, 65.46 after). Opened: 2026-12-05 Above $60,500 $5 (28.1%, net $15.67) `4KPMh2EL...`; 2026-12-05 Below $59,000 $20 (59.6%, net $45.87) `5XHzMgNK...`; 2026-12-06 Below $60,000 $15 (39.4%, net $23.41) `4HL71aZm...`; 2026-12-06 Above $59,000 $5 (59.4%, net $8.04) `xqMu8LZ1...`. The 2026-12-04 date has no curve: the fit refused it (weighted rmse 1.98 vp against 1.5), as the one-day dates did in October; retry before its cutoff at 02:00Z 12-04. Also on the record: his own first position from Brave Wallet `LKjg..k7`, $100 Above $62,000 on 2026-12-06 (02:54Z), the first real-wallet run of faucet, sign, send and print.
- 2026-12-03 11:00 WIB (04:00Z), Pages production `65922ea5` from `skeuo-app` 3e94d67: whole focus rings, the date tray as a desk calendar that prices unpriced dates when opened, Predict in the bar, the wordmark to the landing, a key back from a position, every tray with a Close key and a history entry, the monitor moving up with the slip during the print. `shot.sh` 337 ok before it. Gate kept. Rollback: Pages `02e6f4db`.
- 2026-12-03 12:20 WIB (05:20Z), UX audit second pass live behind the gate, from `skeuo-app` 244164d: Worker `71fc3db4` (owner on `/api/position` rows, `opened_ts` and `spot_open` on claim records, house lines name keys by their job; 115 tests) and Pages production `6a98758c` (bundle `index-DtmbQQo8.js`; `shot.sh` 371 ok before it). Verified live: 401 without the cookie, five routes 200 with it, the new strings in the bundle, `owner` on a live position row. Rollbacks: Pages `65922ea5`, Worker `95533526`.
- 2026-12-03 12:45 WIB (05:45Z), from `skeuo-app` 8795fe0: Worker `e984fe67` (`token.faucet_next_ts` on `/api/positions/:owner`) and Pages production `5c0f1668` (the wallet tray names the faucet cooldown and when the next 100 is ready). Cause: Rizki's wallet took its 100 at 02:52Z, put all of it in one position and asked again; `FaucetCooldown` had no line. Checked: typechecks, 115 Worker tests, one shot of the tray on a new `cooling` fixture, the live API returning 2026-12-04 02:52:25Z for his wallet; the full `shot.sh` was not rerun. Rollbacks: Pages `6a98758c`, Worker `71fc3db4`.
- 2026-12-03 12:55 WIB (05:55Z), on Rizki's word ("1,000 every hour"): `node scripts/set-faucet.mjs 1000 3600` from the admin key, `set_params` `2AjwnUYL3DCSbcnygaYmxxxAfKoh6XaFrESFqTf2JpGS7PCs3xV8T3Uj4tGjUGeCtFNWLnmo3dZSWKX9vGkLciVg`: `faucet_amount` 100 to 1,000 USDC, `faucet_cooldown_s` 86,400 to 3,600; the script read every other parameter back unchanged. Then from `skeuo-app` 4f73aa7: Worker `026ccdbe` (`token.faucet_amount`) and Pages production `1e00a1a8` (the tray reads the amount from the chain). Live API for his wallet: amount 1,000, next take already open. Rollbacks: Pages `5c0f1668`, Worker `e984fe67`; the faucet goes back with `set-faucet.mjs 100 86400`.
- 2026-12-03 15:08 WIB (08:08Z), public (Rizki: "the goal is to submit everything today"; his answers: gate off and repo public now, MIT, everything kept, AI voice-over for the videos). From `master` 785e0c4: `app/functions/_middleware.ts` deleted and Pages production `1d109c89` deployed (`https://leanpaper.pages.dev/` and `/app` answer 200 with no cookie); Worker `08a412f1` (a date whose print is recorded but not yet settled reads `recorded` on `/api/house`, where it read `closed` with no transaction from 08:01Z to 08:15Z; How shows it as "settling"); `LICENSE` (MIT). The Pages secret `GATE_KEY` is still set and unused (the delete command wanted a prompt). Repo: `github.com/WolfurX/leanpaper` created private and pushed (`master`; the push scan found no secret); the public flip is his line, since the history scan stops on his first name and `/home/rizki` in specs and briefs (0 secrets, 0 e-mails, one commit identity). Rollback of the gate: `git revert` the deletion, redeploy Pages, `GATE_KEY` is still there.
- 2026-12-03 16:25 WIB (09:25Z), submitted (Rizki: "submit"): "lean paper" entered in Solana's Perps and Prediction Markets hackathon from his account, project page `https://hackathons.solana.com/hackathons/perps-and-prediction-markets/projects/14e159a5-3609-41e9-b971-01992a181676`, text as in `deployments/submission.md`, links to the repo (public since about 15:40 WIB, his flip; GitHub secret scanning and push protection on) and the demo, no bounty track. The two video links are still to add; edits are allowed until 2026-12-08 21:00Z.
- 2026-12-03 15:53 WIB (08:53Z), one position for the pitch video's signing scene (my reading of his standing daily test-position word, told to him): test wallet, through the live site with an injected Wallet Standard wallet, `open_position` `1aXtH31X...`, position `4K6QvZDQ...`: $10 Above $58,000 on the 2026-12-06 date, pays $33.91, fee 10,000 lamports, 63,516 CU. Test wallet 65.46 to 55.46 USDC.
- 2026-12-03 17:02 WIB (10:02Z), Pages production `631e9961` from `master` 5275062: the house section on the landing and the book on How show the date with the most stakes (2026-12-06: reserved $684.61, worst case $814.31, stakes $130.00 at 10:00Z) where they showed the newest date, empty the day it is created. Checked: typecheck, build, one shot of the landing from the local build on live data; `shot.sh` not rerun.
- 2026-12-03 17:45 WIB (10:45Z), the submission edited on Rizki's words ("tick Helius", "add the videos"): the Helius track ticked, pitch and technical video links added; the project page shows GitHub, Demo, Pitch Video, Technical Video. The videos (2:23 and 3:19, made from the live site with a generated voice) are served by a separate Worker with static assets on the same Cloudflare account, `leanpaper-video` (`https://leanpaper-video.leanpaper.workers.dev/pitch`, `/technical`), which answers Range requests itself because the static host does not; its source is outside this repo.
- 2026-12-03 20:05 WIB (13:05Z), a production fault found and fixed while testing (my call, told to Rizki): `/api/market?expiry=1796976000` (the 2026-12-11 date, the Bet screen's default) answered 500 on every request; the Worker's log: "This promise was created by a request that has since ended, so it can never settle". Cause: `lazyPost` kept its attempt as a promise in isolate memory and a headless page load of mine was cut mid-post, so every later request of that isolate awaited a promise the runtime would never settle. The send admission chain (`limits.ts`) and the tape read (`tape.ts`) had the same shape. Fix: `worker/src/lib/turn.ts` (SPEC 6.2), Worker `fa5d7cbb` then `430fcc5e` (the post bound 12 s to 8 s); rollback `08a412f1`. Checked on production: three requests cut after 0.4, 0.8 and 1.5 s, each next request answered 200 with a fresh post (about 16 s at the 12 s bound); `npm test` 122 of 122, the tape test red on the old code and the admission test hanging on it.
- 2026-12-03 20:20 WIB (13:20Z), the guest key (Rizki: "go for it"): Pages production `550e6747`; rollback `631e9961`. A visitor with no wallet takes "Use a guest key" in the wallet list (`app/src/lib/guest.ts`, SPEC 7.7). Checked: the key's signature on a built faucet message verified with Node's Ed25519 and `/api/send` refused it only for the missing Turnstile token; on the live site in headless Brave the key connected and, funded through `scripts/fund-guest.mjs` (faucet self-paid by the test wallet, `2nZXysSs...`, since Turnstile does not pass headless), opened `GHdx6CYJ4TY3N61VLZpg4PHjgAr4PcJXHTHoBNjbDop8`: $10 Above $56,000 on the 2026-12-11 date, pays $34.56 net, guest `9PujHqRp...` 1,000 to 990 USDC. Not checked: the faucet's Turnstile step from a guest key in a real browser; `shot.sh` not rerun (its wallet-list gate is updated).
- 2026-12-03 21:25 WIB (14:25Z), the independent review of 517c67b's admission change (one reviewer agent, read-only; verdict "fix first") and its fix: a live admission slower than its 3 s turn was taken over and its late writes then stood over the counters, in KV and in the isolate's own record, undoing every charge admitted meanwhile (the reviewer's run: global at 997 of 1,000, six sends admitted where three fit). Now a holder that lost its turn fails closed and its write does not stand (`limits.ts`, `turn.ts` hands the work a `mine` check). Also from the review: turn tests that could pass by takeover now use a bound they cannot outwait, a test for the late finisher, the tape memo stamped after its read, a sweep of marks left on one-off keys. Left as it is, named by the review: a dropped request still stalls its key for the bound (3 s sends, 8 s a date's post, 15 s the tape), and waiters of a post that skips each repeat the attempt. `npm test` 124 of 124; the late-write test red on 517c67b; the turn tests red under three mutations of the helper. Worker `856e8fdc` (rollback `430fcc5e`); after it one send through the live site from the guest key, position `DFrWkRymy8i5MRbpZf9v49XZAt3fD8uWPKRwgUVS7nyn` ($10 on the 2026-12-11 date, guest 980 to 970 USDC), and the portrait video's take before it, `AXCQQHhuUxTd8rtQgzshywVyE89mfF1uBLxWnZckunSx` ($10 Above $57,000 on 2026-12-11, pays $37.82, guest 990 to 980).
- 2026-12-03 21:50 WIB (14:50Z), Pages production `853e7302` (rollback `550e6747`): the landing's board heading takes the board's own date again. Since 5275062 it had taken the busiest date's weekday with the reserve ("Sunday's board, around BTC now" over the table of Fri, Dec 11); seen in the portrait video's frames. Checked on the live page: "Friday's board, around BTC now" over "Fri, Dec 11", and "Every payout is reserved. Here is Sunday's." over the 2026-12-06 book.
- 2026-12-03 22:25 WIB (15:25Z), `scripts/shot.sh` rerun in full on 939bd67 (the first full run since the day's site changes): 370 gates, one failed, the payout book on `/how` in the live fixture, which still expected the first date's book where the page has shown the busiest date's since 5275062. The gate now names that date (2140243200) and passes against `book.py` ("7 bands, Worst case $154.10, $54.00 reserved, within the carve"); the other 369 passed, the new wallet-list gate with the guest key among them.
- 2026-12-03 22:45 WIB (15:45Z), the submission's description edited on Rizki's "ok" (after he signed in again): item 8 (the guest key), "Try it" opening with no wallet needed, and "Path to mainnet"; 4,606 characters, saved with "Save changes", read back on the project page.
