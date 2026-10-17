# M0 spike: Cloudflare Worker lane (2026-10-17)

Deployed and LEFT DEPLOYED: https://leanpaper-spike.heruyosi.workers.dev (worker `leanpaper-spike`, account "anon", id 7fd8bfdc0171da29c9f8d494fd73e090, KV namespace `LOG` id 376918f8029042eaa3f6351080f81576, cron `*/5 * * * *`). Version at time of writing: 9b4f149d (code), later versions only added secrets. Secrets set: HELIUS_API_KEY, PYTH_API_KEY, WORKER_KEY (values never printed or stored in files).
Worker keypair: /home/rizki/projects/leanpaper/spike/keys/worker.json, pubkey 8ZMSHEMzdHZEWjDfohLKWSQgYTqqjPj11vDxyjbeguKX. It holds 0 SOL (see "Not done").

## Stack as built
wrangler 4.151.1, hono 4.13.13, @solana/web3.js 1.98.4, @pythnetwork/pyth-solana-receiver 0.16.0, @pythnetwork/hermes-client 3.1.0, TypeScript. `compatibility_date = 2026-10-01`, `compatibility_flags = ["nodejs_compat"]`. Files: src/index.ts (routes, cron), src/smile.ts (fit + digitals), wrangler.toml, variants/ (bundle-size variants).

## Commands run (essentials)
- `solana-keygen new --no-bip39-passphrase -o .../keys/worker.json`
- `/home/rizki/wiki/bin/cf anon sh -c 'echo $CLOUDFLARE_ACCOUNT_ID'` -> 7fd8bfdc0171da29c9f8d494fd73e090
- `/home/rizki/wiki/bin/cf anon npx wrangler@4 kv namespace create LOG`
- `npm i hono @solana/web3.js@1.98.4 @pythnetwork/pyth-solana-receiver@0.16.0 @pythnetwork/hermes-client@3.1.0` and dev deps `typescript wrangler@4 @cloudflare/workers-types`
- `/home/rizki/wiki/bin/cf anon npx wrangler@4 deploy --dry-run --outdir dist` (and `deploy variants/<x>.ts --dry-run --outdir dist-<x>` for the size variants)
- `/home/rizki/wiki/bin/cf anon npx wrangler@4 deploy`
- `command cat <file> | /home/rizki/wiki/bin/cf anon npx wrangler@4 secret put <NAME>` for the three secrets
- `/home/rizki/wiki/bin/cf anon npx wrangler@4 tail leanpaper-spike --format json` (background, for CPU time)
- Poll: `for i in 1..11; do curl .../cron-log; sleep 60; done`

## Results

### Bundle size (wrangler deploy --dry-run, VERIFIED)
| Variant | Total Upload (raw) | gzip |
|---|---|---|
| Hono + smile + cron only (no web3.js) | 62.69 KiB | 16.58 KiB |
| + @solana/web3.js (/sim) | 738.66 KiB | 152.17 KiB |
| + Pyth receiver SDK (/pyth) = deployed | 1549.30 KiB | 287.41 KiB |

Deltas: web3.js +676 KiB raw; Pyth receiver SDK (with its anchor 0.29 + solana-utils) +811 KiB raw (+135 KiB gzip). Worker Startup Time reported at deploy: 26 ms (limit 1 s). Limit is 64 MiB uncompressed on both plans, so size is a non-issue.

