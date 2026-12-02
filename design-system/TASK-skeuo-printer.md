# Task: the receipt printer (a skeuomorphic Bet screen, one polished sketch)

One file: `app/sketches/skeuo-printer.html`, in artifact form (no `<!doctype>`, `<html>`, `<head>`, `<body>`; a `<title>`, the font link, one `<style>`, the markup, one `<script>`). Render it for checking with `/home/rizki/wiki/bin/artifact-wrap app/sketches/skeuo-printer.html`, which writes `app/sketches/preview/skeuo-printer.html` inside the real publish skeleton. That skeleton's `body` sets a system font, a white ground and black text, so set font, ground and colour on `body` yourself. Those two files and your shots (`/home/rizki/.cache/rook-tmp/lp-skeuo/shots/`) are all you write. No commit. Nothing under `app/src`, `worker/`, `program/`, `design-system/project/`.

## What Rizki asked for (2026-12-02, his words)

"i want to bring skeumorphism back and i think this is the right chance to do it. we already have the receipt-like element. maybe we can add like a pos machine here that spit out the receipt element at the middle. one thing tho, the skeumorphism should be polished just like apple did in its glory."

He then picked this structure: a countertop receipt printer at the bottom of the Bet screen, the paper rising out of its slot; the machine's display is the BTC price line, its one big key is the sign button, its light shows the state.

## What exists (read before drawing)

- The product: lean paper, "I think BTC will be above $62,000 on Fri, Dec 4. If I put $10 I get $33.56." You sign the sentence; the receipt that prints is your position. Repo rules in `CLAUDE.md` (copy terms, no em or en dashes, never the words bet, trade, odds, guaranteed, safe in copy).
- The Night desk design system: `design-system/project/` (`tokens.json`, `components/bundle.css`, `README.md`, shots in `design-system/shots/`). Dark desk `#15171C`, paper slips `#FAFAF7` with a serrated edge at an 8 px tooth, Martian Mono only, one accent (canary `#FFE36E`), 4 px radius.
- The Bet screen as shipped: `app/src/routes/bet.tsx` and `app/src/styles.css` (the sentence on a slip, three line items, the source line, the canary button on the desk). The landing sketch `app/sketches/landing5-night.html` has the open receipt's markup and copy (`.lp-receipt`).

## The object

A thermal receipt printer standing on the dark desk, seen from the front and a little from above, so you see a shallow top face (where the slot is) and the front face (display, light, key). It is the bottom of the screen; the paper rises from the slot and carries the sentence. It must read as one real, manufactured thing: the kind of object a person would want to touch.

Every part does a job. Nothing is decoration:

| Part | What it is on the machine | What it does in the product |
|---|---|---|
| Slot and tear bar | a dark recess on the top face with a metal tear bar | the paper comes out of it; the bar's teeth are the same 8 px pitch as the paper's serrated edge, because that edge is where the last receipt was torn |
| Paper | the system's slip, with a little physical life (see below) | the form: the sentence with its three choices (price, date, amount) and the three line items |
| Display | a recessed glass window with lit text | the price line and its source and age ("BTC $59,707", "Pyth, 70 s ago"), and one status line when there is something to say |
| Light | one small LED | ready (green, the system's `won-desk`), printing (canary), paused (the system's `lost-desk`) |
| Key | one wide physical key, canary | "Sign and put in $10"; it travels when pressed |
| Mark | "lean paper" debossed in the body, small | the brand; no other badge, sticker, screw or vent |

No number pad, no second button, no cable, no logo plate, no fake screws, no vents. If you want to add a part, name its job or leave it out.

## The bar: Apple at its best

Think of the objects Apple drew when it was good at this (the Calculator, the Compass, the Voice Memos microphone, the Passbook shredder) and of how its hardware is photographed. What made them work, and what this must do:

- One light, from directly above and slightly in front. Every surface answers it the same way: top edges catch a thin highlight, bottom edges go dark, things that stick out cast a soft shadow below, things cut into the body are dark at their top lip and lit at their bottom lip. Check every part against this; one wrong shadow breaks the object.
- Material, not gradient. The body is matte graphite polycarbonate: a broad, quiet tonal fall from top to bottom, an almost invisible grain (an inline SVG `feTurbulence` filter or a tiny data-URI noise, a few percent), and a crisp chamfer where the top face meets the front face. The tear bar is brushed metal: a tight horizontal streak, a bright line on its upper edge. The display is glass over a dark well: an inner shadow all round, one faint diagonal reflection across the glass, text that glows a little into the glass. The key is a single moulded cap: slightly domed (a soft highlight across its upper third), sitting in a well with a visible gap, with a legend that reads as printed on it.
- Edges are one pixel and exact. Highlights and lip shadows are 1 px lines (0.5 px where the screen allows), not blurs. Radii are consistent with how the thing would be moulded: one body radius, one inner radius, and they are concentric (inner radius = outer radius minus the gap).
- Contact. The machine sits on the desk: a tight dark contact shadow right under it and a wide soft ambient one. The paper sits in the slot: the slot's far lip shows above the paper's foot, the tear bar throws a thin shadow onto the paper, the paper throws a soft one onto the top face.
- Restraint. No glossy candy highlights, no bevel on text, no leather, no stitching, no lens flare, no rainbow. Dark, quiet, expensive. If a detail is noticeable before the sentence is, it is too loud.
- The paper is still paper: flat ink, no gloss. Give it only what paper has: a faint shade where it bends into the slot, a barely visible fibre tone, and the serrated top edge of the last tear.

Colours: the system's tokens, copied into one `:root` block with their names, plus a small named set for the materials (body, body highlight, body shade, metal, glass, well, glow). No colour literal outside that block. One dark look; say so with `color-scheme: dark` and set ground and text colour on `body`.

