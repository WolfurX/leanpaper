"""Every [C] number in SPEC.md. Run: python3 -I vectors/spec_numbers.py (from the repo root).

Pure Python 3.14, math.erfc only. Integer paths mirror the on-chain formulas of SPEC.md
sections 2 to 4 (micro-USDC, ppm, Q32, Q64) so the printed values are the ones the program
and pricing.ts must reproduce; floating-point parts are the keeper-side fit of section 3.2.
"""
import json, math, os, random, sys
sys.dont_write_bytecode = True          # section 16 imports spike/smile/smile.py; spike/ is read-only and gets no __pycache__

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
    "Config": 8 + 9*32 + 14*4 + 6*8 + 1 + 1,              # 14 x u32: revision 6 dropped mu_ppm with the utilisation premium
    "Pool": 8 + 8*8 + 4*16 + 2 + 2 + 1,
    "vault (SPL token account)": 165,
    "Market": 8 + 8 + 32 + 32 + 4 + (1 + 4 + 4 + 4) + 1 + 4 + 4 + 4 + 1,
    "Expiry": 8 + 3*520 + 2*512 + 2*256 + 18*8 + 5*4 + 4 + 32,
    "User": 8 + 32 + 8 + 8 + 1,
    "Position": 8 + 3*32 + 2*8 + 3*4 + 4*8 + 4,
    "Stake": 8 + 32 + 16 + 16 + 8 + 32 + 1,
    "LEAN mint (Token-2022, NonTransferable)": 82 + 83 + 1 + 2 + 2,
    # Token-2022 account: 165 base + 1 AccountType + one 4-byte TLV header (2 type + 2 len, no data) per
    # zero-size extension, ImmutableOwner and NonTransferableAccount (spl-token-2022-interface 2.1.0
    # try_calculate_account_len); revision 2 counted 182 B
    "LEAN ATA (Token-2022, NonTransferable + ImmutableOwner)": 165 + 1 + 4 + 4,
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
F_WIN = 20_000; C_LOSS = 20_000; R0 = 100; GAMMA = 10_000    # r0 100: Papertrade's flat 100 per $1, the copied value (revision 6; revision 5 had 1,000)
def onchain(p_up, w_frac, stake_usdc, side, e_ref_usdc=100_000.0):
    p_mid = round(p_up * PPM); wp = round(w_frac * PPM)
    p_side = p_mid if side == "Above" else PPM - p_mid
    assert 80_000 <= p_side <= 920_000
    stake = round(stake_usdc * PPM)
    q = p_side + wp                                       # the price; no utilisation premium in v1 (SPEC 3.3, revision 6)
    Y = stake * PPM // q
    fee = ceil_div(F_WIN * (Y - stake), PPM)            # per-position fee, ceil (SPEC 4.2)
    net = Y - fee
    band_edge = stake - p_side * Y // PPM
    carve = C_LOSS * stake // PPM
    b = carve + band_edge
    mint = ((R0 << 32) * b) >> 32                        # rate_e = r0 << 32 while h + B_e <= h_flat
    cap1 = round(e_ref_usdc * PPM) * GAMMA // PPM
    max_stake = cap1 * q // PPM
    # min_payout: the 1% floor, then floored to the cent (SPEC 7.3) so the floor shown is the floor sent; the raw
    # floor 35,019,245 would show as $35.02 by rounding while the chain enforced less (revision 4 defect)
    min_payout = (net * (PPM - 10_000) // PPM) // 10_000 * 10_000
    return dict(p_side=p_side, w=wp, q=q, Y=Y, fee=fee, net=net, mult=net/stake, min_payout_1pct=min_payout,
                min_payout_raw=net * (PPM - 10_000) // PPM, carve=carve, band_edge=band_edge, b=b, lean=mint, max_stake=max_stake)

def fmt(r):
    return (f"p_side {r['p_side']/1e4:.2f}% w {r['w']/1e4:.2f} pt q {r['q']} ppm | gross Y {r['Y']/1e6:.6f} "
            f"fee {r['fee']/1e6:.6f} net {r['net']/1e6:.6f} ({r['mult']:.2f}x) min_payout@1% {r['min_payout_1pct']:,} = ${r['min_payout_1pct']/1e6:.2f} (raw floor {r['min_payout_raw']:,}) | "
            f"if lost: carve {r['carve']/1e6:.2f} band_edge {r['band_edge']/1e6:.6f} b {r['b']/1e6:.6f} -> {r['lean']/1e6:,.4f} LEAN ({r['lean']:,} base units) | max stake {r['max_stake']/1e6:,.2f}")

S, T, sigv, u_band = 81_470, 6.1/365, 0.37, 0.05
CONF_BP = 9.5
delta_dev = CONF_BP*1e-4 + sigv*math.sqrt(400/YEAR)
print(f"\n# 4. flat-vol example: S {S:,}, 6.1 d, sigma 37%, band u 5%, devnet delta = conf {CONF_BP} bp + 0.37 sqrt(400 s/yr) = {delta_dev*1e4:.1f} bp, $10; r0 {R0}")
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
per_usdc = {k: r["lean"] / 10 / 1e6 for k, r in ex.items()}            # LEAN minted per USDC of stake lost, flat window
print("LEAN per USDC lost (mint / stake, h <= h_flat): " + ", ".join(f"{s} {K:,} {v:.1f}" for (s, K), v in per_usdc.items())
      + f"; range {min(per_usdc.values()):.1f} to {max(per_usdc.values()):.1f}; Papertrade 98 per $1 of gross loss [PT 1.2]; at r0 1,000 (question 6) ten times these")

# ---------- 5. real smile, 23OCT26, devnet delta ----------
d = json.load(open(os.path.join(HERE, "..", "spike", "smile", "curves-2026-10-17.json")))
e23 = d["expiries"]["23OCT26"]
F23 = e23["info"]["F"]
atm = min(e23["ladder"], key=lambda r: abs(r["K"] - F23))
sig_atm = atm["sigma"]
conf_bp_m0 = 71.52 / 81448.58 * 1e4                     # M0 judge read: conf 71.52 at 81,448.58
delta23 = conf_bp_m0*1e-4 + sig_atm*math.sqrt(400/YEAR)
print(f"\n# 5. real smile 23OCT26 ({e23['info']['days']:.3f} d, F {F23:,.2f}, sigma ATM {sig_atm*100:.2f}% at K {atm['K']:,.0f}); devnet delta = conf {conf_bp_m0:.2f} bp + sigma_atm sqrt(400 s/yr) = {delta23*1e4:.1f} bp; $10; r0 {R0}")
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
print(f"\n# 6. Supply(H): r0 {R0}/micro-USDC, h_flat {h_flat//PPM:,} USDC, s_p {s_p//PPM:,} USDC, cap {cap/1e6:,.0f} LEAN (at r0 1,000: {10*cap/1e6:,.0f}, question 6)")
for Hu in (2_000, 10_000, 50_000, 100_000, 250_000, 1_000_000):
    H = Hu * PPM
    m = R0 if H <= h_flat else R0 * (s_p / (s_p + H - h_flat))**2
    print(f"H {Hu:>9,} USDC: supply {supply(H)/1e12:.2f}M LEAN, marginal {m:.2f} LEAN per USDC of basis")
# u128 headroom at the compiled bounds: r0 1e5 x s_p 1e13 micro x (H - h_flat) up to 1e15 micro
print(f"r0_max x s_p_max x H(1e9 USDC) = {1e5*1e13*1e15:.1e} < 2^128 = {2**128:.1e}; cap_max = r0_max x (h_flat_max + s_p_max) = {1e5*(1e12+1e13):.1e} base units < u64 {2**64:.1e}")

# ---------- 7. ladder step rule ----------
print("\n# 7. ladder step: smallest of {100, 250, 500, 1000, 2500} >= S sigma_atm sqrt(tau_years) / 8; base = round(S / step) x step - 32 x step")
for days in (1, 2, 3, 6, 8):
    raw = S * sigv * math.sqrt(days/365) / 8
    step = next(s for s in (100, 250, 500, 1000, 2500) if s >= raw)
    base = round(S/step)*step - 32*step
    print(f"{days} d: raw {raw:.0f} -> step {step}, base {base:,}, top {base + 63*step:,}")

# ---------- Q32 integer path of lane-math section 7, as the program and pricing.ts compute it ----------
ONE = 1 << 32
NTAB = [round(N(-8 + i/64) * 2**32) for i in range(1025)]
def isqrt(n):
    if n < 2: return n
    x = 1 << ((n.bit_length() + 1) // 2)                # Rust: 1 << ((128 - leading_zeros + 1) / 2)
    while True:
        y = (x + n // x) >> 1
        if y >= x: return x
        x = y
def tdiv(n, m): return -((-n) // m) if n < 0 else n // m   # truncate toward zero, as Rust i128 / and TS BigInt /
def ln_ratio(f, k):
    """ln(f / k) in Q32 by 2 atanh(z); None when |z| > 0.35 (f / k outside about [0.482, 2.077])."""
    z = tdiv((f - k) << 32, f + k)
    if abs(z) > ONE * 35 // 100: return None
    z2 = (z * z) >> 32; term = z; s = z
    for n in (3, 5, 7, 9):
        term = (term * z2) >> 32; s += tdiv(term, n)
    return 2 * s
def n_cdf(dq):
    x = dq + 8 * ONE
    if x <= 0: return 0
    if x >= 16 * ONE: return 1 << 32
    i = x >> 26; frac = x & ((1 << 26) - 1)
    return NTAB[i] + (((NTAB[i + 1] - NTAB[i]) * frac) >> 26)
def p_above_q32(f, k, sigma_bp, secs):
    """None when ln_ratio is None; the envelope caller then takes 1 << 32 if k < f else 0."""
    sig = (sigma_bp << 32) // 10_000
    v2_q64 = sig * sig * secs // YEAR
    v = isqrt(v2_q64); v2 = v2_q64 >> 32
    if v == 0: return (1 << 32) if f > k else 0
    ln = ln_ratio(f, k)
    if ln is None: return None
    return n_cdf(tdiv((ln - v2 // 2) << 32, v))
def sigma_star_bp(k, s, secs):
    """sigma_star = sqrt(2 ln(K / S) / tau_years) for K > S, in bp, from integers only (SPEC 3.3):
    ln_q32 = ln_ratio(K, S) (None: no sigma_star); tau_q32 = (tau_s << 32) / YEAR; sig2_q32 = (2 ln_q32 << 32) / tau_q32;
    sigma_q32 = isqrt(sig2_q32 << 32); bp = (sigma_q32 x 10_000 + 2^31) >> 32 (round to the nearest bp)."""
    ln = ln_ratio(k, s)
    if ln is None or ln <= 0: return None
    tau_q32 = (secs << 32) // YEAR
    sigma_q32 = isqrt((((2 * ln) << 32) // tau_q32) << 32)
    return (sigma_q32 * 10_000 + (1 << 31)) >> 32
ENVELOPE_WIDEN_PPM = 100_000
def envelope_ppm(S_u, K_u, secs, widen=ENVELOPE_WIDEN_PPM):
    """lo, hi in ppm over sigma in {1,500 bp, 15,000 bp} plus sigma_star when K > S and inside that range.
    lo is floored and hi ceiled from Q32 to ppm; ln_ratio None gives p = 1 << 32 (K < S) or 0 (K > S) for every sigma."""
    sigs = [1_500, 15_000]
    if K_u > S_u:
        ss = sigma_star_bp(K_u, S_u, secs)
        if ss is not None and 1_500 <= ss <= 15_000: sigs.append(ss)
    ps = []
    for sb in sigs:
        p = p_above_q32(S_u, K_u, sb, secs)
        ps.append(((1 << 32) if K_u < S_u else 0) if p is None else p)
    lo = (min(ps) * PPM) >> 32
    hi = -((-(max(ps) * PPM)) >> 32)
    return max(0, lo - widen), min(PPM, hi + widen)

# ---------- 8. sanity envelope ----------
print(f"\n# 8. N(d2) envelope over sigma in [15%, 150%] (plus sigma_star when K > S), 6 d, widened {ENVELOPE_WIDEN_PPM:,} ppm each way (revision 4; revision 3 had 50,000)")
secs6 = round(T * YEAR); S_u = round(S * 1e8)
for label, K in (("0.9 S", 0.9*S), ("S", S), ("S + 30 (81,500: sigma_star just inside the range)", 81_500.0), ("1.03 S", 1.03*S)):
    vals = [pup(K, s) for s in (0.15, 1.50)]
    lo, hi = min(vals), max(vals)
    if K > S:
        vstar = math.sqrt(2*math.log(K/S)/T)
        if 0.15 <= vstar <= 1.5: hi = max(hi, pup(K, vstar))
    lo_i, hi_i = envelope_ppm(S_u, round(K*1e8), secs6)
    print(f"K {label} {K:,.0f}: raw [{lo*100:.1f}%, {hi*100:.1f}%] widened float [{max(0, lo-ENVELOPE_WIDEN_PPM/1e6)*100:.1f}%, {min(1, hi+ENVELOPE_WIDEN_PPM/1e6)*100:.1f}%], Q32 integer path [{lo_i:,}, {hi_i:,}] ppm")
print(f"stolen-key case: p_mid 85,000 ppm at K = 0.9 S, 6 d refused: {envelope_ppm(S_u, round(0.9*S*1e8), secs6)[0] > 85_000}; "
      f"at the money a true {pup(S, 0.15)*100:.1f}% line may be posted as low as {envelope_ppm(S_u, S_u, secs6)[0]/1e4:.1f}%, a mispricing of about {pup(S, 0.15)*100 - envelope_ppm(S_u, S_u, secs6)[0]/1e4:.0f} pt that the caps and the rate limit bound, not the envelope")
for K in (81_500.0, 84_000.0):
    print(f"sigma_star at K {K:,.0f}, 6 d: float {math.sqrt(2*math.log(K/S)/T)*1e4:.0f} bp, Q32 recipe {sigma_star_bp(round(K*1e8), S_u, secs6)} bp")
# where sigma_star enters the set: sqrt(2 ln(K/S) / tau) >= 15% <=> K/S >= exp(0.15^2 tau / 2); the integer recipe agrees to the step of the scan
ratio_float = math.exp(0.15**2 * T / 2)
ratio_q32 = next(1 + i*1e-5 for i in range(1, 1000) if (sigma_star_bp(round(S*(1 + i*1e-5)*1e8), S_u, secs6) or 0) >= 1_500)
print(f"sigma_star enters [15%, 150%] once K / S >= {ratio_float:.6f} (float); first K / S on a 1e-5 grid where the Q32 recipe gives >= 1,500 bp: {ratio_q32:.5f} -> the spec's 'K / S >= 1.0002'")
print(f"ln_ratio None boundary: K/S 0.48 {'None' if ln_ratio(round(0.48*S*1e8), S_u) is None else 'Some'}, 0.49 {'None' if ln_ratio(round(0.49*S*1e8), S_u) is None else 'Some'}, 2.07 {'None' if ln_ratio(round(2.07*S*1e8), S_u) is None else 'Some'}, 2.08 {'None' if ln_ratio(round(2.08*S*1e8), S_u) is None else 'Some'}")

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

# ---------- 10. reward accumulator with per-staker acc_snapshot (SPEC 4.6, I10) ----------
# sync: pending += (amount x (acc - acc_snapshot)) >> 64; acc_snapshot = acc. stake and unstake sync once
# before changing amount. Between two syncs amount is constant and part of staked_total at every distribute,
# so amount x (acc - acc_snapshot) <= sum_k amount x (d_k << 64) / staked_total_k <= (sum_k d_k) << 64 < 2^128:
# u128 is enough, no 256-bit intermediate.
acc = (50*PPM << 64) // 1                                  # 50 USDC distributed while staked_total == 1 base unit
print(f"\n# 10. accumulator: acc after 50 USDC over 1 base unit = {acc:.3e} (Q64) fits u128? {acc <= U128}; a cap-sized stake ({cap:.3e} base units) "
      f"made after it syncs on acc - acc_snapshot = 0, product 0; the 1-unit staker's product is {1*acc:.3e} <= 50 USDC << 64 = {50*PPM << 64:.3e}")
print(f"acc capacity: 2^128 / 2^64 = {2**64/1e6:,.0f} USDC of dividends per staked base unit before acc itself overflows (distribute parks the amount in staker_carry instead of reverting)")
print(f"distribute: (amount + carry) << 64 with amount + carry < 2^64 fits u128: {((2**64 - 1) << 64) <= U128}")

# I10 vector: A holds 1 base unit; 50 USDC distributed; B stakes 1,000 LEAN; 10 USDC distributed; B unstakes 400 LEAN; both claim
class St:
    def __init__(s): s.amount = 0; s.snap = 0; s.pending = 0
acc = 0; staked_total = 0; distributed = 0
def sync(s):
    s.pending += (s.amount * (acc - s.snap)) >> 64; s.snap = acc
def distribute(d):
    global acc, distributed
    acc += (d << 64) // staked_total; distributed += d
A, B = St(), St()
sync(A); A.amount += 1; staked_total += 1
distribute(50*PPM)
sync(B); B.amount += 1000*PPM; staked_total += 1000*PPM                  # pending stays 0: snapshot taken at stake
pend_B_after_stake = B.pending
distribute(10*PPM)
sync(B); B.amount -= 400*PPM; staked_total -= 400*PPM                    # unstake: one sync before the change
pend_B = B.pending; B.pending = 0                                         # claim_rewards
sync(A); pend_A = A.pending; A.pending = 0
print(f"I10 vector: B.pending after stake {pend_B_after_stake}; after 10 USDC and unstake 400 LEAN: B claims {pend_B} micro-USDC; A claims {pend_A}; "
      f"total {pend_B + pend_A} <= distributed {distributed}: {pend_B + pend_A <= distributed}; dust {distributed - pend_B - pend_A} micro-USDC stays in staker_pool")

# random simulation: 6 stakers, 200,000 ops; the revision 2 textbook debt reset over-claims, the snapshot never does
def sim(mode, seed=7, n=200_000):
    rnd = random.Random(seed); a = 0; total = 0; dist = 0; claimed = 0; worst = 0
    st = [dict(a=0, d=0, p=0, s=0) for _ in range(6)]
    def sy(x):
        if mode == "debt":
            o = (x['a'] * a) >> 64; x['p'] += o - x['d']; x['d'] = o
        else:
            x['p'] += (x['a'] * (a - x['s'])) >> 64; x['s'] = a
    for _ in range(n):
        r = rnd.random(); x = rnd.choice(st)
        if r < 0.3:
            amt = rnd.randrange(1, 50); sy(x); x['a'] += amt; total += amt
            if mode == "debt": x['d'] = (x['a'] * a) >> 64
        elif r < 0.6 and x['a'] > 0:
            amt = rnd.randrange(1, x['a'] + 1); sy(x); x['a'] -= amt; total -= amt
            if mode == "debt": x['d'] = (x['a'] * a) >> 64
        elif r < 0.8 and total > 0:
            amt = rnd.randrange(1, 7); dist += amt; a += (amt << 64) // total
        else:
            sy(x); claimed += x['p']; x['p'] = 0
        worst = max(worst, claimed - dist)
    return worst
print(f"200,000 random ops, 6 stakers: max (claimed - distributed) with debt = floor(amount x acc) reset after each change: {sim('debt')} micro-USDC (over-claim); with acc_snapshot: {sim('snap')}")

# ---------- 11. mint basis b = carve + band_edge: cost per 100 LEAN under the model (SPEC 4.3) ----------
LOT = 100                                                 # LEAN per lot priced below; at r0 100 the dollar figures are the ones revision 5 printed per 1,000 LEAN
print(f"\n# 11. expected trader cost per {LOT} LEAN under the model (true P = p_side), flat-vol example strikes, r0 {R0}")
print(f"side  K       p_side   q        $/{LOT} LEAN: b = carve + band_edge     (carve + band_edge) / (1 - p_side)   memo band_edge / (1 - p_side)")
costs = {}
for (side, K), r in ex.items():
    p = r["p_side"]/PPM; q = r["q"]/PPM
    stake = 1.0; Y = stake/q; fee = 0.02*(Y - stake); Yn = Y - fee
    Ecost = stake - p*Yn
    be = stake - p*Y                                     # band edge, the expected house take from the risk terms
    b = 0.02*stake + be
    Elean = (1-p)*R0*b
    Elean_alt = (1-p)*R0*b/(1-p)
    Elean_memo = (1-p)*R0*be/(1-p)                       # the memo's basis: no carve in it
    costs[(side, K)] = LOT*Ecost/Elean
    print(f"{side:5s} {K:>7,} {p:.3f}   {q:.4f}   {LOT*Ecost/Elean:8.2f}                              {LOT*Ecost/Elean_alt:8.2f}                          {LOT*Ecost/Elean_memo:8.2f}")
wing = min(costs[("Above", 86_500)], costs[("Below", 76_500)]); atm = costs[("Above", 81_500)]; k84 = costs[("Above", 84_000)]
print(f"wing discount against the ATM ticket: {(atm - wing)/atm*100:.0f}% (${wing:.2f} vs ${atm:.2f}); Above 84,000 at ${k84:.2f} sits {(k84 - wing)/wing*100:.0f}% above the wings (SPEC question 1)")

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
print("\n# 13. KV writes per month (Paid includes 1,000,000); the bound is real only because of the global 1,000 sends/day cap")
SENDS_DAY = 1000; CRANK_CALLS_DAY = 100; CLAIMS_DAY = 300            # the two [I] figures: self-paid opens and IP counts are unbounded, these are assumptions
LAZY_POST_S = 45; POSTS_DAY_PER_DATE = 86_400 // LAZY_POST_S          # 1,920: the lazy post fires whenever a viewed date's curve is older than 45 s (k = 1 isolate)
CLAIM_PASSES_DAY = 1 + 288                                            # the 15 8 trigger plus every */5 firing; crank:sol is written once per pass
def kv_rows(claims_day):
    return [("fit:* every 5 min x 5 expiries", 288*5*30), (f"post:* worst case {POSTS_DAY_PER_DATE:,}/day x 5 viewed expiries (45 s lazy threshold, k = 1)", POSTS_DAY_PER_DATE*5*30),
            ("print:* 3 writes per expiry", 3*5*30//5*1), ("day:*", 30), (f"claim:* 2 per claim at {claims_day:,} claims/day [I, an assumption, not a budget]", 2*claims_day*30),
            (f"rl:* 3 per send at the {SENDS_DAY:,} sends/day global cap", 3*SENDS_DAY*30),
            (f"rl:crank:* 1 per visitor crank call at {CRANK_CALLS_DAY}/day [I, an assumption, not a budget]", CRANK_CALLS_DAY*30),
            (f"crank:sol:* 1 per claim pass, accumulated inside the pass, <= {CLAIM_PASSES_DAY}/day", CLAIM_PASSES_DAY*30), ("crank:lock 20/day", 600)]
tot = 0
for name, n in kv_rows(CLAIMS_DAY):
    tot += n; print(f"{name}: {n:,}")
print(f"total {tot:,} < 1,000,000; $5 per extra million above the plan [CF]")
print(f"at 1,000 claims a day: {sum(n for _, n in kv_rows(1000)):,} < 1,000,000 still")
print(f"without the sends cap: 0.5 SOL/day of 10,000-lamport fee-only sends allows {int(0.5e9 // 10_000):,} sends/day; the 1 write/s rl:g key caps it at 86,400/day = {86400*3*30:,} rl:* writes/month")

# ---------- 14. SOL floats (SPEC 6.3, 8) ----------
pos_rent = rent(accounts["Position"]) / 1e9; user_rent = rent(accounts["User"]) / 1e9; lean_ata = rent(accounts["LEAN ATA (Token-2022, NonTransferable + ImmutableOwner)"]) / 1e9
usdc_ata = rent(accounts["USDC ATA"]) / 1e9
print(f"\n# 14. floats: Position rent {pos_rent:.5f} SOL (refunded at claim), User {user_rent:.5f} SOL (never refunded), LEAN ATA {lean_ata:.5f} SOL ({rent(accounts['LEAN ATA (Token-2022, NonTransferable + ImmutableOwner)']):,} lamports, the claim's fee payer pays, not refunded), USDC ATA {usdc_ata:.5f} SOL (faucet or claim fee payer)")
print(f"per wallet per day through /api/send: 20 opens x ({pos_rent:.5f} + 0.00001 fee, two signatures) + User + USDC ATA (faucet) + LEAN ATA (first lost claim) = {20*(pos_rent+1e-5)+user_rent+usdc_ata+lean_ata:.4f} SOL -> budget 0.05 SOL")
CRANK_DAY = 0.3; CRANK_RESERVE = 0.05; RUN_DAYS = 30; GLOBAL_DAY = 0.5; FEE_PAYER_FLOAT = 6; FEE_PAYER_LOW = 1.0
print(f"global {GLOBAL_DAY} SOL/day locked up to 8 d (plus 7 d grace on a stuck expiry) -> fee payer float 8 x 0.5 = 4 SOL, with margin {FEE_PAYER_FLOAT} SOL; "
      f"User rent, ATAs and fees are permanent spends inside the same budget, so at the cap the float lasts {FEE_PAYER_FLOAT/GLOBAL_DAY:.0f} days: /api/house low line at {FEE_PAYER_LOW} SOL ({FEE_PAYER_LOW/GLOBAL_DAY:.0f} days), refill to {FEE_PAYER_FLOAT} SOL")
crank_float = CRANK_DAY * RUN_DAYS + CRANK_RESERVE
print(f"crank: {lean_ata:.5f} SOL per new LEAN holder, 1 SOL covers about {int(1/lean_ata)} holders; daily budget {CRANK_DAY} SOL = about {int(CRANK_DAY/lean_ata)} LEAN ATAs a day, then owners claim; "
      f"settlement reserve {CRANK_RESERVE} SOL below which the claim pass creates no ATA; float = budget x {RUN_DAYS} days + reserve = {crank_float:.2f} SOL (at a 0.1 SOL budget {0.1*RUN_DAYS + CRANK_RESERVE:.2f} SOL)")
expiry_rent = rent(accounts["Expiry"]) / 1e9; market_rent = rent(accounts["Market"]) / 1e9
VOL_DAYS = 30                                                          # calendar days M4 to M7 at the worst-case post rate
vol_day = POSTS_DAY_PER_DATE * 5 * 5_000 / 1e9
vol_worst = VOL_DAYS*vol_day + 5*expiry_rent; VOL_FLOAT = 1.6
print(f"vol authority: create_expiry rent {expiry_rent:.5f} SOL x 5 dates = {5*expiry_rent:.3f} SOL in flight (refunded at close_expiry); lazy post_curve at 5,000 lamports, up to {POSTS_DAY_PER_DATE:,} posts per viewed date a day x 5 dates = {vol_day:.3f} SOL a day, "
      f"{VOL_DAYS} days = {VOL_DAYS*vol_day:.2f} SOL; worst case {vol_worst:.3f} SOL -> float {VOL_FLOAT} SOL (revision 4's 1.5 was under it)")
total = 3.5 + FEE_PAYER_FLOAT + crank_float + VOL_FLOAT + 0.05
print(f"admin: create_market rent {market_rent:.5f} SOL plus set_params and set_keys at 5,000 lamports a call -> float 0.05 SOL; "
      f"total devnet SOL: deployer 3.5 + fee payer {FEE_PAYER_FLOAT} + crank {crank_float:.2f} + vol authority {VOL_FLOAT} + admin 0.05 = {total:.2f} SOL (with the crank budget at 0.1 SOL a day: {total - crank_float + 0.1*RUN_DAYS + CRANK_RESERVE:.2f})")

# ---------- 15. lerp on a falling segment: truncating vs floor division (SPEC 3.3) ----------
a0, a1, f = 500_000, 499_999, 32_768
d = (a1 - a0) * f
def tdiv(n, m): return -((-n) // m) if n < 0 else n // m                 # truncate toward zero, as Rust i64 / and TS BigInt /
print(f"\n# 15. lerp of mid 500,000 -> 499,999 at f = 32,768: truncating division gives {a0 + tdiv(d, 65_536)} (Rust, TS, the spec); Python // would give {a0 + d // 65_536}")

# ---------- 16. envelope pass over every postable fit in curves-2026-10-17.json (SPEC 3.3, M1 check) ----------
# Ladders rebuilt per SPEC 1.1 from the fit's own SVI params: step from the fit's ATM vol at k = ln(S / F), centred base,
# S = the snapshot index as the push spot. The envelope must admit every listed strike (8 to 92%) of every postable fit.
import importlib.util
_spec = importlib.util.spec_from_file_location("smile", os.path.join(HERE, "..", "spike", "smile", "smile.py"))
smile_mod = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(smile_mod)
curves = json.load(open(os.path.join(HERE, "..", "spike", "smile", "curves-2026-10-17.json")))     # section 15 reused the name d
S_snap = curves["spot"]; S_snap_u = round(S_snap * 1e8)
CONF_BP_DEV = max(5e-4, 71.52 / 81448.58)
print(f"\n# 16. envelope over every postable fit, spec ladders, S {S_snap:,.2f}, widened {ENVELOPE_WIDEN_PPM:,} ppm (revision 3's 50,000 refused 4 strikes of 18OCT26 and the ATM 81,500 of 23OCT26)")
spec_ladders = {}
for nm, e in curves["expiries"].items():
    info = e["info"]
    if not info["post_ok"] or info["days"] > 8: continue
    Tn, Fn, p = info["T_years"], info["F"], info["params"]
    smi = smile_mod.Smile("svi", [p["a"], p["b"], p["rho"], p["m"], p["sigma"]], Tn, None, None)
    sig_atm_n = smi.iv(math.log(S_snap / Fn))
    step = next(s for s in (100, 250, 500, 1000, 2500) if s >= S_snap * sig_atm_n * math.sqrt(Tn) / 8)
    base = round(S_snap / step) * step - 32 * step
    delta_n = CONF_BP_DEV + sig_atm_n * math.sqrt(400 / YEAR)
    smile_mod.NSTRIKE = 64; smile_mod.STEP = step
    rows = smile_mod.ladder_for(smi, Fn, Tn, S_snap, base)
    secs = round(Tn * YEAR)
    listed = 0; refused = []; refused_old = []
    for r in rows:
        mid = round(r["p"] * PPM); lag = r["lag"] * delta_n / smile_mod.LAG_BP
        w = max(0, min(150_000, PPM - mid, round((r["w"] + lag) * PPM)))
        r["mid_ppm"], r["w_ppm"] = mid, w
        if 0.08 <= r["p"] <= 0.92:
            listed += 1
            lo, hi = envelope_ppm(S_snap_u, round(r["K"] * 1e8), secs)
            if not (lo <= mid <= hi): refused.append((int(r["K"]), mid, lo, hi))
            lo3, hi3 = envelope_ppm(S_snap_u, round(r["K"] * 1e8), secs, 50_000)
            if not (lo3 <= mid <= hi3): refused_old.append((int(r["K"]), mid, lo3, hi3))
    spec_ladders[nm] = (rows, step, base, sig_atm_n, delta_n)
    print(f"{nm} {info['days']:.2f} d sigma_atm {sig_atm_n*100:.2f}% step {step} ladder {base:,}..{base + 63*step:,} listed {listed}: refused at {ENVELOPE_WIDEN_PPM:,} {len(refused)} {refused}; at 50,000 {len(refused_old)} {refused_old}")

# ---------- 17. keeper clamp w_j <= 1e6 - mid_j (SPEC 3.2) ----------
e18 = curves["expiries"]["18OCT26"]; sa18 = min(e18["ladder"], key=lambda r: abs(r["K"] - e18["info"]["F"]))["sigma"]
delta18 = CONF_BP_DEV + sa18 * math.sqrt(400 / YEAR)
print(f"\n# 17. w clamp: the smile lane's flat 18OCT26 ladder (base 65,000, step 500) with the devnet delta {delta18*1e4:.2f} bp; rows where mid + w passes 1e6 before the clamp")
for r in e18["ladder"]:
    mid = round(r["p"] * PPM); w_raw = max(0, min(150_000, round((r["w"] + r["lag"] * delta18 / 5e-4) * PPM)))
    if mid + w_raw > PPM:
        print(f"K {int(r['K']):,}: mid {mid:,} w {w_raw} sum {mid + w_raw:,} -> clamped w {min(w_raw, PPM - mid)}, sum {mid + min(w_raw, PPM - mid):,}")
print("the spec ladders of section 16 (centred, step from the ATM vol) reach about 4 sigma and have no such row today; a 1 d ladder at low vol does")

# ---------- 18. post_curve rate limit at short tenor (SPEC 3.4) ----------
print("\n# 18. rate limit: ATM digital move for a one-sigma spot move over the elapsed time at 30% realised vol, implied 16%, against allowed = 30,000 ppm x elapsed / 30")
# the move is measured over the same elapsed time as the allowance (revision 4 compared a 45 s move with every allowance)
for tau_s, label in ((21_600, "6 h devnet cutoff"), (3_600, "1 h mainnet cutoff")):
    out = []
    for elapsed in (45, 60, 90):
        dp = phi(0) * 0.30 * math.sqrt(elapsed / YEAR) / (0.16 * math.sqrt(tau_s / YEAR))
        allowed = 30_000 * elapsed / 30 / PPM
        out.append(f"elapsed {elapsed} s: one-sigma move {dp*100:.2f} pt, allowed {allowed*100:.1f} pt, P(refused) {2*(1 - N(allowed/dp))*100:.1f}% ({allowed/dp:.2f} sigma)")
    print(f"{label}: " + "; ".join(out))

# ---------- 19. max_stake: the largest stake the 2.2 admission path admits, by binary search (SPEC 7.10) ----------
def admission(stake, q, bucket=0, exposure_before=0, r_before=0, e_ref=100_000 * PPM, premiums=0):
    """Empty-expiry simplification of SPEC 2.2 on Y: the winning intervals hold only this ticket."""
    Y0 = stake * PPM // q                              # Y of SPEC 3.3; the local name Y0 is kept for the cap lines below
    cap1, cap2, cap3, cap4 = (x * e_ref // PPM for x in (10_000, 20_000, 40_000, 100_000))
    expo_after = max(0, Y0 + ceil_div(C_LOSS * premiums, PPM) - premiums - stake)
    rr = expo_after <= exposure_before
    return (Y0 <= cap1 and bucket + Y0 <= cap2 and (rr or expo_after <= cap3) and (rr or r_before - exposure_before + expo_after <= cap4)
            and stake >= PPM)
def max_stake(q, **kw):
    lo, hi = 0, 1_000 * PPM * PPM // q + 2            # cap1 x 1e6 / q bounds every admitted stake
    while lo < hi:
        m = (lo + hi + 1) // 2
        if admission(m, q, **kw): lo = m
        else: hi = m - 1
    return lo
q_ex = ex[("Above", 84_000)]["q"]
ms = max_stake(q_ex)
print(f"\n# 19. max_stake by binary search over the admission path, flat-vol Above 84,000 q {q_ex} ppm, empty expiry: {ms:,} micro-USDC (${ms/1e6:.6f}, shown $278.62); "
      f"admits(max) {admission(ms, q_ex)}, admits(max + 1) {admission(ms + 1, q_ex)}; closed form cap1 x q / 1e6 = {1_000*PPM*q_ex//PPM:,}")
ms_b = max_stake(q_ex, bucket=1_900 * PPM)
print(f"with 1,900 USDC already in the bucket (C2 binds): {ms_b:,} micro-USDC; admits(max) {admission(ms_b, q_ex, bucket=1_900*PPM)}, admits(max + 1) {admission(ms_b + 1, q_ex, bucket=1_900*PPM)}")

# ---------- 20. post_curve rate limit after a quiet period: the stale-curve vector (SPEC 3.4, M1) ----------
RATE_LIMIT_PPM = 30_000; RATE_LIMIT_CAP_S = 1_000                      # revision 5; revision 4 capped elapsed at the memo's 600 s
def allowed_ppm(elapsed, cap_s): return RATE_LIMIT_PPM * min(elapsed, cap_s) // 30
print(f"\n# 20. stale curve: largest row move of a spec ladder (flat vol at the fit's ATM sigma) after a spot move, against allowed = 30,000 x min(elapsed, cap) / 30; "
      f"cap 600 s tops out at {allowed_ppm(10**9, 600):,} ppm, cap {RATE_LIMIT_CAP_S:,} s at {allowed_ppm(10**9, RATE_LIMIT_CAP_S):,} ppm")
def flat_mid(S_, K_, sig_, Tn_): return round(N(d12(S_, K_, sig_, Tn_)[1]) * PPM)
vector = None
for nm, (rows, step, base, sig_atm_n, _delta) in spec_ladders.items():
    Tn = curves["expiries"][nm]["info"]["T_years"]
    ks = [base + j*step for j in range(64)]
    out = []
    for mv in (0.02, 0.03):
        S1 = S_snap * (1 + mv)
        dmax = max(abs(flat_mid(S1, k, sig_atm_n, Tn) - flat_mid(S_snap, k, sig_atm_n, Tn)) for k in ks)
        need = ceil_div(dmax * 30, RATE_LIMIT_PPM)
        out.append(f"+{mv*100:.0f}%: max row move {dmax/1e4:.1f} pt, postable from elapsed {need} s; cap 600 {'REFUSED for good' if dmax > allowed_ppm(10**9, 600) else 'ok'}, cap {RATE_LIMIT_CAP_S:,} {'ok' if dmax <= allowed_ppm(10**9, RATE_LIMIT_CAP_S) else 'REFUSED'}")
        if nm == "18OCT26" and mv == 0.03: vector = (dmax, need)
    print(f"{nm} sigma_atm {sig_atm_n*100:.1f}% step {step}: " + "; ".join(out))
dmax, need = vector
print(f"M1 vector: the 18OCT26 curve 12 h stale (elapsed 43,200 s) re-posted after a +3% spot move, largest row {dmax:,} ppm: admitted at 43,200 s ({dmax <= allowed_ppm(43_200, RATE_LIMIT_CAP_S)}), "
      f"admitted at {need} s ({dmax <= allowed_ppm(need, RATE_LIMIT_CAP_S)}), refused at {need - 1} s ({dmax > allowed_ppm(need - 1, RATE_LIMIT_CAP_S)}) and at 600 s ({dmax > allowed_ppm(600, RATE_LIMIT_CAP_S)}); under the old 600 s cap refused at any elapsed ({dmax > allowed_ppm(10**9, 600)})")

# ---------- 21. /api/send cost (SPEC 6.3): what one user-built message could charge the house fee payer ----------
print("\n# 21. /api/send: compute-budget instructions are user-built and the house pays; refuse SetComputeUnitPrice, charge the budgets with the real cost")
for cu in (200_000, 400_000, 1_400_000):
    price = 5 * 10**9 * 10**6 // cu                                    # micro-lamports per CU that makes the priority fee 5 SOL
    print(f"CU limit {cu:,}: SetComputeUnitPrice {price:,} micro-lamports -> {cu*price/1e6/1e9:.2f} SOL priority fee on the fee payer in one send; fits u64: {price < 2**64}")
fee_two_sigs = 10_000                                                  # getFeeForMessage for owner + house signatures on devnet (no priority fee)
pos_l = rent(accounts["Position"]); user_l = rent(accounts["User"])
print(f"charge of a house-paid open = getFeeForMessage {fee_two_sigs:,} + simulated fee payer drop (Position rent {pos_l:,}; plus User rent {user_l:,} on the wallet's first open) = {fee_two_sigs + pos_l:,} lamports ({fee_two_sigs + pos_l + user_l:,} on the first); "
      f"the drop may already include the fee, so the charge overstates by at most {fee_two_sigs:,} lamports (the conservative side); N open_position instructions in one send would cost N x {pos_l:,} of rent against one counted send, hence exactly one program instruction per send")
print(f"revision 4 charged a fixed 10,000 lamports per send: {20 * 10_000 / 1e9:.4f} SOL for 20 opens against the real {20 * (fee_two_sigs + pos_l) / 1e9:.4f} SOL")

# ---------- 22. crank settlement reserve (SPEC 6.1, 6.3) ----------
RECORD_SETTLE_DAY = 2 * 5_000                                          # record_settle_print + settle_expiry, one expiry a day, 5,000 lamports each
sybil_day = int(CRANK_DAY / lean_ata) * lean_ata
print(f"\n# 22. crank reserve: record + settle cost {RECORD_SETTLE_DAY:,} lamports a day, so CRANK_RESERVE {CRANK_RESERVE} SOL covers {CRANK_RESERVE*1e9/RECORD_SETTLE_DAY:,.0f} days of settlement; "
      f"the sybil the budget was sized for ({int(CRANK_DAY / lean_ata)} new losing wallets a day x {lean_ata:.5f} SOL of LEAN ATA = {sybil_day:.3f} SOL a day) emptied revision 4's 1 SOL float in {1/sybil_day:.1f} days, inside the 3-day M6 soak; "
      f"with the reserve the claim pass stops creating ATAs at {CRANK_RESERVE} SOL and the record and settle passes keep their lamports; the attacker's cost was about {int(CRANK_DAY / lean_ata) * (rent(accounts['User']) + rent(accounts['USDC ATA'])) / 1e9:.2f} SOL a day of self-paid User rent plus a USDC ATA per wallet")

# ---------- 23. the global send budget as a denial-of-service surface (SPEC 6.3) ----------
OPEN_CHARGE = fee_two_sigs + pos_l                                      # a house-paid open after the wallet's first (User exists)
faucet_self = rent(accounts["User"]) + rent(accounts["USDC ATA"])      # a self-paid faucet: the sybil's own cost per wallet, no Turnstile
opens_in_budget = int(GLOBAL_DAY * 1e9) // OPEN_CHARGE
wallets = ceil_div(opens_in_budget, 20)
print(f"\n# 23. global budget sybil: a self-paid faucet costs the attacker {faucet_self:,} lamports per wallet (User + USDC ATA rent, no Turnstile); "
      f"the {GLOBAL_DAY} SOL global budget holds {opens_in_budget} house-paid opens at {OPEN_CHARGE:,} lamports each, so {wallets} wallets x 20 sends spend it "
      f"({wallets * faucet_self / 1e9:.3f} SOL of the attacker's own rent) and block every house-paid open until the day rolls over; the 1,000-sends cap would need {ceil_div(1000, 20)} wallets")
