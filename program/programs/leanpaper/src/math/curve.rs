//! SPEC 3.3 and 3.4: the ladder position, the Q16 lerp, the Q32 N(d2) envelope, the quote lines and the post_curve
//! bounds. Port of spec_numbers.py lines 166 to 223.
use super::fees::{band_edge, carve_if_lost, fee_win_i};
use super::ntab::NTAB;
use super::{Refusal, Side, ENVELOPE_WIDEN_PPM, PPM, Q_MAX_PPM, RATE_LIMIT_CAP_S, YEAR};

const ONE: i128 = 1 << 32;

/// `ln(f / k)` in Q32 by `2 atanh(z)`; `None` when `|z| > 0.35`. `/` on i128 truncates toward zero, as `tdiv`.
pub fn ln_ratio(f: u64, k: u64) -> Option<i128> {
    let z = (((f as i128) - (k as i128)) << 32) / ((f as i128) + (k as i128));
    if z.abs() > ONE * 35 / 100 {
        return None;
    }
    let z2 = (z * z) >> 32;
    let (mut term, mut s) = (z, z);
    for n in [3i128, 5, 7, 9] {
        term = (term * z2) >> 32;
        s += term / n;
    }
    Some(2 * s)
}

pub fn n_cdf(dq: i128) -> u128 {
    let x = dq + 8 * ONE;
    if x <= 0 {
        return 0;
    }
    if x >= 16 * ONE {
        return 1 << 32;
    }
    let i = (x >> 26) as usize;
    let frac = x & ((1 << 26) - 1);
    let (a, b) = (NTAB[i] as i128, NTAB[i + 1] as i128);
    (a + (((b - a) * frac) >> 26)) as u128
}

/// `None` when `ln_ratio` is `None`; the envelope then takes `1 << 32` if `k < f` else 0.
pub fn p_above_q32(f: u64, k: u64, sigma_bp: u32, secs: u64) -> Option<u128> {
    let sig = ((sigma_bp as u128) << 32) / 10_000;
    let v2_q64 = sig * sig * secs as u128 / YEAR as u128;
    let v = v2_q64.isqrt();
    let v2 = v2_q64 >> 32;
    if v == 0 {
        return Some(if f > k { 1 << 32 } else { 0 });
    }
    let ln = ln_ratio(f, k)?;
    Some(n_cdf(((ln - (v2 / 2) as i128) << 32) / v as i128))
}

/// `sqrt(2 ln(K / S) / tau_years)` in bp, from integers only, rounded to the nearest bp (SPEC 3.3).
pub fn sigma_star_bp(k: u64, s: u64, secs: u64) -> Option<u64> {
    let ln = ln_ratio(k, s)?;
    if ln <= 0 {
        return None;
    }
    let tau_q32 = ((secs as u128) << 32) / YEAR as u128;
    let sig2_q32 = ((2 * ln as u128) << 32) / tau_q32;
    let sigma_q32 = (sig2_q32 << 32).isqrt();
    Some(((sigma_q32 * 10_000 + (1 << 31)) >> 32) as u64)
}

/// `(lo, hi)` in ppm over sigma in {1,500 bp, 15,000 bp} plus sigma_star when K > S and inside that range, lo floored,
/// hi ceiled, widened by `ENVELOPE_WIDEN_PPM` each way.
pub fn envelope_ppm(s: u64, k: u64, tau_s: u64) -> (u32, u32) {
    let (mut lo, mut hi) = (u128::MAX, 0u128);
    let mut eval = |sigma_bp: u32| {
        let p = p_above_q32(s, k, sigma_bp, tau_s).unwrap_or(if k < s { 1 << 32 } else { 0 });
        lo = lo.min(p);
        hi = hi.max(p);
    };
    eval(1_500);
    eval(15_000);
    if k > s {
        if let Some(star) = sigma_star_bp(k, s, tau_s) {
            if (1_500..=15_000).contains(&star) {
                eval(star as u32);
            }
        }
    }
    let lo = ((lo * PPM as u128) >> 32) as u32;
    let hi = (hi * PPM as u128).div_ceil(1 << 32) as u32;
    (lo.saturating_sub(ENVELOPE_WIDEN_PPM), (PPM as u32).min(hi + ENVELOPE_WIDEN_PPM))
}

