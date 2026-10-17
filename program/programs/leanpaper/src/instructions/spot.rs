use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::{error::GetPriceError, price_update::PriceUpdateV2};

use crate::{error::LeanError, state::*};

/// SPEC 1.3, `PushAccount` source: Full verification, the pinned feed, the age cap, the exponent, a positive price
/// and the conf cap. The account's owner and address are checked by the Accounts struct that passes it in.
pub fn read_spot(pu: &PriceUpdateV2, market: &Market, clock: &Clock) -> Result<u64> {
    let SpotSource::PushAccount { max_age_s, max_conf_bp } = market.spot_source else {
        return err!(LeanError::ModeNotAllowed);
    };
    let p = pu.get_price_no_older_than(clock, max_age_s as u64, &market.core_feed_id).map_err(|e| match e {
        GetPriceError::InsufficientVerificationLevel => error!(LeanError::NotFullyVerified),
        GetPriceError::MismatchedFeedId => error!(LeanError::WrongFeed),
        _ => error!(LeanError::SpotStale),
    })?;
    require!(p.exponent == market.expo, LeanError::WrongFeed);
    require!(p.price > 0, LeanError::PriceNotPositive);
    require!(p.conf as u128 * 10_000 <= p.price as u128 * max_conf_bp as u128, LeanError::SpotConfWide);
    Ok(p.price as u64)
}
