use anchor_lang::prelude::*;

#[constant]
pub const CONFIG_SEED: &[u8] = b"config";

#[constant]
pub const POOL_SEED: &[u8] = b"pool";

#[constant]
pub const VAULT_SEED: &[u8] = b"vault";

#[constant]
pub const MARKET_SEED: &[u8] = b"market";

#[constant]
pub const MARKET_SYMBOL: &[u8] = b"BTC";

#[constant]
pub const EXPIRY_SEED: &[u8] = b"expiry";

#[constant]
pub const USER_SEED: &[u8] = b"user";

#[constant]
pub const POSITION_SEED: &[u8] = b"pos";

#[constant]
pub const LEAN_SEED: &[u8] = b"lean";

#[constant]
pub const STAKE_SEED: &[u8] = b"stake";

#[cfg(feature = "test-money")]
#[constant]
pub const MUSDC_SEED: &[u8] = b"musdc";

/// The Pyth push oracle program that owns the shard-0 price feed accounts (SPEC 1.3).
pub const PYTH_PUSH_ORACLE: Pubkey = pubkey!("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");

/// The Pyth Lazer program that verifies signed messages by CPI (SPEC 1.3).
pub const LAZER_PROGRAM: Pubkey = pubkey!("pytd2yyk641x7ak7mkaasSJVXh6YYZnC7wTmtgAyxPt");

/// The Lazer storage account holding the trusted signers and the fee (SPEC 1.3).
pub const LAZER_STORAGE: Pubkey = pubkey!("3rdJbqfnagQ4yx9HXJViD4zc4xpiSqmFsKpPuSCQVyQL");

/// The ed25519 precompile that must sit at instruction index 0 of a Lazer transaction (SPEC 1.3).
pub const ED25519_PROGRAM: Pubkey = pubkey!("Ed25519SigVerify111111111111111111111111111");

/// The instructions sysvar, read for the ed25519 instruction and passed to the Lazer CPI (SPEC 1.3).
pub const INSTRUCTIONS_SYSVAR: Pubkey = pubkey!("Sysvar1nstructions1111111111111111111111111");

/// Anchor discriminator of the Lazer program's `verify_message`: sha256("global:verify_message")[..8] (SPEC 1.3).
pub const VERIFY_MESSAGE_DISC: [u8; 8] = [180, 193, 120, 55, 189, 135, 203, 83];

/// First four bytes (LE) of a Lazer payload (SPEC 1.3).
pub const LAZER_PAYLOAD_MAGIC: u32 = 2_479_346_549;

/// Lazer property id (SPEC 1.3): price.
pub const LAZER_PROP_PRICE: u8 = 0;
/// Lazer property id (SPEC 1.3): publisher count.
pub const LAZER_PROP_PUBLISHER_COUNT: u8 = 3;
/// Lazer property id (SPEC 1.3): exponent.
pub const LAZER_PROP_EXPONENT: u8 = 4;
/// Lazer property id (SPEC 1.3): confidence.
pub const LAZER_PROP_CONFIDENCE: u8 = 5;

/// The strike ladder step set in Pyth units (USD x 1e8), SPEC 1.1.
pub const LADDER_STEPS: [u64; 5] =
    [100 * 100_000_000, 250 * 100_000_000, 500 * 100_000_000, 1_000 * 100_000_000, 2_500 * 100_000_000];

/// 08:00 UTC as seconds into the day.
pub const EXPIRY_HOUR_S: i64 = 28_800;
pub const DAY_S: i64 = 86_400;
pub const MAX_TENOR_DAYS: i64 = 8;

/// `post_curve` keeps `s_ref` within 0.5% of the push spot (SPEC 3.4).
pub const S_REF_TOL_PPM: u64 = 5_000;
/// `create_expiry` keeps the ladder centre within 2% of the push spot (SPEC 5.2).
pub const BASE_TOL_PPM: u64 = 20_000;
