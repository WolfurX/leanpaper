use anchor_lang::prelude::*;

use crate::{constants::EXPIRY_SEED, state::Expiry};

#[derive(Accounts)]
#[instruction(ts: i64)]
pub struct InitExpiry<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(
        init,
        payer = payer,
        space = 8 + core::mem::size_of::<Expiry>(),
        seeds = [EXPIRY_SEED, &ts.to_le_bytes()],
        bump
    )]
    pub expiry: AccountLoader<'info, Expiry>,
    pub system_program: Program<'info, System>,
}

pub fn handle_init_expiry(
    ctx: Context<InitExpiry>,
    _ts: i64,
    mid: [u32; 64],
    w: [u32; 64],
    s_ref: u64,
    base: u64,
    step: u64,
    cap: u64,
) -> Result<()> {
    let mut e = ctx.accounts.expiry.load_init()?;
    e.mid = mid;
    e.w = w;
    e.s_ref = s_ref;
    e.base = base;
    e.step = step;
    e.cap = cap;
    Ok(())
}
