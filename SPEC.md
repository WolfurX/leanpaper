# lean paper: v1 spec (devnet), revision 2

Single source of truth for M1 to M7. Supersedes the memo where they differ. Every number carries a source tag or is marked `parameter, default X`. Revision 2 (2026-10-17) applies the checker's 12 blocking and 21 minor items to revision 1; the changes are listed in section 11.

Tags: `[memo s]` `/home/rizki/wiki/artifacts/solana-options-2026-10-17/memo.md` section s; `[M0 s]` `spike/M0-DECISION.md` section s; `[PT s]` `lane-papertrade.md` section s (Papertrade's docs as a spec); `[math s]` `lane-math.md`; `[smile]` `spike/smile/REPORT.md` and `spike/smile/SPEC.md`; `[anchor]` `spike/anchor/REPORT.md`; `[push]` `spike/push/REPORT.md`; `[hunch s]` `lane-hunch.md`; `[user s]` `proposal-user.md`; `[mech s]` `proposal-mechanism.md`; `[C]` computed by `vectors/spec_numbers.py` in this repo (`python3 -I vectors/spec_numbers.py`, `math.erfc`, no numpy; every `[C]` figure is in its output, numbered by section); `[R]` Rizki's decision of 2026-10-17; `[I]` inferred; `[checker n]` blocking item n of the revision 1 check (minor items as `[checker minor n]`); `[CF]` Cloudflare's KV docs as fetched by the checker on 2026-10-17.

Units everywhere: USDC in micro-USDC (u64, 6 dp); probabilities, fees and caps in ppm (u32, 1e6 = 100%); prices and strikes in Pyth units (i64, exponent -8, so 1 USD = 100,000,000); time in unix seconds (i64); tokens in base units (6 dp). Rust integer arithmetic with checked ops, u128 intermediates where a product can exceed u64, a 256-bit intermediate (`U256`, four u64 limbs, in-house, no crate) where a u128 product can exceed u128 (section 4.6). `floor` is integer division; `ceil(a / b)` is `(a + b - 1) / b` on non-negative integers. The TS port uses BigInt for every one of these formulas and must match bit for bit.

## 0. Scope and non-goals

In v1 (devnet, test money):
- One market: BTC/USD. One instrument: cash-or-nothing binary at expiry, "BTC will be above/below $K on [date]", settled on one Pyth print at 08:00 UTC `[R 3]`.
- One counterparty: the house pool, seeded with 100,000 mock USDC minted into the vault by `initialize` under the `test-money` feature, model priced, grown by losses, every payout and the loss carve reserved at open, no queue `[R 2]`.
- Funding: the user signs every `open_position` with their own wallet; the stake moves owner ATA to vault inside that transaction with the owner as authority; the house co-signs as fee payer and pays Position rent; payouts only to the owner's ATA derived on chain `[R 5]`.
- Fees and token: Papertrade's schedule and token model with the adjustments in section 4; the token is a Token-2022 NonTransferable mint from launch; staking and USDC dividends ship on devnet with mock USDC `[R 6]`.
- Spot and settlement on devnet: the sponsored Pyth push account for spot, `PushEarliest` settle mode; `Lazer` spot and `HermesUnique` settlement are coded, tested on fixtures, and exercisable only on mainnet behind a Pyth plan `[R 7]` `[M0 1, 2]`.
- Stack: one Anchor program; one Cloudflare Worker (Hono) for API and cron; Cloudflare Pages for the app; KV for the forward log, the claim records, the send counters and the crank lock; all on Rizki's personal Cloudflare account `0a547f88f72555c1912b4f1b38471de6` `[R 4]` (read via `bin/cf personal`).
- Screens: Bet with three sheets and confirm, Position, Positions, Stake, How with the house numbers.

Not in v1 (each with why): mainnet (audit, Squads multisig and timelock, seed, Pyth plan, real USDC are the mainnet gate `[memo 2]`); ETH and SOL (one vol source each, after BTC works); early close or sell-back (needs a two-way model bid); expiries under 1 day or over 8 days (lag and wing evidence `[memo 1.1]`); Hunch's ramp spread, one-touch, ranges (`[math 3, 5]`); leaderboard, crowd, referrals, Telegram, i18n, dark theme, share cards, confetti (scope); session keys, allowance, deposit balance (`[R 5]`); outside LP shares (the seed is the house's); the drawdown brake (refuted `[memo 1.2]`); discrete-TWAP settlement (later hardening `[memo 1.4]`); builder codes (later `[R 6]`); token transferability (later admin migration, section 4.5); the utilisation premium as a live price term (compiled, default off, section 2.2 and question 2 in section 10); Vercel, GitHub Actions, any box (`[R 4]`).

## 1. Instrument and settlement

