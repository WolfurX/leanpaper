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

#[cfg(feature = "test-money")]
#[constant]
pub const MUSDC_SEED: &[u8] = b"musdc";

/// The Pyth push oracle program that owns the shard-0 price feed accounts (SPEC 1.3).
pub const PYTH_PUSH_ORACLE: Pubkey = pubkey!("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");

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
