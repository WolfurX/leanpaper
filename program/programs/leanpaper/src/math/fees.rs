//! SPEC 2.3, 3.3 and 4.2 fee lines, and the 4.6 reward accumulator in its snapshot form. u128 intermediates,
//! u64 results; a result that does not fit is `Refusal::Overflow`.
use super::{ceil_div, Refusal, PPM};

fn to_u64(x: u128) -> Result<u64, Refusal> {
    u64::try_from(x).map_err(|_| Refusal::Overflow)
}

/// Per-position win fee, ceil; 0 when `y <= stake`.
pub fn fee_win_i(f_win_ppm: u32, y: u64, stake: u64) -> Result<u64, Refusal> {
    if y <= stake {
        return Ok(0);
    }
    to_u64(ceil_div(f_win_ppm as u128 * (y - stake) as u128, PPM as u128))
}

/// The expiry's aggregate win fee, floor; 0 when `w <= ws`.
pub fn fee_win(f_win_ppm: u32, w: u64, ws: u64) -> Result<u64, Refusal> {
    if w <= ws {
        return Ok(0);
    }
    to_u64(f_win_ppm as u128 * (w - ws) as u128 / PPM as u128)
}

/// The expiry's aggregate carve on the losers' stakes `ls`, floor.
pub fn carve(c_loss_ppm: u32, ls: u64) -> Result<u64, Refusal> {
    to_u64(c_loss_ppm as u128 * ls as u128 / PPM as u128)
}

/// The reserved carve of interval i, ceil.
pub fn carve_i(c_loss_ppm: u32, premiums: u64, win_stake_i: u64) -> Result<u64, Refusal> {
    let ls = premiums.checked_sub(win_stake_i).ok_or(Refusal::Overflow)?;
    to_u64(ceil_div(c_loss_ppm as u128 * ls as u128, PPM as u128))
}

pub fn band_edge(stake: u64, p_side_ppm: u32, y: u64) -> Result<u64, Refusal> {
    let kept = to_u64(p_side_ppm as u128 * y as u128 / PPM as u128)?;
    stake.checked_sub(kept).ok_or(Refusal::Overflow)
}

/// The mint basis is `carve_if_lost + band_edge`, a plain add at the call site.
pub fn carve_if_lost(c_loss_ppm: u32, stake: u64) -> Result<u64, Refusal> {
    carve(c_loss_ppm, stake)
}

/// `pending += (amount * (acc - snap)) >> 64`; returns the new pending and the new snapshot (`acc`).
pub fn sync(amount: u128, acc: u128, snap: u128, pending: u64) -> Result<(u64, u128), Refusal> {
    let delta = acc.checked_sub(snap).ok_or(Refusal::Overflow)?;
    let owed = amount.checked_mul(delta).ok_or(Refusal::Overflow)? >> 64;
    let total = (pending as u128).checked_add(owed).ok_or(Refusal::Overflow)?;
    Ok((to_u64(total)?, acc))
}

