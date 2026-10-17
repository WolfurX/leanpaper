//! The adversarial tests of SPEC 5.4 that need no settlement, token or faucet. Expected values come from
//! vectors/*.json or from the SPEC 9 bounds typed here, never from the program.
mod fixtures;
mod world;

use anchor_lang::prelude::Pubkey;
use fixtures::{Curve, Ticket};
use leanpaper::{Params, SettleMode, SpotSource};
use pyth_solana_receiver_sdk::price_update::{PriceUpdateV2, VerificationLevel};
use solana_keypair::Keypair;
use solana_signer::Signer;
use world::{default_params, expect_err, expiry_pda, scenario_params, World, TS_23OCT26 as TS, USDC};

const BASE_E8: u64 = 65_000 * 100_000_000;
const STEP_E8: u64 = 500 * 100_000_000;
const SPOT_E8: u64 = 81_000 * 100_000_000;
const DAY: i64 = 86_400;

fn data() -> (Vec<Curve>, Vec<Ticket>) {
    (fixtures::curves(), fixtures::tickets())
}

fn ok(tickets: &[Ticket]) -> impl Iterator<Item = &Ticket> {
    tickets.iter().filter(|t| t.result == "ok")
}

/// The spot at `price` with 10 bp of conf, published now.
fn push_good(w: &mut World, price: u64) {
    let now = w.now();
    w.push_spot(price as i64, price * 10 / 10_000, -8, now);
}

/// A default world at its default clock (526,687 s before `TS`) with the push spot at 81,000.
fn world_at_spot() -> World {
    let mut w = World::new();
    push_good(&mut w, SPOT_E8);
    w
}

/// A world whose expiry at `TS` is created and holds the curve `mid`, `w` posted at `s_ref`, on the 81,000 ladder.
fn flat_curve(mid: u32, w_ppm: u32) -> ([u32; 64], [u32; 64]) {
    ([mid; 64], [w_ppm; 64])
}

/// An unposted scenario of `curve` with every cap wide open but for the ones `p` sets.
fn cap_world(curve: &Curve, seed: u64, p: Params) -> World {
    let mut w = World::scenario_unposted(curve, TS, seed, p);
    w.post_curve(TS, curve.mid, curve.w, curve.s_ref).unwrap();
    w
}

fn x_of(t: &Ticket) -> u64 {
    t.y - t.stake
}

#[test]
fn initialize_twice_or_by_a_non_upgrade_authority_is_refused() {
    let mut w = World::new();
    assert!(w.initialize(default_params(), 0).is_err());

    let mut stranger = World::fresh_with_authority(Pubkey::new_unique());
    expect_err(stranger.initialize(default_params(), 0), "ConstraintRaw");
}

#[test]
fn initialize_sets_e_ref_to_min_e_l_star_and_leaves_treasury_and_dev_wallet_unset() {
    let w = World::new();
    assert_eq!((w.pool().e, w.pool().e_ref), (100_000 * USDC, 100_000 * USDC));
    let w = World::with(200_000 * USDC, default_params());
    assert_eq!((w.pool().e, w.pool().e_ref), (200_000 * USDC, 105_000 * USDC));
    assert_eq!(w.vault_amount(), 200_000 * USDC);
    let config = w.config();
    assert_eq!((config.treasury, config.dev_wallet), (Pubkey::default(), Pubkey::default()));
    assert_eq!((config.admin, config.guardian, config.vol_authority), (w.admin.pubkey(), w.vol.pubkey(), w.vol.pubkey()));
}

