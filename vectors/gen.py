#!/usr/bin/env python3 -I
"""Lean paper M1 vector generator. Pure Python 3 (stdlib only), run from anywhere: python3 -I vectors/gen.py [--check]

The oracle for program/programs/leanpaper/src/math/*.rs and worker/src/lib/*.ts. It imports vectors/spec_numbers.py as a
module (stdout silenced) so every [C] figure and every integer function of SPEC.md is reused unchanged, adds seeded random
vectors drawn by quota group so every production branch is hit, and writes

  vectors/{pricing,caps,supply,fees,ladder,accumulator}.json and a byte copy of spike/smile/curves-2026-10-17.json.

Every integer is a JSON string (str(int(x))), floats are JSON numbers, flags are booleans. --check regenerates in memory
and compares bytes with the files on disk. The coverage asserts run on every invocation and exit 1 with the shortfall.
"""
import sys
sys.dont_write_bytecode = True          # spec_numbers imports spike/smile/smile.py; neither directory gets a __pycache__
import contextlib, importlib.util, io, json, math, os, random, shutil

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CURVES_SRC = os.path.join(ROOT, "spike", "smile", "curves-2026-10-17.json")
CURVES_DST = os.path.join(HERE, "smile", "curves-2026-10-17.json")

with contextlib.redirect_stdout(io.StringIO()):
    _spec = importlib.util.spec_from_file_location("spec_numbers", os.path.join(HERE, "spec_numbers.py"))
    sn = importlib.util.module_from_spec(_spec)
    _spec.loader.exec_module(sn)

YEAR = 31_536_000
PPM = 1_000_000
Q_MAX_PPM = 980_000
P_MIN_PPM, P_MAX_PPM = 80_000, 920_000
W_MAX_PPM = 150_000
RATE_LIMIT_PPM = 30_000
RATE_LIMIT_CAP_S = 1_000
LADDER_STEPS = (100, 250, 500, 1000, 2500)
TOP_T = 63 << 16
U128_MAX = 2**128 - 1

rng = random.Random(20261017)           # never the global state: spec_numbers seeds that one itself
shortfalls = []


