use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

use super::spot::{present, read_lazer, read_spot, LazerCpi};
use crate::{
    constants::*,
    error::{refusal, LeanError},
    math::{curve::post_curve_check, PPM},
    state::*,
};

#[derive(Accounts)]
#[instruction(ts: i64)]
pub struct CreateExpiry<'info> {
    #[account(mut)]
    pub vol_authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = vol_authority)]
    pub config: Box<Account<'info, Config>>,
    #[account(seeds = [MARKET_SEED, MARKET_SYMBOL], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(address = market.push_account)]
    pub price_update: Option<Box<Account<'info, PriceUpdateV2>>>,
    /// CHECK: pinned to the Lazer program; only passed on a `Lazer` market.
    #[account(address = LAZER_PROGRAM)]
    pub lazer_program: Option<UncheckedAccount<'info>>,
    /// CHECK: pinned to the Lazer storage account; the Lazer program reads it.
    #[account(address = LAZER_STORAGE)]
    pub lazer_storage: Option<UncheckedAccount<'info>>,
    /// CHECK: the Lazer program checks it against `storage.treasury` and credits the one-lamport fee.
    #[account(mut)]
    pub lazer_treasury: Option<UncheckedAccount<'info>>,
    /// CHECK: pinned to the instructions sysvar.
    #[account(address = INSTRUCTIONS_SYSVAR)]
    pub instructions_sysvar: Option<UncheckedAccount<'info>>,
    #[account(mut, seeds = [POOL_SEED], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(
        init,
        payer = vol_authority,
        space = 8 + core::mem::size_of::<Expiry>(),
        seeds = [EXPIRY_SEED, market.key().as_ref(), &ts.to_le_bytes()],
        bump
    )]
    pub expiry: AccountLoader<'info, Expiry>,
    pub system_program: Program<'info, System>,
}

pub fn handle_create_expiry(
    ctx: Context<CreateExpiry>,
    ts: i64,
    base: u64,
    step: u64,
    lazer_message: Vec<u8>,
) -> Result<()> {
    let clock = Clock::get()?;
    let now = clock.unix_timestamp;
    require!(ts % DAY_S == EXPIRY_HOUR_S, LeanError::BadSchedule);
    require!(now < ts && ts <= now + MAX_TENOR_DAYS * DAY_S, LeanError::BadSchedule);
    require!(LADDER_STEPS.contains(&step), LeanError::BadStep);
    let s = {
        let a = &ctx.accounts;
        match a.market.spot_source {
            SpotSource::PushAccount { .. } => {
                read_spot(a.price_update.as_deref().ok_or(LeanError::SpotAccountsMissing)?, &a.market, &clock)?
            }
            SpotSource::Lazer { window_s } => {
                let cpi = LazerCpi {
                    payer: a.vol_authority.to_account_info(),
                    program: present(&a.lazer_program)?,
                    storage: present(&a.lazer_storage)?,
                    treasury: present(&a.lazer_treasury)?,
                    system_program: a.system_program.to_account_info(),
                    instructions_sysvar: present(&a.instructions_sysvar)?,
                };
                read_lazer(&cpi, &lazer_message, window_s, &a.market, &clock)?
            }
        }
    };
    let centre = base.checked_add(32 * step).ok_or(LeanError::Overflow)?;
    require!(centre.abs_diff(s) as u128 * PPM as u128 <= s as u128 * BASE_TOL_PPM as u128, LeanError::BaseOffSpot);

    let params = &ctx.accounts.config.params;
    let mut e = ctx.accounts.expiry.load_init()?;
    e.ts = ts;
    e.base = base;
    e.step = step;
    e.f_win_ppm = params.f_win_ppm;
    e.c_loss_ppm = params.c_loss_ppm;
    e.settle_grace_s = params.settle_grace_s;
    e.status = STATUS_OPEN;
    e.bump = ctx.bumps.expiry;
    e.market = ctx.accounts.market.key();

    let pool = &mut ctx.accounts.pool;
    pool.n_open_expiries = pool.n_open_expiries.checked_add(1).ok_or(LeanError::Overflow)?;
    pool.n_live_expiries = pool.n_live_expiries.checked_add(1).ok_or(LeanError::Overflow)?;
    Ok(())
}

#[derive(Accounts)]
pub struct PostCurve<'info> {
    pub vol_authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = vol_authority)]
    pub config: Box<Account<'info, Config>>,
    #[account(seeds = [MARKET_SEED, MARKET_SYMBOL], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(address = market.push_account)]
    pub price_update: Box<Account<'info, PriceUpdateV2>>,
    #[account(mut, has_one = market)]
    pub expiry: AccountLoader<'info, Expiry>,
}

pub fn handle_post_curve(ctx: Context<PostCurve>, mid: [u32; 64], w: [u32; 64], s_ref: u64) -> Result<()> {
    let clock = Clock::get()?;
    let now = clock.unix_timestamp;
    let mut e = ctx.accounts.expiry.load_mut()?;
    require!(e.status == STATUS_OPEN, LeanError::AlreadySettled);
    require!(now < e.ts, LeanError::EntryClosed);
    let s = read_spot(&ctx.accounts.price_update, &ctx.accounts.market, &clock)?;
    require!(s_ref.abs_diff(s) as u128 * PPM as u128 <= s as u128 * S_REF_TOL_PPM as u128, LeanError::SRefOffSpot);

    let params = &ctx.accounts.config.params;
    let old = if e.curve_ts == 0 { None } else { Some((&e.mid, &e.w, (now - e.curve_ts) as u64)) };
    post_curve_check(&mid, &w, params.w_max_ppm, old, params.rate_limit_ppm).map_err(refusal)?;
    e.mid = mid;
    e.w = w;
    e.s_ref = s_ref;
    e.curve_ts = now;
    Ok(())
}

#[derive(Accounts)]
pub struct SetOddsPaused<'info> {
    pub vol_authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = vol_authority)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut)]
    pub expiry: AccountLoader<'info, Expiry>,
}

pub fn handle_set_odds_paused(ctx: Context<SetOddsPaused>, flag: bool) -> Result<()> {
    ctx.accounts.expiry.load_mut()?.odds_paused = flag as u8;
    Ok(())
}