#[test]
fn set_params_out_of_bounds_or_lowering_l_star_is_refused_and_both_edges_admit() {
    type Set = fn(&mut Params, u64);
    // SPEC 9, compiled bounds, typed here. l_star must stay last: it can only be raised.
    let rows: [(&str, Set, u64, u64); 20] = [
        ("alpha_ppm", |p, v| p.alpha_ppm = v as u32, 5_000, 100_000),
        ("beta_ppm", |p, v| p.beta_ppm = v as u32, 10_000, 250_000),
        ("gamma_ppm", |p, v| p.gamma_ppm = v as u32, 1_000, 50_000),
        ("kappa_ppm", |p, v| p.kappa_ppm = v as u32, 2_000, 50_000),
        ("p_min_ppm", |p, v| p.p_min_ppm = v as u32, 20_000, 500_000),
        ("p_max_ppm", |p, v| p.p_max_ppm = v as u32, 500_000, 980_000),
        ("w_max_ppm", |p, v| p.w_max_ppm = v as u32, 10_000, 300_000),
        ("f_win_ppm", |p, v| p.f_win_ppm = v as u32, 0, 100_000),
        ("c_loss_ppm", |p, v| p.c_loss_ppm = v as u32, 0, 100_000),
        ("cutoff_s", |p, v| p.cutoff_s = v as u32, 600, 43_200),
        ("curve_max_age_s", |p, v| p.curve_max_age_s = v as u32, 30, 600),
        ("rate_limit_ppm", |p, v| p.rate_limit_ppm = v as u32, 5_000, 100_000),
        ("settle_grace_s", |p, v| p.settle_grace_s = v as u32, 86_400, 1_209_600),
        ("faucet_cooldown_s", |p, v| p.faucet_cooldown_s = v as u32, 3_600, 604_800),
        ("min_stake", |p, v| p.min_stake = v, 100_000, 100_000_000),
        ("r0", |p, v| p.r0 = v, 10, 100_000),
        ("h_flat", |p, v| p.h_flat = v, 0, 1_000_000 * USDC),
        ("s_p", |p, v| p.s_p = v, 1_000 * USDC, 10_000_000 * USDC),
        ("faucet_amount", |p, v| p.faucet_amount = v, USDC, 10_000 * USDC),
        ("l_star", |p, v| p.l_star = v, 10_000 * USDC, 100_000_000 * USDC),
    ];
    let base = Params { l_star: 10_000 * USDC, ..default_params() };
    let mut w = World::with(100_000 * USDC, base);
    for (name, set, lo, hi) in rows {
        let with = |v: u64| {
            let mut p = base;
            set(&mut p, v);
            p
        };
        let (cfg_lo, cfg_hi) = (with(lo), with(hi));
        if lo > 0 {
            expect_err(w.set_params(with(lo - 1)), "OutOfBounds");
        }
        w.set_params(cfg_lo).unwrap_or_else(|e| panic!("{name} at {lo}: {:?}", e.err));
        assert_eq!(config_bytes(&w), bytes(&cfg_lo), "{name} at {lo}");
        expect_err(w.set_params(with(hi + 1)), "OutOfBounds");
        w.set_params(cfg_hi).unwrap_or_else(|e| panic!("{name} at {hi}: {:?}", e.err));
        assert_eq!(config_bytes(&w), bytes(&cfg_hi), "{name} at {hi}");
    }
    let raised = w.config().params;
    assert_eq!(raised.l_star, 100_000_000 * USDC);
    expect_err(w.set_params(Params { l_star: raised.l_star - 1, ..base }), "Immutable");
    let stranger = Keypair::new();
    w.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();
    expect_err(w.set_params_by(&stranger, base), "ConstraintHasOne");
}

fn bytes(p: &Params) -> Vec<u8> {
    let mut out = Vec::new();
    anchor_lang::AnchorSerialize::serialize(p, &mut out).unwrap();
    out
}

fn config_bytes(w: &World) -> Vec<u8> {
    bytes(&w.config().params)
}

#[test]
fn set_keys_requires_token_accounts_of_the_usdc_mint() {
    let mut w = World::new();
    let system_account = Pubkey::new_unique();
    w.svm.airdrop(&system_account, 1_000_000).unwrap();
    expect_err(w.set_keys(None, None, None, Some(system_account)), "AccountOwnedByWrongProgram");

    let foreign = Pubkey::new_unique();
    w.write_token_account(foreign, Pubkey::new_unique(), Pubkey::new_unique(), 0);
    expect_err(w.set_keys(None, None, Some(foreign), None), "ConstraintTokenMint");

    let treasury = w.fund_usdc(&Pubkey::new_unique(), 0);
    let dev = w.fund_usdc(&Pubkey::new_unique(), 0);
    w.set_keys(None, None, Some(dev), Some(treasury)).unwrap();
    assert_eq!((w.config().treasury, w.config().dev_wallet), (treasury, dev));
}

#[test]
fn propose_and_accept_admin_is_two_step() {
    let mut w = World::new();
    let (next, stranger) = (Keypair::new(), Keypair::new());
    for k in [&next, &stranger] {
        w.svm.airdrop(&k.pubkey(), 1_000_000_000).unwrap();
    }
    expect_err(w.accept_admin(&next), "ConstraintHasOne");
    w.propose_admin(next.pubkey()).unwrap();
    expect_err(w.accept_admin(&stranger), "ConstraintHasOne");
    w.accept_admin(&next).unwrap();
    assert_eq!((w.config().admin, w.config().pending_admin), (next.pubkey(), Pubkey::default()));
    expect_err(w.set_params(default_params()), "ConstraintHasOne");
    w.set_params_by(&next, default_params()).unwrap();
}

#[test]
fn create_market_derives_the_pinned_devnet_push_account_and_refuses_bad_confs() {
    let w = World::new();
    assert_eq!(w.market().push_account, anchor_lang::prelude::pubkey!("4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo"));

    let push = |max_age_s, max_conf_bp| SpotSource::PushAccount { max_age_s, max_conf_bp };
    let try_market = |spot: SpotSource, expo: i32, conf: u32, window: u32| {
        World::without_market(100_000 * USDC, default_params()).create_market(spot, SettleMode::HermesUnique, expo, conf, window)
    };
    for expo in [-7, -9] {
        expect_err(try_market(push(400, 50), expo, 100, 900), "OutOfBounds");
    }
    for (bad, good) in [(9, 10), (501, 500)] {
        expect_err(try_market(push(400, 50), -8, bad, 900), "OutOfBounds");
        try_market(push(400, 50), -8, good, 900).unwrap();
        expect_err(try_market(push(400, bad), -8, 100, 900), "OutOfBounds");
        try_market(push(400, good), -8, 100, 900).unwrap();
    }
    for (bad, good) in [(299, 300), (3_601, 3_600)] {
        expect_err(try_market(push(400, 50), -8, 100, bad), "OutOfBounds");
        try_market(push(400, 50), -8, 100, good).unwrap();
    }
    for (bad, good) in [(4, 5), (901, 900)] {
        expect_err(try_market(push(bad, 50), -8, 100, 900), "OutOfBounds");
        try_market(push(good, 50), -8, 100, 900).unwrap();
    }
    for (bad, good) in [(1, 2), (31, 30)] {
        expect_err(try_market(SpotSource::Lazer { window_s: bad }, -8, 100, 900), "OutOfBounds");
        try_market(SpotSource::Lazer { window_s: good }, -8, 100, 900).unwrap();
    }

    let mut w = World::new();
    assert!(w.create_market(push(400, 50), SettleMode::HermesUnique, -8, 100, 900).is_err());
}

