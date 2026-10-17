//! SPEC 4.3: the supply curve, `rate_e` and `mint_i`. u128 throughout; the compiled parameter bounds of SPEC 9 keep
//! `r0 * s_p * x` inside u128.

pub fn supply(h: u128, r0: u64, h_flat: u64, s_p: u64) -> u128 {
    let (r0, h_flat, s_p) = (r0 as u128, h_flat as u128, s_p as u128);
    if h <= h_flat {
        return r0 * h;
    }
    let x = h - h_flat;
    r0 * h_flat + r0 * s_p * x / (s_p + x)
}

pub fn minted(h: u128, b_e: u64, r0: u64, h_flat: u64, s_p: u64) -> u128 {
    supply(h + b_e as u128, r0, h_flat, s_p) - supply(h, r0, h_flat, s_p)
}

/// `minted <= r0 * b_e`, so the quotient is at most `r0 << 32` and fits u64.
pub fn rate_e(minted: u128, b_e: u64) -> u64 {
    if b_e == 0 {
        return 0;
    }
    ((minted << 32) / b_e as u128) as u64
}

pub fn mint_i(rate_e: u64, b_i: u64) -> u128 {
    (rate_e as u128 * b_i as u128) >> 32
}

pub fn cap(r0: u64, h_flat: u64, s_p: u64) -> u128 {
    r0 as u128 * (h_flat as u128 + s_p as u128)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::math::vectors::load;

    #[test]
    fn supply_table_reproduces_c6_and_the_cap() {
        let v = load("supply.json");
        let p = v.get("params");
        let (r0, h_flat, s_p) = (p.get("r0").u64(), p.get("h_flat").u64(), p.get("s_p").u64());
        assert_eq!(cap(r0, h_flat, s_p), v.get("cap").u128());
        for row in v.get("table").arr() {
            assert_eq!(supply(row.get("h").u128(), r0, h_flat, s_p), row.get("supply").u128());
        }
    }

    #[test]
    fn rate_and_mint_match_python_on_1000_expiries() {
        let v = load("supply.json");
        let p = v.get("params");
        let (r0, h_flat, s_p) = (p.get("r0").u64(), p.get("h_flat").u64(), p.get("s_p").u64());
        assert_eq!(v.get("expiries").arr().len(), 1000);
        for e in v.get("expiries").arr() {
            let (h, b_e) = (e.get("h").u128(), e.get("B_e").u64());
            let m = minted(h, b_e, r0, h_flat, s_p);
            assert_eq!(m, e.get("minted_e").u128());
            let rate = rate_e(m, b_e);
            assert_eq!(rate, e.get("rate_e").u64());
            for x in e.get("mints").arr() {
                assert_eq!(mint_i(rate, x.get("b").u64()), x.get("mint").u128());
            }
        }
    }
}
