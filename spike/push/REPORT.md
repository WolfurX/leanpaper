# Lane PUSH FEED FALLBACK: report (2026-10-17, run 05:35-05:50 UTC)

Verdict in one line: the sponsored push account works as a mainnet spot cross-check (53 s cadence) but on devnet it refreshes only every ~5.3 min, so it is a weak devnet spot fallback (needs a wide age-based spread) and it is NOT a settlement source.

Secrets: Helius key and Pyth token were read from files into shell variables and passed through env (`K=$(command cat ...)`). Neither appears in any file in this dir (checked with `grep -rlF` for both values, no hits). RPC URLs below are written as `<helius>`. The keypair `/home/rizki/projects/leanpaper/spike/keys/push.json` (pubkey 36FxcjA2uJQch5pNUvfD4hWSGjuemft7ijGzsxUyF7WX) was generated but never funded or used to sign anything: this lane sent zero transactions on any network. All mainnet access was reads (getAccountInfo, getMultipleAccounts, getSignaturesForAddress, getTransaction, getMinimumBalanceForRentExemption).

## Setup
```
cd /home/rizki/projects/leanpaper/spike/push && npm init -y
npm i @solana/web3.js@1 @pythnetwork/pyth-solana-receiver      # web3.js 1.99.0, receiver 0.13.0
solana-keygen new --no-bip39-passphrase -o /home/rizki/projects/leanpaper/spike/keys/push.json
```
Scripts (all in this dir): derive.cjs, sample.cjs, analyze.cjs, config.cjs, txs.cjs, findpush.cjs, direct.cjs, history.cjs, sdkcost.cjs. Raw data: devnet.jsonl, mainnet.jsonl.

## 1. The accounts (VERIFIED)
Push oracle program (both nets): `pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT` (constant in the SDK). Receiver program: `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`. BTC/USD feed id `e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43`.
PDA seeds are `[shard u16 little-endian, feed_id]` under the push program. SDK call `getPriceFeedAccountForProgram(shard, feedId, pushProgramId)` (exported by the package; the instance method `getPriceFeedAccountAddress` wraps it). Same PDA on both nets because same program id:

| shard | PDA | devnet state |
|---|---|---|
| 0 | `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` | maintained |
| 1 | `CQanas4srymHLigVyu56ynJhKZzKYJvBa45VAsTgXSvM` | exists, age 3,678,000 s (42.6 days), dead |
| 2 | `6AqrcddYoHo62S2RPwGpLTqWrQE59fubjndTm2fRJ9Je` | exists, age 80,062,000 s (927 days), dead |

Mainnet shard 0 is the same PDA, owner `rec5EK...` (the receiver owns the account, the push program writes via CPI), 134 bytes, verification level Full, lamports 1,824,130 (mainnet) / 1,823,520 (devnet). Account layout parsed in sample.cjs: 8 disc, 32 write_authority, verification tag (1 byte if Full, 2 if Partial), 32 feed_id, i64 price, u64 conf, i32 expo, i64 publish_time, i64 prev_publish_time, i64 ema_price, u64 ema_conf, u64 posted_slot.

## 2. Devnet sampling (VERIFIED, shard 0)
Command: `RPC_URL="https://devnet.helius-rpc.com/?api-key=<helius>" node sample.cjs devnet 605 devnet.jsonl` (getMultipleAccounts on shards 0/1/2 every 15 s, plus Coinbase BTC-USD ticker as an independent spot reference; clock is NTP-synced, `timedatectl` NTPSynchronized=yes). 41 samples over 600.1 s, 0 RPC errors.

