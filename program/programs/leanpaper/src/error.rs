use anchor_lang::prelude::*;

#[error_code]
pub enum LeanError {
    #[msg("Opening is paused.")]
    Paused,
    #[msg("This date is paused while the chance is updated.")]
    OddsPaused,
    #[msg("This date is closed for new positions.")]
    EntryClosed,
    #[msg("The options feed is too old to price this.")]
    CurveStale,
    #[msg("The price is too old.")]
    SpotStale,
    #[msg("The price is too uncertain right now.")]
    SpotConfWide,
    #[msg("The price is not positive.")]
    PriceNotPositive,
    #[msg("The price account is not the pinned BTC feed.")]
    WrongFeed,
    #[msg("The price update is not fully verified.")]
    NotFullyVerified,
    #[msg("This strike is outside the ladder at the current price.")]
    OutsideLadder,
    #[msg("The chance for this strike is outside the listed band.")]
    OutsideBand,
    #[msg("The posted chance is outside what the price allows.")]
    EnvelopeFail,
    #[msg("The payout fell below your minimum.")]
    PayoutBelowMin,
    #[msg("The stake is below the minimum.")]
    StakeTooSmall,
    #[msg("This position is larger than one ticket may be.")]
    TicketCap,
    #[msg("This strike is full.")]
    BucketFull,
    #[msg("This date has reached its limit.")]
    ExpiryCapReached,
    #[msg("The house has reached its limit across all dates.")]
    PoolCap,
    #[msg("The curve moved faster than the rate limit allows.")]
    RateLimit,
    #[msg("The curve breaks a bound.")]
    CurveInvalid,
    #[msg("The curve spot is too far from the price.")]
    SRefOffSpot,
    #[msg("The expiry is not 08:00 UTC within eight days.")]
    BadSchedule,
    #[msg("The strike step is not in the allowed set.")]
    BadStep,
    #[msg("The ladder is not centred on the price.")]
    BaseOffSpot,
    #[msg("This expiry cannot be settled now.")]
    NotSettleable,
    #[msg("The price print is outside the settle window.")]
    PrintOutsideWindow,
    #[msg("A print recorded earlier already stands.")]
    PrintNotEarlier,
    #[msg("The record window is closed.")]
    RecordClosed,
    #[msg("This expiry is already settled.")]
    AlreadySettled,
    #[msg("This expiry is not settled yet.")]
    NotFinal,
    #[msg("The claim accounts do not match the outcome.")]
    WrongClaimAccounts,
    #[msg("This expiry cannot be voided yet.")]
    VoidTooEarly,
    #[msg("This expiry still has positions.")]
    ExpiryNotEmpty,
    #[msg("The list of open expiries is incomplete or repeats one.")]
    ExpiryListIncomplete,
    #[msg("The faucet is cooling down.")]
    FaucetCooldown,
    #[msg("This mode is not allowed here.")]
    ModeNotAllowed,
    #[msg("This value can no longer be changed that way.")]
    Immutable,
    #[msg("The dev wallet and treasury are not set yet.")]
    KeysUnset,
    #[msg("A value is outside its allowed bounds.")]
    OutOfBounds,
    #[msg("Arithmetic overflow.")]
    Overflow,
    #[msg("An internal check failed.")]
    Invariant,
    #[msg("The signed price is missing its ed25519 instruction at index 0.")]
    SignatureInstructionMissing,
    #[msg("The signed price could not be decoded.")]
    LazerPayloadInvalid,
    #[msg("The spot accounts of this market were not passed.")]
    SpotAccountsMissing,
    #[msg("Unstake and claim your rewards first.")]
    StakeNotEmpty,
}

/// The M1 math is Anchor-free; its refusals take the same-named error here. The three curve-shape refusals are all
/// `CurveInvalid`.
pub fn refusal(r: crate::math::Refusal) -> anchor_lang::error::Error {
    use crate::math::Refusal;
    match r {
        Refusal::Overflow => error!(LeanError::Overflow),
        Refusal::OutsideLadder => error!(LeanError::OutsideLadder),
        Refusal::OutsideBand => error!(LeanError::OutsideBand),
        Refusal::EnvelopeFail => error!(LeanError::EnvelopeFail),
        Refusal::TicketCap => error!(LeanError::TicketCap),
        Refusal::BucketFull => error!(LeanError::BucketFull),
        Refusal::ExpiryCapReached => error!(LeanError::ExpiryCapReached),
        Refusal::PoolCap => error!(LeanError::PoolCap),
        Refusal::RateLimit => error!(LeanError::RateLimit),
        Refusal::MidNotMonotone | Refusal::RowOverOne | Refusal::WOverMax => error!(LeanError::CurveInvalid),
    }
}
