//! SPEC 2.1 and 2.2: the caps, the five array adds, the exposure with the carve, and the admission checks.
use super::fees::carve_i;
use super::{Refusal, Side, PPM};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Caps {
    pub cap1: u64,
    pub cap2: u64,
    pub cap3: u64,
    pub cap4: u64,
}

/// Each parameter is at most 250,000 ppm (SPEC 9), so every cap is below `e_ref` and fits u64.
pub fn caps(e_ref: u64, gamma_ppm: u32, kappa_ppm: u32, alpha_ppm: u32, beta_ppm: u32) -> Caps {
    let of = |ppm: u32| (ppm as u128 * e_ref as u128 / PPM as u128) as u64;
    Caps { cap1: of(gamma_ppm), cap2: of(kappa_ppm), cap3: of(alpha_ppm), cap4: of(beta_ppm) }
}

/// The adds of SPEC 2.1 after the caller did `premiums += stake` and `total_basis += b`. `bucket` is the side's
/// `bucket_above` or `bucket_below`.
#[allow(clippy::too_many_arguments)]
pub fn add_ticket(
    liab: &mut [u64; 65],
    win_basis: &mut [u64; 65],
    win_stake: &mut [u64; 65],
    bucket: &mut [u64; 64],
    side: Side,
    j: usize,
    y: u64,
    b: u64,
    stake: u64,
) -> Result<(), Refusal> {
    let span = match side {
        Side::Above => j + 1..=64,
        Side::Below => 0..=j,
    };
    for i in span {
        liab[i] = liab[i].checked_add(y).ok_or(Refusal::Overflow)?;
        win_basis[i] = win_basis[i].checked_add(b).ok_or(Refusal::Overflow)?;
        win_stake[i] = win_stake[i].checked_add(stake).ok_or(Refusal::Overflow)?;
    }
    bucket[j] = bucket[j].checked_add(y).ok_or(Refusal::Overflow)?;
    Ok(())
}

/// `max(0, max_i(liab[i] + carve_i) - premiums)`, `premiums` the post-add value.
pub fn exposure(liab: &[u64; 65], win_stake: &[u64; 65], premiums: u64, c_loss_ppm: u32) -> Result<u64, Refusal> {
    let mut top = 0u64;
    for i in 0..65 {
        let reserved = liab[i].checked_add(carve_i(c_loss_ppm, premiums, win_stake[i])?).ok_or(Refusal::Overflow)?;
        top = top.max(reserved);
    }
    Ok(top.saturating_sub(premiums))
}

