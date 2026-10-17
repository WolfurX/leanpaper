# Lane SMILE PROTOTYPE AND HUNCH CHECK: report (2026-10-17, snapshot 05:41 UTC, index 81,472.82)

Files in this directory: `smile.py` (pure Python 3.14, no numpy/scipy on this box), `SPEC.md` (fit method, guards, failure modes), `curves-2026-10-17.json` (fits, 64-strike ladders, test vectors, Derive comparison, Hunch check, guard stress tests), `snapshot-2026-10-17.json` (trimmed Deribit snapshot, the six expiries only), `run-output.txt` (full stdout, all 64 rows per expiry). No key or token was used: every endpoint here is keyless. No chain work.

## What I ran
- `python3 -I /home/rizki/projects/leanpaper/spike/smile/smile.py --rows > run-output.txt` (about 10 s; 5 HTTP calls to Deribit, 6 POSTs to Derive, 1 GET to Hunch). Endpoints: `GET https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option`, `.../get_instruments?currency=BTC&kind=option`, `.../get_index_price?index_name=btc_usd`; `POST https://api.derive.xyz/v3/public/get_tickers {"instrument_type":"option","currency":"BTC","expiry_date":"YYYYMMDD"}`; `GET https://www.hunch.cool/api/market/chain?currency=BTC&network=mainnet` (public, the same adapter Hunch's front end reads; used only to replay its displayed numbers).
- Offline replay: `python3 -I smile.py --snapshot snapshot-2026-10-17.json --out <dir>` reproduces every ladder value bit for bit (max difference 0). The Derive and Hunch sections are always live.
- Throwaway debug scripts (fit residuals on 17OCT26, mark_price vs mark_iv inversion) were in the session scratchpad, not here.

## Data shape (VERIFIED)
Deribit lists 944 BTC options. Expiries within 8 days of fetch: 17OCT26 (2.3 h away), 18OCT26 (1.10 d), 19OCT26 (2.10 d), 20OCT26 (3.10 d), 23OCT26 (6.10 d). Plus 6NOV26 (20.10 d). Quoted strike ranges: 74k-94k, 72k-94k, 71k-91k, 72k-92k, 70k-105k, 70k-95k. 6NOV26 has only 18 strikes (36 instruments) and NO 100,000 or 65,000, so those two Hunch lines are extrapolated on our side. Every strike with p in the 8-92 percent listing band is inside the quoted range on every expiry (0 outside).
`mark_iv` is identical for the call and the put of a strike (Deribit's own smile), so fits use the OTM leg's `mark_iv`.

## 1. Smile fits (VERIFIED, run-output.txt)
| expiry | days | model | strikes / two-sided | trimmed | weighted rmse vs marks | fit inside bid-ask | post_ok | listed 8-92% |
|---|---|---|---|---|---|---|---|---|
| 17OCT26 | 0.096 | svi (degenerate, s at 1e-4 bound) | 30 / 2 | 0 | 4.60 vp | 2/2 | NO (2 two-sided, rmse > 1.5) | 1 |
| 18OCT26 | 1.096 | svi | 32 / 15 | 3 | 1.15 vp | 12/15 | yes | 4 |
| 19OCT26 | 2.096 | svi | 28 / 24 | 4 | 0.66 vp | 24/24 | yes | 7 |
| 20OCT26 | 3.096 | svi | 29 / 25 | 4 | 0.35 vp | 25/25 | yes | 11 |
| 23OCT26 | 6.096 | svi | 24 / 20 | 3 | 0.63 vp | 19/20 | yes | 17 |
| 6NOV26 | 20.096 | svi | 18 / 18 | 0 | 0.08 vp | 18/18 | yes | 37 |

Checks on the closed form (VERIFIED):
- Formula vs numerical -dC/dK of the fitted Black-76 call price (0.5 USD step): max |difference| 9e-8 (18OCT26), 3e-9, 2e-9, 6e-10, 2e-10 on the other four live expiries; 3e-4 on the degenerate 17OCT26 fit. So `N(d2) - F phi(d1) sqrt(T) dsigma/dK` with the central-difference slope is implemented correctly.
- Independent check in price space: p from Deribit call-mark spreads of adjacent strikes (market) vs the same spread of the fitted call prices. Example 19OCT26 around 81,000 (F 81,527): market spreads 80,500-81,000 = 75.80 percent, 81,000-81,500 = 62.55 percent, so about 69 percent at 81,000; smile-correct ladder value 69.1, naive N(d2) 63.2. Naive is 6 points low there. Mean |fit - market| over adjacent pairs: 0.34-0.59 pt, max 1.5-2.6 pt (these pairs are 500-1000 USD wide, so an IV residual of 0.1 vp is about 0.6 pt).
- Negative butterfly density on the fitted curves: 0 of 119 grid points, all six expiries. Live fits never triggered the skew clamp or the monotone fix (0 and 0).

## 2. Smile-correct vs naive (VERIFIED, ladder base 65,000, step 500, 65,000..96,500)
Difference p_smile - N(d2) at sigma(K) at the ladder strike nearest F (F = forward):
| expiry | K | naive | smile | diff | max abs diff on listed strikes | w + lag at that K |
|---|---|---|---|---|---|---|
| 18OCT26 | 81,500 | 50.09 | 49.54 | -0.55 | 7.9 pt | 2.32 pt |
| 19OCT26 | 81,500 | 50.30 | 53.57 | +3.27 | 7.7 pt | 1.22 pt |
| 20OCT26 | 81,500 | 50.31 | 53.84 | +3.52 | 6.7 pt | 0.92 pt |
| 23OCT26 | 81,500 | 50.33 | 53.97 | +3.65 | 6.7 pt | 0.60 pt |
| 6NOV26 | 82,000 | 47.01 | 49.56 | +2.55 | 5.8 pt | 0.35 pt |
The memo's "2 to 4 points off near the money" holds at the money. Off the money it is larger: on the 23OCT26 ladder at 80,000 naive 67.49 vs smile 73.67 (+6.19); at 87,000 6.03 vs 4.23 (-1.80). The sign flips at the forward-ish strike: low strikes (puts expensive) gain probability, high strikes lose it.

Full 64-row ladders (K, sigma, dsigma/dK, naive, skew term, p, difference, w, lag, q, payout per $10, fee) for every expiry are in `run-output.txt` and in the JSON.

## 3. Memo prices (formula as given; VERIFIED computation)
`q = (p_side + w + lag)(1 + 2%)`, w = half the p range over sigma x (0.95, 1, 1.05) with dsigma/dK scaled, lag = phi(d2) x 5 bp / (sigma sqrt T), payout per $10 = 10/q, fee = 10 - payout x p_side. Examples, 23OCT26 (6.10 d, F 81,588), real smile:
| K | p (Above) | w+lag | Above q | pays per $10 | fee | Below q | pays per $10 | fee |
|---|---|---|---|---|---|---|---|---|
| 80,000 | 73.67% | 0.95pt | 0.7611 | $13.14 | $0.32 | 0.2782 | $35.94 | $0.54 |
| 82,000 | 46.53% | 0.86pt | 0.4834 | $20.69 | $0.37 | 0.5542 | $18.05 | $0.35 |
| 84,000 | 20.50% | 1.38pt | 0.2232 | $44.81 | $0.81 | 0.8249 | $12.12 | $0.36 |
| 87,000 | 4.23% | 0.74pt | 0.0507 | $197.32 | $1.66 | 0.9845 | $10.16 | $0.27 |
Note vs the memo's illustrative table: "Above 87,000" was 8.3 percent on a flat 37 vol; with the real smile it is 4.2 percent and falls outside the 8-92 listing band. Fees across listed Above strikes: 2.4-18.4 percent of stake depending on expiry and strike (3 to 4 percent near a 50 percent chance at 3-6 days, 12-14 percent at the 8 percent edge, up to 18 percent at 1 day).
6NOV26 is outside the v1 window (> 8 days); its prices are in the JSON for the Hunch comparison only.

## 4. Hunch reproduction (VERIFIED against its shipped code and a live replay)
Hunch's source (lane-hunch) shows the instrument; today's numbers confirm it. Derive marks now (USD per BTC): C82000 = 2582, C100000 = 42, P82000 = 2839, P65000 = 178 (index 81,471, A = 82,000 = nearest listed strike to spot).

Above 100,000, displayed: 1 percent, 7.0x, $100 earns $597:
| candidate | price (% of max) | pays | $100 earns |
|---|---|---|---|
| vertical call spread long C82000 short C100000 at Derive marks | 14.111 | 7.09x | $609 |
| same x 1.0025 (builder fee) | 14.146 | 7.07x | $607 |
| Hunch's own model replayed on its own live chain (spot 81,488, 05:41 UTC) | 14.292 (14.256 raw) | 7.00x | $600 |
| vanilla C82000 (payoff at S_T = 100k per $ premium) | 14.344 | 6.97x | $597 |
| call spread 100k-105k as binary proxy | 0.540 | 185x | $18,419 |
| call spread 95k-100k as binary proxy | 1.820 | 55x | $5,395 |
| true binary at N(d2), Derive IV 39.39 percent | 1.296 | 77x | $7,615 |
Below 65,000, displayed: 5 percent, 6.4x, $537:
| candidate | price | pays | $100 earns |
|---|---|---|---|
| vertical put spread long P82000 short P65000 at marks | 15.653 | 6.39x | $539 |
| same x 1.0025 | 15.692 | 6.37x | $537 |
| Hunch's own model replay | 15.604 | 6.41x | $541 |
| vanilla P82000 | 16.700 | 5.99x | $499 |
| put spread 65k-60k as binary proxy | 1.360 | 74x | $7,253 |
| put spread 70k-65k as binary proxy | 2.960 | 34x | $3,278 |
| true binary at N(d2), Derive IV 57.44 percent | 5.123 | 19.5x | $1,852 |

Answer. Instrument: a debit vertical spread on the same Derive expiry, long the listed strike nearest spot (82,000, call for Above, put for Below), short the chosen strike, equal size. Margin: Derive mark price plus 0.25 percent (the builder fee), no other markup on the displayed number; Hunch's local SVI model lands within +1.0 percent (Above) and -0.6 percent (Below) of the marks, which is the whole residual (the lane screenshots were 2-4 hours earlier at different marks: $596-$600 observed for the same line). The shown chance is plain N(d2) at Derive's IV at K (1.30 and 5.12 percent today, shown as 1 and 5). It is NOT a vanilla: vanilla matches the Above line (6.97x, $597) by coincidence because the short 100k leg is worth only 0.3 percent of the width, but misses the Below line by 0.4x and $38. It is NOT a call spread to the next listed strike and NOT a binary: those are 55x to 185x and 20x to 77x.

What this means for lean paper:
- Hunch's "pays 7.0x" next to "1 percent chance" is a ramp product, not a cliff. Our binary on the same line pays about 77x (q 0.0130, $10 returns $771, fee $2.32) and is not comparable.
- Hunch's downside "5 percent chance" is the naive number. Smile-correct P(S_T < 65,000) is 1.85 percent on our fit (naive on our fit 5.12 percent; Derive-mark put spread 60k/70k, an upper bound for the 65k point in a convex tail, 2.16 percent). Upside 100k: 1.00 percent smile vs 1.30-1.47 naive, Derive-mark call spread 95k/105k 1.18 percent. So a skew-blind quote overstates the 65k put chance by about 2.5x; the memo's smile-correct fix matters most in the wings of long tenors.
- Our extrapolated wing at 6NOV26: fitted IV 40.3 percent at 100k and 57.5 percent at 65k vs Derive's own 39.4 and 57.4 (within 1 vp), so the SVI extrapolation of Deribit's 70k-95k data reproduced Derive's far-wing marks on that expiry.

## 5. Derive v3 vs Deribit (VERIFIED)
Derive `get_tickers` is keyless and answered for all six expiry dates (17-26 strikes each). Compare `option_pricing.i` (mark IV) to Deribit `mark_iv` at the same strikes (Derive's forward is 25-65 USD below Deribit's on every expiry, e.g. 6NOV26 81,742 vs 81,772; same-strike IVs are compared, not same-moneyness).
| expiry | within +-3% of F: mean / max abs diff (vp) | within +-5%: mean / max | verdict (1 vp) |
|---|---|---|---|
| 17OCT26 | 2.56 / 6.07 | 7.39 / 20.18 | fails: Derive IV is a flat 20-28 percent clamp with no book |
| 18OCT26 | 0.21 / 0.47 | 1.16 / 6.67 | ok within +-3%; the 6.67 is K = 78,000 where Derive holds a flat 35.7 percent |
| 19OCT26 | 0.34 / 0.67 | 0.44 / 1.00 | ok (1.00 at the edge) |
| 20OCT26 | 0.21 / 0.36 | 0.26 / 0.58 | ok |
| 23OCT26 | 0.31 / 0.59 | 0.22 / 0.59 | ok |
| 6NOV26 | 0.13 / 0.18 | 0.11 / 0.18 | ok |
So yes within 1 vol point near the money (+-3%) for every expiry of 1 day or more, and within +-5% for all but 18OCT26's stale strike. Beyond +-10% they diverge where Derive has no quotes: it holds the last IV flat (18OCT26: 33.1 percent from 85k up) while our SVI extrapolation keeps rising (about 62 percent at 100k); on 6NOV26 where Derive has real quotes the two agree to 1-3 vp out to 120k. Derive is a usable second source for >= 1 day expiries at the money; it is not for wings or the last day.
Derive `bi`/`ai` of 0 mean no quote, and `i` is then a model value.

## 6. Guards under stress (VERIFIED, synthetic perturbations of 6NOV26)
max |dp| = largest change in p on strikes the baseline lists, vs the 18-strike SVI baseline.
| case | model | max abs dp | clamp / monotone-fix / p outside [0,1] |
|---|---|---|---|
| 6 strikes | svi | 0.14 pt | 0 / 0 / 0 |
| 4 strikes | quad | 1.57 pt | 0 / 0 / 0 |
| 2 strikes | flat | 4.46 pt | 0 / 0 / 0 |
| one mark +8 vp wrong at 88,000 | svi | 0.07 pt | 0 / 0 / 0 |
| one mark +8 vp wrong at 82,000 | svi | 0.02 pt | 0 / 0 / 0 |
| one mark -6 vp wrong at 78,000 | svi | 0.04 pt | 0 / 0 / 0 |
| hand-made concave quadratic | quad | 9.20 pt | 0 / 0 / 0 |
| SVI plus 6 vp bump at k = +3% | svi+bump | 7.52 pt | 5 / 6 / 0 |
Before the trim step existed the -6 vp case moved p by 7.06 pt and the +8 vp at 82,000 case produced a p outside [0,1]. The trim is what handles single bad marks; the clamp and PAVA only matter when the fitted curve is itself non-smooth.

## INFERRED, not verified
- That Deribit's `mark_iv` is the right price source for a venue that wants to match tradable options: I verified it is smooth and consistent with two-sided quotes (fit inside bid-ask 12/15 to 25/25 on live expiries), not that it is what a hedger could trade.
- That 5 vol percent band and 5 bp lag are the right sizes: only the arithmetic was run. For scale the fit's own error (0.1 to 1.1 vp) is smaller than the 5 percent band (1.8 vp at 36 vol).
- The SVI wing extrapolation beyond the quoted range for expiries under 6 days is unverified (Derive is flat there, not a reference).
- Each snapshot is one moment (05:36 to 05:41 UTC); no time-series stability of the fit was measured.

## Pitfalls for M1
1. Fit `mark_iv`, not `mark_price x underlying`: marks are rounded to a 0.0001-0.0005 BTC tick, so inverted IV differs from `mark_iv` by up to 20 vp at 1 d, 130 vp at 2.3 h, 1.7 vp at 2-3 d, 0.4 vp at 6 d, 0.008 vp at 20 d.
2. Expiries under about 1.1 days: the smile is a sharp V and p near the money depends on where the fitted vertex sits (18OCT26 skew term at 81,500: -0.55 pt; 19OCT26: +3.3 pt; max |smile - naive| on listed strikes 7.9 pt). 17OCT26 at 2.3 h cannot be fitted (2 two-sided quotes of 30): the refuse-to-post rule must exist. The memo's 1 h entry close sits inside this regime; the listing band leaves 1 listed strike at 2.3 h.
3. A 0.1 vp IV residual between neighbouring strikes is 0.6 pt of p at 20 days (1000 USD apart), more at shorter tenors; w covers it at ATM (0.35-2.3 pt) but the fit residual should be monitored in the forward log.
4. q exceeds 1 on the deep in-the-money side and goes to 0 in the tails; payout 10/q then explodes. The 8-92 percent band prevents both; keep it as an on-chain check, not only a UI filter.
5. Deribit instrument names are `6NOV26` (no zero pad) and `17OCT26`; expiry from `expiration_timestamp`, always 08:00 UTC; `underlying_price` is per-expiry forward and varies by 0.1 USD within an expiry (median used); index from `get_index_price`. Kept r = 0 (Deribit `interest_rate` is 0); Derive uses df 0.996 on its prices, irrelevant for IV comparisons.
6. Ladder base: I used round(0.8 x index / 500) x 500 = 65,000 (the task's step 500 for every expiry; the memo's own step rule would give 1,000 at 20 d and 100-250 near expiry). The 64 strikes reach only 96,500, which is below the 100,000 Hunch line.
7. The whole script (six fits with 24 Nelder-Mead starts each, ten stress fits) used 3.4 s of CPU; a TypeScript port on the Worker (cron or lazy) needs the same Nelder-Mead and PAVA; test against `curves-2026-10-17.json` (`ladder[*].sigma, dsig_dK, naive, skew_raw, p_raw, p, w, lag, q_*`, `info.F`, `info.T_years`) which carries the exact floating-point inputs and outputs.
8. Single-digit-vp disagreements between Derive and Deribit are normal at the money; do not treat Derive as a tie-breaker in the wings (it is a flat clamp there).