#[test]
fn create_expiry_refuses_off_schedule_bad_step_and_base_off_spot() {
    let mut w = world_at_spot();
    expect_err(w.create_expiry(TS + 1, BASE_E8, STEP_E8), "BadSchedule");
    expect_err(w.create_expiry(TS - 7 * DAY, BASE_E8, STEP_E8), "BadSchedule");
    expect_err(w.create_expiry(TS, BASE_E8, 300 * 100_000_000), "BadStep");
    expect_err(w.create_expiry(TS, BASE_E8, 0), "BadStep");

    let edge = SPOT_E8 + SPOT_E8 * 20_000 / 1_000_000;
    expect_err(w.create_expiry(TS, edge + 1 - 32 * STEP_E8, STEP_E8), "BaseOffSpot");
    let below = SPOT_E8 - SPOT_E8 * 20_000 / 1_000_000;
    expect_err(w.create_expiry(TS, below - 1 - 32 * STEP_E8, STEP_E8), "BaseOffSpot");
    w.create_expiry(TS, edge - 32 * STEP_E8, STEP_E8).unwrap();
    assert_eq!((w.pool().n_live_expiries, w.pool().n_open_expiries), (1, 1));
    w.create_expiry(TS + DAY, below - 32 * STEP_E8, STEP_E8).unwrap();
    assert_eq!((w.pool().n_live_expiries, w.pool().n_open_expiries), (2, 2));

    // Eight days out to the second admits; one second more does not.
    let mut at_edge = World::new();
    at_edge.set_clock(TS - 8 * DAY);
    push_good(&mut at_edge, SPOT_E8);
    at_edge.create_expiry(TS, BASE_E8, STEP_E8).unwrap();
    let mut past_edge = World::new();
    past_edge.set_clock(TS - 8 * DAY - 1);
    push_good(&mut past_edge, SPOT_E8);
    expect_err(past_edge.create_expiry(TS, BASE_E8, STEP_E8), "BadSchedule");
}

#[test]
fn push_account_fixture_refusals_at_open_post_curve_and_create_expiry() {
    let (curves, tickets) = data();
    // A curve whose tenor leaves room for a second date inside 8 days.
    let t = ok(&tickets).find(|t| (DAY..=7 * DAY).contains(&curves[t.curve].tau_s)).unwrap();
    let c = &curves[t.curve];
    let ts_b = TS + DAY;
    let mut w = World::scenario(c, TS);
    let owner = w.owner.insecure_clone();
    let (now, s, conf) = (w.now(), c.s as i64, c.s * 10 / 10_000);
    let other = Pubkey::new_unique();

    let mut cases: Vec<(&str, (PriceUpdateV2, Pubkey, Option<Pubkey>))> = Vec::new();
    let pu = || World::pyth(s, conf, -8, now);
    let mut flipped = pu();
    flipped.price_message.feed_id[0] ^= 1;
    cases.push(("WrongFeed", (flipped, world::RECEIVER, None)));
    let mut partial = pu();
    partial.verification_level = VerificationLevel::Partial { num_signatures: 5 };
    cases.push(("NotFullyVerified", (partial, world::RECEIVER, None)));
    cases.push(("PriceNotPositive", (World::pyth(0, conf, -8, now), world::RECEIVER, None)));
    cases.push(("PriceNotPositive", (World::pyth(-1, conf, -8, now), world::RECEIVER, None)));
    cases.push(("WrongFeed", (World::pyth(s, conf, -7, now), world::RECEIVER, None)));
    cases.push(("AccountOwnedByWrongProgram", (pu(), Pubkey::new_unique(), None)));
    cases.push(("ConstraintAddress", (pu(), world::RECEIVER, Some(other))));

    for (err, (account, owner_program, key)) in cases {
        w.price_key = key.unwrap_or(world::push_pda());
        w.install_pyth(w.price_key, account, owner_program);
        expect_err(w.open(&owner, TS, t.side, t.j, t.stake, 0), err);
        expect_err(w.post_curve(TS, c.mid, c.w, c.s_ref), err);
        expect_err(w.create_expiry(ts_b, c.base_u, c.step_u), err);
    }
    w.price_key = world::push_pda();
    w.push_spot(s, conf, -8, now);
    w.open(&owner, TS, t.side, t.j, t.stake, 0).unwrap();
    w.create_expiry(ts_b, c.base_u, c.step_u).unwrap();
}

