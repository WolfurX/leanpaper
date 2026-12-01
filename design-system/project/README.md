lean paper is a prediction market on Solana against one house pool. The whole product is one sentence the user signs. v1 runs on devnet with test money.

## The idea

1. You sign a sentence: "I think BTC will be above $62,000 on Fri, Dec 4. If I put $10 I get $33.56."
2. The receipt prints. The paper that was the form is now printed.
3. The receipt is your position. A list of positions is a column of receipts.
4. Paper carries what is yours. The desk is everything around it.
5. One accent, `canary`: the button you sign with, the figure you get, the row you chose.

## The receipt

Build every screen as paper on a desk, from these parts.

- Before signing, a `Slip` holds the `Sentence`: four blanks with a dashed underline (side, strike, date, amount) and the marked figure. `LineItems` under it give chance, pays and fee. Below the slip, on the desk: a `SourceLine` and one primary `Button`, "Sign and put in $10".
- After signing, the same paper is a `Receipt`. Top to bottom: the head (wordmark, when it was opened, the word Open), the sentence without blanks, the big line ("$33.56 if right"), the line items (put in, pays, fee, reserved, settles), the signature of the transaction in full.
- A settled receipt carries a `Stamp` in the head: PAID, LOST or VOID. Its big line says "Won $35.37", "Lost $7" or "Refunded $12", and the price it settled on is a line item with its source and time.
- A lost receipt prints the LEAN it minted with a plus sign, the way a shop receipt prints points.
- In a list each position is a `PositionStub`, `space-2` apart, open ones first.
- Paper has square corners and a serrated top and bottom edge at `tooth` pitch, cut by the mask on `.lp-slip`. Do not round it, outline it or give it a shadow. A slip is at most `slip-max` wide.
- The `Ladder`, the `PriceChart`, every `SourceLine` and the `TopBar` are the house's, so they sit on the desk, never on paper.

## Colour

One theme, dark: `Night desk (dark)`. Four core colours, the rest are roles on one of the two grounds.

| token | value | use | measured |
|---|---|---|---|
| `desk` | #15171C | the ground | |
| `slip` | #FAFAF7 | paper; text on desk | 17.14:1 on desk, 14.46:1 on desk-raised |
| `ink` | #0E0F12 | text on paper and on canary | 18.32:1 on slip, 15.02:1 on canary |
| `canary` | #FFE36E | the one accent | 14.05:1 on desk, 11.86:1 on desk-raised |
| `desk-raised` | #23262E | hovered row, disabled button | 1.18:1 on desk, decorative |
| `desk-muted` | #9A9DA6 | labels and sources on desk | 6.61:1 on desk, 5.58:1 on desk-raised |
| `desk-line` | #3A3F4B | hairline between rows on desk | 1.70:1, decorative |
| `desk-edge` | #757A87 | edge of a control on desk | 4.17:1 on desk, 3.52:1 on desk-raised |
| `slip-muted` | #5F6268 | labels and notes on paper | 5.84:1 on slip |
| `slip-line` | #D5D5CF | hairline between rows on paper | 1.40:1, decorative |
| `slip-edge` | #80838A | edge of a control and dashed rule on paper | 3.63:1 on slip |
| `won`, `lost` | #007840, #BD3838 | won and lost on paper | 5.34:1 and 5.30:1 on slip |
| `won-desk`, `lost-desk` | #4CC38A, #FF8A80 | won and lost on desk | 8.09:1 and 7.85:1 on desk, 6.82:1 and 6.62:1 on desk-raised |
| `canary-hover`, `ink-hover` | #F2CF45, #2A2D35 | button fills under a fine pointer | ink 12.58:1, slip 13.16:1 |