- Age (wall clock minus publish_time), seconds: min 10.0, **p50 179.5, p90 299.9, max 340.6**.
- Only 3 distinct publish_times seen: 05:34:13, 05:39:33, 05:44:51. Gaps between consecutive updates: **320 s and 318 s**. prev_publish_time deltas 319, 317.
- Price change between consecutive updates: 1.7 USD (0.2 bp) and 7.2 USD (0.9 bp). Tiny because the market was quiet; says nothing about a volatile 5 minutes.
- Conf: 75.4 to 80.8 USD (about 9 to 10 bp of price).
- Versus Coinbase at the same instant: push minus Coinbase mean +23.9 USD, |dev| p50 3.2 bp, p90 5.1 bp, max 5.5 bp. The mainnet run on the same minutes had mean +3.2 USD, so about 20 USD of the devnet gap is staleness plus a quiet-market drift, the rest is venue basis.
- Posted-slot lag (context slot minus posted slot): p50 729, p90 1235, max 1388 slots.

Cross-check of cadence from chain history, not just my sampler (`node history.cjs devnet 60`): over the last 60 minutes, 848 signatures reference the BTC shard-0 account, 11 of them carry a push-oracle instruction, all from one payer `4p16wya1Vw2u9w22oah4yXQgySb6eWKRRLMsEXCreish`, fee 10,500 lamports each. Push times 04:51:49, 04:57:01, 05:02:27, 05:07:45, 05:12:57, 05:18:21, 05:23:43, 05:29:04, 05:34:18, 05:39:41, 05:45:18. Gaps **p50 322 s, p90 337 s, max 337 s, min 312 s**. So the 5.3 min cadence is stable over an hour, not a lull. About 268 pushes per day.

## 3. Mainnet sampling, read-only (VERIFIED)
Command: `RPC_URL="https://mainnet.helius-rpc.com/?api-key=<helius>" node sample.cjs mainnet 305 mainnet.jsonl`. 21 samples over 298.4 s, 0 errors.

- Age: min 3.8, **p50 27.5, p90 49.0, max 51.2 s**.
- 6 distinct publish_times; gaps **53, 52, 54, 53, 52 s**. Chain history (`node history.cjs mainnet 15`): 17 pushes in 14 min, payer again `4p16wya1...`, fee 5,000, gaps p50 53, p90 54, max 54, min 50 s. About 1,630 pushes per day. (That script hit Helius 429 rate limits while fetching transactions; the 17 matches the expected 14 min / 53 s, so little or nothing was lost, but treat the count as a floor.)
- Price change between updates: 12.5, 0.3, 17.7, 1.8, 4.6 USD (0.0 to 2.2 bp).
- |dev| vs Coinbase: p50 0.8 bp, p90 1.1 bp, max 1.6 bp. Conf 70.1 to 79.4 USD.
- Posted-slot lag p50 119, p90 218, max 232.

## 4. Is update_price_feed permissionless? (VERIFIED from IDL, no push attempted)
IDL (`node_modules/@pythnetwork/pyth-solana-receiver/dist/idl/pyth_push_oracle.cjs`): one instruction `updatePriceFeed(params {merklePriceUpdate{message, proof}, treasuryId}, shardId u16, feedId [u8;32])`. Accounts: `payer` (the only signer, mutable), pythSolanaReceiver, encodedVaa, config, treasury, priceFeedAccount, systemProgram. There is no authority or whitelist account. Errors defined: 6000 UpdatesNotMonotonic ("Updates must be monotonically increasing"), 6001 PriceFeedMessageMismatch.
On-chain corroboration: in a 300-signature sample of the receiver config account on devnet, four distinct payers (`4p16wya1`, `BQsAeWGM`, `qyjgc94F`, `9rbJhNCG`) ran UpdatePriceFeed (all single-signature txs, payer pays only the base fee). So third parties push; Pyth's pusher is not special. (Those other-payer txs were for other feeds; the instruction is feed-generic.)
What gates it is the data, not the caller: the update must carry a Wormhole-verified Merkle update from Pythnet, and publish_time must be strictly newer than what the account holds. Practical consequence for us: self-pushing needs a signed update from Hermes. See pitfall 1.

## 5. Cost: postPriceUpdates versus a sponsored push (lamports)
Sponsored push (MEASURED from chain, user pays nothing): devnet tx fee 10,500 lamports (5,000 base + 5,500 priority), ~95-105k CU, 1 signature, 2 feeds per tx; mainnet fee 5,000, ~98k CU, 1 signature, 2 feeds per tx. Receiver `single_update_fee_in_lamports` is **0** on both networks (config.cjs, config PDA `DaWUKXCyXsnzcvLUyeJRWou8KTn7XtadgTsdhJ6RHS7b`, min signatures 3). No rent is held by the pusher (the push writes the existing PDA).

