# Submission text (as entered on hackathons.solana.com, 2026-12-03; edited the same evening)

Track "Perps and Prediction Markets". The form has five steps: project info (name, short description up to 280 characters, full description in Markdown up to 5,000), links (GitHub, demo, pitch video, technical video), team and contact (seen by judges only), bounty tracks (Helius ticked, nothing judged there; the pm-AMM bounty is not our product), review. Edits are allowed until submissions close, 2026-12-08 21:00 UTC.

The full description below was saved on the form on 2026-12-03 at about 22:45 WIB (item 8, the guest key in "Try it", "Path to mainnet"); the project page shows it.

## Project name

lean paper

## Short description (242 characters)

Say where BTC will be on a date, sign one sentence, get a printed receipt. A prediction market on Solana where any price fills at once, the chance comes from Deribit's options, one Pyth price settles it, and every payout is reserved on chain.

## Links

- GitHub: https://github.com/WolfurX/leanpaper
- Demo: https://leanpaper.pages.dev
- Pitch video: https://youtu.be/56cEWHUbyIc (until 2026-12-04: https://leanpaper-video.leanpaper.workers.dev/pitch)
- Technical video: https://youtu.be/_KaWJVzvSrs (until 2026-12-04: https://leanpaper-video.leanpaper.workers.dev/technical)

## Full description (about 4,800 characters, receipt line added 2026-12-05)

## What it is

lean paper is a prediction market for one question: where will BTC be on a date?

> I think BTC will be above $61,000 on Sun, Dec 6. If I put $10 I get $32.99.

You read that sentence, change the side, the price, the date or the amount, and sign once. A receipt prints, and the receipt is your position. At 08:00 UTC on the date one Pyth price decides it, and the house pays you without being asked.

**Who it is for:** people who have a view on BTC and do not want an order book, leverage, liquidations or an options screen. The whole product is one sentence and one key.

## What makes it work

- **Any price fills at once.** One house pool takes the other side. The program refuses any position the pool could not pay in the worst case, so every payout is reserved when the position opens. The site draws the house's whole payout book from the chain.
- **The chance comes from a real market.** It is fitted from Deribit's BTC options every few minutes and posted on chain. The price adds a band on top, and the screen shows both with their sources and ages.
- **Settlement is one signed price.** The program accepts only the first fully verified Pyth BTC print at or after 08:00 UTC, from a pinned feed. If none arrives in the grace period the date is voided and every stake refunded.
- **Losing still gives you something.** A lost position mints LEAN, a non-transferable token. Staked LEAN earns half of every fee in USDC.

**Why Solana:** a position is priced, checked against the whole payout book and reserved in one transaction for a fraction of a cent, users need no SOL (the house pays fees through an allow-listed relay), and Pyth's signed prices are verified on chain.

## What was built during the hackathon

The baseline before 2026-12-01 13:30 UTC was the Anchor program, the pricing math, the Worker and a first flat app (last baseline commit `872526f`). Everything below is in `git log 872526f..HEAD`:

1. **A price relay (resolution and oracles).** Pyth retired its sponsored BTC push on Solana in November, which stopped every open and every settlement on devnet. The Worker now replays, each minute, the BTC update Pyth itself signs and pushes on Fogo onto the Pyth push account on Solana devnet, where Pyth's receiver verifies it as before. Only Pyth's signed bytes cross over. The first date settled on it on Dec 3, by the cron, with nobody pressing anything.
2. **The landing page** on live data: the sentence, a $10 story with both endings, the house's payout book, the last settlement with its transaction.
3. **The whole app redrawn as a desk of real objects:** a receipt printer that prints the position you signed, a monitor for the price chart, a desk calendar for the date, a bar of keys. No instruction text; materials and motion show what can be changed.
4. **Three features on live chain data:** the receipt spike (everyone's latest positions), the house's payout book per date, and Save receipt.
5. **A full UX pass from an independent audit:** wallet install and open-in-wallet links, keys that name what they do in every state, receipts that are truthful for owner and stranger, one rule for time, feedback after every action.
6. **An adversarial review of the money path** with a regression test per fix, and spend guards on the API.
7. **A faucet people can use:** 1,000 test USDC per wallet per hour, with the wait shown.
8. **A guest key:** a visitor with no wallet gets a key made and kept in the browser, so the whole flow runs in a minute with nothing installed.

## Try it

No wallet needed: open the demo, press Connect a wallet, then Use a guest key, take test USDC from the wallet menu, and sign the sentence. Phantom, Solflare and Backpack work too, set to devnet. Program `FTcSzguz6RgGBZ5MsVwCL66h7zjLqJDQiULbudojQUMn` on devnet. `SPEC.md` in the repo is the full specification and `deployments/devnet.md` logs every deploy and on-chain action.

A settled receipt from the first date with positions on both sides (Dec 5, BTC printed $44,761.91, the Below $53,000 side paid $52.01 on $20): https://leanpaper.pages.dev/p/HeJoyEmXQ9N3Jn6ezBER7VWbVmojSBweKurhMKHnDngQ

## Path to mainnet

The mainnet oracle modes are already in the program and tested on fixtures: spot from Pyth Lazer, and settlement on the one Pyth print at or after 08:00 UTC, where nobody can pick the print. The relay is a devnet-only part and goes away. A mainnet build compiles out the faucet and the test mint. The gate before real USDC is named in the spec: an external audit, a multisig with a timelock on the admin key, a seeded pool and a Pyth plan.

## Open source used

Anchor, pyth-solana-receiver-sdk, litesvm, @solana/web3.js, Solana wallet-adapter, Hono, React, Vite, Martian Mono. Data and services: Pyth, Deribit's public API, Helius, Cloudflare (Workers, KV, Pages, Turnstile).
