# Task: three new features (receipt spike, the house's payout book, share a receipt)

Repo `/home/rizki/projects/leanpaper`, branch `skeuo-app` (stay on it; no commit, no deploy, nothing sent to a chain). Read `CLAUDE.md` first; its rules bind, above all: the chain prices and reserves, the Worker reads and posts, the app shows; every number on screen carries its source and age; integers in the API (strings of micro-USDC and Pyth units); no instruction copy. Runs after `TASK-skeuo-site.md`; use its shared hardware parts. You write under `worker/src/` and `worker/test/` (read-only routes only), `app/src/`, `app/fixtures/` and `scripts/shot.sh`. Not `program/`, `design-system/project/`, `app/sketches/`, `SPEC.md`, `CLAUDE.md` (say in your report what they must say).

## What Rizki picked (2026-12-03)

New work that counts for the hackathon, with no program upgrade (the deployer holds 0.08 SOL): a **live receipt spike**, **the house's payout book**, **share a receipt**. The account goes to Workers Paid, but keep every new route cheap anyway: no KV list per request, answers cached in isolate memory for at least 30 s.

## 1. Live receipt spike

What people are doing, from the chain. A read-only route `GET /api/tape` returns the most recent positions across all wallets: the open ones from `getProgramAccounts` on `Position` (owner shortened only on screen, side, strike, date, stake, payout, opened time) and the recently ended ones (claimed positions close their account: read the Claimed events from the program's recent transactions, or the KV claim records through one cached list a minute; choose, justify by cost). At most 30 rows, newest first, cached 30 s in isolate memory, with its own source and read time. Worker tests for the route's shape on fixtures.

On screen: a narrow column of receipt stubs (the Positions stub look: "BTC above $61,000, $10 to $32.99" in the app's words, its date, the stamp when settled) skewered on a steel spike, the newest on top. On the landing it sits beside or under the hero printer as a quiet second element (at 1280 a column right of the machine or under the pitch; at 390 under the machine, the first three stubs and a link "See all"); in the app on Positions (others' receipts on the spike, yours as now). A new stub slides on from the top once (transform only, 220 ms) when a poll brings it; nothing else moves. The source line: "Read from the chain, N s ago".

## 2. The house's payout book

What the house pays at 08:00 UTC for every price BTC could print, on the landing's reserve section and on How. Expose on `/api/market` per expiry the 65 interval payouts the program holds (`liab[0..=64]`, gross micro-USDC owed if the settle print lands in interval i, intervals bounded by the ladder `base + j * step`), and `premiums` (stakes taken in), as strings. The app draws the step chart of the sketch `app/sketches/landing5-night.html` (`#chart`: bars per interval, the step line, stakes taken in as a dashed level, the worst case as a level, the reserve between them as the canary hatch, BTC now as a line, a slider and a tap on a bar picking an interval, the readout "If BTC settles from $62,000 to under $63,500, the house pays $331.70."), now from live integers, inside a glass instrument made of the shared glass part, on the date the page shows. Empty when no position is open on the date: the chart's frame with one plain line. Check the figures: the chart's worst case equals the date's `exposure` plus `premiums` within the carve, and say how you checked it (a vector from the Worker's own numbers is not a check: compute from `liab` and `premiums` independently in the test, in Python if needed).

## 3. Share a receipt

On the Position page, a key "Save receipt" that makes a PNG of the receipt exactly as drawn (paper, serrated edges, the stamp) on the desk colour with a margin, at 2x, and hands it to the system share sheet (`navigator.share` with a file, where `canShare` allows it) or saves it as a download otherwise. No new dependency unless the bundle cost is small and you name it; drawing the receipt from its data onto a canvas with the loaded face is acceptable if it matches the DOM receipt in a side-by-side shot. The image carries no wallet address beyond the shortened owner shown on the receipt, and "test money on Solana devnet" in small type.

## Checks before you report

- Worker: `npm run typecheck` and `npm test` (through `/home/rizki/wiki/bin/polite`), new tests green; app: `npm run typecheck`, `npm run build`.
- `flock ~/.cache/rook-tmp/brave.lock bash scripts/shot.sh`: every gate ok, with shots of each feature in the fixtures at 320, 390, 1280 and the payout book with a picked interval; a saved PNG of a fixture receipt, viewed.
- Against the live API through a dev server (port from 8797 up; leave 8795 alone): the spike shows today's real positions (there is at least one open, on 2026-12-04 or later), the payout book shows the date's real liabilities, no console error. Do not deploy the Worker: run it locally (`wrangler dev` on a free port with the remote bindings it needs, or the route's function under node against devnet) and say how.
- Greps as in the other briefs.

## Report (plain text, final message)

Routes added (shape, cache, cost per request in RPC calls and KV operations); what each feature shows where; how the payout book's figures were checked; the share path per browser; gate counts; shot paths; what `SPEC.md` (6.1 routes, 7.5, 7.6, 7.9, 7.12) and `CLAUDE.md` must say; what you could not verify.
