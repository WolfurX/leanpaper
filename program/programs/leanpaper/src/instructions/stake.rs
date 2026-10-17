use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token_2022::Token2022,
    token_interface::{
        burn, mint_to, transfer_checked, Burn, Mint, MintTo, TokenAccount, TokenInterface, TransferChecked,
    },
};

use crate::{
    constants::*,
    error::{refusal, LeanError},
    math::fees,
    state::*,
};

#[derive(Accounts)]
pub struct StakeTokens<'info> {
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    pub owner: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [POOL_SEED], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, address = config.token_mint)]
    pub token_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        init_if_needed,
        payer = rent_payer,
        space = 8 + Stake::INIT_SPACE,
        seeds = [STAKE_SEED, owner.key().as_ref()],
        bump
    )]
    pub stake: Box<Account<'info, Stake>>,
    #[account(
        mut,
        associated_token::mint = token_mint,
        associated_token::authority = owner,
        associated_token::token_program = token_2022_program
    )]
    pub owner_lean: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_2022_program: Program<'info, Token2022>,
    pub system_program: Program<'info, System>,
}

/// SPEC 4.6: one `sync` before the amount changes, then the LEAN is burned (a NonTransferable mint cannot move to a
/// vault).
pub fn handle_stake(ctx: Context<StakeTokens>, amount: u64) -> Result<()> {
    let pool = &mut ctx.accounts.pool;
    let stake = &mut ctx.accounts.stake;
    if stake.owner == Pubkey::default() {
        stake.owner = ctx.accounts.owner.key();
        stake.rent_payer = ctx.accounts.rent_payer.key();
        stake.bump = ctx.bumps.stake;
    }
    (stake.pending, stake.acc_snapshot) =
        fees::sync(stake.amount, pool.acc_reward_per_token, stake.acc_snapshot, stake.pending).map_err(refusal)?;

    let accounts = Burn {
        mint: ctx.accounts.token_mint.to_account_info(),
        from: ctx.accounts.owner_lean.to_account_info(),
        authority: ctx.accounts.owner.to_account_info(),
    };
    burn(CpiContext::new(ctx.accounts.token_2022_program.key(), accounts), amount)?;

    stake.amount = stake.amount.checked_add(amount as u128).ok_or(LeanError::Overflow)?;
    pool.staked_total = pool.staked_total.checked_add(amount as u128).ok_or(LeanError::Overflow)?;
    Ok(())
}

#[derive(Accounts)]
pub struct UnstakeTokens<'info> {
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    pub owner: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [POOL_SEED], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, address = config.token_mint)]
    pub token_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, seeds = [STAKE_SEED, owner.key().as_ref()], bump = stake.bump)]
    pub stake: Box<Account<'info, Stake>>,
    #[account(
        init_if_needed,
        payer = rent_payer,
        associated_token::mint = token_mint,
        associated_token::authority = owner,
        associated_token::token_program = token_2022_program
    )]
    pub owner_lean: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_2022_program: Program<'info, Token2022>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

/// SPEC 4.6: `sync`, then the amount leaves the stake and the same LEAN is minted back.
pub fn handle_unstake(ctx: Context<UnstakeTokens>, amount: u64) -> Result<()> {
    let pool = &mut ctx.accounts.pool;
    let stake = &mut ctx.accounts.stake;
    (stake.pending, stake.acc_snapshot) =
        fees::sync(stake.amount, pool.acc_reward_per_token, stake.acc_snapshot, stake.pending).map_err(refusal)?;
    stake.amount = stake.amount.checked_sub(amount as u128).ok_or(LeanError::Overflow)?;
    pool.staked_total = pool.staked_total.checked_sub(amount as u128).ok_or(LeanError::Overflow)?;

    let accounts = MintTo {
        mint: ctx.accounts.token_mint.to_account_info(),
        to: ctx.accounts.owner_lean.to_account_info(),
        authority: pool.to_account_info(),
    };
    let seeds: &[&[u8]] = &[POOL_SEED, &[pool.bump]];
    let signer = [seeds];
    let cpi = CpiContext::new_with_signer(ctx.accounts.token_2022_program.key(), accounts, &signer);
    mint_to(cpi, amount)
}

#[derive(Accounts)]
pub struct ClaimRewards<'info> {
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    pub owner: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [POOL_SEED], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(address = config.usdc_mint)]
    pub usdc_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, address = config.vault)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, seeds = [STAKE_SEED, owner.key().as_ref()], bump = stake.bump)]
    pub stake: Box<Account<'info, Stake>>,
    #[account(
        init_if_needed,
        payer = rent_payer,
        associated_token::mint = usdc_mint,
        associated_token::authority = owner,
        associated_token::token_program = token_program
    )]
    pub owner_usdc: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

/// SPEC 4.6: `sync`, then `pending` is paid from the vault and zeroed; a zero `pending` pays 0.
pub fn handle_claim_rewards(ctx: Context<ClaimRewards>) -> Result<()> {
    let pool = &mut ctx.accounts.pool;
    let stake = &mut ctx.accounts.stake;
    (stake.pending, stake.acc_snapshot) =
        fees::sync(stake.amount, pool.acc_reward_per_token, stake.acc_snapshot, stake.pending).map_err(refusal)?;
    let paid = stake.pending;

    let accounts = TransferChecked {
        from: ctx.accounts.vault.to_account_info(),
        mint: ctx.accounts.usdc_mint.to_account_info(),
        to: ctx.accounts.owner_usdc.to_account_info(),
        authority: pool.to_account_info(),
    };
    let seeds: &[&[u8]] = &[POOL_SEED, &[pool.bump]];
    let signer = [seeds];
    let cpi = CpiContext::new_with_signer(ctx.accounts.token_program.key(), accounts, &signer);
    transfer_checked(cpi, paid, ctx.accounts.usdc_mint.decimals)?;

    pool.staker_pool = pool.staker_pool.checked_sub(paid).ok_or(LeanError::Overflow)?;
    stake.pending = 0;
    Ok(())
}

#[derive(Accounts)]
pub struct CloseStake<'info> {
    pub owner: Signer<'info>,
    #[account(
        mut,
        seeds = [STAKE_SEED, owner.key().as_ref()],
        bump = stake.bump,
        close = stake_rent_payer,
        constraint = stake.amount == 0 && stake.pending == 0 @ LeanError::StakeNotEmpty
    )]
    pub stake: Box<Account<'info, Stake>>,
    /// CHECK: paid the Stake rent and gets it back, nothing else.
    #[account(mut, address = stake.rent_payer)]
    pub stake_rent_payer: UncheckedAccount<'info>,
}

/// SPEC 4.6: an empty Stake closes to the fee payer that created it.
pub fn handle_close_stake(_ctx: Context<CloseStake>) -> Result<()> {
    Ok(())
}