def enc(o):
    """Every integer becomes a decimal string; floats and booleans stay JSON numbers and flags."""
    if isinstance(o, bool):
        return o
    if isinstance(o, int):
        return str(o)
    if isinstance(o, dict):
        return {k: enc(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [enc(v) for v in o]
    return o


def dump(o):
    return json.dumps(enc(o), sort_keys=True, separators=(",", ":")) + "\n"


def need(name, got, want):
    if got < want:
        shortfalls.append(f"{name}: {got} < {want}")


# ---------------------------------------------------------------- pricing
def ladder_step(s_usd, sigma, t_years):
    raw = s_usd * sigma * math.sqrt(t_years) / 8
    return next((s for s in LADDER_STEPS if s >= raw), None)


def make_curve(i):
    max_age_s = 400 if i % 2 == 0 else 90
    kind = "lying" if i % 20 == 19 else "wide" if i % 25 == 12 else "honest"
    while True:
        S_usd = rng.uniform(40_000, 150_000)
        S = round(S_usd * 1e8)
        s_ref = S if i % 10 == 0 else round(S * (1 + rng.uniform(-0.005, 0.005)))
        sigma = rng.uniform(0.15, 1.50)
        tau_s = rng.randint(21_600, 691_200)
        conf_bp = rng.uniform(3, 30)
        while True:
            f_win_ppm, c_loss_ppm = rng.randint(0, 100_000), rng.randint(0, 100_000)
            if f_win_ppm != c_loss_ppm:
                break
        s_ref_usd = s_ref / 1e8
        T = tau_s / YEAR
        step = ladder_step(s_ref_usd, sigma, T)
        if step is None:
            continue
        base = round(s_ref_usd / step) * step - 32 * step
        if base >= step:
            break
    assert step is not None and base >= step
    delta = max(5e-4, conf_bp * 1e-4) + sigma * math.sqrt(max_age_s / YEAR)
    mids, ws = [], []
    for j in range(64):
        K = base + j * step
        d2 = sn.d12(s_ref_usd, K, sigma, T)[1]
        p = sn.N(d2)
        ps = [sn.N(sn.d12(s_ref_usd, K, sigma * m, T)[1]) for m in (1 - 0.05, 1, 1 + 0.05)]
        band = (max(ps) - min(ps)) / 2
        lag = sn.phi(d2) * delta / (sigma * math.sqrt(T))          # SPEC 3.2 verbatim, the form of spec_numbers section 4
        mids.append(round(p * PPM))
        ws.append(max(0, min(W_MAX_PPM, PPM - mids[-1], round((band + lag) * PPM))))
    if kind == "wide":
        ws = [min(W_MAX_PPM, PPM - m) for m in mids]
    elif kind == "lying":
        off = rng.randint(150_000, 400_000) * rng.choice((1, -1))
        mids = [max(0, min(PPM, m + off)) for m in mids]
        ws = [min(w, PPM - m) for w, m in zip(ws, mids)]
    return {"id": i, "kind": kind, "max_age_s": max_age_s, "S": S, "s_ref": s_ref, "sigma": sigma, "tau_s": tau_s,
            "conf_bp": conf_bp, "delta": delta, "base_u": base * 10**8, "step_u": step * 10**8,
            "f_win_ppm": f_win_ppm, "c_loss_ppm": c_loss_ppm, "mid": mids, "w": ws}


def open_ticket(c, side, j, stake):
    """SPEC 3.3 line by line. Returns the result, the sub-case for the counters, x, t and the quote fields when ok."""
    K_u = c["base_u"] + j * c["step_u"]
    x = K_u * c["s_ref"] // c["S"]
    if x < c["base_u"]:
        return {"result": "OutsideLadder", "why": "x<base", "x": x}
    t = (x - c["base_u"]) * 65536 // c["step_u"]
    if t > TOP_T:
        return {"result": "OutsideLadder", "why": "t>top", "x": x, "t": t}
    j0, f = t >> 16, t & 0xFFFF

    def lerp(a):
        return a[63] if j0 == 63 else a[j0] + sn.tdiv((a[j0 + 1] - a[j0]) * f, 65536)

    p_mid, w = lerp(c["mid"]), lerp(c["w"])
    p_side = p_mid if side == "Above" else PPM - p_mid
    if not P_MIN_PPM <= p_side <= P_MAX_PPM:
        return {"result": "OutsideBand", "why": "p_side", "x": x, "t": t}
    lo, hi = sn.envelope_ppm(c["S"], K_u, c["tau_s"])
    if not lo <= p_mid <= hi:
        return {"result": "EnvelopeFail", "why": "envelope", "x": x, "t": t}
    q = p_side + w
    if q > Q_MAX_PPM:
        return {"result": "OutsideBand", "why": "q", "x": x, "t": t}
    Y = stake * PPM // q
    fee_win_i = sn.ceil_div(c["f_win_ppm"] * (Y - stake), PPM) if Y > stake else 0
    band_edge = stake - p_side * Y // PPM
    carve_if_lost = c["c_loss_ppm"] * stake // PPM
    return {"result": "ok", "why": "ok", "x": x, "t": t,
            "quote": {"p_mid": p_mid, "w": w, "p_side": p_side, "lo": lo, "hi": hi, "q": q, "Y": Y,
                      "fee_win_i": fee_win_i, "net": Y - fee_win_i, "band_edge": band_edge,
                      "carve_if_lost": carve_if_lost, "b": carve_if_lost + band_edge}}


def side_mid(c, side, j):
    return c["mid"][j] if side == "Above" else PPM - c["mid"][j]


def draw_tickets(curves):
    out = []
    honest = [c for c in curves if c["kind"] != "lying"]
    lying = [c for c in curves if c["kind"] == "lying"]
    wide = [c for c in curves if c["kind"] == "wide"]
    below = [c for c in curves if c["s_ref"] < c["S"]]
    above = [c for c in curves if c["s_ref"] > c["S"]]
    exact = [c for c in curves if c["s_ref"] == c["S"]]

    def fill(n, pick, match):
        got = 0
        while got < n:
            c, side, j = pick()
            if j is None:
                continue
            stake = rng.randint(1_000_000, 1_000_000_000)
            r = open_ticket(c, side, j, stake)
            if match(r):
                out.append(({"curve": c["id"], "side": side, "j": j, "stake": stake, "result": r["result"],
                             **({} if r["result"] != "ok" else {
                                 "p_mid": r["quote"]["p_mid"], "w": r["quote"]["w"], "p_side": r["quote"]["p_side"],
                                 "lo": r["quote"]["lo"], "hi": r["quote"]["hi"], "q": r["quote"]["q"],
                                 "Y": r["quote"]["Y"], "fee_win_i": r["quote"]["fee_win_i"],
                                 "net": r["quote"]["net"], "band_edge": r["quote"]["band_edge"],
                                 "carve_if_lost": r["quote"]["carve_if_lost"], "b": r["quote"]["b"]})}, r))
                got += 1

    def row_pick(pool, lo_ppm, hi_ppm):
        """curve from pool, random side, j among the rows whose side mid lies in [lo_ppm, hi_ppm]"""
        def pick():
            c, side = rng.choice(pool), rng.choice(("Above", "Below"))
            rows = [j for j in range(64) if lo_ppm <= side_mid(c, side, j) <= hi_ppm]
            return c, side, (rng.choice(rows) if rows else None)
        return pick

    def uniform_pick(pool):
        def pick():
            return rng.choice(pool), rng.choice(("Above", "Below")), rng.randrange(64)
        return pick

    def fixed_j_pick(pool, j):
        def pick():
            return rng.choice(pool), rng.choice(("Above", "Below")), j
        return pick

    fill(7000, row_pick(honest, P_MIN_PPM, P_MAX_PPM), lambda r: r["result"] == "ok")
    fill(50, fixed_j_pick(below, 0), lambda r: r["result"] == "OutsideLadder" and r["why"] == "x<base")
    fill(50, fixed_j_pick(above, 63), lambda r: r["result"] == "OutsideLadder" and r["why"] == "t>top")
    fill(200, uniform_pick(curves), lambda r: r["result"] == "OutsideBand" and r["why"] == "p_side")
    fill(50, row_pick(wide, 830_001, P_MAX_PPM), lambda r: r["result"] == "OutsideBand" and r["why"] == "q")
    fill(100, row_pick(lying, P_MIN_PPM, P_MAX_PPM), lambda r: r["result"] == "EnvelopeFail")
    fill(20, fixed_j_pick(exact, 63), lambda r: r.get("t") == TOP_T)
    fill(10_000 - len(out), uniform_pick(curves), lambda r: True)
    rng.shuffle(out)
    return out


def pricing():
    curves = [make_curve(i) for i in range(200)]
    pairs = draw_tickets(curves)
    tickets = [p for p, _ in pairs]
    infos = [r for _, r in pairs]
    assert len(tickets) == 10_000
    need("ok tickets", sum(r["result"] == "ok" for r in infos), 7000)
    need("OutsideLadder x < base_u", sum(r["why"] == "x<base" for r in infos), 50)
    need("OutsideLadder t > 63 << 16", sum(r["why"] == "t>top" for r in infos), 50)
    need("OutsideBand on p_side", sum(r["why"] == "p_side" for r in infos), 200)
    need("OutsideBand on q > 980,000", sum(r["why"] == "q" for r in infos), 50)
    need("EnvelopeFail", sum(r["result"] == "EnvelopeFail" for r in infos), 100)
    need("t == 63 << 16", sum(r.get("t") == TOP_T for r in infos), 20)
    need("devnet 400 s tickets", sum(curves[t["curve"]]["max_age_s"] == 400 for t in tickets), 1)
    need("mainnet 90 s tickets", sum(curves[t["curve"]]["max_age_s"] == 90 for t in tickets), 1)

    lerp_rows = [{"a0": 500_000, "a1": 499_999, "f": 32_768, "out": 500_000}]
    assert 500_000 + sn.tdiv((499_999 - 500_000) * 32_768, 65536) == 500_000
    for _ in range(1000):
        a0, a1, f = rng.randint(0, PPM), rng.randint(0, PPM), rng.randint(0, 65_535)
        lerp_rows.append({"a0": a0, "a1": a1, "f": f, "out": a0 + sn.tdiv((a1 - a0) * f, 65536)})

    S_u = round(sn.S * 1e8)
    secs = round(sn.T * YEAR)
    env_rows = []
    for label, K in (("0.9 S", 0.9 * sn.S), ("S", float(sn.S)), ("81,500", 81_500.0), ("1.03 S", 1.03 * sn.S)):
        lo, hi = sn.envelope_ppm(S_u, round(K * 1e8), secs)
        env_rows.append({"label": label, "k_u": round(K * 1e8), "lo": lo, "hi": hi})
    assert env_rows[0]["lo"] > 85_000
    envelope_examples = {"s_u": S_u, "secs": secs, "rows": env_rows,
                         "stolen_key": {"p_mid": 85_000, "example": 0, "refused": env_rows[0]["lo"] > 85_000}}

    def ex_row(side, K, r):
        return {"side": side, "K_usd": K, "p_side": r["p_side"], "w": r["w"], "q": r["q"], "y": r["Y"],
                "fee_win_i": r["fee"], "net": r["net"], "min_payout_1pct": r["min_payout_1pct"],
                "carve": r["carve"], "band_edge": r["band_edge"], "b": r["b"], "lean": r["lean"],
                "max_stake": r["max_stake"]}

    example_flat = {
        "inputs": {"S_usd": sn.S, "T": sn.T, "sigma": sn.sigv, "conf_bp": sn.CONF_BP, "max_age_s": 400,
                   "delta": sn.delta_dev, "stake": 10_000_000, "f_win_ppm": 20_000, "c_loss_ppm": 20_000,
                   "e_ref": 100_000 * PPM, "gamma_ppm": 10_000},
        "rows": [ex_row(side, K, r) for (side, K), r in sn.ex.items()]}
    assert len(example_flat["rows"]) == 6 and example_flat["rows"][0]["q"] == 278_623

    smile_rows = []
    for r in sn.e23["ladder"]:
        if r["K"] in (82_000.0, 84_000.0):
            lag_dev = r["lag"] * sn.delta23 / 5e-4
            smile_rows.append(ex_row("Above", int(r["K"]), sn.onchain(r["p"], r["w"] + lag_dev, 10, "Above")))
    assert [x["K_usd"] for x in smile_rows] == [82_000, 84_000]
    example_smile = {
        "inputs": {"expiry": "23OCT26", "conf_bp": sn.conf_bp_m0, "sigma_atm": sn.sig_atm, "delta": sn.delta23,
                   "stake": 10_000_000, "f_win_ppm": 20_000, "c_loss_ppm": 20_000, "e_ref": 100_000 * PPM,
                   "gamma_ppm": 10_000},
        "rows": smile_rows}

    rows18, step18, base18, sig18, _ = sn.spec_ladders["18OCT26"]
    T18 = sn.curves["expiries"]["18OCT26"]["info"]["T_years"]
    ks = [base18 + j * step18 for j in range(64)]
    mid_old = [sn.flat_mid(sn.S_snap, k, sig18, T18) for k in ks]
    mid_new = [sn.flat_mid(sn.S_snap * 1.03, k, sig18, T18) for k in ks]
    w_stale = [min(rows18[j]["w_ppm"], PPM - max(mid_old[j], mid_new[j])) for j in range(64)]
    largest = max(abs(a - b) for a, b in zip(mid_new, mid_old))
    assert largest == sn.vector[0] == 907_672
    for m in (mid_old, mid_new):
        assert all(m[j] >= m[j + 1] for j in range(63)) and all(m[j] + w_stale[j] <= PPM for j in range(64))
    assert all(w <= W_MAX_PPM for w in w_stale)
    cases = [{"elapsed_s": e, "admitted": admitted} for e, admitted in ((43_200, True), (908, True), (907, False), (600, False))]
    for cs in cases:
        assert (sn.allowed_ppm(cs["elapsed_s"], RATE_LIMIT_CAP_S) >= largest) == cs["admitted"]

    mid_ok = [r["mid_ppm"] for r in rows18]
    w_ok = [r["w_ppm"] for r in rows18]
    assert all(mid_ok[j] >= mid_ok[j + 1] for j in range(63)) and all(mid_ok[j] + w_ok[j] <= PPM for j in range(64))
    mono = list(mid_ok)
    mono[30] = mono[29] + 1
    j_hi = next(j for j in range(64) if mid_ok[j] >= 850_001)
    w_over_one = list(w_ok)
    w_over_one[j_hi] = PPM - mid_ok[j_hi] + 1
    assert w_over_one[j_hi] <= W_MAX_PPM
    j_lo = next(j for j in range(64) if mid_ok[j] <= 849_999)
    w_over_max = list(w_ok)
    w_over_max[j_lo] = W_MAX_PPM + 1
    bounds = [{"name": "unchanged", "mid": mid_ok, "w": w_ok, "expected": "ok"},
              {"name": "mid row 30 above row 29", "mid": mono, "w": w_ok, "expected": "MidNotMonotone"},
              {"name": "mid + w one over", "mid": mid_ok, "w": w_over_one, "expected": "RowOverOne"},
              {"name": "w one over the bound", "mid": mid_ok, "w": w_over_max, "expected": "WOverMax"}]

    return {
        "ntab": sn.NTAB,
        "constants": {"q_max_ppm": Q_MAX_PPM, "envelope_widen_ppm": sn.ENVELOPE_WIDEN_PPM,
                      "rate_limit_cap_s": RATE_LIMIT_CAP_S, "year": YEAR},
        "params": {"p_min_ppm": P_MIN_PPM, "p_max_ppm": P_MAX_PPM},
        "curves": curves, "tickets": tickets, "lerp": lerp_rows,
        "envelope_examples": envelope_examples, "example_flat": example_flat, "example_smile": example_smile,
        "post_curve": {"rate_limit_ppm": RATE_LIMIT_PPM, "w_max_ppm": W_MAX_PPM,
                       "stale": {"mid_old": mid_old, "mid_new": mid_new, "w": w_stale, "largest_move": largest,
                                 "cases": cases},
                       "bounds": bounds}}


# ---------------------------------------------------------------- caps
def new_state():
    return {"liab": [0] * 65, "win_basis": [0] * 65, "win_stake": [0] * 65, "bucket_above": [0] * 64,
            "bucket_below": [0] * 64, "premiums": 0, "total_basis": 0}


def add_ticket(st, side, j, y, b, stake):
    st["premiums"] += stake
    st["total_basis"] += b
    span = range(j + 1, 65) if side == "Above" else range(0, j + 1)
    for i in span:
        st["liab"][i] += y
        st["win_basis"][i] += b
        st["win_stake"][i] += stake
    st["bucket_above" if side == "Above" else "bucket_below"][j] += y


def exposure(st, c_loss):
    top = max(st["liab"][i] + sn.ceil_div(c_loss * (st["premiums"] - st["win_stake"][i]), PPM) for i in range(65))
    return max(0, top - st["premiums"])


def caps_scenarios():
    out = []
    n_ok = n_ticket = n_bucket = n_expiry = n_pool = n_rr3 = n_rr4 = 0
    for _ in range(300):
        while True:
            gamma, kappa = rng.randint(1_000, 50_000), rng.randint(2_000, 50_000)
            alpha, beta = rng.randint(5_000, 100_000), rng.randint(10_000, 250_000)
            c_loss = rng.randint(0, 100_000)
            if len({gamma, kappa, alpha, beta, c_loss}) == 5:
                break
        e_ref = rng.randint(50_000 * PPM, 150_000 * PPM)
        cap1, cap2, cap3, cap4 = (x * e_ref // PPM for x in (gamma, kappa, alpha, beta))
        pre_side = rng.choice(("Above", "Below"))
        st = new_state()
        pre = []
        for _ in range(rng.randint(0, 4)):
            j = rng.randint(16, 47)
            y = round(cap3 * rng.uniform(0.3, 1.2))
            stake = round(y * rng.uniform(0.1, 0.9))
            b = round(stake * rng.uniform(0.02, 0.5))
            pre.append({"side": pre_side, "j": j, "y": y, "stake": stake, "b": b})
            add_ticket(st, pre_side, j, y, b, stake)
        exposure_pre = exposure(st, c_loss)
        r_other = rng.randint(0, 2 * cap4)
        r = r_other + exposure_pre
        tickets = []
        for _ in range(rng.randint(3, 8)):
            side = pre_side if rng.random() < 0.5 else ("Below" if pre_side == "Above" else "Above")
            j = rng.randint(0, 63)
            y = round(cap1 * rng.uniform(0.05, 1.3))
            stake = round(y * rng.uniform(0.1, 0.9))
            b = round(stake * rng.uniform(0.02, 0.5))
            before = exposure(st, c_loss)
            nxt = {k: list(v) if isinstance(v, list) else v for k, v in st.items()}
            add_ticket(nxt, side, j, y, b, stake)
            after = exposure(nxt, c_loss)
            bucket = st["bucket_above" if side == "Above" else "bucket_below"][j]
            risk_reducing = after <= before
            if y > cap1:
                result = "TicketCap"
                n_ticket += 1
            elif bucket + y > cap2:
                result = "BucketFull"
                n_bucket += 1
            elif not risk_reducing and after > cap3:
                result = "ExpiryCapReached"
                n_expiry += 1
            elif not risk_reducing and r - before + after > cap4:
                result = "PoolCap"
                n_pool += 1
            else:
                result = "ok"
                n_ok += 1
                n_rr3 += risk_reducing and after > cap3
                n_rr4 += risk_reducing and r - before + after > cap4
                st = nxt
                r += after - before
            tickets.append({"side": side, "j": j, "y": y, "stake": stake, "b": b, "exposure_after": after,
                            "result": result})
        out.append({"e_ref": e_ref, "gamma_ppm": gamma, "kappa_ppm": kappa, "alpha_ppm": alpha, "beta_ppm": beta,
                    "c_loss_ppm": c_loss, "caps": {"cap1": cap1, "cap2": cap2, "cap3": cap3, "cap4": cap4},
                    "pre": pre, "exposure_pre": exposure_pre, "r_other": r_other, "tickets": tickets,
                    "final": {**st, "exposure": exposure(st, c_loss), "r": r}})
    for name, n in (("ok", n_ok), ("TicketCap", n_ticket), ("BucketFull", n_bucket), ("ExpiryCapReached", n_expiry),
                    ("PoolCap", n_pool), ("admitted risk-reducing over cap3", n_rr3),
                    ("admitted risk-reducing over cap4", n_rr4)):
        need("caps " + name, n, 20)
    return {"scenarios": out}


# ---------------------------------------------------------------- supply
def supply_json():
    expiries = []
    for _ in range(1000):
        h, B_e = rng.randint(0, 300_000 * PPM), rng.randint(1, 2_000 * PPM)
        minted_e = sn.supply(h + B_e) - sn.supply(h)
        rate_e = (minted_e << 32) // B_e
        mints = []
        for _ in range(rng.randint(1, 5)):
            b = rng.randint(1, B_e)
            mints.append({"b": b, "mint": (rate_e * b) >> 32})
        expiries.append({"h": h, "B_e": B_e, "minted_e": minted_e, "rate_e": rate_e, "mints": mints})
    return {"params": {"r0": sn.R0, "h_flat": sn.h_flat, "s_p": sn.s_p}, "cap": sn.cap,
            "table": [{"h": hu * PPM, "supply": sn.supply(hu * PPM)} for hu in (2_000, 10_000, 50_000, 100_000, 250_000, 1_000_000)],
            "expiries": expiries}


# ---------------------------------------------------------------- fees
def fees_json():
    cases = []
    n_eq_y = n_eq_w = 0
    for i in range(1000):
        stake = rng.randint(1_000_000, 1_000_000_000)
        if i < 50:
            Y = stake
        elif i >= 100 and rng.random() < 0.1:
            Y = rng.randint(1, stake - 1)
        else:
            Y = stake + rng.randint(1, 100 * stake)
        p_side = rng.randint(0, min(PPM, stake * PPM // Y))
        while True:
            f_win, c_loss = rng.randint(0, 100_000), rng.randint(0, 100_000)
            if f_win != c_loss:
                break
        premiums = stake + rng.randint(0, 50_000_000_000)
        win_stake_i = rng.randint(0, premiums)
        WS = rng.randint(0, premiums)
        W = WS if 50 <= i < 100 else WS + rng.randint(0, 1_000_000_000_000)
        n_eq_y += Y == stake
        n_eq_w += W == WS
        band_edge = stake - p_side * Y // PPM
        carve_if_lost = c_loss * stake // PPM
        cases.append({
            "stake": stake, "y": Y, "p_side": p_side, "f_win_ppm": f_win, "c_loss_ppm": c_loss,
            "premiums": premiums, "win_stake_i": win_stake_i, "W": W, "WS": WS,
            "fee_win_i": sn.ceil_div(f_win * (Y - stake), PPM) if Y > stake else 0,
            "fee_win": f_win * (W - WS) // PPM if W > WS else 0,
            "carve": c_loss * (premiums - WS) // PPM,
            "carve_i": sn.ceil_div(c_loss * (premiums - win_stake_i), PPM),
            "band_edge": band_edge, "carve_if_lost": carve_if_lost, "b": carve_if_lost + band_edge})
    need("fees Y == stake", n_eq_y, 50)
    need("fees W == WS", n_eq_w, 50)
    return {"cases": cases}


# ---------------------------------------------------------------- accumulator
def accumulator_json():
    i10 = {"ops": [{"op": "stake", "who": "A", "amount": 1},
                   {"op": "distribute", "amount": 50 * PPM},
                   {"op": "stake", "who": "B", "amount": 1000 * PPM},
                   {"op": "distribute", "amount": 10 * PPM},
                   {"op": "unstake", "who": "B", "amount": 400 * PPM},
                   {"op": "claim", "who": "B"},
                   {"op": "claim", "who": "A"}],
           "b_pending_after_stake": sn.pend_B_after_stake, "b_claim": sn.pend_B, "a_claim": sn.pend_A,
           "distributed": sn.distributed, "dust": sn.distributed - sn.pend_B - sn.pend_A}
    steps = []
    for _ in range(500):
        amount = rng.randint(1, 13 * 10**12)
        acc = rng.randint(0, 2**100)
        pending = rng.randint(0, 10**12)
        dmax = min(acc, ((2**64 - 1 - pending) << 64) // amount)
        diff = rng.randint(0, dmax) >> rng.randint(0, max(0, dmax.bit_length() - 1))
        assert amount * diff < 2**128 and pending + ((amount * diff) >> 64) < 2**64
        steps.append({"kind": "sync", "amount": amount, "acc": acc, "snap": acc - diff, "pending": pending,
                      "pending_after": pending + ((amount * diff) >> 64)})
    n_carry = 0

    def distribute_step(amount, carry, staked_total, acc):
        nonlocal n_carry
        inc = ((amount + carry) << 64) // staked_total if staked_total > 0 else 0
        if staked_total > 0 and acc + inc <= U128_MAX:
            acc_after, carry_after = acc + inc, 0
        else:
            acc_after, carry_after = acc, carry + amount
            n_carry += staked_total > 0
        steps.append({"kind": "distribute", "amount": amount, "carry": carry, "staked_total": staked_total,
                      "acc": acc, "acc_after": acc_after, "carry_after": carry_after})

    for _ in range(30):
        distribute_step(rng.randint(0, 10**12), rng.randint(0, 10**12), 0, rng.randint(0, 2**100))
    for _ in range(50):
        distribute_step(rng.randint(0, 10**12), rng.randint(0, 10**12), 1, rng.randint(0, 2**100))
    for _ in range(30):
        amount, carry = rng.randint(0, 10**12), rng.randint(0, 10**12)
        if amount + carry == 0:
            amount = 1
        distribute_step(amount, carry, rng.randint(1, 16 * (amount + carry)), rng.randint(2**128 - 2**60, U128_MAX))
    for _ in range(390):
        distribute_step(rng.randint(0, 10**12), rng.randint(0, 10**12), rng.randint(1, 13 * 10**12),
                        rng.randint(0, 2**100))
    need("accumulator carry-branch distributes", n_carry, 30)
    rng.shuffle(steps)
    assert len(steps) == 1000
    return {"i10": i10, "steps": steps}


# ---------------------------------------------------------------- ladder
def ladder_json():
    S, sigv = sn.S, sn.sigv
    table = []
    for days in (1, 2, 3, 6, 8):
        step = next(s for s in LADDER_STEPS if s >= S * sigv * math.sqrt(days / 365) / 8)
        table.append({"days": days, "step_usd": step, "base_usd": round(S / step) * step - 32 * step})
    expiries = {}
    for name, (rows, step, base, sig_atm_n, delta_n) in sn.spec_ladders.items():
        T_years = sn.curves["expiries"][name]["info"]["T_years"]
        secs = round(T_years * YEAR)
        out = []
        for r in rows:
            K_u = round(r["K"] * 1e8)
            lo, hi = sn.envelope_ppm(sn.S_snap_u, K_u, secs)
            out.append({"K_u": K_u, "mid": r["mid_ppm"], "w": r["w_ppm"], "listed": 0.08 <= r["p"] <= 0.92,
                        "lo": lo, "hi": hi})
        expiries[name] = {"T_years": T_years, "secs": secs, "sigma_atm": sig_atm_n, "delta": delta_n,
                          "step_usd": step, "base_usd": base, "rows": out}
    clamp_rows = []
    for r in sn.e18["ladder"]:
        mid = round(r["p"] * PPM)
        w_raw = max(0, min(W_MAX_PPM, round((r["w"] + r["lag"] * sn.delta18 / 5e-4) * PPM)))
        clamp_rows.append({"K_usd": int(r["K"]), "mid": mid, "w_raw": w_raw, "w": min(w_raw, PPM - mid)})
    assert sum(r["w"] != r["w_raw"] for r in clamp_rows) == 9
    return {"step_table": {"S_usd": S, "sigma": sigv, "rows": table},
            "spec": {"S_u": sn.S_snap_u, "conf_frac": 71.52 / 81448.58, "max_age_s": 400, "expiries": expiries},
            "clamp_18oct26": {"base_usd": 65_000, "step_usd": 500, "sigma_atm": sn.sa18, "delta": sn.delta18,
                              "rows": clamp_rows}}


# ---------------------------------------------------------------- main
def main():
    files = {"pricing.json": dump(pricing()), "caps.json": dump(caps_scenarios()), "supply.json": dump(supply_json()),
             "fees.json": dump(fees_json()), "accumulator.json": dump(accumulator_json()),
             "ladder.json": dump(ladder_json())}
    if shortfalls:
        print("coverage shortfall:\n  " + "\n  ".join(shortfalls), file=sys.stderr)
        return 1
    with open(CURVES_SRC, "rb") as f:
        curves_bytes = f.read()
    if "--check" in sys.argv[1:]:
        bad = []
        for name, text in files.items():
            path = os.path.join(HERE, name)
            if not os.path.exists(path) or open(path, "rb").read() != text.encode():
                bad.append(name)
        if not os.path.exists(CURVES_DST) or open(CURVES_DST, "rb").read() != curves_bytes:
            bad.append("smile/curves-2026-10-17.json")
        if bad:
            print("differs or missing: " + ", ".join(bad), file=sys.stderr)
            return 1
        return 0
    for name, text in files.items():
        with open(os.path.join(HERE, name), "wb") as f:
            f.write(text.encode())
    os.makedirs(os.path.dirname(CURVES_DST), exist_ok=True)
    shutil.copyfile(CURVES_SRC, CURVES_DST)
    return 0


if __name__ == "__main__":
    sys.exit(main())