#[test]
fn post_curve_bounds_vector_refuses_the_three_bad_rows_and_admits_the_unchanged_curve() {
    let curves = fixtures::curves();
    let c = &curves[0];
    let rows = fixtures::post_curve_bounds();
    assert_eq!(rows.len(), 4);
    for (name, expected, mid, wv) in rows {
        let mut w = World::scenario_unposted(c, TS, 10_000_000 * USDC, scenario_params(c));
        let res = w.post_curve(TS, mid, wv, c.s_ref);
        if expected == "ok" {
            res.unwrap_or_else(|e| panic!("{name}: {:?}", e.err));
        } else {
            // The vector names the math refusal; the program reports all three as CurveInvalid.
            assert!(["MidNotMonotone", "RowOverOne", "WOverMax"].contains(&expected.as_str()), "{name}");
            expect_err(res, "CurveInvalid");
        }
    }
    assert_eq!(fixtures::w_max_ppm(), default_params().w_max_ppm);
}

#[test]
fn post_curve_rate_limit_matches_the_stale_curve_vector() {
    let (mid_old, mid_new, wv, cases) = fixtures::stale();
    assert_eq!(cases.len(), 4);
    let spot_new = SPOT_E8 * 103 / 100;
    for (elapsed, admitted) in cases {
        let mut w = world_at_spot();
        let t0 = w.now();
        w.create_expiry(TS, BASE_E8, STEP_E8).unwrap();
        w.post_curve(TS, mid_old, wv, SPOT_E8).unwrap();
        w.set_clock(t0 + elapsed);
        let now = w.now();
        w.push_spot(spot_new as i64, spot_new * 10 / 10_000, -8, now);
        let res = w.post_curve(TS, mid_new, wv, spot_new);
        if admitted {
            res.unwrap_or_else(|e| panic!("elapsed {elapsed}: {:?}", e.err));
        } else {
            expect_err(res, "RateLimit");
        }
    }
    // The first post on a fresh expiry is unbounded.
    let mut w = world_at_spot();
    w.create_expiry(TS, BASE_E8, STEP_E8).unwrap();
    w.post_curve(TS, mid_new, wv, SPOT_E8).unwrap();
}

#[test]
fn post_curve_refuses_s_ref_off_by_0_6_percent_and_admits_0_5() {
    let (curves, tickets) = data();
    let c = &curves[ok(&tickets).next().unwrap().curve];
    let mut w = World::scenario(c, TS);
    let s = c.s;
    let tol = s * 5_000 / 1_000_000;
    w.post_curve(TS, c.mid, c.w, s + tol).unwrap();
    w.post_curve(TS, c.mid, c.w, s - tol).unwrap();
    expect_err(w.post_curve(TS, c.mid, c.w, s + tol + 1), "SRefOffSpot");
    expect_err(w.post_curve(TS, c.mid, c.w, s - tol - 1), "SRefOffSpot");
    expect_err(w.post_curve(TS, c.mid, c.w, s + s * 6 / 1_000), "SRefOffSpot");
}

#[test]
fn post_curve_admits_the_clamp_rows_at_mid_plus_w_equal_one_and_refuses_one_over() {
    let (base_usd, step_usd, mid, wv) = fixtures::clamp_18oct26();
    assert_eq!((base_usd * 100_000_000, step_usd * 100_000_000), (BASE_E8, STEP_E8));
    let row_at_one = (0..64).find(|&i| mid[i] + wv[i] == 1_000_000).expect("the clamp binds a row");
    let fresh = || {
        let mut w = world_at_spot();
        w.create_expiry(TS, BASE_E8, STEP_E8).unwrap();
        w
    };
    fresh().post_curve(TS, mid, wv, SPOT_E8).unwrap();

    let mut over = wv;
    over[row_at_one] += 1;
    expect_err(fresh().post_curve(TS, mid, over, SPOT_E8), "CurveInvalid");
    let mut too_wide = wv;
    too_wide[40] = default_params().w_max_ppm + 1;
    expect_err(fresh().post_curve(TS, mid, too_wide, SPOT_E8), "CurveInvalid");
}

#[test]
fn post_curve_after_ts_or_by_a_stranger_is_refused() {
    let (curves, tickets) = data();
    let c = &curves[ok(&tickets).next().unwrap().curve];
    let mut w = World::scenario(c, TS);
    let admin = w.admin.insecure_clone();
    expect_err(w.post_curve_by(&admin, TS, c.mid, c.w, c.s_ref), "ConstraintHasOne");
    w.set_clock(TS);
    push_good(&mut w, c.s);
    expect_err(w.post_curve(TS, c.mid, c.w, c.s_ref), "EntryClosed");
}

/// A world whose expiry holds the flat curve (`mid`, `w_ppm`) as its first post, on the ladder of `c`.
fn flat_world(c: &Curve, mid: u32, w_ppm: u32) -> World {
    let (mids, ws) = flat_curve(mid, w_ppm);
    let mut w = World::scenario_unposted(c, TS, 10_000_000 * USDC, scenario_params(c));
    w.post_curve(TS, mids, ws, c.s_ref).unwrap();
    w
}

