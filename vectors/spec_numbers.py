"""Every [C] number in SPEC.md. Run: python3 -I vectors/spec_numbers.py (from the repo root).

Pure Python 3.14, math.erfc only. Integer paths mirror the on-chain formulas of SPEC.md
sections 2 to 4 (micro-USDC, ppm, Q32, Q64) so the printed values are the ones the program
and pricing.ts must reproduce; floating-point parts are the keeper-side fit of section 3.2.
"""
import json, math, os, random

HERE = os.path.dirname(os.path.abspath(__file__))
YEAR = 31_536_000
PPM = 1_000_000
U128 = 2**128 - 1

def N(x): return 0.5 * math.erfc(-x / math.sqrt(2))
def phi(x): return math.exp(-x * x / 2) / math.sqrt(2 * math.pi)
def d12(F, K, sig, T):
    v = sig * math.sqrt(T); d1 = (math.log(F / K) + v * v / 2) / v; return d1, d1 - v
def ceil_div(a, b): return -(-a // b)

# ---------- 1. rents at 5,080 lamports per byte, (bytes + 128) x 5,080 [M0 5] ----------
RENT = 5080
def rent(n): return (n + 128) * RENT
accounts = {
    # name: bytes including the 8-byte discriminator; field lists in SPEC.md 5.1
    "Config": 8 + 9*32 + 15*4 + 6*8 + 1 + 1,
    "Pool": 8 + 8*8 + 4*16 + 2 + 2 + 1,
    "vault (SPL token account)": 165,
    "Market": 8 + 8 + 32 + 32 + 4 + (1 + 4 + 4 + 4) + 1 + 4 + 4 + 4 + 1,
    "Expiry": 8 + 3*520 + 2*512 + 2*256 + 18*8 + 5*4 + 4 + 32,
    "User": 8 + 32 + 8 + 8 + 1,
    "Position": 8 + 3*32 + 2*8 + 3*4 + 4*8 + 4,
    "Stake": 8 + 32 + 16 + 16 + 8 + 32 + 1,
    "LEAN mint (Token-2022, NonTransferable)": 82 + 83 + 1 + 2 + 2,
    "LEAN ATA (Token-2022, NonTransferable + ImmutableOwner)": 165 + 1 + 4 + 4 + 4 + 4,
    "mock USDC mint (SPL)": 82,
    "USDC ATA": 165,
    "PriceUpdateV2 (HermesUnique post)": 134,
}
print("# 1. rents")
for k, n in accounts.items():
    print(f"{k}: {n} B -> {rent(n):,} lamports = {rent(n)/1e9:.5f} SOL")
# Expiry zero_copy layout: every field offset aligned, payload a multiple of 8, no implicit padding
off = 0
for name, n, al in [("liab", 520, 8), ("win_basis", 520, 8), ("win_stake", 520, 8), ("bucket_above", 512, 8),
                    ("bucket_below", 512, 8), ("mid", 256, 4), ("w", 256, 4), ("18 x u64/i64", 144, 8),
                    ("5 x u32", 20, 4), ("4 x u8", 4, 1), ("market", 32, 1)]:
    assert off % al == 0, name
    off += n
assert off % 8 == 0 and off + 8 == accounts["Expiry"]
print(f"Expiry payload {off} B, multiple of 8: {off % 8 == 0}; total {off + 8} B")
for kb in (196_288, 320_000):
    print(f"program {kb:,} B: programdata rent {(kb + 45 + 128) * RENT / 1e9:.3f} SOL, peak during deploy about {2 * (kb + 45 + 128) * RENT / 1e9:.1f} SOL")

# ---------- 2. caps at a 100,000 USDC seed, e_ref = min(e, l_star) ----------
E = 100_000
print("\n# 2. caps at seed", E, "USDC (e_ref = e while e <= l_star)")
for name, ppm in [("gamma C1 per ticket payout", 10_000), ("kappa C2 per bucket gross payout", 20_000),
                  ("alpha C3 per expiry exposure", 40_000), ("beta C4 all expiries r", 100_000)]:
    print(f"{name}: {E*ppm/PPM:,.0f} USDC")
print("l_star Papertrade ratio: $5M cap / $100M TVL = 5% of seed above the seed ->", E + E * 5 // 100, "USDC")

# ---------- 3. lag term, ATM, sigma 40% ----------
print("\n# 3. lag term phi(d2) x delta / (sigma sqrt T), ATM, sigma 40%")
sig = 0.40
for label, delta in [("Lazer 5 bp", 5e-4),
                     ("mainnet push 90 s cap: conf 9.5 bp + sigma sqrt(90 s)", 9.5e-4 + sig*math.sqrt(90/YEAR)),
                     ("devnet push 400 s cap: conf 9.5 bp + sigma sqrt(400 s)", 9.5e-4 + sig*math.sqrt(400/YEAR))]:
    row = []
    for T_h in [6, 24, 72, 144]:
        T = T_h*3600/YEAR
        row.append(f"{T_h} h {phi(0)*delta/(sig*math.sqrt(T))*100:.2f} pt")
    print(f"{label} (delta {delta*1e4:.1f} bp): " + ", ".join(row))

# ---------- 4. on-chain pricing path (SPEC 3.3, 2.2, 4.2) on an empty expiry ----------
F_WIN = 20_000; C_LOSS = 20_000; R0 = 1000; GAMMA = 10_000
def onchain(p_up, w_frac, stake_usdc, side, mu=0, cap3_usdc=4000.0, e_ref_usdc=100_000.0):
    p_mid = round(p_up * PPM); wp = round(w_frac * PPM)
    p_side = p_mid if side == "Above" else PPM - p_mid
    assert 80_000 <= p_side <= 920_000
    stake = round(stake_usdc * PPM)
    p_adv = p_side + wp
    Y0 = stake * PPM // p_adv
    # empty expiry: max_i liab = Y0 in the winning intervals; losers' stake there is 0; carve term 0
    expo_after = max(0, Y0 - stake)
    u = min(PPM, expo_after * PPM // round(cap3_usdc * PPM))
    prem = mu * u * u // 10**12
    q = ceil_div(p_adv * (PPM + prem), PPM)
    Y = stake * PPM // q
    fee = ceil_div(F_WIN * (Y - stake), PPM)            # per-position fee, ceil (SPEC 4.2)
    net = Y - fee
    band_edge = stake - p_side * Y // PPM
    carve = C_LOSS * stake // PPM
    b = carve + band_edge
    mint = ((R0 << 32) * b) >> 32                        # rate_e = r0 << 32 while h + B_e <= h_flat
    cap1 = round(e_ref_usdc * PPM) * GAMMA // PPM
    max_stake = cap1 * q // PPM
    return dict(p_side=p_side, w=wp, prem=prem, q=q, Y=Y, fee=fee, net=net, mult=net/stake, min_payout_1pct=net*99//100,
                carve=carve, band_edge=band_edge, b=b, lean=mint, max_stake=max_stake)

def fmt(r):
    return (f"p_side {r['p_side']/1e4:.2f}% w {r['w']/1e4:.2f} pt prem {r['prem']} ppm q {r['q']} ppm | gross Y {r['Y']/1e6:.6f} "
            f"fee {r['fee']/1e6:.6f} net {r['net']/1e6:.6f} ({r['mult']:.2f}x) min_payout@1% {r['min_payout_1pct']/1e6:.2f} | "
            f"if lost: carve {r['carve']/1e6:.2f} band_edge {r['band_edge']/1e6:.6f} b {r['b']/1e6:.6f} -> {r['lean']/1e6:,.3f} LEAN | max stake {r['max_stake']/1e6:,.2f}")

S, T, sigv, u_band = 81_470, 6.1/365, 0.37, 0.05
CONF_BP = 9.5
delta_dev = CONF_BP*1e-4 + sigv*math.sqrt(400/YEAR)
print(f"\n# 4. flat-vol example: S {S:,}, 6.1 d, sigma 37%, band u 5%, devnet delta = conf {CONF_BP} bp + 0.37 sqrt(400 s/yr) = {delta_dev*1e4:.1f} bp, mu 0, $10")
def pup(K, s): return N(d12(S, K, s, T)[1])
ex = {}
for side, K in [("Above", 84_000), ("Above", 81_500), ("Below", 78_000), ("Above", 86_500), ("Below", 86_000), ("Above", 76_000), ("Below", 76_500)]:
    p = pup(K, sigv)
    ps = [pup(K, sigv*m) for m in (1-u_band, 1, 1+u_band)]
    band = (max(ps) - min(ps)) / 2
    d2 = d12(S, K, sigv, T)[1]
    lag = phi(d2) * delta_dev / (sigv*math.sqrt(T))
    p_side_f = p if side == "Above" else 1 - p
    if not (0.08 <= p_side_f <= 0.92):
        print(f"{side} {K:,}: p_side {p_side_f*100:.1f}% unlisted"); continue
    r = onchain(p, band + lag, 10, side)
    ex[(side, K)] = r
    print(f"{side} {K:,}: " + fmt(r))

# ---------- 5. real smile, 23OCT26, devnet delta ----------
d = json.load(open(os.path.join(HERE, "..", "spike", "smile", "curves-2026-10-17.json")))
e23 = d["expiries"]["23OCT26"]
F23 = e23["info"]["F"]
atm = min(e23["ladder"], key=lambda r: abs(r["K"] - F23))
sig_atm = atm["sigma"]
conf_bp_m0 = 71.52 / 81448.58 * 1e4                     # M0 judge read: conf 71.52 at 81,448.58
delta23 = conf_bp_m0*1e-4 + sig_atm*math.sqrt(400/YEAR)
print(f"\n# 5. real smile 23OCT26 ({e23['info']['days']:.3f} d, F {F23:,.2f}, sigma ATM {sig_atm*100:.2f}% at K {atm['K']:,.0f}); devnet delta = conf {conf_bp_m0:.2f} bp + sigma_atm sqrt(400 s/yr) = {delta23*1e4:.1f} bp; mu 0; $10")
for r in e23["ladder"]:
    if r["K"] in (82_000.0, 84_000.0):
        lag_dev = r["lag"] * delta23 / 5e-4            # JSON lag is at delta 5 bp; linear in delta
        res = onchain(r["p"], r["w"] + lag_dev, 10, "Above")
        print(f"Above {int(r['K']):,}: smile p {r['p']*100:.2f}% band {r['w']*100:.2f} pt lag {lag_dev*100:.2f} pt | " + fmt(res))

# ---------- 6. Supply(H), integers ----------
h_flat = 2_000 * PPM; s_p = 120_000 * PPM
def supply(H):
    if H <= h_flat: return R0 * H
    x = H - h_flat
    return R0 * h_flat + R0 * s_p * x // (s_p + x)
cap = R0 * (h_flat + s_p)
print(f"\n# 6. Supply(H): r0 {R0}/micro-USDC, h_flat {h_flat//PPM:,} USDC, s_p {s_p//PPM:,} USDC, cap {cap/1e6:,.0f} LEAN")
for Hu in (2_000, 10_000, 50_000, 100_000, 250_000, 1_000_000):
    H = Hu * PPM
    m = R0 if H <= h_flat else R0 * (s_p / (s_p + H - h_flat))**2
    print(f"H {Hu:>9,} USDC: supply {supply(H)/1e12:.1f}M LEAN, marginal {m:.1f} LEAN per USDC of basis")
# u128 headroom at the compiled bounds: r0 1e5 x s_p 1e13 micro x (H - h_flat) up to 1e15 micro
print(f"r0_max x s_p_max x H(1e9 USDC) = {1e5*1e13*1e15:.1e} < 2^128 = {2**128:.1e}; cap_max = r0_max x (h_flat_max + s_p_max) = {1e5*(1e12+1e13):.1e} base units < u64 {2**64:.1e}")

# ---------- 7. ladder step rule ----------
print("\n# 7. ladder step: smallest of {100, 250, 500, 1000, 2500} >= S sigma sqrt(tau) / 8; base = round(S / step) x step - 32 x step")
for days in (1, 2, 3, 6, 8):
    raw = S * sigv * math.sqrt(days/365) / 8
    step = next(s for s in (100, 250, 500, 1000, 2500) if s >= raw)
    base = round(S/step)*step - 32*step
    print(f"{days} d: raw {raw:.0f} -> step {step}, base {base:,}, top {base + 63*step:,}")

# ---------- 8. sanity envelope ----------
print("\n# 8. N(d2) envelope over sigma in [15%, 150%] (plus sigma_star when K > S), 6 d, widened 5 pt")
for K in (0.9*S, S, 1.03*S):
    vals = [pup(K, s) for s in (0.15, 1.50)]
    lo, hi = min(vals), max(vals)
    if K > S:
        vstar = math.sqrt(2*math.log(K/S)/T)
        if 0.15 <= vstar <= 1.5: hi = max(hi, pup(K, vstar))
    print(f"K {K:,.0f}: [{lo*100:.1f}%, {hi*100:.1f}%] widened [{max(0, lo-0.05)*100:.1f}%, {min(1, hi+0.05)*100:.1f}%]")

# ---------- 9. fee rounding: per-position ceil vs aggregate floor (SPEC 2.3, 4.2) ----------
random.seed(2); short_floor = 0; over_ceil = 0; max_res = 0
for _ in range(20_000):
    gains = [random.randrange(1, 100*PPM) for _ in range(random.randrange(2, 30))]
    agg = F_WIN*sum(gains)//PPM                      # fee_win at settle (floor)
    per_floor = sum(F_WIN*g//PPM for g in gains)
    per_ceil = sum(ceil_div(F_WIN*g, PPM) for g in gains)
    if per_floor < agg: short_floor += 1              # the v1 defect
    if per_ceil < agg: over_ceil += 1                 # must be 0
    max_res = max(max_res, per_ceil - agg)            # residual left in owed at close_expiry
print(f"\n# 9. fee rounding, 20,000 random expiries of 2 to 30 winners")
print(f"per-position floor sums below the aggregate floor in {short_floor} expiries (v1 defect); per-position ceil sums below it in {over_ceil}; residual owed at close <= n_winners, max seen {max_res} micro-USDC")

# ---------- 10. reward accumulator: u128 overflow and the 256-bit path (SPEC 4.6) ----------
acc = (50*PPM << 64) // 1                                  # 50 USDC distributed while staked_total == 1 base unit
amount = cap                                                # a cap-sized stake, base units
prod = amount * acc
print(f"\n# 10. accumulator: acc after 50 USDC over 1 base unit = {acc:.3e} (Q64); cap-sized stake {amount:.3e} base units")
print(f"amount x acc = {prod:.3e}: fits u128? {prod <= U128}; fits u256? {prod < 2**256}; (amount x acc) >> 64 = {prod >> 64:.3e} fits u128? {(prod >> 64) <= U128}")
print(f"acc capacity: 2^128 / 2^64 = {2**64/1e6:,.0f} USDC of dividends per staked base unit before acc itself overflows (distribute parks the amount in staker_carry instead of reverting)")

# ---------- 11. mint basis b = carve + band_edge: cost per 1,000 LEAN under the model (SPEC 4.3) ----------
print("\n# 11. expected trader cost per 1,000 LEAN under the model (true P = p_side), flat-vol example strikes, mu 0")
print("side  K       p_side   q        $ per 1,000 LEAN (b = carve + band_edge)   $ per 1,000 LEAN (b = (carve + band_edge) / (1 - p_side))")
for (side, K), r in ex.items():
    p = r["p_side"]/PPM; q = r["q"]/PPM
    stake = 1.0; Y = stake/q; fee = 0.02*(Y - stake); Yn = Y - fee
    Ecost = stake - p*Yn
    b = 0.02*stake + (stake - p*Y)
    Elean = (1-p)*R0*b
    Elean_alt = (1-p)*R0*b/(1-p)
    print(f"{side:5s} {K:>7,} {p:.3f}   {q:.4f}   {1000*Ecost/Elean:8.2f}                                   {1000*Ecost/Elean_alt:8.2f}")

# ---------- 12. I8 lower bound: sum mint_i >= minted_e - n_losers - ceil(B_e / 2^32) ----------
random.seed(1); worst = 0; viol = 0
for _ in range(20_000):
    h = random.randrange(0, 300_000*PPM)
    bs = [random.randrange(10_000, 50*PPM) for _ in range(random.randrange(1, 40))]
    B = sum(bs); minted = supply(h+B) - supply(h)
    rate = (minted << 32) // B
    s = sum((rate*bi) >> 32 for bi in bs)
    bound = minted - len(bs) - ceil_div(B, 2**32)
    worst = max(worst, minted - s)
    if s < bound: viol += 1
print(f"\n# 12. I8: minted_e - sum mint_i max {worst} base units over 20,000 expiries; bound minted_e - n_losers - ceil(B_e / 2^32) violated {viol} times")

# ---------- 13. KV writes per month (SPEC 6.2) ----------
print("\n# 13. KV writes per month (Paid includes 1,000,000)")
rows = [("fit:* every 5 min x 5 expiries", 288*5*30), ("post:* worst case 1/min x 5 viewed expiries", 1440*5*30),
        ("print:* 3 writes per expiry", 3*5*30//5*1), ("day:*", 30), ("claim:* 2 per claim at 300 claims/day", 600*30),
        ("rl:* 3 per send at 300 sends/day", 900*30), ("crank:lock 20/day", 600)]
tot = 0
for name, n in rows:
    tot += n; print(f"{name}: {n:,}")
print(f"total worst case {tot:,} < 1,000,000")

# ---------- 14. SOL floats (SPEC 6.3, 8) ----------
pos_rent = rent(accounts["Position"]) / 1e9; user_rent = rent(accounts["User"]) / 1e9; lean_ata = rent(accounts["LEAN ATA (Token-2022, NonTransferable + ImmutableOwner)"]) / 1e9
print(f"\n# 14. floats: Position rent {pos_rent:.5f} SOL (refunded at claim), User {user_rent:.5f} SOL (never refunded), LEAN ATA {lean_ata:.5f} SOL (claimer pays, not refunded)")
print(f"per wallet per day: 20 opens x ({pos_rent:.5f} + 0.000005) + User = {20*(pos_rent+5e-6)+user_rent:.4f} SOL -> budget 0.05 SOL")
print(f"global 0.5 SOL/day locked up to 8 d (plus 7 d grace on a stuck expiry) -> fee payer float 8 x 0.5 = 4 SOL, with margin 6 SOL; crank: {lean_ata:.5f} SOL per new LEAN holder, 1 SOL covers about {int(1/lean_ata)} holders")
