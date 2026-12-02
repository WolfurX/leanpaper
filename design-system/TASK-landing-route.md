# Task: the landing as a route of the app, on live data

Repo `/home/rizki/projects/leanpaper`. Read `CLAUDE.md` first (its rules bind: copy terms, no em or en dashes, the Night desk look, every number with its source and the source's age, the app never computes a price). You write under `app/` and `scripts/shot.sh` only. No commit, no deploy, nothing sent to any chain, no change under `worker/`, `program/`, `design-system/project/`.

## What exists

- The landing Rizki picked, already in the Night desk look, as one static file: `app/sketches/landing5-night.html` (artifact form; rendered copy `app/sketches/preview/landing5-night.html`; its brief `design-system/TASK-landing.md`; shots `/home/rizki/.cache/rook-tmp/lp-landing/shots/v5-night-*`). Its sections, copy, motion and look are settled. Its numbers are one fixed scenario (BTC $59,707, a Friday date, an invented house).
- The app: Vite, React 19, plain CSS (`app/src/styles.css` on the design system's tokens, Martian Mono self-hosted under `app/public/fonts/`), a hand-rolled router in `app/src/main.tsx` (`/` is the Bet screen today, `/positions`, `/p/:id`, `/stake`, `/how`), the API client and fixtures in `app/src/lib/api.ts` and `app/fixtures/*.json` (`?fixture=live` and friends), the screenshot and gate script `scripts/shot.sh`.
- The live API is up: `https://leanpaper-api.leanpaper.workers.dev/api/market`, `/api/house`, `/api/spot`, `/api/history`, `/api/quote`. Right now `/api/market` lists no expiry (the first are created at 08:15 UTC today), so the live page is in its empty state and the fixtures carry the full one.

## What to build

1. `/` becomes the landing (`app/src/routes/landing.tsx`, its styles in `app/src/landing.css`, the two stills copied from `app/sketches/img/night-sat.jpg` and `night-fri.jpg` to `app/public/img/`). The Bet screen moves to `/app`; every link, `navigate` call, fixture path and `scripts/shot.sh` path that meant the Bet screen follows it. The other routes keep their paths. The landing has its own top bar as in the sketch ("How it works" to `/how`, "Open the app" and both prediction buttons to `/app`); the app's wallet header does not show on it.
2. Port the sketch, do not redesign it: same sections in the same order, same copy, same motion (the once-only hero demonstration, the CSS scroll-driven receipt, nothing else), same checks. Reuse the app's tokens and existing classes where the sketch duplicates them; no colour literal outside the token block.
3. Replace every scenario number with live data, read only through `app/src/lib/api.ts` (so fixtures work), each with its source line and the source's own age as the app does:
   - The date is the latest open expiry in `/api/market`; where the sketch says "Friday" print that date's weekday, and its date where the sketch prints one.
   - The strike is the listed Above strike of that expiry whose chance is nearest 30%; the stake is $10; chance, price, payout, fee and multiple come from `/api/quote` for that line. The hero demonstration's second strike is the next listed strike above it, also from `/api/quote`.
   - The $10 timeline is that position: signed now, the 08:00:00 UTC print of the date, settles by about 08:15, paid by about 08:20; the Paid figure is the quote's net payout. The Lost ending shows a LEAN figure only if the quote response carries one; otherwise it stays without, as in the sketch.
   - The board is that expiry's ladder around spot from `/api/market`, the spot line between the rows it falls between, the chosen strike's row marked.
   - "Every payout is reserved": only figures the API returns. Look at what `/api/market` and `/api/house` expose per expiry and per strike (types in `api.ts`, routes in `worker/src/routes/market.ts` and `house.ts`, read only). If the per-strike payout the sketch's chart draws is not exposed, do not derive or invent it: draw what is exposed (pool equity, reserved, free, the caps, the program and vault addresses) and say in your report which field the chart would need.
   - The last-settlement line comes from `/api/house` `settlements` (the newest settled or closed one with a price); no settled date, no line.
   - BTC history for the hero chart from `/api/history`.
4. The empty state (no open expiry, which is the live state until 08:15 UTC and during any oracle gap): the hero keeps headline, sub line and buttons; the papers show the sentence without figures and one plain line saying no date is open and when the next opens (after 08:15 UTC); every section that needs an expiry reduces to its heading and one such line; nothing shows a made-up number. A loading state that reserves the layout so nothing jumps.
5. `scripts/shot.sh`: the Bet states move to `/app`; add the landing at 320, 390 and 1280 in the live fixture (reduced motion, finished state) and in an empty fixture you add (`app/fixtures/empty-market.json` or the existing `empty` one if it already means this), plus its gates: `scrollWidth <= innerWidth`, tap targets, the copy greps over the new files.

## Checks, all before you report

- `npm run typecheck` and `npm run build` in `app/`; the bundle holds no fixture.
- `flock ~/.cache/rook-tmp/brave.lock scripts/shot.sh` (it takes no lock itself; 7.5 GB machine, one headless browser at a time, never beside another build): every gate ok, and say the counts. Look at the landing shots yourself at each width, both fixtures, and at one Bet shot at its new path.
- The page against the live API once (a local `npm run dev` on a free port from 8795 up, stopped by its process tree afterwards; or the built `dist` served the same way): the empty state as it is today, no console error.
- Greps over the new and changed files: zero em or en dashes, middle dots, arrows; zero `text-transform: uppercase`, `transition: all`, `infinite`; every `:hover` inside the hover query; `bet`, `trade`, `odds`, "guaranteed", "safe" absent from copy.

## Report (plain text, final message)

Files written and changed. Each live figure and the API field it reads. What the "reserved" section shows and which field is missing for the sketch's chart, if any. Gate counts from `shot.sh` and the paths of the landing shots. Every string that differs from the sketch and why. What you could not verify. Anything you had to decide that the brief did not settle.

## Changes after Rizki's review of the sketch (2026-12-02)

- Hero: one paper. The sentence slip, its source line and the "Sign and put in $10" button stay; the open receipt beside it goes ("there's 2 receipt. redundant"), and with it the receipt feed of the hero demonstration (price word to the next strike and back, the button's pressed state, nothing else).
- Section 3 is redesigned ("can we rethink this section?"; his pick of three structures: the chart is the story). The long receipt timeline and the two stills are gone. `app/src/routes/` gets the section as its own component (`story.tsx`), styles in `landing.css`.

### Section 3: the chart is the story

Heading unchanged: "What happens to $10 between now and {weekday of the date}". Then one chart across the full content width, on the desk (no paper, no card, no photo), and three captions under it on the same time axis. What it must make plain: only the BTC price at one moment, 08:00 UTC on the date, decides; the payout was fixed and reserved at signing and does not move in between.

- One inline SVG, drawn from tokens. x is time, from the first tick of `/api/history` (one week of hourly closes) to a little past the date's 08:00 UTC; y is price, a range that holds the history and the strike with padding, with two or three hairline gridlines labelled with their prices.
- The past is the real history line, ending at a "now" tick. Between now and the date the plot is empty: the future is not drawn as data.
- The strike is one horizontal line across the whole plot, the section's one canary mark, labelled with the strike ("above $62,000" in the sketch's scenario; live: the chosen strike).
- The date's 08:00 UTC is one vertical hairline with its label. Where it crosses the strike line is the point of the chart.
- Two endings, each a plain dashed curve from the now tick to a dot on the vertical line, one above the strike and one below. They are drawings, not prices: no value at their ends, no jagged fake series, and a legend line says so ("two ways it can end"). The control of the sketch's timeline (right, wrong; real buttons, `aria-pressed`, keyboard) picks which ending is inked and which is dimmed, and which outcome line shows beside the dot: right, "Paid {net payout}" in the system's won colour; wrong, "Lost. The $10 stays with the house.", with the LEAN line only when the quote carries the figure.
- Captions, three, each placed under its stretch of the axis at 1280 and stacked in time order at 390 and 320, a small time label above a sentence:
  - "{weekday} {HH:MM} UTC, now": "You sign. {net payout} is reserved in the same transaction."
  - the days between ("Sun to Thu" style; "Until then" when the date is the next day): "BTC moves. The {net payout} stays reserved."
  - "{weekday} 08:00 UTC": "One Pyth price decides. Paid by about 08:20."
- Source line under the chart as the app writes them: the history's own source and span, and the quote's source and age for the figures.
- Motion: the two endings change by a 150 ms opacity change when the control is used. Nothing else in the section moves; no scroll-driven animation here. Reduced motion: no transition.
- The SVG has `role="img"` and an `aria-label` that says the same thing in one sentence with the live figures; the chart's text is real text at 12 px or more at every width; `scrollWidth <= innerWidth` holds at 390 and 320 (the chart scales, labels do not overlap: drop a gridline label before shrinking type).
- Empty state as the rest of the page: heading and the one line.
- Shots to add: the section at 1280, 390 and 320, right and wrong, live fixture. Look at them: the strike label, the vertical line's label and the outcome line must not collide at any width.
