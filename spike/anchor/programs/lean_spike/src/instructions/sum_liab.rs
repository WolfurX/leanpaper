use anchor_lang::prelude::*;

#[inline(always)]
fn cu() {
    #[cfg(target_os = "solana")]
    unsafe {
        solana_define_syscall::definitions::sol_log_compute_units_()
    }
}

use crate::{error::SpikeError, math, state::Expiry};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct OpenArgs {
    /// spot at open, ppm USD
    pub s: u64,
    /// strike, ppm USD
    pub k: u64,
    /// 0 = Above, 1 = Below
    pub side: u8,
    /// ladder index of the strike (0..=63)
    pub strike_idx: u8,
    /// stake, micro-USDC
    pub stake: u64,
    /// seconds to expiry
    pub secs: u64,
    /// base margin and impact parameters, ppm
    pub m: u64,
    pub exposure_after_ppm: u64,
}

#[derive(Accounts)]
pub struct SumLiab<'info> {
    pub signer: Signer<'info>,
    #[account(mut)]
    pub expiry: AccountLoader<'info, Expiry>,
}

pub fn handle_sum_liab(ctx: Context<SumLiab>, a: OpenArgs) -> Result<()> {
    require!(a.strike_idx < 64 && a.side < 2 && a.s > 0 && a.k > 0, SpikeError::BadArg);
    cu();
    let mut e = ctx.accounts.expiry.load_mut()?;

    // sticky moneyness x = K * s_ref / S, ppm; ladder position in Q32 index space
    let x = (a.k as u128)
        .checked_mul(e.s_ref as u128)
        .ok_or(SpikeError::Overflow)?
        / (a.s as u128);
    let x = x as u64;
    let idx_q32 = if x <= e.base {
        0u64
    } else {
        ((((x - e.base) as u128) << 32) / (e.step as u128)) as u64
    };

    // two interpolations over the u32 arrays
    let p_mid = math::lerp_u32(&e.mid, idx_q32);
    let w = math::lerp_u32(&e.w, idx_q32);
    require!((80_000..=920_000).contains(&p_mid), SpikeError::OutsideListingBand);

    let p_side = if a.side == 0 { p_mid } else { 1_000_000 - p_mid };
    let p_adv = p_side + w;

    // impact margin: m_eff = m + mu * (exposure_after / E_ref)^2 (ppm, mu fixed at 1e6 here)
    let r = a.exposure_after_ppm as u128;
    let m_eff = (a.m as u128) + (r * r) / 1_000_000u128 / 10;
    let q = ((p_adv as u128) * (1_000_000u128 + m_eff) + 999_999) / 1_000_000;
    require!(q > 0 && q < 1_000_000, SpikeError::BadArg);
    let payout = ((a.stake as u128) * 1_000_000 / q) as u64;

    cu();
    // sanity band: N(d2) at 15% and at 150%, widened by 50_000 ppm, must bracket p_mid
    let pa = math::p_above_q32(a.s as u128, a.k as u128, 1_500, a.secs).ok_or(SpikeError::SanityFail)?;
    let pb = math::p_above_q32(a.s as u128, a.k as u128, 15_000, a.secs).ok_or(SpikeError::SanityFail)?;
    let to_ppm = |p: u64| -> u64 { ((p as u128 * 1_000_000) >> 32) as u64 };
    let (lo, hi) = (to_ppm(pa.min(pb)).saturating_sub(50_000), to_ppm(pa.max(pb)) + 50_000);
    require!(p_mid >= lo && p_mid <= hi, SpikeError::SanityFail);

    cu();
    // liability update: Above adds on [i+1..=64], Below on [0..=i]
    let i = a.strike_idx as usize;
    let (from, to) = if a.side == 0 { (i + 1, 65) } else { (0, i + 1) };
    for j in from..to {
        e.liab[j] = e.liab[j].checked_add(payout).ok_or(SpikeError::Overflow)?;
    }
    // invariant: max(liab) <= cap, and sum does not overflow
    let mut max = 0u64;
    let mut sum = 0u128;
    for j in 0..65 {
        let v = e.liab[j];
        if v > max {
            max = v;
        }
        sum += v as u128;
    }
    require!(max <= e.cap, SpikeError::CapBreached);
    require!(sum <= (e.cap as u128) * 65, SpikeError::Invariant);
    e.n_open += 1;
    cu();
    Ok(())
}
