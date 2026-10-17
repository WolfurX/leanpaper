#!/usr/bin/env python3 -I
"""Lean paper M1 vector generator. Pure Python 3 (stdlib only), run from anywhere: python3 -I vectors/gen.py [--check]

The oracle for program/programs/leanpaper/src/math/*.rs and worker/src/lib/*.ts. It imports vectors/spec_numbers.py as a
module (stdout silenced) so every [C] figure and every integer function of SPEC.md is reused unchanged, adds seeded random
vectors drawn by quota group so every production branch is hit, and writes

  vectors/{pricing,caps,supply,fees,ladder,accumulator,settle,stake}.json and a byte copy of spike/smile/curves-2026-10-17.json.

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


def open_ticket(c, side, j, stake, tau_s=None):
    """SPEC 3.3 line by line. Returns the result, the sub-case for the counters, x, t and the quote fields when ok.
    `tau_s` is the seconds to expiry at the open; it defaults to the curve's own."""
    tau = c["tau_s"] if tau_s is None else tau_s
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
    lo, hi = sn.envelope_ppm(c["S"], K_u, tau)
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


# ---------------------------------------------------------------- stake
def stake_json(mint_logs):
    """SPEC 4.3, 4.6 and 5.3 I8 and I10 in plain ints: the stake, unstake, distribute and claim sequences the litesvm
    stake tests replay, the mint log of the settle.json flows (kept here so settle.json stays byte-identical) and the
    near-cap mint. Its own rng, so no other file moves."""
    trng = random.Random(20261019)

    def sync(s, acc):
        s["pending"] += (s["amount"] * (acc - s["snap"])) >> 64
        s["snap"] = acc

    def distribute(p, amount):
        """SPEC 4.6: never reverts; the carry takes what the accumulator cannot. True when the carry took it."""
        inc = ((amount + p["carry"]) << 64) // p["staked_total"] if p["staked_total"] > 0 else 0
        carried = not (p["staked_total"] > 0 and p["acc"] + inc <= U128_MAX)
        if carried:
            p["carry"] += amount
        else:
            p["acc"] += inc
            p["carry"] = 0
        p["staker_pool"] += amount
        return carried

    def stake(p, s, amount):
        sync(s, p["acc"])
        s["amount"] += amount
        s["balance"] -= amount
        p["staked_total"] += amount

    def unstake(p, s, amount):
        sync(s, p["acc"])
        s["amount"] -= amount
        s["balance"] += amount
        p["staked_total"] -= amount

    def claim(p, s):
        sync(s, p["acc"])
        paid, s["pending"] = s["pending"], 0
        p["staker_pool"] -= paid
        return paid

    def fresh(balance=0):
        return {"amount": 0, "snap": 0, "pending": 0, "balance": balance}

    def pool():
        return {"acc": 0, "carry": 0, "staker_pool": 0, "staked_total": 0}

    # random: four stakers, 300 ops; a Stake PDA exists from a staker's first stake op on (no close_stake here)
    funding = 10**12
    who_all = ("A", "B", "C", "D")
    p, st = pool(), {w: fresh(funding) for w in who_all}
    has_stake = {w: False for w in who_all}
    ops, distributed, claimed, n_carry, n_claims, n_zero_claims = [], 0, 0, 0, 0, 0

    def record(op):
        ops.append({**op, "acc": p["acc"], "carry": p["carry"], "staker_pool": p["staker_pool"],
                    "staked_total": p["staked_total"]})

    def do_distribute(amount):
        nonlocal distributed, n_carry
        n_carry += distribute(p, amount)
        distributed += amount
        record({"op": "distribute", "amount": amount})

    def do_stake(w, amount):
        stake(p, st[w], amount)
        has_stake[w] = True
        record({"op": "stake", "who": w, "amount": amount, "pending": st[w]["pending"]})

    def do_unstake(w, amount):
        unstake(p, st[w], amount)
        record({"op": "unstake", "who": w, "amount": amount, "pending": st[w]["pending"]})

    do_distribute(trng.randint(1, 10**9))
    while len(ops) < 300:
        if len(ops) == 150:
            for w in who_all:
                if st[w]["amount"] > 0:
                    do_unstake(w, st[w]["amount"])
            do_distribute(trng.randint(1, 10**9))
            continue
        kind, w = trng.choice(("stake", "unstake", "distribute", "claim")), trng.choice(who_all)
        if kind == "distribute":
            do_distribute(trng.randint(1, 10**9))
            continue
        if kind in ("claim", "unstake") and not has_stake[w]:
            kind = "stake"
        if kind == "unstake" and st[w]["amount"] == 0:
            kind = "stake"
        if kind == "stake" and st[w]["balance"] == 0:
            kind = "unstake"
        if kind == "stake":
            do_stake(w, trng.randint(1, st[w]["balance"]))
        elif kind == "unstake":
            do_unstake(w, trng.randint(1, st[w]["amount"]))
        else:
            paid = claim(p, st[w])
            claimed += paid
            n_claims += 1
            n_zero_claims += paid == 0
            record({"op": "claim", "who": w, "paid": paid})
    need("stake random ops", len(ops), 300)
    need("stake random ops at most", 300 - len(ops), 0)
    need("stake random carry-branch distributes", n_carry, 2)
    need("stake random claims", n_claims, 20)
    need("stake random claims paying 0", n_zero_claims, 1)
    need("stake claims within distributed", distributed - claimed, 0)
    random_case = {"funding": funding, "ops": ops, "distributed": distributed, "claimed": claimed}

    # carry: 7 USDC with nobody staked, a 1,000 LEAN stake, 3 USDC; then the acc overflow tail of SPEC 5.3 I10
    first, second, third, fourth, amount = 7 * PPM, 3 * PPM, 2 * PPM, 4 * PPM, 1000 * PPM
    p, s = pool(), fresh(amount)
    distribute(p, first)
    carry_after_first, staker_pool_after_first = p["carry"], p["staker_pool"]
    stake(p, s, amount)
    distribute(p, second)
    acc, carry = p["acc"], p["carry"]
    unstake(p, s, amount)
    unstake_pending = s["pending"]
    p["acc"] = acc_max = U128_MAX
    distribute(p, third)
    assert p["carry"] == third and p["acc"] == acc_max
    stake(p, s, amount)
    assert s["pending"] == unstake_pending and s["snap"] == acc_max
    distribute(p, fourth)
    need("carry overflow leaves acc", p["acc"] - acc_max, 0)
    need("carry overflow leaves acc at most", acc_max - p["acc"], 0)
    carry_case = {"first": first, "stake": amount, "second": second, "carry_after_first": carry_after_first,
              "staker_pool_after_first": staker_pool_after_first, "acc": acc, "carry": carry,
              "unstake_pending": unstake_pending, "acc_max": acc_max, "third": third, "fourth": fourth,
              "carry_after_fourth": p["carry"], "staker_pool_after_fourth": p["staker_pool"]}

    # one_unit: a 1 base unit staker takes a 50 USDC dividend, then a stake of cap - 1 (A's unit is already minted)
    p, a, b = pool(), fresh(1), fresh(sn.cap - 1)
    stake(p, a, 1)
    distribute(p, 50 * PPM)
    stake(p, b, sn.cap - 1)
    b_pending = b["pending"]
    b_claim = claim(p, b)
    a_claim = claim(p, a)
    one_unit = {"a_stake": 1, "distribute": 50 * PPM, "b_stake": sn.cap - 1, "acc": p["acc"], "b_pending": b_pending,
                "b_claim": b_claim, "a_claim": a_claim}

    # cap: h at 1e9 USDC, one expiry of 1e9 USDC of basis, one loser holding all of it
    h = B_e = 10**15
    supply_before = sn.supply(h)
    minted_e = sn.supply(h + B_e) - supply_before
    rate_e = (minted_e << 32) // B_e
    mint = (rate_e * B_e) >> 32
    need("cap never over", sn.cap - (supply_before + mint), 0)
    cap = {"h": h, "B_e": B_e, "supply_before": supply_before, "minted_e": minted_e, "rate_e": rate_e, "b": B_e,
           "mint": mint, "cap": sn.cap}
    return {"random": random_case, "carry": carry_case, "one_unit": one_unit, "cap": cap, "flows": mint_logs}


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


