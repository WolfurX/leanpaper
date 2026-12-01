# lean paper design system: build brief

You build one claude.ai Design System artifact for lean paper. Title `Lean paper`, namespace `LeanPaper`, language English. Work only inside `/home/rizki/projects/leanpaper/design-system/` (`project/` for what is published, `tools/` for your scripts, `shots/` for screenshots). Touch nothing else in the repo, write nothing in `~/wiki`, commit nothing.

## What lean paper is

A prediction market on Solana against one house pool. The whole product is a sentence the user signs: "I think BTC will be above $62,000 on Fri, Dec 4. If I put $10 I get $33.56." One Pyth price at 08:00 UTC on the day settles it. Every payout is reserved the moment the user signs. v1 is devnet with test money. Read `../CLAUDE.md` (copy rules, terms) and skim `../app/src/routes/` and `../app/src/components/` for the real screens (sentence, sheets, chart, wallet, positions, stake).

## What Rizki decided (2026-12-01)

- Reference: the six font specimen cards in `ref/font-1.jpg` to `font-6.jpg` (one typeface carries each brand, four colours, two weights, a 12 to 40 ramp). Lean paper takes the method, and the system's cover is a seventh card in that layout.
- Direction: the "Night desk" card in `ref/type-cards.html` (third card; render in `ref/type-cards-1280.png`). His words: "night desk. i like the receipt concept. just like you're buying the option and directly receive the receipt".
- Everything about the old look is open (it was light, Archivo, brown accent). Free fonts only.

## The idea, which every component serves

You sign, the receipt prints, the receipt is your position. Paper carries what is yours; the desk is everything around it.

- Before signing the slip is a form: the sentence with its blanks (the four controls, dashed underline). Below it, on the desk, one canary button.
- On signing the same paper becomes a printed receipt: line items, what was reserved, when it settles, the signature of the transaction.
- A position list is a row of receipts. A settled receipt carries a stamp (Paid, Lost, Void). A lost receipt shows the LEAN it minted, the way a shop receipt shows points.
- Receipt paper has a serrated top and bottom edge (CSS mask, one implementation in the core) and square corners.

## Values (mine; change one only for a measured reason and report it)

- One theme, dark. Its display NAME must contain "(dark)", for example `Night desk (dark)`, or the page renders its text on a light ground.
- Core colours: `desk` #15171C (ground), `slip` #FAFAF7 (paper), `ink` #0E0F12 (text on paper), `canary` #FFE36E (the one accent: primary button, the marked figure, the selected row). Add what the roles need and measure each: a raised desk surface, muted text on desk (#9A9DA6 measured 6.61:1) and on slip (#5F6268, 5.85:1), hairlines on desk and on slip as solid hexes (3:1 where it borders an input), `won` and `lost` on slip (#007840 5.34:1, #BD3838 5.30:1) and their desk values. Floors: 4.5:1 text, 3:1 large type and marks. Every ratio you quote comes from your contrast script.
- Type: Martian Mono only (variable, wght 100 to 800, wdth 75 to 112.5, OFL; take the TTF and `OFL.txt` from `google/fonts` `ofl/martianmono/`, as files). Roles: display wdth 75 wght 700 tracking -0.03em; sentence wdth 75 wght 600; text wdth 85 wght 400 line height about 1.55; label wdth 100 wght 500 at 11px. No second family. Digits are tabular by nature; right-align amounts.
- One radius, 4px (buttons, inputs). Paper has none. Spacing on a 4px base.
- Motion: one moment, the receipt feeding out after signing (transform only, under 500 ms, a fade under `prefers-reduced-motion`). Hover is a colour change inside `(hover: hover) and (pointer: fine)`. Nothing else moves.
- Mark: lean paper has no logo. Draw a provisional one as `assets/Logo/mark.svg` from plain shapes: a receipt slip with a serrated lower edge and one canary line. The wordmark is live type, `lean paper`, lowercase, display role. Say in the README that both are provisional.

## Copy rules (from `../CLAUDE.md`, they bind every sample string)

Plain terse sentences. Buttons start with a verb and name the outcome. One term per thing: `position`, `LEAN`, `house`, `chance`; never `bet`, `trade`, `odds`. Never "guaranteed" or "safe". No em or en dashes and no middle dots anywhere. Sentence case labels, no `text-transform: uppercase` (the stamp word alone may be typed in capitals). No emoji. Every figure names its source and the source's age ("Pyth, 12 s ago"). "Reserved the moment you sign", never "in the vault before you sign". Settlement by about 08:15 UTC, payout by about 08:20 UTC.

## Sample content: real, never invented

One scenario everywhere: BTC $59,707; above $62,000 on Fri, Dec 4; $10 gets $33.56; chance 27.5% options market, priced at 29.4%; pays 3.36x; fee 2% of the profit, $0.48. More rows: `/home/rizki/.cache/rook-tmp/lp-landing/ladder.md` (the ladder), `house.md` (positions and house payouts), `btc-hourly.json` (real Deribit hourly closes for the chart). Addresses and signatures: the devnet ledger `../deployments/devnet.md`. App states: `../app/fixtures/*.json`. A figure you cannot source (a LEAN amount, a balance) is left out or taken from a fixture, and listed as provisional in your report.

## Components (same names in `bundle.js`, `index.d.ts`, folders)

`BrandMark`, `Slip` (the paper surface), `Sentence` (the form, four controls), `Receipt` (states `open`, `won`, `lost`, `void`), `Stamp`, `LineItems` (label and value rows), `Button` (primary canary on desk, quiet on desk, ink on slip), `Field` (amount input), `Ladder` (strike, chance, pays; selected row marked), `PriceChart` (BTC line, strike line, pays and lose zones, source line), `SourceLine`, `TopBar` (wordmark, test money, positions count, wallet), `PositionStub` (a receipt in a list), and the cover as the type's `cover.md` asks. No colour literal in the core CSS: every colour comes from a token.

README (the brand book): the idea in five lines, the receipt's anatomy, colour, type, copy rules, motion, what is provisional. Short. No section that restates another.

## Process

1. Create your artifact: Artifact tool, `type_url` `https://claude.ai/artifact/5M7UeXXcx16TP3vzVFNDzd`, title `Lean paper`, no files. Read `format.md`, `craft.md` and `cover.md` on it before writing anything.
2. Read `/home/rizki/.claude/skills/design-system-artifacts/SKILL.md` (Pitfalls and Verification bind you) and, in `/home/rizki/Documents/pantau-brand/ds/network/NOTES-for-sisters.md`, sections 4, 5, 6 and the two sections added after the live-page check: they record what the page does with the files. That folder's `project/` and `tools/` (`lint.py`, `contrast.py`, `make-harness.py`, `set-heights.py`) are a finished example; copy and adapt the tools, not its design.
3. Write under `project/`. Pin every preview with `width=N` and its measured height. Check each preview at the page's real cell width and wide.
4. Screenshots: `/home/rizki/wiki/bin/brave-shot` and `brave-eval`, one at a time under `flock ~/.cache/rook-tmp/brave.lock`, device scale 2 at most. Look at every image you take. This machine has 7.5 GB of RAM and hangs when it runs out.
5. Upload assets one file per call from inside `project/assets/`, publish once with `root` and `files`, index last, then read the artifact back and compare with local.
6. If an upload or publish is refused, stop and report the exact call. Do not work around it.

## Report back (your final message, plain text)

The artifact URL; the token values you set and every measured ratio; lint and contrast script output; what you verified on the live page and what you could not; every provisional item; any value of mine you changed and why.