#[test]
fn band_edges_admit_80000_and_920000_and_refuse_one_ppm_outside() {
    let (curves, tickets) = data();
    let (p_min, p_max) = fixtures::params();
    let (c_lo, j_lo) = ok(&tickets).find(|t| t.lo <= p_min && p_min <= t.hi).map(|t| (&curves[t.curve], t.j)).unwrap();
    let (c_hi, j_hi) = ok(&tickets).find(|t| t.lo <= p_max && p_max <= t.hi).map(|t| (&curves[t.curve], t.j)).unwrap();
    for (c, j, edge, outside) in [(c_lo, j_lo, p_min, p_min - 1), (c_hi, j_hi, p_max, p_max + 1)] {
        let mut w = flat_world(c, edge, 0);
        let owner = w.owner.insecure_clone();
        w.open(&owner, TS, 0, j, 10 * USDC, 0).unwrap();
        assert_eq!(w.position(&owner.pubkey(), 0).p_side_ppm, edge);
        w.check_invariants(&[TS]);

        let mut w = flat_world(c, outside, 0);
        let owner = w.owner.insecure_clone();
        expect_err(w.open(&owner, TS, 0, j, 10 * USDC, 0), "OutsideBand");
    }
}

#[test]
fn q_at_q_max_ppm_is_admitted_and_one_over_is_outside_band_without_overflow() {
    let (curves, tickets) = data();
    let (q_max, _) = fixtures::constants();
    let (p_min, _) = fixtures::params();
    let (c, j) = ok(&tickets).find(|t| t.lo <= 900_000 && t.hi == 1_000_000).map(|t| (&curves[t.curve], t.j)).unwrap();
    let mut w = flat_world(c, 900_000, q_max - 900_000);
    let owner = w.owner.insecure_clone();
    w.open(&owner, TS, 0, j, 10 * USDC, 0).unwrap();
    assert_eq!(w.position(&owner.pubkey(), 0).q_ppm, q_max);
    let mut w = flat_world(c, 900_000, q_max - 900_000 + 1);
    let owner = w.owner.insecure_clone();
    expect_err(w.open(&owner, TS, 0, j, 10 * USDC, 0), "OutsideBand");

    // Below with w over mid would price at 1,070,000.
    let (c, j) = ok(&tickets).find(|t| t.lo <= p_min && p_min <= t.hi).map(|t| (&curves[t.curve], t.j)).unwrap();
    let mut w = flat_world(c, p_min, 150_000);
    let owner = w.owner.insecure_clone();
    expect_err(w.open(&owner, TS, 1, j, 10 * USDC, 0), "OutsideBand");
}

#[test]
fn spot_moving_after_the_post_puts_x_outside_the_ladder_without_overflow() {
    let (curves, tickets) = data();
    let c = &curves[ok(&tickets).next().unwrap().curve];
    let mut w = World::scenario(c, TS);
    let owner = w.owner.insecure_clone();
    push_good(&mut w, c.s * 101 / 100);
    expect_err(w.open(&owner, TS, 1, 0, 10 * USDC, 0), "OutsideLadder");
    push_good(&mut w, c.s * 99 / 100);
    expect_err(w.open(&owner, TS, 0, 63, 10 * USDC, 0), "OutsideLadder");
}

#[test]
fn lerp_on_a_falling_mid_segment_at_half_step_truncates_toward_zero() {
    let (a0, a1, f, out) = fixtures::lerp_vector_0();
    assert_eq!(f, 32_768);
    // K_32 = 81,500 sits at the money; s_ref 81,750 puts x half a step above it, at t = 32 << 16 | 32_768.
    let c = Curve {
        s: 81_500 * 100_000_000,
        s_ref: 81_750 * 100_000_000,
        base_u: 65_500 * 100_000_000,
        step_u: STEP_E8,
        tau_s: 527_040,
        f_win_ppm: 20_000,
        c_loss_ppm: 20_000,
        mid: std::array::from_fn(|i| if i <= 32 { a0 } else { a1 }),
        w: [0; 64],
        max_age_s: 400,
    };
    let mut w = World::scenario_unposted(&c, TS, 10_000_000 * USDC, scenario_params(&c));
    w.post_curve(TS, c.mid, c.w, c.s_ref).unwrap();
    let owner = w.owner.insecure_clone();
    w.open(&owner, TS, 0, 32, 10 * USDC, 0).unwrap();
    assert_eq!(w.position(&owner.pubkey(), 0).p_side_ppm, out);
}

