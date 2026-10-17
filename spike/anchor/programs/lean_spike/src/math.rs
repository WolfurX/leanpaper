// Fixed-point pricing core copied from lane-math.md section 7 (2026-10-17).
use crate::ntab::N_TAB;

const ONE: i128 = 1 << 32;
const YEAR_SECS: u128 = 31_536_000;

pub fn isqrt(n: u128) -> u128 {
    if n < 2 {
        return n;
    }
    let mut x = 1u128 << ((128 - n.leading_zeros() + 1) / 2);
    loop {
        let y = (x + n / x) >> 1;
        if y >= x {
            return x;
        }
        x = y;
    }
}

pub fn ln_ratio(f: u128, k: u128) -> Option<i128> {
    let z = (((f as i128) - (k as i128)) << 32) / ((f as i128) + (k as i128));
    if z.abs() > ONE * 35 / 100 {
        return None;
    }
    let z2 = (z * z) >> 32;
    let (mut term, mut sum) = (z, z);
    for n in [3i128, 5, 7, 9] {
        term = (term * z2) >> 32;
        sum += term / n;
    }
    Some(2 * sum)
}

pub fn n_cdf(d: i128) -> u64 {
    let x = d + 8 * ONE;
    if x <= 0 {
        return 0;
    }
    if x >= 16 * ONE {
        return 1u64 << 32;
    }
    let i = (x >> 26) as usize;
    let frac = (x & ((1 << 26) - 1)) as i128;
    let (a, b) = (N_TAB[i] as i128, N_TAB[i + 1] as i128);
    (a + (((b - a) * frac) >> 26)) as u64
}

pub fn p_above_q32(f: u128, k: u128, sigma_bp: u32, secs: u64) -> Option<u64> {
    let sig = ((sigma_bp as u128) << 32) / 10_000;
    let v2_q64 = sig * sig * (secs as u128) / YEAR_SECS;
    let v = isqrt(v2_q64) as i128;
    let v2 = (v2_q64 >> 32) as u128;
    if v == 0 {
        return Some(if f > k { 1 << 32 } else { 0 });
    }
    let ln = ln_ratio(f, k)?;
    let d2 = ((ln - (v2 as i128) / 2) << 32) / v;
    Some(n_cdf(d2))
}

/// Linear interpolation over a 64-point u32 ppm array at position `x_q32` in
/// [0, 63] (Q32 index). Clamps at the ends.
pub fn lerp_u32(arr: &[u32; 64], idx_q32: u64) -> u64 {
    let i = (idx_q32 >> 32) as usize;
    if i >= 63 {
        return arr[63] as u64;
    }
    let frac = (idx_q32 & 0xFFFF_FFFF) as u128;
    let a = arr[i] as i128;
    let b = arr[i + 1] as i128;
    (a + (((b - a) * frac as i128) >> 32)) as u64
}
