use anchor_lang::prelude::*;
use anchor_spl::token_interface::{transfer_checked, Mint, TokenAccount, TokenInterface, TransferChecked};
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

use super::spot::{present, read_lazer, read_spot, LazerCpi};
use crate::{
    constants::*,
    error::{refusal, LeanError},
    math::{
        caps::{add_ticket, admit, caps, exposure},
        curve::{price, Curve, Terms},
        Side,
    },
    state::*,
};

#[derive(Accounts)]
pub struct OpenPosition<'info> {
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    pub owner: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [POOL_SEED], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(seeds = [MARKET_SEED, MARKET_SYMBOL], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, has_one = market)]
    pub expiry: AccountLoader<'info, Expiry>,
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
    #[account(
        init_if_needed,
        payer = rent_payer,
        space = 8 + User::INIT_SPACE,
        seeds = [USER_SEED, owner.key().as_ref()],
        bump
    )]
    pub user: Account<'info, User>,
    #[account(
        init,
        payer = rent_payer,
        space = 8 + Position::INIT_SPACE,
        seeds = [POSITION_SEED, owner.key().as_ref(), &user.next_seq.to_le_bytes()],
        bump
    )]
    pub position: Account<'info, Position>,
    #[account(address = config.usdc_mint)]
    pub usdc_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        mut,
        associated_token::mint = usdc_mint,
        associated_token::authority = owner,
        associated_token::token_program = token_program
    )]
    pub owner_usdc: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, address = config.vault)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

pub fn handle_open_position(
    ctx: Context<OpenPosition>,
    side: u8,
    strike_idx: u8,
    stake: u64,
    min_payout: u64,
    lazer_message: Vec<u8>,
) -> Result<()> {
    require!(side < 2 && strike_idx < 64, LeanError::OutOfBounds);
    let side_e = if side == 0 { Side::Above } else { Side::Below };
    let j = strike_idx as usize;
    let params = &ctx.accounts.config.params;
    require!(!ctx.accounts.config.paused_open, LeanError::Paused);

    let clock = Clock::get()?;
    let now = clock.unix_timestamp;
    let mut loaded = ctx.accounts.expiry.load_mut()?;
    let e = &mut *loaded;
    require!(e.odds_paused == 0, LeanError::OddsPaused);
    require!(e.status == STATUS_OPEN, LeanError::AlreadySettled);
    require!(now <= e.ts - params.cutoff_s as i64, LeanError::EntryClosed);
    require!(e.curve_ts > 0 && now - e.curve_ts <= params.curve_max_age_s as i64, LeanError::CurveStale);

    let s = {
        let a = &ctx.accounts;
        match a.market.spot_source {
            SpotSource::PushAccount { .. } => {
                read_spot(a.price_update.as_deref().ok_or(LeanError::SpotAccountsMissing)?, &a.market, &clock)?
            }
            SpotSource::Lazer { window_s } => {
                let cpi = LazerCpi {
                    payer: a.rent_payer.to_account_info(),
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
    let curve = Curve { mid: &e.mid, w: &e.w, s_ref: e.s_ref, base_u: e.base, step_u: e.step };
    let terms = Terms {
        p_min_ppm: params.p_min_ppm,
        p_max_ppm: params.p_max_ppm,
        f_win_ppm: e.f_win_ppm,
        c_loss_ppm: e.c_loss_ppm,
    };
    let quote = price(&curve, &terms, s, (e.ts - now) as u64, side_e, j, stake).map_err(refusal)?.quote;
    require!(quote.net >= min_payout, LeanError::PayoutBelowMin);
    require!(stake >= params.min_stake, LeanError::StakeTooSmall);

    let exposure_before = e.exposure;
    let bucket_before = if side == 0 { e.bucket_above[j] } else { e.bucket_below[j] };
    let pool = &mut ctx.accounts.pool;
    e.premiums = e.premiums.checked_add(stake).ok_or(LeanError::Overflow)?;
    pool.premiums_open = pool.premiums_open.checked_add(stake).ok_or(LeanError::Overflow)?;
    e.total_basis = e.total_basis.checked_add(quote.b).ok_or(LeanError::Overflow)?;
    let bucket = if side == 0 { &mut e.bucket_above } else { &mut e.bucket_below };
    add_ticket(&mut e.liab, &mut e.win_basis, &mut e.win_stake, bucket, side_e, j, quote.y, quote.b, stake)
        .map_err(refusal)?;
    let exposure_after = exposure(&e.liab, &e.win_stake, e.premiums, e.c_loss_ppm).map_err(refusal)?;
    let c = caps(pool.e_ref, params.gamma_ppm, params.kappa_ppm, params.alpha_ppm, params.beta_ppm);
    admit(quote.y, bucket_before, exposure_before, exposure_after, pool.r, &c).map_err(refusal)?;

    let accounts = TransferChecked {
        from: ctx.accounts.owner_usdc.to_account_info(),
        mint: ctx.accounts.usdc_mint.to_account_info(),
        to: ctx.accounts.vault.to_account_info(),
        authority: ctx.accounts.owner.to_account_info(),
    };
    let cpi = CpiContext::new(ctx.accounts.token_program.key(), accounts);
    transfer_checked(cpi, stake, ctx.accounts.usdc_mint.decimals)?;

    let user = &mut ctx.accounts.user;
    let position = &mut ctx.accounts.position;
    position.owner = ctx.accounts.owner.key();
    position.expiry = ctx.accounts.expiry.key();
    position.rent_payer = ctx.accounts.rent_payer.key();
    position.stake = stake;
    position.payout = quote.y;
    position.q_ppm = quote.q;
    position.p_side_ppm = quote.p_side;
    position.w_ppm = quote.w;
    position.basis = quote.b;
    position.spot_open = s;
    position.opened_ts = now;
    position.seq = user.next_seq;
    position.side = side;
    position.strike_idx = strike_idx;
    position.status = POSITION_OPEN;
    position.bump = ctx.bumps.position;
    if user.owner == Pubkey::default() {
        user.owner = ctx.accounts.owner.key();
        user.bump = ctx.bumps.user;
    }
    user.next_seq = user.next_seq.checked_add(1).ok_or(LeanError::Overflow)?;

    e.n_open = e.n_open.checked_add(1).ok_or(LeanError::Overflow)?;
    e.exposure = exposure_after;
    pool.r = pool
        .r
        .checked_sub(exposure_before)
        .and_then(|r| r.checked_add(exposure_after))
        .ok_or(LeanError::Overflow)?;
    Ok(())
}