/// Q16 ladder index of strike `k_u` at the sticky moneyness `x = k_u * s_ref / s`.
pub fn ladder_t(k_u: u64, s_ref: u64, s: u64, base_u: u64, step_u: u64) -> Result<u32, Refusal> {
    let x = k_u as u128 * s_ref as u128 / s as u128;
    let base = base_u as u128;
    if base > x {
        return Err(Refusal::OutsideLadder);
    }
    let t = (x - base) * 65_536 / step_u as u128;
    if t > 63 << 16 {
        return Err(Refusal::OutsideLadder);
    }
    Ok(t as u32)
}

/// SPEC 1.2: the settle print decides every strike, `i_star = #{ j : K_j <= S_T }` over the 64 strikes.
pub fn i_star(base_u: u64, step_u: u64, s_t: u64) -> u8 {
    if s_t < base_u { 0 } else { (((s_t - base_u) / step_u) + 1).min(64) as u8 }
}

pub fn lerp(a: &[u32; 64], t: u32) -> u32 {
    let (j0, f) = ((t >> 16) as usize, (t & 0xFFFF) as i64);
    if j0 == 63 {
        return a[63];
    }
    // The one signed division: i64 `/` truncates toward zero, which is the spec's `tdiv`.
    (a[j0] as i64 + (a[j0 + 1] as i64 - a[j0] as i64) * f / 65_536) as u32
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Quote {
    pub p_mid: u32,
    pub w: u32,
    pub p_side: u32,
    pub q: u32,
    pub y: u64,
    pub fee_win_i: u64,
    pub net: u64,
    pub band_edge: u64,
    pub carve_if_lost: u64,
    pub b: u64,
}

/// A quote with the envelope it passed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Priced {
    pub quote: Quote,
    pub lo: u32,
    pub hi: u32,
}

pub struct Curve<'a> {
    pub mid: &'a [u32; 64],
    pub w: &'a [u32; 64],
    pub s_ref: u64,
    pub base_u: u64,
    pub step_u: u64,
}

pub struct Terms {
    pub p_min_ppm: u32,
    pub p_max_ppm: u32,
    pub f_win_ppm: u32,
    pub c_loss_ppm: u32,
}

fn p_side_of(p_mid: u32, side: Side) -> u32 {
    match side {
        Side::Above => p_mid,
        Side::Below => PPM as u32 - p_mid,
    }
}

/// The `q`, `Y`, `fee_win_i`, `net`, `band_edge`, `carve_if_lost` and `b` lines of SPEC 3.3.
pub fn quote(p_mid: u32, w: u32, side: Side, stake: u64, f_win_ppm: u32, c_loss_ppm: u32) -> Result<Quote, Refusal> {
    let p_side = p_side_of(p_mid, side);
    let q = p_side + w;
    if q > Q_MAX_PPM {
        return Err(Refusal::OutsideBand);
    }
    let y = u64::try_from(stake as u128 * PPM as u128 / q as u128).map_err(|_| Refusal::Overflow)?;
    let fee = fee_win_i(f_win_ppm, y, stake)?;
    let band = band_edge(stake, p_side, y)?;
    let carve = carve_if_lost(c_loss_ppm, stake)?;
    Ok(Quote {
        p_mid,
        w,
        p_side,
        q,
        y,
        fee_win_i: fee,
        net: y - fee,
        band_edge: band,
        carve_if_lost: carve,
        b: carve.checked_add(band).ok_or(Refusal::Overflow)?,
    })
}