#[test]
fn envelope_refuses_the_stolen_key_line_and_the_atm_row_one_ppm_outside_its_bounds() {
    let (s_u, secs, rows, (stolen, p_mid)) = fixtures::envelope_examples();
    let curve = |base_usd: u64, step_usd: u64| Curve {
        s: s_u,
        s_ref: s_u,
        base_u: base_usd * 100_000_000,
        step_u: step_usd * 100_000_000,
        tau_s: secs,
        f_win_ppm: 20_000,
        c_loss_ppm: 20_000,
        mid: [0; 64],
        w: [0; 64],
        max_age_s: 400,
    };
    let world = |c: &Curve, mid: u32| {
        let mut w = World::scenario_unposted(c, TS, 10_000_000 * USDC, scenario_params(c));
        let (mids, ws) = flat_curve(mid, 0);
        w.post_curve(TS, mids, ws, c.s_ref).unwrap();
        w
    };
    // The 0.9 S row: a curve key stolen to price it at 8.5% is refused.
    assert_eq!((stolen, rows[stolen].0), (0, 7_332_300_000_000));
    let c = curve(73_323, 250);
    let mut w = world(&c, p_mid);
    let owner = w.owner.insecure_clone();
    expect_err(w.open(&owner, TS, 0, 0, 10 * USDC, 0), "EnvelopeFail");

    // K_32 = S: the at-the-money row, one ppm either side of its bounds.
    let (_, lo, hi) = *rows.iter().find(|r| r.0 == s_u).unwrap();
    let c = curve(73_470, 250);
    for (mid, admitted) in [(hi, true), (hi + 1, false), (lo, true), (lo - 1, false)] {
        let mut w = world(&c, mid);
        let owner = w.owner.insecure_clone();
        let res = w.open(&owner, TS, 0, 32, 10 * USDC, 0);
        if admitted {
            res.unwrap_or_else(|e| panic!("mid {mid}: {:?}", e.err));
        } else {
            expect_err(res, "EnvelopeFail");
        }
    }
}

#[test]
fn c1_admits_y_equal_to_cap1_and_refuses_one_micro_usdc_more_stake() {
    let (curves, tickets) = data();
    let t = ok(&tickets).next().unwrap();
    let c = &curves[t.curve];
    // cap1 = gamma x e_ref / 1e6 = 10,000 x 100 Y / 1e6 = Y.
    let p = Params { gamma_ppm: 10_000, ..scenario_params(c) };
    let mut w = cap_world(c, 100 * t.y, p);
    let owner = w.owner.insecure_clone();
    w.open(&owner, TS, t.side, t.j, t.stake, 0).unwrap();
    w.check_invariants(&[TS]);
    let mut w = cap_world(c, 100 * t.y, p);
    let owner = w.owner.insecure_clone();
    expect_err(w.open(&owner, TS, t.side, t.j, t.stake + 1, 0), "TicketCap");
}

#[test]
fn c2_fills_the_bucket_exactly_and_refuses_the_next_ticket() {
    let (curves, tickets) = data();
    let t = ok(&tickets).next().unwrap();
    let c = &curves[t.curve];
    // cap2 = 20,000 x 100 Y / 1e6 = 2Y.
    let p = Params { kappa_ppm: 20_000, ..scenario_params(c) };
    let mut w = cap_world(c, 100 * t.y, p);
    let owner = w.owner.insecure_clone();
    w.open(&owner, TS, t.side, t.j, t.stake, 0).unwrap();
    w.open(&owner, TS, t.side, t.j, t.stake, 0).unwrap();
    w.check_invariants(&[TS]);
    expect_err(w.open(&owner, TS, t.side, t.j, t.stake, 0), "BucketFull");
    let mut w = cap_world(c, 100 * t.y, p);
    let owner = w.owner.insecure_clone();
    w.open(&owner, TS, t.side, t.j, t.stake, 0).unwrap();
    expect_err(w.open(&owner, TS, t.side, t.j, t.stake + 1, 0), "BucketFull");
}

#[test]
fn c3_admits_exposure_equal_to_cap3_and_refuses_the_next_ticket_and_the_plus_one_stake() {
    let (curves, tickets) = data();
    // With q at most one half, Y - stake is the exposure of a lone ticket (the carve of a loss is smaller).
    let t = ok(&tickets).find(|t| t.q <= 500_000).unwrap();
    let c = &curves[t.curve];
    let x = x_of(t);
    // cap3 = 5,000 x 200 X / 1e6 = X.
    let p = Params { alpha_ppm: 5_000, ..scenario_params(c) };
    let mut w = cap_world(c, 200 * x, p);
    let owner = w.owner.insecure_clone();
    w.open(&owner, TS, t.side, t.j, t.stake, 0).unwrap();
    assert_eq!((w.expiry(TS).exposure, w.pool().r), (x, x));
    w.check_invariants(&[TS]);
    expect_err(w.open(&owner, TS, t.side, t.j, t.stake, 0), "ExpiryCapReached");
    let mut w = cap_world(c, 200 * x, p);
    let owner = w.owner.insecure_clone();
    expect_err(w.open(&owner, TS, t.side, t.j, t.stake + 1, 0), "ExpiryCapReached");
}

