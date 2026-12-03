# The reference for the payout book test (book.test.ts): from the tickets of one date, the Expiry arrays the program
# books (SPEC 2.1 adds, exposure with the carve), and the chart the app should draw from them: runs of equal payout as
# bands with their price bounds, the worst case, and the bound the brief asks for, worst case versus exposure plus
# premiums within the carve. Written from the spec, not from the TypeScript under test. Reads JSON on stdin, writes
# JSON on stdout; every integer travels as a decimal string.
import json
import sys

N = 65


def ceil_div(a, b):
    return -(-a // b)


def books(c_loss_ppm, tickets):
    liab = [0] * N
    win_stake = [0] * N
    premiums = 0
    for t in tickets:
        premiums += t["stake"]
        span = range(t["j"] + 1, N) if t["side"] == "Above" else range(0, t["j"] + 1)
        for i in span:
            liab[i] += t["Y"]
            win_stake[i] += t["stake"]
    top = max(liab[i] + ceil_div(c_loss_ppm * (premiums - win_stake[i]), 10**6) for i in range(N))
    exposure = max(0, top - premiums)
    return liab, win_stake, premiums, exposure


def chart(liab, premiums, exposure, base, step, c_loss_ppm):
    k = lambda j: base + j * step
    bands = []
    for i, v in enumerate(liab):
        if bands and bands[-1]["pays"] == v:
            bands[-1]["to"] = i
        else:
            bands.append({"from": i, "to": i, "pays": v})
    for b in bands:
        b["lo"] = None if b["from"] == 0 else k(b["from"] - 1)
        b["hi"] = None if b["to"] == N - 1 else k(b["to"])
    worst = max(liab)
    carve_bound = ceil_div(c_loss_ppm * premiums, 10**6)
    gap = exposure + premiums - worst
    within = (0 <= gap <= carve_bound) if exposure > 0 else (worst <= premiums)
    return {"bands": bands, "worst": worst, "gap": gap, "carve_bound": carve_bound, "within": within}


def s(v):
    if isinstance(v, bool) or v is None:
        return v
    if isinstance(v, int):
        return str(v)
    if isinstance(v, list):
        return [s(x) for x in v]
    if isinstance(v, dict):
        return {a: s(b) for a, b in v.items()}
    return v


def main():
    q = json.load(sys.stdin)
    c = int(q["c_loss_ppm"])
    base, step = int(q["base"]), int(q["step"])
    tickets = [{"side": t["side"], "j": int(t["j"]), "stake": int(t["stake"]), "Y": int(t["Y"])} for t in q["tickets"]]
    liab, win_stake, premiums, exposure = books(c, tickets)
    out = {"liab": liab, "win_stake": win_stake, "premiums": premiums, "exposure": exposure}
    out.update(chart(liab, premiums, exposure, base, step, c))
    json.dump(s(out), sys.stdout)


main()
