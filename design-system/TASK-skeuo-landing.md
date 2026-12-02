# Task: the landing with the receipt printer

Repo `/home/rizki/projects/leanpaper`. Read `CLAUDE.md` first; its rules bind. You write under `app/src/` (the landing's files: `routes/landing.tsx`, `routes/story.tsx`, `landing.css`, and new small components beside them), `app/fixtures/` if a state needs one, and `scripts/shot.sh`. Do not change `app/src/components/printer.tsx` or `printer.css` beyond what the landing strictly needs (say what and why in your report), and not `bet.tsx`. No commit, no deploy, nothing sent to a chain, nothing under `worker/`, `program/`, `design-system/project/`, `app/sketches/`, and not `SPEC.md` or `CLAUDE.md`.

## What Rizki decided (2026-12-02)

Skeuomorphism for lean paper, "polished skeumorphism like Apple", the whole page "including landing page". The app's Bet screen now carries a receipt printer (`app/src/components/printer.tsx`, built from the approved sketch `app/sketches/skeuo-printer.html`; brief `design-system/TASK-skeuo-app.md`). The landing takes the same object and the same materials. No instruction copy anywhere: what can be done is shown by the thing itself.

## The rule for this page: few objects, each perfect

Apple's pages of that time put one object in front of you, drawn completely, on a quiet ground. This page has three objects and no more. Everything else stays what it is now: type and hairlines on the dark desk.

1. **Hero: the printer, working.** In place of the slip and its button, the `Printer` with the paper rising from its slot. The paper carries the live sentence (the date, strike and figures the landing already reads) with its three line items; the changeable values are the shaded fields and roll as the cue (about a second after the figures arrive, then every 5 s without input); pressing a field or the key goes to `/app`. The display shows the live BTC price with Pyth and its age, and on its second row the page's state line when there is one (no date open, no price listed); the light is `ready`, `stopped` or `off` to match; the key says "Sign and put in $10" and is a link to `/app`. The pitch (headline, sub line, "Test money on Solana devnet.") stays beside it at 1200 px and above, and above it on smaller screens. The canary "Make a prediction" button beside the pitch goes: the machine's key is the page's action, and one canary key on screen is enough. The once-only hero demonstration of the old page goes too; the roll cue replaces it.
2. **"Every payout is reserved": two gauges.** The two bars (pool reserved against free; the date's reserved against its cap) become instruments made of the display's materials: a well in the desk, glass over it, a lit level behind the glass (canary for what is reserved), fine tick marks, the figures printed beside or under them as now with their source line. They are gauges because they show a measured level; they have no knob and no needle. The ledger rows under them stay flat.
3. **Closing: the key on its plate.** Where the closing band has its button, a small graphite plate (the body's plastic, chamfer and contact shadow, the debossed mark) holding one canary key, "Make a prediction", a link to `/app`. Same key, same travel.

Flat, unchanged in structure: the top bar, the $10 chart section (`story.tsx`), "Why it is not an order book", the board, the ledger, the questions, the footer. Restyle nothing there except what the removal of the old hero parts requires.

## Standard

One lamp, above and slightly in front, for all three objects; the same material tokens as `printer.css` (use them, do not copy values); 1 px edges; contact shadows on the desk. The gauges and the plate must look like they came from the same factory as the printer. If a detail is noticeable before the headline is, it is too loud.

Phone first: at 390 the hero is pitch, then the machine with its paper, and the machine's key is reachable without scrolling past more than the pitch; nothing overflows at 320; at 1280 the machine sits to the right of the pitch, its foot on a line with nothing under it.

States: ready (figures live), loading (layout reserved, light `off`, key unlit), no date open and no price listed (the paper carries the sentence without figures as now, the display's second row says the line the page already has for that state, light `stopped`, key unlit and still a link to `/app`).

## Work in rounds

Build, then at least two critique rounds: shoot the hero at 390 and 1280 in the live fixture, 3x crops of the machine, each gauge and the plate; look at them beside the app's Bet shots and the sketch's `final-ready-*` crops (`/home/rizki/.cache/rook-tmp/lp-skeuo/shots/`); fix what is flatter, blurrier or lit differently than the printer.

## Checks before you report

- `npm run typecheck` and `npm run build` in `app/` through `/home/rizki/wiki/bin/polite`.
- `flock ~/.cache/rook-tmp/brave.lock bash scripts/shot.sh`: every gate ok, with the landing's shots and gates updated for the new hero (the three fixtures at 320, 390, 1280; `scrollWidth <= innerWidth`; tap targets; the chart gates untouched) and new ones for the gauges and the plate (contrast of figures and of the key's label, with `design-system/tools/contrast.py`).
- Once against the live API (dev server on a free port from 8795 up, stopped by its process tree): the hero with today's market, no console error.
- Greps over the files you wrote or changed: zero em or en dashes, middle dots, arrows; zero `text-transform: uppercase`, `transition: all`, `infinite`; every `:hover` inside the hover query; the words bet, trade, odds, guaranteed, safe absent from copy; no instruction copy.

## Report (plain text, final message)

Files written and changed, and anything touched in the printer's files with the reason. How each of the three objects is drawn (its layers). Each critique round: faults seen, fixes. Every string removed or changed against the current landing. Gate counts, contrast numbers, shot paths. What `SPEC.md` 7.12 must now say. What you could not verify.
