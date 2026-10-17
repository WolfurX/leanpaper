use anchor_lang::{
    prelude::*,
    solana_program::{
        instruction::{AccountMeta, Instruction},
        program::invoke,
    },
};
use pyth_solana_receiver_sdk::{error::GetPriceError, price_update::PriceUpdateV2};

use crate::{constants::*, error::LeanError, state::*};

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

/// What the payload of a Lazer message says about the one feed we read (SPEC 1.3).
#[derive(Debug, PartialEq, Eq)]
pub struct LazerPrice {
    pub timestamp_us: u64,
    pub feed_id: u32,
    pub price: i64,
    pub exponent: i16,
}

struct Reader<'a>(&'a [u8]);

impl Reader<'_> {
    fn array<const N: usize>(&mut self) -> Result<[u8; N]> {
        let (head, rest) = self.0.split_first_chunk::<N>().ok_or(LeanError::LazerPayloadInvalid)?;
        self.0 = rest;
        Ok(*head)
    }
}

/// SPEC 1.3 payload layout: magic u32, timestamp_us u64, channel u8, one feed (id u32, property count u8), then
/// price i64, publisher count u16, exponent i16 and confidence i64 in any order. Any other property, a second feed,
/// a missing price or exponent and a short payload are refused.
pub fn parse_lazer_payload(payload: &[u8]) -> Result<LazerPrice> {
    let mut r = Reader(payload);
    require!(u32::from_le_bytes(r.array()?) == LAZER_PAYLOAD_MAGIC, LeanError::LazerPayloadInvalid);
    let timestamp_us = u64::from_le_bytes(r.array()?);
    let [_channel] = r.array()?;
    let [n_feeds] = r.array()?;
    require!(n_feeds == 1, LeanError::LazerPayloadInvalid);
    let feed_id = u32::from_le_bytes(r.array()?);
    let [n_props] = r.array()?;
    let (mut price, mut exponent) = (None, None);
    for _ in 0..n_props {
        let [id] = r.array()?;
        match id {
            LAZER_PROP_PRICE => price = Some(i64::from_le_bytes(r.array()?)),
            LAZER_PROP_PUBLISHER_COUNT => {
                r.array::<2>()?;
            }
            LAZER_PROP_EXPONENT => exponent = Some(i16::from_le_bytes(r.array()?)),
            LAZER_PROP_CONFIDENCE => {
                r.array::<8>()?;
            }
            _ => return err!(LeanError::LazerPayloadInvalid),
        }
    }
    Ok(LazerPrice {
        timestamp_us,
        feed_id,
        price: price.ok_or(LeanError::LazerPayloadInvalid)?,
        exponent: exponent.ok_or(LeanError::LazerPayloadInvalid)?,
    })
}

/// The accounts of the Lazer `verify_message` CPI, SPEC 1.3. The Accounts structs pin the program, storage and
/// sysvar addresses; the Lazer program checks the treasury against its storage.
pub struct LazerCpi<'info> {
    pub payer: AccountInfo<'info>,
    pub program: AccountInfo<'info>,
    pub storage: AccountInfo<'info>,
    pub treasury: AccountInfo<'info>,
    pub system_program: AccountInfo<'info>,
    pub instructions_sysvar: AccountInfo<'info>,
}

/// An optional spot account the market's source needs.
pub fn present<'info>(a: &Option<UncheckedAccount<'info>>) -> Result<AccountInfo<'info>> {
    a.as_ref().map(|a| a.to_account_info()).ok_or_else(|| error!(LeanError::SpotAccountsMissing))
}

