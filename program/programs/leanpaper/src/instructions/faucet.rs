use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token_interface::{mint_to, Mint, MintTo, TokenAccount, TokenInterface},
};

use crate::{constants::*, error::LeanError, state::*};

#[derive(Accounts)]
pub struct Faucet<'info> {
    #[account(mut)]
    pub rent_payer: Signer<'info>,
    pub owner: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(seeds = [POOL_SEED], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, address = config.usdc_mint)]
    pub usdc_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        init_if_needed,
        payer = rent_payer,
        space = 8 + User::INIT_SPACE,
        seeds = [USER_SEED, owner.key().as_ref()],
        bump
    )]
    pub user: Box<Account<'info, User>>,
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

/// SPEC 6.5: `faucet_amount` mock USDC per `faucet_cooldown_s` per owner, minted to the owner's ATA.
pub fn handle_faucet(ctx: Context<Faucet>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let params = &ctx.accounts.config.params;
    let user = &mut ctx.accounts.user;
    require!(now - user.faucet_at >= params.faucet_cooldown_s as i64, LeanError::FaucetCooldown);
    if user.owner == Pubkey::default() {
        user.owner = ctx.accounts.owner.key();
        user.bump = ctx.bumps.user;
    }
    user.faucet_at = now;

    let accounts = MintTo {
        mint: ctx.accounts.usdc_mint.to_account_info(),
        to: ctx.accounts.owner_usdc.to_account_info(),
        authority: ctx.accounts.pool.to_account_info(),
    };
    let seeds: &[&[u8]] = &[POOL_SEED, &[ctx.accounts.pool.bump]];
    let signer = [seeds];
    let cpi = CpiContext::new_with_signer(ctx.accounts.token_program.key(), accounts, &signer);
    mint_to(cpi, params.faucet_amount)
}
