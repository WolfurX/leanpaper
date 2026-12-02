# Task: the rest of the app in the printer's world, and surface what exists

Repo `/home/rizki/projects/leanpaper`, branch `skeuo-app` (stay on it; no commit, no deploy, nothing sent to a chain). Read `CLAUDE.md` first; its rules bind, including `SPEC.md` 7.11's exception for drawn objects and the rule of no instruction copy. You write under `app/src/`, `app/fixtures/` and `scripts/shot.sh`. Not `worker/`, `program/`, `design-system/project/`, `app/sketches/`, `SPEC.md`, `CLAUDE.md` (list in your report what they must say afterwards).

## What Rizki decided (2026-12-03)

"take the full site into skeumorphism", "polished skeumorphism like Apple", and the app felt "bland" because what it has is hidden or flat. He picked, among others, **surface what exists**: Stake and How reachable, LEAN shown as something you hold, and the line he clicked on the landing carried into the app.

## What exists (read before changing)

The Bet screen at `/app` and the landing at `/` are done in the printer's world: `app/src/components/printer.tsx`, `app/src/printer.css`, material tokens and radii on `:root` in `app/src/styles.css`, the landing's gauges and key plate in `app/src/landing.css` (the plate borrows `lp-printer__*` classes). Shots `app/shots/bet-*`, `landing-*`; the sketch's crops `/home/rizki/.cache/rook-tmp/lp-skeuo/shots/final-*`. The flat pages as they are today: `/home/rizki/.cache/rook-tmp/lp-skeuo/before/` (Positions, Stake, How).

## Step 1: shared parts first

Pull the materials the next pages need out of `printer.css` into a small set of shared parts (for example `components/hardware.tsx` and `hardware.css`): the **body** (graphite with top face and chamfer, contact shadow), the **glass** (well, glass, reflection, glow text), the **key** (well and cap with travel, lit and unlit, button or link), the **light**, the **field**. The printer, the landing's gauges and the plate then use them. The Bet screen and the landing must not change in look: diff their shots before and after (the gates in `shot.sh` and a pixel diff of `bet-live-*` and `landing-hero-live-*`; under 0.5% of pixels, explained by clocks and the roll).

## Step 2: one object per screen, the rest flat

The landing's rule holds everywhere: each screen gets at most one drawn object that does a job; paper stays paper; lists, text and tables stay flat on the desk.

- **Top bar** (every app screen): the wordmark, then the links Positions, Stake, How, and the wallet button. On a phone, if they do not fit, Stake and How go into the wallet sheet's list and the How link stays; say what you chose. The wallet button becomes a small key (the key part, unlit look when not connected is not right: it is a link-like key, lit only when it leads somewhere new; decide and justify).
- **The five sheets** (strike, date, amount, info, confirm): a sheet is a tray of the body's material that rises from the bottom edge, with its contents flat inside it on paper or on the tray; the strike sheet's slider becomes a physical slider (a channel in the tray, a cap like the key's in shape); the amount presets are small keys; the confirm sheet's button is the key. Their logic, copy and the 7.4 failure lines do not change.
- **Wallet sheet**: the same tray; the faucet's "Get 100 test USDC" is a key; the address and balances flat.
- **Positions**: the receipts the user holds, as they are (the receipt component), stacked on a **spike** (a receipt spindle: a steel rod on a small base on the desk) for ended positions, and the open ones as receipts laid on the desk above it; the summary line on a small glass display. If the spike is too much at 390, the spike is drawn small beside the summary and the receipts stay a column; justify.
- **Position page** (`/p/:id`): the receipt as it is, on the desk; the claim action (when there is one) becomes the key on a small plate under it, like the landing's closing band.
- **Stake**: LEAN as a **points card**: a small card of the body's material (or paper, if that reads better; decide) with the LEAN balance and staked amount on a glass display, the dividends to take as the lit figure, and the three actions (stake, unstake, take) as keys. The amount field stays a field.
- **How**: flat text on the desk; its live numbers on one glass display at the top. Nothing else drawn.

## Step 3: surface what exists

- Stake and How in the navigation (above).
- The landing's line carried into the app: the landing's fields and key link to `/app` with the side, strike and date they show (query parameters, for example `/app?side=Above&k=6100000000000&d=1796457600`, integers as the API uses them); the Bet screen reads them once on load, snaps to the nearest listed strike of that side and date if the exact one is gone, and otherwise falls back to its defaults; the parameters are then dropped from the address bar. Shots: `/app?...` lands on the landing's line in the live fixture.

## Standard and rounds

Everything drawn uses the shared parts and the one lamp; nothing new is lit differently. At least two critique rounds per screen: shoot at 390 and 1280 in the fixtures, 3x crops of each new object beside the printer's crops, fix what is flatter, blurrier or lit differently. Then a pass over every screen for "too loud": if a drawn thing is noticed before the content, make it quieter.

## Checks before you report

- `npm run typecheck` and `npm run build` in `app/` through `/home/rizki/wiki/bin/polite`; the bundle holds no fixture.
- `flock ~/.cache/rook-tmp/brave.lock bash scripts/shot.sh`: every gate ok, with shots and gates for each changed screen (scrollWidth at 320, 390, 1280; tap targets; contrast of every key label lit and unlit and every glass text, with `design-system/tools/contrast.py`).
- Once against the live API on a dev server (a free port from 8797 up; 8795 is a long-running server, leave it), no console error.
- Greps over every file you wrote or changed: zero em or en dashes, middle dots, arrows; zero `text-transform: uppercase`, `transition: all`, `infinite`; every `:hover` inside the hover query; bet, trade, odds, guaranteed, safe absent from copy; no instruction copy.

## Report (plain text, final message)

Files written and changed; the shared parts and their props; each screen's object and how it is drawn; the navigation decision at 390; the critique rounds (faults, fixes); the before and after diff numbers for Bet and landing; gate counts and contrast numbers; shot paths; what `SPEC.md` 7.1, 7.5 to 7.9 and 7.11 and `CLAUDE.md` must now say; what you could not verify.
