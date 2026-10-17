# Smile fit spec (M0 prototype, `smile.py`)

Input: Deribit `get_book_summary_by_currency?currency=BTC&kind=option` + `get_instruments` + `get_index_price?index_name=btc_usd`, all keyless. One snapshot per curve post.

## Method
1. Group by expiry tag (`6NOV26`, `17OCT26`, expiry from `expiration_timestamp`, always 08:00 UTC). Keep expiries with 0 < days <= 8, plus the named extra one (`6NOV26`).
2. F = median `underlying_price` over that expiry's rows (Deribit's per-expiry forward, r = 0; `interest_rate` is 0 in the feed). T = (expiry - fetch time) / 365 days.
3. One point per strike from the OTM leg (put if K < F, call otherwise). y = `mark_iv`/100 (NOT inverted from `mark_price`: see failure modes). x = k = ln(K/F).
4. Weight = 1/err^2. err = half the bid-ask IV width (bid and ask inverted with Black-76, floor 0.5 vol pt); 5 vol pts if one side of the book is empty or the quote is 0.
5. Fit raw SVI, w(k) = a + b (rho (k-m) + sqrt((k-m)^2 + s^2)), IV = sqrt(w/T). Pure-Python Nelder-Mead on (a, ln b, atanh rho, m, ln s), 24 starts (rho in {-0.5,-0.1,0.3} x s in {0.005,0.02,0.05,0.2} x m in {0,-0.05}), two NM passes each. Penalties: w >= 0 everywhere (`a + b s sqrt(1-rho^2) >= 0`), Lee moment bound `b (1+|rho|) <= 2`, `s >= 1e-4`.
6. One trimming round: drop up to 15 percent of points whose residual exceeds max(1 vol pt, 3 x median |residual|), refit. Reported rmse is against ALL points.
7. Fallbacks by number of distinct strikes: >= 6 SVI, 4-5 weighted quadratic in k (linear continuation with the edge slope outside the data), < 4 flat.
8. On the ladder K_j = base + 500 j, j = 0..63, base = round(0.8 x index / 500) x 500 (65,000 today):
   `sigma = smile(k)`, `dsigma/dK = (smile(k+h) - smile(k-h)) / (2h) / K` with h = 2e-5 (central difference on whatever model; exact enough: it matches -dC/dK of the fitted call price to <= 1e-7 for expiries >= 1 day),
   `naive = N(d2)`, `skew = -F phi(d1) sqrt(T) dsigma/dK`, `p = naive + skew` = P(S_T >= K).
9. Memo price: `w` = half the (max - min) of p over sigma scaled by {0.95, 1, 1.05} (dsigma/dK scaled with it); `lag = phi(d2) x 5e-4 / (sigma sqrt T)`; `q_side = (p_side + w + lag)(1.02)`; Above uses p, Below uses 1-p; payout per $10 = 10/q; fee = 10 - (10/q) p_side.
10. Listing: 0.08 <= p <= 0.92.

## Guards added (all in `ladder_for`, `fit_smile`, `main`)
- G1 skew clamp: `|skew| <= 0.20` absolute probability.
- G2 `p` clipped to [0,1] before anything else.
- G3 monotone `p` in K: pool-adjacent-violators (least-squares isotonic, non-increasing) over the 64 clipped values.
- G4 sigma clamped to [5%, 300%]; quadratic fallback only if its curvature > -2.
- G5 outlier trim (step 6).
- G6 refuse to post (`post_ok = false`) if: fewer than 6 two-sided quotes, weighted rmse > 1.5 vol pts, any 8-92 percent strike outside the quoted strike range, or the fit fell back from SVI. Today: 17OCT26 refused (2 two-sided quotes, rmse 4.6 vp), the other five pass.
- Not added but required in M1: q clamp (q > 1 for deep ITM, q -> 0 in the tails give payout -> infinity; the 8-92 percent listing band makes these unreachable, keep it as a hard on-chain check), cap on `w`.

## Failure modes seen (numbers in REPORT.md)
- Few quotes: 4 strikes (quadratic) moves p by up to 1.6 pt, 2 strikes (flat) by 4.5 pt, vs the 18-strike SVI on 6NOV26.
- Last hours before expiry: 17OCT26 (2.3 h): 28 of 30 points have no two-sided book, marks are plateaus, SVI collapses to the s = 1e-4 bound, rmse 4.6 vp.
- Short tenors (<= 1 day): the smile is a sharp V; the vertex location (m) drives p within +-8 pts near the money and the sign of the skew term flips across it (18OCT26 at-the-money skew is -0.55 pt, 19OCT26 +3.3 pt).
- Slope noise: an IV residual of 0.1 vp between neighbouring strikes is about 0.6 pt of p at 20 days, 1000 USD apart. One wrong mark of 6-8 vp in the steep wing moved p by up to 7 pt before the trim (0.04 pt after).
- Wing extrapolation: SVI is linear in w beyond the data. 6NOV26 (data 70k-95k): fitted vs Derive IV at 100k 40.3 vs 39.4, at 65k 57.5 vs 57.4, at 120k 52 vs 49, at 130k 57.6 vs 49.3. Short expiries: Derive holds its last IV flat beyond the quoted strikes (e.g. 18OCT26 33.1 percent from 85k up) while the SVI extrapolation climbs (18OCT26 at 100k: 62 percent); neither is verified, both are unlisted.
- Arbitrage: negative butterfly density on the fitted call curve: 0 of 119 grid points on all six expiries; p non-monotone: 0 strikes on live fits. Both guards fire only on synthetic bad inputs (a 6 vp bump fires the clamp 5 times and PAVA 6 times).
- Marks vs prices: Deribit `mark_price` is rounded to its tick (0.0001 to 0.0005 BTC, 8 to 40 USD), so IV inverted from `mark_price x underlying` differs from `mark_iv` by up to 20 vp at 1.1 d and 130 vp at 2.3 h (max 1.7 vp at 2-3 d, 0.4 at 6 d, 0.008 at 20 d). Fit `mark_iv`.
