use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct CoreResult {
    pub publish_time: i64,
    pub prev_publish_time: i64,
    pub price: i64,
    pub conf: u64,
    pub expo: i32,
    pub bump: u8,
}

/// Shape of the memo 1.6 Expiry account: ladder curve (mid, w) plus liab[65].
#[account(zero_copy)]
#[repr(C)]
pub struct Expiry {
    pub liab: [u64; 65],
    pub mid: [u32; 64],
    pub w: [u32; 64],
    pub cap: u64,
    pub s_ref: u64,
    pub base: u64,
    pub step: u64,
    pub n_open: u64,
}
