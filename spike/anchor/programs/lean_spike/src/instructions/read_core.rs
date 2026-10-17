use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::{get_feed_id_from_hex, PriceUpdateV2, VerificationLevel};

use crate::{constants::*, error::SpikeError, state::CoreResult};

#[derive(Accounts)]
pub struct ReadCore<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub price_update: Account<'info, PriceUpdateV2>,
    #[account(
        init_if_needed,
        payer = payer,
        space = 8 + CoreResult::INIT_SPACE,
        seeds = [CORE_SEED],
        bump
    )]
    pub result: Account<'info, CoreResult>,
    pub system_program: Program<'info, System>,
}

pub fn handle_read_core(ctx: Context<ReadCore>) -> Result<()> {
    let pu = &ctx.accounts.price_update;
    require!(
        pu.verification_level.gte(VerificationLevel::Full),
        SpikeError::NotFullyVerified
    );
    let feed_id = get_feed_id_from_hex(BTC_USD_FEED_HEX).map_err(|_| error!(SpikeError::WrongFeed))?;
    require!(pu.price_message.feed_id == feed_id, SpikeError::WrongFeed);
    let m = &pu.price_message;
    let r = &mut ctx.accounts.result;
    r.publish_time = m.publish_time;
    r.prev_publish_time = m.prev_publish_time;
    r.price = m.price;
    r.conf = m.conf;
    r.expo = m.exponent;
    r.bump = ctx.bumps.result;
    Ok(())
}
