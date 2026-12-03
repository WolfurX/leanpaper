# Task: fixes from the UX audit (2026-12-03), second pass

Repo `/home/rizki/projects/leanpaper`, branch `skeuo-app` (stay on it; no commit, no deploy, nothing sent to a chain). Read `CLAUDE.md` and `SPEC.md` 7 first; their rules bind (copy terms, no em or en dashes, every figure with its source and age, the shared hardware parts, one lamp). Runs after `TASK-ux-fixes.md` (focus rings, calendar date tray, ways back, print not over the graph): build on that state, do not undo it. You write under `app/src/`, `app/fixtures/` and `scripts/shot.sh`. Not `worker/`, `program/`, `design-system/project/`, `app/sketches/`, `SPEC.md`, `CLAUDE.md` (say what they must say).

An independent audit walked every journey as a first-time user; its shots are in `/home/rizki/.cache/rook-tmp/lp-audit/` (file names below). Each item: what a person meets today, then what to build. Words in quotes are the copy to use unless a house rule forbids it.

## Blocking

1. **No wallet is a dead end** (`tray-walletlist-390.png`). With no wallet in the browser the list says only "No Solana wallet found in this browser." Build: the list names Phantom, Solflare and Backpack, each a link to its install page (desktop); on a phone browser each is "Open in Phantom" style deep link that opens this page inside the wallet's own browser (Phantom `https://phantom.app/ul/browse/<encoded url>?ref=<encoded origin>`, Solflare `https://solflare.com/ul/v1/browse/<encoded url>?ref=<encoded origin>`; check the formats in the wallets' docs and say what you verified); one line under them: "lean paper runs on Solana Devnet with test money. Set your wallet to Devnet." When wallets are found, the list is as now.
2. **A cold visitor meets a dead key for about 35 s** ("Chance paused: the options feed is 392 s old.", red light), because the first market read never asks for the date. Build: as soon as the default date is known, ask for it (`market(expiry)`), not only on the 30 s poll; while that first answer is on its way the glass says "Getting a fresh chance" with the light off and the key unlit, never "paused"; "paused" only when the answer came back and the curve is still too old.

## Important

3. **The key says what will not happen.** With no wallet the key reads "Sign and put in $10" and opens the wallet list: it says "Connect a wallet". When the chosen amount is above the wallet's USDC (the app knows the balance) the key says "Get test USDC" when the wallet holds none and otherwise the glass says "You have $46.20. Change the amount." with the key unlit and the amount field flashing once. On the landing the hero key only navigates: it says "Make this prediction".
4. **Swapping the side moves the price without a word.** Keep the same price when it is listed on the other side; when it is not, move to the nearest listed one and flash the price field once (the flash that exists).
5. **Receipts that say untrue things** (`pair-1.png` to `pair-9.png`, `pos-live-real.png`):
   - Unclaimed won, lost and refunded receipts say "on the way" beside a lit Claim key. Write "The house sends it within minutes. You can also claim it now." (won, refunded) and "The house sends your LEAN within minutes. You can also claim it now." (lost).
   - A position opened from the public spike by someone who is not its owner says "You think": write "{owner shortened} thinks BTC will be ...", and show no Claim key and no Save key label change (Save stays). The owner's own view keeps "You think".
   - Lost and refunded receipts print "Fee 2% of the profit ($0.67)": no profit fee was charged. Drop the row there.
   - Settle lines carry no zone ("Usually settled by 08:20.", "Settling at 08:15."): give local time first and UTC once in brackets, by the time rule below.
   - A Settling receipt hides what it pays: keep the "$X if right" line until it is decided.
   - "Won $35.37" for a $10 stake reads as profit: the big line says "Paid $35.37" and a row says "Profit $25.37".
   - Ended receipts keep their "Opened" and "Price at open" rows.
6. **One time rule on every surface**: local time first, and UTC once in brackets where a settle or record time is named ("Sun, Dec 6, 3:00 pm (08:00 UTC)"). Apply to the landing (its story captions, chart labels and source lines now say UTC only), the Bet chart, the date tray, receipts, How. The weekday in headings follows the same local date as the sentence.
7. **Over the maximum names the problem and offers nothing**: beside "Max $278.62 for this one right now." a small plain key "Use $278.62" that sets the amount.
8. **The faucet says nothing while it waits or after it works**: under the key, "Waiting for the check" until Turnstile answers, "The check failed. Try again." when it fails, and on success "Added 100 test USDC" with the balance updated; the tray stays open.
9. **Stake**: with no LEAN, a plate with a key "Make a prediction" to `/app`; each action shows it is working (the key held) and then one line of result ("Staked 124 LEAN", "Unstaked 100 LEAN", "Took $0.42"); the keys say "Stake all 124 LEAN" and "Unstake all 100 LEAN" when the field is empty.
10. **Positions**: ended positions that are not yet claimed sit under "Open" and count as open. Give them their own group between Open and Ended, named "Settled, not yet paid", and count only open ones as open.
11. **The payout book reads as a shortfall** ("$671.81 reserved" beside "Worst case $771.81" under "Every payout is reserved"): one line under the chart, "Worst case $771.81 is covered by $100.00 of stakes taken in and $671.81 reserved." with the live figures.

## Minor (do all that are small; say which you left)

12. Loading placeholders that read as values ("Wed, Oct 00", "BTC $00,000", "0% of the profit, $0.00"): blank bars of the same width.
13. Landing with no open date: no key on the machine (SPEC 7.12), and the no-date line once in the hero and once per section heading at most.
14. "Open the app" in the landing's bar carries the hero's line like the hero key.
15. One precision for chance everywhere: one decimal ("27.5%"), the sentence included.
16. Terms: the stamp and the list say "REFUNDED" where they said VOID, to match the receipt; "at or above" in the confirm tray matches the sentence's "above" (use "above" there, the How page explains the rule); on How replace insider words (keeper, crank, vol authority, options feed, reference equity) with plain ones and move the operator's numbers (SOL balances, sends left today) under a last heading "For the curious".
17. While the receipt prints the key is unlit and held, with the label "Opened".
18. A settled position's chart marks the settle price and time and drops the Pays and Lose projection; its axis covers the position's own dates.
19. The strike tray's slider marks where BTC is now.
20. The glass shows the price's age as "2 min ago" from 90 s up, seconds below.

## Checks before you report

- `npm run typecheck`, `npm run build` in `app/` through `/home/rizki/wiki/bin/polite`.
- `flock ~/.cache/rook-tmp/brave.lock bash scripts/shot.sh` (over 10 minutes: background, wait): every gate ok; add shots for each changed state and gates where a rule can be measured (the key's label per state, no "You think" on a non-owner fixture, no Fee row on lost and refunded, a zone on every settle time).
- Once against the live API on a dev server (free port from 8797 up; leave 8795): a cold `/app` reaches a lit key without ever saying "paused"; no console error.
- Greps as in the other briefs.

## Report (plain text)

Per item: done, changed how, or left and why. New and changed copy as a list. Gate counts, shot paths. What SPEC 7.2 to 7.9, 7.12 and CLAUDE.md must say. What you could not verify (the wallet deep links on a real phone in particular).
