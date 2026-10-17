use anchor_lang::prelude::*;

use crate::error::LeanError;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace)]
pub struct Params {
    pub alpha_ppm: u32,
    pub beta_ppm: u32,
    pub gamma_ppm: u32,
    pub kappa_ppm: u32,
    pub p_min_ppm: u32,
    pub p_max_ppm: u32,
    pub w_max_ppm: u32,
    pub f_win_ppm: u32,
    pub c_loss_ppm: u32,
    pub cutoff_s: u32,
    pub curve_max_age_s: u32,
    pub rate_limit_ppm: u32,
    pub settle_grace_s: u32,
    pub faucet_cooldown_s: u32,
    pub l_star: u64,
    pub min_stake: u64,
    pub r0: u64,
    pub s_p: u64,
    pub h_flat: u64,
    pub faucet_amount: u64,
}

impl Params {
    /// The compiled bounds of SPEC 9.
    pub fn check(&self) -> Result<()> {
        const USDC: u64 = 1_000_000;
        require!((5_000..=100_000).contains(&self.alpha_ppm), LeanError::OutOfBounds);
        require!((10_000..=250_000).contains(&self.beta_ppm), LeanError::OutOfBounds);
        require!((1_000..=50_000).contains(&self.gamma_ppm), LeanError::OutOfBounds);
        require!((2_000..=50_000).contains(&self.kappa_ppm), LeanError::OutOfBounds);
        require!((20_000..=500_000).contains(&self.p_min_ppm), LeanError::OutOfBounds);
        require!((500_000..=980_000).contains(&self.p_max_ppm), LeanError::OutOfBounds);
        require!((10_000..=300_000).contains(&self.w_max_ppm), LeanError::OutOfBounds);
        require!(self.f_win_ppm <= 100_000, LeanError::OutOfBounds);
        require!(self.c_loss_ppm <= 100_000, LeanError::OutOfBounds);
        require!((600..=43_200).contains(&self.cutoff_s), LeanError::OutOfBounds);
        require!((30..=600).contains(&self.curve_max_age_s), LeanError::OutOfBounds);
        require!((5_000..=100_000).contains(&self.rate_limit_ppm), LeanError::OutOfBounds);
        require!((86_400..=1_209_600).contains(&self.settle_grace_s), LeanError::OutOfBounds);
        require!((3_600..=604_800).contains(&self.faucet_cooldown_s), LeanError::OutOfBounds);
        require!((10_000 * USDC..=100_000_000 * USDC).contains(&self.l_star), LeanError::OutOfBounds);
        require!((100_000..=100_000_000).contains(&self.min_stake), LeanError::OutOfBounds);
        require!((10..=100_000).contains(&self.r0), LeanError::OutOfBounds);
        require!(self.h_flat <= 1_000_000 * USDC, LeanError::OutOfBounds);
        require!((1_000 * USDC..=10_000_000 * USDC).contains(&self.s_p), LeanError::OutOfBounds);
        require!((USDC..=10_000 * USDC).contains(&self.faucet_amount), LeanError::OutOfBounds);
        Ok(())
    }
}

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub pending_admin: Pubkey,
    pub guardian: Pubkey,
    pub vol_authority: Pubkey,
    pub dev_wallet: Pubkey,
    pub usdc_mint: Pubkey,
    pub vault: Pubkey,
    pub token_mint: Pubkey,
    pub treasury: Pubkey,
    pub params: Params,
    pub paused_open: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Pool {
    pub e: u64,
    pub r: u64,
    pub e_ref: u64,
    pub premiums_open: u64,
    pub unclaimed: u64,
    pub staker_pool: u64,
    pub staker_carry: u64,
    pub dev_accrued: u64,
    pub h: u128,
    pub total_minted: u128,
    pub staked_total: u128,
    pub acc_reward_per_token: u128,
    pub n_open_expiries: u16,
    pub n_live_expiries: u16,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum SpotSource {
    PushAccount { max_age_s: u32, max_conf_bp: u32 },
    Lazer { window_s: u32 },
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum SettleMode {
    HermesUnique,
    #[cfg(feature = "test-money")]
    PushEarliest,
}

#[account]
#[derive(InitSpace)]
pub struct Market {
    pub symbol: [u8; 8],
    pub core_feed_id: [u8; 32],
    pub push_account: Pubkey,
    pub lazer_feed_id: u32,
    pub spot_source: SpotSource,
    pub settle_mode: SettleMode,
    pub settle_max_conf_bp: u32,
    pub settle_window_s: u32,
    pub expo: i32,
    pub bump: u8,
}

#[account(zero_copy)]
#[repr(C)]
pub struct Expiry {
    pub liab: [u64; 65],
    pub win_basis: [u64; 65],
    pub win_stake: [u64; 65],
    pub bucket_above: [u64; 64],
    pub bucket_below: [u64; 64],
    pub mid: [u32; 64],
    pub w: [u32; 64],
    pub ts: i64,
    pub base: u64,
    pub step: u64,
    pub s_ref: u64,
    pub curve_ts: i64,
    pub premiums: u64,
    pub exposure: u64,
    pub total_basis: u64,
    pub settle_price: i64,
    pub settle_publish_time: i64,
    pub settle_conf: u64,
    pub rate_e: u64,
    pub fee_win: u64,
    pub carve: u64,
    pub record_price: i64,
    pub record_publish_time: i64,
    pub record_conf: u64,
    pub owed: u64,
    pub n_open: u32,
    pub f_win_ppm: u32,
    pub c_loss_ppm: u32,
    pub settle_grace_s: u32,
    pub reserved: u32,
    pub status: u8,
    pub odds_paused: u8,
    pub i_star: u8,
    pub bump: u8,
    pub market: Pubkey,
}

const _: () = assert!(8 + core::mem::size_of::<Expiry>() == 3304);

pub const STATUS_OPEN: u8 = 0;
pub const STATUS_SETTLED: u8 = 1;
pub const STATUS_VOIDED: u8 = 2;
pub const POSITION_OPEN: u8 = 0;

/// The `Claimed.outcome` byte.
pub const OUTCOME_WON: u8 = 0;
pub const OUTCOME_LOST: u8 = 1;
pub const OUTCOME_VOID: u8 = 2;

#[account]
#[derive(InitSpace)]
pub struct User {
    pub owner: Pubkey,
    pub next_seq: u64,
    pub faucet_at: i64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Position {
    pub owner: Pubkey,
    pub expiry: Pubkey,
    pub rent_payer: Pubkey,
    pub stake: u64,
    pub payout: u64,
    pub q_ppm: u32,
    pub p_side_ppm: u32,
    pub w_ppm: u32,
    pub basis: u64,
    pub spot_open: u64,
    pub opened_ts: i64,
    pub seq: u64,
    pub side: u8,
    pub strike_idx: u8,
    pub status: u8,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Stake {
    pub owner: Pubkey,
    pub amount: u128,
    pub acc_snapshot: u128,
    pub pending: u64,
    pub rent_payer: Pubkey,
    pub bump: u8,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn account_sizes_match_spec_5_1() {
        assert_eq!(8 + Config::INIT_SPACE, 402);
        assert_eq!(8 + Pool::INIT_SPACE, 141);
        assert_eq!(8 + Market::INIT_SPACE, 107);
        assert_eq!(8 + User::INIT_SPACE, 57);
        assert_eq!(8 + Position::INIT_SPACE, 168);
        assert_eq!(8 + Stake::INIT_SPACE, 113);
    }
}