/// Never an error: what the accumulator cannot take is parked in the carry. Returns the new `acc` and carry.
pub fn distribute(amount: u64, carry: u64, staked_total: u128, acc: u128) -> (u128, u64) {
    if staked_total > 0 {
        let inc = ((amount as u128 + carry as u128) << 64) / staked_total;
        if let Some(next) = acc.checked_add(inc) {
            return (next, 0);
        }
    }
    (acc, carry + amount)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::math::vectors::load;

    #[test]
    fn fee_lines_match_python_on_1000_cases() {
        let v = load("fees.json");
        assert_eq!(v.get("cases").arr().len(), 1000);
        for (n, c) in v.get("cases").arr().iter().enumerate() {
            let (f, cl) = (c.get("f_win_ppm").u32(), c.get("c_loss_ppm").u32());
            let (stake, y, p_side) = (c.get("stake").u64(), c.get("y").u64(), c.get("p_side").u32());
            let (premiums, w, ws) = (c.get("premiums").u64(), c.get("W").u64(), c.get("WS").u64());
            let ctx = format!("case {n}");
            assert_eq!(fee_win_i(f, y, stake), Ok(c.get("fee_win_i").u64()), "{ctx}");
            assert_eq!(fee_win(f, w, ws), Ok(c.get("fee_win").u64()), "{ctx}");
            assert_eq!(carve(cl, premiums - ws), Ok(c.get("carve").u64()), "{ctx}");
            assert_eq!(carve_i(cl, premiums, c.get("win_stake_i").u64()), Ok(c.get("carve_i").u64()), "{ctx}");
            assert_eq!(band_edge(stake, p_side, y), Ok(c.get("band_edge").u64()), "{ctx}");
            let lost = carve_if_lost(cl, stake).unwrap();
            assert_eq!(lost, c.get("carve_if_lost").u64(), "{ctx}");
            assert_eq!(lost + band_edge(stake, p_side, y).unwrap(), c.get("b").u64(), "{ctx}");
        }
    }

    #[test]
    fn accumulator_steps_match_python_big_ints() {
        let v = load("accumulator.json");
        let (mut syncs, mut st0, mut st1, mut carried) = (0, 0, 0, 0);
        for s in v.get("steps").arr() {
            if s.get("kind").str() == "sync" {
                let got = sync(s.get("amount").u128(), s.get("acc").u128(), s.get("snap").u128(), s.get("pending").u64());
                assert_eq!(got, Ok((s.get("pending_after").u64(), s.get("acc").u128())));
                syncs += 1;
            } else {
                let (amount, carry, staked) = (s.get("amount").u64(), s.get("carry").u64(), s.get("staked_total").u128());
                let got = distribute(amount, carry, staked, s.get("acc").u128());
                assert_eq!(got, (s.get("acc_after").u128(), s.get("carry_after").u64()));
                st0 += (staked == 0) as u32;
                st1 += (staked == 1) as u32;
                carried += (staked > 0 && got.1 != 0) as u32;
            }
        }
        assert!(syncs > 0 && st0 >= 30 && st1 >= 50 && carried >= 30, "{syncs} {st0} {st1} {carried}");
    }

    struct Stake {
        amount: u128,
        snap: u128,
        pending: u64,
    }

    #[test]
    fn i10_vector_claims_59999999_of_60000000() {
        let v = load("accumulator.json");
        let i10 = v.get("i10");
        let (mut acc, mut carry, mut staked_total) = (0u128, 0u64, 0u128);
        let (mut a, mut b) = (Stake { amount: 0, snap: 0, pending: 0 }, Stake { amount: 0, snap: 0, pending: 0 });
        let (mut b_after_stake, mut b_claim, mut a_claim, mut distributed) = (u64::MAX, 0, 0, 0u64);
        for op in i10.get("ops").arr() {
            let kind = op.get("op").str();
            if kind == "distribute" {
                let amount = op.get("amount").u64();
                (acc, carry) = distribute(amount, carry, staked_total, acc);
                distributed += amount;
                continue;
            }
            let st = if op.get("who").str() == "A" { &mut a } else { &mut b };
            (st.pending, st.snap) = sync(st.amount, acc, st.snap, st.pending).unwrap();
            match kind {
                "stake" => {
                    let x = op.get("amount").u128();
                    st.amount += x;
                    staked_total += x;
                    if op.get("who").str() == "B" {
                        b_after_stake = st.pending;
                    }
                }
                "unstake" => {
                    let x = op.get("amount").u128();
                    st.amount -= x;
                    staked_total -= x;
                }
                "claim" => {
                    if op.get("who").str() == "A" {
                        a_claim = st.pending;
                    } else {
                        b_claim = st.pending;
                    }
                    st.pending = 0;
                }
                other => panic!("unknown op {other}"),
            }
        }
        assert_eq!(b_after_stake, i10.get("b_pending_after_stake").u64());
        assert_eq!(b_claim, i10.get("b_claim").u64());
        assert_eq!(a_claim, i10.get("a_claim").u64());
        assert_eq!(distributed, i10.get("distributed").u64());
        assert_eq!(distributed - b_claim - a_claim, i10.get("dust").u64());
    }
}
