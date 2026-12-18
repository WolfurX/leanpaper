# Security

lean paper runs on Solana devnet with test money. It is not for mainnet, and no outside firm has audited it.

## What has been reviewed

- The money path got one independent adversarial review on 2026-12-03, read-only, by an Opus agent, as [deployments/review-m7.md](deployments/review-m7.md) records. It covered the whole Anchor program, `/api/send`, `/api/build`, `/api/crank`, the price relay, the scheduled handler, the request guard and the app's sign and send path. It found nothing in the program that lets anyone take from the vault, redirect a payout or claim more than settlement booked, and five problems in the Worker. All five are fixed. The findings, the fixes, the regression tests and the items the reviewer suspected but did not confirm are in that file.
- Tests: the program has litesvm suites (adversarial, invariants, flow, token and stake) that run with `cargo test` in `program/`, and the Worker has more than 130 tests that run with `npm test` in `worker/`. Every expected number in them comes from the Python reference in `vectors/`, not from the code under test.
- The Worker's signing keys (fee payer, crank, vol authority) and its API keys live in Cloudflare Worker secrets. The admin key and the deployer key, which is also the upgrade authority, are kept on the operator's machine and never in the Worker. None is in this repository, and nothing secret is a `VITE_` variable, so none is in the app bundle. [deployments/devnet.md](deployments/devnet.md) holds public addresses only.

## What is not done

- No external audit.
- On devnet the program's upgrade authority is one key, the deployer. Mainnet needs a multisig with a timelock on it and on the admin key.
- The devnet price account is fed by this project's own relay of the BTC update Pyth signs on Fogo, so which genuine print lands is decided by whoever replays one first. The relay is devnet-only and goes away on mainnet ([SPEC.md](SPEC.md) 1.2 and 6.1).
- The limits on `/api/send` and `/api/crank` are counted in Workers KV, which is last write wins across isolates, so the daily budgets are soft bounds under load (finding 3 of the review, residual).
- The pool is seeded with test USDC and the faucet gives 1,000 a wallet an hour. A mainnet build compiles both out.

The gate before real USDC is named in [SPEC.md](SPEC.md) section 0: an external audit, a multisig with a timelock on the admin key, a seeded pool and a Pyth plan.

## Reporting a problem

Report it privately through this repository's Security tab (Report a vulnerability). If that is not open to you, open an issue that names the class of problem and leaves out how to trigger it, or send a direct message to `@wolfur` on X, and the details go there.
