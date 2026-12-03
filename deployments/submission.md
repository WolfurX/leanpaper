# Submission text (draft, 2026-12-03)

For the form on hackathons.solana.com, track "Perps and Prediction Markets". The form's fields are not read yet (it needs Rizki's sign-in); cut these to fit. Deadline 2026-12-08 21:00 UTC.

## Name

lean paper

## One line

Say where BTC will be on a date, sign one sentence, get a printed receipt: a prediction market on Solana with any price, filled at once, every payout reserved on chain.

## Description

lean paper is a prediction market for one question: where will BTC be on a date? You read a sentence ("I think BTC will be above $61,000 on Sun, Dec 6. If I put $10 I get $32.99."), change the side, the price, the date or the amount, and sign. A receipt prints, and that receipt is your position. At 08:00 UTC on the date one Pyth price decides it and the house pays you without being asked.

Who it is for: people who have a view on BTC and do not want an order book, leverage, liquidations or an options screen. The whole product is one sentence and one key.

What makes it work:

- Any price fills at once, because one house pool takes the other side. The program refuses any position the pool could not pay in the worst case, so every payout is reserved when the position opens.
- The chance is not ours to invent. It is fitted from Deribit's BTC options every few minutes and posted on chain; the price adds a band on top, and the screen shows both with their sources and ages.
- Settlement accepts only the first fully verified Pyth BTC print at or after 08:00 UTC from a pinned feed. If none arrives in the grace period the date is voided and every stake refunded.
- A lost position mints LEAN, a non-transferable token. Staked LEAN earns half of every fee in USDC, so the people who fund the house share in it.

Why Solana: a position is priced, checked against the whole payout book and reserved in one transaction for a fraction of a cent, the house pays every claim itself, and Pyth's signed prices are verified on chain.

## What is new since the hackathon started (2026-12-01 13:30 UTC)

The baseline before the window was the Anchor program, the pricing math, the Worker and a first flat app (last baseline commit `872526f`). Built during the hackathon:

1. A price relay. Pyth retired its sponsored BTC push on Solana in November, which stopped every open and every settlement on devnet. The Worker now replays, each minute, the BTC update Pyth signs and pushes on Fogo onto the Pyth push account on Solana devnet, where Pyth's receiver verifies it as before. The first date settled on it on 2026-12-03, by the cron, with nobody pressing anything.
2. The landing page on live data: the sentence, a $10 story with both endings, the house's payout book, the last settlement.
3. The whole site redrawn as a desk of real objects: a receipt printer that prints the position you signed, a monitor for the price chart, a desk calendar for the date, a bar of keys. No instruction text anywhere; materials and motion show what can be changed.
4. Three features on live chain data: the receipt spike (everyone's latest positions), the house's payout book per date, and Save receipt.
5. A full UX pass from an independent audit: wallet install and open-in-wallet links, keys that name what they do in every state, receipts that are truthful for owner and stranger, one time rule, feedback after every action.
6. An adversarial review of the money path with a regression test per fix, and spend guards on the API.
7. A faucet of 1,000 test USDC per wallet per hour.

## Links

- Live demo: https://leanpaper.pages.dev (devnet, test money; the faucet is in the wallet menu)
- Repo: https://github.com/WolfurX/leanpaper
- Pitch video: (link once hosted)
- Technical video: (same)
- Program: `FTcSzguz6RgGBZ5MsVwCL66h7zjLqJDQiULbudojQUMn` on devnet

## Open source used

Anchor, pyth-solana-receiver-sdk, litesvm, @solana/web3.js, Solana wallet-adapter, Hono, React, Vite, Martian Mono. Data and services: Pyth, Deribit's public API, Helius, Cloudflare (Workers, KV, Pages, Turnstile).

## Still open before submitting

- The repo link: `https://github.com/WolfurX/leanpaper` once Rizki flips it public.
- The two video links, once the files are made and hosted.
- The form's own fields and limits (needs Rizki's sign-in on hackathons.solana.com).

Settled since the draft: the 2026-12-03 date settled on the relayed print (record at 08:01 UTC, settle and claim at 08:15 UTC, ledger row in `deployments/devnet.md`), so item 1's last sentence holds for one day so far; the licence is MIT; the repo ships as it is.