### Do web3.js and the Pyth receiver SDK bundle? VERIFIED yes, with one fix
- web3.js 1.98.4 bundles and runs on the deployed worker.
- The Pyth receiver SDK FAILED to bundle out of the box: `Could not resolve "rpc-websockets/dist/lib/client"` and `.../websocket.browser`. Cause: `@pythnetwork/solana-utils` -> `jito-ts@3.0.1` -> a nested `@solana/web3.js@1.77.4`, whose browser entry imports rpc-websockets deep paths that rpc-websockets 9.x does not export. Fix used: `"overrides": {"@solana/web3.js": "$@solana/web3.js"}` in package.json (forces one web3.js 1.98.4; the literal version string conflicts with the direct dependency, use the `$` reference), then clean `rm -rf node_modules package-lock.json && npm i`. `npm pkg set overrides.@solana/web3.js=...` writes a wrong nested key (splits on dots), edit JSON directly.
- Node-compat flag: NOT needed for build or run. Built with `nodejs_compat` (deployed) and also built clean with `compatibility_flags = []`; the no-flag variant was also run under local `wrangler dev` (workerd): /sim, /pyth, /smile all returned 200 with the same output. Not tested on deployed edge without the flag. Keep the flag anyway (cheap, avoids surprises from other deps).
- /pyth builds a post-price-update transaction with `PythSolanaReceiver.newTransactionBuilder({closeUpdateAccounts:false}).addPostPriceUpdates(...)` + `buildVersionedTransactions`. On the deployed worker it returned 1 versioned tx, 6 instructions, 1009 bytes, built in ~485 ms wall (includes RPC calls the builder makes). INPUT WAS A SYNTHETIC ACCUMULATOR (see Hermes finding), so tx count and size for a real BTC update (13-signature VAA, a real merkle proof) are INFERRED to be larger, likely 2+ txs (VAA post and verify then price update); not measured.

### CPU time per handler (deployed, from `wrangler tail --format json` cpuTime, VERIFIED)
| Handler | CPU ms | Wall ms |
|---|---|---|
| GET /smile (944 Deribit rows, 5 expiries x 64 strikes) | 11 first, then 5, 4 | 829, 293, 270 |
| GET /smile?loops=20 / 100 / 300 / 1000 (fit repeated) | 44 / 142 / 327 / 1083 | 305 / 402 / 586 / 1352 |
| GET /sim (blockhash + simulate + send) | 48 cold, 5 warm | 1095 cold, 667 |
| GET /sim?send=0 | 10 | 668 |
| GET /pyth (dynamic import + build, synthetic update) | 70 cold, 23 warm | 1401, 687 |
| GET /cron-log (KV list + 0 gets) | 0 | 192 |
| scheduled (Deribit index fetch + KV put) | 1, 1 | 246, 476 |

Marginal fit cost is about 1.1 ms per full 5-expiry fit once warm (1000 loops, 1083 ms); the 944-row JSON parse is the bulk of /smile's 4-5 ms warm.
IMPORTANT pitfall: `performance.now()` and `Date.now()` do not advance during CPU work in a deployed Worker (only across I/O). The `fitMs` field returned 0 on every deployed call (fetchMs 204-733 and parseMs 56-84 are I/O-bound artefacts). Use `cpuTime` from tail/Workers Logs/Logpush, never in-code timers, to measure CPU. Local `wrangler dev` timers do advance but are not representative (145 ms for the fit locally vs about 2 ms deployed).

### /smile quality (VERIFIED on live Deribit data, 2026-10-17 ~05:41 UTC)
- Deribit `get_book_summary_by_currency` keyless: 944 option rows, reachable from the Worker, 204-733 ms.
- Quadratic IV in log-moneyness per expiry, weights 1+ln(1+OI), OTM only, |k| <= 0.6. 64 strikes over +-2.5 sigma sqrt(T). Digital mid = N(d2) - F phi(d1) sqrt(T) dSigma/dK (r = 0).
- All 5 expiries: mids in [0.0046, 0.991], monotone decreasing in K, no violations (checked in python). IV fit RMSE by expiry: 17OCT26 0.099 (T = 2.3 h, poor), 18OCT26 0.066, 19OCT26 0.040, 20OCT26 0.026, 23OCT26 0.042. A quadratic is too weak for the expiring-today and next-day smiles (RMSE of 10 and 6.6 vol points); SVI or a piecewise-linear/spline in k is needed for the ultra-short tenors that the product trades. The 64-strike grid on the T = 0.000259 y expiry spans only 80280-82669 (about +-1.5% around F), consistent with +-2.5 sigma, not a bug.
- INFERRED, not tested: the smile term sign convention against an independent digital price (only no-arbitrage monotonicity was checked, which a wrong-signed small term would also pass).