# ---------------------------------------------------------------- settle
DAY = 86_400
TS0 = 1_792_742_400                     # 2026-10-23 08:00 UTC, the first expiry of every flow
USDC = PPM
SETTLE_GRACE_S = 604_800                # the Expiry snapshot of the default Config
SETTLE_WINDOW_S = 900
SETTLE_MAX_CONF_BP = 100
L_STAR = 105_000 * USDC
SEED = 100_000 * USDC
OWNER_USDC = 1_000_000_000 * USDC
DEFAULT_CAPS = {"alpha_ppm": 40_000, "beta_ppm": 100_000, "gamma_ppm": 10_000, "kappa_ppm": 20_000}
WIDE_CAPS = {"alpha_ppm": 100_000, "beta_ppm": 250_000, "gamma_ppm": 50_000, "kappa_ppm": 50_000}


def i_star(base, step, price):
    """SPEC 1.2: #{ j : K_j <= S_T } over the 64 strikes."""
    return 0 if price < base else min(64, (price - base) // step + 1)


class Ledger:
    """The pool and expiry ledger of SPEC 2.1 to 2.3 and 4.2 in plain ints. Every method applies one op and appends it
    with the values the program must show afterwards."""

    def __init__(self, c, caps):
        self.c, self.caps = c, caps
        self.pool = {"e": SEED, "r": 0, "e_ref": min(SEED, L_STAR), "premiums_open": 0, "unclaimed": 0,
                     "staker_pool": 0, "staker_carry": 0, "dev_accrued": 0, "n_open": 0, "n_live": 0}
        self.vault, self.owner_usdc = SEED, OWNER_USDC
        self.clock = TS0 - c["tau_s"]
        self.config = {"f": c["f_win_ppm"], "c": c["c_loss_ppm"]}
        self.ex, self.pos, self.ops = {}, [], []
        self.h, self.mint_log = 0, {}

    def snap(self):
        return {k: self.pool[k] for k in ("e", "r", "e_ref", "premiums_open", "unclaimed", "staker_pool", "dev_accrued")}

    def emit(self, op):
        self.ops.append(op)
        return op

    def deposit(self, amount):
        p = self.pool
        p["e"] += amount
        p["e_ref"] = max(p["e_ref"], min(p["e"], L_STAR))
        self.vault += amount
        self.owner_usdc -= amount
        return self.emit({"op": "deposit", "amount": amount, "e": p["e"], "e_ref": p["e_ref"]})

    def withdraw(self, amount):
        p = self.pool
        p["e"] -= amount
        p["e_ref"] = min(p["e"], L_STAR)
        self.vault -= amount
        return self.emit({"op": "withdraw", "amount": amount, "e": p["e"], "e_ref": p["e_ref"]})

    def create(self, k):
        self.ex[k] = {"ts": TS0 + k * DAY, "st": new_state(), "exposure": 0, "status": "Open", "owed": 0,
                      "f": self.config["f"], "c": self.config["c"], "record": None, "n_open": 0, "i_star": 0,
                      "fee_win": 0, "rate_e": 0}
        self.pool["n_open"] += 1
        self.pool["n_live"] += 1
        return self.emit({"op": "create_expiry", "k": k, "n_open": self.pool["n_open"], "n_live": self.pool["n_live"]})

    def post_curve(self, k):
        return self.emit({"op": "post_curve", "k": k})

    def set_params(self, f_win_ppm, c_loss_ppm, settle_grace_s):
        self.config = {"f": f_win_ppm, "c": c_loss_ppm}
        return self.emit({"op": "set_params", "f_win_ppm": f_win_ppm, "c_loss_ppm": c_loss_ppm,
                          "settle_grace_s": settle_grace_s})

    def set_clock(self, t):
        self.clock = t
        return self.emit({"op": "clock", "t": t})

    def open(self, k, side, j, stake):
        """SPEC 3.3 at tau = ts - clock, then the admission checks of 2.2 in the order of caps_scenarios."""
        ex, p = self.ex[k], self.pool
        op = {"op": "open", "k": k, "side": side, "j": j, "stake": stake}
        r = open_ticket(self.c, side, j, stake, ex["ts"] - self.clock)
        if r["result"] != "ok":
            op["result"] = r["result"]
            return self.emit(op)
        q = r["quote"]
        nxt = {key: list(v) if isinstance(v, list) else v for key, v in ex["st"].items()}
        add_ticket(nxt, side, j, q["Y"], q["b"], stake)
        before, after = ex["exposure"], exposure(nxt, ex["c"])
        bucket = ex["st"]["bucket_above" if side == "Above" else "bucket_below"][j]
        cap1, cap2, cap3, cap4 = (self.caps[x] * p["e_ref"] // PPM
                                  for x in ("gamma_ppm", "kappa_ppm", "alpha_ppm", "beta_ppm"))
        risk_reducing = after <= before
        if q["Y"] > cap1:
            op["result"] = "TicketCap"
        elif bucket + q["Y"] > cap2:
            op["result"] = "BucketFull"
        elif not risk_reducing and after > cap3:
            op["result"] = "ExpiryCapReached"
        elif not risk_reducing and p["r"] - before + after > cap4:
            op["result"] = "PoolCap"
        else:
            ex["st"], ex["exposure"] = nxt, after
            ex["n_open"] += 1
            p["r"] += after - before
            p["premiums_open"] += stake
            self.vault += stake
            self.owner_usdc -= stake
            self.pos.append({"k": k, "side": side, "j": j, "stake": stake, "y": q["Y"], "b": q["b"], "claimed": False})
            op.update(result="ok", seq=len(self.pos) - 1, y=q["Y"], net=q["net"], b=q["b"], exposure_after=after,
                      r=p["r"])
        return self.emit(op)

    def record(self, k, price, conf, publish_time):
        """PushEarliest, admitted records only (SPEC 1.2): inside the window by the clock and by publish_time."""
        ex = self.ex[k]
        ts = ex["ts"]
        assert ex["status"] == "Open" and self.clock <= ts + SETTLE_WINDOW_S and price > 0
        assert ts <= publish_time <= ts + SETTLE_WINDOW_S
        assert ex["record"] is None or publish_time < ex["record"][2]
        ex["record"] = (price, conf, publish_time)
        return self.emit({"op": "record", "k": k, "price": price, "conf": conf, "publish_time": publish_time,
                          "result": "ok"})

    def release(self, ex):
        p = self.pool
        p["premiums_open"] -= ex["st"]["premiums"]
        p["r"] -= ex["exposure"]
        p["n_live"] -= 1

    def void_accounting(self, ex):
        ex["owed"] = ex["st"]["premiums"]
        self.pool["unclaimed"] += ex["owed"]
        self.release(ex)
        ex["status"] = "Voided"

    def settle(self, k, print_=None):
        """`print_` is (price, conf, publish_time, prev_publish_time) for HermesUnique; None settles the record."""
        ex, p = self.ex[k], self.pool
        ts, st = ex["ts"], ex["st"]
        op = {"op": "settle", "k": k}
        assert ex["status"] == "Open"
        if print_ is None:
            price, conf, _ = ex["record"]
            assert self.clock >= ts + SETTLE_WINDOW_S
        else:
            price, conf, publish_time, prev = print_
            assert prev < ts <= publish_time and ts <= self.clock <= ts + SETTLE_GRACE_S
            op.update(price=price, conf=conf, publish_time=publish_time, prev_publish_time=prev)
        assert price > 0
        if conf * 10_000 > price * SETTLE_MAX_CONF_BP:
            self.void_accounting(ex)
        else:
            base, step = self.c["base_u"], self.c["step_u"]
            i = i_star(base, step, price)
            w, ws = st["liab"][i], st["win_stake"][i]
            ls = st["premiums"] - ws
            fee_win = ex["f"] * (w - ws) // PPM if w > ws else 0
            carve = ex["c"] * ls // PPM
            p["e"] += st["premiums"] - w - carve
            ex["owed"] = w - fee_win
            p["unclaimed"] += ex["owed"]
            self.release(ex)
            fees = fee_win + carve
            half = fees // 2
            p["dev_accrued"] += fees - half
            floor_e = max(L_STAR, p["r"])
            if p["e"] > floor_e:
                half += p["e"] - floor_e
                p["e"] = floor_e
            p["e_ref"] = min(p["e"], L_STAR)
            p["staker_pool"] += half
            p["staker_carry"] += half
            B_e = st["total_basis"] - st["win_basis"][i]
            minted_e = sn.supply(self.h + B_e) - sn.supply(self.h)
            ex["rate_e"] = (minted_e << 32) // B_e if B_e > 0 else 0
            self.h += B_e
            self.mint_log[str(len(self.ops))] = {"B_e": B_e, "minted_e": minted_e, "rate_e": ex["rate_e"]}
            ex["status"], ex["i_star"], ex["fee_win"] = "Settled", i, fee_win
            op.update(i_star=i, W=w, WS=ws, fee_win=fee_win, carve=carve)
        op.update(status=ex["status"], owed=ex["owed"], pool=self.snap())
        return self.emit(op)

    def void(self, k):
        ex = self.ex[k]
        assert ex["status"] == "Open" and self.clock > ex["ts"] + SETTLE_GRACE_S
        self.void_accounting(ex)
        return self.emit({"op": "void", "k": k, "owed": ex["owed"], "pool": self.snap()})

    @staticmethod
    def won(pos, i):
        return i >= pos["j"] + 1 if pos["side"] == "Above" else i <= pos["j"]

    def outcome(self, pos):
        ex = self.ex[pos["k"]]
        if ex["status"] == "Voided":
            return "Void"
        return "Won" if self.won(pos, ex["i_star"]) else "Lost"

    def claim(self, seq):
        pos = self.pos[seq]
        ex, p = self.ex[pos["k"]], self.pool
        assert ex["status"] != "Open" and not pos["claimed"]
        outcome = self.outcome(pos)
        gain = pos["y"] - pos["stake"]
        amount = {"Won": pos["y"] - (sn.ceil_div(ex["f"] * gain, PPM) if gain > 0 else 0), "Lost": 0,
                  "Void": pos["stake"]}[outcome]
        if outcome == "Lost":
            self.mint_log[str(len(self.ops))] = {"mint": (ex["rate_e"] * pos["b"]) >> 32}
        pos["claimed"] = True
        ex["owed"] -= amount
        ex["n_open"] -= 1
        p["unclaimed"] -= amount
        self.vault -= amount
        self.owner_usdc += amount
        return self.emit({"op": "claim", "k": pos["k"], "seq": seq, "outcome": outcome, "amount": amount,
                          "owed": ex["owed"], "unclaimed": p["unclaimed"]})

    def close(self, k):
        ex, p = self.ex[k], self.pool
        assert ex["status"] != "Open" and ex["n_open"] == 0
        residual = ex["owed"]
        p["e"] += residual
        p["unclaimed"] -= residual
        p["n_open"] -= 1
        ex["owed"] = 0
        return self.emit({"op": "close", "k": k, "residual": residual, "pool": self.snap()})

    def flow(self, curve_id, mode, **extra):
        keys = ("e", "r", "e_ref", "premiums_open", "unclaimed", "staker_pool", "staker_carry", "dev_accrued",
                "n_open", "n_live")
        return {"curve": curve_id, "mode": mode, "seed": SEED, "ts": TS0, "params": {**self.caps, "l_star": L_STAR},
                "ops": self.ops, "final": {**{k: self.pool[k] for k in keys}, "vault": self.vault,
                                           "owner_usdc": self.owner_usdc}, **extra}


def rows_ok(c, side, tau):
    """The rows a ticket of `side` is admitted on by the pricing rules alone, at `tau` seconds to expiry."""
    return [j for j in range(64) if open_ticket(c, side, j, 10 * USDC, tau)["result"] == "ok"]


def snapshot_swap(c):
    """Config values that differ from the curve's own, set after the expiries exist (SPEC 5.3 I14)."""
    return (0 if c["f_win_ppm"] == 100_000 else 100_000, 100_000 if c["c_loss_ppm"] == 0 else 0)


def settle_json(curves):
    srng = random.Random(20261018)          # never the shared rng: the six files above must stay byte-identical
    honest = [c for c in curves if c["kind"] == "honest"]

    def admit(L, k, sides, js, lo, hi):
        """One open redrawn until the model admits it, at most 50 draws."""
        for _ in range(50):
            op = L.open(k, srng.choice(sides), srng.choice(js), srng.randint(lo, hi) * USDC)
            if op["result"] == "ok":
                return op
        need("open admitted in 50 draws", 0, 1)

    def begin(L, ks):
        for k in ks:
            L.create(k)
        for k in ks:
            L.post_curve(k)
        f, cl = snapshot_swap(L.c)
        L.set_params(f, cl, 1_209_600)

    def claim_all(L, order):
        left = {}
        for seq in order:
            left[L.pos[seq]["k"]] = left.get(L.pos[seq]["k"], 0) + 1
        for seq in order:
            L.claim(seq)
            k = L.pos[seq]["k"]
            left[k] -= 1
            if left[k] == 0:
                L.close(k)

    # flow: PushEarliest, the record, the sweep, both sides across four buckets
    for c in honest:
        both = sorted(set(rows_ok(c, "Above", c["tau_s"])) & set(rows_ok(c, "Below", c["tau_s"])))
        if c["tau_s"] <= 6 * DAY and len(both) >= 4:
            break
    js = [both[i * (len(both) - 1) // 3] for i in range(4)]
    L = Ledger(c, DEFAULT_CAPS)
    L.deposit(30_000 * USDC)
    L.withdraw(5_000 * USDC)
    begin(L, [0])
    for _ in range(16):
        admit(L, 0, ("Above", "Below"), js, 10, 200)
    price = c["base_u"] + js[1] * c["step_u"] + c["step_u"] // 2
    L.set_clock(TS0 + 20)
    L.record(0, price, price * 10 // 10_000, TS0 + 7)
    L.set_clock(TS0 + SETTLE_WINDOW_S)
    swept = L.settle(0)["pool"]
    order = list(range(len(L.pos)))
    srng.shuffle(order)
    claim_all(L, order)
    flow = L.flow(c["id"], "PushEarliest")
    flow_log = L.mint_log
    need("flow Won claims", sum(o.get("outcome") == "Won" for o in L.ops), 1)
    need("flow Lost claims", sum(o.get("outcome") == "Lost" for o in L.ops), 1)
    assert swept["e"] == L_STAR and swept["r"] == 0     # the sweep took e down to max(l_star, r)

    # i12: HermesUnique, three expiries, every cap refusal, a void, a conf void, claims in random order, 1,000 ops
    cap1 = DEFAULT_CAPS["gamma_ppm"] * L_STAR // PPM                  # e_ref is 105,000 USDC after the deposit
    for c in honest[honest.index(c) + 1:]:
        ok_rows = {(side, k): rows_ok(c, side, c["tau_s"] + k * DAY) for side in ("Above", "Below") for k in range(3)}
        probe = next(((side, j) for side in ("Above", "Below") for j in ok_rows[(side, 0)]
                      if open_ticket(c, side, j, 100 * USDC)["quote"]["Y"] > cap1), None)
        if c["tau_s"] <= 6 * DAY and probe and all(ok_rows.values()):
            break
    L = Ledger(c, DEFAULT_CAPS)
    L.deposit(30_000 * USDC)
    L.withdraw(5_000 * USDC)
    begin(L, [0, 1, 2])
    budget = [1000 - len(L.ops) - 5 - 3]        # ops left for opens and claims, after the settles and the closes
    results = {}

    def put(k, side, j, stake):
        res = L.open(k, side, j, stake)["result"]
        budget[0] -= 2 if res == "ok" else 1
        results[res] = results.get(res, 0) + 1
        return res

    def rand_open():
        k, side = srng.choice((0, 1, 2)), srng.choice(("Above", "Below"))
        put(k, side, srng.choice(ok_rows[(side, k)]), srng.randint(1, 100) * USDC)

    def run(k, want, rows):
        """100 USDC Above opens cycling `rows` until the model refuses with `want`."""
        for n in range(300):
            if put(k, "Above", rows[n % len(rows)], 100 * USDC) == want:
                return
        need(f"{want} run", 0, 1)

    above0 = ok_rows[("Above", 0)]
    by_p_side = sorted((j for j in above0 if open_ticket(c, "Above", j, 100 * USDC)["quote"]["Y"] <= cap1),
                       key=lambda j: c["mid"][j])
    for _ in range(150):
        rand_open()
    assert put(0, probe[0], probe[1], 100 * USDC) == "TicketCap"
    run(0, "BucketFull", [max(above0, key=lambda j: c["mid"][j])])
    run(0, "ExpiryCapReached", by_p_side)
    run(1, "ExpiryCapReached", by_p_side)
    run(2, "PoolCap", by_p_side)
    need("op budget after the forced phases", budget[0], 1)
    while budget[0] > 0:
        if budget[0] == 1:
            assert put(0, probe[0], probe[1], 100 * USDC) == "TicketCap"
        else:
            rand_open()

    def mixed_price(k):
        """A price inside the ladder, redrawn until the expiry has both winners and losers."""
        for _ in range(50):
            price = c["base_u"] + srng.randint(0, 63 * c["step_u"])
            i = i_star(c["base_u"], c["step_u"], price)
            won = [L.won(p, i) for p in L.pos if p["k"] == k]
            if any(won) and not all(won):
                return price
        need("mixed price", 0, 1)
        return c["base_u"]

    ts = [TS0 + k * DAY for k in range(3)]
    price = mixed_price(2)
    L.set_clock(ts[2] + 1)
    L.settle(2, (price, price * 50 // 10_000, ts[2] + 1, ts[2] - 5))
    L.set_clock(TS0 + 604_801)
    L.void(0)
    price = c["base_u"] + srng.randint(0, 63 * c["step_u"])
    L.settle(1, (price, price * SETTLE_MAX_CONF_BP // 10_000 + 1, ts[1] + 2, ts[1] - 3))
    order = list(range(len(L.pos)))
    srng.shuffle(order)
    need("i12 expiries with positions", len({p["k"] for p in L.pos}), 3)
    claim_all(L, order)
    i12 = L.flow(c["id"], "HermesUnique")
    i12_log = L.mint_log
    need("i12 ops at least 1,000", len(L.ops), 1000)
    need("i12 ops at most 1,000", 2000 - len(L.ops), 1000)
    need("i12 admitted", len(L.pos), 100)
    for name in ("TicketCap", "BucketFull", "ExpiryCapReached", "PoolCap"):
        need("i12 " + name, results.get(name, 0), 1)
    for name in ("Won", "Lost", "Void"):
        need("i12 " + name + " claims", sum(o.get("outcome") == name for o in L.ops), 1)

    # i13: 2 to 30 winners under the wide caps, the print one half step above K_40 so i_star = 41
    ns = (2, 3, 4, 5, 7, 10, 13, 17, 21, 25, 28, 30)

    def low(c, side):
        return [j for j in rows_ok(c, side, c["tau_s"]) if j < 40]

    pool_c = [x for x in honest if x["f_win_ppm"] > 0 and low(x, "Above") and low(x, "Below")]
    need("i13 curves", len(pool_c), len(ns))
    i13, i13_logs = [], []
    for n, c in zip(ns, pool_c):
        L = Ledger(c, WIDE_CAPS)
        begin(L, [0])
        sides = ["Above"] * n + ["Below"] * srng.randint(1, 3)
        srng.shuffle(sides)
        for side in sides:
            admit(L, 0, (side,), low(c, side), 1, 150)
        price = c["base_u"] + 40 * c["step_u"] + c["step_u"] // 2
        L.set_clock(TS0 + 1)
        L.settle(0, (price, price * 10 // 10_000, TS0 + 1, TS0 - 1))
        winners = [p for p in L.pos if p["side"] == "Above"]
        owed = L.ex[0]["owed"]
        floors = sum(p["y"] - L.ex[0]["f"] * (p["y"] - p["stake"]) // PPM for p in winners)
        order = list(range(len(L.pos)))
        srng.shuffle(order)
        claim_all(L, order)
        i13.append(L.flow(c["id"], "HermesUnique", winners=len(winners), floor_sum_exceeds_owed=floors > owed))
        i13_logs.append(L.mint_log)
    need("i13 floor_sum_exceeds_owed", sum(f["floor_sum_exceeds_owed"] for f in i13), 1)

    stars = []
    for _ in range(200):
        step = srng.choice(LADDER_STEPS) * 10**8
        base = srng.randint(10_000, 140_000) * 10**8
        stars.append((base, step, base + srng.randint(-2 * step, 66 * step)))
    for base, step in ((65_000 * 10**8, 500 * 10**8), (20_000 * 10**8, 2_500 * 10**8)):
        k63 = base + 63 * step
        stars += [(base, step, p) for p in (base - 1, base, k63 - 1, k63, k63 + step)]
    star_rows = [{"base_u": b, "step_u": st, "price": p, "i_star": i_star(b, st, p)} for b, st, p in stars]
    need("i_star below base", sum(r["i_star"] == 0 for r in star_rows), 5)
    need("i_star at 64", sum(r["i_star"] == 64 for r in star_rows), 5)
    need("i_star in 1..63", sum(0 < r["i_star"] < 64 for r in star_rows), 100)

    return ({"flow": flow, "i12": i12, "i13": i13, "i_star": star_rows},
            {"flow": flow_log, "i12": i12_log, "i13": i13_logs})


# ---------------------------------------------------------------- main
def main():
    pr = pricing()
    settle, mint_logs = settle_json(pr["curves"])
    files = {"pricing.json": dump(pr), "caps.json": dump(caps_scenarios()), "supply.json": dump(supply_json()),
             "fees.json": dump(fees_json()), "accumulator.json": dump(accumulator_json()),
             "ladder.json": dump(ladder_json()), "settle.json": dump(settle),
             "stake.json": dump(stake_json(mint_logs))}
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
