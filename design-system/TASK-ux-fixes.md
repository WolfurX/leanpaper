# Task: UX fixes from Rizki's test of the live site (2026-12-03)

Repo `/home/rizki/projects/leanpaper`, branch `skeuo-app` (stay on it; no commit, no deploy, nothing sent to a chain). Read `CLAUDE.md` and `SPEC.md` 7 first; their rules bind (one lamp, the shared parts in `app/src/components/hardware.tsx`, no instruction copy, every figure with its source and age, no em or en dashes). You write under `app/src/`, `app/fixtures/` and `scripts/shot.sh`. Not `worker/`, `program/`, `design-system/project/`, `app/sketches/`, `SPEC.md`, `CLAUDE.md` (say in your report what they must say). An audit agent is walking the app at the same time, read-only; it shares the browser lock, so wait for the lock and never kill another process.

His screenshots are in `/home/rizki/Pictures/Screenshots/` (`2026-12-03_09-52-52.png`, `_09-53-36.png`, `_09-54-18.png`); look at them.

## 1. The focus ring is cut off (bug)

"the yellow highlight got cutted out": the canary focus ring on the price field in the strike tray is clipped at its left and right ends (first screenshot); the tolerance select in the confirm tray shows the same ring (third screenshot), check it too. Find every focusable control inside a tray, a glass, a well or any box with `overflow` clipping, at 320, 390 and 1280, and make every focus ring whole on all four sides (inset the ring, or give the clipping box room; do not remove the ring). Add a gate to `shot.sh`: for each input, select and key in each tray, focus it and measure that its ring's box lies inside the nearest clipping ancestor.

## 2. The date tray as a calendar

"make this a calendar skeumorphism?" (second screenshot: "On which date?", a table of four rows, the chosen one a canary bar, two rows with blank Chance and Pays). Make the choices leaves of a desk calendar, drawn with the same lamp and materials as the rest: each open date is one leaf (paper: the weekday, the day large, the month; under it the local settle time, the chance and what it pays, as today), each a real button; the chosen leaf is marked the way the system marks a choice (decide: a canary band as a calendar's header, a lifted leaf); a closed date is a leaf that reads closed and cannot be pressed; up to 8 leaves, laid out so they fit 320 without sideways scroll (a row that wraps, or a strip that scrolls inside the tray with snap; say which). The footer line stays. Keyboard: arrow keys move between leaves, Enter picks.

A date with no fresh curve shows blank figures today. Instead: when the tray opens, ask for each such open date the way the Bet screen asks for its chosen date (`/api/market?expiry=<ts>`, the request that makes the keeper post that date's curve), one date at a time, at most once per date per opening, and show the leaf as pricing meanwhile (the placeholder look the app already uses), then its figures. A date the keeper cannot price shows the app's existing words for it.

## 3. A way back, everywhere

"there's no back button". Make movement complete without the browser's own back button:

- The top bar gets a key for the Bet screen as the first of its page keys (label it with the app's word for the act: decide between "Predict" and the existing copy, and justify; it is down on `/app`). So every app page can reach every other.
- The Position page (`/p/:id`) gets a way back to Positions (a small plain key, placed where a reader finishes or starts; decide).
- The landing is reachable from the app (the wordmark goes to `/`, since the Bet key now covers `/app`), and the app from the landing as now.
- Every tray can be closed by a visible control (a small plain key in the tray's head), by Escape and by a press outside, and focus returns to the control that opened it. Check each tray; fix the ones that lack any of the three.
- The browser's back button closes an open tray before it leaves the page (a tray open is a history entry), and never leaves a half-open state.

## 4. The printing receipt must not cover the price graph

"when the receipt printed, it covers the price graph. not ok". Today the receipt and the slip ahead of it rise over the monitor. Fix: while the receipt prints, the monitor moves up with the slip ahead of it, in the same stepped advances, as if the view follows the paper down to the slot, so paper never lies over the glass; at rest after the tear the receipt stands where the monitor was and nothing overlaps; the monitor's motion is transform only and it returns when the screen is used again. On a wide screen, check the result at 1280 too. If you find a better arrangement that keeps the graph visible and the paper whole (say, at 1280 the printer beside the monitor), build the simple one first, shoot it, and describe the other in your report rather than building both. Under reduced motion nothing prints, as now. Add a gate: at every frame `shot.sh` holds (4, 11, rest), no paper rect intersects the monitor's glass rect, at 320, 390 and 1280.

## Standard

Everything new comes from the shared parts and the one lamp. Two critique rounds on the calendar (shots at 320, 390, 1280, 3x crops beside the printer's paper and key), one on each of the others.

## Checks before you report

- `npm run typecheck`, `npm run build` in `app/` through `/home/rizki/wiki/bin/polite`.
- `flock ~/.cache/rook-tmp/brave.lock bash scripts/shot.sh` (over 10 minutes: run it in the background and wait): every gate ok, with the new gates and shots.
- Once against the live API on a dev server (free port from 8797 up; 8795 is long-running, leave it): the date tray pricing the unpriced dates for real, no console error.
- Greps as in the other briefs; no instruction copy.

## Report (plain text)

What you changed per item; the calendar's layout at 320; the bar's new key and its label with the reason; which trays lacked which way of closing; how the print now moves and the alternative you did not build; gate counts and contrast for any new text; shot paths; what SPEC 7.1, 7.2, 7.3, 7.5, 7.11 and CLAUDE.md must say; what you could not verify.
