use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};

use crate::{constants::*, error::LeanError, state::*};

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()))]
    pub program: Program<'info, crate::program::Leanpaper>,
    #[account(constraint = program_data.upgrade_authority_address == Some(authority.key()))]
    pub program_data: Box<Account<'info, ProgramData>>,
    #[account(init, payer = authority, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(init, payer = authority, space = 8 + Pool::INIT_SPACE, seeds = [POOL_SEED], bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[cfg_attr(
        feature = "test-money",
        account(
            init,
            payer = authority,
            seeds = [MUSDC_SEED],
            bump,
            mint::decimals = 6,
            mint::authority = pool,
            mint::token_program = token_program
        )
    )]
    pub usdc_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        init,
        payer = authority,
        seeds = [VAULT_SEED],
        bump,
        token::mint = usdc_mint,
        token::authority = pool,
        token::token_program = token_program
    )]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    /// CHECK: the LEAN mint; Anchor allocates it for Token-2022 and the handler initializes NonTransferable then the
    /// mint (SPEC 4.5).
    #[account(
        init,
        payer = authority,
        space = anchor_spl::token_interface::find_mint_account_size(Some(&vec![
            anchor_spl::token_interface::spl_token_2022::extension::ExtensionType::NonTransferable
        ]))?,
        owner = token_2022_program.key(),
        seeds = [LEAN_SEED],
        bump
    )]
    pub token_mint: UncheckedAccount<'info>,
    pub token_program: Interface<'info, TokenInterface>,
    pub token_2022_program: Program<'info, anchor_spl::token_2022::Token2022>,
    pub system_program: Program<'info, System>,
}

pub fn handle_initialize(ctx: Context<Initialize>, params: Params, seed_amount: u64) -> Result<()> {
    params.check()?;
    #[cfg(feature = "test-money")]
    {
        require!(seed_amount <= 10_000_000 * 1_000_000, LeanError::OutOfBounds);
        if seed_amount > 0 {
            let accounts = anchor_spl::token_interface::MintTo {
                mint: ctx.accounts.usdc_mint.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
                authority: ctx.accounts.pool.to_account_info(),
            };
            let seeds: &[&[u8]] = &[POOL_SEED, &[ctx.bumps.pool]];
            let signer = [seeds];
            let cpi = CpiContext::new_with_signer(ctx.accounts.token_program.key(), accounts, &signer);
            anchor_spl::token_interface::mint_to(cpi, seed_amount)?;
        }
    }
    #[cfg(not(feature = "test-money"))]
    require!(seed_amount == 0, LeanError::OutOfBounds);

    super::token::create_lean_mint(
        ctx.accounts.token_mint.to_account_info(),
        &ctx.accounts.pool.key(),
        ctx.accounts.token_2022_program.to_account_info(),
    )?;

    let authority = ctx.accounts.authority.key();
    let config = &mut ctx.accounts.config;
    config.admin = authority;
    config.pending_admin = Pubkey::default();
    config.guardian = authority;
    config.vol_authority = authority;
    config.dev_wallet = Pubkey::default();
    config.usdc_mint = ctx.accounts.usdc_mint.key();
    config.vault = ctx.accounts.vault.key();
    config.token_mint = ctx.accounts.token_mint.key();
    config.treasury = Pubkey::default();
    config.params = params;
    config.paused_open = false;
    config.bump = ctx.bumps.config;

    let pool = &mut ctx.accounts.pool;
    pool.e = seed_amount;
    pool.e_ref = seed_amount.min(params.l_star);
    pool.bump = ctx.bumps.pool;
    Ok(())
}

#[derive(Accounts)]
pub struct SetParams<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = admin)]
    pub config: Box<Account<'info, Config>>,
    #[account(seeds = [POOL_SEED], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
}

pub fn handle_set_params(ctx: Context<SetParams>, params: Params) -> Result<()> {
    params.check()?;
    let config = &mut ctx.accounts.config;
    require!(params.l_star >= config.params.l_star, LeanError::Immutable);
    if ctx.accounts.pool.total_minted > 0 {
        let old = &config.params;
        require!(
            params.r0 == old.r0 && params.s_p == old.s_p && params.h_flat == old.h_flat,
            LeanError::Immutable
        );
    }
    config.params = params;
    Ok(())
}