/// The four checks of SPEC 2.2 in order. `bucket_before` is the side's bucket at `j` before this ticket's add;
/// a risk-reducing ticket bypasses cap3 and cap4, never cap1 or cap2.
pub fn admit(
    y: u64,
    bucket_before: u64,
    exposure_before: u64,
    exposure_after: u64,
    r: u64,
    caps: &Caps,
) -> Result<(), Refusal> {
    let risk_reducing = exposure_after <= exposure_before;
    if y > caps.cap1 {
        return Err(Refusal::TicketCap);
    }
    if bucket_before.checked_add(y).ok_or(Refusal::Overflow)? > caps.cap2 {
        return Err(Refusal::BucketFull);
    }
    if !risk_reducing && exposure_after > caps.cap3 {
        return Err(Refusal::ExpiryCapReached);
    }
    let pool = r.checked_sub(exposure_before).and_then(|x| x.checked_add(exposure_after)).ok_or(Refusal::Overflow)?;
    if !risk_reducing && pool > caps.cap4 {
        return Err(Refusal::PoolCap);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::math::vectors::{load, Json};

    #[derive(Clone, Copy)]
    struct State {
        liab: [u64; 65],
        win_basis: [u64; 65],
        win_stake: [u64; 65],
        bucket_above: [u64; 64],
        bucket_below: [u64; 64],
        premiums: u64,
        total_basis: u64,
    }

    fn side_of(s: &str) -> Side {
        if s == "Above" { Side::Above } else { Side::Below }
    }

    fn add(st: &mut State, side: Side, j: usize, y: u64, b: u64, stake: u64) {
        st.premiums += stake;
        st.total_basis += b;
        let bucket = if side == Side::Above { &mut st.bucket_above } else { &mut st.bucket_below };
        add_ticket(&mut st.liab, &mut st.win_basis, &mut st.win_stake, bucket, side, j, y, b, stake).unwrap();
    }

    fn array<const N: usize>(v: &Json) -> [u64; N] {
        std::array::from_fn(|i| v.idx(i).u64())
    }

    #[test]
    fn caps_replay_matches_python_on_300_scenarios() {
        let v = load("caps.json");
        assert_eq!(v.get("scenarios").arr().len(), 300);
        for (n, sc) in v.get("scenarios").arr().iter().enumerate() {
            let c_loss = sc.get("c_loss_ppm").u32();
            let got = caps(
                sc.get("e_ref").u64(),
                sc.get("gamma_ppm").u32(),
                sc.get("kappa_ppm").u32(),
                sc.get("alpha_ppm").u32(),
                sc.get("beta_ppm").u32(),
            );
            let want = sc.get("caps");
            let want = Caps {
                cap1: want.get("cap1").u64(),
                cap2: want.get("cap2").u64(),
                cap3: want.get("cap3").u64(),
                cap4: want.get("cap4").u64(),
            };
            assert_eq!(got, want, "scenario {n}");

            let mut st = State {
                liab: [0; 65],
                win_basis: [0; 65],
                win_stake: [0; 65],
                bucket_above: [0; 64],
                bucket_below: [0; 64],
                premiums: 0,
                total_basis: 0,
            };
            for p in sc.get("pre").arr() {
                let (j, y, b, stake) = (p.get("j").usize(), p.get("y").u64(), p.get("b").u64(), p.get("stake").u64());
                add(&mut st, side_of(p.get("side").str()), j, y, b, stake);
            }
            let expo = |st: &State| exposure(&st.liab, &st.win_stake, st.premiums, c_loss).unwrap();
            assert_eq!(expo(&st), sc.get("exposure_pre").u64(), "scenario {n} pre");
            let mut r = sc.get("r_other").u64() + expo(&st);
            for (k, t) in sc.get("tickets").arr().iter().enumerate() {
                let (side, j) = (side_of(t.get("side").str()), t.get("j").usize());
                let (y, b, stake) = (t.get("y").u64(), t.get("b").u64(), t.get("stake").u64());
                let before = expo(&st);
                let mut next = st;
                add(&mut next, side, j, y, b, stake);
                let after = expo(&next);
                let bucket = if side == Side::Above { st.bucket_above[j] } else { st.bucket_below[j] };
                let result = admit(y, bucket, before, after, r, &got);
                assert_eq!(after, t.get("exposure_after").u64(), "scenario {n} ticket {k}");
                let name = match result {
                    Ok(()) => "ok".to_string(),
                    Err(e) => format!("{e:?}"),
                };
                assert_eq!(name, t.get("result").str(), "scenario {n} ticket {k}");
                if result.is_ok() {
                    st = next;
                    r = r - before + after;
                }
            }
            let f = sc.get("final");
            assert_eq!(st.liab, array::<65>(f.get("liab")), "scenario {n}");
            assert_eq!(st.win_basis, array::<65>(f.get("win_basis")), "scenario {n}");
            assert_eq!(st.win_stake, array::<65>(f.get("win_stake")), "scenario {n}");
            assert_eq!(st.bucket_above, array::<64>(f.get("bucket_above")), "scenario {n}");
            assert_eq!(st.bucket_below, array::<64>(f.get("bucket_below")), "scenario {n}");
            assert_eq!(st.premiums, f.get("premiums").u64(), "scenario {n}");
            assert_eq!(st.total_basis, f.get("total_basis").u64(), "scenario {n}");
            assert_eq!(expo(&st), f.get("exposure").u64(), "scenario {n}");
            assert_eq!(r, f.get("r").u64(), "scenario {n}");
        }
    }
}