Type: Martian Mono only (Google Fonts, both axes: `family=Martian+Mono:wdth,wght@75..112.5,100..800`), the system's seven type styles. The display uses the face too (no segment font); what makes it a display is the glass, the glow and the spacing.

## Layout

- Phone first, 390 x 844: top bar (wordmark, "Positions", "Connect") as the app has it; the paper; the machine as the last thing on the screen, its key in thumb reach, its foot on the bottom safe area. The whole screen fits without scrolling in the ready state.
- 1280 x 800: the same column, centred, the machine about 480 px wide, the desk around it empty. Do not fill the desk with anything.
- 320: nothing overflows; the key's legend stays on one line.
- The three choices in the sentence stay real controls (the dashed blanks are buttons). In this sketch tapping a blank cycles to the next value of a short list (two or three prices, two dates, three amounts) and the figures follow from the table below; no bottom sheets.

## States (each reachable by `location.hash` and a global `setState(name)`, for shooting)

| State | Light | Display | Paper | Key |
|---|---|---|---|---|
| `ready` (default) | green | BTC $59,707 / Pyth, 70 s ago | the sentence with figures and the three line items | lit, "Sign and put in $10" |
| `paused` | `lost-desk` | BTC $59,707 / Chance paused, no options feed yet | the sentence with its figures greyed as the app does, no line items | dull, not pressable |
| `printing` | canary | Printing | part way out: the receipt's upper half above the slot | held down |
| `printed` | green | BTC $59,707 / Position open | the receipt, torn off, resting above the machine; a fresh blank foot of paper in the slot | lit, "Make another" |

Ruling, 2026-12-02: the price with its source and age stays on the glass in every state; the status ("Printing", "Position open", "Chance paused, no options feed yet") sits beside or under it. The table's rows that show a status alone are replaced by this (repo rule: every figure carries its source and age).

Scenario (sourced figures of the landing sketch; do not invent others):

| Price | Chance | Priced at | Pays | Fee | $10 gets |
|---|---|---|---|---|---|
| $62,000 | 27.5% options market | 29.4% | 3.36x | 2% of the profit, $0.48 | $33.56 |
| $64,000 | 12.0% options market | 13.3% | 7.40x | 2% of the profit, $1.31 | $74.04 |

Date "Fri, Dec 4"; a second date may be offered only greyed as "no chance yet". Amounts $10 only with figures; other amounts may scale the payout linearly from the row ($20 gets $67.12 at $62,000) and the fee with it. Receipt copy as in `landing5-night.html` (`.lp-receipt`: "I think BTC will be above $62,000 on Fri, Dec 4. I put $10.", "$33.56 if right", Put in, Pays, Fee, Reserved, Settles).

## Motion (read `/home/rizki/wiki/skills/ui-craft/SKILL.md` step 4 first; its gate binds)

One sequence, started by pressing the key, about 2.2 s, then rest:

1. The key travels down 2 px, its well shadow closes, the light goes canary (120 ms).
2. The paper feeds up out of the slot in steps, as a thermal printer does: short, even advances (`steps()` timing or a stepped keyframe set, about 14 advances over 1.4 s), the sentence slip leaving at the top while the receipt's lines come out of the slot. Transform only. The slot's shadow on the paper stays put while the paper moves under it.
3. The feed stops, the paper tears at the bar: the receipt lifts a few pixels and settles above the machine with a new serrated foot; a short blank foot of fresh paper stays in the slot. The key comes back up, the light goes green, the display says "Position open".

Pressing "Make another" feeds a fresh slip with the sentence (the same stepped feed, shorter). Hover is a colour or light change inside `(hover: hover) and (pointer: fine)`; the key has a real `:active` travel. Under `prefers-reduced-motion: reduce` the states change with no movement. Nothing loops; no `infinite`.

## Work in rounds

Round 1: build it. Round 2 and 3: shoot, look, fix. At least two full critique rounds before you report; more if a round still finds a lighting or contact fault.

- Shots through `/home/rizki/wiki/bin/brave-shot` of the preview file, one at a time, each under `flock ~/.cache/rook-tmp/brave.lock`: each state at 390x844 and 1280x800, `ready` at 320x700, and tight crops of the machine (shoot at 1280 and crop with `magick`, or shoot a zoomed copy) for the slot and paper foot, the display, the key, the body's edges and its contact with the desk. Under `BRAVE_FLAGS=--force-prefers-reduced-motion` for the rest states, and two still frames of the feed (expose them through `setState('printing')`).
- Look at every crop and ask, part by part: where is the light, and does this edge agree with it? Does this part sit in, or on, the part beneath it? Would a product photographer accept it? Write down each fault you see and what you changed.
- Measures (`/home/rizki/wiki/bin/brave-eval`): `scrollWidth <= innerWidth` at 390 and 320; the whole `ready` screen within 844 px at 390; every text at 11 px or more; contrast of the display text on its glass, the key legend on the key, the debossed mark (it may be low, it is a mark, but say the number), and the paused states, with `design-system/tools/contrast.py`; computed text colour of a heading is not black (the skeleton check).
- Greps on the file: zero em or en dashes, middle dots, arrows; zero colour literals outside the token block; zero `text-transform: uppercase`, `transition: all`, `infinite`; every `:hover` inside the hover query; the words bet, trade, odds, guaranteed, safe absent from copy.

## Report (plain text, final message)

What the machine is made of and how each material is drawn (the layers of each part). Each critique round: the faults you saw in the crops and the fixes. Every animated surface with trigger, duration and timing. The measures and contrast numbers. The paths of the final shots and crops. What you could not get right and would want another round on. Anything in the Night desk system this breaks (it is a flat system: say what a physical version of it needs added to the tokens and rules).
