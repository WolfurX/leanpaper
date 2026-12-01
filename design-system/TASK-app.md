# Task: move the lean paper app onto the design system

The design system is finished and live: https://claude.ai/artifact/5UzE3pnwMu7a7giwj4xkKT. Its files are in `design-system/project/` (`README.md`, `tokens.json`, `components/bundle.css`, `components/bundle.js`, each component's `README.md` and `preview.html`, `fonts/`, `assets/Logo/mark.svg`); renders of every component are in `design-system/shots/`. Read the README and look at `shots/Receipt.png`, `Sentence.png`, `PositionStub.png`, `Ladder.png`, `PriceChart.png`, `TopBar.png`, `Button.png`, `Field.png` before touching the app. `design-system/BRIEF.md` holds the idea and the owner's words.

## Goal

The app in `app/` looks and behaves as the system says: a dark desk, paper for what is the user's, Martian Mono only, one canary accent, and the receipt as the position. The owner's sentence for it: "just like you're buying the option and directly receive the receipt". Today the app is light (Archivo, ground `#f7f6f1`, brown accent `#8f5306`, underlined controls, no cards).

## What changes

- `app/src/styles.css`: rewritten on the system's tokens (copy the token values as CSS variables and port the system's core rules: slip with its one serrated mask, sentence, line items, buttons, field, ladder, stub, stamp, receipt, top bar, source line). No colour literal outside the token block. `app/index.html`: the font (self-host `MartianMono-Variable.ttf` from `design-system/project/fonts/` under `app/public/`, no Google Fonts request), `theme-color`, and a favicon from `mark.svg`.
- `/` (bet): the sentence and its rows sit on a slip; the source line and the one canary button sit on the desk below it. Every state of SPEC 7.2 keeps its text and its logic.
- After a successful sign the receipt feeds out once (the system's one motion, with its reduced-motion fade) and is the open `Receipt` of that position. Today `bet.tsx` waits 600 ms and navigates to `/p/:id`; keep the route, and make the arrival on a just-opened position play the feed once (router state, not a query string). No `setTimeout` sized to an animation and nothing gated on `animationend`.
- `/p/:id`: the position is a `Receipt` in its state (open, won, lost, void) with the lines SPEC 7.5 lists; a lost one shows its LEAN; claim actions are buttons on or under the paper as the system's `Button` README says.
- `/positions`: a column of `PositionStub`s, open first.
- `/stake`, `/how`, the sheets and the wallet sheet: restyled on the same tokens. Sheets are desk-raised surfaces; a picker list inside a sheet uses the `Ladder` look where it lists strikes.
- The chart follows `PriceChart`.
- `SPEC.md`: section 7.11 and every line of section 7 and the table near line 661 that states the old look (light theme, the accent hex, Archivo, underlined controls, "no cards") are rewritten to state the new one, and nothing else in the spec moves. `CLAUDE.md`: only the sentence "Mobile first, light theme, one accent, one radius, no cards, callouts, badges or pills" is rewritten to match. `scripts/shot.sh`: gates that encode the old colours or the old control style are updated to the new values; no gate is removed or weakened, and contrast gates are recomputed against the new tokens.

## What must not change

- Nothing under `program/`, `worker/`, `vectors/`, `spike/`, `deployments/`, `design-system/project/`. No number, formula, rounding, source or age shown by the app changes; `src/lib/` changes only where a component needs a new presentational helper. Every string in SPEC 7.2 to 7.10 stays word for word unless the spec edit above covers it.
- Copy rules of the repo `CLAUDE.md` bind every new string: `position`, `LEAN`, `house`, `chance`; never `bet`, `trade`, `odds`, "guaranteed", "safe"; no em or en dashes, no middle dots; buttons start with a verb. Labels the design system added that are not in the spec ("Reserved", "Settles", "LEAN minted", "Paid, sent to your wallet", the signature labels) may be used, and you list each one you used in the report so the owner can rule on them.
- No commits, no deploy, no `wrangler`, no devnet transaction. Nothing outside `/home/rizki/projects/leanpaper`. Nothing under `~/wiki`.

## Checks (all must be run and reported with their output)

- `npm run typecheck` and `npm run build` in `app/`.
- `sh scripts/shot.sh` from the repo root, through `/home/rizki/wiki/bin/polite` if it builds, with every gate printed. It starts its own dev server on 5199 and shoots one page at a time; never run a second headless browser beside it (take `flock ~/.cache/rook-tmp/brave.lock` for any shot of your own). 7.5 GB of RAM: no parallel builds.
- Look at every screenshot it writes (390, 1280, 320, every fixture state) and fix what is cut, overlapping or unreadable. Then shoot the just-signed arrival at 390 and look at it.
- Greps: zero em or en dashes and middle dots in `app/src` and `app/index.html`; zero colour literals in `styles.css` outside the token block; zero `text-transform: uppercase`; every `:hover` rule inside `(hover: hover) and (pointer: fine)`.

## Report back (plain text)

Files changed with one line each; the full gate table of `shot.sh`; the exact SPEC and CLAUDE.md lines before and after; every label used that the spec does not contain; what you could not verify (the feed motion on a real phone, focus rings) stated plainly; anything in the design system that did not survive contact with the real app, with the component and what you did instead.
