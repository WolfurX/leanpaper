# Task: the story landing in the Night desk look

One file: `app/sketches/landing5-night.html`, in artifact form (no `<!doctype>`, `<html>`, `<head>`, `<body>`; a `<title>`, the font link, one `<style>`, the markup, one `<script>`), rendered for checking through `/home/rizki/wiki/bin/artifact-wrap app/sketches/landing5-night.html`, which writes `app/sketches/preview/landing5-night.html`. Those two files and your shots are all you write. No commits, nothing under `~/wiki`, nothing deployed, no other file in the repo touched.

## What it is

The landing page Rizki picked on 2026-11-28 is `app/sketches/landing4-story.html` (render: `/home/rizki/.cache/rook-tmp/lp-landing/shots/v4-story-reduced-1280.png` and `-390.png`). It was light: Archivo, cream ground, brown accent. On 2026-12-01 he chose a new look for all of lean paper, the Night desk design system: https://claude.ai/artifact/5UzE3pnwMu7a7giwj4xkKT, files in `design-system/project/` (`README.md`, `tokens.json`, `components/bundle.css`, each component's `README.md` and `preview.html`), renders in `design-system/shots/`, the idea and his words in `design-system/BRIEF.md`. His sentence: "night desk. i like the receipt concept. just like you're buying the option and directly receive the receipt".

You rebuild the landing on that system. Same sections in the same order, same copy and numbers (every figure in landing4 is sourced; `/home/rizki/.cache/rook-tmp/lp-landing/brief.md` to `brief4.md`, `ladder.md`, `house.md`, `btc-hourly.json` are the sources and still bind), new look, and the receipt as the page's concept. Read the design system README and look at `shots/Receipt.png`, `Sentence.png`, `Ladder.png`, `PriceChart.png`, `Stamp.png`, `Button.png`, `Cover.png` before writing.

## The look