- Text on desk is `slip`, muted text `desk-muted`. Text on paper is `ink`, muted text `slip-muted`. Do not swap them: `ink` on desk is 1.06:1.
- `canary` is spent three ways only: the primary button, the selected ladder row, the marked figure. On desk it is a fill with `ink` text, or text. On paper it is a highlighter behind `ink` text and nothing else: as a line or as text on slip it is 1.21:1.
- `won` and `lost` are close in lightness, so colour never carries the result alone. The big line says Won or Lost, the stamp says PAID or LOST.
- A control's edge is `desk-edge` or `slip-edge`. The two `-line` hairlines only divide rows.
- Keyboard focus is a 2px ring, 2px off: `canary` on desk, `ink` on paper.
- Floors: 4.5:1 for text, 3:1 for type of 24px and up and for edges and marks that carry meaning.

## Type

Martian Mono only, the variable file `fonts/MartianMono-Variable.ttf` (weight 100 to 800, width 75 to 112.5, OFL 1.1, licence in `licenses/OFL.txt`). No second family. Four roles, each a width of the one face:

| role | styles | width | weight | size and line |
|---|---|---|---|---|
| display | `display`, `display-sm` | 75 | 700 | 40/44, 28/32, tracking -0.03em |
| sentence | `sentence`, `sentence-sm` | 75 | 600 | 24/32 with tracking -0.03em, 15/20 |
| text | `text`, `text-sm` | 85 | 400 | 14/22, 12/18 |
| label | `label` | 100 | 500 | 11/16 |

- Put the style's class on the element. The width is set with `font-variation-settings: "wdth" N` by `components/bundle.css`; a type style cannot carry it. A page that uses the classes without that stylesheet gets width 100.
- `display` is for the wordmark, a receipt's big line and a page headline. `sentence` is for the sentence the user signs, on the form and on the receipt. `sentence-sm` is for button labels and the lines of a position stub.
- Digits are tabular by nature. Right-align amounts and keep their cents in a column.
- Sentence case everywhere, labels included. Never `text-transform: uppercase`. The stamp word alone is typed in capitals.

## Shape

- Spacing is a 4px base: `space-1` 4px to `space-12` 48px. A slip's padding is `space-5`; buttons and inputs are `space-12` high.
- One radius, `radius` 4px, on buttons and inputs. Paper takes none.
- No shadows and no gradients. A raised surface is `desk-raised`, an edge is a 1px line.
- No icon set. State is a word or a stamp; the arrow in "$10 → $33.56" is a glyph of the face.

## Copy

- Plain, terse sentences. The sentence the user signs is in the first person ("I think", "I put", "I get"); everything else says "you".
- Buttons start with a verb and name the outcome: "Sign and put in $10", "Get 100 test USDC", "Claim $35.37". A disabled button says why: "Waiting for a fresh price".
- One term per thing: `position`, `LEAN`, `house`, `chance`. Never bet, trade or odds.
- Never "guaranteed" or "safe". Say "reserved the moment you sign", never "in the vault before you sign".
- Every figure names its source and the source's own age: "Pyth, 12 s ago". "Options market" names only the chance read from options prices.
- One Pyth price at 08:00 UTC on the day settles a date. Settlement by about 08:15 UTC, payout by about 08:20 UTC.
- Amounts: "$10" inside a sentence, "$10.00" in a column, "3.36x" for the multiple, "27.5%" for a chance.
- No em or en dashes, no middle dots, no emoji.

## Motion

One moment moves: a new `Receipt` with `feed` slides out from under the desk's edge after signing, transform only, 420 ms. Under `prefers-reduced-motion` it fades in. Hover is a colour change, inside `(hover: hover) and (pointer: fine)`. Nothing else moves: no transitions on controls, no animated chart, no spinner.

## Provisional

- The mark (`assets/Logo/mark.svg`) and the wordmark are provisional. lean paper has no logo yet. Clear space, minimum size and a one-colour version are not defined.
- The settled receipts in the previews show the app's test fixture (Fri, Oct 23, BTC at $84,512.33), because the scenario's own date has not settled. The LEAN figure (110), the test USDC balance ($46.20), the count of open positions and the time a receipt was opened are sample values, not live ones.
- The page's Typography view draws every style at width 100. The widths in the table above are the truth; the component previews show them.
