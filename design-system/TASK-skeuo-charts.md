# Task: the price chart as an instrument, the header as hardware, the landing's $10 section

Repo `/home/rizki/projects/leanpaper`, branch `skeuo-app` (stay on it; no commit, no deploy, nothing sent to a chain). Read `CLAUDE.md` and `SPEC.md` 7 first; their rules bind (one lamp, the shared parts in `app/src/components/hardware.tsx` and `hardware.css`, no instruction copy, every figure with its source and age, no em or en dashes). You write under `app/src/`, `app/fixtures/` and `scripts/shot.sh`. Not `worker/`, `program/`, `design-system/project/`, `app/sketches/`, `SPEC.md`, `CLAUDE.md` (say in your report what they must say).

## What Rizki asked (2026-12-03, from his screenshots of the live site)

1. The Bet screen (`/app`) "is too empty. can we turn the graph into skeumorphism too?" His screenshot at desktop width: a flat line chart floating over a large empty desk, the printer below.
2. "make the header menu skeumorphism too" (the app's top bar: wordmark, test money, Positions, Stake, How, the wallet key).
3. The landing's "What happens to $10 between now and {day}" section (`app/src/routes/story.tsx`): "this section too".

He chose to keep the dark desk (a daylight version was sketched and set aside).

## 1. The chart as an instrument (Bet screen, `app/src/components/chart.tsx`)

Make the price chart a drawn instrument from the same factory as the printer: a graphite housing (Body) holding a glass (Glass) on which the chart is drawn as lit lines, as a market monitor would show it; its figures and labels as the display's glow text; the strike line canary; the "Pays" and "Lose" zones kept, in the glass's terms (lit hatching, dim dotting); the date's settle time and the source line kept. Choose the object and justify it (a monitor standing behind the printer, a pole display on the printer itself, a strip-chart recorder whose pen draws on paper): it must read as one setup with the printer, not as a second loose object, and it must give the desktop screen a composition (at 1280 the screen should look arranged, not empty; at 390 the ready state still fits 844 without scrolling, with the key in reach). Everything the chart shows today stays, with its sources. Its existing gates (12 px text, labels inside, no overlap) still pass.

## 2. The header as hardware (every app screen, and the landing's own bar where it fits)

The bar becomes a strip of the same graphite (top face and chamfer, a contact shadow on the desk below it), with the wordmark as the machine's mark (debossed or lit, decide), "test money" as a small engraved label, the links as small plain keys or engraved selectors that show which page you are on (a lit or pressed state for the current one), and the wallet key as now (never lit). Quiet: nothing in it may be noticed before the page's own content. Bar height may change by a few pixels; say by how much. The 380 px rule for Stake stays.

## 3. The landing's $10 section (`story.tsx`)

The same instrument as the Bet screen's chart (share the component), larger, with the two endings drawn on the glass, the right and wrong control as two small keys or a two-position switch on the housing, the outcome line on the glass, and the three captions under it on paper or engraved on the housing (decide). Everything it says and its live figures stay; its gates stay.

## Standard and rounds

Same lamp, same materials, same 1 px edges as the printer; reuse the shared parts, add to them rather than copying. Two critique rounds at least on each piece: shots at 320, 390, 1280 in the live fixture, 3x crops beside the printer's crops, fix what is flatter, blurrier or lit differently; then a pass for "too loud".

## Checks before you report

- `npm run typecheck`, `npm run build` in `app/` through `/home/rizki/wiki/bin/polite`; no fixture in the bundle.
- `flock ~/.cache/rook-tmp/brave.lock bash scripts/shot.sh`: every gate ok, with new shots of the three pieces at 320, 390, 1280 and gates for them (fit, tap targets, contrast of every new text pair with `design-system/tools/contrast.py`). The run takes over 10 minutes: run it in the background and wait for it.
- Once against the live API on a dev server (free port from 8797 up; 8795 is long-running, leave it), no console error.
- Greps as in the other briefs.

## Report (plain text)

The object chosen for the chart and why; how each piece is drawn; critique faults and fixes; gate counts and contrast; shot paths; what SPEC 7.2, 7.11, 7.12 and CLAUDE.md must say; what you could not verify.
