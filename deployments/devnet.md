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
