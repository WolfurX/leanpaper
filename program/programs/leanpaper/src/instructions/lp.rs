use anchor_lang::prelude::*;
use anchor_spl::token_interface::{transfer_checked, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::{constants::*, error::LeanError, math::caps::caps, state::*};

#[derive(Accounts)]
pub struct DepositLp<'info> {
    pub depositor: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [POOL_SEED], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(address = config.usdc_mint)]
    pub usdc_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, address = config.vault)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, token::mint = usdc_mint, token::authority = depositor)]
    pub depositor_usdc: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
}

pub fn handle_deposit_lp(ctx: Context<DepositLp>, amount: u64) -> Result<()> {
    let accounts = TransferChecked {
        from: ctx.accounts.depositor_usdc.to_account_info(),
        mint: ctx.accounts.usdc_mint.to_account_info(),
        to: ctx.accounts.vault.to_account_info(),
        authority: ctx.accounts.depositor.to_account_info(),
    };
    let cpi = CpiContext::new(ctx.accounts.token_program.key(), accounts);
    transfer_checked(cpi, amount, ctx.accounts.usdc_mint.decimals)?;

    let l_star = ctx.accounts.config.params.l_star;
    let pool = &mut ctx.accounts.pool;
    pool.e = pool.e.checked_add(amount).ok_or(LeanError::Overflow)?;
    pool.e_ref = pool.e_ref.max(pool.e.min(l_star));
    Ok(())
}

#[derive(Accounts)]
pub struct WithdrawLp<'info> {
    pub admin: Signer<'info>,
    #[account(
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = admin,
        constraint = config.treasury != Pubkey::default() @ LeanError::KeysUnset
    )]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [POOL_SEED], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(seeds = [MARKET_SEED, MARKET_SYMBOL], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(address = config.usdc_mint)]
    pub usdc_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, address = config.vault)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, address = config.treasury)]
    pub treasury: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
}

/// The remaining accounts are every status-Open Expiry of the market (SPEC 2.4).
pub fn handle_withdraw_lp<'info>(ctx: Context<'info, WithdrawLp<'info>>, amount: u64) -> Result<()> {
    let listed = ctx.remaining_accounts;
    require!(listed.len() == ctx.accounts.pool.n_live_expiries as usize, LeanError::ExpiryListIncomplete);
    let market = ctx.accounts.market.key();
    let mut top_exposure = 0u64;
    for (i, info) in listed.iter().enumerate() {
        require!(!listed[..i].iter().any(|seen| seen.key == info.key), LeanError::ExpiryListIncomplete);
        let expiry = AccountLoader::<Expiry>::try_from(info)?;
        let e = expiry.load()?;
        require!(e.status == STATUS_OPEN && e.market == market, LeanError::ExpiryListIncomplete);
        top_exposure = top_exposure.max(e.exposure);
    }

    let params = &ctx.accounts.config.params;
    let e_after = ctx.accounts.pool.e.checked_sub(amount).ok_or(LeanError::Overflow)?;
    let e_ref_after = e_after.min(params.l_star);
    let c = caps(e_ref_after, params.gamma_ppm, params.kappa_ppm, params.alpha_ppm, params.beta_ppm);
    require!(ctx.accounts.pool.r <= c.cap4, LeanError::PoolCap);
    require!(top_exposure <= c.cap3, LeanError::ExpiryCapReached);
    require!(ctx.accounts.pool.r <= e_after, LeanError::Invariant);

    let accounts = TransferChecked {
        from: ctx.accounts.vault.to_account_info(),
        mint: ctx.accounts.usdc_mint.to_account_info(),
        to: ctx.accounts.treasury.to_account_info(),
        authority: ctx.accounts.pool.to_account_info(),
    };
    let seeds: &[&[u8]] = &[POOL_SEED, &[ctx.accounts.pool.bump]];
    let signer = [seeds];
    let cpi = CpiContext::new_with_signer(ctx.accounts.token_program.key(), accounts, &signer);
    transfer_checked(cpi, amount, ctx.accounts.usdc_mint.decimals)?;

    let pool = &mut ctx.accounts.pool;
    pool.e = e_after;
    pool.e_ref = e_ref_after;
    Ok(())
}
