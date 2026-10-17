use anchor_lang::prelude::*;

#[error_code]
pub enum SpikeError {
    #[msg("price update is not fully verified")]
    NotFullyVerified,
    #[msg("price update feed id is not BTC/USD")]
    WrongFeed,
    #[msg("p_mid outside the listing band")]
    OutsideListingBand,
    #[msg("sanity envelope does not bracket p_mid")]
    SanityFail,
    #[msg("arithmetic overflow")]
    Overflow,
    #[msg("liability cap breached")]
    CapBreached,
    #[msg("invariant check failed")]
    Invariant,
    #[msg("bad argument")]
    BadArg,
}