- Tokens copied from `design-system/project/tokens.json` into one `:root` block, same names; no colour literal outside it. The system's core rules (slip with its serrated mask, sentence, line items, receipt, stamp, button, ladder, source line) are ported from `components/bundle.css`, not reinvented. One dark theme; the page does not follow the viewer's light or dark setting (state that with `color-scheme: dark` and an explicit ground).
- Martian Mono only, from Google Fonts with both axes (`family=Martian+Mono:wdth,wght@75..112.5,100..800`; confirm the stylesheet answers and the narrow width renders, by measuring a string at wdth 75 against wdth 100). The system's seven type styles; the ramp stays 12 to 40, so the headline is the display style (40 at 1280, display-sm on a phone). No second family, no size above 40.
- One accent, canary, where the system puts it: the primary button, the marked figure, the selected row. Paper carries what is the user's (the sentence, the receipt, the story of the one $10 position); everything about the house and the market sits on the desk.
- No cards beyond paper, no callouts, badges or pills, no emoji, no `text-transform: uppercase` (a stamp's word is typed in capitals), no em or en dashes, no middle dots, no decorative arrows.

## Sections

1. **Top bar**: wordmark `lean paper`, "How it works", "Open the app" (as landing4).
2. **Hero**: headline "A prediction market on where BTC will be.", the sub line and the "Make a prediction" button with "Test money on Solana devnet." as landing4. The visual is no longer a drawn phone: it is the two papers of the idea, the sentence slip (the system's `Sentence` with the scenario, its source line and the canary "Sign and put in $10" button on the desk under it) and the open `Receipt` it printed ("$33.56 if right" marked). Rest state shows both. The small price chart of landing4's phone goes on the desk beside or under the slip in the `PriceChart` look only if the hero still reads at a glance with it; say what you did.
3. **What happens to $10 between now and Friday**: the timeline of one position (Sat 07:12 signed, 07:12 reserved, Sun to Thu, Fri 08:00:00 print, about 08:15 settles, about 08:20 paid; the right and wrong outcome toggle as landing4). Draw it as one long receipt: the clock times are its printed rows, the outcome row ends in the stamp (Paid when right; Lost with the LEAN minted line when wrong, as the system's lost receipt). Two new stills sit on the desk beside it, `img/night-sat.jpg` (lamp light, pencil, 1280x720) by the Saturday rows and `img/night-fri.jpg` (dawn light, coffee, 1280x720) by the Friday rows, their edges faded into the desk colour with an eased multi-stop mask so no rectangle shows. Give both `width`, `height` and a plain `alt`.
4. **Why it is not an order book**: the four points, on the desk, hairlines.
5. **Friday's board, around BTC now**: the `Ladder` look with the "BTC $59,707 now, Pyth" line between the rows it falls between. If the slice can include the scenario's $62,000 row from `ladder.md` without inventing a figure, mark that row as the system marks a chosen one; otherwise mark none.
6. **Every payout is reserved. Here is Friday's.**: the house payout chart and its slider, the figures table and the program address, redrawn on the desk from tokens (the reserved band is the one canary mark of the section). The slider keeps its keyboard operation and its live sentence.
7. **Questions**: native `<details>`, same questions and answers.
8. **Closing**: "Say where BTC will be on Friday." and the button; footer as landing4.

## Motion (the gate of landing4's brief4.md binds; read ui-craft's motion rules in `/home/rizki/wiki/skills/ui-craft/SKILL.md` step 4 first)

- Hero entrance once, as brief4 section 1 (headline, sub, CTA row, the papers as one group).
- The hero demonstrates the idea once, inside 5 s, then rests: the price word changes to $64,000 with its figures ($74.04, 12.0% options market, priced at 13.3%, 7.40x, fee $1.31) and back to $62,000 by 150 ms crossfades; the button takes its pressed state; the receipt feeds out with the system's one motion (transform only, 420 ms, the system's curve). Base rules hold the rest state (both papers visible), so without script or with `prefers-reduced-motion: reduce` there is no demo and nothing is hidden. Any pointer or key input cancels the demo and snaps to rest. Timers only schedule the steps; nothing waits on an animation's end. Expose `window.demoStep(n)` for shooting.
- Scroll: time passes down the receipt. The rail printed on the paper inks as the rows reach mid-screen, each tick turns as the ink passes, the BTC tape slides past the still "$33.56 stays reserved" on the Sun to Thu row, and the stamp reaches full ink as the last row crosses centre (opacity or colour only, no rotation, no scale). CSS scroll-driven, inside `@supports (animation-timeline: view())` and `prefers-reduced-motion: no-preference`; base rules hold the finished state.
- Nothing else moves. Hover is a colour change inside `(hover: hover) and (pointer: fine)`.

## Checks

- Shots through `/home/rizki/wiki/bin/brave-shot` of the preview file, one at a time, each under `flock ~/.cache/rook-tmp/brave.lock`, written to `/home/rizki/.cache/rook-tmp/lp-landing/shots/` as `v5-night-*`: hero at rest 1280x800; the two demo steps; the timeline at three scroll positions at 1280; full page at 1280, 390 and 320 with reduced motion (finished state), right and wrong outcome. Look at every one and fix what is cut, overlapping, unreadable or shows a photo's edge. 7.5 GB of RAM: no second browser, no build beside it.
- `scrollWidth <= innerWidth` at 390 and 320 (`bin/brave-eval`). Contrast of every text and mark pair you introduce that the system's `tools/pairs.json` does not already cover, measured with `design-system/tools/contrast.py`.
- Greps on the file: zero em or en dashes, middle dots, arrows; zero colour literals outside the token block; zero `text-transform: uppercase`; zero `transition: all`; zero `infinite`; no `opacity: 0` outside keyframes; every `:hover` inside the hover query; the terms `bet`, `trade`, `odds`, "guaranteed", "safe" absent from copy.
- Template check: with the name swapped for another product's, the page must stop fitting.

## Report (plain text, final message)

What the hero shows and why; every animated surface with trigger, duration and the gate reason that keeps it; every string that differs from landing4 and why; every figure and its source; contrast results; what you could not verify; anything in the design system that did not survive a marketing page, and what you did instead.