#[derive(Accounts)]
pub struct SetKeys<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = admin)]
    pub config: Box<Account<'info, Config>>,
    #[account(address = config.usdc_mint)]
    pub usdc_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(token::mint = usdc_mint)]
    pub dev_wallet: Option<InterfaceAccount<'info, TokenAccount>>,
    #[account(token::mint = usdc_mint)]
    pub treasury: Option<InterfaceAccount<'info, TokenAccount>>,
}

pub fn handle_set_keys(ctx: Context<SetKeys>, guardian: Option<Pubkey>, vol_authority: Option<Pubkey>) -> Result<()> {
    let config = &mut ctx.accounts.config;
    if let Some(key) = guardian {
        config.guardian = key;
    }
    if let Some(key) = vol_authority {
        config.vol_authority = key;
    }
    if let Some(account) = &ctx.accounts.dev_wallet {
        config.dev_wallet = account.key();
    }
    if let Some(account) = &ctx.accounts.treasury {
        config.treasury = account.key();
    }
    Ok(())
}

#[derive(Accounts)]
pub struct AdminConfig<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = admin)]
    pub config: Box<Account<'info, Config>>,
}

pub fn handle_propose_admin(ctx: Context<AdminConfig>, new_admin: Pubkey) -> Result<()> {
    ctx.accounts.config.pending_admin = new_admin;
    Ok(())
}

#[derive(Accounts)]
pub struct AcceptAdmin<'info> {
    pub pending_admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = pending_admin)]
    pub config: Box<Account<'info, Config>>,
}

pub fn handle_accept_admin(ctx: Context<AcceptAdmin>) -> Result<()> {
    let config = &mut ctx.accounts.config;
    config.admin = config.pending_admin;
    config.pending_admin = Pubkey::default();
    Ok(())
}

#[derive(Accounts)]
pub struct PauseOpen<'info> {
    #[account(constraint = signer.key() == config.guardian || signer.key() == config.admin)]
    pub signer: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
}

pub fn handle_pause_open(ctx: Context<PauseOpen>) -> Result<()> {
    ctx.accounts.config.paused_open = true;
    Ok(())
}

pub fn handle_unpause_open(ctx: Context<AdminConfig>) -> Result<()> {
    ctx.accounts.config.paused_open = false;
    Ok(())
}

#[derive(Accounts)]
pub struct CreateMarket<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin)]
    pub config: Box<Account<'info, Config>>,
    #[account(init, payer = admin, space = 8 + Market::INIT_SPACE, seeds = [MARKET_SEED, MARKET_SYMBOL], bump)]
    pub market: Box<Account<'info, Market>>,
    pub system_program: Program<'info, System>,
}

#[allow(clippy::too_many_arguments)]
pub fn handle_create_market(
    ctx: Context<CreateMarket>,
    spot_source: SpotSource,
    settle_mode: SettleMode,
    core_feed_id: [u8; 32],
    lazer_feed_id: u32,
    expo: i32,
    settle_max_conf_bp: u32,
    settle_window_s: u32,
) -> Result<()> {
    require!(expo == -8, LeanError::OutOfBounds);
    require!((10..=500).contains(&settle_max_conf_bp), LeanError::OutOfBounds);
    require!((300..=3_600).contains(&settle_window_s), LeanError::OutOfBounds);
    match spot_source {
        SpotSource::PushAccount { max_age_s, max_conf_bp } => {
            require!((5..=900).contains(&max_age_s), LeanError::OutOfBounds);
            require!((10..=500).contains(&max_conf_bp), LeanError::OutOfBounds);
        }
        SpotSource::Lazer { window_s } => require!((2..=30).contains(&window_s), LeanError::OutOfBounds),
    }
    let market = &mut ctx.accounts.market;
    market.symbol = [0; 8];
    market.symbol[..MARKET_SYMBOL.len()].copy_from_slice(MARKET_SYMBOL);
    market.core_feed_id = core_feed_id;
    market.push_account =
        Pubkey::find_program_address(&[&0u16.to_le_bytes(), &core_feed_id], &PYTH_PUSH_ORACLE).0;
    market.lazer_feed_id = lazer_feed_id;
    market.spot_source = spot_source;
    market.settle_mode = settle_mode;
    market.settle_max_conf_bp = settle_max_conf_bp;
    market.settle_window_s = settle_window_s;
    market.expo = expo;
    market.bump = ctx.bumps.market;
    Ok(())
}