/// SPEC 3.3 in order: ladder position, lerp, listing band, envelope, then the quote lines. `s` is the push spot.
pub fn price(
    curve: &Curve,
    terms: &Terms,
    s: u64,
    tau_s: u64,
    side: Side,
    j: usize,
    stake: u64,
) -> Result<Priced, Refusal> {
    let k_u = curve.base_u + j as u64 * curve.step_u;
    let t = ladder_t(k_u, curve.s_ref, s, curve.base_u, curve.step_u)?;
    let (p_mid, w) = (lerp(curve.mid, t), lerp(curve.w, t));
    let p_side = p_side_of(p_mid, side);
    if p_side < terms.p_min_ppm || p_side > terms.p_max_ppm {
        return Err(Refusal::OutsideBand);
    }
    let (lo, hi) = envelope_ppm(s, k_u, tau_s);
    if p_mid < lo || p_mid > hi {
        return Err(Refusal::EnvelopeFail);
    }
    let quote = quote(p_mid, w, side, stake, terms.f_win_ppm, terms.c_loss_ppm)?;
    Ok(Priced { quote, lo, hi })
}

pub fn rate_limit_allowed(rate_limit_ppm: u32, elapsed: u64) -> u64 {
    rate_limit_ppm as u64 * elapsed.min(RATE_LIMIT_CAP_S) / 30
}