Receiver SDK `addPostPriceUpdates` full path (BUILT with the SDK offline against a synthetic accumulator update with 13 zeroed guardian signatures and one BTC message, never sent; `node sdkcost.cjs`): **2 transactions**, 1,149 and 1,102 bytes, 2 signers each (payer + ephemeral account keypair), so **20,000 lamports base fee** plus whatever priority fee. Locked until closed: encoded-VAA account 5,720,080 lamports (998 bytes) plus price-update account 1,330,960 lamports (134 bytes), total about 7.05M lamports (0.00705 SOL). With `closeUpdateAccounts: true` (the SDK default) tx 2 closes both and the rent comes back, so the net cost is the 20,000 base fee plus priority. With `closeUpdateAccounts: false`, rent stays locked.
`addPostPartiallyVerifiedPriceUpdates` (5 signatures): **1 transaction**, 1,186 bytes, 2 signers, so **10,000 lamports** base fee, 1,330,960 rent for the price-update account (refunded when closed).
Observed real flows on devnet from other payers agree: PostUpdateAtomic tx fee 10,000, 2 signatures, ~114.5k CU, payer delta -1,340,960 (= 10,000 fee + 1,330,960 rent); PostUpdate fee 20,150 for 2 signatures with priority.
So: a self-post is 2x to 4x the lamport fee of one sponsored push on mainnet (10,000 to 20,000 versus 5,000 and the pusher serves many readers per push), needs 1.33M to 7.05M lamports of temporary float, and needs a fresh Hermes update. In SOL terms all of it is ~0.00001 to 0.00002 SOL, so cost is not the issue; the Hermes dependency is.
Note rent-exempt minimum from the RPC is 1,330,960 for 134 bytes (5,080 lamports per byte-year with the 128-byte overhead), but the long-lived feed accounts hold 1,823,520 / 1,824,130 (created under an older rent schedule).

## 6. Staleness expressed as a spread (INFERRED, assumptions stated)
Assumptions: BTC annual vol 45% (my assumption, not measured here), S = 81,490, ATM binary, normal model. One-sigma spot move over the age: mainnet p50 27.5 s = 4.2 bp ($34); mainnet max 51 s = 5.7 bp ($47); devnet p50 180 s = 10.7 bp ($88); devnet p90 300 s = 13.9 bp ($113); devnet max 341 s = 14.8 bp ($120). Conf alone is ~9 to 10 bp.
Translate to probability error for an ATM binary with the stale one-sigma move: 24 h to expiry 0.97 pp (mainnet 52 s) and 2.44 pp (devnet 322 s); 6 h 1.9 and 4.9 pp; 1 h 4.8 and 11.9 pp; 15 min 9.5 and 23.9 pp.

## Verdicts
(a) **Devnet spot fallback with age folded into the spread: usable only for long-dated markets, and only if the spread is a function of measured age.** The devnet feed is one update per ~5.3 min (p50 age 180 s, worst case ~340 s). A bettor sees the Pyth price live and can bet into the stale price, so the venue should treat the age as adverse selection: widen by about 1.5 to 2 sigma of age, i.e. ~20 to 30 bp of spot at devnet cadence, which is ~4 to 5 pp of probability on a 24 h ATM binary and unworkable under about 6 h to expiry. On mainnet (53 s cadence) the same rule costs ~9 to 11 bp of spot, ~1.5 to 2 pp at 24 h: workable as a cross-check or last-resort fallback, not as the primary. Required guards: read shard 0 only, assert the account key equals the PDA derived with shard 0 and the feed id (the account is just a PriceUpdateV2 owned by the receiver; an unchecked account could be any update), assert verification level Full, assert feed_id, assert age under a cap (say 400 s devnet, 90 s mainnet), assert conf under a cap, use Clock unix_timestamp for age. Dead shards 1 and 2 exist on devnet and would silently give a 42-day and 927-day old price.
(b) **Settlement fallback: no.** The account holds only the latest print, not the print at 08:00:00. Publish times fall wherever the pusher lands (devnet gaps 312 to 337 s, mainnet 50 to 54 s), so there is usually no print at the settlement second, and there is no history. Whoever calls settle chooses when to read, and any third party can overwrite the account with a newer valid update, so the settled value is manipulable by timing. Settlement needs a receiver-verified update pinned to a publish_time window (the Hermes timestamped endpoint, posted via the receiver, checked `publish_time >= 08:00:00` and `prev_publish_time < 08:00:00`, or equivalent first-print-at-or-after rule). If Hermes access cannot be solved, that is a blocker for settlement, and the push account does not rescue it.

