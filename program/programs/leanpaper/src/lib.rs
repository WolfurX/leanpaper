pub mod constants;
pub mod error;
pub mod events;
pub mod instructions;
pub mod math;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("FTcSzguz6RgGBZ5MsVwCL66h7zjLqJDQiULbudojQUMn");

#[program]
pub mod leanpaper {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>, params: Params, seed_amount: u64) -> Result<()> {
        instructions::admin::handle_initialize(ctx, params, seed_amount)
    }

    pub fn set_params(ctx: Context<SetParams>, params: Params) -> Result<()> {
        instructions::admin::handle_set_params(ctx, params)
    }

    pub fn set_keys(
        ctx: Context<SetKeys>,
        guardian: Option<Pubkey>,
        vol_authority: Option<Pubkey>,
    ) -> Result<()> {
        instructions::admin::handle_set_keys(ctx, guardian, vol_authority)
    }

    pub fn propose_admin(ctx: Context<AdminConfig>, new_admin: Pubkey) -> Result<()> {
        instructions::admin::handle_propose_admin(ctx, new_admin)
    }

    pub fn accept_admin(ctx: Context<AcceptAdmin>) -> Result<()> {
        instructions::admin::handle_accept_admin(ctx)
    }

    pub fn pause_open(ctx: Context<PauseOpen>) -> Result<()> {
        instructions::admin::handle_pause_open(ctx)
    }

    pub fn unpause_open(ctx: Context<AdminConfig>) -> Result<()> {
        instructions::admin::handle_unpause_open(ctx)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn create_market(
        ctx: Context<CreateMarket>,
        spot_source: SpotSource,
        settle_mode: SettleMode,
        core_feed_id: [u8; 32],
        lazer_feed_id: u32,
        expo: i32,
        settle_max_conf_bp: u32,
        settle_window_s: u32,
    ) -> Result<()> {
        instructions::admin::handle_create_market(
            ctx,
            spot_source,
            settle_mode,
            core_feed_id,
            lazer_feed_id,
            expo,
            settle_max_conf_bp,
            settle_window_s,
        )
    }

    pub fn deposit_lp(ctx: Context<DepositLp>, amount: u64) -> Result<()> {
        instructions::lp::handle_deposit_lp(ctx, amount)
    }

    pub fn withdraw_lp<'info>(ctx: Context<'info, WithdrawLp<'info>>, amount: u64) -> Result<()> {
        instructions::lp::handle_withdraw_lp(ctx, amount)
    }

    pub fn create_expiry(
        ctx: Context<CreateExpiry>,
        ts: i64,
        base: u64,
        step: u64,
        lazer_message: Vec<u8>,
    ) -> Result<()> {
        instructions::expiry::handle_create_expiry(ctx, ts, base, step, lazer_message)
    }

    pub fn post_curve(ctx: Context<PostCurve>, mid: [u32; 64], w: [u32; 64], s_ref: u64) -> Result<()> {
        instructions::expiry::handle_post_curve(ctx, mid, w, s_ref)
    }

    pub fn set_odds_paused(ctx: Context<SetOddsPaused>, flag: bool) -> Result<()> {
        instructions::expiry::handle_set_odds_paused(ctx, flag)
    }

    pub fn open_position(
        ctx: Context<OpenPosition>,
        side: u8,
        strike_idx: u8,
        stake: u64,
        min_payout: u64,
        lazer_message: Vec<u8>,
    ) -> Result<()> {
        instructions::open::handle_open_position(ctx, side, strike_idx, stake, min_payout, lazer_message)
    }

    #[cfg(feature = "test-money")]
    pub fn record_settle_print(ctx: Context<RecordSettlePrint>) -> Result<()> {
        instructions::settle::handle_record_settle_print(ctx)
    }

    pub fn settle_expiry(ctx: Context<SettleExpiry>) -> Result<()> {
        instructions::settle::handle_settle_expiry(ctx)
    }

    pub fn void_expiry(ctx: Context<VoidExpiry>) -> Result<()> {
        instructions::settle::handle_void_expiry(ctx)
    }

    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        instructions::claim::handle_claim(ctx)
    }

    pub fn close_expiry(ctx: Context<CloseExpiry>) -> Result<()> {
        instructions::claim::handle_close_expiry(ctx)
    }

    pub fn stake(ctx: Context<StakeTokens>, amount: u64) -> Result<()> {
        instructions::stake::handle_stake(ctx, amount)
    }

    pub fn unstake(ctx: Context<UnstakeTokens>, amount: u64) -> Result<()> {
        instructions::stake::handle_unstake(ctx, amount)
    }

    pub fn claim_rewards(ctx: Context<ClaimRewards>) -> Result<()> {
        instructions::stake::handle_claim_rewards(ctx)
    }

    pub fn close_stake(ctx: Context<CloseStake>) -> Result<()> {
        instructions::stake::handle_close_stake(ctx)
    }

    pub fn sweep_dev(ctx: Context<SweepDev>) -> Result<()> {
        instructions::token::handle_sweep_dev(ctx)
    }

    #[cfg(feature = "test-money")]
    pub fn faucet(ctx: Context<Faucet>) -> Result<()> {
        instructions::faucet::handle_faucet(ctx)
    }
}
