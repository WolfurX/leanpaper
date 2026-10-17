use anchor_lang::prelude::*;
use anchor_spl::token_interface::{
    initialize_mint2, non_transferable_mint_initialize, transfer_checked, InitializeMint2, Mint,
    NonTransferableMintInitialize, TokenAccount, TokenInterface, TransferChecked,
};

use crate::{constants::*, error::LeanError, state::*};

/// SPEC 4.5: `InitializeNonTransferableMint` before `InitializeMint2` (the order is mandatory). The account is already
/// allocated for Token-2022 by `initialize`.
pub fn create_lean_mint<'info>(
    mint: AccountInfo<'info>,
    pool: &Pubkey,
    token_2022_program: AccountInfo<'info>,
) -> Result<()> {
    let accounts = NonTransferableMintInitialize { token_program_id: token_2022_program.clone(), mint: mint.clone() };
    non_transferable_mint_initialize(CpiContext::new(token_2022_program.key(), accounts))?;
    let cpi = CpiContext::new(token_2022_program.key(), InitializeMint2 { mint });
    initialize_mint2(cpi, 6, pool, None)
}

#[derive(Accounts)]
pub struct SweepDev<'info> {
    #[account(
        seeds = [CONFIG_SEED],
        bump = config.bump,
        constraint = config.dev_wallet != Pubkey::default() @ LeanError::KeysUnset
    )]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [POOL_SEED], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(address = config.usdc_mint)]
    pub usdc_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, address = config.vault)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, address = config.dev_wallet)]
    pub dev_wallet: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
}

/// SPEC 4.7: anyone moves `dev_accrued` from the vault to the pinned dev wallet.
pub fn handle_sweep_dev(ctx: Context<SweepDev>) -> Result<()> {
    let accounts = TransferChecked {
        from: ctx.accounts.vault.to_account_info(),
        mint: ctx.accounts.usdc_mint.to_account_info(),
        to: ctx.accounts.dev_wallet.to_account_info(),
        authority: ctx.accounts.pool.to_account_info(),
    };
    let seeds: &[&[u8]] = &[POOL_SEED, &[ctx.accounts.pool.bump]];
    let signer = [seeds];
    let cpi = CpiContext::new_with_signer(ctx.accounts.token_program.key(), accounts, &signer);
    transfer_checked(cpi, ctx.accounts.pool.dev_accrued, ctx.accounts.usdc_mint.decimals)?;
    ctx.accounts.pool.dev_accrued = 0;
    Ok(())
}
