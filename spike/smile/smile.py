#!/usr/bin/env python3 -I
"""Lean paper M0 smile prototype and Hunch check. Pure Python 3 (no numpy), run: python3 -I smile.py

What it does
  1. Fetch Deribit BTC option book summary + instruments (keyless), or load --snapshot.
  2. Per expiry (all within 8 days, plus 6NOV26): fit a smile sigma(k), k = ln(K/F), from the
     OTM leg of every strike (raw SVI, quadratic or flat fallback), weighted by quote quality.
  3. On the 64-strike ladder (step 500, base = 0.8 x spot rounded to 500): smile-correct digital
       P(S_T >= K) = N(d2) - F phi(d1) sqrt(T) dsigma/dK       (r = 0, Deribit forward)
     versus naive N(d2) at sigma(K); print both and the difference.
  4. Memo price: q = (p_side + w + lag)(1 + m), w = half the p-range over sigma x (1 +/- 5%),
     lag = phi(d2) x 5bp / (sigma sqrt T), m = 2%; payout per $10 and fee in dollars.
  5. Hunch reproduction check against Derive tickers (Derive v3, same source Hunch uses).
  6. Derive vs Deribit IV agreement.
  7. Save curves-<date>.json (+ snapshot-<date>.json) next to this file.
"""
import json, math, sys, os, time, datetime, argparse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
UA = {"User-Agent": "leanpaper-m0/1", "Content-Type": "application/json"}
MONTHS = {m: i + 1 for i, m in enumerate("JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split())}
YEAR_S = 365.0 * 86400.0

# ---- parameters from the memo ----
STEP = 500.0
NSTRIKE = 64
BASE_FRAC = 0.8
U_BAND = 0.05      # vol band half-width (relative)
LAG_BP = 5e-4      # 5 bp
M_MARGIN = 0.02
LIST_LO, LIST_HI = 0.08, 0.92
# ---- guards added here ----
SKEW_CLAMP = 0.20          # |skew term| <= 0.20 probability points (absolute)
MIN_SIGMA, MAX_SIGMA = 0.05, 3.0
MIN_POINTS_SVI = 6         # fewer distinct strikes -> quadratic (>=4) -> flat
MIN_TWO_SIDED = 6          # curve is refused (not posted) with fewer two-sided quotes
MAX_RMSE_VP = 1.5          # ... or a weighted fit error above this many vol points


# ---------------------------------------------------------------- math
def N(x):
    return 0.5 * math.erfc(-x / math.sqrt(2.0))


def phi(x):
    return math.exp(-0.5 * x * x) / math.sqrt(2.0 * math.pi)


def b76(F, K, T, s, call):
    if T <= 0 or s <= 0:
        return max(F - K, 0.0) if call else max(K - F, 0.0)
    v = s * math.sqrt(T)
    d1 = (math.log(F / K) + 0.5 * v * v) / v
    d2 = d1 - v
    return F * N(d1) - K * N(d2) if call else K * N(-d2) - F * N(-d1)


def iv_from_price(price, F, K, T, call):
    """Bisection on Black-76 (r=0). Returns None if price outside no-arb bounds."""
    intr = max(F - K, 0.0) if call else max(K - F, 0.0)
    if price <= intr + 1e-9 or price >= (F if call else K):
        return None
    lo, hi = 1e-4, 8.0
    for _ in range(80):
        mid = 0.5 * (lo + hi)
        if b76(F, K, T, mid, call) < price:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def digital(F, K, T, s, ds):
    """Return (naive N(d2), skew term, d1, d2). skew = -F phi(d1) sqrt(T) dsigma/dK (unclamped)."""
    v = s * math.sqrt(T)
    d1 = (math.log(F / K) + 0.5 * v * v) / v
    d2 = d1 - v
    return N(d2), -F * phi(d1) * math.sqrt(T) * ds, d1, d2


# ---------------------------------------------------------------- Nelder-Mead
def nelder_mead(f, x0, step, iters=600, tol=1e-12):
    n = len(x0)
    pts = [list(x0)]
    for i in range(n):
        p = list(x0)
        p[i] += step[i]
        pts.append(p)
    vals = [f(p) for p in pts]
    for _ in range(iters):
        order = sorted(range(n + 1), key=lambda i: vals[i])
        pts = [pts[i] for i in order]
        vals = [vals[i] for i in order]
        if abs(vals[-1] - vals[0]) < tol * (1 + abs(vals[0])):
            break
        c = [sum(pts[i][j] for i in range(n)) / n for j in range(n)]
        xr = [c[j] + (c[j] - pts[-1][j]) for j in range(n)]
        fr = f(xr)
        if fr < vals[0]:
            xe = [c[j] + 2 * (c[j] - pts[-1][j]) for j in range(n)]
            fe = f(xe)
            pts[-1], vals[-1] = (xe, fe) if fe < fr else (xr, fr)
        elif fr < vals[-2]:
            pts[-1], vals[-1] = xr, fr
        else:
            xc = [c[j] + 0.5 * (pts[-1][j] - c[j]) for j in range(n)]
            fc = f(xc)
            if fc < vals[-1]:
                pts[-1], vals[-1] = xc, fc
            else:
                for i in range(1, n + 1):
                    pts[i] = [pts[0][j] + 0.5 * (pts[i][j] - pts[0][j]) for j in range(n)]
                    vals[i] = f(pts[i])
    i = min(range(n + 1), key=lambda i: vals[i])
    return pts[i], vals[i]


# ---------------------------------------------------------------- smile models
class Smile:
    """sigma(k) with k = ln(K/F). kind in svi | quad | flat."""

    def __init__(self, kind, params, T, kmin, kmax):
        self.kind, self.p, self.T, self.kmin, self.kmax = kind, params, T, kmin, kmax

    def _raw(self, k):
        p = self.p
        if self.kind == "svi":
            a, b, rho, m, s = p
            w = a + b * (rho * (k - m) + math.sqrt((k - m) ** 2 + s * s))
            return math.sqrt(max(w, 1e-12) / self.T)
        if self.kind == "quad":
            c0, c1, c2 = p
            return c0 + c1 * k + c2 * k * k
        return p[0]

    def iv(self, k):
        if self.kind == "quad":
            # quadratic is only trusted inside the data range; outside, continue linearly with the edge slope
            if k < self.kmin:
                h = 1e-5
                e = self._raw(self.kmin)
                sl = (self._raw(self.kmin + h) - self._raw(self.kmin - h)) / (2 * h)
                return min(max(e + sl * (k - self.kmin), MIN_SIGMA), MAX_SIGMA)
            if k > self.kmax:
                h = 1e-5
                e = self._raw(self.kmax)
                sl = (self._raw(self.kmax + h) - self._raw(self.kmax - h)) / (2 * h)
                return min(max(e + sl * (k - self.kmax), MIN_SIGMA), MAX_SIGMA)
        return min(max(self._raw(k), MIN_SIGMA), MAX_SIGMA)

    def dsig_dk(self, k, h=2e-5):
        return (self.iv(k + h) - self.iv(k - h)) / (2 * h)


def fit_smile(pts, T, trim=True):
    """pts: list of dict(k, iv, wt). Returns (Smile, info). One round of outlier trimming: points whose residual
    exceeds max(1.0 vol pt, 3 x median |residual|) are dropped (at most 15 percent of the points) and the smile refit."""
    sm, info = _fit_smile(pts, T)
    info["trimmed"] = 0
    if trim and info["model"] == "svi":
        res = sorted(((abs(sm.iv(p["k"]) - p["iv"]), i) for i, p in enumerate(pts)), reverse=True)
        med = sorted(r for r, _ in res)[len(res) // 2]
        thr = max(0.01, 3 * med)
        drop = {i for r, i in res[: max(1, int(0.15 * len(pts)))] if r > thr}
        if drop:
            keep = [p for i, p in enumerate(pts) if i not in drop]
            sm2, info2 = _fit_smile(keep, T)
            info2["trimmed"] = len(drop)
            info2["n"] = info["n"]
            # report the error against ALL points so a trimmed outlier still shows up in the rmse
            wsum = sum(p["wt"] for p in pts)
            info2["rmse_vol_pts"] = 100 * math.sqrt(sum(p["wt"] * (sm2.iv(p["k"]) - p["iv"]) ** 2 for p in pts) / wsum)
            return sm2, info2
    return sm, info


def _fit_smile(pts, T):
    pts = sorted(pts, key=lambda p: p["k"])
    n = len(pts)
    ks = [p["k"] for p in pts]
    kmin, kmax = ks[0], ks[-1]
    wsum = sum(p["wt"] for p in pts)

    def err(model):
        r = 0.0
        for p in pts:
            r += p["wt"] * (model.iv(p["k"]) - p["iv"]) ** 2
        return r / wsum

    if n >= MIN_POINTS_SVI:
        def unpack(x):
            return (x[0], math.exp(x[1]), math.tanh(x[2]), x[3], math.exp(x[4]))

        def obj(x):
            a, b, rho, m, s = unpack(x)
            if s < 1e-4 or b > 50:
                return 1e3
            pen = 0.0
            if a + b * s * math.sqrt(1 - rho * rho) < 0:           # w >= 0 everywhere
                pen += 1.0 + 1e3 * abs(a + b * s * math.sqrt(1 - rho * rho))
            if b * (1 + abs(rho)) > 2.0:                            # Lee moment bound (slope of w in k <= 2)
                pen += 1e2 * (b * (1 + abs(rho)) - 2.0)
            mdl = Smile("svi", (a, b, rho, m, s), T, kmin, kmax)
            return err(mdl) + pen

        atm = min(pts, key=lambda p: abs(p["k"]))
        w_atm = atm["iv"] ** 2 * T
        best = None
        for rho0 in (-0.5, -0.1, 0.3):
            for s0 in (0.005, 0.02, 0.05, 0.2):
                for m0 in (0.0, -0.05):
                    b0 = max(w_atm / (2 * s0 + 1e-9), 0.02)
                    x0 = [w_atm * 0.7, math.log(min(b0, 1.5)), math.atanh(rho0), m0, math.log(s0)]
                    x, v = nelder_mead(obj, x0, [w_atm * 0.3, 0.7, 0.5, 0.05, 0.7])
                    x, v = nelder_mead(obj, x, [w_atm * 0.05, 0.2, 0.2, 0.02, 0.2])
                    if best is None or v < best[1]:
                        best = (x, v)
        a, b, rho, m, s = unpack(best[0])
        sm = Smile("svi", (a, b, rho, m, s), T, kmin, kmax)
        return sm, {"model": "svi", "params": {"a": a, "b": b, "rho": rho, "m": m, "sigma": s}, "n": n,
                    "rmse_vol_pts": 100 * math.sqrt(err(sm))}
    if n >= 4:
        # weighted quadratic least squares in k via normal equations
        S = [[0.0] * 3 for _ in range(3)]
        R = [0.0] * 3
        for p in pts:
            v = [1.0, p["k"], p["k"] ** 2]
            for i in range(3):
                R[i] += p["wt"] * v[i] * p["iv"]
                for j in range(3):
                    S[i][j] += p["wt"] * v[i] * v[j]
        sol = solve3(S, R)
        if sol is not None and sol[2] > -2.0:
            sm = Smile("quad", tuple(sol), T, kmin, kmax)
            return sm, {"model": "quad", "params": list(sol), "n": n, "rmse_vol_pts": 100 * math.sqrt(err(sm))}
    mean = sum(p["wt"] * p["iv"] for p in pts) / wsum
    sm = Smile("flat", (mean,), T, kmin, kmax)
    return sm, {"model": "flat", "params": [mean], "n": n, "rmse_vol_pts": 100 * math.sqrt(err(sm))}


def solve3(A, b):
    M = [A[i][:] + [b[i]] for i in range(3)]
    for c in range(3):
        piv = max(range(c, 3), key=lambda r: abs(M[r][c]))
        if abs(M[piv][c]) < 1e-14:
            return None
        M[c], M[piv] = M[piv], M[c]
        for r in range(3):
            if r != c:
                f = M[r][c] / M[c][c]
                for j in range(c, 4):
                    M[r][j] -= f * M[c][j]
    return [M[i][3] / M[i][i] for i in range(3)]


def pava_nonincreasing(y):
    """Pool-adjacent-violators, least-squares isotonic fit, nonincreasing."""
    blocks = []  # [sum, count]
    for v in y:
        blocks.append([v, 1])
        while len(blocks) > 1 and blocks[-2][0] / blocks[-2][1] < blocks[-1][0] / blocks[-1][1]:
            s, c = blocks.pop()
            blocks[-1][0] += s
            blocks[-1][1] += c
    out = []
    for s, c in blocks:
        out += [s / c] * c
    return out


# ---------------------------------------------------------------- data
def http_json(url, body=None, timeout=30):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def _unused_parse_name(name):
    # BTC-6NOV26-100000-C
    _, d, k, t = name.split("-")
    day = int("".join(c for c in d if c.isdigit())[:-2])
    mon = MONTHS[d[len(str(day)):len(str(day)) + 3]]
    return day, mon, 2000 + int(d[-2:]), float(k), t


def fetch_deribit():
    book = http_json("https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option")["result"]
    inst = http_json("https://www.deribit.com/api/v2/public/get_instruments?currency=BTC&kind=option")["result"]
    idx = http_json("https://www.deribit.com/api/v2/public/get_index_price?index_name=btc_usd")["result"]["index_price"]
    return {"fetched_at": time.time(), "index": idx, "book": book, "inst": inst}


def build_expiries(snap, max_days=8.0, extra=("6NOV26",)):
    now = snap["fetched_at"]
    by = {i["instrument_name"]: i for i in snap["inst"]}
    groups = {}
    for b in snap["book"]:
        i = by.get(b["instrument_name"])
        if not i or not i.get("is_active", True):
            continue
        tag = b["instrument_name"].split("-")[1]
        groups.setdefault(tag, []).append((b, i))
    out = []
    for tag, rows in groups.items():
        exp = rows[0][1]["expiration_timestamp"] / 1000.0
        days = (exp - now) / 86400.0
        if days <= 0:
            continue
        if days <= max_days or tag in extra:
            out.append((exp, tag, rows))
    out.sort()
    return out


def smile_points(rows, T):
    """One point per strike from the OTM leg. Weight = 1/err^2 where err is half the bid-ask IV width
    (5 vol pts if one side is missing)."""
    F = sorted(b["underlying_price"] for b, _ in rows)[len(rows) // 2]
    per = {}
    for b, i in rows:
        K = i["strike"]
        call = i["option_type"] == "call"
        if (K >= F) != call:     # keep OTM leg only
            continue
        if not b.get("mark_iv"):
            continue
        und = b["underlying_price"]
        bid, ask = b.get("bid_price") or 0.0, b.get("ask_price") or 0.0
        ivb = iv_from_price(bid * und, F, K, T, call) if bid > 0 else None
        iva = iv_from_price(ask * und, F, K, T, call) if ask > 0 else None
        if ivb is not None and iva is not None and iva > ivb:
            err = max(0.005, 0.5 * (iva - ivb))
            q = "two-sided"
        else:
            err = 0.05
            q = "one-sided" if (ivb is not None or iva is not None) else "no-quote"
        per[K] = {"K": K, "k": math.log(K / F), "iv": b["mark_iv"] / 100.0, "ivb": ivb, "iva": iva,
                  "wt": 1.0 / err ** 2, "quote": q, "oi": b.get("open_interest", 0)}
    return F, sorted(per.values(), key=lambda p: p["K"])


# ---------------------------------------------------------------- ladder
def ladder_for(sm, F, T, spot, base):
    rows = []
    for j in range(NSTRIKE):
        K = base + j * STEP
        k = math.log(K / F)
        s = sm.iv(k)
        ds = sm.dsig_dk(k) / K          # dsigma/dK
        naive, skew_raw, d1, d2 = digital(F, K, T, s, ds)
        skew = max(-SKEW_CLAMP, min(SKEW_CLAMP, skew_raw))
        clamped = skew != skew_raw
        p_raw = naive + skew
        rows.append({"j": j, "K": K, "k": k, "sigma": s, "dsig_dK": ds, "naive": naive, "skew_raw": skew_raw,
                     "skew": skew, "p_raw": p_raw, "clamped": clamped, "d1": d1, "d2": d2})
    p_mono = pava_nonincreasing([min(1.0, max(0.0, r["p_raw"])) for r in rows])
    for r, pm in zip(rows, p_mono):
        r["p_clip"] = min(1.0, max(0.0, r["p_raw"]))
        r["p"] = pm
        r["monotone_fix"] = abs(pm - r["p_clip"]) > 1e-12
    # band width w and lag
    for r in rows:
        K, s, ds = r["K"], r["sigma"], r["dsig_dK"]
        vals = []
        for f in (1 - U_BAND, 1.0, 1 + U_BAND):
            n_, sk_, _, _ = digital(F, K, T, s * f, ds * f)
            vals.append(min(1.0, max(0.0, n_ + max(-SKEW_CLAMP, min(SKEW_CLAMP, sk_)))))
        r["w"] = 0.5 * (max(vals) - min(vals))
        r["lag"] = phi(r["d2"]) * LAG_BP / (s * math.sqrt(T))
        r["listed"] = LIST_LO <= r["p"] <= LIST_HI
        for side, p in (("above", r["p"]), ("below", 1.0 - r["p"])):
            q = (p + r["w"] + r["lag"]) * (1 + M_MARGIN)
            r["q_" + side] = q
            r["pay10_" + side] = 10.0 / q if q > 1e-4 else None     # unlisted tails: q -> 0
            r["fee10_" + side] = 10.0 - (10.0 / q) * p if q > 1e-4 else None
    return rows


# ---------------------------------------------------------------- Derive
def fetch_derive(date8):
    r = http_json("https://api.derive.xyz/v3/public/get_tickers",
                  {"instrument_type": "option", "currency": "BTC", "expiry_date": date8})
    return r["result"]["tickers"]


def derive_rows(tickers):
    out = {}
    for name, t in tickers.items():
        _, d, k, typ = name.split("-")
        op = t["option_pricing"]
        out.setdefault(float(k), {})[typ] = {
            "iv": float(op["i"]), "ivb": float(op["bi"]), "iva": float(op["ai"]),
            "mark": float(t["M"]), "f": float(op["f"]), "index": float(t["I"]), "df": float(op["df"]),
            "bid": float(t["B"]), "ask": float(t["A"]), "bid_amt": float(t["b"]), "ask_amt": float(t["a"])}
    return out


def hunch_model(chain, exp_ts_s):
    """Replay of Hunch design.js quote() for the 6 Nov date on Hunch's own chain endpoint."""
    r = chain["result"]
    S = r["spot"]
    when = chain.get("fetchedAt")
    fetched = datetime.datetime.fromisoformat(when.replace("Z", "+00:00")).timestamp()
    d = [x for x in r["dates"] if x["date"] == "20261106"][0]
    v = d["svi"]
    days = max(0.01, (d["expiry"] / 1000.0 - fetched) / 86400.0)
    Fh = S * v["fwd"] / S  # fwdOf(e) = S * svi.fwd / chain.spot, S == chain.spot

    def vol_at(K):
        K = min(max(K, min(d["calls"])), max(d["calls"]))
        k = math.log(K / v["fwd"])
        w = v["a"] + v["b"] * (v["rho"] * (k - v["m"]) + math.sqrt((k - v["m"]) ** 2 + v["sigma"] ** 2))
        return math.sqrt(w / v["tau"])

    def bsx(Sp, K, call, sig):
        T = max(days, 0.05) / 365.0
        return b76(Sp, K, T, sig, call)

    out = {"when": when, "spot": S, "days": days}
    for side, K in (("above", 100000.0), ("below", 65000.0)):
        up = side == "above"
        lst = d["calls"] if up else d["puts"]
        A = min(lst, key=lambda x: abs(x - S))
        vA, vK = vol_at(A), vol_at(K)
        spr = bsx(Fh, A, up, vA) - bsx(Fh, K, up, vK)
        width = max(S * 1e-6, abs(K - A))
        raw = 100 * spr / width
        price = raw * 1.0025
        T = max(days, 0.01) / 365.0
        pa = N((math.log(Fh / K) - 0.5 * vK * vK * T) / (vK * math.sqrt(T)))
        out[side] = {"A": A, "vA": vA, "vK": vK, "raw": raw, "price": price, "earn": 100 * (100 - price) / price,
                     "odds": pa if up else 1 - pa}
    return out


def price_space_checks(sm, F, T, rows, lad):
    """(a) closed-form digital vs -dC/dK of the fitted call price; (b) fitted call-spread vs Deribit call-mark spread."""
    h = 0.5
    worst = 0.0
    for r in lad:
        K = r["K"]
        c1 = b76(F, K - h, T, sm.iv(math.log((K - h) / F)), True)
        c2 = b76(F, K + h, T, sm.iv(math.log((K + h) / F)), True)
        worst = max(worst, abs((c1 - c2) / (2 * h) - r["p_raw"]) if not r["clamped"] else 0.0)
    calls = {}
    for b, i in rows:
        if i["option_type"] == "call" and b["mark_price"]:
            calls[i["strike"]] = b["mark_price"] * b["underlying_price"]
    ks = sorted(calls)
    diffs = []
    for k1, k2 in zip(ks, ks[1:]):
        if k2 - k1 > 2500:
            continue
        pm = (calls[k1] - calls[k2]) / (k2 - k1)
        c1 = b76(F, k1, T, sm.iv(math.log(k1 / F)), True)
        c2 = b76(F, k2, T, sm.iv(math.log(k2 / F)), True)
        pf = (c1 - c2) / (k2 - k1)
        diffs.append({"k1": k1, "k2": k2, "p_market_spread": pm, "p_fit_spread": pf})
    return worst, diffs


def selftest(exps, now, spot, base):
    """Stress the guards on Deribit 6NOV26 data: few quotes, one corrupted quote, a deliberately bad quadratic."""
    out = {}
    exp, tag, rows = [e for e in exps if e[1] == "6NOV26"][0]
    T = (exp - now) / YEAR_S
    F, pts = smile_points(rows, T)
    sm0, _ = fit_smile(pts, T)
    base_lad = ladder_for(sm0, F, T, spot, base)

    def summarize(name, smx, info):
        lad = ladder_for(smx, F, T, spot, base)
        listed = [(a, b) for a, b in zip(lad, base_lad) if b["listed"]]
        md = max(abs(a["p"] - b["p"]) for a, b in listed)
        out[name] = {"model": info["model"], "max_abs_dp_vs_baseline_on_baseline_listed_strikes_pt": 100 * md,
                     "clamped": sum(r["clamped"] for r in lad), "monotone_fixed": sum(r["monotone_fix"] for r in lad),
                     "p_outside_0_1": sum(1 for r in lad if not 0 <= r["p_raw"] <= 1),
                     "p_monotone_after": all(lad[i]["p"] >= lad[i + 1]["p"] - 1e-12 for i in range(len(lad) - 1))}
        o = out[name]
        print(f"  {name:<46s} model={o['model']:<5s} max|dp| {o['max_abs_dp_vs_baseline_on_baseline_listed_strikes_pt']:6.2f}pt  clamped {o['clamped']:2d}  monotone-fixed {o['monotone_fixed']:2d}  p outside [0,1] {o['p_outside_0_1']:2d}  monotone after: {o['p_monotone_after']}")

    print("\n################ Guards under stress (6NOV26 baseline = full SVI)")
    summarize("baseline", sm0, {"model": "svi"})
    for keep, nm in (([78000, 82000, 86000, 90000, 95000, 70000], "6 strikes (SVI at its minimum)"),
                     ([78000, 82000, 90000, 95000], "4 strikes (quadratic)"),
                     ([80000, 90000], "2 strikes (flat)")):
        sub = [p for p in pts if p["K"] in keep]
        smx, info = fit_smile(sub, T)
        summarize(nm, smx, info)
    for K0, dv in ((88000, 0.08), (82000, 0.08), (78000, -0.06)):
        sub = [dict(p) for p in pts]
        for p in sub:
            if p["K"] == K0:
                p["iv"] += dv
        smx, info = fit_smile(sub, T)
        summarize(f"one mark {dv * 100:+.0f}vp wrong at {K0}", smx, info)
    # deliberately arbitrage-violating smile: concave quadratic, sigma collapsing in the wings
    bad = Smile("quad", (0.36, -0.9, -6.0), T, -0.2, 0.2)
    summarize("hand-made concave quad (negative density)", bad, {"model": "quad"})
    # local bump in the vol curve (what a spline or a stale quote does): slope flips sign -> p not monotone
    class Bump(Smile):
        def iv(self, k):
            return super().iv(k) + 0.06 * math.exp(-((k - 0.03) / 0.012) ** 2)
    bump = Bump(sm0.kind, sm0.p, T, sm0.kmin, sm0.kmax)
    summarize("SVI + 6vp bump at k=+3% (non-smooth fit)", bump, {"model": "svi+bump"})
    # two-sided wing noise: heavy spread everywhere
    sub = [dict(p, wt=1.0) for p in pts]
    smx, info = fit_smile(sub, T)
    summarize("all weights equal (spread-blind)", smx, info)
    return out


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--snapshot", help="load a snapshot-*.json instead of fetching Deribit")
    ap.add_argument("--rows", action="store_true", help="print the full 64-row ladder for every expiry")
    ap.add_argument("--out", default=HERE)
    args = ap.parse_args()

    if args.snapshot:
        snap = json.load(open(args.snapshot))
    else:
        snap = fetch_deribit()
    now = snap["fetched_at"]
    date = datetime.datetime.fromtimestamp(now, datetime.timezone.utc).strftime("%Y-%m-%d")
    spot = snap["index"]
    base = round(BASE_FRAC * spot / STEP) * STEP
    print(f"snapshot {datetime.datetime.fromtimestamp(now, datetime.timezone.utc):%Y-%m-%d %H:%M:%S}Z  spot(index)={spot:.2f}  ladder base={base:.0f} step={STEP:.0f} -> {base:.0f}..{base + (NSTRIKE - 1) * STEP:.0f}")

    exps = build_expiries(snap)
    result = {"fetched_at_utc": datetime.datetime.fromtimestamp(now, datetime.timezone.utc).isoformat(), "spot": spot,
              "ladder": {"base": base, "step": STEP, "n": NSTRIKE},
              "params": {"u_band": U_BAND, "lag_bp": LAG_BP * 1e4, "m": M_MARGIN, "skew_clamp": SKEW_CLAMP,
                         "list_lo": LIST_LO, "list_hi": LIST_HI},
              "expiries": {}}
    fits = {}
    for exp, tag, rows in exps:
        T = (exp - now) / YEAR_S
        F, pts = smile_points(rows, T)
        sm, info = fit_smile(pts, T)
        fits[tag] = (sm, F, T, pts, info)
        lad = ladder_for(sm, F, T, spot, base)
        kk = [p["k"] for p in pts]
        inside = sum(1 for p in pts if p["ivb"] is not None and p["iva"] is not None and p["ivb"] - 0.002 <= sm.iv(p["k"]) <= p["iva"] + 0.002)
        two = sum(1 for p in pts if p["quote"] == "two-sided")
        info.update({"tag": tag, "expiry_utc": datetime.datetime.fromtimestamp(exp, datetime.timezone.utc).isoformat(),
                     "T_years": T, "days": T * 365, "F": F, "strikes_min": pts[0]["K"], "strikes_max": pts[-1]["K"],
                     "k_range": [min(kk), max(kk)], "two_sided_points": two, "fit_inside_bid_ask": inside})
        n_ext = sum(1 for r in lad if r["k"] < min(kk) or r["k"] > max(kk))
        info["ladder_strikes_outside_data"] = n_ext
        info["ladder_clamped"] = sum(r["clamped"] for r in lad)
        info["ladder_monotone_fixed"] = sum(r["monotone_fix"] for r in lad)
        info["ladder_p_clipped"] = sum(1 for r in lad if not 0 <= r["p_raw"] <= 1)
        info["ladder_listed"] = sum(r["listed"] for r in lad)
        info["listed_strikes_outside_data"] = sum(1 for r in lad if r["listed"] and (r["k"] < min(kk) or r["k"] > max(kk)))
        worst, spreads = price_space_checks(sm, F, T, rows, lad)
        info["formula_vs_numeric_dCdK_max_abs"] = worst
        sp_d = [abs(x["p_market_spread"] - x["p_fit_spread"]) for x in spreads]
        info["fit_vs_market_callspread_p_max_abs"] = max(sp_d) if sp_d else None
        info["fit_vs_market_callspread_p_mean_abs"] = sum(sp_d) / len(sp_d) if sp_d else None
        info["market_callspreads"] = spreads
        reasons = []
        if two < MIN_TWO_SIDED:
            reasons.append(f"two-sided quotes {two} < {MIN_TWO_SIDED}")
        if info["rmse_vol_pts"] > MAX_RMSE_VP:
            reasons.append(f"weighted rmse {info['rmse_vol_pts']:.2f}vp > {MAX_RMSE_VP}")
        if info["listed_strikes_outside_data"] > 0:
            reasons.append("listed strike outside quoted range")
        if info["model"] != "svi":
            reasons.append(f"fallback model {info['model']}")
        info["post_ok"] = not reasons
        info["reject_reasons"] = reasons
        # butterfly (density) check on the fitted IVs: C(K) convexity on a fine grid
        neg = 0
        Ks = [F * math.exp(x / 200.0) for x in range(-60, 61)]
        Cs = [b76(F, K, T, sm.iv(math.log(K / F)), True) for K in Ks]
        for i in range(1, len(Ks) - 1):
            h1, h2 = Ks[i] - Ks[i - 1], Ks[i + 1] - Ks[i]
            d2c = 2 * ((Cs[i + 1] - Cs[i]) / h2 - (Cs[i] - Cs[i - 1]) / h1) / (h1 + h2)
            if d2c < -1e-12:
                neg += 1
        info["butterfly_negative_density_points_of_119"] = neg
        result["expiries"][tag] = {"info": info, "points": [{k: v for k, v in p.items()} for p in pts], "ladder": lad}

        print(f"\n=== {tag}  {info['expiry_utc']}  {T * 365:.3f}d  F={F:.2f}  model={info['model']}  n={info['n']} (two-sided {two})  rmse={info['rmse_vol_pts']:.2f}vp  inside bid/ask {inside}/{two}")
        print(f"    data strikes {pts[0]['K']:.0f}..{pts[-1]['K']:.0f}; ladder strikes outside data: {n_ext}/64; clamped {info['ladder_clamped']}, monotone-fixed {info['ladder_monotone_fixed']}, p out of [0,1] {info['ladder_p_clipped']}, listed(8-92%) {info['ladder_listed']}, negative density pts {neg}")
        hdr = "  j      K    sigma   naive   skew    p_smile   diff(pt)  w+lag(pt)  | Above: q    pay/$10  fee$   | Below: q    pay/$10  fee$"
        show = lad if args.rows else [r for r in lad if r["j"] % 8 == 0 or r["j"] == 63]
        print(f"    POST {'OK' if info['post_ok'] else 'REFUSED: ' + '; '.join(info['reject_reasons'])}")
        print(f"    formula vs numeric -dC/dK max |diff| {info['formula_vs_numeric_dCdK_max_abs']:.2e}; listed strikes outside data {info['listed_strikes_outside_data']}; fitted call-spread p vs Deribit call-mark spread p: mean {100 * (info['fit_vs_market_callspread_p_mean_abs'] or 0):.3f}pt max {100 * (info['fit_vs_market_callspread_p_max_abs'] or 0):.3f}pt over {len(info['market_callspreads'])} pairs")
        print(hdr)
        for r in show:
            f2 = lambda v, w: f"{v:{w}.2f}" if v is not None else " " * (w - 1) + "-"
            print(f"  {r['j']:2d} {r['K']:7.0f} {r['sigma'] * 100:6.2f}% {r['naive'] * 100:7.3f}% {r['skew'] * 100:+7.3f}% {r['p'] * 100:8.3f}% {100 * (r['p'] - r['naive']):+9.3f}  {100 * (r['w'] + r['lag']):8.3f}   | {r['q_above']:.4f} {f2(r['pay10_above'], 10)} {f2(r['fee10_above'], 6)}   | {r['q_below']:.4f} {f2(r['pay10_below'], 10)} {f2(r['fee10_below'], 6)}{'' if r['listed'] else '  (unlisted)'}")

    # ---------------------------------------------------- Derive comparison
    print("\n\n################ Derive v3 vs Deribit")
    dcmp = {}
    for exp, tag, rows in exps:
        d8 = datetime.datetime.fromtimestamp(exp, datetime.timezone.utc).strftime("%Y%m%d")
        try:
            tk = fetch_derive(d8)
        except Exception as e:
            print(f"{tag}: derive fetch failed: {e}")
            continue
        dr = derive_rows(tk)
        sm, F, T, pts, info = fits[tag]
        by_k = {p["K"]: p for p in pts}
        lines = []
        for K in sorted(dr):
            legs = dr[K]
            leg = "P" if K < F else "C"
            if leg not in legs:
                leg = list(legs)[0]
            d = legs[leg]
            k = math.log(K / F)
            fit_iv = sm.iv(k) * 100
            raw = by_k.get(K)
            lines.append({"K": K, "k": k, "derive_iv": d["iv"] * 100, "derive_bid_iv": d["ivb"] * 100, "derive_ask_iv": d["iva"] * 100,
                          "deribit_mark_iv": raw["iv"] * 100 if raw else None, "fit_iv": fit_iv,
                          "in_deribit_data_range": info["strikes_min"] <= K <= info["strikes_max"],
                          "derive_two_sided": d["bid_amt"] > 0 and d["ask_amt"] > 0})
        dcmp[tag] = {"derive_forward": next(iter(dr.values())).get("C", next(iter(dr.values())).get("P"))["f"], "deribit_forward": F, "rows": lines}
        print(f"\n--- {tag}: Derive fwd {dcmp[tag]['derive_forward']:.0f} vs Deribit fwd {F:.0f}; strikes Derive {len(dr)}, Deribit {len(pts)}")
        print("     K    k       DeriveIV  bid-ask         DeribitMark  FitIV   Derive-DeribitMark  Derive-Fit  in-data  2sided")
        for L in lines:
            dm = f"{L['deribit_mark_iv']:7.2f}" if L["deribit_mark_iv"] is not None else "    n/a"
            dd = f"{L['derive_iv'] - L['deribit_mark_iv']:+7.2f}" if L["deribit_mark_iv"] is not None else "    n/a"
            print(f"  {L['K']:7.0f} {L['k']:+.3f}  {L['derive_iv']:7.2f}  {L['derive_bid_iv']:6.2f}-{L['derive_ask_iv']:6.2f}   {dm}     {L['fit_iv']:6.2f}   {dd}            {L['derive_iv'] - L['fit_iv']:+7.2f}   {str(L['in_deribit_data_range'])[0]}      {str(L['derive_two_sided'])[0]}")
        for band, lim in (("|k|<=3%", 0.03), ("|k|<=5%", 0.05), ("|k|<=10%", 0.10)):
            sel = [L for L in lines if abs(L["k"]) <= lim and L["deribit_mark_iv"] is not None]
            if sel:
                dif = [abs(L["derive_iv"] - L["deribit_mark_iv"]) for L in sel]
                dif2 = [abs(L["derive_iv"] - L["fit_iv"]) for L in sel]
                print(f"  {band}: n={len(sel)} |Derive-Deribit mark| mean {sum(dif) / len(dif):.2f} max {max(dif):.2f} vp; |Derive-fit| mean {sum(dif2) / len(dif2):.2f} max {max(dif2):.2f}")
        wing = [L for L in lines if not L["in_deribit_data_range"]]
        if wing:
            print("  outside Deribit data (extrapolation test): " + "; ".join(f"{L['K']:.0f}: Derive {L['derive_iv']:.1f} vs fit {L['fit_iv']:.1f}" for L in wing))
    result["derive_compare"] = dcmp

    # ---------------------------------------------------- Hunch check
    print("\n\n################ Hunch reproduction (BTC 6NOV26)")
    hres = {}
    try:
        tk = fetch_derive("20261106")
        dr = derive_rows(tk)
        sm, F, T, pts, info = fits["6NOV26"]
        any_leg = next(iter(dr.values()))
        first = next(iter(any_leg.values()))
        idx, dF, dfac = first["index"], first["f"], first["df"]
        strikes = sorted(dr)
        A = min(strikes, key=lambda x: abs(x - idx))
        exp_ts = datetime.datetime(2026, 11, 6, 8, tzinfo=datetime.timezone.utc).timestamp()
        T_ = (exp_ts - now) / YEAR_S
        print(f"Derive index {idx:.0f}, forward {dF:.0f}, df {dfac}; A (nearest listed to spot) = {A:.0f}; listed strikes: {', '.join(f'{x:.0f}' for x in strikes)}")
        # Hunch's own model, fed with Hunch's own chain endpoint (public GET, same data its front end uses)
        hm = {}
        try:
            hc = http_json("https://www.hunch.cool/api/market/chain?currency=BTC&network=mainnet")
            hm = hunch_model(hc, exp_ts)
        except Exception as e:
            print("hunch chain fetch failed:", e)
        shown = {"above": {"K": 100000.0, "chance": 1, "mult": 7.0, "earn": 597},
                 "below": {"K": 65000.0, "chance": 5, "mult": 6.4, "earn": 537}}
        for side, h in shown.items():
            K = h["K"]
            call = side == "above"
            typ = "C" if call else "P"
            mA, mK = dr[A][typ]["mark"], dr[K][typ]["mark"]
            sK = dr[K][typ]["iv"]
            pK_naive = N((math.log(dF / K) - 0.5 * sK * sK * T_) / (sK * math.sqrt(T_)))
            pK_naive = pK_naive if call else 1 - pK_naive
            width = abs(K - A)
            print(f"\n[{side} {K:.0f}] Hunch displayed in the lane screenshots (spot about 81,470): chance {h['chance']}%, pays {h['mult']}x, $100 earns ${h['earn']}")
            print(f"  Derive marks now: {typ}{A:.0f} = {mA:.1f}, {typ}{K:.0f} = {mK:.1f} USD per BTC; Derive IV at K {sK * 100:.2f}%")
            cands = {}
            sp = (mA - mK) / width
            cands["1 vertical spread A->K at Derive marks, no fee"] = sp
            cands["2 same, x1.0025 (Hunch builder fee)"] = sp * 1.0025
            cands[f"3 vanilla {typ}{A:.0f}: premium / (|K-A|) (payoff at S_T=K per $ stake)"] = mA / width
            nxt = [x for x in strikes if (x > K if call else x < K)][0]
            prv = [x for x in strikes if (x < K if call else x > K) and x != A]
            prv = prv[-1] if call else prv[0]
            cands[f"4 spread K->next listed {nxt:.0f} (binary proxy, priced at its own width)"] = (mK - dr[nxt][typ]["mark"]) / abs(nxt - K)
            cands[f"5 spread prev listed {prv:.0f}->K (binary proxy)"] = (dr[prv][typ]["mark"] - mK) / abs(K - prv)
            cands["6 true binary at N(d2), Derive IV(K)"] = pK_naive
            hres[side] = {}
            print("  instrument                                                          price%   pays x   $100 earns   d_pays  d_earn vs displayed")
            for nm, price in cands.items():
                pay = 1 / price
                earn = 100 * (1 - price) / price
                print(f"  {nm:<68s} {price * 100:7.3f} {pay:8.2f} {earn:10.0f}   {pay - h['mult']:+7.2f} {earn - h['earn']:+7.0f}")
                hres[side][nm] = {"price": price, "pays_x": pay, "earn_100": earn}
            print(f"  chance, N(d2) at Derive IV(K): {pK_naive * 100:.2f}% (displayed {h['chance']}%)")
            if side in hm:
                m = hm[side]
                print(f"  Hunch's own model replayed on its own live chain ({hm['when']}, spot {hm['spot']:.0f}): A={m['A']:.0f}, vA {m['vA'] * 100:.2f}%, vK {m['vK'] * 100:.2f}%, raw spread {m['raw']:.3f}, price after +0.25% fee {m['price']:.3f} -> pays {100 / m['price']:.2f}x, $100 earns ${m['earn']:.0f}, chance {m['odds'] * 100:.2f}%")
                print(f"  Hunch model price vs Derive-mark spread (candidate 1): {(m['raw'] / 100 / sp - 1) * 100:+.2f}%   (model SVI vs mark noise; sign differs by side)")
                hres[side]["hunch_model_replay"] = m
            disp = 100.0 / (1 + h["earn"] / 100.0) / 100.0
            hres[side]["displayed_price_from_earn"] = disp
        # our binary on the same lines
        print("\nOur binary on the same two lines (Deribit-fitted 6NOV26 smile; Deribit lists only 70k..95k that expiry, so 100000 and 65000 are extrapolated; Derive IV there: 39.4% and 57.3%):")
        for side, K in (("above", 100000.0), ("below", 65000.0)):
            k = math.log(K / F)
            s = sm.iv(k)
            ds = sm.dsig_dk(k) / K
            naive, sk, d1, d2 = digital(F, K, T, s, ds)
            sk = max(-SKEW_CLAMP, min(SKEW_CLAMP, sk))
            p_up = naive + sk
            vals = []
            for f in (1 - U_BAND, 1.0, 1 + U_BAND):
                n_, sk_, _, _ = digital(F, K, T, s * f, ds * f)
                vals.append(n_ + max(-SKEW_CLAMP, min(SKEW_CLAMP, sk_)))
            w = 0.5 * (max(vals) - min(vals))
            lag = phi(d2) * LAG_BP / (s * math.sqrt(T))
            p = p_up if side == "above" else 1 - p_up
            q = (p + w + lag) * (1 + M_MARGIN)
            # independent: digital from the Derive call/put marks around K (central spread), same-moment
            typ = "C" if side == "above" else "P"
            lo_k = max(x for x in strikes if x < K)
            hi_k = min(x for x in strikes if x > K)
            cs = (dr[lo_k][typ]["mark"] - dr[hi_k][typ]["mark"]) / (hi_k - lo_k)
            cs = cs if side == "above" else -((dr[lo_k][typ]["mark"] - dr[hi_k][typ]["mark"]) / (hi_k - lo_k))
            print(f"  {side} {K:.0f}: fit sigma {s * 100:.1f}%, p {p * 100:.2f}% (naive N(d2) at fit sigma {(naive if side == 'above' else 1 - naive) * 100:.2f}%), w {w * 100:.2f}pt, lag {lag * 100:.2f}pt, q {q:.4f}, pays {1 / q:.1f}x, $10 -> ${10 / q:.2f}, fee ${10 - 10 / q * p:.2f}; Derive-mark central spread {lo_k:.0f}/{hi_k:.0f} (price of the cliff averaged over that interval, overestimates in a convex wing) {cs * 100:.2f}%")
            hres["ours_" + side] = {"K": K, "p": p, "naive_at_fit": naive if side == "above" else 1 - naive, "w": w, "lag": lag, "q": q, "pays": 1 / q, "sigma": s, "derive_central_spread": cs}
    except Exception as e:
        import traceback
        traceback.print_exc()
        print("Hunch check failed:", e)
    result["hunch_check"] = hres

    # ---------------------------------------------------- guards under stress
    result["selftest"] = selftest(exps, now, spot, base)

    # ---------------------------------------------------- save
    cpath = os.path.join(args.out, f"curves-{date}.json")
    with open(cpath, "w") as f:
        json.dump(result, f, indent=1)
    spath = os.path.join(args.out, f"snapshot-{date}.json")
    if not args.snapshot:
        keep = {tag for _, tag, _ in exps}
        sn = dict(snap)
        sn["book"] = [b for b in snap["book"] if b["instrument_name"].split("-")[1] in keep]
        names = {b["instrument_name"] for b in sn["book"]}
        sn["inst"] = [i for i in snap["inst"] if i["instrument_name"] in names]
        with open(spath, "w") as f:
            json.dump(sn, f)
    print(f"\nwrote {cpath}" + ("" if args.snapshot else f" and {spath}"))


if __name__ == "__main__":
    main()
