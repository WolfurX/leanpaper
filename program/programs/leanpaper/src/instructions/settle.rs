use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::{PriceFeedMessage, PriceUpdateV2, VerificationLevel};

use crate::{
    constants::*,
    error::{refusal, LeanError},
    math::{curve::i_star, fees, supply},
    state::*,
};

/// The checks both settle modes share on a Pyth print (SPEC 1.2, 5.2): Full verification, the pinned feed, the
/// exponent and a positive price. The owner of the account is checked by the Accounts struct that passes it in; the
/// time rules stay with the two callers.
fn read_print<'a>(pu: &'a PriceUpdateV2, market: &Market) -> Result<&'a PriceFeedMessage> {
    require!(pu.verification_level == VerificationLevel::Full, LeanError::NotFullyVerified);
    let m = &pu.price_message;
    require!(m.feed_id == market.core_feed_id, LeanError::WrongFeed);
    require!(m.exponent == market.expo, LeanError::WrongFeed);
    require!(m.price > 0, LeanError::PriceNotPositive);
    Ok(m)
}

#[cfg(feature = "test-money")]
#[derive(Accounts)]
pub struct RecordSettlePrint<'info> {
    #[account(seeds = [MARKET_SEED, MARKET_SYMBOL], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, has_one = market)]
    pub expiry: AccountLoader<'info, Expiry>,
    #[account(address = market.push_account)]
    pub price_update: Box<Account<'info, PriceUpdateV2>>,
}

/// SPEC 1.2, `PushEarliest`: keeps the lowest `publish_time` inside `[ts, ts + settle_window_s]`, recorded while the
/// clock is inside the window too. There is no lower clock bound: the rule is on `publish_time`.
#[cfg(feature = "test-money")]
pub fn handle_record_settle_print(ctx: Context<RecordSettlePrint>) -> Result<()> {
    let market = &ctx.accounts.market;
    require!(market.settle_mode == SettleMode::PushEarliest, LeanError::ModeNotAllowed);
    let now = Clock::get()?.unix_timestamp;
    let mut loaded = ctx.accounts.expiry.load_mut()?;
    let e = &mut *loaded;
    require!(e.status == STATUS_OPEN, LeanError::AlreadySettled);
    let window_end = e.ts + market.settle_window_s as i64;
    require!(now <= window_end, LeanError::RecordClosed);
    let m = read_print(&ctx.accounts.price_update, market)?;
    require!(e.ts <= m.publish_time && m.publish_time <= window_end, LeanError::PrintOutsideWindow);
    require!(e.record_publish_time == 0 || m.publish_time < e.record_publish_time, LeanError::PrintNotEarlier);
    e.record_price = m.price;
    e.record_conf = m.conf;
    e.record_publish_time = m.publish_time;
    Ok(())
}

#[derive(Accounts)]
pub struct SettleExpiry<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [POOL_SEED], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(seeds = [MARKET_SEED, MARKET_SYMBOL], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, has_one = market)]
    pub expiry: AccountLoader<'info, Expiry>,
    /// `HermesUnique` reads the print from it; `PushEarliest` settles from the recorded print and ignores it. It is
    /// required in both modes because an `Option` would differ only on the test-money build.
    pub price_update: Box<Account<'info, PriceUpdateV2>>,
}

