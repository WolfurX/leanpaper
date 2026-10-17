use anchor_lang::prelude::*;

#[event]
pub struct Claimed {
    pub owner: Pubkey,
    pub position: Pubkey,
    pub expiry: Pubkey,
    pub seq: u64,
    pub outcome: u8,
    pub amount: u64,
    pub mint: u128,
    pub stake: u64,
    pub payout: u64,
}