### /sim (partially verified)
- Transaction built with web3.js (Memo program MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr, payer = worker key from the secret), signed in the Worker, `simulateTransaction` via Helius devnet round-trip 477-492 ms, `getLatestBlockhash` 183-582 ms.
- Result: `simErr: "AccountNotFound"` because the worker key has 0 SOL (see Not done). So the signing and serialization were accepted by the RPC, but no simulation of execution, no send, no signature.

### Cron (VERIFIED)
- `*/5 * * * *` deployed at about 05:41 UTC. First firing observed at scheduledTime 05:50:33.357Z (about 9 min after deploy, in line with the docs' "up to 15 minutes to propagate"), second at 05:55:33.357Z. Both wrote {ts, ok:true, note:"status 200"} to KV and `/cron-log` returned them. firedAt lags scheduledTime by about 1 s.
- Firings land at a fixed offset of :33.357 s after the cron minute, not at :00. A "settle at 08:00:00 UTC" cron would run at about 08:00:33; design the crank to be idempotent and to fetch the 08:00:00 print by timestamp, not "latest".
- KV is eventually consistent for list; the 1 entry appeared in `/cron-log` within one 60 s poll after the write.

### Pyth Hermes access finding (VERIFIED, important for the keeper/settle design)
- `https://hermes.pyth.network/v2/...` and `https://pyth.dourolabs.app/hermes/v2/...` with no auth: 401 unauthorized. With `Authorization: Bearer <token from ~/.config/pyth/api_key>` on `https://pyth.dourolabs.app/hermes/v2/updates/price/latest?ids[]=<id>&encoding=base64`: auth passes, but the response is 403 `Not entitled: feed e62df6c8...5b43 (no grant accepts this feed (asset type 'crypto', instrument type 'spot'))`. Same for ETH/USD, SOL/USD (crypto spot) and an FX feed (asset type 'fx'). `x-api-key` header gives 401; Bearer is the right scheme. So Rizki's current token has no grant for crypto spot (and none for FX). Feed metadata endpoint `/v2/price_feeds` is open.
- Consequence: the worker could not fetch a real BTC/USD update; /pyth falls back to a structurally valid but unverifiable synthetic accumulator (PNAU header, fake VAA, one message) to exercise the SDK build path. A real post needs a granted token (or another update source) before M1.

### Plan limits (https://developers.cloudflare.com/workers/platform/limits/, page dated 2026-10-12, fetched 2026-10-17)
| | Workers Free | Workers Paid |
|---|---|---|
| Requests | 100,000/day | no limit |
| CPU time per HTTP request / per cron | 10 ms | default 30 s, configurable to 5 min |
| Subrequests per invocation | 50 | 10,000 (up to 10M) |
| Simultaneous outgoing connections | 6 | 6 |
| Memory | 128 MB | 128 MB |
| Worker size | 64 MiB uncompressed | 64 MiB |
| Startup time | 1 s | 1 s |
| Workers per account | 100 | 500 |
| Cron triggers per account | 5 | 250 |
| Duration | HTTP no hard limit; cron 15 min | same |
| Env vars | 64/Worker, 5 KB each | 128/Worker |

Cron: smallest granularity is 1 minute (`* * * * *`), UTC, changes take up to 15 min to propagate, fixed per-worker second offset observed (:33). No sub-minute cron.
KV (https://developers.cloudflare.com/kv/platform/limits/): Free 100,000 reads/day, 1,000 writes/day (to different keys), 1 write/s per key, 1 GB storage, 1000 operations per invocation, key 512 B, value 25 MiB; Paid unlimited reads/writes. Same-key writes 1/s on both.

Is "anon" on the free plan? INFERRED yes, not proven: `GET /accounts/{id}/subscriptions` returned an empty list; `workers/subscription` has no route; account-settings shows `default_usage_model: standard` (that value is the default for everyone now). CONTRADICTION to note: if free, the 10 ms CPU limit should have killed requests; the deployed worker completed requests of 44, 142, 327 and 1083 ms CPU with outcome "ok" and no 1102 error. So either the account is effectively on the paid tier, or the free CPU limit was not enforced on this account/path. Not resolved; do not rely on 10 ms being lenient and do not assume paid. Ask Rizki to check the billing page, or run a loop of 100 `?loops=1000` requests and look for exceededCpu.

## Verdict: "Pages + one Worker with cron" for keeper, settle crank and API
Works with caveats for M1.
- API (read paths, quote serving): fine. Warm CPU 4-10 ms for smile compute, 1-2 ms per fit marginal; edge latency good. Cache the smile in KV/Cache API instead of fetching Deribit per request (Deribit fetch is 200-700 ms and parse is most of the CPU).
- Keeper (post smile on chain every N seconds): cron minimum is 1 minute with ~33 s offset jitter, so a sub-minute smile cadence is impossible with cron alone. Options: 1/min cron that posts, or a Durable Object with alarms for tighter ticks. Fit accuracy for same-day/next-day expiry needs a better model than quadratic.
- Settle crank at 08:00 UTC: cron works but fires ~08:00:33; must be idempotent/retrying, and needs the 08:00:00 Pyth update by timestamp. Blocker: Hermes token currently entitles nothing we need (403 on BTC/USD).
- Budget: free plan's 1,000 KV writes/day rules out per-minute KV logging (1,440/day) and a 10 ms CPU cap would be tight for /pyth (23-70 ms) and cold /sim (48 ms); plan on Workers Paid for the real thing (price not checked) unless the free limit is confirmed lenient.
- The venue's signing model (user signs every bet, house co-signs as fee payer) means the Worker only needs a fee-payer key as a secret. `WORKER_KEY` as a wrangler secret works (loaded via `Keypair.fromSecretKey(JSON.parse(env.WORKER_KEY))`). The hot key is as safe as the Cloudflare account token; limit its balance.

## Not done / unverified
- Sending the transaction and a successful simulate: devnet faucet refused every attempt (CLI airdrop 2/1/0.5 SOL via devnet and Helius URLs, direct JSON-RPC `requestAirdrop`: `429 You've either reached your airdrop limit today or the airdrop faucet has run dry`), and `devnet-pow mine` reported "No faucets found". Worker key balance 0. To finish: fund 8ZMSHEMz...jeguKX with any devnet SOL, then `curl https://leanpaper-spike.heruyosi.workers.dev/sim` returns a signature (code path already in place, `?send=0` skips send).
- Real Pyth update and a real-size post-price-update tx (no entitlement).
- Deployed run without nodejs_compat (only local workerd).
- Plan tier proof (see above).

## Pitfalls for M1
1. Pin web3.js via npm `overrides` with `$@solana/web3.js` or the Pyth receiver SDK will not bundle (jito-ts drags in web3.js 1.77.4).
2. Timers freeze on CPU work in deployed Workers: measure CPU only with `cpuTime` (tail, Workers Logs, Logpush).
3. Cron lands at :33 s past the minute and takes ~9 min to start after first deploy; never schedule time-critical logic on the exact minute.
4. Hermes needs `Authorization: Bearer`; the current token lacks crypto-spot entitlement (403). Get a granted token before building the settle crank.
5. KV free tier: 1,000 writes/day; plan logging accordingly or pay.
6. `performance.now()` fields in responses are I/O only; do not publish them as "CPU".
7. `bin/cf` can transiently report "no profile 'anon'" when another process rewrites ~/.config/cloudflare/anon/env (observed once at 12:40 WIB); retry.
8. A quadratic smile fits poorly for T < 2 days (IV RMSE 6-10 vol points); the digital's smile term amplifies fit error through dSigma/dK.
9. `wrangler deploy` of secrets creates a new version each (3 secret puts = 3 versions); upload secrets before first deploy in CI or use `versions`.
