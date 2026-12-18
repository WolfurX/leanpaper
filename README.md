# lean paper

A BTC prediction market on Solana, against one house pool. Say where BTC will be on a date, sign one sentence, and a receipt prints. Devnet, test money. A submission to Solana's Perps and Prediction Markets hackathon.

> I think BTC will be below $53,000 on Sat, Dec 5. If I put $20 I get $52.01.

That is a real position on devnet, and it was right: the one Pyth price at 08:00 UTC that day was $44,761.91. [Its receipt](https://leanpaper.pages.dev/p/HeJoyEmXQ9N3Jn6ezBER7VWbVmojSBweKurhMKHnDngQ) links the settlement transaction.

![The Predict screen on 2026-12-19, with an open date](docs/app.png)

- Live demo: https://leanpaper.pages.dev (Solana devnet, test money). No wallet needed: press Connect a wallet, then Use a guest key, and take test USDC from the wallet menu.
- Pitch video (2:23): https://youtu.be/56cEWHUbyIc (the file itself: https://leanpaper-video.leanpaper.workers.dev/pitch.mp4)
- Technical video (3:19): https://youtu.be/_KaWJVzvSrs (the file itself: https://leanpaper-video.leanpaper.workers.dev/technical.mp4)
- Program on devnet: [`FTcSzguz6RgGBZ5MsVwCL66h7zjLqJDQiULbudojQUMn`](https://explorer.solana.com/address/FTcSzguz6RgGBZ5MsVwCL66h7zjLqJDQiULbudojQUMn?cluster=devnet)

## Why it is different

- **Any price, filled at once.** There is no order book and no counterparty to wait for. One house pool takes the other side of every position.
- **The chance comes from a real market.** Each chance is read from Deribit's BTC options, fitted every few minutes and posted on chain. The price you pay adds a band on top, and the screen shows both numbers and their sources.
- **Every payout is reserved when the position opens.** The program refuses a position the pool cannot pay in the worst case. The site draws the house's whole payout book from the chain.
- **Settlement is one signed price.** The program accepts only the first Pyth BTC print at or after 08:00 UTC, fully verified, from a pinned feed. Nobody can supply a price.
- **Losing still gives you something.** A lost position mints LEAN, a non-transferable token. Staked LEAN earns half of every fee the house collects, in USDC.

## What was built during the hackathon

Work before 2026-12-01 13:30 UTC is the baseline: the Anchor program, the pricing math and its Python reference vectors, the Worker (API, keeper, settlement cron) and a first flat version of the app. Commit `872526f` is the last one before the window.

Built inside the window (`git log 872526f..e011609`):

- **A price relay, because the devnet oracle went away.** Pyth retired its sponsored BTC push on Solana in November, so nothing could open or settle. The Worker now replays, each minute, the BTC update Pyth itself signs and pushes on Fogo mainnet onto the Pyth push account on Solana devnet. Only Pyth's signed bytes cross over; the Pyth receiver program verifies them on chain as before. `worker/src/lib/relay.ts`.
- **The landing page** at `/`, on live data: the sentence, the $10 story as a chart with both endings, the house's payout book, the last settlement with its transaction.
- **The whole site redrawn as one desk of objects.** A receipt printer that prints the position you signed, a monitor behind it for the price chart, a desk calendar for the date, a graphite bar of keys. One lamp, shared parts, no instruction copy: what you can change shows by its material and a small roll. `app/src/components/{printer,hardware}.tsx`.
- **Three features on live data.** The receipt spike (everyone's latest positions, from the chain), the house's payout book (what the pool owes at every price, per date), and Save receipt (the receipt as an image).
- **A full UX pass from an outside audit.** No dead end without a wallet (install links, open-in-wallet links on phones), keys that say what they do in each state, receipts that are truthful for the owner and for a stranger, one rule for time (local first, UTC in brackets), feedback after every action.
- **A money-path review and its fixes**, one regression test per finding, plus spend guards on the API (request limits, caches, a CPU ceiling). [`deployments/review-m7.md`](deployments/review-m7.md).
- **A faucet people can use**: 1,000 test USDC per wallet per hour, with the wait shown.
- **A guest key.** A visitor with no wallet gets a key made and kept in the browser and signs with it like any wallet, so the whole flow runs in a minute with nothing installed. The house already pays the network fees.
- **A production fault found and fixed.** One page load cut mid-request left a date answering 500: the Worker kept promises in memory that the runtime never settles once their request has ended. The send path had the same shape. Fixed with a regression test for each (`worker/src/lib/turn.ts`).

The last commit before submissions closed (2026-12-08 21:00 UTC) is `e011609`. Later commits are the daily ledger rows and fixes to what existed.

## How it works

```mermaid
flowchart TB
  D[Deribit BTC options] --> W
  F[Pyth update signed on Fogo] --> W
  W[Worker: keeper, relay, cron]
  W -->|post_curve| P[Anchor program on devnet]
  W -->|Pyth's signed bytes| R[Pyth receiver]
  R -->|verified price| P
  A[App] -->|build and send, the house pays the fee| W
  W -->|open_position, signed by the user| P
  P -->|positions, payout book, settlements| A
```

1. `create_expiry` opens a date with a ladder of prices. The keeper fits Deribit's smile for that date and posts the curve (`post_curve`).
2. `open_position` prices the position from the posted curve and the current Pyth price, checks the pool can pay it in every outcome, takes the stake and reserves the payout.
3. At 08:00 UTC a cron records the first Pyth print for the date, then settles it. Winners are paid and losers get LEAN by a claim pass the house pays for; anyone can also claim for themselves.
4. If no valid print arrives inside the grace period, the date is voided and every stake is refunded.

[`SPEC.md`](SPEC.md) is the full specification: every formula, account, instruction, limit and screen.

## Check it yourself

1. Open https://leanpaper.pages.dev, press Connect a wallet, then Use a guest key, take test USDC from the wallet menu and sign the sentence. Or read a finished position: [a settled receipt](https://leanpaper.pages.dev/p/HeJoyEmXQ9N3Jn6ezBER7VWbVmojSBweKurhMKHnDngQ) with its settlement transaction.
2. Compare the house's books with the vault:

   ```
   curl -s https://leanpaper-api.leanpaper.workers.dev/api/house
   curl -s https://api.devnet.solana.com -H 'content-type: application/json' \
     -d '{"jsonrpc":"2.0","id":1,"method":"getTokenAccountBalance","params":["9jbWx3ey5Y989hxMnu3myonYJTyETWdWbEj3HSQX1hAr"]}'
   ```

   The first call is the Worker's own report and carries `program.vault.amount`; the second reads the same token account from a public devnet RPC, so it is the independent check. The vault holds at least `pool.e + pool.unclaimed + pool.staker_pool + pool.dev_accrued` from the first call, and more by the premiums of dates still open ([SPEC.md](SPEC.md) 2.4).
3. Every settled date has its settlement transaction in `settlements[].tx` of the first call. Open it at `https://explorer.solana.com/tx/<tx>?cluster=devnet`.
4. Run the tests. Every expected number comes from `vectors/`, not from the code under test.

   ```
   cd worker && npm ci && npm test
   cd ../app && npm ci && npm test && npm run build
   ```

   The Worker tests need `python3` on the path.

## Path to mainnet

The mainnet oracle modes are already in the program and tested on fixtures: spot from Pyth Lazer, and settlement on the one Pyth print at or after 08:00 UTC, where nobody can pick the print. The relay is a devnet-only part and goes away. A mainnet build compiles out the faucet and the test mint. The gate before real USDC is named in the spec: an external audit, a multisig with a timelock on the admin key, a seeded pool and a Pyth plan. What was reviewed, what is not done and how to report a problem are in [SECURITY.md](SECURITY.md).

## Layout

- `program/` the Anchor program (Rust), with litesvm tests.
- `vectors/` the Python reference that every expected number in a test comes from.
- `worker/` the Cloudflare Worker: API, keeper, relay, settlement cron (Hono, TypeScript).
- `app/` the site (Vite, React, plain CSS).
- `scripts/` devnet scripts; `scripts/shot.sh` shoots every screen at three widths and runs 371 measured checks (it needs two headless-browser helper scripts that are not in this repo).
- [`deployments/devnet.md`](deployments/devnet.md) the address ledger and the log of every deploy and on-chain action.
- `design-system/` the design tokens and the briefs each screen was built from.
- `spike/` the first week's probes (oracle, smile fit, Anchor, Lazer), kept as evidence and read-only.
- `docs/` README images and the share-card source.

## Run it

```
cd program && anchor build --arch v0 && cargo test
cd worker  && npm ci && npm run typecheck && npm test
cd app     && npm ci && npm run typecheck && npm run dev
```

The app talks to the deployed Worker by default. `?data=live` (or any name in `app/fixtures/`) runs it on a fixture with no network.

## Built with

Open source: Anchor, `pyth-solana-receiver-sdk`, litesvm, `@solana/web3.js`, Solana wallet-adapter, Hono, React, Vite, the Martian Mono typeface.
Services and data: Pyth price updates (through Fogo's public RPC), Deribit's public options API, Helius RPC, Cloudflare Workers, KV, Pages and Turnstile.

Devnet only. The money is test money and LEAN on devnet never converts to anything.

MIT licence, see `LICENSE`.