#[test]
fn c4_binds_across_two_expiries_at_the_boundary() {
    let (curves, tickets) = data();
    let t = ok(&tickets).find(|t| t.q <= 500_000).unwrap();
    let c = &curves[t.curve];
    let x = x_of(t);
    // cap3 = cap4 = 10,000 x 200 X / 1e6 = 2X.
    let p = Params { alpha_ppm: 10_000, beta_ppm: 10_000, ..scenario_params(c) };
    let mut w = cap_world(c, 200 * x, p);
    let owner = w.owner.insecure_clone();
    w.open(&owner, TS, t.side, t.j, t.stake, 0).unwrap();

    let ts_b = TS + DAY;
    w.set_clock(ts_b - c.tau_s);
    push_good(&mut w, c.s);
    w.create_expiry(ts_b, c.base_u, c.step_u).unwrap();
    w.post_curve(ts_b, c.mid, c.w, c.s_ref).unwrap();
    w.open(&owner, ts_b, t.side, t.j, t.stake, 0).unwrap();
    assert_eq!(w.pool().r, 2 * x);
    w.check_invariants(&[TS, ts_b]);
    // Expiry B alone would reach 2X = cap3; the pool total would be 3X.
    expect_err(w.open(&owner, ts_b, t.side, t.j, t.stake, 0), "PoolCap");
}

#[test]
fn risk_reducing_ticket_bypasses_c3_and_c4_and_still_fails_c1_and_c2() {
    let (curves, tickets) = data();
    let t = ok(&tickets)
        .find(|t| (300_000..=500_000).contains(&t.q) && (200_000..=800_000).contains(&t.p_mid) && t.stake >= 50 * USDC)
        .unwrap();
    let c = &curves[t.curve];
    let x = x_of(t);
    let opposite = 1 - t.side;
    // cap3 = cap4 = 20,000 x 100 X / 1e6 = 2X, and two lone-side tickets fill both.
    let p = Params { alpha_ppm: 20_000, beta_ppm: 20_000, ..scenario_params(c) };
    let mut w = cap_world(c, 100 * x, p);
    let owner = w.owner.insecure_clone();
    w.open(&owner, TS, t.side, t.j, t.stake, 0).unwrap();
    w.open(&owner, TS, t.side, t.j, t.stake, 0).unwrap();
    assert_eq!((w.expiry(TS).exposure, w.pool().r), (2 * x, 2 * x));
    w.check_invariants(&[TS]);

    // The caps now sit at X / 2 and X: both below the booked exposure.
    let tight = Params { alpha_ppm: 5_000, beta_ppm: 10_000, ..p };
    w.set_params(tight).unwrap();
    w.open(&owner, TS, opposite, t.j, USDC, 0).unwrap();
    assert!(w.expiry(TS).exposure > x / 2 && w.pool().r > x, "the bypass admitted above cap3 and cap4");
    w.check_invariants(&[TS]);
    expect_err(w.open(&owner, TS, t.side, t.j, USDC, 0), "ExpiryCapReached");

    // The bypass never reaches C1 or C2.
    w.set_params(Params { gamma_ppm: 1_000, ..tight }).unwrap();
    expect_err(w.open(&owner, TS, opposite, t.j, t.stake, 0), "TicketCap");
    w.set_params(Params { kappa_ppm: 2_000, ..tight }).unwrap();
    expect_err(w.open(&owner, TS, opposite, t.j, t.stake, 0), "BucketFull");
}

#[test]
fn deposit_lp_raises_e_ref_to_min_e_l_star_and_a_1_micro_usdc_deposit_pins_nothing() {
    let mut w = World::with(0, default_params());
    assert_eq!((w.pool().e, w.pool().e_ref), (0, 0));
    let depositor = w.owner.insecure_clone();
    w.fund_usdc(&depositor.pubkey(), 200_000 * USDC);
    w.deposit_lp(&depositor, 1).unwrap();
    assert_eq!(w.pool().e_ref, 1);
    w.deposit_lp(&depositor, 50_000 * USDC).unwrap();
    assert_eq!(w.pool().e_ref, 50_000_000_001);
    w.deposit_lp(&depositor, 60_000 * USDC).unwrap();
    assert_eq!((w.pool().e, w.pool().e_ref), (110_000 * USDC + 1, 105_000 * USDC));
    w.check_invariants(&[]);
}

#[test]
fn withdraw_lp_before_set_keys_is_refused_and_admitted_after() {
    let mut w = World::new();
    let treasury = w.fund_usdc(&Pubkey::new_unique(), 0);
    expect_err(w.withdraw_lp_to(treasury, USDC, &[]), "KeysUnset");
    w.set_keys(None, None, None, Some(treasury)).unwrap();
    w.withdraw_lp(USDC, &[]).unwrap();
    assert_eq!(w.token_amount(&treasury), USDC);
    assert_eq!(w.pool().e, 100_000 * USDC - USDC);
}