/// SPEC 1.2 and 2.3: the print decides `i_star`; the fee lines, the sweep and the release of the reserve follow. A
/// print with a wide conf voids the expiry in the same instruction.
pub fn handle_settle_expiry(ctx: Context<SettleExpiry>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let market = &ctx.accounts.market;
    let mut loaded = ctx.accounts.expiry.load_mut()?;
    let e = &mut *loaded;
    require!(e.status == STATUS_OPEN, LeanError::AlreadySettled);
    let (price, conf, publish_time) = match market.settle_mode {
        SettleMode::HermesUnique => {
            require!(e.ts <= now && now <= e.ts + e.settle_grace_s as i64, LeanError::NotSettleable);
            let m = read_print(&ctx.accounts.price_update, market)?;
            require!(m.prev_publish_time < e.ts && e.ts <= m.publish_time, LeanError::PrintOutsideWindow);
            (m.price, m.conf, m.publish_time)
        }
        #[cfg(feature = "test-money")]
        SettleMode::PushEarliest => {
            require!(
                now >= e.ts + market.settle_window_s as i64 && e.record_publish_time != 0,
                LeanError::NotSettleable
            );
            require!(e.record_price > 0, LeanError::PriceNotPositive);
            (e.record_price, e.record_conf, e.record_publish_time)
        }
    };
    e.settle_price = price;
    e.settle_conf = conf;
    e.settle_publish_time = publish_time;

    let pool = &mut ctx.accounts.pool;
    if conf as u128 * 10_000 > price as u128 * market.settle_max_conf_bp as u128 {
        return void_accounting(e, pool);
    }

    let i = i_star(e.base, e.step, price as u64);
    let (w, ws) = (e.liab[i as usize], e.win_stake[i as usize]);
    let ls = e.premiums.checked_sub(ws).ok_or(LeanError::Overflow)?;
    let fee_win = fees::fee_win(e.f_win_ppm, w, ws).map_err(refusal)?;
    let carve = fees::carve(e.c_loss_ppm, ls).map_err(refusal)?;
    pool.e = pool
        .e
        .checked_add(e.premiums)
        .and_then(|x| x.checked_sub(w))
        .and_then(|x| x.checked_sub(carve))
        .ok_or(LeanError::Overflow)?;
    let owed = w.checked_sub(fee_win).ok_or(LeanError::Overflow)?;
    pool.unclaimed = pool.unclaimed.checked_add(owed).ok_or(LeanError::Overflow)?;
    release(e, pool)?;

    let fees_total = fee_win.checked_add(carve).ok_or(LeanError::Overflow)?;
    let mut staker_half = fees_total / 2;
    pool.dev_accrued = pool.dev_accrued.checked_add(fees_total - staker_half).ok_or(LeanError::Overflow)?;
    let l_star = ctx.accounts.config.params.l_star;
    let floor_e = l_star.max(pool.r);
    if pool.e > floor_e {
        staker_half = staker_half.checked_add(pool.e - floor_e).ok_or(LeanError::Overflow)?;
        pool.e = floor_e;
    }
    pool.e_ref = pool.e.min(l_star);
    (pool.acc_reward_per_token, pool.staker_carry) =
        fees::distribute(staker_half, pool.staker_carry, pool.staked_total, pool.acc_reward_per_token);
    pool.staker_pool = pool.staker_pool.checked_add(staker_half).ok_or(LeanError::Overflow)?;

    let p = &ctx.accounts.config.params;
    let b_e = e.total_basis.checked_sub(e.win_basis[i as usize]).ok_or(LeanError::Overflow)?;
    let minted_e = supply::minted(pool.h, b_e, p.r0, p.h_flat, p.s_p);
    e.rate_e = supply::rate_e(minted_e, b_e);
    pool.h = pool.h.checked_add(b_e as u128).ok_or(LeanError::Overflow)?;

    e.i_star = i;
    e.fee_win = fee_win;
    e.carve = carve;
    e.owed = owed;
    e.status = STATUS_SETTLED;
    Ok(())
}

#[derive(Accounts)]
pub struct VoidExpiry<'info> {
    #[account(mut, seeds = [POOL_SEED], bump = pool.bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(seeds = [MARKET_SEED, MARKET_SYMBOL], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, has_one = market)]
    pub expiry: AccountLoader<'info, Expiry>,
}

/// SPEC 1.2, the void rule per mode. `HermesUnique` opens at `ts + settle_grace_s` (the Expiry snapshot);
/// `PushEarliest` once the window closed with no record, and never while one exists.
pub fn handle_void_expiry(ctx: Context<VoidExpiry>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let market = &ctx.accounts.market;
    let mut loaded = ctx.accounts.expiry.load_mut()?;
    let e = &mut *loaded;
    require!(e.status == STATUS_OPEN, LeanError::AlreadySettled);
    let open = match market.settle_mode {
        SettleMode::HermesUnique => now > e.ts + e.settle_grace_s as i64,
        #[cfg(feature = "test-money")]
        SettleMode::PushEarliest => now > e.ts + market.settle_window_s as i64 && e.record_publish_time == 0,
    };
    require!(open, LeanError::VoidTooEarly);
    void_accounting(e, &mut ctx.accounts.pool)
}

/// SPEC 2.3, void: the stakes come back, no fee, no carve, `e` and `e_ref` stay.
fn void_accounting(e: &mut Expiry, pool: &mut Pool) -> Result<()> {
    e.owed = e.premiums;
    pool.unclaimed = pool.unclaimed.checked_add(e.premiums).ok_or(LeanError::Overflow)?;
    release(e, pool)?;
    e.status = STATUS_VOIDED;
    Ok(())
}

/// The reserve and the stakes held leave the open totals (SPEC 2.3).
fn release(e: &Expiry, pool: &mut Pool) -> Result<()> {
    pool.premiums_open = pool.premiums_open.checked_sub(e.premiums).ok_or(LeanError::Overflow)?;
    pool.r = pool.r.checked_sub(e.exposure).ok_or(LeanError::Overflow)?;
    pool.n_live_expiries = pool.n_live_expiries.checked_sub(1).ok_or(LeanError::Overflow)?;
    Ok(())
}
