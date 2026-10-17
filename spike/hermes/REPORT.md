# M0 lane HERMES: settlement print via Hermes

Date: 2026-10-17 ~05:30-05:50 UTC. Verdict: DOES NOT WORK with the key on this box. Parts 1 and 2 are blocked by an entitlement 403; part 3 (clock drift) is done. Token values are never written here.

## Headline
Since 2026-08-26 16:00 UTC `hermes.pyth.network` (and `benchmarks.pyth.network`, and the new `pyth.dourolabs.app/hermes`) require `Authorization: Bearer <key>` on every price-bearing endpoint (docs.pyth.network/price-feeds/core/upgrade/preparing, read via WebFetch). The key in `~/.config/pyth/api_key` (44 chars, opaque, file dated 2026-09-19, so it predates the change) AUTHENTICATES (401 becomes 403) but carries NO GRANT for any feed class. Every price request returns:

    403 Not entitled: feed e62df6c8...5b43 (no grant accepts this feed (asset type 'crypto', instrument type 'spot'))

No update was fetched, so no publish_time / prev_publish_time exist to verify, nothing was posted, and history depth is unknown.

## Part 1: HTTP probes (VERIFIED, all run today)
Helper: `/home/rizki/projects/leanpaper/spike/hermes/probe.sh <label> <url> [curl args]`; raw bodies in `out/`.
T values (python3 -I): 2026-10-16T08:00Z = 1792137600; 2026-10-17T00:00Z = 1792195200; 2026-10-10T08:00Z = 1791619200.
Feed id e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43 (BTC/USD), `encoding=base64&parsed=true`.

| Request | No token | `Authorization: Bearer` | `x-api-key` | `x-token` | `?token=` |
|---|---|---|---|---|---|
| hermes /v2/updates/price/1792137600 | 401 unauthorized | **403 Not entitled** | 401 | 401 | 401 |
| hermes /v2/updates/price/1792195200 | 401 | **403 Not entitled** | 401 | 401 | 401 |
| hermes /v2/updates/price/1791619200 | 429 | 429 | 429 | 429 | 429 |
| hermes /v2/updates/price/latest | 401 | 403 Not entitled | - | - | - |
| benchmarks /v1/updates/price/1792137600?ids=... (also `ids[]=`) | 401 | 403 Not entitled | - | - | - |
| pyth.dourolabs.app/hermes /v2/updates/price/1792137600 and /latest | 401 | 403 Not entitled | - | - | - |

- Bearer is the only header that is recognised (matches the docs). Header variants and the query param are not recognised at all (401 as if no key).
- The 429 on the third T is the public rate limiter tripping after ~10 rapid requests (it also hit unauthenticated calls). It means the 7-day-back test never reached auth; the same feed gives 403 on the other two Ts, so it would be 403 too. History depth is UNKNOWN (not measured).
- Entitlement is by feed class, and the key has none. Tested one feed per asset type on /latest with Bearer: Crypto (BTC and ETH), Funding Rate, FX, Metal, Crypto Redemption Rate, Equity, Interest Rate, Crypto NAV, Commodities, Crypto Index: all 403 "no grant accepts this feed". Lazer (`POST pyth-lazer.dourolabs.app/v1/latest_price`, feed 1) with the same key: 403 "Not entitled ... crypto spot"; without key 403 "no token specified". Same grant system, still nothing granted.
- What works with no key: metadata only. `/v2/price_feeds` (Hermes and `benchmarks.pyth.network/v1/price_feeds/`) returns 200 with the feed list (1911 feeds; 426 Crypto). Benchmarks TradingView shim paths I tried returned 404.
- Likely causes (INFERRED, cannot check without a browser): the free trial at pythdata.app (Pyth Terminal) lapsed, or the key was issued before the Aug 26 entitlement model and was never given a plan. Docs say "a free trial is included, paid plans cover ongoing use". Rizki must look at the key's plan in Pyth Terminal.
- SDK confirmation: `hermes-client@2.1.0` `getPriceUpdatesAtTimestamp(1792137600, [id])` throws `HTTP error! status: 401, body: unauthorized` with no headers and `status: 403, body: Not entitled...` with `{headers:{Authorization:"Bearer ..."}}` (`sdk_try.mjs`, `out/sdk_try.txt`). The client takes the header via its constructor options; there is no dedicated apiKey field.

## Part 2: posting to devnet (NOT DONE, blocked by part 1)
No signed accumulator update could be obtained, so: transactions 0, lamports 0, no airdrop requested (keypair `keys/hermes.json`, pubkey H9ff9cg2Qv9Z1cFSW9hRTkoGhQ545FxovVtWBseAHrjU, left unfunded to spare the faucet). `POSTED.json` says status BLOCKED with account null so a downstream lane does not pick up a fake address. A search of ~/projects, ~/work, ~/src found no cached update to reuse.