/// The static bounds of SPEC 3.4 and, with `old = Some((mid_old, w_old, elapsed))`, the rate limit. The first post on
/// an expiry passes `None` and is unbounded.
pub fn post_curve_check(
    mid: &[u32; 64],
    w: &[u32; 64],
    w_max_ppm: u32,
    old: Option<(&[u32; 64], &[u32; 64], u64)>,
    rate_limit_ppm: u32,
) -> Result<(), Refusal> {
    if mid.windows(2).any(|p| p[0] < p[1]) {
        return Err(Refusal::MidNotMonotone);
    }
    if mid.iter().zip(w).any(|(m, w)| *m as u64 + *w as u64 > PPM) {
        return Err(Refusal::RowOverOne);
    }
    if w.iter().any(|w| *w > w_max_ppm) {
        return Err(Refusal::WOverMax);
    }
    if let Some((mid_old, w_old, elapsed)) = old {
        let allowed = rate_limit_allowed(rate_limit_ppm, elapsed);
        let moved = |new: &[u32; 64], old: &[u32; 64]| new.iter().zip(old).any(|(a, b)| a.abs_diff(*b) as u64 > allowed);
        if moved(mid, mid_old) || moved(w, w_old) {
            return Err(Refusal::RateLimit);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::math::caps::caps;
    use crate::math::supply::mint_i;
    use crate::math::vectors::{load, Json};

    fn side_of(s: &str) -> Side {
        if s == "Above" { Side::Above } else { Side::Below }
    }

    #[test]
    fn pricing_tickets_agree_with_python_to_the_ppm_and_micro_usdc() {
        let v = load("pricing.json");
        let terms_base = (v.get("params").get("p_min_ppm").u32(), v.get("params").get("p_max_ppm").u32());
        let curves: Vec<_> = v
            .get("curves")
            .arr()
            .iter()
            .map(|c| (c, c.get("mid").u32s64(), c.get("w").u32s64()))
            .collect();
        assert_eq!(v.get("tickets").arr().len(), 10_000);
        for (n, t) in v.get("tickets").arr().iter().enumerate() {
            let (c, mid, w) = &curves[t.get("curve").usize()];
            let curve = Curve {
                mid,
                w,
                s_ref: c.get("s_ref").u64(),
                base_u: c.get("base_u").u64(),
                step_u: c.get("step_u").u64(),
            };
            let terms = Terms {
                p_min_ppm: terms_base.0,
                p_max_ppm: terms_base.1,
                f_win_ppm: c.get("f_win_ppm").u32(),
                c_loss_ppm: c.get("c_loss_ppm").u32(),
            };
            let got = price(
                &curve,
                &terms,
                c.get("S").u64(),
                c.get("tau_s").u64(),
                side_of(t.get("side").str()),
                t.get("j").usize(),
                t.get("stake").u64(),
            );
            let want = t.get("result").str();
            match got {
                Err(e) => assert_eq!(format!("{e:?}"), want, "ticket {n}"),
                Ok(p) => {
                    assert_eq!(want, "ok", "ticket {n}");
                    assert_eq!(p.quote.p_mid, t.get("p_mid").u32(), "ticket {n}");
                    assert_eq!(p.quote.w, t.get("w").u32(), "ticket {n}");
                    assert_eq!(p.quote.p_side, t.get("p_side").u32(), "ticket {n}");
                    assert_eq!((p.lo, p.hi), (t.get("lo").u32(), t.get("hi").u32()), "ticket {n}");
                    assert_eq!(p.quote.q, t.get("q").u32(), "ticket {n}");
                    assert_eq!(p.quote.y, t.get("Y").u64(), "ticket {n}");
                    assert_eq!(p.quote.fee_win_i, t.get("fee_win_i").u64(), "ticket {n}");
                    assert_eq!(p.quote.net, t.get("net").u64(), "ticket {n}");
                    assert_eq!(p.quote.band_edge, t.get("band_edge").u64(), "ticket {n}");
                    assert_eq!(p.quote.carve_if_lost, t.get("carve_if_lost").u64(), "ticket {n}");
                    assert_eq!(p.quote.b, t.get("b").u64(), "ticket {n}");
                }
            }
        }
    }

    #[test]
    fn i_star_matches_python_on_the_settle_vectors() {
        let v = load("settle.json");
        assert!(v.get("i_star").arr().len() >= 205);
        for (n, r) in v.get("i_star").arr().iter().enumerate() {
            let got = i_star(r.get("base_u").u64(), r.get("step_u").u64(), r.get("price").u64());
            assert_eq!(got as u32, r.get("i_star").u32(), "i_star {n}");
        }
    }

    #[test]
    fn lerp_truncates_toward_zero_on_falling_segments() {
        let v = load("pricing.json");
        assert_eq!(v.get("lerp").arr().len(), 1001);
        for (n, r) in v.get("lerp").arr().iter().enumerate() {
            let (a0, a1) = (r.get("a0").u32(), r.get("a1").u32());
            let mut a = [a1; 64];
            a[0] = a0;
            assert_eq!(lerp(&a, r.get("f").u32()), r.get("out").u32(), "lerp {n}");
        }
        let first = v.get("lerp").idx(0);
        assert_eq!(first.get("a0").u32(), 500_000);
        assert_eq!(first.get("a1").u32(), 499_999);
    }

    #[test]
    fn envelope_reproduces_c8_and_refuses_the_stolen_key_line() {
        let ex = load("pricing.json");
        let ex = ex.get("envelope_examples");
        let (s_u, secs) = (ex.get("s_u").u64(), ex.get("secs").u64());
        for r in ex.get("rows").arr() {
            let got = envelope_ppm(s_u, r.get("k_u").u64(), secs);
            assert_eq!(got, (r.get("lo").u32(), r.get("hi").u32()), "{}", r.get("label").str());
        }
        let stolen = ex.get("stolen_key");
        let lo = envelope_ppm(s_u, ex.get("rows").idx(stolen.get("example").usize()).get("k_u").u64(), secs).0;
        assert!(stolen.get("refused").bool());
        assert!(stolen.get("p_mid").u32() < lo);
    }

    #[test]
    fn envelope_admits_every_listed_strike_of_every_postable_fit() {
        let v = load("ladder.json");
        let spec = v.get("spec");
        let s_u = spec.get("S_u").u64();
        let Json::Obj(expiries) = spec.get("expiries") else { panic!("expiries") };
        assert_eq!(expiries.len(), 4);
        let mut listed = 0;
        for (name, e) in expiries {
            let secs = e.get("secs").u64();
            for (j, r) in e.get("rows").arr().iter().enumerate() {
                let (lo, hi) = envelope_ppm(s_u, r.get("K_u").u64(), secs);
                assert_eq!((lo, hi), (r.get("lo").u32(), r.get("hi").u32()), "{name} row {j}");
                if r.get("listed").bool() {
                    let mid = r.get("mid").u32();
                    assert!(lo <= mid && mid <= hi, "{name} row {j}: {mid} outside [{lo}, {hi}]");
                    listed += 1;
                }
            }
        }
        assert!(listed > 0);
    }

    #[test]
    fn flat_vol_example_and_23oct26_line_reproduce_c4_and_c5() {
        let v = load("pricing.json");
        let r0 = load("supply.json").get("params").get("r0").u64();
        for key in ["example_flat", "example_smile"] {
            let ex = v.get(key);
            let inp = ex.get("inputs");
            let (stake, f, cl) = (inp.get("stake").u64(), inp.get("f_win_ppm").u32(), inp.get("c_loss_ppm").u32());
            let c = caps(inp.get("e_ref").u64(), inp.get("gamma_ppm").u32(), 0, 0, 0);
            for r in ex.get("rows").arr() {
                let side = side_of(r.get("side").str());
                let p_side = r.get("p_side").u32();
                let p_mid = if side == Side::Above { p_side } else { PPM as u32 - p_side };
                let got = quote(p_mid, r.get("w").u32(), side, stake, f, cl).unwrap();
                let ctx = format!("{key} {} {}", r.get("side").str(), r.get("K_usd").str());
                assert_eq!(got.p_side, p_side, "{ctx}");
                assert_eq!(got.q, r.get("q").u32(), "{ctx}");
                assert_eq!(got.y, r.get("y").u64(), "{ctx}");
                assert_eq!(got.fee_win_i, r.get("fee_win_i").u64(), "{ctx}");
                assert_eq!(got.net, r.get("net").u64(), "{ctx}");
                assert_eq!(got.band_edge, r.get("band_edge").u64(), "{ctx}");
                assert_eq!(got.carve_if_lost, r.get("carve").u64(), "{ctx}");
                assert_eq!(got.b, r.get("b").u64(), "{ctx}");
                assert_eq!(mint_i(r0 << 32, got.b), r.get("lean").u128(), "{ctx}");
                assert_eq!(c.cap1 * got.q as u64 / PPM, r.get("max_stake").u64(), "{ctx}");
            }
        }
    }

    #[test]
    fn rate_limit_admits_the_stale_curve_at_43200_s_and_refuses_it_at_600_s() {
        let v = load("pricing.json");
        let pc = v.get("post_curve");
        let st = pc.get("stale");
        let (old, new, w) = (st.get("mid_old").u32s64(), st.get("mid_new").u32s64(), st.get("w").u32s64());
        let largest = old.iter().zip(&new).map(|(a, b)| a.abs_diff(*b)).max().unwrap();
        assert_eq!(largest, st.get("largest_move").u32());
        let (w_max, rate) = (pc.get("w_max_ppm").u32(), pc.get("rate_limit_ppm").u32());
        assert_eq!(st.get("cases").arr().len(), 4);
        for cs in st.get("cases").arr() {
            let elapsed = cs.get("elapsed_s").u64();
            let got = post_curve_check(&new, &w, w_max, Some((&old, &w, elapsed)), rate);
            assert_eq!(got.is_ok(), cs.get("admitted").bool(), "elapsed {elapsed}");
            if !cs.get("admitted").bool() {
                assert_eq!(got, Err(Refusal::RateLimit), "elapsed {elapsed}");
            }
        }
    }

    #[test]
    fn post_curve_static_bounds_refuse_bad_rows() {
        let v = load("pricing.json");
        let pc = v.get("post_curve");
        assert_eq!(pc.get("bounds").arr().len(), 4);
        for b in pc.get("bounds").arr() {
            let got = post_curve_check(&b.get("mid").u32s64(), &b.get("w").u32s64(), pc.get("w_max_ppm").u32(), None, pc.get("rate_limit_ppm").u32());
            let name = match got {
                Ok(()) => "ok".to_string(),
                Err(e) => format!("{e:?}"),
            };
            assert_eq!(name, b.get("expected").str(), "{}", b.get("name").str());
        }
    }
}