#[test]
fn withdraw_lp_refuses_a_non_treasury_destination_an_incomplete_list_and_a_duplicate() {
    let mut w = world_at_spot();
    w.create_expiry(TS, BASE_E8, STEP_E8).unwrap();
    w.create_expiry(TS + DAY, BASE_E8, STEP_E8).unwrap();
    let treasury = w.fund_usdc(&Pubkey::new_unique(), 0);
    let elsewhere = w.fund_usdc(&Pubkey::new_unique(), 0);
    w.set_keys(None, None, None, Some(treasury)).unwrap();
    let (a, b) = (expiry_pda(TS), expiry_pda(TS + DAY));
    expect_err(w.withdraw_lp_to(elsewhere, USDC, &[a, b]), "ConstraintAddress");
    expect_err(w.withdraw_lp(USDC, &[]), "ExpiryListIncomplete");
    expect_err(w.withdraw_lp(USDC, &[a]), "ExpiryListIncomplete");
    expect_err(w.withdraw_lp(USDC, &[a, a]), "ExpiryListIncomplete");
    expect_err(w.withdraw_lp(USDC, &[a, b, a]), "ExpiryListIncomplete");
    w.withdraw_lp(USDC, &[a, b]).unwrap();
    assert_eq!(w.token_amount(&treasury), USDC);
}

#[test]
fn withdraw_lp_refuses_breaching_c3_or_c4_and_sets_e_ref_after() {
    let (curves, tickets) = data();
    let t = ok(&tickets).find(|t| t.y <= 1_000 * USDC).unwrap();
    let c = &curves[t.curve];
    let x = x_of(t);
    let mut w = World::new();
    w.set_clock(TS - c.tau_s);
    push_good(&mut w, c.s);
    w.create_expiry(TS, c.base_u, c.step_u).unwrap();
    w.post_curve(TS, c.mid, c.w, c.s_ref).unwrap();
    let owner = w.owner.insecure_clone();
    w.fund_usdc(&owner.pubkey(), 1_000_000 * USDC);
    w.open(&owner, TS, t.side, t.j, t.stake, 0).unwrap();
    assert_eq!(w.pool().r, x);
    let treasury = w.fund_usdc(&Pubkey::new_unique(), 0);
    w.set_keys(None, None, None, Some(treasury)).unwrap();

    let e = w.pool().e;
    let list = [expiry_pda(TS)];
    // beta 10% of 10X - 1 is below X; alpha 4% of 25X - 1 is below X; at 25X both hold.
    expect_err(w.withdraw_lp(e - (10 * x - 1), &list), "PoolCap");
    expect_err(w.withdraw_lp(e - (25 * x - 1), &list), "ExpiryCapReached");
    w.withdraw_lp(e - 25 * x, &list).unwrap();
    assert_eq!((w.pool().e, w.pool().e_ref), (25 * x, 25 * x));
    w.check_invariants(&[TS]);
    expect_err(w.withdraw_lp(25 * x + 1, &list), "Overflow");
}

#[test]
fn set_params_refuses_r0_s_p_and_h_flat_changes_after_the_first_mint() {
    let mut w = World::new();
    let base = default_params();
    w.set_params(Params { r0: 200, ..base }).unwrap();
    let base = Params { r0: 200, ..base };
    w.set_total_minted(1);
    expect_err(w.set_params(Params { r0: 201, ..base }), "Immutable");
    expect_err(w.set_params(Params { s_p: base.s_p + 1, ..base }), "Immutable");
    expect_err(w.set_params(Params { h_flat: base.h_flat + 1, ..base }), "Immutable");
    w.set_params(Params { alpha_ppm: 50_000, ..base }).unwrap();
    assert_eq!(w.config().params.alpha_ppm, 50_000);
}

#[test]
fn mainnet_build_refuses_a_seed_and_cannot_decode_push_earliest() {
    let mut w = World::mainnet();
    expect_err(w.initialize(default_params(), 1), "OutOfBounds");
    w.initialize(default_params(), 0).unwrap();
    assert_eq!((w.pool().e, w.config().usdc_mint), (0, w.usdc_mint));
    let push = SpotSource::PushAccount { max_age_s: 400, max_conf_bp: 50 };
    // The tag byte 1 of PushEarliest has no variant on the mainnet build.
    expect_err(w.create_market(push, SettleMode::PushEarliest, -8, 100, 900), "InstructionDidNotDeserialize");
    w.create_market(push, SettleMode::HermesUnique, -8, 100, 900).unwrap();
}

#[test]
fn self_paid_open_by_the_owner_as_fee_payer_records_the_owner_as_rent_payer() {
    let (curves, tickets) = data();
    let t = ok(&tickets).next().unwrap();
    let mut w = World::scenario(&curves[t.curve], TS);
    let owner = w.owner.insecure_clone();
    let before = w.svm.get_balance(&owner.pubkey()).unwrap();
    let meta = w.open_as(&owner, &owner, TS, t.side, t.j, t.stake, 0).unwrap();
    let after = w.svm.get_balance(&owner.pubkey()).unwrap();
    let rent = w.svm.minimum_balance_for_rent_exemption(8 + 49) + w.svm.minimum_balance_for_rent_exemption(8 + 160);
    assert_eq!(before - after, rent + meta.fee);
    assert_eq!(w.position(&owner.pubkey(), 0).rent_payer, owner.pubkey());

    let other = Keypair::new();
    w.fund_usdc(&other.pubkey(), 1_000_000 * USDC);
    w.open(&other, TS, t.side, t.j, t.stake, 0).unwrap();
    assert_eq!(w.position(&other.pubkey(), 0).rent_payer, w.house.pubkey());
}