## Pitfalls for M1
1. **Hermes is now gated and our token is not entitled.** `GET https://hermes.pyth.network/v2/updates/price/latest?ids[]=0xe62d...` returns 401 "unauthorized" with no token and 403 "Not entitled: feed e62df6c8... (no grant accepts this feed (asset type 'crypto', instrument type 'spot'))" with `Authorization: Bearer <token from /home/rizki/.config/pyth/api_key>`; same 403 for ETH/USD. `x-api-key` and `?token=` styles give 401. hermes-beta gives 403 "invalid API key"; benchmarks gives the same crypto-spot 403. `/v2/price_feeds` (metadata) works without a token. This blocks every path that needs a signed update from Hermes: spot at open in the same tx, settlement, and self-pushing. Whoever owns the stack lane should check this first; it is the biggest finding of this lane.
2. npm install breaks on Node 26: `@pythnetwork/pyth-solana-receiver@0.13.0` -> `@pythnetwork/solana-utils` -> `jito-ts@3.0.1` pulls a nested `@solana/web3.js@1.77.4`, which `require`s `rpc-websockets/dist/lib/client` and dies with ERR_PACKAGE_PATH_NOT_EXPORTED against the hoisted rpc-websockets 9.3.9. Fix used: `"overrides": {"jito-ts": {"@solana/web3.js": "$@solana/web3.js"}}` in package.json (in this dir's package.json). Also `dist/address.cjs` is not an exported subpath, so the push program id has to be hardcoded.
3. `getSignaturesForAddress(feed)` is mostly reader traffic (devnet 848 signatures per hour, 11 of them pushes). To find pushes you must fetch each tx and look for the push program; use `history.cjs`, mind Helius 429s on mainnet.
4. Devnet transactions can be version 1; `getTransaction` needs `maxSupportedTransactionVersion: 1`, not 0.
5. Only shard 0 is alive on devnet. Hardcode shard 0, never "any shard".
6. Cadence differs 6x between networks (devnet 322 s, mainnet 53 s). Devnet results will look far worse than mainnet will be; do not tune the spread on devnet age and ship it to mainnet unchanged, and do not read devnet pricing quality as representative.
7. Price offset versus a CEX reference is a few bp and the on-chain conf is ~9 to 10 bp, so a fixed spread under ~10 bp is inside the oracle's own uncertainty.

## What is VERIFIED versus INFERRED
Verified (measured): PDAs and account state; age, gap and price-change series (41 devnet, 21 mainnet samples plus chain history 60 min devnet / 14 min mainnet); pusher identity and fees; receiver fee = 0; IDL shape; Hermes 401/403 behavior; SDK transaction count, sizes, signer counts and rent for a synthetic update.
Inferred: that the SDK result holds for a real Hermes update (a real VAA has the same structure, tx sizes may differ by tens of bytes); permissionless by IDL plus four distinct payers, never tested by sending; the volatility-based spread numbers (45% vol assumption); the settlement manipulation argument (follows from the account semantics, not tested).
Not done: no mainnet or devnet transaction, no simulation of update_price_feed, no price-impact test during a volatile minute (the 10-minute windows were quiet: moves of 0.2 to 2.2 bp per update).
