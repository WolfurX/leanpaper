pub mod constants;
pub mod error;
pub mod instructions;
pub mod math;
pub mod ntab;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("7j7qt71tQBz6ATK2sNHT2dJaTdEfqgaAneVMyZf22fYc");

#[program]
pub mod lean_spike {
    use super::*;

    pub fn init_expiry(
        ctx: Context<InitExpiry>,
        ts: i64,
        mid: [u32; 64],
        w: [u32; 64],
        s_ref: u64,
        base: u64,
        step: u64,
        cap: u64,
    ) -> Result<()> {
        crate::instructions::init_expiry::handle_init_expiry(ctx, ts, mid, w, s_ref, base, step, cap)
    }

    pub fn read_core(ctx: Context<ReadCore>) -> Result<()> {
        crate::instructions::read_core::handle_read_core(ctx)
    }

    pub fn sum_liab(ctx: Context<SumLiab>, args: OpenArgs) -> Result<()> {
        crate::instructions::sum_liab::handle_sum_liab(ctx, args)
    }
}
