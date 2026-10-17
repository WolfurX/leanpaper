use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token_2022::Token2022,
    token_interface::{mint_to, transfer_checked, Mint, MintTo, TokenAccount, TokenInterface, TransferChecked},
};

use crate::{
    constants::*,
    error::{refusal, LeanError},
    events::Claimed,
    math::{fees::fee_win_i, supply},
    state::*,
};

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [POOL_SEED], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, address = config.vault)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(address = config.usdc_mint)]
    pub usdc_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, address = config.token_mint)]
    pub token_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut)]
    pub expiry: AccountLoader<'info, Expiry>,
    #[account(mut, has_one = expiry, close = position_rent_payer)]
    pub position: Box<Account<'info, Position>>,
    /// CHECK: the open's fee payer, which gets the Position rent back and nothing else.
    #[account(mut, address = position.rent_payer)]
    pub position_rent_payer: UncheckedAccount<'info>,
    /// CHECK: the authority the USDC ATA derives from.
    #[account(address = position.owner)]
    pub owner: UncheckedAccount<'info>,
    #[account(
        init_if_needed,
        payer = rent_payer,
        associated_token::mint = usdc_mint,
        associated_token::authority = owner,
        associated_token::token_program = token_program
    )]
    pub owner_usdc: Option<Box<InterfaceAccount<'info, TokenAccount>>>,
    #[account(
        init_if_needed,
        payer = rent_payer,
        associated_token::mint = token_mint,
        associated_token::authority = owner,
        associated_token::token_program = token_2022_program
    )]
    pub owner_lean: Option<Box<InterfaceAccount<'info, TokenAccount>>>,
    pub token_program: Interface<'info, TokenInterface>,
    pub token_2022_program: Program<'info, Token2022>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

/// SPEC 4.2 and 4.4: a win pays `Y - ceil(f_win x (Y - stake))`, a void refunds the stake, a loss moves no USDC and
/// mints `mint_i` LEAN. The Position closes to its rent payer.
pub fn handle_claim(ctx: Context<Claim>) -> Result<()> {
    let mut loaded = ctx.accounts.expiry.load_mut()?;
    let e = &mut *loaded;
    require!(e.status != STATUS_OPEN, LeanError::NotFinal);
    let position = &ctx.accounts.position;
    let outcome = if e.status == STATUS_VOIDED {
        OUTCOME_VOID
    } else {
        let won = if position.side == 0 { e.i_star > position.strike_idx } else { e.i_star <= position.strike_idx };
        if won { OUTCOME_WON } else { OUTCOME_LOST }
    };

    let mut mint = 0u128;
    let amount = match outcome {
        OUTCOME_WON => {
            let fee = fee_win_i(e.f_win_ppm, position.payout, position.stake).map_err(refusal)?;
            position.payout.checked_sub(fee).ok_or(LeanError::Overflow)?
        }
        OUTCOME_VOID => position.stake,
        _ => 0,
    };

    if outcome == OUTCOME_LOST {
        require!(ctx.accounts.owner_usdc.is_none(), LeanError::WrongClaimAccounts);
        let owner_lean = ctx.accounts.owner_lean.as_ref().ok_or(LeanError::WrongClaimAccounts)?;
        mint = supply::mint_i(e.rate_e, position.basis);
        let accounts = MintTo {
            mint: ctx.accounts.token_mint.to_account_info(),
            to: owner_lean.to_account_info(),
            authority: ctx.accounts.pool.to_account_info(),
        };
        let seeds: &[&[u8]] = &[POOL_SEED, &[ctx.accounts.pool.bump]];
        let signer = [seeds];
        let cpi = CpiContext::new_with_signer(ctx.accounts.token_2022_program.key(), accounts, &signer);
        mint_to(cpi, u64::try_from(mint).map_err(|_| LeanError::Overflow)?)?;
        let pool = &mut ctx.accounts.pool;
        pool.total_minted = pool.total_minted.checked_add(mint).ok_or(LeanError::Overflow)?;
    } else {
        require!(ctx.accounts.owner_lean.is_none(), LeanError::WrongClaimAccounts);
        let owner_usdc = ctx.accounts.owner_usdc.as_ref().ok_or(LeanError::WrongClaimAccounts)?;
        let accounts = TransferChecked {
            from: ctx.accounts.vault.to_account_info(),
            mint: ctx.accounts.usdc_mint.to_account_info(),
            to: owner_usdc.to_account_info(),
            authority: ctx.accounts.pool.to_account_info(),
        };
        let seeds: &[&[u8]] = &[POOL_SEED, &[ctx.accounts.pool.bump]];
        let signer = [seeds];
        let cpi = CpiContext::new_with_signer(ctx.accounts.token_program.key(), accounts, &signer);
        transfer_checked(cpi, amount, ctx.accounts.usdc_mint.decimals)?;
        e.owed = e.owed.checked_sub(amount).ok_or(LeanError::Overflow)?;
        let pool = &mut ctx.accounts.pool;
        pool.unclaimed = pool.unclaimed.checked_sub(amount).ok_or(LeanError::Overflow)?;
    }
    e.n_open = e.n_open.checked_sub(1).ok_or(LeanError::Overflow)?;

    emit!(Claimed {
        owner: position.owner,
        position: ctx.accounts.position.key(),
        expiry: ctx.accounts.expiry.key(),
        seq: position.seq,
        outcome,
        amount,
        mint,
        stake: position.stake,
        payout: position.payout,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct CloseExpiry<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [POOL_SEED], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: paid the Expiry rent and gets it back, nothing else.
    #[account(mut, address = config.vol_authority)]
    pub vol_authority: UncheckedAccount<'info>,
    #[account(mut, close = vol_authority)]
    pub expiry: AccountLoader<'info, Expiry>,
}

/// SPEC 4.2: the residual `owed` after the last claim (at most a micro-USDC per winner) moves to `e`.
pub fn handle_close_expiry(ctx: Context<CloseExpiry>) -> Result<()> {
    let e = ctx.accounts.expiry.load()?;
    require!(e.status != STATUS_OPEN, LeanError::NotFinal);
    require!(e.n_open == 0, LeanError::ExpiryNotEmpty);
    let pool = &mut ctx.accounts.pool;
    pool.e = pool.e.checked_add(e.owed).ok_or(LeanError::Overflow)?;
    pool.unclaimed = pool.unclaimed.checked_sub(e.owed).ok_or(LeanError::Overflow)?;
    pool.n_open_expiries = pool.n_open_expiries.checked_sub(1).ok_or(LeanError::Overflow)?;
    Ok(())
}