### 1.1 Instrument
- `Above` at strike `K` pays `Y` iff `S_T >= K`; `Below` pays `Y` iff `S_T < K`. One side always wins. Max loss is the stake. Hold to expiry `[memo 1.1]`.
- Copy says "will be above $K on [date]", never "goes above by" (a touch condition the product does not pay `[hunch 2.5]`).
- Expiry `T`: `ts % 86400 == 28800` (08:00 UTC), `now < ts <= now + 8 x 86400`. The vol authority creates only Deribit-listed dates (off chain; the chain checks the two conditions) `[memo 1.1]` `[smile pitfall 5]`.
- Entry cutoff: `open_position` requires `clock <= ts - cutoff_s`. `cutoff_s` devnet 21,600 (6 h: under 6 h the push-age term exceeds the band's resolution `[M0 1]`), mainnet 3,600 `[memo 1.1]`. Parameter, read from Config at open.
- Strike ladder per expiry: `K_j = base + j x step`, `j = 0..63`. `step` is the smallest of {100, 250, 500, 1000, 2500} USD (x 1e8 in Pyth units) with `step >= S x sigma_atm x sqrt(tau) / 8`; `base = round(S / step) x step - 32 x step` (ladder centred on spot, about plus or minus 4 sigma) `[memo 1.1]`, centring rule `[I]` to fix the smile lane's flat 500 that reached only 96,500 `[M0 6 M1]`. At S 81,470 and 37% vol: 1 d step 250 (73,500 to 89,250), 2 to 6 d step 500 (65,500 to 97,000), 8 d step 1,000 (49,000 to 112,000) `[C 7]`.
- Listing band: a side is openable only where `80_000 <= p_side <= 920_000` ppm (pays about 1.09x to 12.5x) `[memo 1.1]`. Enforced on chain at open and mirrored by the UI, which shows only strikes that pass every on-chain gate of section 3.3 (band, envelope, ladder) in `pricing.ts`.

### 1.2 Settlement modes (`Market.settle_mode`, fixed at `create_market`)

| Mode | On-chain rule | Who posts | Where allowed |
|---|---|---|---|
| `HermesUnique` | a `PriceUpdateV2` for the pinned feed, owner = receiver `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`, `VerificationLevel::Full`, `prev_publish_time < T <= publish_time`, `exponent == Market.expo`; `conf x 10_000 <= price x settle_max_conf_bp` else the expiry is **Voided** in the same instruction (no other print can qualify) | anyone with Hermes access (`/v2/updates/price/{T}` is 403 on this box today) | mainnet; testable on fixtures from M2 `[M0 2]` |
| `PushEarliest` | `record_settle_print` reads the pinned shard-0 push PDA `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` (Full, feed, owner = receiver); requires `clock <= T + settle_window_s` (`RecordClosed` after that); accepts `(price, conf, publish_time)` iff `T <= publish_time <= T + settle_window_s` and (no record yet or `publish_time < record_publish_time`); writes `record_price, record_conf, record_publish_time`. `settle_expiry` requires a record and `clock >= T + settle_window_s`; the conf rule is applied to the recorded print, else Voided | the Worker cron each minute 08:00 to 08:10 UTC (at :33), or any visitor inside the window | devnet only; the `test-money` build; `create_market` on a `--no-default-features` build rejects it at compile time and at runtime `[M0 2]` |

- The push account cannot carry the unique-print rule: its `prev_publish_time` is always `publish_time - 1` and the sponsored pusher lands on second T about once in 320 days `[M0 2]`. `PushEarliest` is pick-able by anyone who can post a newer Pythnet update (needs Hermes), acceptable for test money, never for mainnet `[M0 2]`.
- `settle_window_s` 900: the devnet pusher's max gap is 337 s, the window covers it twice `[push 2]`. Parameter, Market, fixed at create.
- Record and void are disjoint in time: a record needs `clock <= T + settle_window_s`, the no-record void needs `clock > T + settle_window_s`. After the window nobody can look at the print the push account still holds and choose between recording it and voiding; the only outcome left is the void `[checker 7]`.
- The settle print decides every strike: `i_star = #{ j : K_j <= S_T }` (0..64). `Above` at `j` wins iff `i_star >= j + 1`; `Below` at `j` wins iff `i_star <= j`.
- Late settles are valid for `Expiry.settle_grace_s` (snapshot of Config at `create_expiry`, default 604,800, 7 d): the print is historical and unique, delay postpones and never changes the result `[memo 1.4]`. A later `set_params` never moves the void date of an expiry that exists.
- Void rule: `void_expiry` by anyone when the expiry is still `Open` and (`clock > ts + Expiry.settle_grace_s`), or for `PushEarliest` when (`clock > ts + settle_window_s` and no print recorded) `[I]` (the window is closed, nothing can arrive). Voided positions refund the stake at claim. The 2% carve is not taken on a void.
- Never accepted: a caller-supplied price, Partial verification, an unpinned feed, a mainnet Market in `PushEarliest` `[memo 1.4]`.
- Operator free-void option stays: on mainnet the house holds the only Hermes key, so a lapsed plan means no settlement until the void after 7 days. Stated on the How page `[M0 2]`.

### 1.3 Spot at open (`Market.spot_source`, fixed at `create_market`)
- `PushAccount { max_age_s, max_conf_bp }`: the pinned shard-0 PDA, owner = receiver, Full, feed id, `clock - publish_time <= max_age_s` (devnet 400, mainnet 90 `[M0 1]`), `conf x 10_000 <= price x max_conf_bp` (parameter, default 50 bp: devnet conf runs 9 to 10 bp `[push 2]`). Read through the SDK's `get_price_no_older_than` `[anchor pitfall 8]`. The age is not priced per open; the keeper folds the age cap into `w` (section 3.2).
- `Lazer { feed_id, window_s }`: an ed25519 instruction at index 0 and `verify_message` CPI to `pytd2yyk641x7ak7mkaasSJVXh6YYZnC7wTmtgAyxPt`; `timestamp_us / 1e6` within `[clock - window_s, clock + 2]`, any channel `[memo 1.3]`. Coded in M2, tested in litesvm with the dumped Lazer program and a test trusted signer `[M0 6 M2]`; 1 lamport fee, 516 B lean tx, about 15k CU `[M0 1]`. Not exercisable on devnet until a key has a crypto-spot grant.

## 2. Pool ledger and solvency

### 2.1 Ledger (`Pool`, micro-USDC unless noted)

| Field | Meaning |
|---|---|
| `e` | pool equity the house owns, including reserves |
| `r` | sum of `exposure_e` over status-Open expiries |
| `free` | `e - r` (derived, never negative) |
| `e_ref` | `min(e, l_star)` at the last settlement or `withdraw_lp` (and at `initialize`); every cap scales on it so caps do not move inside a day `[memo 1.2]`; the `l_star` bound keeps admitted reserve inside what the sweep of section 2.3 leaves in the pool `[checker 3]` |
| `premiums_open` | sum of `Expiry.premiums` over status-Open expiries (stakes held, not yet the house's) |
| `unclaimed` | sum of `Expiry.owed` over Settled or Voided expiries not yet closed: net payouts and refunds not yet claimed |
| `staker_pool` | USDC owed to stakers: distributed but unclaimed plus `staker_carry` |
| `staker_carry` | staker half accrued while `staked_total == 0` (or when the accumulator could not take it), distributed at the next settlement with stakers |
| `dev_accrued` | dev half not yet swept to `Config.dev_wallet` |
| `h` (u128) | cumulative mint basis, one-way (section 4.3) |
| `total_minted` (u128) | token base units minted at claim, ever |
| `staked_total` (u128) | token base units burned into Stake records |
| `acc_reward_per_token` (u128, Q64) | USDC micro per staked base unit, times 2^64 |
| `n_open_expiries` (u16) | expiries created and not yet closed (any status) |
| `n_live_expiries` (u16) | expiries with status Open; decremented at settle and void; proves a `withdraw_lp` account list complete `[checker minor 10]` |

Per expiry (`Expiry`): `liab[0..=64]` u64 (total gross payout owed if `S_T` lands in interval i), `win_basis[0..=64]` u64 (mint basis of the positions that win in i), `win_stake[0..=64]` u64 (stakes of the positions that win in i), `bucket_above[64]`, `bucket_below[64]` u64 (gross payout per side and strike), `premiums`, `exposure`, `total_basis`, `owed` (net payouts or refunds still claimable after settlement or void), and the snapshots `f_win_ppm, c_loss_ppm, settle_grace_s` copied from Config at `create_expiry` and used for everything on that expiry afterwards `[checker 6]`.

Interval i holds `S_T` in `[K_{i-1}, K_i)` with `K_{-1} = 0`, `K_64 = infinity`. `Above` at `j` adds `Y` to `liab[j+1..=64]`, `b` to `win_basis[j+1..=64]`, `stake` to `win_stake[j+1..=64]`, `Y` to `bucket_above[j]`. `Below` at `j` adds to `[0..=j]` and `bucket_below[j]`. Then, with the carve the house will owe the fee split if the losers are the other side `[checker 2]`:
```
carve_i  = ceil(c_loss_ppm x (premiums - win_stake[i]) / 1e6)     // c_loss_ppm = Expiry snapshot; u128 intermediate
exposure = max(0, max_i (liab[i] + carve_i) - premiums)
```
65 checked u64 adds per array, 65 mul-divs, one max scan; about 3k CU `[anchor]` `[I]` for the mul-divs.

### 2.2 Admission (every check after the adds)

Checks run on `Y0 = floor(stake x 1e6 / p_adv)`, the pre-premium payout (section 3.3); the arrays are then updated with the real `Y <= Y0`, so the checked exposure is never below the booked one `[checker minor 14]`. `bucket_side[j]` is the value before this ticket's add. With `mu_ppm = 0` (default) `Y == Y0`.

```
cap1 = gamma_ppm x e_ref / 1e6          // C1 per ticket
cap2 = kappa_ppm x e_ref / 1e6          // C2 per (side, strike)
cap3 = alpha_ppm x e_ref / 1e6          // C3 per expiry
cap4 = beta_ppm  x e_ref / 1e6          // C4 all expiries
risk_reducing = exposure_after <= exposure_before
require Y0 <= cap1                                          // TicketCap
require bucket_side[j] + Y0 <= cap2                         // BucketFull
require risk_reducing || exposure_after <= cap3             // ExpiryCapReached
require risk_reducing || r - exposure_before + exposure_after <= cap4   // PoolCap
```
Defaults: gamma 10,000 ppm (1%), kappa 20,000 (2%), alpha 40,000 (4%), beta 100,000 (10%) `[memo 1.2]` `[mech 3.2]`. At the 100,000 USDC devnet seed (`e_ref = e` while `e <= l_star`): C1 1,000 USDC per payout, C2 2,000 per bucket, C3 4,000 per expiry, C4 10,000 over all expiries `[C 2]`; max stake at a 30% price is 300 USDC, at 50% 500, at 85% 850, and at the section 3.3 example's `q` 0.2786 it is 278.62 `[C 4]`. Why 4% and not lane-math's 25%: under 90/10 flow the 20% cap halves a small seed within a year in 35% of paths `[mech 3.6]`. The caps alone bound the worst case of one settle to `alpha x e_ref` of `e` and of all open expiries to `beta x e_ref`; that is the whole solvency argument, and it does not use the utilisation premium (the mech lane's 0% and 5.5% figures were measured with the premium on and are not claimed here) `[checker 11]`. Kelly reasoning: a 2 to 4% edge supports a 2 to 4% worst case per settle; all BTC expiries share one path so beta is about 2.5 alpha `[mech 3.2]`.

Utilisation premium, compiled, **default off** (`mu_ppm = 0`): `u_ppm = min(1e6, exposure_after x 1e6 / cap3)`; `prem_ppm = mu_ppm x u_ppm x u_ppm / 1e12` (u128) on risk-increasing tickets, 0 on risk-reducing ones `[memo 1.2]`. It is a price term outside the copied schedule's risk terms (`w`: band and lag), so it ships off; enabling it is adjustment (e), question 2 in section 10. If enabled, the (i) sheet and How item 2 gain the clause "and how full this date is on this side". Risk-reducing tickets bypass C3 and C4 but never C1 or C2.

### 2.3 Settlement accounting (section 4.2 for the fee lines)
```
W  = liab[i_star]                 gross payout owed
WS = win_stake[i_star]            winners' stakes (part of W)
LS = premiums - WS                losers' stakes
fee_win = W > WS ? floor(f_win_ppm x (W - WS) / 1e6) : 0     // Expiry snapshot
carve   = floor(c_loss_ppm x LS / 1e6)                        // Expiry snapshot
e      += premiums - W - carve
owed    = W - fee_win;  unclaimed += owed                     // net payouts claimable
premiums_open -= premiums;  r -= exposure;  n_live_expiries -= 1
fees = fee_win + carve;  staker_half = fees / 2;  dev_accrued += fees - staker_half
floor_e = max(l_star, r)
if e > floor_e { z = e - floor_e; e = floor_e; staker_half += z }     // pool above the cap, all to stakers
e_ref = min(e, l_star)
distribute(staker_half)           // section 4.6, never reverts
B_e = total_basis - win_basis[i_star];  mint curve step (section 4.3)
```
Solvency: before the settle `r_before <= e_before` (I2) and, by the section 2.1 definition, `exposure >= liab[i_star] + carve_i_star - premiums >= W + carve - premiums` (the booked carve is a floor of what the ceil reserved). So `e_after = e_before + premiums - W - carve >= e_before - exposure >= r_before - exposure = r_after`. The sweep removes only `e - max(l_star, r_after)` when positive, so `e >= r` survives it `[checker 2, 3]`. Void: `owed = premiums`, `unclaimed += premiums`, `premiums_open -= premiums`, `r -= exposure`, `n_live_expiries -= 1`, no fee, no mint, `e` and `e_ref` unchanged.

### 2.4 Invariants (property tests, section 5.3)
- `vault.amount >= e + premiums_open + unclaimed + staker_pool + dev_accrued` at every instruction boundary.
- `r == sum exposure_e over status-Open expiries` and `r <= e`.
- For every status-Open expiry and every i: `liab[i] + ceil(c_loss_ppm x (premiums - win_stake[i]) / 1e6) <= premiums + exposure`, `win_stake[i] <= premiums`, `win_basis[i] <= total_basis`.
- For every Settled or Voided expiry not closed: `owed >= sum of the net payouts (or refunds) of its unclaimed positions`; `Pool.unclaimed == sum Expiry.owed` over those expiries.
- No drawdown brake; the only automatic contraction is `e_ref` falling with `e` `[memo 1.2]`.
- Admin money paths: `deposit_lp` (anyone, `e += amount`; the part above `l_star` goes to stakers at the next settlement through the sweep, and the How page says so); `withdraw_lp` (admin, to `Config.treasury` only; the caller passes every status-Open `Expiry` as remaining accounts, the program requires `len == n_live_expiries`, each a distinct Open Expiry PDA of this market; with `e_ref_after = min(e_after, l_star)` it requires `r <= beta x e_ref_after / 1e6`, `exposure_e <= alpha x e_ref_after / 1e6` for each, and `r <= e_after`; sets `e_ref = e_ref_after`). The upgrade authority can do anything; on mainnet it is a multisig behind a timelock and the How page says so. Never the words "admin cannot move funds" `[memo 1.2]`.

## 3. Pricing

### 3.1 Who supplies what
- Spot `S`: section 1.3.
- Curve: the Worker fits Deribit's smile for the same expiry (section 6.4) and posts, per expiry, `s_ref` (the spot the curve was computed at, Pyth units), `mid[64]` u32 ppm (`P(S_T >= K_j)`, the smile-correct digital `N(d2) - F phi(d1) sqrt(T) dsigma/dK` `[smile 1]`), `w[64]` u32 ppm (band plus lag, below), `curve_ts = clock`.
- The chain prices at open from `(mid, w, s_ref)`, `S`, side, `j`, stake, and the pool state. It never computes a smile.

### 3.2 Keeper-side `w[j]` (TS, fitted curve)
```
band_j = (max_{s in {0.95, 1, 1.05} x sigma_j} p_up(K_j; s) - min_{...}) / 2        // dsigma/dK scaled with sigma, u = 5%
lag_j  = phi(d2_j) x delta / (sigma_j x sqrt(T))
delta  = PushAccount: conf_frac + sigma_atm x sqrt(max_age_s / 31_536_000)           // conf_frac = conf / price at fit time, floor 5 bp
         Lazer:       5 bp
w_j    = round((band_j + lag_j) x 1e6), clamped to [0, w_max_ppm]
```
Sources: band and lag `[memo 1.3]` `[math 4.3]`; the push-age fold `[M0 1, 6 M1]`. Magnitudes at ATM, sigma 40%: Lazer 5 bp gives 1.9 pt at 6 h, 0.95 at 1 d, 0.39 at 6 d; devnet push (400 s cap, conf 9.5 bp, delta 23.7 bp) gives 9.1 pt at 6 h, 4.5 at 1 d, 1.9 at 6 d; mainnet push (90 s, delta 16.3 bp) 6.2 / 3.1 / 1.3 `[C 3]`. `w_max_ppm` parameter, default 150,000 (covers the devnet 6 h cutoff; retune at the mainnet gate). The band is sized by arithmetic, not calibration `[smile inferred]`; the forward log (section 6.6) is the calibration data. The lag term covers the age of the spot price used at open, not the settlement print `[checker minor 6]`.

### 3.3 On chain at open (integers)
```
tau    = ts - clock                                   // s, > cutoff_s
x      = K_j x s_ref / S                              // u128, sticky moneyness, Pyth units
t      = (x - base) x 65_536 / step                   // Q16 ladder index; require 0 <= t <= 63 << 16 (OutsideLadder)
j0 = t >> 16; f = t & 0xFFFF
lerp(a) = j0 == 63 ? a[63] : a[j0] + ((a[j0+1] as i64 - a[j0] as i64) x f) / 65_536
p_mid  = lerp(mid);  w = lerp(w)                      // ppm
require 80_000 <= p_side <= 920_000  where p_side = side == Above ? p_mid : 1_000_000 - p_mid     // OutsideBand
envelope: lo, hi = min, max of N(d2; S, K_j, sigma, tau) in ppm over sigma in {1_500 bp, 15_000 bp} plus sigma_star when K_j > S (below)
require lo.saturating_sub(50_000) <= p_mid <= min(1e6, hi + 50_000)                               // EnvelopeFail
p_adv  = p_side + w
Y0     = stake x 1e6 / p_adv                          // floor; the caps of 2.2 run on Y0
prem_ppm per section 2.2 (0 by default, 0 if risk-reducing)
q      = ceil(p_adv x (1e6 + prem_ppm) / 1e6)         // ppm, require q <= 1e6; equals p_adv while mu_ppm = 0
Y      = stake x 1e6 / q                              // floor, micro-USDC, the gross payout reserved
fee_win_i = ceil(f_win_ppm x (Y - stake) / 1e6)       // f_win_ppm = Expiry snapshot; 0 if Y <= stake
net    = Y - fee_win_i                                // what the owner receives if right
require net >= min_payout (user arg)                  // PayoutBelowMin, compared on the net amount [checker 5]
require stake >= min_stake                            // StakeTooSmall
band_edge = stake - p_side x Y / 1e6                  // expected house take from the risk terms
carve_if_lost = c_loss_ppm x stake / 1e6              // floor, Expiry snapshot
b      = carve_if_lost + band_edge                    // mint basis if lost (section 4.3)
```
- No margin beyond the risk terms: `m = 0`. Papertrade fills at the BBO mid and charges at close `[PT 1.9, 1.2]`; our copy charges 2% of profit at claim (section 4.1), so the memo's `m = 2%` at open is removed `[R 6]`.
- Envelope: `N(d2)` by the Q32 code of `[math 7]` (`p_above_q32`, 1,025-entry table, max abs error 7.4e-6, 3.0e-6 on the spike vectors `[anchor]`), evaluated at sigma 15% and 150%; when `K_j > S` also at `sigma_star = sqrt(2 x ln(K_j / S) / tau_years)` if inside [15%, 150%] (the peak of `N(d2)` in sigma). Widened by 50,000 ppm each way. At K = 0.9 S and 6 d the widened envelope is [62%, 100%], so a stolen curve key pricing a 90% outcome at 8.5% is rejected; at the money it is [41%, 55%] `[C 8]` `[memo 1.3]`. About 4,000 CU per evaluation `[anchor]`. `pricing.ts` runs the same envelope and ladder check, so the app never offers a strike the chain refuses `[checker minor 18]`.
- Example quotes, flat vol for illustration `[C 4]`: S 81,470, 6.1 d, sigma 37%, band u 5%, devnet delta = conf 9.5 bp plus 0.37 x sqrt(400 s / year) = 22.7 bp, `mu` 0, $10. Above 84,000: `p_side` 25.36%, `w` 2.50 pt, `q` 278,623 ppm, gross `Y` $35.890791, win fee $0.517816, net $35.372975 (3.54x), `min_payout` at 1% tolerance $35.02; if lost: carve $0.20, band edge $0.898921, basis $1.098921, 1,098.921 LEAN; max stake $278.62. Above 81,500: 48.74%, 1.92 pt, nets $19.54 (1.95x). Below 78,000: 18.78%, 2.54 pt, nets $46.18 (4.62x).
- The same path on the real 23OCT26 smile `[C 5]` (6.096 d, F 81,588.06, sigma ATM 30.18%, devnet delta = conf 8.78 bp from the M0 read plus sigma_atm x sqrt(400 s / year) = 19.5 bp): Above 84,000: `p_side` 20.50%, band 0.99 pt, lag 1.50 pt, `q` 229,945 ppm, $10 nets $42.818886 (4.28x), 1,283.477 LEAN if lost, max stake $229.94. Above 82,000: 46.53%, `q` 488,760, nets $20.25 (2.03x). Real quotes use the smile; the memo's flat-vol "Above 87,000" is 4.2% on the real smile and unlisted `[smile 3]`.

### 3.4 `post_curve` bounds (checked on chain)
- `mid[j] >= mid[j+1]` for all j; `mid[j] + w[j] <= 1e6`; `w[j] <= w_max_ppm`.
- `|s_ref - S_push| <= S_push x 5_000 / 1e6` (0.5%), `S_push` from the spot source in the same tx, age inside `max_age_s` `[memo 1.3]` `[M0 6 M2]`.
- Rate limit: `elapsed = clock - curve_ts`; `allowed = rate_limit_ppm x min(elapsed, 600) / 30`; every `|mid_new[j] - mid_old[j]| <= allowed` and `|w_new[j] - w_old[j]| <= allowed`. `rate_limit_ppm` 30,000 per 30 s; a 10-minute-stale curve may be reset `[memo 1.3]`. The first post on a fresh expiry is unbounded.
- `curve_ts = clock`. Opens require `clock - curve_ts <= curve_max_age_s`, default 90 (raised from the memo's 60 because the cron fires at :33 past the minute `[M0 4]`).
- `set_odds_paused(expiry, bool)` by the vol authority stops opens only; settles and claims never pause `[memo 1.3]`.

### 3.5 Refuse-to-post rules (Worker, from the smile lane `[smile SPEC G6]`)
No post when: fewer than 6 two-sided quotes on the expiry; weighted rmse above 1.5 vol points; any strike in the 8 to 92% band outside Deribit's quoted strike range; the fit fell back from SVI (quadratic or flat); the Deribit snapshot is older than 60 s; the push spot is older than `max_age_s`. The curve then goes stale, opens stop, and the UI shows "Odds paused". Today's 2.3 h expiry is refused (2 two-sided of 30, 4.6 vp); the five expiries of 1 day or more pass (0.08 to 1.15 vp) `[smile 1]`.

## 4. Fees and token

### 4.1 Papertrade's schedule, as copied `[PT 1.2, 1.8]` `[R 6]`

| Papertrade | Here | Note |
|---|---|---|
| Fills at the BBO mid, no spread | `q = p_side + w`, no margin beyond the risk terms | adjustment (a): `w` carries the vol band and the lag; shown inside "chance". The utilisation premium is compiled with `mu` 0 and is not part of the price unless Rizki enables it (section 10, question 2) |
| 2% win fee on the gain, user keeps 98% | per position `fee_win_i = ceil(f_win_ppm x (Y_i - stake_i) / 1e6)` taken at claim; the expiry's aggregate `fee_win = floor(f_win_ppm x (W - WS) / 1e6)` booked at settlement | `f_win_ppm` 20,000, snapshotted into the Expiry at create; ceil per position so the winners together never claim more than the aggregate `[checker 1]` |
| 2% loss carve from the LP's gain | `carve = floor(c_loss_ppm x LS / 1e6)` at settlement, out of the house's gain, not added to the loss; reserved at open as `ceil` per interval (section 2.1) | `c_loss_ppm` 20,000, snapshotted at create |
| Deadband 0.2 bp, impact haircut | none | both tied to a live exit mid; a fixed-payout binary has none `[M0 6]` |
| Fees half to stakers, half to dev | `staker_half = fees / 2`, `dev_accrued += fees - staker_half` | rounding to dev |
| Carve waived while the queue is live | never waived | no queue |
| Liquidation fee | none | no leverage |
| Builder codes 1% of carve | later `[R 6]` | |
| Token: ERC-20, supply 0 at genesis, minted on realised loss, non-transferable at launch (stake and unstake only) | Token-2022 NonTransferable mint, supply 0 at genesis, minted at claim to losers | section 4.5 |
| Flat 100 per $1 of gross loss until the LP has gained $2M, then `100 x (120M / (120M + H))^2`, one-way HWM on LP gain `[PT 1.3]` | flat then hyperbolic decay against the one-way cumulative mint basis `h`, basis = fees kept, hard cap | section 4.3; adjustments (b), (c), (d). Moving the curve's clock from Papertrade's LP-gain HWM to the cumulative basis `h` is what adjustment (c) requires: a supply cap exists only when the clock is the quantity minted on, and Papertrade's tail has none because its clock (LP gain) is not what it mints on (gross loss) `[PT 1.3]` `[checker minor 15]` |
| Stakers: half of fees plus every dollar of LP above a $5M cap; `accRewardPerShare`; instant stake and unstake, no lockup | the same, cap `l_star`, reward-per-token accumulator | section 4.6 |

### 4.2 Fee lines a position sees
- Win: gross `Y` reserved at open; at claim the owner's USDC ATA receives `net_i = Y_i - fee_win_i`, `fee_win_i = ceil(f_win_ppm x (Y_i - stake_i) / 1e6)` with the Expiry's snapshot; the screen's "I get $X" is `net_i`, and `min_payout` is compared with `net_i` on chain (section 3.3).
- Loss: the stake is the house's; `carve` of the expiry's losing stakes goes to fees; the owner's token ATA receives `mint_i` (4.4).
- Void: stake back, no fee, no mint.
- Settlement computes `fee_win` (floor) and `carve` (floor) once for the whole expiry from `W, WS, LS` and books `owed = W - fee_win`. Each claim pays `net_i` and decrements `owed` and `unclaimed`. Because `sum ceil(f x gain_i) >= floor(f x sum gain_i)`, `sum net_i <= owed` always (20,000 random expiries: 0 shortfalls; with per-position floors the sum fell short in 19,469 of 20,000, by up to 20 micro-USDC, the revision 1 defect `[C 9]`). The residual `owed` after the last claim (at most one micro-USDC per winner) moves to `e` at `close_expiry`, which also subtracts it from `Pool.unclaimed` `[checker 1]`.

### 4.3 Mint basis and supply curve (adjustments b, c, d)
- Basis of a losing position: `b_i = carve_if_lost_i + band_edge_i` (section 3.3), the fees the house kept on that position, not the gross loss `[R 6b]`. Stored at open, so the confirm sheet states the mint if lost. Exact property: a lone loser pays `1 / rate_e` of house fees per token on that position, and nothing else; a same-strike Above plus Below pair pays `fee_win_i` on the winning leg for no tokens and mints only `rate_e x b` on the losing leg, so a wash pair's cost per token is strictly above a lone loser's. Under Papertrade's gross-loss rule wash pairs bought PAPER 2.5 to 3x cheaper than gamblers `[PT 1.13]` `[mech 3.5]`.
- What this basis is not: strategy-neutral under the model. With true `P = p_side`, the expected cost of 1,000 LEAN on the section 3.3 example curve is $1.08 for the 8 to 10% wings (Above 86,500, Below 76,500), $1.26 for Above 84,000, $1.60 at the money and $4.73 for Below 86,000 (`p_side` 0.876): a 4.4x spread, and the cheapest farm is many wing tickets `[C 11]` `[checker 12]`. The alternative `(carve + band_edge) x 1e6 / (1e6 - p_side_ppm)`, computable on chain from the stored `p_side_ppm`, narrows it to $0.59 to $0.97 (1.6x); the memo's `band_edge / (1 - p_side)` gives $1.09 to $1.25 `[C 11]`. Which basis ships is question 1 in section 10; the default is Rizki's stated rule.
- Winners mint nothing. Mint happens at claim, at the expiry's `rate_e` fixed at settlement, so order inside an expiry cannot be gamed `[memo 1.5]`.
- Curve, integers (basis in micro-USDC, tokens in base units at 6 dp):
```
Supply(H) = H <= h_flat ? r0 x H
                        : r0 x h_flat + r0 x s_p x (H - h_flat) / (s_p + H - h_flat)      // u128
minted_e  = Supply(h + B_e) - Supply(h);   h += B_e
rate_e    = B_e > 0 ? (minted_e << 32) / B_e : 0                                            // u64 Q32, <= r0 << 32
mint_i    = (rate_e x b_i) >> 32                                                             // u128 intermediate
cap       = r0 x (h_flat + s_p)
```
- Defaults scaled to the 100,000 USDC seed (adjustment d) `[R 6d]`: `r0` 1,000 base units per micro-USDC of basis (1,000 tokens per USDC; Papertrade's 100 per $1 of gross loss on a basis about ten to twenty times larger `[memo 1.5]` `[C 4]`), `h_flat` 2,000 USDC (Papertrade's $2M flat window over its $100M TVL, 2% `[PT 1.3, 1.13]`), `s_p` 120,000 USDC (Papertrade's S $120M over $100M, 120% `[PT 1.3]`). Hard cap 122,000,000 tokens (adjustment c) `[C 6]`. All three immutable after the first mint. At the compiled bounds of section 9 `r0 x s_p x (H - h_flat)` stays under 2^128 for `H` up to 1e9 USDC and `cap` under u64 `[C 6]`.
- Table `[C 6]`: H 2,000 USDC: supply 2.0M, marginal 1,000 per USDC; 10,000: 9.5M, 879; 50,000: 36.3M, 510; 100,000: 55.9M, 303; 250,000: 82.9M, 106; 1,000,000: 109.1M, 11.5. Example at launch: the $10 Above 84,000 above, lost, mints 1,098.9 LEAN `[C 4]`.
- Invariants: `h` never decreases; `total_minted <= cap`; per expiry `sum mint_i <= minted_e` and `sum mint_i >= minted_e - n_losers - ceil(B_e / 2^32)` (the per-position floors lose under one base unit each and the `rate_e` floor under `B_e / 2^32`; 20,000 random expiries: max shortfall 25 base units, bound never violated `[C 12]` `[checker minor 13]`).

### 4.4 Claim paths
- `Won`: `transfer_checked` of `net_i = Y_i - fee_win_i` from the vault to `ATA(owner, usdc_mint)` (derived on chain, `init_if_needed`, rent by the claimer); `unclaimed -= net_i`; `Expiry.owed -= net_i`.
- `Lost`: `mint_to` of `mint_i` to `ATA(owner, token_mint)` (Token-2022, `init_if_needed`, rent by the claimer, 0.00157 SOL, not refunded `[C 1]`); `total_minted += mint_i`.
- `Voided`: `transfer_checked` of `stake` to the owner's USDC ATA; `unclaimed -= stake`; `Expiry.owed -= stake`.
- Then `emit!(Claimed { owner, position, expiry, seq, outcome: u8, amount: u64 (net USDC or refund), mint: u128, stake, payout })`, the `Position` closes, rent to `rent_payer`; `Expiry.n_open -= 1`. The event is the only durable record of an ended position: the Worker indexes it (section 6.1) because the account is gone `[checker 9]`.

### 4.5 Token-2022 mint config
- Created in `initialize`: `CreateAccount` (owner Token-2022 `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`), `InitializeNonTransferableMint` before `InitializeMint` (the order is mandatory), decimals 6, mint authority = `Pool` PDA, freeze authority none `[lane-stack 5]`. Token accounts of such a mint get `NonTransferableAccount` and `ImmutableOwner` automatically; `Transfer` fails with `NonTransferable`, `mint_to` and owner `burn` are allowed `[lane-stack 5]`.
- Name `lean paper`, symbol `LEAN`, no metadata extension in v1 (parameter: symbol, open).
- "Transferability a later admin switch" `[R 6]`: the NonTransferable extension cannot be removed from a mint `[I, Token-2022 extensions are fixed at initialisation]`; the switch is a `migrate_token` instruction (later) that burns LEAN v1 and mints a transferable v2 one for one. v1 ships nothing for it; the How page says "non-transferable for now".

### 4.6 Staking and dividends
- `Stake` PDA per owner: `owner`, `amount` u128, `debt` u128, `pending` u64, `rent_payer` Pubkey (the fee payer of the `stake` that created it), `bump`.
- `stake(amount)`: owner signs; `Stake` `init_if_needed` (payer = the tx fee payer, recorded as `rent_payer`); `burn` `amount` from `ATA(owner, token_mint)` (owner authority); `sync`; `amount += x`; `staked_total += x`; `sync` again. Burn because NonTransferable blocks a vault transfer `[lane-stack 5]`.
- `unstake(amount)`: `sync`; `amount -= x`; `staked_total -= x`; `sync`; `mint_to` `x` back to the owner's token ATA (Pool PDA authority). Instant, no cooldown, no lockup `[PT 1.8]`.
- `sync`: `owed = mul_shr64(amount, acc_reward_per_token)`; `pending += owed - debt`; `debt = owed`. `mul_shr64(a, b) = (a x b) >> 64` computed in `U256` (four u64 limb products), result required to fit u128 (`Overflow` otherwise, unreachable: see the bound below). In plain u128 the product overflows in reachable states: one staker holding 1 base unit while `staked_total == 1`, plus one 50 USDC staker half, makes `acc` 9.2e26, and a cap-sized stake (1.22e14 base units) then fails at `amount x acc` = 1.1e41 > 2^128; in U256 it is 1.1e41 and the result 6.1e21 fits `[C 10]` `[checker 4]`.
- `distribute(amount)` at settlement: `if staked_total > 0 { inc = shl64_div(amount + staker_carry, staked_total) /* U256: ((a << 64) / d) */; if acc_reward_per_token.checked_add(inc) is Some { acc += inc; staker_carry = 0 } else { staker_carry += amount } } else { staker_carry += amount }`; `staker_pool += amount` in every branch. It never reverts, so a settle cannot be blocked by staker math. `acc` overflows only after 2^64 micro-USDC (1.8e13 USDC) of dividends per staked base unit `[C 10]`.
- `claim_rewards`: owner signs; `sync` first; `transfer_checked` `pending` from the vault to the owner's USDC ATA; `staker_pool -= pending`; `pending = 0` `[checker minor 9]`.
- `close_stake`: `amount == 0 && pending == 0`; rent to `Stake.rent_payer` (the house when it paid, so a stake, unstake, close loop cannot drain house SOL to the owner) `[checker minor 9]`. `User` has no close: its 0.00094 SOL is a permanent house cost per wallet whose first `open_position` or `faucet` the house paid (bounded by the faucet's Turnstile and the send budgets of 6.3) `[C 1]`.
- Pool above the cap: `l_star` default 105,000 USDC (parameter): Papertrade pays stakers every dollar of LP gain above $5M on a $100M TVL `[PT 1.8]`, and the same ratio rule that scaled `h_flat` (2%) and `s_p` (120%) gives 5% of the seed above the seed `[C 2]` `[R 6d]`. Revision 1 had 250,000 (2.5x the seed, no rule); because `l_star` is raise only, the lower default is the one that can be corrected later, so it ships (question 3 in section 10). Everything above `max(l_star, r)` goes to stakers at settlement (section 2.3) `[PT 1.8]` `[R 6]`; a `deposit_lp` above `l_star` therefore reaches stakers at the next settle. Admin may raise `l_star`, never lower it.
- Dividend sniping (stake just before a large settlement) is open in v1 as in Papertrade `[PT 1.11 item 9]`; a one-settlement warm-up is the later fix.
- Invariants: `token_mint.supply + staked_total == total_minted`; `staker_pool >= sum Stake.pending + staker_carry`; `acc_reward_per_token` never decreases.

### 4.7 Dev wallet
`Config.dev_wallet` is a pinned USDC ATA. `sweep_dev` (anyone) transfers `dev_accrued` from the vault to it and zeroes `dev_accrued`. Admin may change `dev_wallet` through `set_keys`. On devnet it is a key under `~/.config/leanpaper/`.

## 5. Program

Anchor 1.2.0 CLI, `anchor-lang =1.2.1`, one program `leanpaper`, crumbs workspace layout. Cargo features: `default = ["test-money"]`; `test-money` compiles `faucet`, the mock USDC mint and the seed mint in `initialize`, and the `PushEarliest` variant; a mainnet build is `anchor build --arch v0 -- --no-default-features` and has none of the three.

### 5.1 Accounts (rent = (bytes + 128) x 5,080 lamports `[M0 5]`; sizes `[C 1]` from the field lists, include the 8-byte discriminator; zero_copy structs get a `const _: () = assert!(size_of::<T>() == N)` test)

| Account | Seeds | Fields | Bytes | Rent SOL | Written by |
|---|---|---|---|---|---|
| `Config` | `["config"]` | `admin, pending_admin, guardian, vol_authority, dev_wallet, usdc_mint, vault, token_mint, treasury` (9 x Pubkey); `alpha_ppm, beta_ppm, gamma_ppm, kappa_ppm, mu_ppm, p_min_ppm, p_max_ppm, w_max_ppm, f_win_ppm, c_loss_ppm, cutoff_s, curve_max_age_s, rate_limit_ppm, settle_grace_s, faucet_cooldown_s` (15 x u32); `l_star, min_stake, r0, s_p, h_flat, faucet_amount` (6 x u64); `paused_open: bool, bump` | 406 | 0.00271 | admin; guardian (pause only); program (pending_admin) |
| `Pool` | `["pool"]` | section 2.1 fields: 8 x u64, 4 x u128, `n_open_expiries` u16, `n_live_expiries` u16, `bump` | 141 | 0.00137 | program |
| vault | `["vault"]`, a token account of `usdc_mint` owned by `Pool` | | 165 | 0.00149 | program |
| `Market` | `["market", b"BTC"]` | `symbol [u8;8], core_feed_id [u8;32], push_account Pubkey, lazer_feed_id u32, spot_source enum (tag u8 + max_age_s u32 + max_conf_bp u32 + window_s u32), settle_mode u8, settle_max_conf_bp u32, settle_window_s u32, expo i32, bump` | 111 | 0.00121 | admin at create |
| `Expiry` (zero_copy, repr(C)) | `["expiry", market, ts.to_le_bytes()]` | `liab [u64;65], win_basis [u64;65], win_stake [u64;65], bucket_above [u64;64], bucket_below [u64;64], mid [u32;64], w [u32;64]`; `ts, base, step, s_ref, curve_ts, premiums, exposure, total_basis, settle_price, settle_publish_time, settle_conf, rate_e, fee_win, carve, record_price, record_publish_time, record_conf, owed` (18 x 8); `n_open, f_win_ppm, c_loss_ppm, settle_grace_s, reserved` (5 x u32, `reserved` zero, explicit tail padding so bytemuck sees none); `status u8 {Open, Settled, Voided}, odds_paused u8, i_star u8, bump u8`; `market Pubkey` | 3,304 (payload 3,296, multiple of 8, every field aligned) | 0.01743, refunded at `close_expiry` to the vol authority | vol authority (curve, pause), program |
| `User` | `["user", owner]` | `owner, next_seq u64, faucet_at i64, bump` | 57 | 0.00094, never refunded | program; created by the first `open_position` or `faucet`, rent by that tx's fee payer |
| `Position` | `["pos", owner, seq.to_le_bytes()]` | `owner, expiry, rent_payer` (3 x Pubkey); `stake, payout` (gross Y); `q_ppm, p_side_ppm, w_ppm` (u32); `basis, spot_open, opened_ts, seq` (u64/i64); `side u8, strike_idx u8, status u8, bump` | 168 | 0.00150, refunded at claim to `rent_payer` | program |
| `Stake` | `["stake", owner]` | `owner, amount u128, debt u128, pending u64, rent_payer Pubkey, bump` | 113 | 0.00122, refunded at `close_stake` to `rent_payer` | program |
| LEAN mint | `["lean"]` (Token-2022) | NonTransferable, 6 dp, authority `Pool` | about 170 | 0.00151 | program |
| mock USDC mint (`test-money`) | `["musdc"]` (legacy SPL Token) | 6 dp, authority `Pool` | 82 | 0.00107 | program |

Not ours but paid by us: a LEAN ATA (Token-2022, NonTransferable plus ImmutableOwner, about 182 B) is 0.00157 SOL, paid by the claimer at a lost claim; a USDC ATA 0.00149 SOL when the owner has none `[C 1]`.

Program binary: the spike was 196,288 B at the default release profile, 0.998 SOL of rent, about 2.0 SOL peak during deploy; `opt-level = "z"` saves 3% of bytes for 11% more CU and is not used `[anchor]` `[M0 5]`. The full program is larger (every instruction of 5.2 against the spike's three); at an estimated 320 KB `[I]` the rent is 1.63 SOL and the deploy peak about 3.3 SOL `[C 1]`, which sizes the deployer line in section 8.

### 5.2 Instructions and checks

| Instruction | Signers | Checks and effects |
|---|---|---|
| `initialize(params, seed_amount)` | upgrade authority (checked against `ProgramData`) | once; creates Config, Pool, vault, LEAN mint; with `test-money` also the mock USDC mint, mints `seed_amount` (100,000 USDC on devnet) into the vault and sets `e = seed_amount`, `e_ref = min(e, l_star)`; without it pins the passed `usdc_mint` and `seed_amount` must be 0 (the seed arrives by `deposit_lp`); params inside compiled bounds (section 9) `[checker minor 12]` |
| `set_params(params)` | admin | compiled bounds; `r0, s_p, h_flat` immutable once `total_minted > 0`; `l_star` raise only; caps, band, cutoff, curve age and faucet values are read live at open or faucet; `f_win_ppm, c_loss_ppm, settle_grace_s` reach only expiries created after the change (snapshotted at `create_expiry`) `[checker 6]` |
| `set_keys(guardian?, vol_authority?, dev_wallet?, treasury?)` | admin | `dev_wallet` and `treasury` must be token accounts of `usdc_mint` |
| `propose_admin(new)` / `accept_admin()` | admin / pending_admin | two-step |
| `create_market(spot_source, settle_mode, feed, push_account, expo, confs)` | admin | once per symbol; `PushEarliest` only with `test-money` (cfg) and `require!(cfg!(feature = "test-money"))` at runtime; `expo == -8` for BTC; `push_account == find_pda([0u16 le, feed], pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT)` `[push 1]` |
| `deposit_lp(amount)` | anyone | `transfer_checked` to vault; `e += amount` (`e_ref` unchanged; the part above `l_star` is swept to stakers at the next settle) |
| `withdraw_lp(amount)` | admin | destination = `Config.treasury`; remaining accounts = every status-Open Expiry, `len == n_live_expiries`, distinct, each `status == Open`; section 2.4 conditions on `e_ref_after = min(e_after, l_star)`; `e_ref = e_ref_after` |
| `pause_open()` / `unpause_open()` | guardian or admin / admin | `paused_open`; blocks `open_position` only |
| `create_expiry(ts, base, step)` | vol authority | `ts % 86400 == 28800`, `clock < ts <= clock + 8 x 86400`, `step` in the set, `|base + 32 x step - S| <= S x 2%` with `S` from the spot source in the same tx; zero_copy init, rent by the vol authority; copies `f_win_ppm, c_loss_ppm, settle_grace_s` from Config; `n_open_expiries += 1`, `n_live_expiries += 1` |
| `post_curve(mid[64], w[64], s_ref)` | vol authority | status Open, `clock < ts`; section 3.4 bounds |
| `set_odds_paused(flag)` | vol authority | opens only |
| `open_position(side, strike_idx, stake, min_payout)` | owner (any fee payer, `rent_payer: Signer`) | `!paused_open`, `!odds_paused`, status Open, `clock <= ts - cutoff_s`, `clock - curve_ts <= curve_max_age_s`, spot checks (1.3), section 3.3 pricing (fee and carve from the Expiry snapshot, `net >= min_payout`) and section 2.2 caps on `Y0`; `transfer_checked(stake)` from `ATA(owner, usdc_mint)` to vault with owner authority; `User` `init_if_needed` (payer `rent_payer`); `Position` init at `seq = User.next_seq`, `rent_payer` recorded; `User.next_seq += 1`, `Expiry.n_open += 1`, `premiums += stake`, `premiums_open += stake`, `total_basis += b`, `r += exposure_after - exposure_before` |
| `record_settle_print()` | anyone | `PushEarliest` only; status Open; `clock <= ts + settle_window_s` (`RecordClosed`); section 1.2 window and lower-wins rules; writes `record_price, record_conf, record_publish_time`; reads the pinned push account |
| `settle_expiry()` | anyone | status Open, `clock >= ts`; per mode (1.2; `PushEarliest` also `clock >= ts + settle_window_s` and a record); writes `settle_price, settle_publish_time, settle_conf, i_star, fee_win, carve, rate_e, owed` once; section 2.3 and 4.3 accounting with the Expiry snapshots; `status = Settled` (or `Voided` on a conf fail, with the void accounting) |
| `void_expiry()` | anyone | status Open and the void rule (1.2) with `Expiry.settle_grace_s`; `owed = premiums`, `unclaimed += premiums`, `premiums_open -= premiums`, `r -= exposure`, `n_live_expiries -= 1`, `status = Voided` |
| `claim()` | anyone | expiry final; section 4.4 by status; destination ATAs derived from `Position.owner`, never passed as free arguments; `owed -= amount`, `unclaimed -= amount` on Won and Voided; emits `Claimed`; closes the Position to `rent_payer` |
| `close_expiry()` | anyone | status final and `n_open == 0`; `e += owed; unclaimed -= owed; owed = 0`; rent to `Config.vol_authority`; `n_open_expiries -= 1` |
| `stake(amount)` / `unstake(amount)` / `claim_rewards()` / `close_stake()` | owner | section 4.6; `Stake` `init_if_needed` on stake (payer = fee payer, stored as `rent_payer`) |
| `sweep_dev()` | anyone | vault to `Config.dev_wallet`, `dev_accrued = 0` |
| `faucet()` (`test-money`) | owner | `clock - User.faucet_at >= faucet_cooldown_s` (86,400); `mint_to(faucet_amount)` (100 USDC) to `ATA(owner, usdc_mint)`; `User` `init_if_needed` |

Errors (one line each in the UI, section 7.4): `Paused, OddsPaused, EntryClosed, CurveStale, SpotStale, SpotConfWide, WrongFeed, NotFullyVerified, OutsideLadder, OutsideBand, EnvelopeFail, PayoutBelowMin, StakeTooSmall, TicketCap, BucketFull, ExpiryCapReached, PoolCap, RateLimit, CurveInvalid, SRefOffSpot, BadSchedule, BadStep, BaseOffSpot, NotSettleable, PrintOutsideWindow, PrintNotEarlier, RecordClosed, AlreadySettled, NotFinal, VoidTooEarly, ExpiryNotEmpty, ExpiryListIncomplete, FaucetCooldown, ModeNotAllowed, Immutable, OutOfBounds, Overflow, Invariant`.

### 5.3 Invariants as property tests (litesvm, expected values from `vectors/*.json` generated by Python, never from the program)
- I1 vault: `vault.amount >= e + premiums_open + unclaimed + staker_pool + dev_accrued` after every instruction.
- I2 reserve: `r == sum exposure_e (status Open)` and `r <= e`.
- I3 per expiry: `liab[i] + ceil(c_loss_ppm x (premiums - win_stake[i]) / 1e6) <= premiums + exposure`, `win_stake[i] <= premiums`, `win_basis[i] <= total_basis` for every i, with the Expiry's `c_loss_ppm`.
- I4 one payout: a Position is claimed once; USDC only to `ATA(owner, usdc_mint)`; LEAN only to `ATA(owner, token_mint)`.
- I5 settle once: settle fields and `status` written once; `Open -> Settled | Voided` only; `record_*` fields change only inside `[T, T + settle_window_s]` and only to a lower `publish_time`.
- I6 open gates: every condition in the `open_position` row refuses when violated and admits when satisfied (one test per gate, boundary values; `min_payout` at `net`, `net - 1` and `net + 1`).
- I7 withdraw: `withdraw_lp` leaves I2 and the caps true at `e_ref = min(e_after, l_star)`; refuses otherwise; refuses a non-treasury destination; refuses an incomplete or duplicated expiry list; after `deposit_lp` far above `l_star`, `withdraw_lp`, opens to the caps and a settle, `r <= e` still holds.
- I8 token: `total_minted <= cap`; `token_mint.supply + staked_total == total_minted`; per expiry `minted_e - n_losers - ceil(B_e / 2^32) <= sum mint_i <= minted_e`; `h` monotone; `rate_e <= r0 << 32`.
- I9 curve: `post_curve` refuses a point moving faster than the rate limit, a non-monotone `mid`, `mid + w > 1e6`, `w > w_max`, `s_ref` off spot; a curve the envelope rejects at open is refused at open.
- I10 fees: at settlement `fee_win + carve == staker_half + dev delta` before the sweep; `acc_reward_per_token` never decreases; `staker_pool >= sum pending + staker_carry`; `claim_rewards` never exceeds `pending`; with `staked_total == 1` (one staker holding 1 base unit) a 50 USDC distribution followed by a cap-sized `stake` (122,000,000 LEAN) succeeds and the new staker's `pending` is 0; a distribution that would overflow `acc` lands in `staker_carry` and the settle completes.
- I11 equity: `e` changes only in `deposit_lp`, `withdraw_lp`, `settle_expiry` and `close_expiry` (the owed residual); never in `claim`.
- I12 random flow: 1,000 ops (opens with random side, strike, stake; settles at random prints; voids; claims; closes; faucets; stakes; unstakes; curve posts within the limit) with I1 to I3, I8 to I10 and I13 checked after every op; the Python model replays the same op list and the final ledger matches to the micro-USDC.
- I13 owed: for every Settled or Voided expiry not closed, `owed >= sum net_i (or stake_i) over its unclaimed positions`; `unclaimed == sum owed`; the last claim of an expiry with 2 to 30 winners never fails; the residual at `close_expiry` equals `sum ceil(f x gain_i) - floor(f x sum gain_i)` and is at most `n_winners`.
- I14 snapshots: `set_params` changing `f_win_ppm`, `c_loss_ppm` or `settle_grace_s` after `create_expiry` changes nothing on that expiry: the same claim pays the same `net_i`, the same settle books the same `carve`, the void date is unchanged.

### 5.4 Adversarial tests (named, red before green)
Wrong feed id at open and at settle; stale spot (age > max); Partial verification at open and at settle; settle update with `prev_publish_time >= T`; with `publish_time < T`; with `exponent != expo`; wide conf at settle voids (both modes, the `PushEarliest` rule on `record_conf`); settle twice; settle after void; void before the grace (and, `PushEarliest`, before the window closes); void with a record present (refused: the record forces a settle); `record_settle_print` before T, after `T + settle_window_s` by the clock (`RecordClosed`, even when the account holds a print inside the window), with a `publish_time` after the window, with a higher `publish_time` than the record; `PushEarliest` market on a `--no-default-features` build; double claim; claim before final; claim with a foreign ATA passed (wrong derivation); claim after the owner closed their ATA (`init_if_needed` recreates it); the last claim of an expiry where per-position floors would have exceeded `owed` (the ceil rule pays everyone); open after cutoff; open with stale curve; open with `odds_paused`; open while paused; `p_side` outside the band at both edges; curve inversion caught by the envelope; `post_curve` rate-limit breach, non-monotone `mid`, `mid + w > 1e6`, `w > w_max`, `s_ref` off by 0.6%; each of C1 to C4 at the boundary; the risk-reducing bypass passes C3 and C4 and still fails C1 and C2; `mu_ppm > 0`: the utilisation premium is monotone in exposure, zero when risk-reducing, and `Y <= Y0`; `min_payout` one micro-USDC above `net` refused, at `net` admitted; `set_params` after open leaves the open position's payout, carve and void date unchanged; `withdraw_lp` breaching C3, C4 or `r <= e`; `withdraw_lp` to a non-treasury account; `withdraw_lp` with one Open expiry missing from the list or one listed twice; `deposit_lp` above `l_star` then `withdraw_lp` then settle (`r <= e` holds, the excess reaches stakers); `initialize` twice; `initialize` by a non-upgrade-authority; `initialize` with `seed_amount > 0` on the mainnet build; `set_params` out of bounds; `r0` change after the first mint; `l_star` lowered; `create_expiry` off schedule (not 08:00, past, 9 days out), step not in the set, base off spot; `faucet` before cooldown; `faucet` absent in the mainnet build (instruction not in the IDL); `stake` more than the ATA holds; `unstake` more than staked; `claim_rewards` at zero; a 1-base-unit staker takes a 50 USDC dividend and a cap-sized stake still succeeds; `close_stake` refunds the fee payer, not the owner; `sweep_dev` to a non-dev account; mint cap: synthetic `h` near the cap mints the remainder and never over; a position whose fee payer is not the owner closes with rent to the fee payer; a user who broadcasts their own tx (owner = fee payer) opens and claims normally; `close_expiry` with a position still open; `close_expiry` moves exactly the residual `owed` to `e`.

### 5.5 Toolchain pins `[M0 3]`

| Item | Pin | Why |
|---|---|---|
| `rust-toolchain.toml` | `1.89.0` | template default, rustup honours it over the box's 1.99.1 |
| anchor-cli (avm) | `1.2.0` | `anchor init --test-template litesvm` ships the crumbs shape |
| `anchor-lang` | `=1.2.1`, features `init-if-needed`, `event-cpi` not needed (`emit!` logs suffice for the Worker) | the tested resolution |
| `anchor-spl` | `=1.2.1` (token, token_2022, associated_token) | `initialize_non_transferable_mint` exists from 1.2.0 `[lane-stack 3]` |
| `pyth-solana-receiver-sdk` | `2.0.0` | never list `pyth-solana-receiver-sdk/idl-build` in the `idl-build` feature (does not exist) |
| `bytemuck` | `1.25.2`, features `derive`, `min_const_generics` | `[u64; 65]` is not `Pod` without it |
| `litesvm` | `0.10.0` | 0.18 sits on Agave 4.3 crates that do not match anchor-lang's solana 3.x types |
| `solana-message / transaction / signer / keypair / account` | `3.1.0 / 3.1.0 / 3.0.1 / 3.1.2 / 3.4.0` | resolved from the template |
| solana-cli / platform-tools | `3.1.10` / `v1.57` | |
| build line | `anchor build --arch v0`; check `readelf -h target/deploy/leanpaper.so` Flags `0x0` | the default v3 ELF is rejected by litesvm 0.10 and SBPFv3 (`BUwGLeF3...`) is inactive on devnet and mainnet |
| test hygiene | `svm.expire_blockhash()` between identical sends | litesvm dedups identical signed txs |
| `solana-define-syscall` | `3.0.0`, dev only | `sol_log_compute_units_()` checkpoints; strip for release |
| `U256` | in-house `src/math/u256.rs` (mul of two u128 into four u64 limbs, shift, division by u128), unit-tested against Python big ints | no crate: the two operations of 4.6 need twenty lines |
| node | `26.11.1` | |
| `@solana/web3.js` | `1.98.4` with `"overrides": {"@solana/web3.js": "$@solana/web3.js"}` | the Pyth SDK's nested 1.77.4 breaks `import` on Node 26 and the wrangler bundle; edit the JSON, `npm pkg set` cannot write this key |
| `@pythnetwork/pyth-solana-receiver` | `0.16.0` | bundles on workerd after the override |
| `@pythnetwork/hermes-client` | `3.1.0` | `{headers: {Authorization: "Bearer ..."}}`; idle until a grant |
| `@pythnetwork/pyth-lazer-sdk` | `5.2.0` | idle until a grant |
| `@anchor-lang/core` | `1.2.1` | IDL client and event decoder in the Worker and scripts only, never in the app bundle |
| wrangler / hono / typescript / `@cloudflare/workers-types` | `4.151.1 / 4.13.13 / 7.0.2 / 5.20261016.1` | |
| `wrangler.toml` | `compatibility_date = "2026-10-01"`, `compatibility_flags = ["nodejs_compat"]`, `account_id = "0a547f88f72555c1912b4f1b38471de6"` | the deployed edge was tested with the flag |
| Python reference | 3.14, `math.erfc`, `python3 -I`, no numpy | vectors, `spec_numbers.py` and the SVI reference `smile.py` |

### 5.6 CU budgets (`cargo test` asserts; measured pieces `[anchor]` `[M0 5]`, totals `[I]`)

| Instruction | Measured pieces | Budget (fail above) |
|---|---|---|
| `open_position` | two lerps, listing, pricing about 1.0k; envelope 2 to 3 x 4.0k; five 65-array passes plus 65 carve mul-divs about 4k; push read about 5k (without init); SPL transfer CPI about 5k; Position init plus User `init_if_needed` about 8k | 60,000 |
| `post_curve` | 128 u32 writes, bounds, push read | 30,000 |
| `create_expiry` | 3,304 B zero_copy init (1,080 B measured 9.9k) | 30,000 |
| `record_settle_print` | push read, writes | 20,000 |
| `settle_expiry` | u128 curve math, fee lines, U256 accumulator | 40,000 |
| `claim` | ATA `init_if_needed` plus Token-2022 `mint_to` or SPL `transfer_checked`, one `emit!` | 60,000 |
| `stake` / `unstake` / `claim_rewards` | burn or mint CPI plus two U256 syncs | 50,000 |
| `faucet` | mint CPI plus User init | 40,000 |

The Worker's `/api/build` sets the compute-unit limit to 1.2x the simulated usage (par rule) and never a priority fee on devnet.

## 6. Off-chain

### 6.1 Worker (Hono, `worker/`, name `leanpaper-api`, Workers Paid `[R 8]` `[M0 4]`)

| Route | Does | Keys |
|---|---|---|
| `GET /api/market` | expiries with ladders, curves, `s_ref`, curve age, odds_paused; spot and age; pool `e, r, free, e_ref, l_star`, caps and per-expiry utilisation; response cached 2 s in the Cache API. **If the requested expiry's curve is older than 45 s, the Worker fits and posts before answering** (Deribit book cached 15 s in isolate memory, push spot attestation in the same tx) so the chain's 90 s rule holds for every date someone is looking at | `VOL_AUTHORITY_KEY`, `HELIUS_API_KEY` |
| `GET /api/spot` | push account price, conf, publish_time, age; 1 s isolate-memory cache | `HELIUS_API_KEY` |
| `GET /api/quote?expiry&side&j&stake` | the on-chain formula in TS (`pricing.ts`) over the live accounts: `p_mid, w, q, Y, fee_win, net, b, mint_if_lost, max_stake, min_payout(tol)`, plus `listed: bool` from the same band, envelope and ladder checks the chain runs, so the app never offers what the chain refuses `[checker minor 18]` | none |
| `POST /api/build` | `{kind: open|claim|stake|unstake|claim_rewards|close_stake|faucet, ...args, owner, feePayer: "house"|"self"}`: builds compute budget plus our instruction, fee payer = `FEE_PAYER_KEY` pubkey or the owner, simulates at `processed`, returns the serialised unsigned message plus the simulated `q`, `Y`, `net`, CU; `faucet` requires a valid Turnstile token | `HELIUS_API_KEY`, `TURNSTILE_SECRET` |
| `POST /api/send` | the allow-list (6.3), co-signs as fee payer, sends, confirms at `confirmed`, returns the signature; on a `claim` it decodes the `Claimed` event from the confirmed tx and writes the claim record (6.2) | `FEE_PAYER_KEY` |
| `POST /api/crank` | idempotent, passes in order: record (inside `[T, T + settle_window_s]`), settle (after the window, or `HermesUnique`), void (no record after the window, or past the grace), claim every position of final expiries in batches (writes claim records), close empty expiries, create missing Deribit-listed expiries within 8 days; the scheduled handler calls it; a visitor call returns the built transactions for the visitor's own wallet to pay instead of spending the crank key | `CRANK_KEY`, `VOL_AUTHORITY_KEY` |
| `GET /api/positions/:owner` | open and settled-unclaimed positions from Position accounts (memcmp on `owner`) with the live `p_mid` at spot, plus ended positions from KV `claim:{owner}:{seq}` (30 d); before answering it backfills any `seq < User.next_seq` with no account and no record by `getSignaturesForAddress` on the position PDA and the `Claimed` event in that tx (visitor claims, self-paid claims) `[checker 9]` | `HELIUS_API_KEY` |
| `GET /api/position/:id` | the Position account if it exists, else KV `claim:{position}`, else the same backfill by signature | `HELIUS_API_KEY` |
| `GET /api/house` | the How page numbers: pool state, caps used, last 30 settlements with print, publish_time and tx (the settle signature from KV `print:*` when the Worker settled, else `getSignaturesForAddress(expiry)` filtered to `settle_expiry` for a visitor settle `[checker minor 19]`), realised vs model edge over 30 d from the forward log, fee payer and crank balances, program id, upgrade authority, vault, keys, token supply, staked, cap, `h`, `l_star` | `HELIUS_API_KEY` |
| `GET /api/history` | 1W hourly closes from Deribit BTC-PERPETUAL `get_tradingview_chart_data` (keyless), cached 5 min in the Cache API, source named | none |

Cron triggers (`wrangler.toml`, 1-minute granularity, fires at about :33 s past the minute `[M0 4]`): `0-10 8 * * *` the record pass for every expiry with `ts == today 08:00` (`PushEarliest`), posting only when `publish_time >= T` (the first push after 08:00 lands within 337 s, so the 08:06:33 firing sees it at the latest `[push 2]`); `15 8 * * *` (08:15:33, after the window closes at 08:15:00) settle, claim, close, create expiries, write the daily digest; `*/5 * * * *` fit every open expiry and write the forward log (no chain tx: posting is lazy from `/api/market`), then an idempotent settle, claim, close pass so a failed 08:15 settle retries within 5 minutes. Cron propagation after deploy is up to 15 min `[M0 6 M6]`. The scheduled handler never exceeds 30 s CPU; the Pyth post builder (23 to 70 ms) is the piece that forced Paid `[M0 4]`.

Keys: `VOL_AUTHORITY_KEY`, `FEE_PAYER_KEY`, `CRANK_KEY` are three wrangler secrets with small balances (fee payer separate from the crank so trading spam cannot drain settlement `[memo 1.7]`), loaded with `Keypair.fromSecretKey(Uint8Array.from(JSON.parse(env.X)))` `[M0 4]`. Admin is a cold key under `~/.config/leanpaper/admin.json`, never in the Worker.

### 6.2 Caches and KV

Cloudflare KV limits that bind here `[CF]`: `expirationTtl` minimum 60 s; one write per second per key (a faster second write returns 429); Workers Paid includes 1,000,000 writes a month, then $5 per million. Revision 1's "writes unmetered on Paid" was false. So the sub-minute caches never touch KV `[checker 10]`:

| Cache | Where | TTL |
|---|---|---|
| push spot `{price, conf, publish_time, slot}` | isolate memory (module-level variable with a timestamp; each isolate has its own copy) | 1 s |
| Deribit book summary | isolate memory | 15 s |
| quotes, `/api/market` response | Cache API (`caches.default`, `cache-control: max-age=2`) | 2 s |
| `history:1W` | Cache API, `max-age=300` | 5 min |

KV (binding `LOG`) holds only what must outlive an isolate:

| Key | Value | TTL | Writes |
|---|---|---|---|
| `fit:{expiry_ts}:{unix_minute}` | `{F, T_years, params, rmse_vp, n_two_sided, post_ok, refuse_reason, delta_bp, ladder[64]: {K, sigma, dsig_dK, naive, p, w, q_above, q_below}}` | 90 d | 1 per fit |
| `post:{expiry_ts}:{sig}` | `{curve_ts, s_ref, mid[64], w[64]}` as posted | 90 d | 1 per post |
| `print:{expiry_ts}` | `{price, conf, publish_time, recorded_sig, settled_sig, i_star}` | never | about 3 per expiry |
| `day:{YYYY-MM-DD}` | digest: settlements, stakes, payouts, model edge (`sum stake x (1 - p_side / q)`), realised edge (`premiums - W - carve`), by expiry | never | 1 |
| `claim:{owner}:{seq}` and `claim:{position}` | `{owner, position, expiry_ts, seq, side, strike, stake, payout, outcome, amount, mint, sig, slot}` from the `Claimed` event | 30 d | 2 per claim |
| `rl:w:{owner}:{day}`, `rl:ip:{sha256(ip)}:{day}`, `rl:g:{day}` | send counters and lamports spent | 2 d | 3 per send |
| `crank:lock` | idempotency lock | 60 s | about 20 a day |

Monthly writes at the worst case the plan allows (5 expiries fitted every 5 min, a viewer on every date every minute, 300 claims and 300 sends a day): 304,920, under the 1,000,000 included `[C 13]`. The counters are eventually consistent and `rl:g:{day}` is one key written on every send, so two sends in the same second collide with the 1 write/s limit; a KV 429 on a counter write fails that send closed and the user retries. Acceptable for test money; the Workers Rate Limiting binding or a Durable Object is the mainnet replacement `[I, unverified here]`.

### 6.3 `/api/send` allow-list (fail closed)
Accept iff: legacy or v0 message; fee payer == `FEE_PAYER_KEY` pubkey; exactly one other required signer and its signature verifies; every compiled instruction's program id is `ComputeBudget111111111111111111111111111111` or `PROGRAM_ID`; every program instruction's discriminator is in {`open_position, claim, stake, unstake, claim_rewards, close_stake, faucet`} (`faucet` only with a Turnstile token verified in this request); the signature is not in the recent-sends set; simulation at `processed` succeeds; budgets not exceeded: per wallet 20 sends and 50,000,000 lamports (0.05 SOL) of fees plus rent per day (20 opens at 0.00150 SOL of Position rent plus fees plus one User account is 0.031 SOL `[C 14]`), per IP 60 sends, global 0.5 SOL per day (parameters). Then sign, `sendRawTransaction` with `maxRetries 3`, confirm. The user may always broadcast a self-paid transaction built with `feePayer: "self"`; the program does not check who pays `[memo 1.7]`.

Floats this implies `[C 14]` `[checker minor 17]`: Position rent returns to the fee payer at claim, but every open position holds it for up to 8 days (15 with a stuck expiry's grace), so at the 0.5 SOL/day global budget the fee payer needs 4 SOL in flight and ships with 6 SOL; the crank pays a LEAN ATA (0.00157 SOL, not refunded) for every first-time loser and the USDC ATA of a wallet that has none, so 1 SOL covers about 635 new holders; the deployer needs the 5.1 deploy peak (about 3.3 SOL at 320 KB) plus upgrades, 3.5 SOL.

### 6.4 Smile fit (`worker/src/lib/smile.ts`, a port of `spike/smile/smile.py` `[smile SPEC]`)
1. Inputs: Deribit `get_book_summary_by_currency?currency=BTC&kind=option`, `get_instruments`, `get_index_price?index_name=btc_usd`, all keyless. Group by expiry (`expiration_timestamp`, always 08:00 UTC); keep `0 < days <= 8`.
2. `F` = median `underlying_price` of the expiry's rows (r = 0); `T = (expiry - now) / 365 d`.
3. One point per strike from the OTM leg: `y = mark_iv / 100` (never inverted from `mark_price`: tick rounding moves it by up to 20 vp at 1 d `[smile pitfall 1]`), `k = ln(K / F)`.
4. Weight `1 / err^2`, `err` = half the bid-ask IV width (Black-76 inversion, floor 0.5 vp), 5 vp if a side is empty or zero.
5. Raw SVI `w(k) = a + b (rho (k - m) + sqrt((k - m)^2 + s^2))`, `IV = sqrt(w / T)`; Nelder-Mead on `(a, ln b, atanh rho, m, ln s)`, 24 starts (`rho in {-0.5, -0.1, 0.3} x s in {0.005, 0.02, 0.05, 0.2} x m in {0, -0.05}`), two passes each; penalties `a + b s sqrt(1 - rho^2) >= 0`, `b (1 + |rho|) <= 2`, `s >= 1e-4`.
6. One trim: drop up to 15% of points with residual above `max(1 vp, 3 x median |residual|)`, refit; rmse reported against all points.
7. Guards: G1 `|skew term| <= 0.20`; G2 `p` clipped to [0, 1]; G3 PAVA non-increasing `p` over the 64 strikes; G4 sigma in [5%, 300%]; G5 the trim; G6 refuse-to-post (section 3.5).
8. Ladder per section 1.1: `sigma_j = smile(k_j)`, `dsigma/dK` by central difference `h = 2e-5`, `naive = N(d2)`, `skew = -F phi(d1) sqrt(T) dsigma/dK`, `p_j = naive + skew`; then `w_j` per section 3.2; `mid[j] = round(p_j x 1e6)`.
9. Test: `node --test` replays `vectors/smile/curves-2026-10-17.json` (`ladder[*].sigma, dsig_dK, naive, skew_raw, p_raw, p, w, lag`, `info.F`, `info.T_years`) to 1e-9 relative on the floating-point stage, and the ppm rounding of `mid` and `w` exactly. Fit CPU: Python 0.5 s per expiry; the TS figure is measured in M4 and must stay inside the Paid budget; fits run in the cron or lazily, never per request `[M0 4]`.

### 6.5 Faucet and Turnstile
`faucet` is a program instruction (100 mock USDC per wallet per 24 h, enforced on chain). The Worker builds and co-signs a faucet tx only with a Turnstile token verified against `TURNSTILE_SECRET` (sybil rent drain `[memo 1.7]` `[M0 6 M3]`). A user with their own SOL may call `faucet` directly. The widget is created in the Cloudflare dashboard on the personal account (Rizki's `!` line); `TURNSTILE_SITE_KEY` is a public build variable of the app.

### 6.6 Forward log
From M4 every fit (5-minute cron), every post, every settle print and every daily digest is in KV (6.2). It is the only EV evidence that will exist: the mainnet gate is a count of independent prints per wing bucket, not a calendar `[memo 6]`. `scripts/forward-log.mjs` exports it as JSONL for analysis.

### 6.7 Secrets and variables (names only)
Secrets (wrangler, `command cat <file> | cf personal npx wrangler@4 secret put NAME`, before the first deploy because each put makes a version `[M0 6 M4]`): `FEE_PAYER_KEY`, `CRANK_KEY`, `VOL_AUTHORITY_KEY`, `HELIUS_API_KEY`, `TURNSTILE_SECRET`, `PYTH_API_KEY` (configured, unused until it has a grant). Variables: `PROGRAM_ID`, `CLUSTER=devnet`, `USDC_MINT`, `TOKEN_MINT`, `PUSH_ACCOUNT`, `APP_ORIGIN`. App build variables: `VITE_API_ORIGIN`, `VITE_TURNSTILE_SITE_KEY`, `VITE_CLUSTER`, `VITE_PROGRAM_ID`. Nothing secret reaches the app bundle.

## 7. UI (Cloudflare Pages, Vite + React 19 + TypeScript SPA, plain CSS, wallet-adapter with `wallets={[]}`)

The client never encodes an instruction: it calls `/api/build`, the wallet signs, `/api/send` co-signs. Bundle: web3.js v1 and wallet-adapter only; no Anchor client.

### 7.1 Routes
`/` Bet, `/positions`, `/p/:id`, `/stake`, `/how`. Sheets are in-page `<dialog>` bottom sheets on phones, centred on desktop (640 px column).

### 7.2 Bet (`/`, 390 x 844, sentence bottom-weighted)
```
lean paper  test money              Positions 2   4xQ..9f $46

I think BTC will be
above↗ $84,000⌄ on
Fri, Oct 23⌄. If I put
$10⌄ I get $35.37.

Chance    25% options market · priced at 28%   (i)
Pays      3.54x
Fee       2% of the win, $0.52
---------------------------------------------------------
[ 1W price line, dashed goal at $84,000, zone to Oct 23:
  above the line "Pays $35.37", below it "Lose $10" (hatched, labelled) ]
BTC $81,470 · Pyth · 172 s ago
[            Sign and put in $10            ]
```
Numbers are the section 3.3 flat-vol example (`p_side` 25.36%, `q` 27.86%, net $35.372975, fee $0.517816) `[C 4]`. The three controls inside the sentence and the swap:
- `above↗`: tap swaps to `below↘` in place (arrow rotates 180 deg in 200 ms), K re-snaps to the default strike for that side.
- `$84,000` (strike sheet): title `At what price? BTC is $81,470 now`; big value with `+3.1%` muted; a slider over the strikes `pricing.ts` lists for this date and side (inside the 8 to 92% band, inside the envelope, inside the ladder: the same three checks the chain runs), handle writes `style.transform` per frame, sentence updates after the frame; readout `25% chance · pays 3.54x`; end labels; a typed field `Type a price` (`inputmode="decimal"`, 16 px) that applies live in range and snaps on blur; note `Prices move in $500 steps for this date.`; keys: arrows step 1, PageUp/Down step 5, Home/End.
- `Fri, Oct 23` (date sheet): title `On which date?`; up to 5 rows `Fri, Oct 23 · 3:00 pm   25%   3.54x` (local settle time, chance at the current K, multiple); a row whose K is outside the band shows `from $X` and snaps K on select; a row inside the cutoff shows `closed` and is disabled; footer `Each date settles at 08:00 UTC (3:00 pm WIB). New positions close 6 hours before.` (the cutoff from Config).
- `$10` (amount sheet): title `How much do you put in?`; field (`inputmode="decimal"`, `enterkeyhint="done"`); presets `$5 · $10 · $25 · $50 · $100` as plain text buttons with hairlines; `Max $278.62 for this one · Wallet $46.20 USDC`; errors `Minimum $1.` / `Max $278.62 for this one right now.` / `Your wallet has $46.20 USDC.`
Defaults: Above; the first date at least 5 days out; the strike nearest 25% chance on that side; $10 (amount remembered in `localStorage` behind try/catch; side, strike and date are not) `[user 3]`.

(i) sheet: `Deribit's BTC option prices for Fri, Oct 23 (read 12 s ago) put the chance at 25.4%. We price it at 27.9%: the difference covers how far the options market's own prices disagree about this strike and the age of the Pyth price we used at open (up to 400 s on devnet). If you win we keep 2% of the profit. If you lose, 2% of your stake goes to LEAN stakers and the dev wallet, and you receive about 1,099 LEAN. The house's realised edge over the last 30 days is on the How page.` No formula in copy `[memo 1.3]`. If `mu_ppm` is ever set above 0 the second sentence gains `, and how full this date is on this side` before the colon's list ends.

States:
| State | Trigger | Visible change | Button |
|---|---|---|---|
| loading | accounts or spot not fetched | digits as 0.6 opacity placeholders, layout fixed | `Loading prices` disabled |
| live | spot age <= `max_age_s`, curve age <= 90 s, date open | normal | `Sign and put in $10` |
| spot stale | spot age > `max_age_s` | values at 0.5 opacity; line `BTC price is 412 s old. Waiting for a fresh one.` | `Waiting for a fresh price` disabled |
| odds paused | curve age > 90 s or `odds_paused` | line `Odds paused: the options feed is 95 s old.` or `Odds paused by the keeper.` | disabled |
| date closed | `now > ts - cutoff` | date control shows `closed`; sentence moves to the next open date | n/a |
| strike off band | K leaves the listed set as spot moves | K snaps to the nearest listed strike; control flashes once | normal |
| no wallet | | normal | `Sign and put in $10` opens the wallet list |
| no USDC (devnet) | wallet USDC = 0 | normal | `Get 100 test USDC` (Turnstile, one tap, then back) |
| over max | amount > max for this ticket | amount control underlined in the accent, same as every other inline control; line `Max $278.62 for this one right now.` (no red: red is for won and lost amounts only, 7.11) | disabled |
| paused | `Config.paused_open` | line `Opening is paused. Open positions still settle.` | disabled |

### 7.3 Confirm sheet
Title `Check your position`. Body `BTC at or above $84,000 at 3:00 pm Fri, Oct 23 (08:00 UTC).` Rows (label left, value right, hairlines):
`You put in` `$10.00 USDC` / `You get if right` `$35.37` sub `At least $35.02 if the price moves while sending.` (tolerance 1%, editable 0.5 / 1 / 2%; `min_payout = floor(net x (1e6 - tol_ppm) / 1e6)`, compared with the net amount on chain, so the floor shown is the floor enforced) / `You get if not` `$0 and about 1,099 LEAN` / `Chance` `25.4% options market · priced at 27.9%` / `Fee` `2% of the win, $0.52` / `Settles on` devnet: `Pyth BTC/USD, the first price the Pyth pusher posts at or after 08:00:00 UTC, recorded within 15 minutes`; mainnet: `Pyth BTC/USD, the first price published at or after 08:00:00 UTC` / `Payout set aside` `Yes. $35.89 is reserved in the pool now.` / `Close early` `Not available. It settles on Oct 23.`
Button `Sign and put in $10`, sub `One wallet signature per position. No SOL needed, we pay the network fee.` Ladder: `Getting a fresh price` -> `Sign in your wallet` -> `Opening` -> `Opened` (routes to `/p/[id]`). Copy says "a few seconds after your order lands", never a fixed delay.

### 7.4 Failure lines (one program error, one line, one fix)
| Error | Line | Fix button |
|---|---|---|
| `PayoutBelowMin` | `The price moved past your limit. Nothing was opened.` | `See the new payout` |
| `ExpiryCapReached`, `PoolCap` | `This date is full on this side right now. Try a smaller amount or another date.` | `Change amount` |
| `BucketFull` | `This price is full on this side right now. Try the next strike.` | `Change price` |
| `TicketCap` | `Max $278.62 for this one right now.` | `Use $278.62` |
| `CurveStale`, `OddsPaused` | `Odds are paused. Nothing was opened.` | `Try again` |
| `SpotStale`, `SpotConfWide` | `The BTC price was too old. Nothing was opened.` | `Try again` |
| `EntryClosed` | `This date closed for new positions at 9:00 am.` | `Pick another date` |
| `OutsideBand`, `OutsideLadder`, `EnvelopeFail` | `This price is not offered right now.` | `Change price` |
| insufficient USDC | `Not enough USDC in your wallet.` | `Get test USDC` |
| `Paused` | `Opening is paused. Your open positions still settle.` | none |
| wallet rejected | `You cancelled in your wallet. Nothing was opened.` | `Try again` |
| send timeout | `Couldn't confirm the transaction. Check Positions before trying again.` | `Open Positions` |

### 7.5 Position (`/p/:id`)
Heading `You think BTC will be above $84,000 at 3:00 pm Fri, Oct 23.` Big line by state (ended states read the `Claimed` record from `/api/position/:id`):
| State | Big line | Sub-lines |
|---|---|---|
| open | `$35.37 if right` | `Open · 5 d 22 h left` / `Chance now 31% · when you opened 25%` / `BTC now $82,100 · needs +2.3%` |
| settling, devnet (`PushEarliest`) | `Settling` | before `T + 15 min`: `Waiting for the first Pyth price after 08:00 UTC. Usually settled by 08:20.`; a record exists: `Pyth posted $84,512.33 at 08:03:41 UTC. Settling at 08:15.`; after `T + 15 min` with no record: `No price was recorded in the 15-minute window, so every position on this date gets its stake back.` |
| settling, mainnet (`HermesUnique`) | `Settling` | `Waiting for Pyth's 08:00 UTC price. Usually within 20 minutes.` After 1 h: `Taking longer than usual. If no valid price is posted by Oct 30, every position on this date gets its stake back.` (the date from `Expiry.settle_grace_s`) |
| won | `Won $35.37` (green) | `Sent to your wallet.` / `BTC was $84,512.33 (Pyth, published 08:03:41 UTC).` (the real `settle_publish_time`; on devnet it is up to 337 s after 08:00) / `Settlement tx`, `Payout tx` |
| lost | `Lost $10` | `BTC was $83,120.50 (Pyth, published 08:03:41 UTC).` / `+1,099 LEAN` |
| refunded | `Refunded $10` | `No valid price for this date, so every position on it got its stake back.` / `Refund tx` |
Rows: `Put in $10.00`, `Opened Oct 17, 11:04 am`, `Open tx`, `Price at open $81,470 (Pyth)`, `Fee 2% of the win ($0.52)`, `Position 7Hk..2q` (middle-truncated, copy on tap). Read-only chart with the goal line and an `Ends` marker.

### 7.6 Positions (`/positions`)
Top `2 open · $20 in · up to $70.74 back` and `LEAN 1,240`. Groups `Open` / `Ended (30 days)` (Open and settled-unclaimed from accounts, Ended from the KV claim records). Row `BTC above $84,000 · Fri, Oct 23` left, `$10 -> $35.37` right, sub `31% now` / `Won $35.37` / `Lost $10 · +1,099 LEAN` / `Refunded $10` / `Settling`. Empty `No positions yet. Make one from the sentence.` with `Make one`. No wallet: `Connect a wallet to see your positions.` with `Connect`.

### 7.7 Wallet sheet (tap the address)
`4xQ..9f` (copy) / `USDC $46.20` / `LEAN 1,240 · 1,000 staked` / `Dividends $0.42 · Take` / `Get 100 test USDC` (devnet) / `Disconnect`.

### 7.8 Stake (`/stake`)
Line `Staked LEAN earns half of every fee the house collects, paid in USDC at each settlement, plus any pool equity above $105,000.` Rows `LEAN in wallet 240` / `Staked 1,000` / `Dividends to take $0.42`. One field with presets `All`, buttons `Stake 240 LEAN`, `Unstake 1,000 LEAN`, `Take $0.42`. Each is one wallet signature; the house pays the fee. Sub `LEAN cannot be transferred for now; it can be staked and unstaked.` Empty: `No LEAN yet. Lost positions mint it.`

### 7.9 How (`/how`, one plain list plus live numbers, no cards)
1. You trade against one pool run by this program, not other people. There is no order book.
2. The chance is the options market's (Deribit) for that date and price. Our price adds a spread for the market's own disagreement about that strike and for the age of the price we open on, shown inside "chance" before you confirm. If you win we keep 2% of the profit; if you lose, 2% of your stake goes to LEAN stakers and the dev wallet. (With `mu_ppm > 0` add: and for how full this date is on this side.)
3. Your payout and the fee split are reserved in the pool when you open. The pool only takes positions it can pay in the worst case; the caps are below. Anyone can add to the pool; anything above the pool cap ($105,000) goes to LEAN stakers at the next settlement.
4. Settlement. Devnet: the first Pyth BTC/USD price the Pyth pusher posts at or after 08:00:00 UTC, recorded within 15 minutes; if none is recorded in that window every position on the date is refunded; anyone with Pyth access could post an earlier one, which is why this mode is devnet only. Mainnet: the unique Pyth update with the first publish time at or after 08:00:00 UTC, valid for 7 days from the expiry; after that every position on the date is refunded. We hold the only key that can fetch the mainnet print.
5. Winnings go to your wallet when the crank claims, minutes after settlement, or when you claim. No early close.
6. Lost positions mint LEAN on the fees the house kept on that position, at a rate that falls as the total grows; hard cap 122,000,000. LEAN cannot be transferred for now. Staked LEAN earns half of all fees in USDC, plus pool equity above the cap.
7. Who can do what: admin (parameters, which bind new expiries and new positions only, keys, pool deposits, withdrawals of free cash to the treasury, program upgrades; a multisig behind a timelock on mainnet), guardian (pause new positions), odds keeper (post curves inside the bounds, pause a date's odds). The upgrade authority can change anything.
8. The numbers: pool `e`, reserved `r`, free, `e_ref`, the pool cap, per-date cap used, the last 30 settlements with print, publish time and tx, realised house edge vs model edge over 30 days, fee payer and crank balances, program id, upgrade authority, vault, keys by pubkey, LEAN supply, staked, cap, `h`. On devnet the wordmark is followed by muted `test money`.

### 7.10 Every number shown, with its source
| Shown | Formula | Source | Age shown |
|---|---|---|---|
| `BTC $81,470` | push account price | `/api/spot` | `172 s ago`; > `max_age_s` is the stale state |
| `+3.1%` | `(K - S) / S` | ladder, spot | |
| `25% options market` | `p_side` from the curve at sticky moneyness, no `w` | `Expiry.mid`, `s_ref`, spot | curve age in the (i) sheet |
| `priced at 28%` | `q` (section 3.3) | `pricing.ts`, identical to the program | recomputed on every spot tick |
| `I get $35.37` | `net = Y - ceil(f_win_ppm x (Y - stake) / 1e6)` with the Expiry's `f_win_ppm` | `pricing.ts` | |
| `3.54x` | `net / stake` | | |
| `Fee $0.52` | `fee_win_i` (ceil) | | |
| `about 1,099 LEAN` | `(rate_now x b) >> 32` with `rate_now = r0 << 32` while `h <= h_flat`, else the marginal rate at `h` | `Pool.h`, `Config`, `Expiry.c_loss_ppm` | |
| `Max $278.62` | `min(cap1, cap2 - bucket, headroom under C3 and C4 as payouts) x q / 1e6` | pool and expiry accounts | |
| `At least $35.02` | `floor(net x (1e6 - tol_ppm) / 1e6)`, sent as `min_payout`, checked on chain against `net` | user setting | |
| date rows | the same formulas per expiry | each `Expiry` | |
| `Chance now 31%` | `p_side` at the current spot | | |
| `when you opened 25%` | `Position.p_side_ppm` | stored at open | |
| `BTC was $84,512.33`, `published 08:03:41 UTC` | `Expiry.settle_price`, `settle_publish_time` | settle tx | tx link |
| `Won $35.37`, `+1,099 LEAN`, `Refunded $10` | `Claimed.amount`, `Claimed.mint` | claim tx via KV `claim:*` or the signature backfill | tx link |
| `LEAN 1,240`, `staked 1,000`, `Dividends $0.42` | token ATA, `Stake.amount`, `Stake.pending + owed delta` | RPC via `/api/positions` | |
| `2 open · $20 in · up to $70.74 back` | sums over the owner's Positions | `/api/positions/:owner` | |
| chart | hourly closes 1W | `/api/history`, Deribit, source named under the chart | cached 5 min |
| How numbers | section 6.1 `/api/house` | accounts and KV | per field |
Rule (par): no number without a source and an age where the source has one; "options market" only for the Deribit-derived chance; the price is ours `[user 5]`.

### 7.11 ui-craft gates (`/home/rizki/wiki/skills/ui-craft/SKILL.md` steps 2 to 5)
- Light theme, one accent (par's `#8f5306` to start; two control styles sketched in M5 for Rizki to pick), ground `#f7f6f1`, ink `#15181b`, green `#007840` / red `#bd3838` only on won and lost amounts, Archivo 700 display, system-ui body, one radius 14 px, `tabular-nums` on every number, hairlines and plain labels, no cards, callouts, badges, pills, dock, island, grain or confetti.
- Copy: terse, verbs first on buttons naming the outcome, one term per thing (`position`, never `bet` or `trade`), no em or en dashes anywhere, no "guaranteed" or "safe", no fake people or round-number testimonials.
- Build: hover rules only inside `@media (hover:hover) and (pointer:fine)`; transitions on transform and opacity only, listed, ease-out `cubic-bezier(.23,1,.32,1)`, press `scale(.97)`, sheet `cubic-bezier(.32,.72,0,1)` 280 ms, `prefers-reduced-motion` removes them; per-frame slider work writes `style.transform` directly; `-webkit-tap-highlight-color: transparent` with an `:active` state on every tappable; `touch-action: manipulation` on buttons and links, `pan-y` on the slider track; `text-size-adjust: 100%`; app shell `height: 100dvh`, never bare `100vh`; `viewport-fit=cover` with safe-area padding on the bottom button; `theme-color` meta equal to the ground; `color-scheme` light; inputs at 16 px or more with `inputmode="decimal"`, `enterkeyhint`, `autocapitalize="none"` on addresses; `overscroll-behavior: contain` on sheet bodies; `user-select: none` on controls, never on addresses.
- Data rows: grid tracks `minmax(0, 1fr)`, identifiers `overflow-wrap: anywhere`, fixed boxes `flex-shrink: 0`, middle-truncated hashes with two spans, `Intl.NumberFormat` behind a null guard for every amount, `Intl.PluralRules` for counts, never truncate numbers or dates, no `word-break: break-all`.
- Accessibility: focus rings and borders >= 3:1, every `outline: none` paired with `:focus-visible`, clickables are `<a href>` or `<button>`, every input labelled, 44 x 44 px targets, button contrast >= 4.5:1 computed, chart zones labelled not colour-only.
- Pre-flight greps return 0: em and en dash characters, `maximum-scale|user-scalable`, bare `100vh`, `userAgent|ontouchstart|maxTouchPoints`, `data=worst`, `outline: *(none|0)` without `:focus-visible`, `word-break: *break-all`, `transition: all`.
- Worst case: `?data=worst` at the data boundary with `app/fixtures/worst.json` (long and one-letter names, `example.com` addresses, every status, a count of exactly 1, 1,000 positions paginated, exactly page size and page size + 1), checked with `bin/brave-eval` at 320 x 780 and 390: `scrollWidth <= clientWidth`, no rect past the viewport, then at root font-size 32 px no clipped `overflow: hidden` box.
- Verify: `bin/brave-shot` at 390 and 1280 (viewport-only for the chart), every state in 7.2 and 7.5, every image viewed; the recap says motion and touch are verified from code only unless Rizki records on his phone.

## 8. Milestones (M0 plan changes applied: no sessions, Worker cron, user signs funding, Cloudflare personal `[M0 6]`)

| # | Scope | Files | Check (red until it passes) | Sessions |
|---|---|---|---|---|
| M1 | Math in Rust and TS, reference in Python: lerp (Q16), band and lag fold (TS only), utilisation premium (default 0, tested at 0 and 40,000), `q`, `Y0`, `Y`, `fee_win_i` (ceil) and `fee_win` (floor), `carve` and the per-interval `carve_i` (ceil), `band_edge`, `b`, caps and the five array adds, `exposure` with the carve, Q32 `N(d2)` envelope with the sigma-star case, `Supply(H)`, `rate_e`, `mint_i`, the U256 helpers and the reward accumulator; ladder step and base rule; SVI port with the guards and refuse rules | `program/programs/leanpaper/src/math/{mod,ntab,curve,caps,supply,fees,u256}.rs` (lib target, no Anchor), `worker/src/lib/{pricing,caps,supply,fees,ladder,smile}.ts`, `vectors/gen.py`, `vectors/spec_numbers.py`, `vectors/{pricing,caps,supply,fees,ladder,accumulator}.json`, `vectors/smile/curves-2026-10-17.json` | `cargo test -p leanpaper --lib` and `node --test worker/test` agree with 10,000 Python vectors to the micro-USDC and the ppm (both devnet 400 s and mainnet 90 s age caps); the envelope never rejects the smile digital fitted to `curves-2026-10-17.json` at any listed strike; `smile.ts` replays the JSON ladders; the step rule reproduces the `[C 7]` table; the section 3.3 example and the 23OCT26 line reproduce `[C 4, 5]` exactly; `mul_shr64` and `shl64_div` match Python big ints on 1,000 vectors including the `staked_total = 1` state | 2 |
| M2 | Program core: Config, Pool, vault, Market with both enums, Expiry (with `owed`, `record_conf`, the three snapshots, the size assertion), User, Position; `initialize` (seed under `test-money`), admin set, `create_market`, `deposit_lp`, `withdraw_lp` (complete expiry list), pause, `create_expiry` (snapshots), `post_curve`, `set_odds_paused`, `open_position` (owner signs, fee payer pays rent, net `min_payout`), `record_settle_print` (clock bound), `settle_expiry` (both modes on fixtures, snapshots, sweep against `max(l_star, r)`), `void_expiry`, `claim` (USDC paths, event, `owed`), `close_expiry` (residual); Lazer path coded and tested against the dumped Lazer program with a test trusted signer | `program/` workspace (`Anchor.toml`, `Cargo.toml`, `rust-toolchain.toml`), `src/{lib,state,error,constants,events}.rs`, `src/instructions/*.rs`, `tests/{world,fixtures,invariants,adversarial,flow}.rs` | `anchor build --arch v0` (Flags `0x0`) then `cargo test`: I1 to I7, I9, I11 to I14 (USDC-only ops); every adversarial test of 5.4 that does not involve the token or faucet; CU budgets of 5.6 asserted; size assertion on `Expiry` (3,304 B); the mainnet build (`--no-default-features`) rejects `PushEarliest` and a non-zero seed | 4 |
| M3 | Token, staking, dividends, faucet: LEAN mint in `initialize`, mock USDC and `faucet` under `test-money`, `win_basis` and `rate_e` at settle, `mint_to` at claim, `stake`, `unstake`, `claim_rewards` (sync first), `close_stake` (rent to `rent_payer`), `distribute` (U256, never reverts), `sweep_dev`, the pool-above-cap payout | `src/instructions/{token,stake,faucet}.rs`, `tests/{token,stake}.rs` | I8 (with the `ceil(B_e / 2^32)` bound), I10 (including the `staked_total = 1` then cap-sized stake case) and the token, stake and faucet adversarial tests; a settlement with stakers moves `acc_reward_per_token` by the Python value; with no stakers the carry is paid at the next; `--no-default-features` IDL has no `faucet`; cap test mints the remainder and never over | 2 |
| M4 | Devnet deploy and Worker: idempotent `scripts/init-devnet.mjs` (deploy, `initialize` with `seed_amount` 100,000 USDC, `create_market`, `deployments/devnet.md`); the Worker with every route of 6.1, the three crons, isolate-memory and Cache API caches, KV for the log, claims, counters and lock, the allow-list, Turnstile, the forward log, the claim indexer; delete the spike Worker on `anon` | `worker/{wrangler.toml,package.json,src/**}`, `scripts/{init-devnet,verify-smile,open-position,forward-log}.mjs`, `deployments/devnet.md` | `node --test` parity: `pricing.ts` equals the Rust vectors exactly; `verify-smile.mjs` prints the fitted digital against today's Deribit marks; `open-position.mjs` opens a $10 position on devnet against the push account and the simulation's `q`, `Y` and `net` equal `pricing.ts`; `/api/quote` returns `listed: false` for every strike the chain refuses in simulation (sampled over the ladder); `/api/send` rejects a tx with a foreign instruction and a tx whose fee payer is not the house; from one wallet sends 1 to 20 succeed and sends 21 to 30 return 429; curve age p99 under 50 s while a tab polls; the 5-minute cron writes `fit:*` keys and no KV key has a TTL under 60 s; `wrangler tail` shows every route under the CPU budget; a claim sent through `/api/send` appears at `/api/positions/:owner` after the Position account is gone | 3 |
| M5 | UI: Bet with three sheets and confirm (two control styles sketched first), Position, Positions (Ended from claim records), Wallet sheet, Stake, How with live numbers, read-only chart, worst-case fixture | `app/{index.html,src/**,fixtures/worst.json,public/}`, `scripts/shot.sh` | for 50 random sentences the screen's net payout equals the simulated program's `net` to the micro-USDC and the screen's `min_payout` is accepted by the simulation at the shown floor; no strike the slider offers fails simulation; `bin/brave-shot` at 390, 1280, 320 in live, stale, paused, empty, worst and every result state (won, lost, refunded from KV records), viewed; the 7.11 greps return 0; `scrollWidth <= clientWidth` with the worst fixture; `tsc --noEmit` and `vite build` pass; `cf personal npx wrangler@4 pages deploy` serves it | 4 |
| M6 | Crank and soak: first real 08:00 UTC settlement, 72 h unattended | cron handler fixes, `deployments/devnet.md` run log | three consecutive days: `print:*` recorded inside `[08:00, 08:15]` UTC, `settle_expiry` landed by the 08:15:33 trigger or the next `*/5` pass, every claim cranked, I1 to I3 and I13 true at sampled blocks (`scripts/check-invariants.mjs`), Positions shows Won, Lost with LEAN, Refunded with tx links read from the claim records; one day with the `0-10 8` trigger removed: a visitor's `/api/crank` call made between 08:00 and 08:15 UTC (a curl by hand at about 08:07) records the print and the 08:15:33 trigger settles it (a call after 08:15 cannot record and would void); one day deliberately left with no record: the `15 8` trigger voids at 08:15:33 and every position shows Refunded with its refund tx | 1 plus 4 calendar days |
| M7 | Money-path review and publish: one fresh adversarial reviewer gets the whole program plus `/api/send` (Outfox rule); fix round with a regression test per finding; `public-repo-hygiene` history scan; Rizki's `!` lines (fund deployer and fee payers, Turnstile widget, Workers Paid) | review notes in `deployments/review-m7.md`, tests per finding | a phone wallet on a stranger profile does connect -> faucet -> sign one position -> see it -> next day sees the result and the LEAN, holding no SOL; every finding closed red to green | 2 |

Total: about 18 sessions to a soaked devnet product. Blockers only Rizki clears before M4 `[R 8]` `[M0 7]` `[C 14]`: devnet SOL of about 10.5 SOL in total: 3.5 SOL to the deployer `4dtZY3w8dZtymqrRtSc1WbVC8jmiVxDdUutwr5mmzwEs` (the 3.3 SOL deploy peak at an estimated 320 KB plus upgrades), 6 SOL to the fee payer (Position rent in flight at the 0.5 SOL/day budget over 8 days plus margin) and 1 SOL to the crank (ATAs for about 635 new LEAN holders); Workers Paid on the personal account; the Turnstile widget.

## 9. Parameters

| Name | Default | Unit | Where set | Who changes | Compiled bounds | Source |
|---|---|---|---|---|---|---|
| `alpha_ppm` | 40,000 | ppm of `e_ref` | Config, read at open | admin | 5,000 to 100,000 | `[memo 1.2]` |
| `beta_ppm` | 100,000 | ppm | Config, read at open | admin | 10,000 to 250,000 | `[memo 1.2]` |
| `gamma_ppm` | 10,000 | ppm | Config, read at open | admin | 1,000 to 50,000 | `[memo 1.2]` |
| `kappa_ppm` | 20,000 | ppm | Config, read at open | admin | 2,000 to 50,000 | `[memo 1.2]` |
| `mu_ppm` | 0 | ppm | Config, read at open | admin, after Rizki's answer to question 2 | 0 to 200,000 | parameter, default 0 `[checker 11]`; the memo's 40,000 is the enabled value |
| `p_min_ppm` / `p_max_ppm` | 80,000 / 920,000 | ppm | Config, read at open | admin | 20,000 to 500,000 / 500,000 to 980,000 | `[memo 1.1]` |
| `w_max_ppm` | 150,000 | ppm | Config, read at post | admin | 10,000 to 300,000 | parameter, default 150,000 `[C 3]` |
| `f_win_ppm` | 20,000 | ppm of profit | Config, snapshotted into `Expiry` at `create_expiry` | admin, for new expiries | 0 to 100,000 | `[PT 1.2]` |
| `c_loss_ppm` | 20,000 | ppm of a lost stake | Config, snapshotted into `Expiry` | admin, for new expiries | 0 to 100,000 | `[PT 1.2]` |
| `cutoff_s` | 21,600 devnet, 3,600 mainnet | s | Config, read at open | admin | 600 to 43,200 | `[M0 1]` `[memo 1.1]` |
| `curve_max_age_s` | 90 | s | Config, read at open | admin | 30 to 600 | `[M0 4]` |
| `rate_limit_ppm` | 30,000 per 30 s, 600 s credit | ppm | Config, read at post | admin | 5,000 to 100,000 | `[memo 1.3]` |
| `settle_grace_s` | 604,800 | s | Config, snapshotted into `Expiry` | admin, for new expiries | 86,400 to 1,209,600 | `[memo 1.4]` |
| `settle_window_s` | 900 | s | Market | fixed at create | 300 to 3,600 | `[M0 2]` |
| `settle_max_conf_bp` | 100 | bp | Market | fixed at create | 10 to 500 | `[memo 1.4]` |
| `spot max_age_s` | 400 devnet, 90 mainnet | s | Market | fixed at create | 5 to 900 | `[M0 1]` |
| `spot max_conf_bp` | 50 | bp | Market | fixed at create | 10 to 500 | parameter, default 50 (devnet conf 9 to 10 bp `[push 2]`) |
| Lazer `window_s` | 5 | s | Market | fixed at create | 2 to 30 | `[memo 1.3]` |
| `l_star` | 105,000 USDC | micro-USDC | Config | admin, raise only | 10,000 to 100,000,000 USDC | Papertrade's $5M cap over $100M TVL, 5% of the seed above the seed `[PT 1.8]` `[R 6d]` `[C 2]`; question 3 |
| `min_stake` | 1 USDC | micro-USDC | Config, read at open | admin | 0.10 to 100 USDC | `[memo 1.6]` |
| `r0` | 1,000 | base units per micro-USDC of basis | Config | immutable after first mint | 10 to 100,000 | `[memo 1.5]` scaled `[R 6d]` |
| `h_flat` | 2,000 USDC | micro-USDC | Config | immutable after first mint | 0 to 1,000,000 USDC | `[PT 1.3]` scaled 2% `[R 6d]` |
| `s_p` | 120,000 USDC | micro-USDC | Config | immutable after first mint | 1,000 to 10,000,000 USDC (`r0 x s_p x H` inside u128 and `cap` inside u64 at the bounds `[C 6]`) | `[PT 1.3]` scaled 120% `[R 6d]` |
| `seed_amount` | 100,000 USDC | micro-USDC | `initialize`, `test-money` only | Rizki before M4 | 0 to 10,000,000 USDC; 0 on the mainnet build | `[memo 1.2]` |
| `faucet_amount` / `faucet_cooldown_s` | 100 USDC / 86,400 | | Config, `test-money` | admin | 1 to 10,000 USDC / 3,600 to 604,800 | `[memo 1.6]` |
| band `u` | 5% | | Worker | code constant, M1 vectors | | `[memo 1.3]` |
| Lazer `delta` | 5 bp | | Worker | code constant | | `[memo 1.3]` |
| conf floor in `delta` | 5 bp | | Worker | code constant | | parameter, default 5 bp |
| lazy post threshold | 45 s | s | Worker | code constant | | `[memo 1.7]` |
| caches: spot / Deribit / market response / history | 1 s / 15 s / 2 s / 5 min, isolate memory and Cache API, never KV | | Worker | code constants | | `[memo 1.7]` `[CF]` |
| KV TTLs: fit, post / claim / rl / lock | 90 d / 30 d / 2 d / 60 s | | Worker | code constants | >= 60 s | `[CF]` |
| send budgets | 20 sends and 0.05 SOL per wallet per day, 60 per IP, 0.5 SOL global per day | | Worker vars | Rizki via `wrangler secret`/vars | | `[C 14]` |
| floats | deployer 3.5 SOL, fee payer 6 SOL, crank 1 SOL | | Rizki's wallets | Rizki | | `[C 14]` `[I]` on program size |
| refuse-to-post | 6 two-sided, 1.5 vp rmse, band inside quotes, SVI only, snapshot <= 60 s | | Worker | code constants | | `[smile G6]` |
| ladder step set | {100, 250, 500, 1000, 2500} USD, `>= S sigma sqrt(tau) / 8`, centred | | program check, Worker chooses | code constant | | `[memo 1.1]` `[C 7]` |
| token symbol / name / decimals | `LEAN` / `lean paper` / 6 | | `initialize` | Rizki before M3 | | parameter, default LEAN |
| accent colour | `#8f5306` | | app CSS | Rizki at the M5 sketch | | `[memo 1.8]` |
| Cloudflare account | personal `0a547f88f72555c1912b4f1b38471de6` | | `wrangler.toml`, `bin/cf personal` | Rizki | | `[R 4]` |
| Worker / Pages names | `leanpaper-api` / `leanpaper` | | `wrangler.toml` | Rizki | | parameter, defaults |

## 10. Questions for Rizki (answer "go" to take every recommendation; nothing in M1 to M3 waits on them except where noted)

1. **Mint basis.** Keep `b = carve + band_edge` (your stated rule: a lone loser pays exactly `1 / rate` of that position's fees per token; under the model the expected cost of 1,000 LEAN runs $1.08 in the wings to $4.73 deep in the money, 4.4x, so wing tickets are the cheapest farm), or switch to `(carve + band_edge) x 1e6 / (1e6 - p_side_ppm)` (spread $0.59 to $0.97, 1.6x; computable on chain from the stored `p_side_ppm`), or the memo's `band_edge x 1e6 / (1e6 - p_side_ppm)` ($1.09 to $1.25) `[C 11]`. **Recommended: keep `carve + band_edge`.** The per-loser property is exact and the mint stays the fees the house actually kept; the wing discount is 17% against the ATM ticket, and a farmer there carries the same model error the forward log must measure anyway. Decides one line of `open_position` in M2; M1 ships all three as functions.
2. **Utilisation premium.** Ship with `mu_ppm = 0` (the price is `p_side + w`, exactly the copied schedule plus the two named risk terms), or enable the memo's 4% as adjustment (e) and name it in the (i) sheet and How item 2. **Recommended: 0 on devnet**, decide with the forward log at the mainnet gate: the caps alone carry the solvency argument, and the premium's only job is to make a crowded side dearer before it is refused.
3. **Pool cap `l_star`.** 105,000 USDC (Papertrade's 5% ratio, the same rule as `h_flat` and `s_p`; raise only, so it can go up later) or revision 1's 250,000 (2.5x the seed, lets the pool grow before stakers see equity). **Recommended: 105,000**, because a raise-only parameter should start at the rule-derived value.
4. **Devnet SOL and floats.** About 10.5 SOL in total (deployer 3.5, fee payer 6, crank 1) at a 0.5 SOL/day global send budget `[C 14]`. Halving the budget halves the fee payer float. **Recommended: 0.5 SOL/day and the floats as sized.**

## 11. Revision 2 changes (checker items, 2026-10-17)

Blocking: (1) per-position win fee is `ceil`, the aggregate stays `floor`, `Expiry.owed` added and decremented per claim, residual to `e` at `close_expiry` (2.3, 4.2, 4.4, 5.2, I13); (2) the carve is reserved: `exposure = max(0, max_i (liab[i] + ceil(c_loss x (premiums - win_stake[i]) / 1e6)) - premiums)`, I3 and the proof updated (2.1, 2.3, 2.4); (3) `e_ref = min(e, l_star)` everywhere, sweep only `e - max(l_star, r)`, deposit-above-cap stated on How (2.1, 2.3, 2.4, 4.6, 7.9); (4) U256 for `amount x acc` and `(amount + carry) << 64`, `distribute` never reverts, I10 test at `staked_total = 1` (4.6, 5.3); (5) `min_payout` compared with the net amount on chain and in `pricing.ts` (3.3, 7.3, 7.10); (6) `f_win_ppm`, `c_loss_ppm`, `settle_grace_s` snapshotted into Expiry at create (1.2, 2.1, 5.1, 5.2, I14); (7) `record_settle_print` requires `clock <= T + settle_window_s`, record and void disjoint, M6 check rewritten (1.2, 5.2, 8); (8) `record_conf` added, Expiry 3,304 B at 0.01743 SOL (5.1); (9) `Claimed` event, KV `claim:{owner}:{seq}` and `claim:{position}`, signature backfill, routes listed (4.4, 6.1, 6.2, 7.5, 7.6); (10) sub-minute caches in isolate memory and the Cache API, KV only for log, claims, counters and lock, monthly writes counted (6.1, 6.2); (11) `mu_ppm` default 0, caps restated without it, question 2 (2.2, 4.1, 9, 10); (12) the neutrality claim deleted, the spread stated, question 1 (4.3, 10).

Minor: inputs of the 3.3 example stated and the real-smile line added; `[C]` points at `vectors/spec_numbers.py`; `Max $278.62` in 7.2, 7.4, 7.10; the over-max state without red; the (i) sheet names the open-time price age; 7.5 copy per settle mode with the real publish time; `User.n_open` dropped; `claim_rewards` syncs first, `Stake.rent_payer` added, `User` rent stated as a permanent house cost; `Pool.n_live_expiries` proves the `withdraw_lp` list; numeric bounds on `s_p`, `h_flat`, `l_star`, `faucet_amount`, `seed_amount`; the seed is minted by `initialize` under `test-money`; I8's lower bound carries `ceil(B_e / 2^32)`; 2.2 says the checks run on `Y0` and `bucket_side[j]` is the pre-add value; 4.1 names the clock move as adjustment (c); `l_star` follows the Papertrade ratio rule; floats sized in 6.3 and 8; `/api/quote` and the slider mirror the envelope and ladder checks; `/api/house` falls back to `getSignaturesForAddress`; the M4 429 check reads "sends 21 to 30".

Sources read in full for this spec: the memo; `spike/M0-DECISION.md`; `lane-papertrade.md`; `lane-hunch.md` sections 2, 3, 5; `lane-math.md` section 4 (and 6, 7 for the Q32 code and the liab array); `spike/smile/REPORT.md` and `SPEC.md`; `spike/anchor/REPORT.md`; `spike/push/REPORT.md` sections 1 to 6; `proposal-user.md` sections 3 to 5; `proposal-mechanism.md` sections 3 and 6.3 to 6.4; `lane-conventions.md` sections 1 to 4, 6; `lane-stack.md` sections 5, 6; `ui-craft/SKILL.md` steps 2 to 5; `~/projects/par/CLAUDE.md`; the checker's four scripts and its report.
