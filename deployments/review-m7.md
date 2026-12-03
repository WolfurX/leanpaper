# M7: money-path review (2026-12-03)

One fresh adversarial reviewer (an Opus agent, read-only) was given the whole program, `/api/send`, `/api/build`, `/api/crank`, the print relay, the scheduled handler and the request guard, and the app's sign and send path. Tests as found: Worker 107 of 107, program `cargo test` 95 of 95.

## Verdict

Nothing in the program lets anyone take from the vault, redirect a payout or claim more than settlement booked. The findings were in the Worker.

## Findings and what was done

| # | Severity | Finding | Fix | Regression test (red before) |
|---|---|---|---|---|
| 1 | high | The claim pass created token accounts on the crank key down to the bare settlement reserve, while the print relay on the same key needs the reserve plus its VAA rent and fees. A few claims could park the key under the relay's floor; no print then lands and every date voids. Wallets that close the token accounts the crank funds could drive it and keep the rent. | `ataAllowed` and `claimCreatesAta` stop at `reserve + RELAY_HEADROOM` (the rent of the largest VAA one transaction can write, plus both fees: 9,795,760 lamports). | `crank.test.ts`: three tests under "M7" |
| 2 | medium | `/api/send` wrote its budget counters and claim records after the transaction went out. A failed KV write (the one-write-a-second limit on the global key, or any outage) answered 500 for a position that had landed, and the app said "Nothing was opened". | The budget is charged before the send (`reserveSend`); a counter that cannot be written refuses with nothing sent; a send that never went out gives its reservation back; claim-record writes can no longer change the answer. The app treats a send with no clear answer as unconfirmed ("Check Positions"), never as nothing opened. | `send.test.ts`: "a send whose budget counter cannot be written...", "a claim that landed answers with its signature..." |
| 3 | medium | Admission read the counters seconds before writing them, so sends arriving together were all admitted against one reading and the daily budgets could be passed. | Admission and charge are one step, taken one at a time per isolate, with this isolate's own recent writes winning over a lagging KV read. **Residual:** across isolates the counters are still last-write-wins; the strict bound is a Durable Object counter, which SPEC 6.2 already names for mainnet. Devnet's loss if it is passed is the fee payer's test SOL. | `send.test.ts`: "two sends at once that together pass the global budget..." |
| 4 | low | The crank's daily SOL count was written only at the end of the claim pass, so a throw after token accounts were created left their rent uncounted. | The write is in a `finally`. Overlapping passes and an owner closing an account between check and send can still undercount; both are bounded by the floor of finding 1. | covered by finding 1's floor; no separate test |
| 5 | low | The relay assumed the receiver's update fee stays zero. | Each relay transaction is simulated with the payer's account returned; if the payer would lose more than the VAA rent, the fees and 0.002 SOL of slack, the push stops. | `relay.test.ts`: "a transaction whose simulation shows the payer losing far more..." |

Worker after the fixes: 114 of 114.

## Suspected, not confirmed, not changed

- `/api/send` reads the fee payer's balance and runs the simulation in parallel against possibly different states; under load the charge can be understated.
- `crank:lock` is a get then a put, so two visitor cranks can overlap; duplicates fail on chain at 5,000 lamports each, 20 calls per IP a day.
- Reaching the account's Workers spending limit stops every invocation, crons included, so the relay and settlement stop until it is raised.
- Which genuine print lands is chosen by whoever replays one first, or by the source RPC the relay reads. SPEC 1.2 accepts this on devnet.

## Checked and found sound

Every Accounts struct's seeds, `has_one` and address pins; claim destinations derived from `Position.owner`; claim totals never above `owed`; a void refunding exactly `premiums`; the vault invariant unchanged at settle; `r <= e` through open, settle, withdraw, deposit and close; record and void disjoint in time; Full verification, feed, exponent and positive-price checks; pricing band, envelope and rate limit; staking snapshots; admin paths; the `/api/send` allow-list (house only in its own slots, one program instruction, capped compute budget, owner-signed claims, Turnstile once, fail closed on a null fee or account); `/api/build` accounts; the relay building every program id and account itself; the visitor crank signing only record and settle above the reserve; the app signing the Worker's message verbatim with the floor the screen shows.
