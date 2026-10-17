use anchor_lang::prelude::*;

#[constant]
pub const CORE_SEED: &[u8] = b"core";

#[constant]
pub const EXPIRY_SEED: &[u8] = b"expiry";

/// Pyth Core BTC/USD feed id (hex, no 0x).
pub const BTC_USD_FEED_HEX: &str =
    "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