/// SPEC 1.3, `Lazer` source: the ed25519 instruction at index 0, the `verify_message` CPI on the very bytes parsed
/// here (the Lazer program compares them with this instruction's data), the pinned feed, the exponent, a positive
/// price and a timestamp inside `[clock - window_s, clock + 2 s]` compared in microseconds.
pub fn read_lazer(cpi: &LazerCpi, message: &[u8], window_s: u32, market: &Market, clock: &Clock) -> Result<u64> {
    let ed = solana_instructions_sysvar::load_instruction_at_checked(0, &cpi.instructions_sysvar)
        .map_err(|_| error!(LeanError::SignatureInstructionMissing))?;
    require_keys_eq!(ed.program_id, ED25519_PROGRAM, LeanError::SignatureInstructionMissing);

    let mut data = Vec::with_capacity(message.len() + 15);
    data.extend_from_slice(&VERIFY_MESSAGE_DISC);
    data.extend_from_slice(&(message.len() as u32).to_le_bytes());
    data.extend_from_slice(message);
    data.extend_from_slice(&0u16.to_le_bytes());
    data.push(0);
    let ix = Instruction {
        program_id: cpi.program.key(),
        accounts: vec![
            AccountMeta::new(cpi.payer.key(), true),
            AccountMeta::new_readonly(cpi.storage.key(), false),
            AccountMeta::new(cpi.treasury.key(), false),
            AccountMeta::new_readonly(cpi.system_program.key(), false),
            AccountMeta::new_readonly(cpi.instructions_sysvar.key(), false),
        ],
        data,
    };
    invoke(
        &ix,
        &[
            cpi.payer.clone(),
            cpi.storage.clone(),
            cpi.treasury.clone(),
            cpi.system_program.clone(),
            cpi.instructions_sysvar.clone(),
            cpi.program.clone(),
        ],
    )?;

    let len = message.get(100..102).and_then(|b| <[u8; 2]>::try_from(b).ok()).ok_or(LeanError::LazerPayloadInvalid)?;
    let payload = message.get(102..102 + u16::from_le_bytes(len) as usize).ok_or(LeanError::LazerPayloadInvalid)?;
    let p = parse_lazer_payload(payload)?;
    require!(p.feed_id == market.lazer_feed_id && p.exponent as i32 == market.expo, LeanError::WrongFeed);
    require!(p.price > 0, LeanError::PriceNotPositive);
    let now_us = clock.unix_timestamp as i128 * 1_000_000;
    let t = p.timestamp_us as i128;
    require!(now_us - window_s as i128 * 1_000_000 <= t && t <= now_us + 2_000_000, LeanError::SpotStale);
    Ok(p.price as u64)
}

#[cfg(test)]
mod tests {
    use byteorder::LE;
    use pyth_lazer_protocol::{
        payload::{PayloadData, PayloadFeedData, PayloadPropertyValue},
        time::TimestampUs,
        ChannelId, Price, PriceFeedId, PriceFeedProperty,
    };

    use super::*;

    const TS_US: u64 = 1_792_215_713_000_000;

    fn encode(feeds: Vec<PayloadFeedData>) -> Vec<u8> {
        let data =
            PayloadData { timestamp_us: TimestampUs::from_micros(TS_US), channel_id: ChannelId::FIXED_RATE_200, feeds };
        let mut buf = Vec::new();
        data.serialize::<LE>(&mut buf).unwrap();
        buf
    }

    fn feed(id: u32, properties: Vec<PayloadPropertyValue>) -> PayloadFeedData {
        PayloadFeedData { feed_id: PriceFeedId(id), properties }
    }

    fn price(m: i64) -> Option<Price> {
        Some(Price::from_mantissa(m).unwrap())
    }

    #[test]
    fn lazer_payload_parser_decodes_the_protocol_crate_encoding_with_the_spec_property_ids() {
        use PayloadPropertyValue::*;
        let ids = [
            PriceFeedProperty::Price as u8,
            PriceFeedProperty::PublisherCount as u8,
            PriceFeedProperty::Exponent as u8,
            PriceFeedProperty::Confidence as u8,
        ];
        assert_eq!(ids, [0, 3, 4, 5]);

        let want = LazerPrice { timestamp_us: TS_US, feed_id: 1, price: 7_800_000_000_000, exponent: -8 };
        let good =
            || vec![Price(price(7_800_000_000_000)), PublisherCount(3), Exponent(-8), Confidence(price(1_000_000))];
        let buf = encode(vec![feed(1, good())]);
        assert_eq!(parse_lazer_payload(&buf).unwrap(), want);

        let shuffled =
            vec![Exponent(-8), Confidence(price(1_000_000)), Price(price(7_800_000_000_000)), PublisherCount(3)];
        assert_eq!(parse_lazer_payload(&encode(vec![feed(1, shuffled)])).unwrap(), want);

        let invalid = |b: &[u8]| assert_eq!(parse_lazer_payload(b), Err(LeanError::LazerPayloadInvalid.into()));
        invalid(&buf[..buf.len() - 1]);
        invalid(&encode(vec![feed(1, good()), feed(2, good())]));
        let mut with_update = good();
        with_update.push(FeedUpdateTimestamp(Some(TimestampUs::from_micros(TS_US))));
        invalid(&encode(vec![feed(1, with_update)]));
        let no_exponent = vec![Price(price(7_800_000_000_000)), PublisherCount(3), Confidence(price(1_000_000))];
        invalid(&encode(vec![feed(1, no_exponent)]));
    }
}