What I did verify of the receiver path:
- Packages: @pythnetwork/pyth-solana-receiver 0.13.0, @pythnetwork/hermes-client 2.1.0, @solana/web3.js 1.99.0.
- Receiver program on devnet: `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`; Wormhole receiver `HDwcJBJXjL9FpJ7UBsYBtaDjsBUhuLCUYoz3zr8SWWaQ` (SDK defaults).
- Read-back through the SDK works: `r.receiver.account.priceUpdateV2.fetch(addr)` on the Pyth-sponsored devnet push-oracle BTC/USD account (shard 0) `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` (owner = receiver program, 134 bytes) returned verification `{full:{}}`, publish_time 1792215573, prev_publish_time 1792215572, price 8149457449661 expo -8 (BTC about 81,494.57), conf 7883119837 (about 78.8), posted_slot 511970515, read at unix 1792215617 (44 s after the print). `push_read.mjs`, `out/push_read.txt`. This account is LIVE and overwritten every update, so it can give a spot price at open (and publish_time/prev_publish_time to check it), but it cannot give the 08:00 print after the fact.
- Still INFERRED: tx count (typically 2 to 3 per post with Full verification: encoded VAA writes plus verify plus postUpdate) and cost. Not measured.

## Part 3: devnet clock drift (VERIFIED)
`drift.mjs`: 20 samples, 6 s apart (147 s), Helius devnet, commitment confirmed, `getSlot` then `getBlockTime(slot)`, local time taken as the midpoint of the two calls (box NTP: synchronized=yes). drift = local_midpoint_unix - blockTime, seconds:

    n=20  min 0.37  p25 0.79  median 0.97  p75 1.19  max 1.55  mean 0.99

- blockTime is an integer (floors the real time), so about 0.5 s of this is truncation and about 0.8 s is half the RPC round trip (rtt 1.3 to 2.9 s per getSlot+getBlockTime pair from this box). The real chain-vs-wall skew is therefore small; I would call it under 1 s but cannot separate the components further. The chain clock is not lagging by whole seconds.
- Devnet slot rate in the window: slot 511969925 to 511970543 = 618 slots in 147 s = about 4.2 slots/s (about 238 ms/slot), faster than the old 400 ms assumption. Do not hardcode 400 ms.
- Read the time budget as: tx lands with Clock.unix_timestamp within about 1 s of wall time. A settle check `clock >= T` is safe to the second, not the sub-second.

## Verdict on "unique first print at or after T via Hermes"
- Design property (INFERRED from Pyth docs, not re-tested): `/v2/updates/price/{T}` returns the first update with publish_time >= T and `prev_publish_time` < T, so `prev < T <= publish_time` makes the print unique and checkable on chain from the PriceUpdateV2 message. Not verified today because no data was returned.
- Operational reality (VERIFIED): that endpoint is paywalled behind an entitlement the current key lacks. Hermes as the settlement source works only after Rizki gets a plan that grants "crypto spot" (price-bearing endpoints on Hermes, Benchmarks, Lazer all share the grant system). Free metadata endpoints do not help settlement.
- What the key does: authenticates (Bearer), reads feed metadata. What it does not: any price, historical or latest, on any host.
- Settlement also becomes a recurring paid dependency and a single point of failure (a lapsed plan means no one can produce the settlement print, so funds stay locked): M1 needs an expiry fallback (refund at open price / void after N hours) regardless.
- No-Hermes fallback to evaluate (INFERRED): the keeper, firing at exactly 08:00:00 UTC, reads the sponsored push-oracle account and settles from it only when `prev_publish_time < T <= publish_time`; if it misses the window the market can only be voided. That drops the "any late keeper can settle" property.

## Pitfalls for the next milestone
1. Check the key's plan in Pyth Terminal (pythdata.app) before any design that assumes Hermes. Ask for crypto spot plus Benchmarks history; ask what the history depth and rate limit are.
2. Only `Authorization: Bearer` works; wrong headers look like "no key" (401), which hides a good key in a wrong header.
3. A 403 "Not entitled" ends the probe quickly; 401 and 429 are different failures. Public rate limiter returns 429 after about 10 rapid calls.
4. Fresh `npm install @pythnetwork/pyth-solana-receiver@0.13.0 @solana/web3.js@1` breaks `import` on Node 26 (`ERR_PACKAGE_PATH_NOT_EXPORTED: ./dist/lib/client` from jito-ts' nested web3.js 1.77.4 resolving rpc-websockets 9.3.9). Fix that worked: package.json `"overrides": {"jito-ts": {"@solana/web3.js": "$@solana/web3.js"}}`, delete node_modules/jito-ts and package-lock.json, reinstall. Also import the receiver as CJS default in ESM (`import pkg from ...; const { PythSolanaReceiver } = pkg`). The Cloudflare Worker bundle will need the same pin (and may not want jito-ts at all: import `@pythnetwork/pyth-solana-receiver` only where needed).
5. Chain clock vs wall clock: about 1 s, integer-second blockTime; slots about 238 ms on devnet today.
6. The live push-oracle account is overwritten every second; never treat it as history.

## Files
`/home/rizki/projects/leanpaper/spike/hermes/`: probe.sh, drift.mjs, sdk_try.mjs, push_read.mjs, POSTED.json (BLOCKED), out/ (raw responses, drift.txt, push_read.txt, sdk_try.txt). Keypair: `/home/rizki/projects/leanpaper/spike/keys/hermes.json` (unfunded).
