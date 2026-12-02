# Task: the receipt printer in the app (the Bet screen at `/app`)

Repo `/home/rizki/projects/leanpaper`. Read `CLAUDE.md` first; its rules bind (copy terms, no em or en dashes, every figure with its source and the source's own age, the app never computes a price). You write under `app/src/`, `app/fixtures/` if a state needs one, and `scripts/shot.sh`. No commit, no deploy, nothing sent to a chain, nothing under `worker/`, `program/`, `design-system/project/`, `app/sketches/`, and not `SPEC.md` or `CLAUDE.md` (list in your report what they must say afterwards).

## What Rizki decided (2026-12-02)

He wants skeuomorphism in lean paper, "polished just like apple did in its glory", and picked the structure: a countertop receipt printer at the bottom of the Bet screen, the paper rising out of its slot. He approved the sketch and said "let's build the whole page now". His notes on the sketch are part of the design:

- No instruction copy. What can be changed is shown by the thing itself: each changeable value sits on a faint shaded field, and the values roll into their fields.
- The roll repeats while the form is idle ("more often" than every 10 s: every 5 s).

## The source of truth for the look

`app/sketches/skeuo-printer.html` (live at https://claude.ai/artifact/1DJtK6HZYvSrmqijNVnMY3; brief `design-system/TASK-skeuo-printer.md`; final shots `/home/rizki/.cache/rook-tmp/lp-skeuo/shots/final-*`). Port its materials exactly: the token block's material names and values, the body, top face and chamfer, the slot and the brushed tear bar on the paper's 8 px tooth pitch, the paper's fibre and foot shade, the display well and glass, the key well and cap with its travel, the light, the debossed mark, the desk's light pool and contact shadow, the shaded field (`--field`) under each changeable value, the value roll, the stepped feed and the tear. Do not redraw or "improve" them; where the real screen needs something the sketch does not have, draw it with the same lamp (one light, above and slightly in front), the same materials and the same 1 px edges.

## What to build

1. A `Printer` component (`app/src/components/printer.tsx`, styles in `app/src/printer.css`, material tokens added to the app's token block in `styles.css`) that the landing page will reuse next: the machine with its slot, a paper child rising from it, a display (a value with its source and age, and a state line), a light (`ready`, `busy`, `stopped`, `off`), and one key (a label, lit or unlit, a click handler or an `href`). It also runs the print: given a receipt to print, it feeds it out in steps, tears it, and calls back when done.
2. The Bet screen (`app/src/routes/bet.tsx`) on it. Every state, label, rule and sheet the screen has today stays (read the file and `SPEC.md` 7.2 to 7.4: the state table, the failure lines and their fix buttons, the three pickers, the info sheet, the confirm sheet, the wallet states). Only where things sit changes:
   - Order on a phone: top bar, the price chart on the desk, the paper (the sentence with its controls and the three line items), the machine as the last thing on the screen. The paper stands in the slot. At 390 x 844 the ready state fits without scrolling; at 1280 the column stays centred as now.
   - The key is the screen's one button: it carries whatever label and handler the state gives today ("Sign and put in $10", "Loading prices", "Waiting for a fresh price", "Get 100 test USDC", the connect state and the rest); a disabled state is the unlit cap.
   - The display is the spot line (BTC price, Pyth, the push account's own age, ticking as now) on its first row, and on its second row the state line the screen shows today under the slip ("Chance paused: no options feed for this date yet.", "BTC price is ... old. Waiting for a fresh one.", "Opening is paused. Open positions still settle.", and so on), up to two lines; the glass keeps one fixed height at each width whether the row is filled or empty. The chart's own source line stays with the chart.
   - The light: `ready` when the key would open a position; `stopped` when a state line shows and the key is disabled; `off` while prices load; `busy` from the moment the wallet is asked until the print ends.
   - The changeable values (side, price, date, amount) are the shaded fields of the sketch and open what they open today (the side swaps in place; price, date and amount open their sheets). The roll plays on a value when it changes, and as the cue for all of them: about a second after the screen is ready, then every 5 s with no press and no key, only while the key would open a position, no sheet is open and the tab is visible.
3. The print, tied to what really happened. Today a confirmed send waits 600 ms and navigates to `/p/:id` with `feed`, where the receipt slides in. Now: nothing prints until the send is confirmed. While the wallet is asked and the transaction is in flight the key is held down, the light is `busy` and the display's second row says what is happening in the words the confirm sheet uses. When the send confirms, the confirm sheet closes and the receipt prints from the slot (the stepped feed, the tear), built from the same figures the Position page will show; then the app navigates to `/p/:id` and the receipt is simply there (remove the arrival feed on the Position page and whatever only it used). A refused or cancelled send prints nothing: the key comes back up and the failure line shows as today. With `prefers-reduced-motion: reduce` there is no feed: confirm, then navigate.
4. `scripts/shot.sh`: the Bet states it already shoots keep passing their gates at `/app` (change a gate's selector if the markup moved, never its threshold); add the print as two still frames and the printed rest state from a fixture; add gates for the machine: `scrollWidth <= innerWidth` at 320, 390, 1280; the ready state within 844 px at 390; the key at least 44 px tall; contrast of the key's label lit and unlit, the display's value and its state line, with `design-system/tools/contrast.py` (lit label and display value at 4.5 or more, the unlit label at 3 or more, say the numbers).

## Standard

The machine must look as good in the app as in the sketch's shots. After building, shoot the ready state at 390 and 1280 and 3x crops of the slot and paper foot, the display, the key and the body's foot on the desk, put them beside the sketch's `final-ready-*` crops, and fix every place where the app's version is flatter, blurrier or lit differently. Then go through each Bet state's shot and check the display row, the light and the key against the table above. Two critique rounds at least.

## Checks before you report

- `npm run typecheck` and `npm run build` in `app/` (builds and test runs through `/home/rizki/wiki/bin/polite`); the bundle holds no fixture.
- `flock ~/.cache/rook-tmp/brave.lock bash scripts/shot.sh`: every gate ok; say the counts. One headless browser at a time, always under that lock; a dev server takes a free port from 8795 up and is stopped by its process tree.
- Once against the live API (dev server, no fixture parameter): the ready state with today's market, no console error, the spot age ticking on the glass.
- Greps over the files you wrote or changed: zero em or en dashes, middle dots, arrows; zero `text-transform: uppercase`, `transition: all`, `infinite`; every `:hover` inside the hover query; the words bet, trade, odds, guaranteed, safe absent from copy; no instruction copy for the fields.

## Report (plain text, final message)

Files written and changed. The `Printer` component's props, so the landing can use it. Where each of today's Bet states now shows (display row, light, key), as a table. The print sequence with its triggers and timings, and what happens on a refused send and under reduced motion. Each critique round: faults seen against the sketch's crops, fixes. Gate counts and the contrast numbers. Paths of the new shots. What `SPEC.md` section 7 and `CLAUDE.md` must now say. What you could not verify.
